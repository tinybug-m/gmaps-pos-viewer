// Vendored from email-template-studio (src/house/render.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// Renders a house email (src/house/schema.ts) in the Chinvat Bridge design:
// one 600px table, every style inline, no <style> element. Colleagues edit
// words; this file owns the design.
//
// The design is the website's (chinvatbridge.uk) translated for email: paper
// and ink, hairline rules, cobalt links, saffron only as a small accent, and
// "drawn → built" (dashed → solid) where something shows progress. See
// docs/design-notes.md for the mapping from the site's tokens.
//
// Responsive without media queries, because pasting into Gmail or Outlook
// drops <style>: the column is 600px wide at most and shrinks with the
// window, columns are percentages, and paddings still work at 320px.
//
// Every user string is escaped by h(). Links pass checkUrl() or are dropped.
import { h, lines, nbsp, raw, type Child, type SafeHtml } from "./html";
import { checkUrl, type UrlCheck, type UrlKind } from "./url";
import type { ContentSection, EmailDoc, Part, Rich, Section } from "./schema";

export type HouseWarning = { sectionId?: string; partId?: string; message: string };
export type HouseRender = { fragment: string; html: string; text: string; warnings: HouseWarning[]; sizeBytes: number };

/** Gmail cuts off ("clips") messages bigger than about 102 KB. */
export const GMAIL_CLIP_BYTES = 102 * 1024;

/** The website's mark (ink drawing left, chrome right), as the site publishes it for structured data. */
export const MARK = "https://www.chinvatbridge.com/brand/chinvat-bridge-mark.png";
const BRAND = "Chinvat Bridge";
/** The site's own sign-off line (footer of chinvatbridge.uk). */
const COMPANY_LINE = "Chinvat Bridge · UK Based // Working Globally";

// Colours: the website's tokens (src/styles/tokens.css on the site).
const C = {
  paper: "#f6f4ef", // page ground
  raised: "#fbfaf7", // the email column
  ink: "#0b1a26", // headings, emphasis, built lines
  inkSoft: "#33414c", // body
  muted: "#5b6872", // meta; the lightest text allowed
  line: "#d6d9db", // hairlines
  lineStrong: "#b9c0c4", // drawn (dashed) lines, emphasised rules
  cobalt: "#0f557d", // links
  saffron: "#cf9c48", // decorative ring only
  saffronText: "#8e5a1e", // text-safe saffron
};

// Archivo and Martian Mono are web fonts that mail apps don't load, so the
// stacks start with the closest installed fonts. No web font goes first:
// Outlook for Windows falls back to Times New Roman when it does. No Courier
// either: it is too thin at label sizes, the system monospace reads better.
const SANS = "font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;";
const MONO = "font-family: Menlo, Consolas, monospace;";
const TABLE = 'role="presentation"';
/** Side padding of the column. */
const X = 32;

// The type system. Each role is one style string, used everywhere.
const T = {
  label: `${MONO} font-size: 12px; line-height: 1.4; letter-spacing: 0.06em; text-transform: uppercase; color: ${C.muted};`,
  display: `${SANS} font-size: 36px; line-height: 1.1; letter-spacing: -0.8px; font-weight: 400; color: ${C.ink};`,
  lede: `${SANS} font-size: 18px; line-height: 1.5; color: ${C.inkSoft};`,
  heading: `${SANS} font-size: 22px; line-height: 1.25; letter-spacing: -0.3px; font-weight: 500; color: ${C.ink};`,
  subheading: `${SANS} font-size: 15px; line-height: 1.5; color: ${C.muted};`,
  body: `${SANS} font-size: 16px; line-height: 1.6; color: ${C.inkSoft};`,
  cell: `${SANS} font-size: 15px; line-height: 1.5; color: ${C.inkSoft};`,
  small: `${SANS} font-size: 13px; line-height: 1.5; color: ${C.muted};`,
  index: `${MONO} font-size: 12px; line-height: 1.6; color: ${C.muted};`,
};

