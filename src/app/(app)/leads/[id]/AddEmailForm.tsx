"use client";

import { useId, useState, useTransition } from "react";

import { buttonSecondary, input } from "@/components/ui/styles";
import { looksLikeEmail } from "@/lib/email/outreach";

import { addContactEmailAction } from "./actions";

/**
 * Save an email address the caller found for this business. It's stored on
 * the lead (not just this email), so it's there for every later email too.
 */
export default function AddEmailForm({ leadId, onAdded }: { leadId: string; onAdded?: (address: string) => void }) {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function save() {
    const address = value.trim().toLowerCase();
    if (!address || saving) return;
    if (!looksLikeEmail(address)) {
      setError("That email address doesn't look right.");
      return;
    }
    setError(null);
    startSaving(async () => {
      const result = await addContactEmailAction({ leadId, address });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setValue("");
      setSaved(result.added ? `Saved ${result.address}.` : `${result.address} is already saved.`);
      onAdded?.(result.address);
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-slate-600">
        Add an email address
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="email"
          className={`${input} min-w-0 flex-1`}
          value={value}
          placeholder="name@business.com"
          autoComplete="off"
          maxLength={254}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
            setSaved(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          }}
          aria-invalid={!!error}
        />
        <button type="button" className={buttonSecondary} onClick={save} disabled={saving || !value.trim()}>
          {saving ? "Saving…" : "Save email"}
        </button>
      </div>
      {error && (
        <p className="text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
      {saved && !error && (
        <p className="text-xs text-emerald-700" role="status">
          {saved}
        </p>
      )}
    </div>
  );
}
