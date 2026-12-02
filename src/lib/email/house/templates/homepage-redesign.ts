// Vendored from email-template-studio (src/house/templates/homepage-redesign.ts), the Chinvat Bridge house emails.
// Keep it identical to the studio so the design stays one design; see ./README.md.
// Free homepage redesign: a first email to a business, offering to redesign
// its homepage for free, with 33% off the two-month package. The words are
// Artin's own and are kept exactly. No footer: the website is in the signature.
import type { EmailDoc } from "../schema";
import { content, header, link, r, text } from "./helpers";

export const homepageRedesign: EmailDoc = {
  version: 2,
  templateId: "homepage-redesign",
  name: "Free Homepage Redesign — 33% Off Offer",
  subject: "Free homepage redesign for [Business Name]",
  preheader: "Hi [First Name], I'm Artin from Chinvat Bridge.",
  sections: [
    header(),
    content("intro", "", "", [
      text(
        "intro-text",
        "Hi [First Name],",
        "I'm Artin from Chinvat Bridge. I had a look at [Business Name]'s website and noticed a few things we think could be improved: [Insert problems].",
        "We're a small startup helping businesses get more out of their online presence, and we'd love to redesign your homepage for free so you can see what we could do.",
        [
          { text: "If you like it, we're also offering an exclusive " },
          { text: "33% off our two-month package", bold: true },
          { text: ", which includes a full website redesign, technical SEO fixes, and two months of SEO." },
        ],
        [
          { text: "Would you be up for seeing what we come up with? Just reply " },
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
      name: "Artin",
      company: "Chinvat Bridge",
      contact: [link("https://chinvatbridge.uk", "https://chinvatbridge.uk"), r("WhatsApp: [Your Business WhatsApp Number]")],
      postscript: [r("If it's not for you, just let me know.")],
    },
  ],
};
