import "server-only";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import type { EmailErrorCode } from "@/lib/email/outreach";
import type { EmailConfig } from "./config";

export interface OutgoingMail {
  from: { name: string; address: string };
  /** All recipients get the same single email. */
  to: string[];
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
}

/** `delivered` is false when nothing left the server (log mode). */
export type MailOutcome = { ok: true; messageId: string; delivered: boolean } | { ok: false; code: EmailErrorCode };

export interface Mailer {
  send(mail: OutgoingMail): Promise<MailOutcome>;
}

/** Sorts a transport error into something the employee can act on. Never logs addresses or content. */
export function classifyMailError(error: unknown): EmailErrorCode {
  const e = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const response = typeof e.responseCode === "number" ? e.responseCode : 0;
  if (code === "EAUTH" || response === 535 || response === 534) return "auth";
  if (code === "EENVELOPE" || (response >= 550 && response <= 553)) return "rejected";
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH"].includes(code)) return "network";
  return "unknown";
}

export function createMailer(config: EmailConfig): Mailer {
  if (config.mode === "log") {
    return {
      async send(mail) {
        // Development: nothing is sent. Only the subject is logged, never the recipient or body.
        console.info(`[email] EMAIL_DELIVERY=log; not sending "${mail.subject}"`);
        return { ok: true, messageId: `log-${randomUUID()}`, delivered: false };
      },
    };
  }
  if (config.mode === "off" || !config.smtp) {
    return { send: async () => ({ ok: false, code: "not_configured" }) };
  }
  const { user, pass } = config.smtp;
  return {
    async send(mail) {
      try {
        // Gmail / Google Workspace SMTP over TLS. Sent mail appears in the mailbox's Sent folder.
        const transport = nodemailer.createTransport({
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
          auth: { user, pass },
          connectionTimeout: 15_000,
          greetingTimeout: 10_000,
          socketTimeout: 30_000,
        });
        const info = await transport.sendMail({
          from: mail.from,
          to: mail.to,
          replyTo: mail.replyTo,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        });
        return { ok: true, messageId: String(info.messageId ?? ""), delivered: true };
      } catch (error) {
        const code = classifyMailError(error);
        const raw = (error as { code?: unknown })?.code;
        console.error(`[email] send failed (${error instanceof Error ? error.name : "error"}, code=${typeof raw === "string" ? raw : "none"})`);
        return { ok: false, code };
      }
    },
  };
}
