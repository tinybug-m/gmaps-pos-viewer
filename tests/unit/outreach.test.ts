import { describe, expect, it } from "vitest";
import { MARK } from "@/lib/email/house/render";
import { homepageRedesign } from "@/lib/email/house/templates/homepage-redesign";
import { seoRedesignOffer } from "@/lib/email/house/templates/seo-redesign-offer";
import {
  composeEmail,
  draftForLead,
  greetingName,
  leftoverPlaceholders,
  problemsSentence,
  recipientsFor,
  renderOutreach,
  toParagraphs,
  type OutreachSender,
} from "@/lib/email/outreach";
import { buildLead } from "@/lib/leads";
import type { LeadOutreach, RawLead } from "@/types/lead";
import { crawledPoor, crawlFailed, noWebsite } from "../fixtures/leads";

const sender: OutreachSender = { name: "Sam Example", company: "Chinvat Bridge", website: "https://chinvatbridge.com", whatsapp: "+44 20 7946 0999" };

const outreach = (o: Partial<LeadOutreach>): LeadOutreach => ({
  phone: null,
  phoneOwner: null,
  emails: [],
  shouldCall: null,
  callPriority: null,
  tier: null,
  confidence: null,
  pitchAngle: null,
  callNote: null,
  askFor: null,
  decisionMaker: null,
  otherPeople: [],
  legalForm: null,
  ...o,
});

const lead = (raw: object, o?: Partial<LeadOutreach>) => ({ ...buildLead(raw as RawLead, "x"), outreach: o ? outreach(o) : null });

describe("the outreach template", () => {
  it("keeps the structure of the studio's homepage-redesign template", () => {
    const shape = (d: typeof homepageRedesign) =>
      d.sections.map((s) => (s.kind === "content" ? `content:${s.parts.map((p) => p.kind).join(",")}` : s.kind));
    expect(shape(seoRedesignOffer)).toEqual(shape(homepageRedesign));
    const closing = (d: typeof homepageRedesign) => d.sections.find((s) => s.kind === "closing")!;
    expect(closing(seoRedesignOffer)).toMatchObject({
      signOff: "Cheers,",
      company: "Chinvat Bridge",
      postscript: (closing(homepageRedesign) as { postscript: unknown }).postscript,
    });
  });

  it("leads with the offer in bold: an SEO package with a FREE full website redesign", () => {
    const html = renderOutreach(draftForLead(lead(crawledPoor), sender), sender).html;
    expect(html).toMatch(/<strong[^>]*>an SEO package with a FREE full website redesign<\/strong>/);
    expect(html).toContain(MARK);
  });
});

describe("draftForLead", () => {
  it("fills in the business, city, sender and plain-English website problems", () => {
    const d = draftForLead(lead(crawledPoor, { decisionMaker: { name: "Jordan Test", role: "Owner", email: "jordan@acme.example.com", phone: null } }), sender);
    expect(d.subject).toBe("A free website redesign for Acme Plumbing & Heating");
    expect(d.message).toMatch(/^Hi Jordan,\n\nI'm Sam from Chinvat Bridge\. I had a look at Acme Plumbing & Heating's website/);
    expect(d.message).toContain("the homepage has no page title for Google to show, there's no description for Google to show under your listing and");
    expect(d.message).toContain("customers in Testford");
    expect(d.message).toContain("**an SEO package with a FREE full website redesign**");
    expect(leftoverPlaceholders(d)).toEqual([]);
  });

  it("greets 'there' without a person's name, and says so when there's no website", () => {
    const d = draftForLead(lead(noWebsite), sender);
    expect(d.message).toMatch(/^Hi there,/);
    expect(d.message).toContain("noticed you don't have a website yet");
    expect(d.message).toContain("including a professional website, technical SEO");
  });

  it("explains an unreachable site in plain words", () => {
    expect(draftForLead(lead(crawlFailed), sender).message).toContain("the website didn't load when I tried to visit it");
  });

  it("stays general, with nothing left to fill in, when nothing useful is known about the website", () => {
    const d = draftForLead(lead({ ...crawledPoor, issues: ["Title length is 72 characters"] }), sender);
    expect(leftoverPlaceholders(d)).toEqual([]);
    expect(d.message).toContain("spotted a few ways it could bring in more customers from Google.");
  });

  it("prefers the researcher's own words about the website", () => {
    expect(problemsSentence({ issues: [], websiteIssue: "Outdated design and no online booking." })).toBe("outdated design and no online booking");
    // Real exports carry verdict codes, which must never reach a draft as-is.
    expect(problemsSentence({ issues: [], websiteIssue: "DEAD_WEBSITE" })).toBe("the website didn't load when I tried to visit it");
    expect(problemsSentence({ issues: [], websiteIssue: "WEAK_WEBSITE" })).toBeNull();
    expect(problemsSentence({ issues: [], websiteIssue: "SOMETHING_NEW" })).toBeNull();
  });
});

