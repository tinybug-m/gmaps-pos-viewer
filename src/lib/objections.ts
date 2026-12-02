import type { Lead } from "@/types/lead";

/**
 * Short answers to the pushback callers hear most, shown on the lead page.
 * They are a starting point: edit the wording here to match how the team
 * sells. `{problem}` is replaced with the lead's worst website finding, in
 * an owner's words.
 */
export interface Objection {
  says: string;
  reply: string;
}

const COMMON: Objection[] = [
  {
    says: "Just send me an email",
    reply:
      "Happy to. So it's useful, who should it go to? I'll put what I found in it, and give you a quick call later this week to see if it's worth a chat.",
  },
  {
    says: "I'm busy right now",
    reply: "No problem, I'll be quick another time. Is a morning or an afternoon better for you? (Book the callback.)",
  },
  {
    says: "How much does it cost?",
    reply:
      "It depends on what the site needs, which is why we start with a free review. Right now our SEO package includes a free website redesign. Can I book 15 minutes to walk you through it?",
  },
  {
    says: "Not interested",
    reply: "Understood. Before I go, is it the timing, or is the website just not a priority? (If it's timing, book a callback.)",
  },
];

const HAS_SITE: Objection[] = [
  {
    says: "We already have someone for our website",
    reply:
      "That's good, I'm not asking you to switch. I noticed {problem}. Would it help if I emailed what I found so your web person can take a look?",
  },
  {
    says: "We get enough work from word of mouth",
    reply:
      "Good to hear. Most people who get a recommendation still Google you before they ring, and at the moment {problem}, so some of them end up with a competitor.",
  },
  {
    says: "We tried SEO before and it didn't work",
    reply:
      "That's a common story. We start with fixes you can see for yourself. For example, {problem}. You can judge us on results rather than promises.",
  },
];

const NO_SITE: Objection[] = [
  {
    says: "We don't need a website",
    reply:
      "Most customers check Google before they call. Without a site they only see your Maps listing, and competitors with a site get those clicks. We build it for you; there's nothing technical for you to do.",
  },
  {
    says: "We get enough work from word of mouth",
    reply:
      "That's great. People who hear about you still look you up first, and a simple site with your reviews and services turns more of those lookups into calls.",
  },
];

const FALLBACK_PROBLEM = "a couple of things on your site stop Google showing it properly";

export function objectionsFor(lead: Pick<Lead, "status">, problem: string | null): Objection[] {
  const specific = lead.status === "NO_WEBSITE" ? NO_SITE : HAS_SITE;
  return [...specific, ...COMMON].map((o) => ({ ...o, reply: o.reply.replaceAll("{problem}", problem ?? FALLBACK_PROBLEM) }));
}
