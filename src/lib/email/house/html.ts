// Vendored from email-template-studio (src/email/html.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// A tiny, safe HTML builder for email markup.
// Strings passed as children are always escaped. Only SafeHtml (made by h())
// is inserted as markup, so user text can never become HTML.

export class SafeHtml {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

export type Child = SafeHtml | string | number | null | undefined | false | Child[];
type AttrValue = string | number | boolean | null | undefined;
export type Style = Record<string, string | number | null | undefined | false>;
export type Attrs = { [name: string]: AttrValue | Style };

const VOID = new Set(["img", "br", "hr", "meta"]);

export function escapeText(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" }[c]};`);
}

function escapeAttr(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`);
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Serialises a style object in insertion order. Numbers get "px" except a few unitless props. */
export function css(style: Style): string {
  const unitless = new Set(["lineHeight", "fontWeight", "opacity", "zIndex"]);
  return Object.entries(style)
    .filter(([, v]) => v !== undefined && v !== null && v !== false && v !== "")
    .map(([k, v]) => `${kebab(k)}: ${typeof v === "number" && !unitless.has(k) && v !== 0 ? `${v}px` : v}`)
    .join("; ");
}

function renderChildren(children: Child[]): string {
  let out = "";
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) out += renderChildren(c);
    else if (c instanceof SafeHtml) out += c.value;
    else out += escapeText(String(c));
  }
  return out;
}

export function h(tag: string, attrs: Attrs = {}, ...children: Child[]): SafeHtml {
  let open = `<${tag}`;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "style") {
      const s = typeof v === "object" ? css(v) : String(v);
      if (s) open += ` style="${escapeAttr(s)}"`;
    } else if (typeof v === "object") {
      throw new Error(`h(): attribute ${k} must not be an object`);
    } else if (v === true) open += ` ${k}`;
    else open += ` ${k}="${escapeAttr(String(v))}"`;
  }
  open += ">";
  if (VOID.has(tag)) return new SafeHtml(open);
  return new SafeHtml(`${open}${renderChildren(children)}</${tag}>`);
}

/** Joins pieces with newlines, for readable output. */
export function lines(...children: Child[]): SafeHtml {
  return new SafeHtml(
    children
      .flat(Infinity as 1)
      .filter((c): c is SafeHtml => c instanceof SafeHtml)
      .map((c) => c.value)
      .join("\n"),
  );
}

export const raw = (trusted: string) => new SafeHtml(trusted);
export const nbsp = raw("&nbsp;");
