import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Viewer } from "@/lib/permissions";
import {
  CORRECTION_WINDOW_MS,
  isTerminal,
  OUTCOME_LABEL,
  PIPELINE_LABEL,
  UNDO_WINDOW_MS,
  type PipelineStatus,
} from "@/lib/workflow";
import type { Db, Tx } from "../db/client";
import { callLogs, followUps, leads, leadSkips, leadStatusChanges } from "../db/schema";
import { fail, type Result } from "../result";
import { correctCallInput, firstIssue, skipLeadInput, undoCallInput, undoSkipInput } from "../validation";
import { callTotals, CORRECTION_NO_REASON, isFailure, lockLead, STALE, type Ctx } from "./activity";
import { writeAudit } from "./audit";

/*
 * Taking back and fixing what was recorded on a lead, without ever editing
 * history: every correction is a void plus, where needed, a new row.
 *
 * - Undo: the person who logged a call or skip (or an admin) can take it
 *   back outright for UNDO_WINDOW_MS, as long as nothing else happened on
 *   the lead since (its version is still the one the entry left it at). The
 *   lead goes back exactly as it was: status, follow-up, review flag, counts.
 * - Correct: change the outcome of an earlier call. The original is voided
 *   (kind "correction") and a replacement row with the new outcome is added,
 *   keeping the original time, caller and notes. Status is not touched;
 *   that is a separate, explicit change.
 */

const UNDO_EXPIRED = fail(
  "conflict",
  "It's too late to undo this. Something else happened on the lead since, or the undo time ran out. Correct the outcome or change the status instead.",
);

const notWithinUndo = (at: Date, now: Date) => now.getTime() - at.getTime() > UNDO_WINDOW_MS;

export type UndoResult = Result<{ leadId: string; status: PipelineStatus; version: number }>;