const S = {
  outer: `border-collapse: collapse; background-color: ${C.paper};`,
  outerTd: "padding: 24px 8px 32px;",
  // Like the featured column on the site's pricing page: raised paper,
  // hairline sides, a 2px ink rule on top.
  inner: `border-collapse: collapse; width: 100%; max-width: 600px; background-color: ${C.raised}; border: 1px solid ${C.line}; border-top: 2px solid ${C.ink};`,
  collapse: "border-collapse: collapse;",
  link: `color: ${C.cobalt}; text-decoration: underline;`,
  quietLink: `color: ${C.inkSoft}; text-decoration: underline;`,
  rowLine: `border-bottom: 1px solid ${C.line};`,
  headCell: `padding: 0 8px 10px 0; border-bottom: 1px solid ${C.ink}; vertical-align: bottom; ${T.label} font-size: 11px;`,
  strong: `font-weight: 700; color: ${C.ink};`,
};

type Ctx = {
  annotate: boolean;
  warnings: HouseWarning[];
};

const TABLE_PARTS = new Set<Part["kind"]>(["details", "checklist", "numbered", "steps", "notes", "comparison", "journey"]);

/**
 * checkUrl(), but a valid web link is kept exactly as typed: the browser's
 * normalised form adds a "/" ("https://site.uk" → "https://site.uk/").
 */
function checkLink(input: string, kind: UrlKind): UrlCheck {
  const checked = checkUrl(input, kind);
  return checked.ok && /^https?:\/\//i.test(input.trim()) ? { ok: true, url: input.trim() } : checked;
}

export function renderHouse(doc: EmailDoc, opts: { annotate?: boolean } = {}): HouseRender {
  const ctx: Ctx = { annotate: !!opts.annotate, warnings: [] };
  if (!doc.subject.trim()) ctx.warnings.push({ message: "Add a subject line." });

  const rows: Child[] = [];
  let afterTop = false; // the section right after the header or hero
  for (const section of doc.sections) {
    const first = afterTop;
    afterTop = section.kind === "header" || section.kind === "hero";
    rows.push(renderSection(section, ctx, first));
  }

  const fragment = lines(
    raw(`<table ${TABLE} width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.paper}" style="${S.outer}">`),
    raw("<tr>"),
    raw(`<td align="center" style="${S.outerTd}">`),
    raw(`<table ${TABLE} width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.raised}" style="${S.inner}">`),
    rows,
    raw("</table>"),
    raw("</td>"),
    raw("</tr>"),
    raw("</table>"),
  ).value;

  const html = documentFor(doc, fragment);
  const sizeBytes = new TextEncoder().encode(html).length;
  if (sizeBytes > GMAIL_CLIP_BYTES) {
    ctx.warnings.push({ message: `This email is ${Math.round(sizeBytes / 1024)} KB. Gmail cuts off messages over about 102 KB.` });
  }
  return { fragment, html, text: renderText(doc), warnings: ctx.warnings, sizeBytes };
}

/** Removes the editor-only attributes added by `annotate`. */
export function stripAnnotations(s: string): string {
  return s.replace(/ data-h-(?:section|part)="[^"]*"/g, "");
}

function documentFor(doc: EmailDoc, fragment: string): string {
  const preheader = doc.preheader.trim();
  return (
    lines(
      raw("<!doctype html>"),
      raw('<html lang="en-GB">'),
      raw("<head>"),
      raw('<meta charset="utf-8">'),
      raw('<meta name="viewport" content="width=device-width, initial-scale=1">'),
      raw('<meta name="x-apple-disable-message-reformatting">'),
      // The design is light only, like the website.
      raw('<meta name="color-scheme" content="light">'),
      raw('<meta name="supported-color-schemes" content="light">'),
      h("title", {}, doc.subject.trim() || doc.name.trim() || "Email"),
      raw("</head>"),
      raw(`<body style="margin: 0; padding: 0; background-color: ${C.paper};">`),
      preheader
        ? h(
            "div",
            { style: `display: none; max-height: 0px; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: ${C.paper};` },
            preheader,
            // Stops mail apps from pulling body text into the preview line.
            raw(" &zwnj;&nbsp;".repeat(40)),
          )
        : null,
      raw(fragment),
      raw("</body>"),
      raw("</html>"),
    ).value + "\n"
  );
}

// ---------------------------------------------------------------------------
// Small building blocks

function sectionAttrs(ctx: Ctx, id: string): Record<string, string> {
  return ctx.annotate ? { "data-h-section": id } : {};
}
function partAttrs(ctx: Ctx, id: string): Record<string, string> {
  return ctx.annotate ? { "data-h-part": id } : {};
}

