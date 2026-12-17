"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { COUNTRY_COOKIE, parseCountry } from "@/lib/country";
import { requireViewer } from "@/server/auth/session";

/** Remembers which country's leads this browser's queue shows. Null shows them all. */
export async function setQueueCountryAction(country: string | null): Promise<void> {
  await requireViewer();
  const jar = await cookies();
  const chosen = parseCountry(country);
  if (chosen) {
    jar.set(COUNTRY_COOKIE, chosen, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  } else jar.delete(COUNTRY_COOKIE);
  refresh();
}
