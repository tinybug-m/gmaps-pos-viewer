import "server-only";
import type { OutreachSender } from "@/lib/email/outreach";

/*
 * Outgoing email settings, read from the environment on the server only.
 * The company mailbox is Google Workspace (Gmail), reached over SMTP with an
 * App Password, the same way the Chinvat Bridge website sends its mail
 * (GMAIL_USER / GMAIL_APP_PASSWORD). The password never leaves the server.
 *
 * EMAIL_DELIVERY decides what "send" does:
 *   smtp  send through the company mailbox (needs GMAIL_USER and GMAIL_APP_PASSWORD)
 *   log   don't send; record the email as if sent, for development and tests
 *   off   sending is disabled
 * Unset: `smtp` on a production server that has the credentials, `log` in
 * development, otherwise `off`. `log` is refused on Vercel production, so
 * a live deployment can't record emails it never sent.
 */

export type DeliveryMode = "smtp" | "log" | "off";

export interface EmailConfig {
  mode: DeliveryMode;
  /** The mailbox emails are sent from. Shown to employees; not a secret. */
  fromAddress: string;
  replyTo: string | null;
  smtp: { user: string; pass: string } | null;
  /** The template's signature details, apart from the employee's own name. */
  sender: Omit<OutreachSender, "name">;
  /** Emails one employee may send in 24 hours; a guard against runaway or scripted sending. */
  dailyLimit: number;
}

type Env = Record<string, string | undefined>;

const value = (env: Env, name: string) => env[name]?.trim() || undefined;

export function emailConfig(env: Env = process.env): EmailConfig {
  const user = value(env, "GMAIL_USER");
  const pass = value(env, "GMAIL_APP_PASSWORD");
  const isProduction = env.NODE_ENV === "production";
  const isLive = env.VERCEL_ENV === "production";

  const requested = value(env, "EMAIL_DELIVERY");
  let mode: DeliveryMode =
    requested === "smtp" || requested === "log" || requested === "off"
      ? requested
      : isProduction
        ? user && pass
          ? "smtp"
          : "off"
        : "log";
  if (mode === "smtp" && !(user && pass)) mode = "off";
  if (mode === "log" && isLive) mode = "off";

  const limit = Number(value(env, "EMAIL_DAILY_LIMIT_PER_USER") ?? 100);
  return {
    mode,
    fromAddress: user ?? "outreach@example.invalid",
    replyTo: value(env, "EMAIL_REPLY_TO") ?? null,
    smtp: mode === "smtp" && user && pass ? { user, pass } : null,
    sender: {
      company: value(env, "OUTREACH_COMPANY") ?? "Chinvat Bridge",
      website: value(env, "OUTREACH_WEBSITE") ?? "https://chinvatbridge.com",
      whatsapp: value(env, "OUTREACH_WHATSAPP") ?? null,
    },
    dailyLimit: Number.isInteger(limit) && limit > 0 ? limit : 100,
  };
}

/** What the compose form may know about sending: no credentials. */
export function publicEmailSettings(config: EmailConfig, employeeName: string) {
  return {
    mode: config.mode,
    from: `${fromName(employeeName, config.sender.company)} <${config.fromAddress}>`,
    sender: { name: employeeName, ...config.sender } satisfies OutreachSender,
  };
}

/** "Artin at Chinvat Bridge": the employee's first name, so replies feel personal, on the company's address. */
export function fromName(employeeName: string, company: string): string {
  const first = employeeName.trim().split(/\s+/)[0];
  return first ? `${first} at ${company}` : company;
}
