// Vendored from email-template-studio (src/email/url.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// URL rules for the email. Links and buttons accept https, http, mailto and
// tel. Images need absolute https. Anything else is rejected, never rendered.

export type UrlKind = "link" | "image";
export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i;
const PHONE = /^\+?[0-9 ()-]{3,30}$/;

export function checkUrl(input: string, kind: UrlKind): UrlCheck {
  const value = input.trim();
  if (!value) return { ok: false, reason: "Add a link." };
  // Spaces are only fine inside tel: numbers.
  const isTel = kind === "link" && /^tel:/i.test(value);
  if (/[<>"'`\\]/.test(value) || (!isTel && /\s/.test(value))) {
    return { ok: false, reason: "Links can't contain spaces, quotes or angle brackets." };
  }

  if (kind === "link") {
    if (/^mailto:/i.test(value)) {
      const address = value.slice(7).split("?")[0] ?? "";
      return EMAIL.test(decodeSafe(address))
        ? { ok: true, url: `mailto:${value.slice(7)}` }
        : { ok: false, reason: "That email address doesn't look right." };
    }
    if (/^tel:/i.test(value)) {
      const number = value.slice(4);
      return PHONE.test(number)
        ? { ok: true, url: `tel:${number.replace(/[ ()-]/g, "")}` }
        : { ok: false, reason: "That phone number doesn't look right." };
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: kind === "image" ? "Use a full image link starting with https://" : "Use a full link starting with https://" };
  }
  const allowed = kind === "image" ? ["https:"] : ["https:", "http:"];
  if (!allowed.includes(parsed.protocol)) {
    return { ok: false, reason: kind === "image" ? "Images must use https:// links." : "Only https, http, mailto and tel links are allowed." };
  }
  if (!parsed.hostname.includes(".") && parsed.hostname !== "localhost") {
    return { ok: false, reason: "That link has no domain." };
  }
  if (parsed.username || parsed.password) return { ok: false, reason: "Links can't contain a username or password." };
  return { ok: true, url: parsed.href };
}

function decodeSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
