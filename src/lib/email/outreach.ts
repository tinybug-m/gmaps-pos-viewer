import { issueTemplateLabel } from "@/lib/issues";
import type { Lead } from "@/types/lead";

import { renderHouse, type HouseRender } from "./house/render";
import type { EmailDoc, Rich, Section } from "./house/schema";
import { seoRedesignOffer } from "./house/templates/seo-redesign-offer";

/*
 * The outreach email: the house template "SEO package with a free website
 * redesign", filled in from what we know about the lead, then edited by the
 * employee. The same functions build the preview in the browser and the
 * email the server sends, so what is previewed is what goes out. Pure: no
 * secrets, no I/O.
 *
 * The employee edits words only. Paragraphs are separated by a blank line,
 * **double asterisks** make bold (the template's emphasis), and web
 * addresses become links. The design, signature and sender come from the
 * template and the server.
 */

export const OUTREACH_TEMPLATE_ID = seoRedesignOffer.templateId;

/** Who the email is from. Public details only; the server supplies them and never takes them from the client. */
export interface OutreachSender {
  name: string;
  company: string;
  website: string;
  whatsapp: string | null;
}

/** What the employee can change before sending. */
export interface OutreachDraft {
  subject: string;
  /** Greeting and body, paragraphs separated by blank lines. */
  message: string;
  /** The line before the sign-off. */
  closing: string;
  /** The line after the signature. */
  postscript: string;
}

export interface Recipient {
  address: string;
  label: string;
}

type LeadFacts = Pick<Lead, "name" | "city" | "websiteUrl" | "status" | "issues" | "websiteIssue" | "outreach">;

const EMAIL_RE = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i;

/** Emailed this recently: the app asks before emailing the same lead again. */
export const RECENT_EMAIL_MS = 7 * 24 * 60 * 60_000;

/** One email goes to at most this many addresses. */
export const MAX_RECIPIENTS = 10;

/** A quick check for forms; the server validates again. */
export const looksLikeEmail = (address: string) => EMAIL_RE.test(address.trim());

/** Every address we hold for the business: decision maker first, then the imported ones, then the ones the team saved. */
export function recipientsFor(lead: Pick<Lead, "outreach">, saved: readonly { address: string; by: { name: string } }[] = []): Recipient[] {
  const o = lead.outreach;
  const seen = new Set<string>();
  const out: Recipient[] = [];
  const add = (address: string | null | undefined, label: string) => {
    const a = address?.trim().toLowerCase();
    if (!a || !EMAIL_RE.test(a) || seen.has(a)) return;
    seen.add(a);
    out.push({ address: a, label });
  };
  if (o?.decisionMaker) add(o.decisionMaker.email, `${o.decisionMaker.name}${o.decisionMaker.role ? `, ${o.decisionMaker.role}` : ""}`);
  for (const e of o?.emails ?? []) add(e, "Business email");
  for (const p of o?.otherPeople ?? []) add(p.email, `${p.name}${p.role ? `, ${p.role}` : ""}`);
  for (const s of saved) add(s.address, `Added by ${s.by.name}`);
  return out;
}

// Website findings as a business owner would say them. Technical findings with no plain meaning are left out.
const PLAIN_PROBLEM: Record<string, string> = {
  "Website could not be crawled": "the website didn't load when I tried to visit it",
  "Missing page title": "the homepage has no page title for Google to show",
  "Missing meta description": "there's no description for Google to show under your listing",
  "Marked noindex": "the site is set to be hidden from Google",
  "No HTTPS": "the site isn't secure (no HTTPS), so browsers warn visitors",
  "Not mobile-friendly": "it isn't set up for mobile phones",
  "Uses frames/Flash": "it's built with outdated technology",
  "Layout breaks on mobile": "the layout breaks on mobile phones",
  "Outdated copyright year": "the footer still shows an old year, which makes the site look unattended",
  "Missing H1 heading": "the homepage is missing a main heading",
  "Very slow response time": "it's slow to load",
  "Slow response time": "it's slow to load",
  "Very little text content": "there's very little text for Google to understand what you offer",
  "Low text content": "there's very little text for Google to understand what you offer",
  "Images missing alt text": "images have no descriptions for Google or screen readers",
};

const SEVERITY_ORDER = { crawl: 0, critical: 1, important: 2, optimization: 3 } as const;

