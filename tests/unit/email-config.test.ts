import { describe, expect, it } from "vitest";
import { emailConfig, fromName, publicEmailSettings } from "@/server/email/config";
import { classifyMailError, createMailer } from "@/server/email/mailer";

const creds = { GMAIL_USER: "team@example.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" };

describe("emailConfig", () => {
  it("never sends in development unless asked to", () => {
    expect(emailConfig({ NODE_ENV: "development", ...creds }).mode).toBe("log");
    expect(emailConfig({ NODE_ENV: "test" }).mode).toBe("log");
  });

  it("sends through the company mailbox in production when it has the credentials", () => {
    const c = emailConfig({ NODE_ENV: "production", ...creds });
    expect(c).toMatchObject({ mode: "smtp", fromAddress: "team@example.com", smtp: { user: "team@example.com" } });
    expect(emailConfig({ NODE_ENV: "production" }).mode).toBe("off");
  });

  it("won't fake sends on a live deployment, or send without credentials", () => {
    expect(emailConfig({ NODE_ENV: "production", VERCEL_ENV: "production", EMAIL_DELIVERY: "log", ...creds }).mode).toBe("off");
    expect(emailConfig({ NODE_ENV: "development", EMAIL_DELIVERY: "smtp" }).mode).toBe("off");
    expect(emailConfig({ NODE_ENV: "production", EMAIL_DELIVERY: "off", ...creds }).mode).toBe("off");
  });

  it("keeps the password out of what the browser gets", () => {
    const settings = publicEmailSettings(emailConfig({ NODE_ENV: "production", ...creds }), "Sam Example");
    expect(JSON.stringify(settings)).not.toContain(creds.GMAIL_APP_PASSWORD);
    expect(settings.from).toBe("Sam at Chinvat Bridge <team@example.com>");
  });

  it("reads the signature details and the daily limit", () => {
    const c = emailConfig({ OUTREACH_WEBSITE: "https://www.example.com", OUTREACH_WHATSAPP: "+44 1", EMAIL_DAILY_LIMIT_PER_USER: "5" });
    expect(c.sender).toEqual({ company: "Chinvat Bridge", website: "https://www.example.com", whatsapp: "+44 1" });
    expect(c.dailyLimit).toBe(5);
    expect(emailConfig({ EMAIL_DAILY_LIMIT_PER_USER: "lots" }).dailyLimit).toBe(100);
  });

  it("signs with chinvatbridge.com unless OUTREACH_WEBSITE says otherwise", () => {
    expect(emailConfig({}).sender).toEqual({ company: "Chinvat Bridge", website: "https://chinvatbridge.com", whatsapp: null });
    expect(emailConfig({ OUTREACH_WEBSITE: "  " }).sender.website).toBe("https://chinvatbridge.com");
  });

  it("names the sender by first name", () => {
    expect(fromName("Sam Example", "Chinvat Bridge")).toBe("Sam at Chinvat Bridge");
  });
});

describe("mailer", () => {
  it("sorts transport errors into actionable codes", () => {
    expect(classifyMailError({ code: "EAUTH", responseCode: 535 })).toBe("auth");
    expect(classifyMailError({ code: "EENVELOPE", responseCode: 553 })).toBe("rejected");
    expect(classifyMailError({ code: "ETIMEDOUT" })).toBe("network");
    expect(classifyMailError(new Error("boom"))).toBe("unknown");
  });

  it("doesn't send anything in log or off mode", async () => {
    const mail = { from: { name: "A", address: "a@example.com" }, to: ["b@example.com"], subject: "S", html: "<p>x</p>", text: "x" };
    const logged = await createMailer(emailConfig({ NODE_ENV: "development" })).send(mail);
    expect(logged).toMatchObject({ ok: true, delivered: false });
    expect(await createMailer(emailConfig({ NODE_ENV: "production" })).send(mail)).toEqual({ ok: false, code: "not_configured" });
  });
});