/** Vertical space that every client keeps (Outlook ignores margins on tables). */
function spacer(px: number): SafeHtml {
  return h("div", { style: `height: ${px}px; line-height: ${px}px; font-size: ${px}px;` }, nbsp);
}

/** The site's lockup: the mark, then the name in the display face. */
function lockup(tagline: string): SafeHtml {
  return lines(
    raw(`<table ${TABLE} cellpadding="0" cellspacing="0" border="0" style="${S.collapse}">`),
    h(
      "tr",
      {},
      h(
        "td",
        { style: "vertical-align: middle; padding: 0 12px 0 0;" },
        // Decorative: the name next to it is the text.
        h("img", { src: MARK, width: 32, height: 31, alt: "", style: "display: block; width: 32px; height: 31px; border: 0;" }),
      ),
      h(
        "td",
        { style: "vertical-align: middle;" },
        h("div", { style: `margin: 0; ${SANS} font-size: 17px; line-height: 1.2; letter-spacing: -0.2px; font-weight: 700; color: ${C.ink};` }, BRAND),
        tagline ? h("div", { style: `margin: 3px 0 0; ${T.small} font-size: 12px; line-height: 1.4;` }, tagline) : null,
      ),
    ),
    raw("</table>"),
  );
}

function renderSection(section: Section, ctx: Ctx, firstAfterTop: boolean): Child {
  switch (section.kind) {
    case "header":
      return h(
        "tr",
        sectionAttrs(ctx, section.id),
        h("td", { style: `padding: 28px ${X}px 24px; border-bottom: 1px solid ${C.line};` }, lockup(section.tagline.trim())),
      );
    case "hero":
      return heroRow(section, ctx);
    case "content":
      return contentSection(section, ctx, firstAfterTop);
    case "closing":
      return closingSection(section, ctx);
    case "footer":
      return footerSection(section, ctx);
  }
}

/**
 * The site's hero, left-aligned: a 1px ink rule, a label, then a headline
 * whose last line is set bold (the site's "Cross the bridge. / Enter the
 * future."), then the lede.
 */
function heroRow(section: Extract<Section, { kind: "hero" }>, ctx: Ctx): SafeHtml {
  let picture: SafeHtml | null = null;
  const src = section.imageUrl.trim();
  if (src) {
    const checked = checkLink(src, "image");
    if (checked.ok) {
      picture = h("img", {
        src: checked.url,
        width: 165,
        height: 180,
        alt: section.imageAlt,
        style: "display: block; width: 165px; max-width: 100%; height: auto; border: 0; margin: 0 0 32px;",
      });
    } else {
      ctx.warnings.push({ sectionId: section.id, message: `Picture: ${checked.reason}` });
    }
  }
  const headLines = section.headline.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  const headline: Child[] = headLines.flatMap((line, i) => {
    const last = i === headLines.length - 1;
    const words = last ? h("strong", { style: "font-weight: 700;" }, softBreaks(line)) : softBreaks(line);
    return i === 0 ? [words] : [raw("<br>"), words];
  });
  const eyebrow = section.eyebrow.trim();
  const subline = section.subline.trim();
  return h(
    "tr",
    sectionAttrs(ctx, section.id),
    h(
      "td",
      { style: `padding: 28px ${X}px 44px; border-bottom: 1px solid ${C.line};` },
      lockup(""),
      spacer(48),
      picture,
      h("div", { style: `border-top: 1px solid ${C.ink}; padding: 14px 0 0;` }, eyebrow ? h("div", { style: T.label }, eyebrow) : nbsp),
      headline.length ? h("h1", { style: `margin: 16px 0 0; ${T.display}` }, ...headline) : null,
      subline ? h("p", { style: `margin: 20px 0 0; ${T.lede}` }, subline) : null,
    ),
  );
}

/** Text with line breaks kept as <br>. */
function withBreaks(text: string): Child[] {
  return text.split("\n").flatMap((line, i) => (i === 0 ? softBreaks(line) : [raw("<br>"), ...softBreaks(line)]));
}

/**
 * Very long words (usually pasted links) would push the email wider than
 * 600px. <wbr> marks where such a word may wrap: invisible, not copied as a
 * character, and short words are left exactly as they are.
 */
