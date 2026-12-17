import type { TeamLead } from "@/types/lead";

export const COUNTRIES = ["GB", "US", "OTHER"] as const;
export type Country = (typeof COUNTRIES)[number];

export const COUNTRY_LABEL: Record<Country, string> = { GB: "UK", US: "USA", OTHER: "Other" };

/** Remembers the country a person is calling, so the queue and its Next button stay on it. */
export const COUNTRY_COOKIE = "leads-country";

export function parseCountry(value: unknown): Country | null {
  return COUNTRIES.find((c) => c === value) ?? null;
}

const US_STATE =
  /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])$/;
const UK_NATION = /,\s*(England|Scotland|Wales|Northern Ireland|UK|United Kingdom)$/i;

/**
 * Which country a lead is in. Exports carry no country field, so it comes
 * from the phone's dialling code, then the city ("Atlanta, GA"), then the
 * pin in the Maps link. +1 is treated as the US: we have no Canadian leads.
 */
export function countryOf(lead: { city: string; mapsUrl: string; phone?: string | null }): Country {
  const phone = (lead.phone ?? "").replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (phone.startsWith("+44")) return "GB";
  if (phone.startsWith("+1")) return "US";
  if (phone.startsWith("+")) return "OTHER";

  const city = lead.city.trim();
  if (US_STATE.test(city)) return "US";
  if (UK_NATION.test(city) || /^0\d{9,10}$/.test(phone)) return "GB";

  const pin = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(lead.mapsUrl);
  if (pin) {
    const [lat, lng] = [Number(pin[1]), Number(pin[2])];
    if (lat > 49.8 && lat < 61 && lng > -8.7 && lng < 1.9) return "GB";
    if (lat > 24 && lat < 49.5 && lng > -125 && lng < -66) return "US";
  }
  return "OTHER";
}

export type CountryCounts = Record<Country, number>;

export function countCountries(leads: Pick<TeamLead, "country">[]): CountryCounts {
  const counts: CountryCounts = { GB: 0, US: 0, OTHER: 0 };
  for (const l of leads) counts[l.country]++;
  return counts;
}