describe("recipientsFor", () => {
  it("puts the decision maker first, drops duplicates and junk", () => {
    const r = recipientsFor({
      outreach: outreach({
        emails: ["Info@Acme.example.com", "not-an-email", "jordan@acme.example.com"],
        decisionMaker: { name: "Jordan", role: "Owner", email: "jordan@acme.example.com", phone: null },
        otherPeople: [{ name: "Alex", role: null, email: "alex@acme.example.com", phone: null }],
      }),
    });
    expect(r.map((x) => x.address)).toEqual(["jordan@acme.example.com", "info@acme.example.com", "alex@acme.example.com"]);
    expect(r[0].label).toBe("Jordan, Owner");
  });

  it("adds the addresses the team saved, after the imported ones and without repeats", () => {
    const r = recipientsFor({ outreach: outreach({ emails: ["info@acme.example.com"] }) }, [
      { address: "info@acme.example.com", by: { name: "Sam" } },
      { address: "owner@acme.example.com", by: { name: "Sam" } },
    ]);
    expect(r).toEqual([
      { address: "info@acme.example.com", label: "Business email" },
      { address: "owner@acme.example.com", label: "Added by Sam" },
    ]);
    expect(recipientsFor({ outreach: null }, [{ address: "a@b.example.com", by: { name: "Sam" } }])).toHaveLength(1);
  });

  it("doesn't greet a company as a person", () => {
    expect(greetingName({ outreach: outreach({ decisionMaker: { name: "Acme Ltd", role: null, email: null, phone: null } }) })).toBeNull();
  });
});

describe("composeEmail and rendering", () => {
  const base = { subject: "Hello", message: "Hi there,\n\nLine with **bold** and https://acme.example.com/page.", closing: "Thanks.", postscript: "" };

  it("turns blank lines into paragraphs, **…** into bold and addresses into links", () => {
    expect(toParagraphs(base.message)).toEqual([
      [{ text: "Hi there," }],
      [{ text: "Line with " }, { text: "bold", bold: true }, { text: " and " }, { text: "https://acme.example.com/page", href: "https://acme.example.com/page" }, { text: "." }],
    ]);
  });

  it("signs with the sender's name, website and WhatsApp, and uses the opening as the preheader", () => {
    const doc = composeEmail(base, sender);
    const closing = doc.sections.find((s) => s.kind === "closing")!;
    expect(closing).toMatchObject({ name: "Sam Example", company: "Chinvat Bridge" });
    const text = renderOutreach(base, sender).text;
    expect(text).toContain("Cheers,\nSam Example\nChinvat Bridge\nchinvatbridge.com\nWhatsApp: +44 20 7946 0999");
    expect(doc.preheader).toBe("Line with bold and https://acme.example.com/page.");
  });

  it("points every link and the logo at chinvatbridge.com, never the old .uk domain", () => {
    const r = renderOutreach(draftForLead(lead(crawledPoor), sender), sender);
    expect(r.html).toContain('href="https://chinvatbridge.com"');
    expect(r.html).toContain('src="https://www.chinvatbridge.com/brand/chinvat-bridge-mark.png"');
    expect(r.html + r.text).not.toMatch(/chinvatbridge\.uk/);
    expect(JSON.stringify(seoRedesignOffer)).not.toMatch(/chinvatbridge\.uk/);
  });

  it("escapes anything typed as HTML and strips line breaks from the subject", () => {
    const r = renderOutreach({ ...base, subject: "Hi\r\nBcc: x@example.com", message: "Hi,\n\n<script>alert(1)</script> <img src=x onerror=alert(1)>" }, sender);
    expect(r.html).not.toContain("<script>alert");
    expect(r.html).not.toContain("<img src=x");
    expect(r.html).toContain("&lt;script&gt;");
    expect(r.html).toContain("<title>Hi Bcc: x@example.com</title>");
  });

  it("refuses dangerous links instead of rendering them", () => {
    const r = renderOutreach({ ...base, message: "Hi,\n\nSee **javascript:alert(1)**" }, sender);
    expect(r.html).not.toContain('href="javascript:');
  });

  it("stays well under Gmail's clipping size", () => {
    expect(renderOutreach(draftForLead(lead(crawledPoor), sender), sender).sizeBytes).toBeLessThan(30 * 1024);
  });
});
