// Vendored from email-template-studio (src/house/templates/helpers.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// Small builders that keep the template files short and readable.
// Ids are fixed and readable here; the app gives every new email fresh ids.
import type { Part, Rich, Section } from "../schema";

type Text = string | Rich;

/** Plain text, or rich text passed through. */
export const r = (t: Text): Rich => (typeof t === "string" ? [{ text: t }] : t);

/** A bold lead-in followed by plain text. */
export const lead = (bold: string, rest: string): Rich => [{ text: bold, bold: true }, { text: rest }];

/** A link on its own. */
export const link = (text: string, href: string): Rich => [{ text, href }];

export const header = (): Section => ({ id: "header", kind: "header", tagline: "AI · Automation · Software · SEO" });

export const hero = (eyebrow: string, headline: string, subline: string): Section => ({
  id: "hero",
  kind: "hero",
  eyebrow,
  headline,
  subline,
  imageUrl: "",
  imageAlt: "",
});

export const content = (id: string, title: string, subtitle: string, parts: Part[]): Section => ({
  id,
  kind: "content",
  title,
  subtitle,
  parts,
});

export const closing = (paragraphs: Text[], signOff: string): Section => ({
  id: "closing",
  kind: "closing",
  paragraphs: paragraphs.map(r),
  signOff,
  name: "[Your name]",
  company: "Chinvat Bridge",
});

export const footer = (): Section => ({
  id: "footer",
  kind: "footer",
  links: [{ id: "footer-site", label: "chinvatbridge.uk", url: "https://chinvatbridge.uk" }],
});

// --- Parts ------------------------------------------------------------------

export const text = (id: string, ...paragraphs: Text[]): Part => ({ id, kind: "text", paragraphs: paragraphs.map(r) });

export const button = (id: string, label: string, url: string, showLink: boolean): Part => ({
  id,
  kind: "button",
  label,
  url,
  showLink,
});

export const details = (id: string, rows: [label: string, value: Text][]): Part => ({
  id,
  kind: "details",
  rows: rows.map(([label, value], i) => ({ id: `${id}-${i + 1}`, label, value: r(value) })),
});

/** The details box without labels: a list of points. */
export const points = (id: string, items: Text[]): Part => details(id, items.map((v) => ["", v] as [string, Text]));

export const checklist = (id: string, items: Text[]): Part => ({
  id,
  kind: "checklist",
  items: items.map((t, i) => ({ id: `${id}-${i + 1}`, text: r(t) })),
});

export const numbered = (id: string, items: Text[]): Part => ({
  id,
  kind: "numbered",
  items: items.map((t, i) => ({ id: `${id}-${i + 1}`, text: r(t) })),
});

/** Rows: [what, who, highlight?]. Highlight marks the client's own steps. */
export const steps = (id: string, rows: [what: Text, who: string, highlight?: boolean][]): Part => ({
  id,
  kind: "steps",
  headWhat: "WHAT",
  headWho: "WHO",
  rows: rows.map(([what, who, highlight], i) => ({ id: `${id}-${i + 1}`, what: r(what), who, ...(highlight ? { highlight: true } : {}) })),
});

export const notes = (id: string, items: Text[]): Part => ({
  id,
  kind: "notes",
  items: items.map((t, i) => ({ id: `${id}-${i + 1}`, text: r(t) })),
});

export const comparison = (id: string, head: [string, string, string], rows: [string, string, string][], note?: string): Part => ({
  id,
  kind: "comparison",
  head,
  rows: rows.map(([label, a, b], i) => ({ id: `${id}-${i + 1}`, label, a, b })),
  ...(note ? { note } : {}),
});

/** The website's method (How we work), in order. */
export const JOURNEY_STAGES = ["Discover", "Define", "Build", "Improve"];

export const journey = (id: string, current: number): Part => ({
  id,
  kind: "journey",
  stages: JOURNEY_STAGES.map((label, i) => ({ id: `${id}-${i + 1}`, label })),
  current,
  nowLabel: "NOW",
});
