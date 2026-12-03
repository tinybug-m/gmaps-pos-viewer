import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Viewer } from "@/lib/permissions";
import { getLeadActivity } from "@/server/dal/activity";
import { assignLeads } from "@/server/dal/assignments";
import { sendLeadEmail, type SendDeps } from "@/server/dal/emails";
import { auditLog, leadEmails } from "@/server/db/schema";
import { emailConfig } from "@/server/email/config";
import type { Mailer, MailOutcome, OutgoingMail } from "@/server/email/mailer";
import { createTestDb, describeDb, type TestDb } from "../support/db";
import { insertLead, insertUser, pgError } from "../support/factories";

/** Records what would have been sent. No real mail server is ever contacted in tests. */
function fakeMailer(outcome: MailOutcome = { ok: true, messageId: "<test@example.com>", delivered: true }) {
  const sent: OutgoingMail[] = [];
  const mailer: Mailer = {
    async send(mail) {
      sent.push(mail);
      return outcome;
    },
  };
  return { mailer, sent };
}

const smtpConfig = emailConfig({ NODE_ENV: "production", GMAIL_USER: "team@example.com", GMAIL_APP_PASSWORD: "not-a-real-password" });

describeDb("sending email to a lead", () => {
  let t: TestDb;
  let admin: Viewer & { name: string };
  let supervisor: Viewer & { name: string };
  let alice: Viewer & { name: string };
  let bob: Viewer & { name: string };

  beforeAll(async () => {
    t = await createTestDb();
    const as = async (role: Viewer["role"]) => {
      const u = await insertUser(t.db, role);
      return { id: u.id, role, name: u.name };
    };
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
    return lead;
  }

  const input = (leadId: string, over: Record<string, unknown> = {}) => ({
    leadId,
    requestId: randomUUID(),
    to: ["Owner@Prospect.example.com"],
    subject: "A free website redesign for Example Plumbing",
    message: "Hi there,\n\nWe're offering **an SEO package that includes a FREE full website redesign**.",
    closing: "If someone else handles your website, feel free to pass this on.",
    postscript: "If it's not for you, just let me know.",
    ...over,
  });

  const deps = (mailer: Mailer, config = smtpConfig): SendDeps => ({ config, mailer });

  it("sends the rendered house email from the company mailbox and records it as sent", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    const res = await sendLeadEmail(t.db, alice, input(lead.id), deps(mailer));
    expect(res).toMatchObject({ ok: true, delivered: true });
    if (!res.ok) return;

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: ["owner@prospect.example.com"], from: { address: "team@example.com" } });
    expect(sent[0].from.name).toMatch(/ at Chinvat Bridge$/);
    expect(sent[0].html).toContain("FREE full website redesign</strong>");
    expect(sent[0].text).toContain(alice.name);

    const [row] = await t.db.select().from(leadEmails).where(eq(leadEmails.id, res.emailId));
    expect(row).toMatchObject({ status: "sent", sentBy: alice.id, toAddress: "owner@prospect.example.com", providerMessageId: "<test@example.com>" });
    const [audit] = await t.db.select().from(auditLog).where(eq(auditLog.entityId, res.emailId));
    expect(audit).toMatchObject({ action: "email.sent", entityType: "email" });
    expect(JSON.stringify(audit.after)).not.toContain("prospect.example.com");

    const activity = await getLeadActivity(t.db, alice, lead.id);
    expect(activity!.entries.find((e) => e.kind === "email")).toMatchObject({ status: "sent", subject: "A free website redesign for Example Plumbing" });
    expect(activity!.sentEmails).toBe(1);
  });

  it("records a failure the employee can act on, and a retry is a new attempt", async () => {
    const lead = await leadFor();
    const { mailer } = fakeMailer({ ok: false, code: "auth" });
    const first = input(lead.id);
    const res = await sendLeadEmail(t.db, alice, first, deps(mailer));
    expect(res).toMatchObject({ ok: false, code: "unavailable" });
    expect(res.ok ? "" : res.message).toMatch(/refused the login/);
    const [row] = await t.db.select().from(leadEmails).where(eq(leadEmails.requestId, first.requestId));
    expect(row).toMatchObject({ status: "failed", errorCode: "auth" });

    // Same request id again: refused without contacting the mail server.
    const again = fakeMailer();
    expect(await sendLeadEmail(t.db, alice, first, deps(again.mailer))).toMatchObject({ ok: false, code: "conflict" });
    expect(again.sent).toHaveLength(0);
    expect((await sendLeadEmail(t.db, alice, { ...first, requestId: randomUUID() }, deps(again.mailer))).ok).toBe(true);
  });

  it("never sends twice for the same request (double click, retried request)", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    const once = input(lead.id);
    const [a, b] = await Promise.all([sendLeadEmail(t.db, alice, once, deps(mailer)), sendLeadEmail(t.db, alice, once, deps(mailer))]);
    expect(sent).toHaveLength(1);
    expect([a.ok, b.ok].filter(Boolean).length).toBeGreaterThanOrEqual(1);
    const repeat = await sendLeadEmail(t.db, alice, once, deps(mailer));
    expect(repeat.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(await t.db.select().from(leadEmails).where(eq(leadEmails.requestId, once.requestId))).toHaveLength(1);
  });

  it("only lets the lead's owner or an admin send", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    expect(await sendLeadEmail(t.db, bob, input(lead.id), deps(mailer))).toMatchObject({ ok: false, code: "not_found" });
    expect(await sendLeadEmail(t.db, supervisor, input(lead.id), deps(mailer))).toMatchObject({ ok: false, code: "forbidden" });
    expect((await sendLeadEmail(t.db, admin, input(lead.id), deps(mailer))).ok).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("sends one email to every chosen address and records them all", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    const to = ["Owner@Prospect.example.com", "info@prospect.example.com", "owner@prospect.example.com"];
    const res = await sendLeadEmail(t.db, alice, input(lead.id, { to }), deps(mailer));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["owner@prospect.example.com", "info@prospect.example.com"]);
    const [row] = await t.db.select().from(leadEmails).where(eq(leadEmails.id, res.emailId));
    expect(row.toAddress).toBe("owner@prospect.example.com, info@prospect.example.com");

    expect(await sendLeadEmail(t.db, alice, input(lead.id, { to: [] }), deps(mailer))).toMatchObject({ ok: false, code: "invalid" });
    const many = Array.from({ length: 11 }, (_, i) => `p${i}@prospect.example.com`);
    expect(await sendLeadEmail(t.db, alice, input(lead.id, { to: many }), deps(mailer))).toMatchObject({ ok: false, code: "invalid" });
    expect(sent).toHaveLength(1);
  });

  it("refuses leftover placeholders, bad addresses and header injection before anything is written", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    expect(await sendLeadEmail(t.db, alice, input(lead.id, { message: "Hi [First Name]," }), deps(mailer))).toMatchObject({
      ok: false,
      code: "invalid",
      message: "Replace [First Name] before sending.",
    });
    expect(await sendLeadEmail(t.db, alice, input(lead.id, { to: ["someone@example.com\r\nBcc: x@example.com"] }), deps(mailer))).toMatchObject({
      ok: false,
      code: "invalid",
    });
    const res = await sendLeadEmail(t.db, alice, input(lead.id, { subject: "Hello\r\nBcc: x@example.com" }), deps(mailer));
    expect(res.ok).toBe(true);
    expect(sent.at(-1)!.subject).toBe("Hello Bcc: x@example.com");
    expect(await t.db.select().from(leadEmails).where(eq(leadEmails.leadId, lead.id))).toHaveLength(1);
  });

  it("says so, and sends nothing, when email isn't set up", async () => {
    const lead = await leadFor();
    const { mailer, sent } = fakeMailer();
    const off = emailConfig({ NODE_ENV: "production" });
    expect(await sendLeadEmail(t.db, alice, input(lead.id), deps(mailer, off))).toMatchObject({ ok: false, code: "unavailable" });
    expect(sent).toHaveLength(0);
  });

  it("caps how many emails one person can send in a day", async () => {
    const owner = await insertUser(t.db, "caller");
    const carol = { id: owner.id, role: "caller" as const, name: owner.name };
    const lead = await leadFor(carol);
    const limited = { ...smtpConfig, dailyLimit: 2 };
    const { mailer } = fakeMailer();
    expect((await sendLeadEmail(t.db, carol, input(lead.id), deps(mailer, limited))).ok).toBe(true);
    expect((await sendLeadEmail(t.db, carol, input(lead.id), deps(mailer, limited))).ok).toBe(true);
    expect(await sendLeadEmail(t.db, carol, input(lead.id), deps(mailer, limited))).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("keeps sent emails unchangeable at the database level", async () => {
    const lead = await leadFor();
    const res = await sendLeadEmail(t.db, alice, input(lead.id), deps(fakeMailer().mailer));
    if (!res.ok) throw new Error(res.message);
    const id = res.emailId;
    expect((await pgError(t.db.update(leadEmails).set({ subject: "Edited" }).where(eq(leadEmails.id, id)))).message).toMatch(/history_append_only/);
    expect((await pgError(t.db.update(leadEmails).set({ status: "failed", errorCode: "x" }).where(eq(leadEmails.id, id)))).message).toMatch(
      /history_append_only/,
    );
    expect((await pgError(t.db.delete(leadEmails).where(eq(leadEmails.id, id)))).message).toMatch(/history_append_only/);
  });
});
