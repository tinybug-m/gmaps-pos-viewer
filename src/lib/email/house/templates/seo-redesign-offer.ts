// SEO package with a free full website redesign: a first email to a business.
//
// Built on homepage-redesign.ts (the studio's newest template, a first email
// to a business): the same header, the same single text section in the same
// voice ("Hi …, I'm … from Chinvat Bridge", bold offer line, reply "yes",
// no pressure), and the same closing with the pass-it-on line, signature,
// website and WhatsApp, and the "not for you" postscript. Only the offer
// changed. The sender's name replaces "Artin" so any colleague can send it.
import type { EmailDoc } from "../schema";
import { content, header, link, r, text } from "./helpers";

export const seoRedesignOffer: EmailDoc = {
  version: 2,
  templateId: "seo-redesign-offer",
  name: "SEO Package — Free Website Redesign",
  subject: "A free website redesign for [Business Name]",
  preheader: "Hi [First Name], I'm [Your name] from Chinvat Bridge.",
  sections: [
    header(),
    content("intro", "", "", [
      text(
        "intro-text",
        "Hi [First Name],",
        "I'm [Your name] from Chinvat Bridge. I had a look at [Business Name]'s website and noticed a few things we think could be improved: [Insert problems].",
        [
          { text: "We're a small startup helping businesses get more out of their online presence, and right now we're offering " },
          { text: "an SEO package that includes a FREE full website redesign", bold: true },
          { text: "." },
        ],
        "That means a fresh, modern website for [Business Name], plus the technical SEO fixes and ongoing SEO work that help more customers in [City] find you on Google.",
        [
          { text: "Would you be up for hearing more? Just reply " },
          { text: '"yes"', bold: true },
          { text: " and we'll take it from there — no pressure!" },
        ],
      ),
    ]),
    {
      id: "closing",
      kind: "closing",
      paragraphs: [r("And if someone else looks after the website, feel free to pass this on to them.")],
      signOff: "Cheers,",
      name: "[Your name]",
      company: "Chinvat Bridge",
      contact: [link("https://chinvatbridge.com", "https://chinvatbridge.com"), r("WhatsApp: [Your Business WhatsApp Number]")],
      postscript: [r("If it's not for you, just let me know.")],
    },
  ],
};