const LONG_WORD = /\S{31,}/g;
function softBreaks(line: string): Child[] {
  if (!LONG_WORD.test(line)) return [line];
  LONG_WORD.lastIndex = 0;
  const out: Child[] = [];
  let last = 0;
  for (const m of line.matchAll(LONG_WORD)) {
    out.push(line.slice(last, m.index));
    // After / . - _ ? & = and at least every 20 characters.
    const pieces = m[0].match(/[^/.\-_?&=]*[/.\-_?&=]?/g)?.filter(Boolean) ?? [m[0]];
    pieces
      .flatMap((p) => p.match(/.{1,20}/gu) ?? [p])
      .forEach((p, i) => {
        if (i > 0) out.push(raw("<wbr>"));
        out.push(p);
      });
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(line.slice(last));
  return out.filter((c) => c !== "");
}

// ---------------------------------------------------------------------------
// Content sections

/** One item in the flow of a section: a paragraph, a button, or a table part. */
type Flow = { t: "p"; part: Part; rich: Rich } | { t: "button"; part: Extract<Part, { kind: "button" }> } | { t: "table"; part: Part };

function flowOf(parts: Part[]): Flow[] {
  const out: Flow[] = [];
  for (const part of parts) {
    if (part.kind === "text") {
      for (const p of part.paragraphs) if (!isEmpty(p)) out.push({ t: "p", part, rich: p });
    } else if (part.kind === "button") {
      out.push({ t: "button", part });
    } else if (TABLE_PARTS.has(part.kind)) {
      out.push({ t: "table", part });
    }
  }
  return out;
}

const isEmpty = (r: Rich) => r.every((s) => !s.text.trim());

/** Space above an item, from what came before it. */
function gapBefore(prev: Flow | undefined, item: Flow): number {
  if (!prev) return 0;
  if (item.t === "button") return 28;
  if (prev.t === "button") return 28;
  if (item.t === "table" || prev.t === "table") return 24;
  return 16;
}

function contentSection(section: ContentSection, ctx: Ctx, firstAfterTop: boolean): Child {
  const flow = flowOf(section.parts);
  const title = section.title.trim();
  const subtitle = section.subtitle.trim();
  if (!flow.length && !title && !subtitle) return null;

  // A titled section opens with a hairline, like each chapter of the site.
  const titled = !!(title || subtitle);
  const top = firstAfterTop ? 36 : titled ? 44 : 28;

  const items: Child[] = [];
  const rule = `padding: 20px 0 0; border-top: 1px solid ${C.line};`;
  if (title) items.push(h("h2", { style: `margin: 0; ${rule} ${T.heading}` }, title));
  if (subtitle) items.push(h("p", { style: `margin: ${title ? "6px 0 0" : "0"}; ${title ? "" : `${rule} `}${T.subheading}` }, subtitle));
  if (titled && flow.length) items.push(spacer(20));

  flow.forEach((item, i) => {
    const gap = gapBefore(flow[i - 1], item);
    const attrs = partAttrs(ctx, item.part.id);
    if (item.t === "p") {
      items.push(h("p", { ...attrs, style: `margin: ${gap ? `${gap}px 0 0` : "0"}; ${T.body}` }, richHtml(item.rich, ctx, item.part.id, "p")));
      return;
    }
    if (gap) items.push(spacer(gap));
    items.push(item.t === "button" ? buttonHtml(item.part, ctx) : tablePart(item.part, ctx));
  });

  return h("tr", sectionAttrs(ctx, section.id), h("td", { style: `padding: ${top}px ${X}px 0;` }, ...items));
}

/**
 * The site's primary button in solid ink (the chrome fill is a web-only
 * material). bgcolor and mso-padding-alt keep the size in Outlook, which
 * ignores padding on links; elsewhere the whole button is the link.
 */
function buttonHtml(part: Extract<Part, { kind: "button" }>, ctx: Ctx): Child {
  // The arrow belongs to the house style, not to the words.
  const label = part.label.trim().replace(/\s*→$/, "");
  if (!label) {
    ctx.warnings.push({ partId: part.id, message: "This button has no words, so it is left out." });
    return null;
  }
  let href: string | undefined;
  if (!part.url.trim()) ctx.warnings.push({ partId: part.id, message: "Add a link for the button." });
  else {
    const checked = checkLink(part.url, "link");
    if (checked.ok) href = checked.url;
    else ctx.warnings.push({ partId: part.id, message: `Button link: ${checked.reason}` });
  }
  const attrs = partAttrs(ctx, part.id);
  const button = h(
    "table",
    { ...attrs, role: "presentation", cellpadding: 0, cellspacing: 0, border: 0, style: S.collapse },
    h(
      "tr",
      {},
      h(
        "td",
        { bgcolor: C.ink, style: `background-color: ${C.ink}; border-radius: 2px; mso-padding-alt: 14px 24px;` },
        h(
          "a",
          {
            href,
            style: `display: inline-block; padding: 14px 24px; ${SANS} font-size: 15px; line-height: 1.2; font-weight: 500; color: ${C.paper}; text-decoration: none; border-radius: 2px;`,
          },
          label,
          raw("&nbsp;&nbsp;&rarr;"),
        ),
      ),
    ),
  );
  if (!part.showLink || !href) return button;
  return lines(
    button,
    h(
      "p",
      { ...attrs, style: `margin: 12px 0 0; ${T.small}` },
      "If the button does not work, paste this link into your browser:",
      raw("<br>"),
      h("a", { href, style: `${S.link} word-break: break-all;` }, href.replace(/^mailto:|^tel:/, "")),
    ),
  );
}

/** "https://example.com/" → "example.com" */
export function shortLink(url: string): string {
  return url.replace(/^(https?:\/\/|mailto:|tel:)/i, "").replace(/\/$/, "");
}

/** Two-digit index, as the site numbers its rows ("01"). */
const pad2 = (n: number) => String(n).padStart(2, "0");
const ROMAN = ["I.", "II.", "III.", "IV.", "V.", "VI."];

function tablePart(part: Part, ctx: Ctx): Child {
  const attrs = partAttrs(ctx, part.id);
  const table = (style: string, rows: Child[], extraAttrs: Record<string, string> = {}) =>
    h("table", { ...attrs, role: "presentation", width: "100%", cellpadding: 0, cellspacing: 0, border: 0, ...extraAttrs, style }, ...rows);
  const line = (i: number, n: number) => (i < n - 1 ? `${S.rowLine} ` : "");

  switch (part.kind) {
    case "details": {
      const rows = part.rows;
      // The site's pricing rows: hairlines between, a stronger one on top.
      const frame = `${S.collapse} border-top: 1px solid ${C.lineStrong}; border-bottom: 1px solid ${C.lineStrong};`;
      if (rows.every((r) => !r.label.trim())) {
        // Points: the site's dash list.
        return table(
          frame,
          rows.map((r, i) =>
            h(
              "tr",
              {},
              h("td", { width: 28, style: `padding: 12px 0; ${line(i, rows.length)}width: 28px; vertical-align: top; ${T.cell} color: ${C.muted};` }, raw("&mdash;")),
              h("td", { style: `padding: 12px 0; ${line(i, rows.length)}vertical-align: top; ${T.cell} color: ${C.ink};` }, richHtml(r.value, ctx, part.id, "p")),
            ),
          ),
        );
      }
      return table(
        frame,
        rows.map((r, i) =>
          h(
            "tr",
            {},
            h("td", { width: "30%", style: `padding: 12px 12px 12px 0; ${line(i, rows.length)}width: 30%; vertical-align: top; ${T.cell} font-size: 14px; color: ${C.muted};` }, r.label),
            // Links in a narrow column may wrap anywhere rather than widen the email.
            h("td", { style: `padding: 12px 0; ${line(i, rows.length)}vertical-align: top; ${T.cell} color: ${C.ink}; word-break: break-word;` }, richHtml(r.value, ctx, part.id, "p")),
          ),
        ),
      );
    }
    case "checklist": {
      const items = part.items.filter((it) => !isEmpty(it.text));
      return table(
        S.collapse,
        items.map((it, i) => {
          const pad = i === items.length - 1 ? "0" : "0 0 10px";
          return h(
            "tr",
            {},
            h("td", { width: 24, style: `padding: ${pad}; width: 24px; vertical-align: top; ${T.cell} font-weight: 700; color: ${C.cobalt};` }, raw("&#10003;")),
            h("td", { style: `padding: ${pad}; vertical-align: top; ${T.cell}` }, richHtml(it.text, ctx, part.id, "p")),
          );
        }),
      );
    }
    case "numbered": {
      const items = part.items.filter((it) => !isEmpty(it.text));
      return table(
        S.collapse,
        items.map((it, i) => {
          const pad = i === items.length - 1 ? "0" : "0 0 10px";
          return h(
            "tr",
            {},
            h("td", { width: 32, style: `padding: ${pad}; width: 32px; vertical-align: top; ${T.index} line-height: 1.85;` }, pad2(i + 1)),
            h("td", { style: `padding: ${pad}; vertical-align: top; ${T.body}` }, richHtml(it.text, ctx, part.id, "p")),
          );
        }),
      );
    }
    case "steps": {
      const cell = `padding: 12px 8px 12px 0; ${S.rowLine} vertical-align: top;`;
      return table(S.collapse, [
        h(
          "tr",
          {},
          h("td", { width: 32, style: `${S.headCell} width: 32px;` }, "#"),
          h("td", { style: S.headCell }, part.headWhat),
          h("td", { width: "28%", style: `${S.headCell} width: 28%; padding-right: 0;` }, part.headWho),
        ),
        ...part.rows.filter((r) => !isEmpty(r.what) || r.who.trim()).map((r, i) =>
          h(
            "tr",
            {},
            h("td", { style: `${cell} ${T.index} line-height: 1.85;` }, pad2(i + 1)),
            h("td", { style: `${cell} ${T.cell}` }, richHtml(r.what, ctx, part.id, "steps")),
            h(
              "td",
              { style: `${cell} padding-right: 0; ${T.small} line-height: 1.7;${r.highlight ? ` font-weight: 700; color: ${C.ink};` : ""}` },
              r.who,
            ),
          ),
        ),
      ]);
    }
    case "notes": {
      // A framed panel, as the site frames its diagrams.
      const items = part.items.filter((it) => !isEmpty(it.text));
      return table(
        `${S.collapse} background-color: ${C.paper}; border: 1px solid ${C.line};`,
        items.map((it, i) => h("tr", {}, h("td", { style: `padding: 16px 20px; ${line(i, items.length)}vertical-align: top; ${T.cell}` }, richHtml(it.text, ctx, part.id, "p")))),
        { bgcolor: C.paper },
      );
    }
    case "comparison": {
      const cell = `padding: 12px 8px 12px 0; ${S.rowLine} ${T.cell}`;
      const note = part.note?.trim();
      const grid = table(S.collapse, [
        h(
          "tr",
          {},
          h("td", { style: S.headCell }, part.head[0]),
          h("td", { width: "22%", align: "right", style: `${S.headCell} width: 22%; text-align: right;` }, part.head[1]),
          h("td", { width: "22%", align: "right", style: `${S.headCell} width: 22%; text-align: right; padding-right: 0;` }, part.head[2]),
        ),
        ...part.rows.filter((r) => r.label.trim() || r.a.trim() || r.b.trim()).map((r) =>
          h(
            "tr",
            {},
            h("td", { style: cell }, r.label),
            h("td", { align: "right", style: `${cell} text-align: right; color: ${C.muted};` }, r.a),
            h("td", { align: "right", style: `${cell} text-align: right; padding-right: 0; font-weight: 700; color: ${C.ink};` }, r.b),
          ),
        ),
      ]);
      return note ? lines(grid, h("p", { ...attrs, style: `margin: 10px 0 0; ${T.small} font-size: 12px;` }, note)) : grid;
    }
    case "journey": {
      // The site's "drawn → built": stages done so far are a solid ink line,
      // the rest are still drawn (dashed). One continuous rule, so the change
      // from built to drawn reads as the seam.
      const stages = part.stages;
      const n = stages.length;
      const current = Math.min(part.current, n - 1);
      const width = `${Math.floor(100 / n)}%`;
      return table(
        `${S.collapse} table-layout: fixed;`,
        [
          h(
            "tr",
            {},
            stages.map((stage, i) => {
              const done = i <= current;
              const now = i === current;
              return h(
                "td",
                {
                  width,
                  style: `padding: 12px ${i === n - 1 ? 0 : 8}px 0 0; border-top: 2px ${done ? `solid ${C.ink}` : `dashed ${C.lineStrong}`}; vertical-align: top;`,
                },
                h("div", { style: `${T.index} line-height: 1.4; color: ${done ? C.ink : C.muted};` }, ROMAN[i] ?? `${i + 1}.`),
                h(
                  "div",
                  { style: `margin: 4px 0 0; ${SANS} font-size: 13px; line-height: 1.35; color: ${done ? C.ink : C.muted};${now ? " font-weight: 700;" : ""}` },
                  stage.label,
                ),
                now && part.nowLabel.trim()
                  ? h("div", { style: `margin: 8px 0 0; ${T.label} font-size: 11px; color: ${C.saffronText};` }, h("span", { "aria-hidden": "true" }, raw("&#9675;&nbsp;")), part.nowLabel)
                  : null,
              );
            }),
          ),
        ],
      );
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Closing and footer

function closingSection(section: Extract<Section, { kind: "closing" }>, ctx: Ctx): Child {
  const paras = section.paragraphs.filter((p) => !isEmpty(p));
  const items: Child[] = paras.map((p, i) =>
    h("p", { style: `margin: ${i < paras.length - 1 ? "0 0 16px" : "0 0 28px"}; ${T.body}` }, richHtml(p, ctx, section.id, "p")),
  );
  if (section.signOff.trim()) items.push(h("p", { style: `margin: 0 0 6px; ${T.body}` }, section.signOff));
  if (section.name.trim()) items.push(h("p", { style: `margin: 0; ${SANS} font-size: 18px; line-height: 1.35; letter-spacing: -0.2px; font-weight: 500; color: ${C.ink};` }, section.name));
  const sign = `margin: 2px 0 0; ${T.small}`;
  if (section.company.trim()) items.push(h("p", { style: sign }, section.company));
  for (const line of section.contact ?? []) if (!isEmpty(line)) items.push(h("p", { style: sign }, richHtml(line, ctx, section.id, "sign")));
  const after = (section.postscript ?? []).filter((p) => !isEmpty(p));
  after.forEach((p, i) => items.push(h("p", { style: `margin: ${i > 0 ? 16 : 28}px 0 0; ${T.body}` }, richHtml(p, ctx, section.id, "p"))));
  if (!items.length) return null;
  return h("tr", sectionAttrs(ctx, section.id), h("td", { style: `padding: 40px ${X}px 40px;` }, ...items));
}

/** The site's footer, reduced to what an email needs: the links, then the company line. */
function footerSection(section: Extract<Section, { kind: "footer" }>, ctx: Ctx): Child {
  const links: SafeHtml[] = [];
  for (const link of section.links) {
    const label = link.label.trim();
    if (!label) continue;
    const checked = link.url.trim() ? checkLink(link.url, "link") : null;
    if (checked && !checked.ok) ctx.warnings.push({ sectionId: section.id, message: `Footer link “${label}”: ${checked.reason}` });
    links.push(
      checked?.ok
        ? h("a", { href: checked.url, style: `color: ${C.ink}; text-decoration: underline;` }, label)
        : h("span", { style: `color: ${C.ink};` }, label),
    );
  }
  if (!links.length) return null;
  const joined: Child[] = links.flatMap((l, i) => (i === 0 ? [l] : [raw(" &nbsp;&middot;&nbsp; "), l]));
  return h(
    "tr",
    sectionAttrs(ctx, section.id),
    h(
      "td",
      { bgcolor: C.paper, style: `padding: 24px ${X}px 28px; border-top: 1px solid ${C.line}; background-color: ${C.paper};` },
      h("p", { style: `margin: 0; ${T.small} color: ${C.inkSoft};` }, ...joined),
      h("p", { style: `margin: 6px 0 0; ${T.small} font-size: 12px;` }, COMPANY_LINE),
    ),
  );
}

// ---------------------------------------------------------------------------
// Rich text

type RichPlace = "p" | "steps" | "sign";
const LINK_STYLE: Record<RichPlace, string> = { p: S.link, steps: S.link, sign: S.quietLink };

function richHtml(rich: Rich, ctx: Ctx, ownerId: string, place: RichPlace): Child[] {
  return rich.map((span) => {
    if (!span.text) return null;
    let node: Child = withBreaks(span.text);
    if (span.href !== undefined && span.href.trim()) {
      const checked = checkLink(span.href, "link");
      if (checked.ok) node = h("a", { href: checked.url, style: LINK_STYLE[place] }, node);
      else ctx.warnings.push({ partId: ownerId, message: `Link “${span.text.trim()}”: ${checked.reason}` });
    }
    if (span.italic) node = h("em", {}, node);
    if (span.bold) node = h("strong", { style: place === "steps" ? `${S.strong} white-space: nowrap;` : S.strong }, node);
    return node;
  });
}

// ---------------------------------------------------------------------------
// Plain text, built from the model (not from the HTML).

function richText(rich: Rich): string {
  return rich
    .map((s) => {
      if (!s.href?.trim()) return s.text;
      const checked = checkLink(s.href, "link");
      if (!checked.ok) return s.text;
      const target = checked.url.replace(/^mailto:/i, "");
      const t = s.text.trim();
      return t === target || t === shortLink(checked.url) || t === checked.url ? s.text : `${s.text} (${target})`;
    })
    .join("")
    .trim();
}

export function renderText(doc: EmailDoc): string {
  const blocks: string[] = [];
  for (const section of doc.sections) {
    if (section.kind === "hero") {
      const lines = [section.headline.replace(/\s*\n\s*/g, " ").trim(), section.subline.trim()].filter(Boolean);
      if (lines.length) blocks.push(lines.join("\n"));
    } else if (section.kind === "content") {
      const head = [section.title.trim(), section.subtitle.trim()].filter(Boolean);
      if (head.length) blocks.push(head.join("\n"));
      for (const part of section.parts) {
        const t = partText(part);
        if (t) blocks.push(t);
      }
    } else if (section.kind === "closing") {
      for (const p of section.paragraphs) {
        const t = richText(p);
        if (t) blocks.push(t);
      }
      const sign = [section.signOff.trim(), section.name.trim(), section.company.trim(), ...(section.contact ?? []).map(richText)].filter(Boolean);
      if (sign.length) blocks.push(sign.join("\n"));
      for (const p of section.postscript ?? []) {
        const t = richText(p);
        if (t) blocks.push(t);
      }
    } else if (section.kind === "footer") {
      const links = section.links
        .filter((l) => l.label.trim())
        .map((l) => {
          const checked = l.url.trim() ? checkLink(l.url, "link") : null;
          const target = checked?.ok ? checked.url.replace(/^mailto:/i, "") : "";
          return target && target !== l.label.trim() && shortLink(target) !== l.label.trim() ? `${l.label.trim()} (${target})` : l.label.trim();
        });
      if (links.length) blocks.push(links.join(" | "));
    }
  }
  return blocks.join("\n\n") + "\n";
}

function partText(part: Part): string {
  switch (part.kind) {
    case "text":
      return part.paragraphs.map(richText).filter(Boolean).join("\n\n");
    case "button": {
      const label = part.label.trim().replace(/\s*→$/, "");
      const checked = part.url.trim() ? checkLink(part.url, "link") : null;
      if (!label) return "";
      return checked?.ok ? `${label}: ${checked.url.replace(/^mailto:/i, "")}` : label;
    }
    case "details":
      return part.rows
        .map((r) => (r.label.trim() ? `${r.label.trim()}: ${richText(r.value)}` : `- ${richText(r.value)}`))
        .filter((l) => l.trim() !== "-" && l.trim())
        .join("\n");
    case "checklist":
      return part.items.map((it) => richText(it.text)).filter(Boolean).map((t) => `✓ ${t}`).join("\n");
    case "numbered":
      return part.items.map((it) => richText(it.text)).filter(Boolean).map((t, i) => `${i + 1}. ${t}`).join("\n");
    case "steps":
      return part.rows
        .map((r, i) => {
          const what = richText(r.what);
          return what ? `${i + 1}. ${what}${r.who.trim() ? ` (${r.who.trim()})` : ""}` : "";
        })
        .filter(Boolean)
        .join("\n");
    case "notes":
      return part.items.map((it) => richText(it.text)).filter(Boolean).map((t) => `- ${t}`).join("\n");
    case "comparison": {
      const rows = part.rows.map((r) => `${r.label.trim()}: ${r.a.trim()} / ${r.b.trim()}`);
      const note = part.note?.trim();
      return [`${part.head[0].trim()}: ${part.head[1].trim()} / ${part.head[2].trim()}`, ...rows, ...(note ? [note] : [])].join("\n");
    }
    case "journey": {
      const current = Math.min(part.current, part.stages.length - 1);
      return part.stages
        .map((s, i) => `${i + 1}. ${s.label.trim()}${i === current ? ` (${part.nowLabel.trim() || "now"})` : ""}`)
        .join("\n");
    }
  }
}
