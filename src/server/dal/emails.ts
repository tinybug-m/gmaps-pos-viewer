import "server-only";
import { and, count, eq, gte, ne } from "drizzle-orm";
import { emailFailureMessage, leftoverPlaceholders, OUTREACH_TEMPLATE_ID, renderOutreach } from "@/lib/email/outreach";
import type { Viewer } from "@/lib/permissions";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { leadEmails } from "../db/schema";
import { fromName, type EmailConfig } from "../email/config";
import type { Mailer, MailOutcome } from "../email/mailer";
import { fail, type Result } from "../result";
import { firstIssue, sendEmailInput } from "../validation";
import { isFailure, lockLead } from "./activity";
import { writeAudit } from "./audit";

/*
 * Sending an email to a lead. The order matters for consistency:
 *
 * 1. Check and render everything first (permission, placeholders, links).
 * 2. Write the email as `sending` and commit, so it's on record even if the
 *    app stops while talking to the mail server.
 * 3. Send, outside any transaction.
 * 4. Settle the row once, to `sent` or `failed`, with an audit entry.
 *
 * The compose form's request id is unique: a double click or a retried
 * request finds the first row and never sends a second email.
 */

export interface SendDeps {
  config: EmailConfig;
  mailer: Mailer;
  now?: Date;
  ip?: string | null;
}

export type SendEmailResult = Result<{ emailId: string; sentAt: Date; delivered: boolean }>;

const DAY = 24 * 60 * 60 * 1000;

export async function sendLeadEmail(db: Db, actor: Viewer & { name: string }, input: unknown, deps: SendDeps): Promise<SendEmailResult> {
  const parsed = sendEmailInput.safeParse(input);
  if (!parsed.success) return fail("invalid", firstIssue(parsed.error));
  const { leadId, requestId, to, subject, message, closing = "", postscript = "" } = parsed.data;
  const { config, mailer } = deps;
  const now = deps.now ?? new Date();

  if (config.mode === "off") return fail("unavailable", emailFailureMessage("not_configured"));

  const draft = { subject, message, closing, postscript };
  const leftover = leftoverPlaceholders(draft);
  if (leftover.length) return fail("invalid", `Replace ${leftover.join(", ")} before sending.`);
  const sender = { name: actor.name, ...config.sender };
  const rendered = renderOutreach(draft, sender);
  if (rendered.warnings.length) return fail("invalid", rendered.warnings[0].message);

  let emailId: string;
  try {
    const claimed = await db.transaction(async (tx): Promise<{ id: string } | SendEmailResult> => {
      const lead = await lockLead(tx, actor, leadId, "lead.sendEmail");
      if (isFailure(lead)) return lead;

      const [previous] = await tx.select().from(leadEmails).where(eq(leadEmails.requestId, requestId));
      if (previous) return repeatOf(previous, actor.id, leadId);

      const [{ n }] = await tx
        .select({ n: count() })
        .from(leadEmails)
        .where(and(eq(leadEmails.sentBy, actor.id), ne(leadEmails.status, "failed"), gte(leadEmails.createdAt, new Date(now.getTime() - DAY))));
      if (n >= config.dailyLimit) {
        return fail("rate_limited", `You've sent ${n} emails in the last 24 hours, the most allowed. Ask an admin if you need more.`);
      }

      const [row] = await tx
        .insert(leadEmails)
        .values({
          leadId,
          sentBy: actor.id,
          requestId,
          templateId: OUTREACH_TEMPLATE_ID,
          fromAddress: config.fromAddress,
          // One email to everyone; the history shows the list as it was addressed.
          toAddress: to.join(", "),
          subject,
          bodyText: rendered.text,
          bodyHtml: rendered.html,
          createdAt: now,
        })
        .returning({ id: leadEmails.id });
      return { id: row.id };
    });
    if (!("id" in claimed)) return claimed;
    emailId = claimed.id;
  } catch (err) {
    // Two requests with the same id raced past the lookup; the unique index let one through.
    if (isUniqueViolation(err, "lead_emails_request_id_unique")) return fail("conflict", "This email is already being sent.");
    throw err;
  }

  const outcome: MailOutcome = await mailer
    .send({
      from: { name: fromName(actor.name, config.sender.company), address: config.fromAddress },
      to,
      replyTo: config.replyTo ?? undefined,
      subject,
      html: rendered.html,
      text: rendered.text,
    })
    .catch((): MailOutcome => ({ ok: false, code: "unknown" }));

  const settledAt = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(leadEmails)
      .set(
        outcome.ok
          ? { status: "sent", providerMessageId: outcome.messageId, completedAt: settledAt }
          : { status: "failed", errorCode: outcome.code, completedAt: settledAt },
      )
      .where(eq(leadEmails.id, emailId));
    await writeAudit(tx, {
      actorId: actor.id,
      action: outcome.ok ? "email.sent" : "email.failed",
      entityType: "email",
      entityId: emailId,
      // Never the address or the content: the email row has those, under the lead's own access rules.
      after: outcome.ok ? { leadId, delivered: outcome.delivered } : { leadId, error: outcome.code },
      ip: deps.ip,
    });
  });

  if (!outcome.ok) return fail("unavailable", emailFailureMessage(outcome.code));
  return { ok: true, emailId, sentAt: settledAt, delivered: outcome.delivered };
}

function repeatOf(previous: typeof leadEmails.$inferSelect, actorId: string, leadId: string): SendEmailResult {
  if (previous.sentBy !== actorId || previous.leadId !== leadId) return fail("invalid", "Invalid request.");
  if (previous.status === "sent") return { ok: true, emailId: previous.id, sentAt: previous.completedAt!, delivered: !previous.providerMessageId?.startsWith("log-") };
  if (previous.status === "sending") return fail("conflict", "This email is already being sent.");
  return fail("conflict", "This attempt already failed. Review the email and send it again.");
}