/** Takes back a call as if it had never been logged. See the module comment for when that's allowed. */
export async function undoCall(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<UndoResult> {
  const parsed = undoCallInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const now = ctx.now ?? new Date();

  const [ref] = await db.select({ leadId: callLogs.leadId }).from(callLogs).where(eq(callLogs.id, parsed.data.callId));
  if (!ref) return fail("not_found", "That call doesn't exist.");

  return db.transaction(async (tx): Promise<UndoResult> => {
    const lead = await lockLead(tx, actor, ref.leadId, "lead.logCall");
    if (isFailure(lead)) return lead;
    const [call] = await tx.select().from(callLogs).where(eq(callLogs.id, parsed.data.callId)).for("update");
    if (call.voidedAt) return fail("conflict", "That call was already undone or voided.");
    if (call.userId !== actor.id && actor.role !== "admin") return fail("forbidden", "Only the person who logged a call can undo it.");
    if (call.versionAfter === null || call.versionAfter !== lead.version || notWithinUndo(call.calledAt, now)) return UNDO_EXPIRED;

    await tx
      .update(callLogs)
      .set({ voidedAt: now, voidedBy: actor.id, voidReason: "Undone", voidKind: "undo" })
      .where(eq(callLogs.id, call.id));

    // The follow-up this call booked goes; the one it completed comes back, due when it was.
    await tx
      .update(followUps)
      .set({ cancelledAt: now, cancelledBy: actor.id })
      .where(and(eq(followUps.createdByCallId, call.id), isNull(followUps.completedAt), isNull(followUps.cancelledAt)));
    const [completed] = await tx.select().from(followUps).where(eq(followUps.completedByCallId, call.id));
    if (completed) {
      await tx.insert(followUps).values({
        leadId: lead.id,
        dueAt: completed.dueAt,
        note: completed.note,
        createdBy: completed.createdBy,
        createdAt: now,
      });
    }

    if (call.statusAfter !== call.statusBefore) {
      await tx.insert(leadStatusChanges).values({
        leadId: lead.id,
        fromStatus: call.statusAfter,
        toStatus: call.statusBefore,
        changedBy: actor.id,
        callLogId: call.id,
        reason: "Call undone",
        createdAt: now,
      });
    }

    // Only put the review flag back if this call is what set it (supervisor feedback may have cleared it since).
    const callSetReview = lead.reviewRequestedAt?.getTime() === call.calledAt.getTime();
    const [updated] = await tx
      .update(leads)
      .set({
        pipelineStatus: call.statusBefore,
        ...(await callTotals(tx, lead.id)),
        ...(callSetReview && { reviewRequestedAt: call.reviewBefore }),
        version: sql`${leads.version} + 1`,
        updatedAt: now,
      })
      .where(eq(leads.id, lead.id))
      .returning({ version: leads.version });

    await writeAudit(tx, {
      actorId: actor.id,
      action: "call.undone",
      entityType: "call",
      entityId: call.id,
      before: { leadId: lead.id, outcome: call.outcome, status: call.statusAfter },
      after: { status: call.statusBefore },
      ip: ctx.ip,
    });
    return { ok: true, leadId: lead.id, status: call.statusBefore, version: updated.version };
  });
}

export type CorrectResult = Result<{ callId: string; leadId: string }>;

/**
 * Changes the recorded outcome of a call. Callers can correct their own
 * calls for CORRECTION_WINDOW_MS while the lead is still theirs and open;
 * admins can correct any call. The lead's status is left alone.
 */
export async function correctCall(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<CorrectResult> {
  const parsed = correctCallInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { callId, outcome, reason } = parsed.data;
  const now = ctx.now ?? new Date();

  const [ref] = await db.select({ leadId: callLogs.leadId }).from(callLogs).where(eq(callLogs.id, callId));
  if (!ref) return fail("not_found", "That call doesn't exist.");

  return db.transaction(async (tx): Promise<CorrectResult> => {
    const lead = await lockLead(tx, actor, ref.leadId, "lead.logCall");
    if (isFailure(lead)) return lead;
    const [call] = await tx.select().from(callLogs).where(eq(callLogs.id, callId)).for("update");
    if (call.voidedAt) return fail("conflict", "That call was already corrected, undone or voided. Reload to see the latest.");
    if (actor.role !== "admin") {
      if (call.userId !== actor.id) return fail("forbidden", "You can only correct calls you made.");
      if (now.getTime() - call.calledAt.getTime() > CORRECTION_WINDOW_MS) {
        return fail("forbidden", "This call is too old for you to correct. Ask an admin.");
      }
      if (isTerminal(lead.pipelineStatus)) {
        return fail("forbidden", `This lead is ${PIPELINE_LABEL[lead.pipelineStatus].toLowerCase()}; ask an admin to correct its calls.`);
      }
    }
    if (call.outcome === outcome) return fail("invalid", `This call is already recorded as ${OUTCOME_LABEL[outcome].toLowerCase()}.`);

    await tx
      .update(callLogs)
      .set({ voidedAt: now, voidedBy: actor.id, voidReason: reason || CORRECTION_NO_REASON, voidKind: "correction" })
      .where(eq(callLogs.id, call.id));
    const [replacement] = await tx
      .insert(callLogs)
      .values({
        leadId: call.leadId,
        // Credit stays with whoever made the call, even when an admin corrects it.
        userId: call.userId,
        outcome,
        statusBefore: call.statusBefore,
        statusAfter: call.statusAfter,
        notes: call.notes,
        durationSec: call.durationSec,
        calledAt: call.calledAt,
        correctsCallId: call.id,
      })
      .returning({ id: callLogs.id });

    await tx
      .update(leads)
      .set({ ...(await callTotals(tx, lead.id)), updatedAt: now })
      .where(eq(leads.id, lead.id));
    await writeAudit(tx, {
      actorId: actor.id,
      action: "call.corrected",
      entityType: "call",
      entityId: call.id,
      before: { leadId: lead.id, outcome: call.outcome },
      after: { outcome, replacementId: replacement.id, reason: reason || null },
      ip: ctx.ip,
    });
    return { ok: true, callId: replacement.id, leadId: lead.id };
  });
}

export type SkipResult = Result<{ skipId: string; version: number }>;

/**
 * Records that the lead's owner passed over it on purpose, with a reason.
 * It is not a call (no attempt, no outcome); it moves the lead to the end of
 * their queue until the next call.
 */
export async function skipLead(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<SkipResult> {
  const parsed = skipLeadInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, reason, note, version } = parsed.data;
  const now = ctx.now ?? new Date();

  return db.transaction(async (tx): Promise<SkipResult> => {
    const lead = await lockLead(tx, actor, leadId, "lead.logCall");
    if (isFailure(lead)) return lead;
    if (lead.version !== version) return STALE;
    if (isTerminal(lead.pipelineStatus)) return fail("invalid", "This lead is closed, so it isn't in a queue to skip.");

    const [skip] = await tx
      .insert(leadSkips)
      .values({ leadId, userId: actor.id, reason, note: note || null, skippedAt: now, versionAfter: lead.version + 1 })
      .returning({ id: leadSkips.id });
    const [updated] = await tx
      .update(leads)
      .set({ lastSkippedAt: now, version: sql`${leads.version} + 1`, updatedAt: now })
      .where(eq(leads.id, leadId))
      .returning({ version: leads.version });
    return { ok: true, skipId: skip.id, version: updated.version };
  });
}

/** Takes back a skip, on the same terms as undoing a call. */
export async function undoSkip(db: Db, actor: Viewer, input: unknown, ctx: Ctx = {}): Promise<UndoResult> {
  const parsed = undoSkipInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const now = ctx.now ?? new Date();

  const [ref] = await db.select({ leadId: leadSkips.leadId }).from(leadSkips).where(eq(leadSkips.id, parsed.data.skipId));
  if (!ref) return fail("not_found", "That skip doesn't exist.");

  return db.transaction(async (tx): Promise<UndoResult> => {
    const lead = await lockLead(tx, actor, ref.leadId, "lead.logCall");
    if (isFailure(lead)) return lead;
    const [skip] = await tx.select().from(leadSkips).where(eq(leadSkips.id, parsed.data.skipId)).for("update");
    if (skip.voidedAt) return fail("conflict", "That skip was already undone.");
    if (skip.userId !== actor.id && actor.role !== "admin") return fail("forbidden", "Only the person who skipped a lead can undo it.");
    if (skip.versionAfter !== lead.version || notWithinUndo(skip.skippedAt, now)) return UNDO_EXPIRED;

    await tx
      .update(leadSkips)
      .set({ voidedAt: now, voidedBy: actor.id, voidReason: "Undone" })
      .where(eq(leadSkips.id, skip.id));
    const [updated] = await tx
      .update(leads)
      .set({ lastSkippedAt: await lastLiveSkip(tx, lead.id, lead.lastCallAt), version: sql`${leads.version} + 1`, updatedAt: now })
      .where(eq(leads.id, lead.id))
      .returning({ version: leads.version });
    return { ok: true, leadId: lead.id, status: lead.pipelineStatus, version: updated.version };
  });
}

/** The newest skip still standing, if it came after the last call. */
async function lastLiveSkip(tx: Tx, leadId: string, lastCallAt: Date | null): Promise<Date | null> {
  const [row] = await tx
    .select({ at: leadSkips.skippedAt })
    .from(leadSkips)
    .where(and(eq(leadSkips.leadId, leadId), isNull(leadSkips.voidedAt)))
    .orderBy(desc(leadSkips.skippedAt))
    .limit(1);
  return row && (!lastCallAt || row.at > lastCallAt) ? row.at : null;
}
