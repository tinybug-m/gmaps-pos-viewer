"use client";

import { useOptimistic, useTransition } from "react";

import CountrySwitch from "@/components/CountrySwitch";
import type { Country, CountryCounts } from "@/lib/country";

import { setQueueCountryAction } from "./actions";

export default function QueueCountrySwitch({ value, counts }: { value: Country | null; counts: CountryCounts }) {
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(value);
  return (
    <CountrySwitch
      value={current}
      counts={counts}
      disabled={pending}
      onChange={(country) =>
        startTransition(async () => {
          setCurrent(country);
          await setQueueCountryAction(country);
        })
      }
    />
  );
}
