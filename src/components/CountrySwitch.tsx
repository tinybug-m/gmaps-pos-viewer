"use client";

import { COUNTRIES, COUNTRY_LABEL, type Country, type CountryCounts } from "@/lib/country";

/** All / UK / USA, with how many leads each has. Hidden while there is only one country to show. */
export default function CountrySwitch({
  value,
  counts,
  onChange,
  disabled = false,
}: {
  value: Country | null;
  counts: CountryCounts;
  onChange: (country: Country | null) => void;
  disabled?: boolean;
}) {
  const shown = COUNTRIES.filter((c) => counts[c] > 0 || c === value);
  if (shown.length < 2 && value === null) return null;
  const total = COUNTRIES.reduce((n, c) => n + counts[c], 0);
  const options = [
    { key: null, label: "All countries", count: total },
    ...shown.map((c) => ({ key: c, label: COUNTRY_LABEL[c], count: counts[c] })),
  ];

  return (
    <div role="group" aria-label="Country" className="inline-flex w-fit flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1">
      {options.map(({ key, label, count }) => (
        <button
          key={label}
          type="button"
          aria-pressed={value === key}
          disabled={disabled}
          onClick={() => value !== key && onChange(key)}
          className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-slate-700 ${
            value === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          {label} <span className="font-medium tabular-nums text-slate-600">{count.toLocaleString("en-GB")}</span>
        </button>
      ))}
    </div>
  );
}
