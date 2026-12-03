import "server-only";
import { and, count, desc, eq, exists, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { can, type Capability, type Viewer } from "@/lib/permissions";
import { checkFollowUpDate } from "@/lib/time";
import {
  checkTransition,
  CORRECTION_WINDOW_MS,
  isTerminal,
  needsReview,
  OUTCOME_LABEL,
  PIPELINE_LABEL,
  requiresFollowUp,
  SKIP_REASON_LABEL,
  UNDO_WINDOW_MS,
  type CallOutcome,
  type PipelineStatus,
  type SkipReason,
} from "@/lib/workflow";
import type { Db, Tx } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { callLogs, followUps, leadAssignments, leadContactEmails, leadEmails, leadNotes, leads, leadSkips, leadStatusChanges, users } from "../db/schema";
import { fail, NOT_FOUND, type Failure, type Result } from "../result";
import {
  addNoteInput,
  cancelFollowUpInput,
  changeStatusInput,
  firstIssue,
  logCallInput,
  setFollowUpInput,
  voidEntryInput,
} from "../validation";
import { writeAudit } from "./audit";

/*
 * Everything that happens on one lead: calls, status changes, notes and
 * supervisor feedback, follow-ups, and admin voids. Each mutation locks the
 * lead row and re-checks permission against the lead *as it is now*, so a
 * caller who lost the lead mid-call can't write to it. Calls and status
 * changes also compare the lead's version with the one the form was
 * rendered from, which stops a double submit or a stale tab from logging the
 * same call twice. Notes and follow-ups don't bump the version, so a
 * supervisor's comment never invalidates a caller's open call form.
 */

export interface Ctx {
  now?: Date;
  ip?: string | null;
}

export const STALE = fail(
  "conflict",
  "This lead changed since you opened it, perhaps in another tab. Your entry wasn't saved; check the latest details and save again.",
);

export type LockedLead = typeof leads.$inferSelect;

/** Locks the lead and checks the actor may do `capability` on it. Viewers who can't see it get NOT_FOUND. */
export async function lockLead(tx: Tx, actor: Viewer, leadId: string, capability: Capability): Promise<LockedLead | Failure> {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for("update");
  if (!lead || !can(actor, "lead.view", lead)) return NOT_FOUND;
  if (lead.archivedAt) return fail("invalid", "This lead has been archived.");
  if (!can(actor, capability, lead)) return fail("forbidden", "You can't do that on this lead.");
  return lead;
}

export const isFailure = (v: object): v is Failure => "ok" in v && v.ok === false;

export async function closeOpenFollowUp(
  tx: Tx,
  leadId: string,
  how: { completedBy: string; callId: string } | { cancelledBy: string },
  now: Date,
): Promise<void> {
  await tx
    .update(followUps)
    .set(
      "callId" in how
        ? { completedAt: now, completedBy: how.completedBy, completedByCallId: how.callId }
        : { cancelledAt: now, cancelledBy: how.cancelledBy },
    )
    .where(and(eq(followUps.leadId, leadId), isNull(followUps.completedAt), isNull(followUps.cancelledAt)));
}

function followUpProblem(status: PipelineStatus, dueAt: Date | undefined, now: Date): Failure | null {
  if (dueAt === undefined) return null;
  if (isTerminal(status)) return fail("invalid", `A ${PIPELINE_LABEL[status].toLowerCase()} lead can't have a follow-up.`);
  const message = checkFollowUpDate(dueAt, now);
  return message ? fail("invalid", message) : null;
}

export type LogCallResult = Result<{ callId: string; status: PipelineStatus; version: number }>;

/**
 * Records one call. The outcome is what happened; `newStatus` is where the
 * caller decided the lead now stands (the form pre-selects a suggestion,
 * but nothing is closed unless they chose it). Any open follow-up is
 * completed by this call, and a new one is opened if a date is given.
 */
export async function logCall(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<LogCallResult> {
  const parsed = logCallInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, outcome, newStatus, notes, durationSec, followUpAt, version } = parsed.data;
  const now = ctx.now ?? new Date();

  return db.transaction(async (tx): Promise<LogCallResult> => {
    const lead = await lockLead(tx, actor, leadId, "lead.logCall");
    if (isFailure(lead)) return lead;
    if (lead.version !== version) return STALE;
    if (isTerminal(lead.pipelineStatus) && actor.role !== "admin") {
      return fail("invalid", `This lead is ${PIPELINE_LABEL[lead.pipelineStatus].toLowerCase()}; only an admin can log more calls on it.`);
    }
    const transition = checkTransition(lead.pipelineStatus, newStatus, actor.role);
    if (!transition.ok) return fail("forbidden", transition.reason);
    const problem = followUpProblem(newStatus, followUpAt, now);
    if (problem) return problem;

    const [call] = await tx
      .insert(callLogs)
      .values({
        leadId,
        userId: actor.id,
        outcome,
        statusBefore: lead.pipelineStatus,
        statusAfter: newStatus,
        notes: notes || null,
        durationSec: durationSec ?? null,
        calledAt: now,
        // Undo data: the version this call leaves the lead at, and the review flag it may overwrite.
        versionAfter: lead.version + 1,
        reviewBefore: lead.reviewRequestedAt,
      })
      .returning({ id: callLogs.id });

    await closeOpenFollowUp(tx, leadId, { completedBy: actor.id, callId: call.id }, now);
    if (followUpAt) {
      await tx.insert(followUps).values({ leadId, dueAt: followUpAt, createdBy: actor.id, createdAt: now, createdByCallId: call.id });
    }
    if (transition.changed) {
      await tx.insert(leadStatusChanges).values({
        leadId,
        fromStatus: lead.pipelineStatus,
        toStatus: newStatus,
        changedBy: actor.id,
        callLogId: call.id,
        createdAt: now,
      });
    }
    const [updated] = await tx
      .update(leads)
      .set({
        pipelineStatus: newStatus,
        attemptCount: sql`${leads.attemptCount} + 1`,
        lastCallAt: now,
        lastOutcome: outcome,
        lastSkippedAt: null,
        ...(transition.changed && needsReview(newStatus) && { reviewRequestedAt: now }),
        version: sql`${leads.version} + 1`,
        updatedAt: now,
      })
      .where(eq(leads.id, leadId))
      .returning({ version: leads.version });
    return { ok: true, callId: call.id, status: newStatus, version: updated.version };
  });
}

export type StatusResult = Result<{ changed: boolean; version: number }>;

/**
 * Moves a lead to another pipeline status without a call: closing it,
 * parking it as a callback, or (admin only) reopening it. Closing or
 * reopening needs a reason, which is kept with the change.
 */
export async function changeStatus(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<StatusResult> {
  const parsed = changeStatusInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, toStatus, reason, followUpAt, version } = parsed.data;
  const now = ctx.now ?? new Date();

  return db.transaction(async (tx): Promise<StatusResult> => {
    const lead = await lockLead(tx, actor, leadId, "lead.changeStatus");
    if (isFailure(lead)) return lead;
    if (lead.version !== version) return STALE;
    const transition = checkTransition(lead.pipelineStatus, toStatus, actor.role);
    if (!transition.ok) return fail("forbidden", transition.reason);
    if (!transition.changed) return { ok: true, changed: false, version: lead.version };

    const reopening = isTerminal(lead.pipelineStatus);
    if ((reopening || isTerminal(toStatus)) && !reason) {
      return fail("invalid", reopening ? "Say why the lead is being reopened." : "Say why the lead is being closed.");
    }
    const problem = followUpProblem(toStatus, followUpAt, now);
    if (problem) return problem;

    if (isTerminal(toStatus) || followUpAt) await closeOpenFollowUp(tx, leadId, { cancelledBy: actor.id }, now);
    if (followUpAt) await tx.insert(followUps).values({ leadId, dueAt: followUpAt, createdBy: actor.id, createdAt: now });
    await tx.insert(leadStatusChanges).values({
      leadId,
      fromStatus: lead.pipelineStatus,
      toStatus,
      changedBy: actor.id,
      reason: reason || null,
      createdAt: now,
    });
    const [updated] = await tx
      .update(leads)
      .set({
        pipelineStatus: toStatus,
        ...(needsReview(toStatus) && { reviewRequestedAt: now }),
        version: sql`${leads.version} + 1`,
        updatedAt: now,
      })
      .where(eq(leads.id, leadId))
      .returning({ version: leads.version });
    if (reopening) {
      await writeAudit(tx, {
        actorId: actor.id,
        action: "lead.reopened",
        entityType: "lead",
        entityId: leadId,
        before: { status: lead.pipelineStatus },
        after: { status: toStatus, reason },
        ip: ctx.ip,
      });
    }
    return { ok: true, changed: true, version: updated.version };
  });
}

/**
 * A note on the lead, or (admins and supervisors) feedback for a caller.
 * Feedback is addressed to the lead's current owner unless another user is
 * named, and it clears the lead's "waiting for review" flag.
 */
export async function addNote(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<Result<{ noteId: string }>> {
  const parsed = addNoteInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, body, kind, aboutUserId } = parsed.data;
  const now = ctx.now ?? new Date();

  return db.transaction(async (tx): Promise<Result<{ noteId: string }>> => {
    const lead = await lockLead(tx, actor, leadId, kind === "feedback" ? "lead.addFeedback" : "lead.addNote");
    if (isFailure(lead)) return lead;
    let about: string | null = null;
    if (kind === "feedback") {
      about = aboutUserId ?? lead.assignedTo;
      // Feedback is for someone who has worked this lead: its owner now or before, or anyone who called it.
      if (aboutUserId && aboutUserId !== lead.assignedTo) {
        const [worked] = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.id, aboutUserId),
              or(
                exists(
                  tx
                    .select({ one: sql`1` })
                    .from(leadAssignments)
                    .where(and(eq(leadAssignments.leadId, leadId), eq(leadAssignments.assignedTo, aboutUserId))),
                ),
                exists(
                  tx
                    .select({ one: sql`1` })
                    .from(callLogs)
                    .where(and(eq(callLogs.leadId, leadId), eq(callLogs.userId, aboutUserId))),
                ),
              ),
            ),
          );
        if (!worked) return fail("invalid", "Feedback can only be for someone who has worked this lead.");
      }
    } else if (aboutUserId) {
      return fail("invalid", "Only feedback is addressed to someone.");
    }

    const [note] = await tx
      .insert(leadNotes)
      .values({ leadId, authorId: actor.id, kind, aboutUserId: about, body, createdAt: now })
      .returning({ id: leadNotes.id });
    if (kind === "feedback" && lead.reviewRequestedAt) {
      await tx.update(leads).set({ reviewRequestedAt: null, updatedAt: now }).where(eq(leads.id, leadId));
    }
    return { ok: true, noteId: note.id };
  });
}

