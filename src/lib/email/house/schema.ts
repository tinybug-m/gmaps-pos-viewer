// Vendored from email-template-studio (src/house/schema.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// The content model for the Chinvat Bridge house emails.
// Colleagues change words, lists and links. The design itself (colours,
// fonts, spacing, layout) lives only in the renderer, so it cannot break.
import { z } from "zod";

export const DOC_VERSION = 2;

const id = z.string().regex(/^[a-z0-9-]{1,40}$/);
const short = z.string().max(300);
const long = z.string().max(4000);
const url = z.string().max(2000);

/** A run of text. Links and bold are the only formatting the house style uses. */
export const span = z.object({
  text: long,
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  href: url.optional(),
});
export type Span = z.infer<typeof span>;

/** One paragraph or one line of rich text. */
export const rich = z.array(span).max(100);
export type Rich = z.infer<typeof rich>;

// --- Parts: what can go inside a titled section --------------------------

export const textPart = z.object({ id, kind: z.literal("text"), paragraphs: z.array(rich).min(1).max(30) });
export const buttonPart = z.object({
  id,
  kind: z.literal("button"),
  label: short,
  url,
  /** Also show the plain link under the button (the house emails do this). */
  showLink: z.boolean(),
});
/** Label / value rows between hairlines. Without labels it is a list of points. */
export const detailsPart = z.object({
  id,
  kind: z.literal("details"),
  rows: z.array(z.object({ id, label: short, value: rich })).min(1).max(30),
});
export const checklistPart = z.object({ id, kind: z.literal("checklist"), items: z.array(z.object({ id, text: rich })).min(1).max(30) });
export const numberedPart = z.object({ id, kind: z.literal("numbered"), items: z.array(z.object({ id, text: rich })).min(1).max(30) });
/** The # / What / Who table. */
export const stepsPart = z.object({
  id,
  kind: z.literal("steps"),
  headWhat: short,
  headWho: short,
  /** highlight: the "who" cell in ink bold (the client's own steps). */
  rows: z.array(z.object({ id, what: rich, who: short, highlight: z.boolean().optional() })).min(1).max(30),
});
/** A framed panel, one row per note, usually with a bold lead-in. */
export const notesPart = z.object({ id, kind: z.literal("notes"), items: z.array(z.object({ id, text: rich })).min(1).max(20) });
/** A three-column table: row name, then two values (for example before / after). */
export const comparisonPart = z.object({
  id,
  kind: z.literal("comparison"),
  head: z.tuple([short, short, short]),
  rows: z.array(z.object({ id, label: short, a: short, b: short })).min(1).max(20),
  /** Small grey line under the table, e.g. how the numbers were measured. */
  note: short.optional(),
});
/** The journey bar: project stages, built up to the current one. */
export const journeyPart = z.object({
  id,
  kind: z.literal("journey"),
  stages: z.array(z.object({ id, label: short })).min(2).max(6),
  /** Index of the stage marked "now". */
  current: z.number().int().min(0).max(5),
  nowLabel: short,
});

export const part = z.discriminatedUnion("kind", [
  textPart,
  buttonPart,
  detailsPart,
  checklistPart,
  numberedPart,
  stepsPart,
  notesPart,
  comparisonPart,
  journeyPart,
]);
export type Part = z.infer<typeof part>;
export type PartKind = Part["kind"];

// --- Sections --------------------------------------------------------------

export const headerSection = z.object({ id, kind: z.literal("header"), tagline: short });
export const heroSection = z.object({
  id,
  kind: z.literal("hero"),
  eyebrow: short,
  /** Line breaks are kept. */
  headline: short,
  subline: short,
  imageUrl: url,
  imageAlt: short,
});
export const contentSection = z.object({
  id,
  kind: z.literal("content"),
  title: short,
  subtitle: short,
  parts: z.array(part).max(20),
});
export const closingSection = z.object({
  id,
  kind: z.literal("closing"),
  paragraphs: z.array(rich).max(10),
  signOff: short,
  name: short,
  company: short,
  /** Short lines under the company, such as the website or a phone number. */
  contact: z.array(rich).max(6).optional(),
  /** Paragraphs after the signature. */
  postscript: z.array(rich).max(10).optional(),
});
export const footerSection = z.object({
  id,
  kind: z.literal("footer"),
  links: z.array(z.object({ id, label: short, url })).max(4),
});

export const section = z.discriminatedUnion("kind", [headerSection, heroSection, contentSection, closingSection, footerSection]);
export type Section = z.infer<typeof section>;
export type ContentSection = z.infer<typeof contentSection>;

export const emailDoc = z.object({
  version: z.literal(DOC_VERSION),
  /** Which house template this email started from. */
  templateId: z.string().max(60),
  name: short,
  subject: short,
  preheader: short,
  sections: z.array(section).min(1).max(30),
});
export type EmailDoc = z.infer<typeof emailDoc>;

/** The person sending: fills the signature and footer of new emails. */
export const sender = z.object({
  name: short,
  company: short,
  email: short,
  website: short,
});
export type Sender = z.infer<typeof sender>;
