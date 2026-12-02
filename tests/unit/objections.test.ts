import { describe, expect, it } from "vitest";

import { objectionsFor } from "@/lib/objections";

describe("objectionsFor", () => {
  it("leads with the no-website answers for a business without a site", () => {
    const list = objectionsFor({ status: "NO_WEBSITE" }, null);
    expect(list[0].says).toBe("We don't need a website");
    expect(list.some((o) => o.says === "We already have someone for our website")).toBe(false);
  });

  it("names the lead's worst website problem in the replies", () => {
    const list = objectionsFor({ status: "POOR" }, "the site isn't secure");
    expect(list.find((o) => o.says === "We already have someone for our website")?.reply).toContain("I noticed the site isn't secure.");
    expect(list.every((o) => !o.reply.includes("{problem}"))).toBe(true);
  });

  it("falls back to a general description when nothing specific was found", () => {
    const list = objectionsFor({ status: "POOR" }, null);
    expect(list.every((o) => !o.reply.includes("{problem}"))).toBe(true);
    expect(list.some((o) => o.reply.includes("stop Google showing it properly"))).toBe(true);
  });
});