/** Schedules (or reschedules) the lead's callback. The previous open one, if any, is cancelled. */
export async function setFollowUp(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<Result<{ followUpId: string }>> {
  const parsed = setFollowUpInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, dueAt, note } = parsed.data;
  const now = ctx.now ?? new Date();

  try {
    return await db.transaction(async (tx): Promise<Result<{ followUpId: string }>> => {
      const lead = await lockLead(tx, actor, leadId, "lead.manageFollowUp");
      if (isFailure(lead)) return lead;
      const problem = followUpProblem(lead.pipelineStatus, dueAt, now);
      if (problem) return problem;
      await closeOpenFollowUp(tx, leadId, { cancelledBy: actor.id }, now);
      const [row] = await tx
        .insert(followUps)
        .values({ leadId, dueAt, note: note || null, createdBy: actor.id, createdAt: now })
        .returning({ id: followUps.id });
      return { ok: true, followUpId: row.id };
    });
  } catch (err) {
    // Only reachable if the lead lock is bypassed; the unique index is the backstop.
    if (isUniqueViolation(err, "follow_ups_one_open_uq")) return fail("conflict", "This lead already has a follow-up.");
    throw err;
  }
}

/** Cancels an open follow-up. A lead parked as a callback must keep a date, so its status has to change first. */
export async function cancelFollowUp(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<Result> {
  const parsed = cancelFollowUpInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const now = ctx.now ?? new Date();

  const [row] = await db
    .select({ leadId: followUps.leadId })
    .from(followUps)
    .where(eq(followUps.id, parsed.data.followUpId));
  if (!row) return NOT_FOUND;

  return db.transaction(async (tx): Promise<Result> => {
    const lead = await lockLead(tx, actor, row.leadId, "lead.manageFollowUp");
    if (isFailure(lead)) return lead;
    if (requiresFollowUp(null, lead.pipelineStatus)) {
      return fail("invalid", "This lead is waiting for a callback, so it needs a date. Pick a new date or change its status.");
    }
    const closed = await tx
      .update(followUps)
      .set({ cancelledAt: now, cancelledBy: actor.id })
      .where(and(eq(followUps.id, parsed.data.followUpId), isNull(followUps.completedAt), isNull(followUps.cancelledAt)))
      .returning({ id: followUps.id });
    if (closed.length === 0) return fail("conflict", "That follow-up was already completed or cancelled.");
    return { ok: true };
  });
}

/**
 * Admin correction: marks a call or note as void with a reason. The row
 * stays in the history (struck through), and is excluded from attempt
 * counts and metrics. The lead's status is not rolled back; change it
 * explicitly if the voided call moved it.
 */
export async function voidEntry(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<Result> {
  if (!can(actor, "entries.void")) return fail("forbidden", "Only an admin can void entries.");
  const parsed = voidEntryInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { type, entryId, reason } = parsed.data;
  const now = ctx.now ?? new Date();
  const table = type === "call" ? callLogs : leadNotes;

  const [entry] = await db.select({ leadId: table.leadId }).from(table).where(eq(table.id, entryId));
  if (!entry) return fail("not_found", "That entry doesn't exist.");

  return db.transaction(async (tx): Promise<Result> => {
    // Lock the lead so the recount below can't interleave with a new call.
    await tx.select({ id: leads.id }).from(leads).where(eq(leads.id, entry.leadId)).for("update");
    const voided =
      type === "call"
        ? await tx
            .update(callLogs)
            .set({ voidedAt: now, voidedBy: actor.id, voidReason: reason, voidKind: "void" })
            .where(and(eq(callLogs.id, entryId), isNull(callLogs.voidedAt)))
            .returning({ id: callLogs.id })
        : await tx
            .update(leadNotes)
            .set({ voidedAt: now, voidedBy: actor.id, voidReason: reason })
            .where(and(eq(leadNotes.id, entryId), isNull(leadNotes.voidedAt)))
            .returning({ id: leadNotes.id });
    if (voided.length === 0) return fail("conflict", "That entry was already voided.");

    if (type === "call") {
      await tx
        .update(leads)
        .set({ ...(await callTotals(tx, entry.leadId)), updatedAt: now })
        .where(eq(leads.id, entry.leadId));
    }
    await writeAudit(tx, {
      actorId: actor.id,
      action: `${type}.voided`,
      entityType: type,
      entityId: entryId,
      after: { leadId: entry.leadId, reason },
      ip: ctx.ip,
    });
    return { ok: true };
  });
}

/** Attempt count and last call, worked out again from the calls that are still live. */
export async function callTotals(
  tx: Tx,
  leadId: string,
): Promise<{ attemptCount: number; lastCallAt: Date | null; lastOutcome: CallOutcome | null }> {
  const live = and(eq(callLogs.leadId, leadId), isNull(callLogs.voidedAt));
  const [{ n }] = await tx.select({ n: count() }).from(callLogs).where(live);
  const [last] = await tx
    .select({ calledAt: callLogs.calledAt, outcome: callLogs.outcome })
    .from(callLogs)
    .where(live)
    .orderBy(desc(callLogs.calledAt), desc(callLogs.id))
    .limit(1);
  return { attemptCount: n, lastCallAt: last?.calledAt ?? null, lastOutcome: last?.outcome ?? null };
}

// ---------------------------------------------------------------- timeline

interface Person {
  id: string;
  name: string;
}

export type VoidKind = "void" | "undo" | "correction";

interface Voidable {
  voided: { at: Date; by: Person; reason: string; kind: VoidKind } | null;
}

/** What the viewer can still take back on this lead right now: their latest call or skip, if nothing happened since. */
export interface Undoable {
  kind: "call" | "skip";
  id: string;
  at: Date;
  label: string;
}

export type TimelineEntry =
  | ({
      kind: "call";
      id: string;
      at: Date;
      by: Person;
      outcome: CallOutcome;
      statusBefore: PipelineStatus;
      statusAfter: PipelineStatus;
      notes: string | null;
      durationSec: number | null;
      /** Set when this row replaced a call whose outcome was corrected. */
      correctedFrom: { outcome: CallOutcome; by: Person; at: Date; reason: string | null } | null;
      canUndo: boolean;
      canCorrect: boolean;
    } & Voidable)
  | ({ kind: "skip"; id: string; at: Date; by: Person; reason: SkipReason; note: string | null; canUndo: boolean } & Voidable)
  | {
      kind: "email";
      id: string;
      at: Date;
      by: Person;
      to: string;
      subject: string;
      status: "sending" | "sent" | "failed";
      errorCode: string | null;
      bodyText: string;
    }
  /** `body` (like a call's `notes`) is null on a voided entry for anyone who can't void entries. */
  | ({ kind: "note" | "feedback"; id: string; at: Date; by: Person; about: Person | null; body: string | null } & Voidable)
  | { kind: "status"; id: string; at: Date; by: Person; from: PipelineStatus; to: PipelineStatus; reason: string | null; viaCall: boolean }
  | {
      kind: "followUp";
      id: string;
      at: Date;
      by: Person;
      dueAt: Date;
      note: string | null;
      state: "open" | "completed" | "cancelled";
      closedAt: Date | null;
    }
  /** `to` is null when an admin unassigned the lead. */
  | { kind: "assignment"; id: string; at: Date; by: Person; to: Person | null; reason: string | null };

export interface LeadActivity {
  entries: TimelineEntry[];
  openFollowUp: { id: string; dueAt: Date; note: string | null } | null;
  /** Calls that haven't been voided. */
  liveCalls: number;
  undoable: Undoable | null;
  /** Emails that reached the mail server. */
  sentEmails: number;
  /** Addresses the team saved for this lead, oldest first. */
  contactEmails: { address: string; at: Date; by: Person }[];
}

const person = (id: string | null, name: string | null): Person | null => (id && name !== null ? { id, name } : null);

/**
 * Everything recorded on a lead, newest first, if the viewer may see the
 * lead. Callers see the lead's full call and note history, including
 * entries made by whoever had it before, but not the assignment history,
 * feedback addressed to someone else, or the text of voided entries.
 */
export async function getLeadActivity(db: Db, viewer: Viewer, leadId: unknown, now = new Date()): Promise<LeadActivity | null> {
  const parsed = z.uuid().safeParse(leadId);
  if (!parsed.success) return null;
  const id = parsed.data;
  const [lead] = await db
    .select({ assignedTo: leads.assignedTo, archivedAt: leads.archivedAt, version: leads.version, pipelineStatus: leads.pipelineStatus })
    .from(leads)
    .where(eq(leads.id, id));
  if (!lead || !can(viewer, "lead.view", lead)) return null;
  if (lead.archivedAt && !can(viewer, "leads.archive")) return null;

  const by = alias(users, "by_user");
  const voider = alias(users, "voider");
  const about = alias(users, "about_user");
  const seesAllFeedback = can(viewer, "lead.addFeedback");
  const seesVoidedText = can(viewer, "entries.void");

  const [calls, notes, statuses, follows, assignments, skips, emails, contacts] = await Promise.all([
    db
      .select({ c: callLogs, byName: by.name, voiderName: voider.name })
      .from(callLogs)
      .innerJoin(by, eq(by.id, callLogs.userId))
      .leftJoin(voider, eq(voider.id, callLogs.voidedBy))
      .where(eq(callLogs.leadId, id)),
    db
      .select({ n: leadNotes, byName: by.name, aboutName: about.name, voiderName: voider.name })
      .from(leadNotes)
      .innerJoin(by, eq(by.id, leadNotes.authorId))
      .leftJoin(about, eq(about.id, leadNotes.aboutUserId))
      .leftJoin(voider, eq(voider.id, leadNotes.voidedBy))
      .where(
        and(
          eq(leadNotes.leadId, id),
          seesAllFeedback
            ? undefined
            : or(ne(leadNotes.kind, "feedback"), isNull(leadNotes.aboutUserId), eq(leadNotes.aboutUserId, viewer.id)),
        ),
      ),
    db
      .select({ s: leadStatusChanges, byName: by.name })
      .from(leadStatusChanges)
      .innerJoin(by, eq(by.id, leadStatusChanges.changedBy))
      .where(eq(leadStatusChanges.leadId, id)),
    db
      .select({ f: followUps, byName: by.name })
      .from(followUps)
      .innerJoin(by, eq(by.id, followUps.createdBy))
      .where(eq(followUps.leadId, id)),
    can(viewer, "leads.viewAll")
      ? db
          .select({ a: leadAssignments, byName: by.name, toName: about.name, enderName: voider.name })
          .from(leadAssignments)
          .innerJoin(by, eq(by.id, leadAssignments.assignedBy))
          .innerJoin(about, eq(about.id, leadAssignments.assignedTo))
          .leftJoin(voider, eq(voider.id, leadAssignments.endedBy))
          .where(eq(leadAssignments.leadId, id))
      : Promise.resolve([]),
    db
      .select({ k: leadSkips, byName: by.name, voiderName: voider.name })
      .from(leadSkips)
      .innerJoin(by, eq(by.id, leadSkips.userId))
      .leftJoin(voider, eq(voider.id, leadSkips.voidedBy))
      .where(eq(leadSkips.leadId, id)),
    db
      .select({
        id: leadEmails.id,
        sentBy: leadEmails.sentBy,
        byName: by.name,
        to: leadEmails.toAddress,
        subject: leadEmails.subject,
        status: leadEmails.status,
        errorCode: leadEmails.errorCode,
        bodyText: leadEmails.bodyText,
        createdAt: leadEmails.createdAt,
      })
      .from(leadEmails)
      .innerJoin(by, eq(by.id, leadEmails.sentBy))
      .where(eq(leadEmails.leadId, id)),
    db
      .select({ address: leadContactEmails.address, at: leadContactEmails.createdAt, byId: leadContactEmails.addedBy, byName: by.name })
      .from(leadContactEmails)
      .innerJoin(by, eq(by.id, leadContactEmails.addedBy))
      .where(eq(leadContactEmails.leadId, id))
      .orderBy(leadContactEmails.createdAt),
  ]);

  const voided = (at: Date | null, byId: string | null, name: string | null, reason: string | null, kind: VoidKind = "void") =>
    at && byId && reason ? { at, by: { id: byId, name: name ?? "" }, reason, kind } : null;

  // Undo and correction follow the same rules the DAL enforces (corrections.ts); here they only decide which buttons to show.
  const works = !lead.archivedAt && can(viewer, "lead.logCall", lead);
  const isTerminalLead = isTerminal(lead.pipelineStatus);
  const ownOrAdmin = (userId: string) => userId === viewer.id || viewer.role === "admin";
  const undoOpen = (at: Date, versionAfter: number | null, userId: string) =>
    works && ownOrAdmin(userId) && versionAfter === lead.version && now.getTime() - at.getTime() <= UNDO_WINDOW_MS;
  const correctable = (at: Date, userId: string) =>
    works &&
    (!isTerminalLead || viewer.role === "admin") &&
    (viewer.role === "admin" || (userId === viewer.id && now.getTime() - at.getTime() <= CORRECTION_WINDOW_MS));
  const corrected = new Map(calls.filter(({ c }) => c.voidKind === "correction").map((row) => [row.c.id, row]));

  const entries: TimelineEntry[] = [
    // A call replaced by a corrected one is shown through its replacement ("corrected from …"), not twice.
    ...calls
      .filter(({ c }) => c.voidKind !== "correction")
      .map(({ c, byName, voiderName }): TimelineEntry => ({
      kind: "call",
      id: c.id,
      at: c.calledAt,
      by: { id: c.userId, name: byName },
      outcome: c.outcome,
      statusBefore: c.statusBefore,
      statusAfter: c.statusAfter,
      // Only an admin void hides the text; an undone or corrected call keeps its notes for whoever can see the lead.
      notes: c.voidedAt && (c.voidKind ?? "void") === "void" && !seesVoidedText ? null : c.notes,
      durationSec: c.durationSec,
      correctedFrom: correctedFrom(c.correctsCallId ? corrected.get(c.correctsCallId) : undefined),
      canUndo: !c.voidedAt && undoOpen(c.calledAt, c.versionAfter, c.userId),
      canCorrect: !c.voidedAt && correctable(c.calledAt, c.userId),
      voided: voided(c.voidedAt, c.voidedBy, voiderName, c.voidReason, c.voidKind ?? "void"),
    })),
    ...skips.map(({ k, byName, voiderName }): TimelineEntry => ({
      kind: "skip",
      id: k.id,
      at: k.skippedAt,
      by: { id: k.userId, name: byName },
      reason: k.reason,
      note: k.note,
      canUndo: !k.voidedAt && undoOpen(k.skippedAt, k.versionAfter, k.userId),
      voided: voided(k.voidedAt, k.voidedBy, voiderName, k.voidReason, "undo"),
    })),
    ...emails.map((e): TimelineEntry => ({
      kind: "email",
      id: e.id,
      at: e.createdAt,
      by: { id: e.sentBy, name: e.byName },
      to: e.to,
      subject: e.subject,
      status: e.status,
      errorCode: e.errorCode,
      bodyText: e.bodyText,
    })),
    ...notes.map(({ n, byName, aboutName, voiderName }): TimelineEntry => ({
      kind: n.kind,
      id: n.id,
      at: n.createdAt,
      by: { id: n.authorId, name: byName },
      about: person(n.aboutUserId, aboutName),
      body: n.voidedAt && !seesVoidedText ? null : n.body,
      voided: voided(n.voidedAt, n.voidedBy, voiderName, n.voidReason),
    })),
    ...statuses.map(({ s, byName }): TimelineEntry => ({
      kind: "status",
      id: s.id,
      at: s.createdAt,
      by: { id: s.changedBy, name: byName },
      from: s.fromStatus,
      to: s.toStatus,
      reason: s.reason,
      viaCall: s.callLogId !== null,
    })),
    ...follows.map(({ f, byName }): TimelineEntry => ({
      kind: "followUp",
      id: f.id,
      at: f.createdAt,
      by: { id: f.createdBy, name: byName },
      dueAt: f.dueAt,
      note: f.note,
      state: f.completedAt ? "completed" : f.cancelledAt ? "cancelled" : "open",
      closedAt: f.completedAt ?? f.cancelledAt,
    })),
    ...assignments.map(({ a, byName, toName }): TimelineEntry => ({
      kind: "assignment",
      id: a.id,
      at: a.startedAt,
      by: { id: a.assignedBy, name: byName },
      to: { id: a.assignedTo, name: toName },
      reason: a.reason,
    })),
    // A stint that ended without another one starting at that moment was an unassignment.
    ...assignments
      .filter(({ a }) => a.endedAt && a.endedBy && !assignments.some(({ a: b }) => b.startedAt.getTime() === a.endedAt!.getTime()))
      .map(({ a, enderName }): TimelineEntry => ({
        kind: "assignment",
        id: `${a.id}-end`,
        at: a.endedAt!,
        by: { id: a.endedBy!, name: enderName ?? "" },
        to: null,
        reason: null,
      })),
  ];
  // Newest first; within one instant, a call sorts above the status change and follow-up it caused.
  const order: Record<TimelineEntry["kind"], number> = {
    call: 0,
    skip: 0,
    status: 1,
    followUp: 2,
    email: 3,
    note: 3,
    feedback: 3,
    assignment: 4,
  };
  entries.sort((a, b) => b.at.getTime() - a.at.getTime() || order[a.kind] - order[b.kind]);

  const latest = entries.find((e) => (e.kind === "call" || e.kind === "skip") && e.canUndo);
  const undoable: Undoable | null =
    latest?.kind === "call"
      ? { kind: "call", id: latest.id, at: latest.at, label: OUTCOME_LABEL[latest.outcome] }
      : latest?.kind === "skip"
        ? { kind: "skip", id: latest.id, at: latest.at, label: `Skipped: ${SKIP_REASON_LABEL[latest.reason]}` }
        : null;

  const open = follows.find(({ f }) => !f.completedAt && !f.cancelledAt)?.f;
  return {
    entries,
    openFollowUp: open ? { id: open.id, dueAt: open.dueAt, note: open.note } : null,
    liveCalls: calls.filter(({ c }) => !c.voidedAt).length,
    undoable,
    sentEmails: emails.filter((e) => e.status === "sent").length,
    contactEmails: contacts.map((c) => ({ address: c.address, at: c.at, by: { id: c.byId, name: c.byName } })),
  };
}

type CallRow = { c: typeof callLogs.$inferSelect; byName: string; voiderName: string | null };

/** The original of a corrected call, as its replacement shows it. Its void reason holds the reason given for the correction. */
function correctedFrom(row: CallRow | undefined): Extract<TimelineEntry, { kind: "call" }>["correctedFrom"] {
  if (!row?.c.voidedAt || !row.c.voidedBy) return null;
  const reason = row.c.voidReason && row.c.voidReason !== CORRECTION_NO_REASON ? row.c.voidReason : null;
  return { outcome: row.c.outcome, by: { id: row.c.voidedBy, name: row.voiderName ?? "" }, at: row.c.voidedAt, reason };
}

/** Void reason stored on a corrected call when the person correcting it gave none (the column requires one). */
export const CORRECTION_NO_REASON = "Outcome corrected";
