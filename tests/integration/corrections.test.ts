import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Viewer } from "@/lib/permissions";
import { CORRECTION_WINDOW_MS, UNDO_WINDOW_MS } from "@/lib/workflow";
import { addNote, getLeadActivity, logCall, voidEntry } from "@/server/dal/activity";
import { assignLeads } from "@/server/dal/assignments";
import { correctCall, skipLead, undoCall, undoSkip } from "@/server/dal/corrections";
import { getQueue } from "@/server/dal/leads";
import { auditLog, callLogs, followUps, leads, leadSkips, leadStatusChanges } from "@/server/db/schema";
import { createTestDb, describeDb, type TestDb } from "../support/db";
import { insertLead, insertUser, pgError } from "../support/factories";

const MIN = 60_000;
const HOUR = 60 * MIN;

describeDb("undo, correct and skip", () => {
  let t: TestDb;
  let admin: Viewer;
  let supervisor: Viewer;
  let alice: Viewer;
  let bob: Viewer;
  const now = new Date("2026-11-02T10:00:00Z");
  const later = (ms: number) => ({ now: new Date(now.getTime() + ms) });

  beforeAll(async () => {
    t = await createTestDb();
    const as = async (role: Viewer["role"]) => ({ id: (await insertUser(t.db, role)).id, role });
    admin = await as("admin");
    supervisor = await as("supervisor");
    alice = await as("caller");
    bob = await as("caller");
  });
  afterAll(async () => {
    await t?.drop();
  });

  async function leadFor(owner: Viewer = alice) {
    const lead = await insertLead(t.db);
    await assignLeads(t.db, admin, { leadIds: [lead.id], toUserId: owner.id, expected: { [lead.id]: null } });
    return reload(lead.id);
  }
  const reload = async (id: string) => (await t.db.select().from(leads).where(eq(leads.id, id)))[0];
  const openFollowUps = (leadId: string) =>
    t.db
      .select()
      .from(followUps)
      .where(and(eq(followUps.leadId, leadId), isNull(followUps.completedAt), isNull(followUps.cancelledAt)));

  async function call(lead: { id: string; version: number }, input: Record<string, unknown>, who: Viewer = alice, ctx = { now }) {
    const res = await logCall(t.db, who, { leadId: lead.id, version: lead.version, ...input }, ctx);
    if (!res.ok) throw new Error(res.message);
    return res;
  }

  describe("undoCall", () => {
    it("puts the lead back exactly as it was: status, counts, review flag", async () => {
      const lead = await leadFor();
      const before = await reload(lead.id);
      const c = await call(lead, { outcome: "interested", newStatus: "interested" });
      expect((await reload(lead.id)).reviewRequestedAt).toEqual(now);

      const res = await undoCall(t.db, alice, { callId: c.callId }, later(MIN));
      expect(res).toMatchObject({ ok: true, status: "new" });

      const after = await reload(lead.id);
      expect(after).toMatchObject({
        pipelineStatus: "new",
        attemptCount: 0,
        lastCallAt: null,
        lastOutcome: null,
        reviewRequestedAt: before.reviewRequestedAt,
        version: before.version + 2,
      });
      const [row] = await t.db.select().from(callLogs).where(eq(callLogs.id, c.callId));
      expect(row).toMatchObject({ voidKind: "undo", voidedBy: alice.id, voidReason: "Undone" });
      const changes = await t.db.select().from(leadStatusChanges).where(eq(leadStatusChanges.leadId, lead.id));
      expect(changes.map((s) => [s.fromStatus, s.toStatus])).toEqual(
        expect.arrayContaining([
          ["new", "interested"],
          ["interested", "new"],
        ]),
      );
      const [audit] = await t.db.select().from(auditLog).where(eq(auditLog.entityId, c.callId));
      expect(audit.action).toBe("call.undone");
    });

    it("cancels the follow-up the call booked and restores the one it completed", async () => {
      const lead = await leadFor();
      const booked = new Date(now.getTime() + 24 * HOUR);
      const first = await call(lead, { outcome: "callback_requested", newStatus: "callback", followUpAt: booked });
      const mid = await reload(lead.id);
      const nextDate = new Date(now.getTime() + 48 * HOUR);
      const second = await call(mid, { outcome: "no_answer", newStatus: "callback", followUpAt: nextDate }, alice, later(MIN));
      expect((await openFollowUps(lead.id))[0].dueAt).toEqual(nextDate);

      expect((await undoCall(t.db, alice, { callId: second.callId }, later(2 * MIN))).ok).toBe(true);
      const open = await openFollowUps(lead.id);
      expect(open).toHaveLength(1);
      expect(open[0].dueAt).toEqual(booked);
      expect((await reload(lead.id))).toMatchObject({ pipelineStatus: "callback", attemptCount: 1, lastOutcome: "callback_requested" });
      void first;
    });

    it("lets a caller take back a call that closed the lead, without an admin", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "do_not_call", newStatus: "do_not_call" });
      const res = await undoCall(t.db, alice, { callId: c.callId }, later(MIN));
      expect(res).toMatchObject({ ok: true, status: "new" });
    });

    it("refuses once something else happened on the lead, or the window passed", async () => {
      const lead = await leadFor();
      const c1 = await call(lead, { outcome: "no_answer", newStatus: "in_progress" });
      const c2 = await call(await reload(lead.id), { outcome: "busy", newStatus: "in_progress" }, alice, later(MIN));
      expect(await undoCall(t.db, alice, { callId: c1.callId }, later(2 * MIN))).toMatchObject({ ok: false, code: "conflict" });
      expect(await undoCall(t.db, alice, { callId: c2.callId }, later(UNDO_WINDOW_MS + 2 * MIN))).toMatchObject({ ok: false, code: "conflict" });
    });

    it("isn't blocked by a note (notes don't change the version)", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "no_answer", newStatus: "in_progress" });
      await addNote(t.db, alice, { leadId: lead.id, body: "Try mornings", kind: "note" }, later(MIN));
      expect((await undoCall(t.db, alice, { callId: c.callId }, later(2 * MIN))).ok).toBe(true);
    });

    it("is only for the person who made the call, or an admin; never twice", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "no_answer", newStatus: "in_progress" });
      expect(await undoCall(t.db, bob, { callId: c.callId }, later(MIN))).toMatchObject({ ok: false, code: "not_found" });
      expect(await undoCall(t.db, supervisor, { callId: c.callId }, later(MIN))).toMatchObject({ ok: false, code: "forbidden" });
      expect((await undoCall(t.db, admin, { callId: c.callId }, later(MIN))).ok).toBe(true);
      expect(await undoCall(t.db, alice, { callId: c.callId }, later(MIN))).toMatchObject({ ok: false, code: "conflict" });
    });

    it("doesn't apply to calls logged before undo data existed", async () => {
      const lead = await leadFor();
      const [legacy] = await t.db
        .insert(callLogs)
        .values({ leadId: lead.id, userId: alice.id, outcome: "no_answer", statusBefore: "new", statusAfter: "new", calledAt: now })
        .returning();
      expect(await undoCall(t.db, alice, { callId: legacy.id }, later(MIN))).toMatchObject({ ok: false, code: "conflict" });
    });
  });

  describe("correctCall", () => {
    it("replaces the call with the new outcome, keeping time, caller, notes and status", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "no_answer", newStatus: "in_progress", notes: "Rang twice" });
      const versionBefore = (await reload(lead.id)).version;

      const res = await correctCall(t.db, alice, { callId: c.callId, outcome: "voicemail", reason: "Picked the wrong button" }, later(HOUR));
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      const [original] = await t.db.select().from(callLogs).where(eq(callLogs.id, c.callId));
      expect(original).toMatchObject({ voidKind: "correction", voidReason: "Picked the wrong button" });
      const [replacement] = await t.db.select().from(callLogs).where(eq(callLogs.id, res.callId));
      expect(replacement).toMatchObject({
        outcome: "voicemail",
        userId: alice.id,
        notes: "Rang twice",
        calledAt: now,
        statusAfter: "in_progress",
        correctsCallId: c.callId,
        voidedAt: null,
      });
      // Status and version stay: an open call form isn't made stale by a correction.
      expect(await reload(lead.id)).toMatchObject({ pipelineStatus: "in_progress", attemptCount: 1, lastOutcome: "voicemail", version: versionBefore });

      const activity = await getLeadActivity(t.db, alice, lead.id, later(HOUR).now);
      const calls = activity!.entries.filter((e) => e.kind === "call");
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ outcome: "voicemail", correctedFrom: { outcome: "no_answer", reason: "Picked the wrong button" } });
    });

    it("keeps credit with the caller when an admin corrects it, and admins have no time limit", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "busy", newStatus: "in_progress" });
      const res = await correctCall(t.db, admin, { callId: c.callId, outcome: "gatekeeper" }, later(CORRECTION_WINDOW_MS + HOUR));
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const [replacement] = await t.db.select().from(callLogs).where(eq(callLogs.id, res.callId));
      expect(replacement.userId).toBe(alice.id);
    });

    it("limits callers to their own recent calls on open leads", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "busy", newStatus: "in_progress" });
      expect(await correctCall(t.db, alice, { callId: c.callId, outcome: "no_answer" }, later(CORRECTION_WINDOW_MS + HOUR))).toMatchObject({
        ok: false,
        code: "forbidden",
      });
      expect(await correctCall(t.db, alice, { callId: c.callId, outcome: "busy" }, later(MIN))).toMatchObject({ ok: false, code: "invalid" });
      expect(await correctCall(t.db, supervisor, { callId: c.callId, outcome: "no_answer" }, later(MIN))).toMatchObject({
        ok: false,
        code: "forbidden",
      });
      // Reassigned: the call is Alice's, but the lead is now Bob's.
      await assignLeads(t.db, admin, { leadIds: [lead.id], toUserId: bob.id, expected: { [lead.id]: alice.id } });
      expect(await correctCall(t.db, alice, { callId: c.callId, outcome: "no_answer" }, later(MIN))).toMatchObject({ ok: false, code: "not_found" });
      expect(await correctCall(t.db, bob, { callId: c.callId, outcome: "no_answer" }, later(MIN))).toMatchObject({ ok: false, code: "forbidden" });
    });

    it("can't correct a call twice through the same original, or one that was undone or voided", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "busy", newStatus: "in_progress" });
      expect((await correctCall(t.db, alice, { callId: c.callId, outcome: "no_answer" }, later(MIN))).ok).toBe(true);
      expect(await correctCall(t.db, alice, { callId: c.callId, outcome: "voicemail" }, later(MIN))).toMatchObject({ ok: false, code: "conflict" });

      const lead2 = await leadFor();
      const c2 = await call(lead2, { outcome: "busy", newStatus: "in_progress" });
      await voidEntry(t.db, admin, { type: "call", entryId: c2.callId, reason: "Test call" });
      expect(await correctCall(t.db, alice, { callId: c2.callId, outcome: "voicemail" }, later(MIN))).toMatchObject({ ok: false, code: "conflict" });
    });
  });

  describe("skips", () => {
    it("records a skip without counting an attempt, and moves the lead to the end of the queue", async () => {
      const owner = { id: (await insertUser(t.db, "caller")).id, role: "caller" as const };
      const a = await leadFor(owner);
      const b = await leadFor(owner);
      const res = await skipLead(t.db, owner, { leadId: a.id, reason: "closed_now", version: a.version }, { now });
      expect(res.ok).toBe(true);
      expect(await reload(a.id)).toMatchObject({ attemptCount: 0, lastSkippedAt: now, version: a.version + 1 });

      const queue = await getQueue(t.db, owner, owner.id, now);
      expect(queue!.fresh.map((l) => l.id)).toEqual([b.id]);
      expect(queue!.skipped.map((l) => l.id)).toEqual([a.id]);

      // The next call clears it, and the lead is back in the normal flow.
      await call(await reload(a.id), { outcome: "no_answer", newStatus: "in_progress" }, owner, later(HOUR));
      expect((await reload(a.id)).lastSkippedAt).toBeNull();
      const after = await getQueue(t.db, owner, owner.id, later(HOUR).now);
      expect(after!.skipped).toHaveLength(0);
    });

    it("requires a note for 'other', a current version and an open lead", async () => {
      const lead = await leadFor();
      expect(await skipLead(t.db, alice, { leadId: lead.id, reason: "other", version: lead.version }, { now })).toMatchObject({ ok: false, code: "invalid" });
      expect(await skipLead(t.db, alice, { leadId: lead.id, reason: "duplicate", version: lead.version - 1 }, { now })).toMatchObject({
        ok: false,
        code: "conflict",
      });
      expect(await skipLead(t.db, bob, { leadId: lead.id, reason: "duplicate", version: lead.version }, { now })).toMatchObject({
        ok: false,
        code: "not_found",
      });
      await call(lead, { outcome: "do_not_call", newStatus: "do_not_call" });
      const closed = await reload(lead.id);
      expect(await skipLead(t.db, alice, { leadId: lead.id, reason: "duplicate", version: closed.version }, { now })).toMatchObject({
        ok: false,
        code: "invalid",
      });
    });

    it("can be undone, which puts the lead back in its place", async () => {
      const lead = await leadFor();
      const res = await skipLead(t.db, alice, { leadId: lead.id, reason: "other", note: "Owner on holiday", version: lead.version }, { now });
      if (!res.ok) throw new Error(res.message);
      const activity = await getLeadActivity(t.db, alice, lead.id, later(MIN).now);
      expect(activity!.undoable).toMatchObject({ kind: "skip", id: res.skipId });

      expect((await undoSkip(t.db, alice, { skipId: res.skipId }, later(MIN))).ok).toBe(true);
      expect((await reload(lead.id)).lastSkippedAt).toBeNull();
      const [row] = await t.db.select().from(leadSkips).where(eq(leadSkips.id, res.skipId));
      expect(row.voidReason).toBe("Undone");
      expect(await undoSkip(t.db, alice, { skipId: res.skipId }, later(MIN))).toMatchObject({ ok: false, code: "conflict" });
    });

    it("can't be undone by someone else, after the window, or once the lead moved on", async () => {
      const lead = await leadFor();
      const res = await skipLead(t.db, alice, { leadId: lead.id, reason: "duplicate", version: lead.version }, { now });
      if (!res.ok) throw new Error(res.message);
      expect(await undoSkip(t.db, bob, { skipId: res.skipId }, later(MIN))).toMatchObject({ ok: false, code: "not_found" });
      expect(await undoSkip(t.db, alice, { skipId: res.skipId }, later(UNDO_WINDOW_MS + MIN))).toMatchObject({ ok: false, code: "conflict" });
      await call(await reload(lead.id), { outcome: "busy", newStatus: "in_progress" }, alice, later(MIN));
      expect(await undoSkip(t.db, alice, { skipId: res.skipId }, later(2 * MIN))).toMatchObject({ ok: false, code: "conflict" });
    });
  });

  describe("timeline flags", () => {
    it("offers undo only on the viewer's latest entry, and correct only where allowed", async () => {
      const lead = await leadFor();
      const c1 = await call(lead, { outcome: "busy", newStatus: "in_progress" });
      const c2 = await call(await reload(lead.id), { outcome: "no_answer", newStatus: "in_progress" }, alice, later(MIN));

      const mine = await getLeadActivity(t.db, alice, lead.id, later(2 * MIN).now);
      const byId = new Map(mine!.entries.filter((e) => e.kind === "call").map((e) => [e.id, e]));
      expect(byId.get(c2.callId)).toMatchObject({ canUndo: true, canCorrect: true });
      expect(byId.get(c1.callId)).toMatchObject({ canUndo: false, canCorrect: true });
      expect(mine!.undoable).toMatchObject({ kind: "call", id: c2.callId, label: "No answer" });

      const sup = await getLeadActivity(t.db, supervisor, lead.id, later(2 * MIN).now);
      expect(sup!.entries.filter((e) => e.kind === "call").every((e) => e.kind === "call" && !e.canUndo && !e.canCorrect)).toBe(true);
      expect(sup!.undoable).toBeNull();
    });
  });

  describe("history guards", () => {
    it("still reject rewriting a voided call and deleting skips", async () => {
      const lead = await leadFor();
      const c = await call(lead, { outcome: "busy", newStatus: "in_progress" });
      await undoCall(t.db, alice, { callId: c.callId }, later(MIN));
      expect((await pgError(t.db.update(callLogs).set({ voidKind: "void" }).where(eq(callLogs.id, c.callId)))).message).toMatch(/history_append_only/);

      const s = await skipLead(t.db, alice, { leadId: lead.id, reason: "duplicate", version: (await reload(lead.id)).version }, { now });
      if (!s.ok) throw new Error(s.message);
      expect((await pgError(t.db.delete(leadSkips).where(eq(leadSkips.id, s.skipId)))).message).toMatch(/history_append_only/);
      expect((await pgError(t.db.update(leadSkips).set({ reason: "not_a_fit" }).where(eq(leadSkips.id, s.skipId)))).message).toMatch(
        /history_append_only/,
      );
    });
  });
});
