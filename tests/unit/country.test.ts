import { describe, expect, it } from "vitest";
import { countryOf } from "@/lib/country";
import { applyFilters, defaultFilters } from "@/lib/filters";
import { buildLead } from "@/lib/leads";
import { buildQueue, queueForCountry, queueOrder } from "@/lib/queue";
import type { LeadOutreach, RawLead, TeamLead } from "@/types/lead";

const at = (city: string, phone: string | null = null, mapsUrl = "https://maps.example.com/x") => countryOf({ city, phone, mapsUrl });

describe("countryOf", () => {
  it("goes by the dialling code first, so shared city names don't matter", () => {
    expect(at("Worcester", "+1 508-555-0100")).toBe("US");
    expect(at("Worcester", "+44 1905 496 000")).toBe("GB");
    expect(at("Boston", "0044 1205 496000")).toBe("GB");
    expect(at("Dublin", "+353 1 555 0100")).toBe("OTHER");
  });

  it("falls back to the city, then the Maps pin", () => {
    expect(at("Atlanta, GA")).toBe("US");
    expect(at("Cardiff, Wales")).toBe("GB");
    expect(at("Leeds", "0113 496 0000")).toBe("GB");
    expect(at("Boston", null, "https://maps.example.com/!3d42.35!4d-71.06")).toBe("US");
    expect(at("Boston", null, "https://maps.example.com/!3d52.97!4d-0.02")).toBe("GB");
    expect(at("Boston")).toBe("OTHER");
  });
});

describe("switching country", () => {
  const make = (id: string, phone: string): TeamLead & { searchText: string } => ({
    ...buildLead(
      {
        name: id, city: "Worcester", mapsUrl: `https://maps.example.com/${id}`, websiteUrl: null,
        outreach: { phone, emails: [], otherPeople: [] } as unknown as LeadOutreach,
      } as RawLead,
      id,
    ),
    workflow: {
      pipelineStatus: "new", assignee: null, attemptCount: 0, lastOutcome: null, lastCallAt: null, skippedAt: null,
      addedAt: new Date(0), followUp: null, reviewRequested: false, archived: false, version: 1,
    },
  });
  const leads = [make("uk", "+44 1905 496 000"), make("us", "+1 508-555-0100")];

  it("narrows the queue and the list to one country", () => {
    const queue = buildQueue(leads);
    expect(queueOrder(queueForCountry(queue, "US"))).toEqual(["us"]);
    expect(queueOrder(queueForCountry(queue, "GB"))).toEqual(["uk"]);
    expect(queueOrder(queueForCountry(queue, null))).toHaveLength(2);
    expect(applyFilters(leads, { ...defaultFilters(), country: "US" }).map((l) => l.id)).toEqual(["us"]);
  });
});