/** Up to three findings joined into one clause ("a, b and c"), or null when there's nothing worth saying. */
export function problemsSentence(lead: Pick<Lead, "issues" | "websiteIssue">): string | null {
  const curated = curatedProblem(lead.websiteIssue);
  if (curated) return curated;
  const phrases = plainProblems(lead);
  if (!phrases.length) return null;
  return phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join(", ")} and ${phrases.at(-1)}`;
}

// Verdict codes from the enriched export. A weak site says nothing specific, so the scan findings speak instead.
const VERDICT_PROBLEM: Record<string, string | null> = {
  DEAD_WEBSITE: "the website didn't load when I tried to visit it",
  WEAK_WEBSITE: null,
};

/**
 * A hand-written verdict, as a clause ("outdated design and no online
 * booking"). Verdict codes like WEAK_WEBSITE are translated, or dropped
 * when they say nothing specific.
 */
export function curatedProblem(websiteIssue: string | null): string | null {
  const text = websiteIssue?.trim().replace(/\.$/, "");
  if (!text) return null;
  if (/^[A-Z][A-Z0-9_]*$/.test(text)) return VERDICT_PROBLEM[text] ?? null;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** The most serious scan findings in an owner's words, worst first, without repeats. */
export function plainProblems(lead: Pick<Lead, "issues">, max = 3): string[] {
  const phrases: string[] = [];
  for (const issue of [...lead.issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])) {
    const phrase = PLAIN_PROBLEM[issueTemplateLabel(issue.text)];
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
    if (phrases.length === max) break;
  }
  return phrases;
}

/** A first name to greet, if the decision maker's name looks like a person's. */
export function greetingName(lead: Pick<Lead, "outreach">): string | null {
  const name = lead.outreach?.decisionMaker?.name?.trim();
  if (!name || /\b(ltd|limited|llp|plc|inc|team|office|reception|manager|owner)\b/i.test(name)) return null;
  const first = name.split(/\s+/)[0].replace(/[^\p{L}'-]/gu, "");
  return first.length >= 2 ? first : null;
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] || full.trim();

/** Rich text back to what the employee edits: **bold**, links as their text. */
function richToText(rich: Rich): string {
  return rich.map((s) => (s.bold ? `**${s.text}**` : s.text)).join("");
}

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\[([^\]]+)\]/g, (whole, key: string) => values[key] ?? whole);
}

function introParagraphs(doc: EmailDoc): Rich[] {
  const intro = doc.sections.find((s) => s.kind === "content");
  const part = intro?.kind === "content" ? intro.parts.find((p) => p.kind === "text") : undefined;
  return part?.kind === "text" ? part.paragraphs : [];
}

const closingOf = (doc: EmailDoc) => doc.sections.find((s): s is Extract<Section, { kind: "closing" }> => s.kind === "closing")!;

/**
 * The template filled in for one lead, ready to send as it is: where we
 * know nothing specific about the website, the sentence stays general
 * instead of leaving a gap to fill.
 */
export function draftForLead(lead: LeadFacts, sender: OutreachSender): OutreachDraft {
  const problems = problemsSentence(lead);
  const values: Record<string, string> = {
    "Business Name": lead.name,
    "First Name": greetingName(lead) ?? "there",
    "Your name": firstName(sender.name),
    City: lead.city,
    ...(problems && { "Insert problems": problems }),
  };
  const paragraphs = introParagraphs(seoRedesignOffer).map(richToText);
  if (lead.status === "NO_WEBSITE" || !lead.websiteUrl) {
    // No website to critique: say so instead, and offer a "professional" site rather than a "modern" one.
    paragraphs[1] = `I'm [Your name] from Chinvat Bridge. I came across [Business Name] on Google Maps and noticed you don't have a website yet, so customers searching online may not be finding you.`;
    paragraphs[2] = paragraphs[2].replace("a modern website", "a professional website");
  } else if (!problems) {
    paragraphs[1] = `I'm [Your name] from Chinvat Bridge. I had a look at [Business Name]'s website and spotted a few ways it could bring in more customers from Google.`;
  }
  const closing = closingOf(seoRedesignOffer);
  return {
    subject: fill(seoRedesignOffer.subject, values),
    message: paragraphs.map((p) => fill(p, values)).join("\n\n"),
    closing: closing.paragraphs.map(richToText).join("\n\n"),
    postscript: (closing.postscript ?? []).map(richToText).join("\n\n"),
  };
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/gi;

/** One edited block to rich paragraphs: blank lines split paragraphs, **…** is bold, web addresses link. */
export function toParagraphs(text: string): Rich[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const spans: Rich = [];
      p.split(/(\*\*[^*\n]+\*\*)/g).forEach((chunk) => {
        if (!chunk) return;
        const bold = /^\*\*[^*\n]+\*\*$/.test(chunk);
        const body = bold ? chunk.slice(2, -2) : chunk;
        let last = 0;
        for (const m of body.matchAll(URL_RE)) {
          if (m.index > last) spans.push({ text: body.slice(last, m.index), ...(bold && { bold }) });
          spans.push({ text: m[0], href: m[0], ...(bold && { bold }) });
          last = m.index + m[0].length;
        }
        if (last < body.length) spans.push({ text: body.slice(last), ...(bold && { bold }) });
      });
      return spans;
    });
}

const plain = (rich: Rich) => rich.map((s) => s.text).join("");

/** The finished email document: the template with the employee's words and the sender's signature. */
export function composeEmail(draft: Omit<OutreachDraft, "to">, sender: OutreachSender): EmailDoc {
  const message = toParagraphs(draft.message);
  const doc: EmailDoc = structuredClone(seoRedesignOffer);
  const intro = doc.sections.find((s) => s.kind === "content");
  if (intro?.kind === "content") {
    intro.parts = intro.parts.map((p) => (p.kind === "text" ? { ...p, paragraphs: message.length ? message : [[{ text: "" }]] } : p));
  }
  const closing = closingOf(doc);
  closing.paragraphs = toParagraphs(draft.closing);
  closing.postscript = toParagraphs(draft.postscript);
  closing.name = sender.name;
  closing.company = sender.company;
  closing.contact = [
    [{ text: sender.website.replace(/^https?:\/\//, "").replace(/\/$/, ""), href: sender.website }],
    ...(sender.whatsapp ? [[{ text: `WhatsApp: ${sender.whatsapp}` }]] : []),
  ];
  doc.subject = draft.subject.replace(/[\r\n]+/g, " ").trim();
  // The inbox preview line: the opening of the message after the greeting, as the template does.
  const opening = message.length > 1 ? plain(message[1]) : message[0] ? plain(message[0]) : "";
  doc.preheader = opening.length > 110 ? `${opening.slice(0, 107).trimEnd()}…` : opening;
  return doc;
}

export function renderOutreach(draft: Omit<OutreachDraft, "to">, sender: OutreachSender): HouseRender {
  return renderHouse(composeEmail(draft, sender));
}

/** Placeholders like [Insert problems] still in the draft. Sending is blocked until none are left. */
export function leftoverPlaceholders(draft: OutreachDraft): string[] {
  const found = new Set<string>();
  for (const text of [draft.subject, draft.message, draft.closing, draft.postscript]) {
    for (const m of text.matchAll(/\[[^\]\n]{1,60}\]/g)) found.add(m[0]);
  }
  return [...found];
}

/** Why a send failed, as the mailer reports it. */
export const EMAIL_ERROR_CODES = ["not_configured", "auth", "rejected", "network", "unknown"] as const;
export type EmailErrorCode = (typeof EMAIL_ERROR_CODES)[number];

export function emailFailureMessage(code: string | null): string {
  switch (code) {
    case "not_configured":
      return "Email sending isn't set up on this server yet. Nothing was sent.";
    case "auth":
      return "The company mailbox refused the login. Nothing was sent; ask an admin to check the email settings.";
    case "rejected":
      return "The mail server refused this recipient address. Check the address and try again.";
    case "network":
      return "Couldn't reach the mail server. Nothing was sent; try again in a minute.";
    default:
      return "The email couldn't be sent. Check the company Sent folder before trying again.";
  }
}

/** The draft can be sent as it is: nothing left to fill in and nothing the renderer objects to. */
export function emailReady(draft: OutreachDraft, sender: OutreachSender): boolean {
  return leftoverPlaceholders(draft).length === 0 && renderOutreach(draft, sender).warnings.length === 0;
}
