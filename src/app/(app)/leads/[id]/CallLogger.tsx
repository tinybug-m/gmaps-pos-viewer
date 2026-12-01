"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore, useTransition } from "react";

import { GROUP_TONE } from "@/components/OutcomeChip";
import { useAnnounce } from "@/components/RecentAction";
import FormMessage from "@/components/ui/FormMessage";
import { buttonPrimary, buttonSecondary, card, input, label } from "@/components/ui/styles";
import { formatDateTime } from "@/lib/time";
import {
  checkTransition,
  isQuickOutcome,
  isTerminal,
  needsReview,
  OUTCOME_GROUP_OF,
  OUTCOME_GROUPS,
  OUTCOME_HINT,
  OUTCOME_LABEL,
  OUTCOME_ORDER,
  PIPELINE_LABEL,
  PIPELINE_STATUSES,
  requiresFollowUp,
  SKIP_REASON_LABEL,
  SKIP_REASONS,
  suggestedStatus,
  type CallOutcome,
  type PipelineStatus,
  type Role,
  type SkipReason,
} from "@/lib/workflow";

import { logCallAction, skipLeadAction, undoCallAction, undoSkipAction } from "./actions";
import FollowUpPicker from "./FollowUpPicker";

/**
 * Record what happened on a call, built to be used with a phone in the
 * other hand:
 *
 * - Outcomes sit in four coloured groups (unanswered, positive, reached but
 *   no result, rejected), each with a one-line hint. Keys 1–9 follow the
 *   screen order.
 * - Outcomes with nothing more to decide save on a single tap. Anything that
 *   needs a date or closes the lead opens a short confirm step first.
 * - Notes are typed while talking and saved with whichever outcome is tapped.
 * - Every save can be undone: the undo bar (also Ctrl/⌘+Z) follows you to
 *   the next lead, and the panel keeps an Undo link while it's allowed.
 * - Skipping is not an outcome. It sits apart, below, and asks for a reason.
 */

type Undoable = { kind: "call" | "skip"; id: string; at: Date; label: string };

/** A choice between keeping the lead open or closing it, for outcomes where either is common. */
function choicesFor(outcome: CallOutcome, status: PipelineStatus): { status: PipelineStatus; title: string; hint: string }[] | null {
  const keep = status === "new" ? "in_progress" : status;
  if (outcome === "not_interested") {
    return [
      { status: keep, title: "Keep in my queue", hint: "Try them again another time" },
      { status: "closed_lost", title: "Close as lost", hint: "They won't buy; stop calling" },
    ];
  }
  if (outcome === "wrong_number") {
    return [
      { status: "invalid", title: "Close as invalid", hint: "The number doesn't belong to this business" },
      { status: keep, title: "Keep it open", hint: "I'll find another number" },
    ];
  }
  return null;
}

function consequence(from: PipelineStatus, to: PipelineStatus): string {
  if (to === from) return `The lead stays ${PIPELINE_LABEL[to].toLowerCase()}.`;
  if (to === "do_not_call") return "Closes the lead for good. It leaves your queue, and only an admin can reopen it.";
  if (isTerminal(to)) return `Closes the lead as ${PIPELINE_LABEL[to].toLowerCase()}. It leaves your queue.`;
  return `Moves the lead to ${PIPELINE_LABEL[to].toLowerCase()}.${needsReview(to) ? " A supervisor will review it." : ""}`;
}

// "Open the next lead after saving" is a personal preference, kept in this browser.
const ADVANCE_KEY = "callLogger.advance";
const advanceListeners = new Set<() => void>();
function useAdvancePreference(): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      advanceListeners.add(cb);
      return () => advanceListeners.delete(cb);
    },
    () => localStorage.getItem(ADVANCE_KEY) !== "0",
    () => true,
  );
  return [
    value,
    (v) => {
      localStorage.setItem(ADVANCE_KEY, v ? "1" : "0");
      advanceListeners.forEach((cb) => cb());
    },
  ];
}

export default function CallLogger({
  leadId,
  leadName,
  version,
  status,
  role,
  nextLeadId,
  undoable,
}: {
  leadId: string;
  leadName: string;
  version: number;
  status: PipelineStatus;
  role: Role;
  nextLeadId: string | null;
  undoable: Undoable | null;
}) {
  const router = useRouter();
  const announce = useAnnounce();
  const notesId = useId();
  const statusId = useId();
  const skipNoteId = useId();
  const [step, setStep] = useState<CallOutcome | null>(null);
  const [chosenStatus, setChosenStatus] = useState<PipelineStatus>(status);
  const [followUpAt, setFollowUpAt] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [skipOpen, setSkipOpen] = useState(false);
  const [skipReason, setSkipReason] = useState<SkipReason | null>(null);
  const [skipNote, setSkipNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<CallOutcome | "step" | "skip" | "undo" | null>(null);
  const [pending, startTransition] = useTransition();
  const [advance, setAdvance] = useAdvancePreference();

  const busy = pending || saving !== null;
  const goesNext = advance && nextLeadId !== null;
  // After a refresh the lead may have moved on; fall back to its current status instead of submitting one no longer offered.
  const allowedStatuses = PIPELINE_STATUSES.filter((s) => checkTransition(status, s, role).ok);
  const newStatus = allowedStatuses.includes(chosenStatus) ? chosenStatus : status;
  const needsDate = step !== null && requiresFollowUp(step, newStatus);
  const canSaveStep = step !== null && (!needsDate || followUpAt !== null) && !busy;
  const choices = step ? choicesFor(step, status)?.filter((c) => allowedStatuses.includes(c.status)) : null;

  function reset() {
    setStep(null);
    setNotes("");
    setFollowUpAt(null);
    setChosenStatus(status);
  }

  function save(outcome: CallOutcome, toStatus: PipelineStatus, followUp: Date | null, marker: CallOutcome | "step") {
    setError(null);
    setSaving(marker);
    startTransition(async () => {
      const result = await logCallAction({
        leadId,
        outcome,
        newStatus: toStatus,
        notes: notes.trim() || undefined,
        followUpAt: followUp ?? undefined,
        version,
      });
      setSaving(null);
      if (!result.ok) {
        // Keep the draft; a conflict means the lead moved on, so show its new state.
        setError(result.message);
        if (result.code === "conflict") router.refresh();
        return;
      }
      announce({ kind: "call", id: result.callId, leadId, leadName, label: OUTCOME_LABEL[outcome] });
      if (goesNext) router.push(`/leads/${nextLeadId}`);
      else reset();
    });
  }

  function pick(outcome: CallOutcome) {
    if (busy) return;
    setError(null);
    setSkipOpen(false);
    const suggested = suggestedStatus(outcome, status);
    if (isQuickOutcome(outcome, status) && allowedStatuses.includes(suggested)) {
      save(outcome, suggested, null, outcome);
      return;
    }
    setStep(outcome);
    setChosenStatus(suggested);
    setFollowUpAt(null);
  }

  function saveStep() {
    if (!step || !canSaveStep) return;
    save(step, newStatus, isTerminal(newStatus) ? null : followUpAt, "step");
  }

  function skip() {
    if (!skipReason || busy || (skipReason === "other" && !skipNote.trim())) return;
    setError(null);
    setSaving("skip");
    startTransition(async () => {
      const result = await skipLeadAction({ leadId, reason: skipReason, note: skipNote.trim() || undefined, version });
      setSaving(null);
      if (!result.ok) {
        setError(result.message);
        if (result.code === "conflict") router.refresh();
        return;
      }
      announce({ kind: "skip", id: result.skipId, leadId, leadName, label: `Skipped: ${SKIP_REASON_LABEL[skipReason]}` });
      if (nextLeadId) router.push(`/leads/${nextLeadId}`);
      else {
        setSkipOpen(false);
        setSkipReason(null);
        setSkipNote("");
      }
    });
  }

  function undoLast() {
    if (!undoable || busy) return;
    setError(null);
    setSaving("undo");
    startTransition(async () => {
      const result = undoable.kind === "call" ? await undoCallAction({ callId: undoable.id }) : await undoSkipAction({ skipId: undoable.id });
      setSaving(null);
      if (!result.ok) setError(result.message);
    });
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        // Inside another form (a note, a correction) the shortcut belongs to that form.
        if (target.closest("form") || !step) return;
        e.preventDefault();
        saveStep();
        return;
      }
      if (e.key === "Escape" && (step || skipOpen)) {
        if (target.closest("form")) return;
        setStep(null);
        setSkipOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || target.closest("input, textarea, select, [contenteditable], dialog")) return;
      if (step || skipOpen) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= OUTCOME_ORDER.length) pick(OUTCOME_ORDER[n - 1]);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <section className={`${card} flex flex-col gap-4 p-4`} aria-labelledby="log-call-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="log-call-heading" className="text-sm font-semibold text-slate-800">
          Log a call
        </h2>
        {undoable && (
          <p className="text-xs text-slate-600" data-testid="last-saved">
            Last saved: <strong className="font-medium text-slate-800">{undoable.label}</strong>, {formatDateTime(undoable.at)} ·{" "}
            <button type="button" onClick={undoLast} disabled={busy} className="font-medium text-slate-800 underline hover:text-slate-950 disabled:opacity-60">
              {saving === "undo" ? "Undoing…" : "Undo"}
            </button>
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={notesId} className={label}>
          Notes <span className="font-normal text-slate-500">(optional, saved with the outcome you pick)</span>
        </label>
        <textarea
          id={notesId}
          rows={2}
          maxLength={5000}
          className={input}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Who you spoke to, what they said…"
        />
      </div>

      {step === null ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-600">
            Tap what happened. Outcomes without <span aria-hidden>›</span>
            <span className="sr-only">an arrow</span> save straight away; every save can be undone.
          </p>
          {OUTCOME_GROUPS.map((group) => {
            const tone = GROUP_TONE[group.key];
            return (
              <fieldset key={group.key} className="flex flex-col gap-1.5">
                <legend className="mb-1.5 text-xs">
                  <span className={`font-semibold uppercase tracking-wide ${tone.legend}`}>{group.label}</span>
                  <span className="text-slate-600"> · {group.description}</span>
                </legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {group.outcomes.map((o) => {
                    const key = OUTCOME_ORDER.indexOf(o) + 1;
                    const quick = isQuickOutcome(o, status);
                    return (
                      <button
                        key={o}
                        type="button"
                        onClick={() => pick(o)}
                        disabled={busy}
                        aria-keyshortcuts={String(key)}
                        aria-describedby={`${o}-hint`}
                        className={`group flex min-h-14 items-start gap-2 rounded-md border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800 disabled:cursor-wait disabled:opacity-70 ${tone.button}`}
                      >
                        <kbd className="mt-0.5 rounded border border-current/30 px-1 text-[11px] leading-4 opacity-80" aria-hidden>
                          {key}
                        </kbd>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-sm font-semibold">
                            {saving === o ? "Saving…" : OUTCOME_LABEL[o]}
                            {!quick && (
                              <span aria-hidden className="ml-1">
                                ›
                              </span>
                            )}
                          </span>
                          <span id={`${o}-hint`} className="text-xs opacity-80">
                            {OUTCOME_HINT[o]}
                            {!quick && <span className="sr-only"> (asks one more question)</span>}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-4 rounded-md border border-slate-200 p-3" role="group" aria-labelledby="step-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="step-heading" className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <span className={`rounded-md border px-2 py-1 ${GROUP_TONE[OUTCOME_GROUP_OF[step]].selected}`}>{OUTCOME_LABEL[step]}</span>
              <span className="font-normal text-slate-600">{OUTCOME_HINT[step]}</span>
            </h3>
            <button type="button" onClick={() => setStep(null)} className="text-sm font-medium text-slate-600 underline hover:text-slate-900">
              Pick a different outcome
            </button>
          </div>

          {choices && choices.length > 1 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium text-slate-700">What now?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {choices.map((c) => (
                  <label
                    key={c.status}
                    className={`flex cursor-pointer flex-col rounded-md border px-3 py-2 text-sm has-[:checked]:border-slate-800 has-[:checked]:ring-1 has-[:checked]:ring-slate-800 ${
                      isTerminal(c.status) ? "border-rose-200" : "border-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-2 font-medium text-slate-800">
                      <input type="radio" name="call-choice" checked={newStatus === c.status} onChange={() => setChosenStatus(c.status)} />
                      {c.title}
                    </span>
                    <span className="pl-5 text-xs text-slate-600">{c.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <p className={`text-sm ${isTerminal(newStatus) && newStatus !== status ? "font-medium text-rose-800" : "text-slate-700"}`}>
            {consequence(status, newStatus)}
          </p>

          {!isTerminal(newStatus) && (
            <>
              {needsDate && step !== "callback_requested" && (
                <p className="text-sm text-slate-700">This lead is waiting for a callback, so it needs a new time to try again.</p>
              )}
              <FollowUpPicker value={followUpAt} onChange={setFollowUpAt} required={needsDate} />
            </>
          )}

          <details className="text-sm">
            <summary className="cursor-pointer text-slate-600 hover:text-slate-900">Set a different status</summary>
            <div className="mt-2 flex flex-col gap-1">
              <label htmlFor={statusId} className={label}>
                Lead status after this call
              </label>
              <select id={statusId} className={input} value={newStatus} onChange={(e) => setChosenStatus(e.target.value as PipelineStatus)}>
                {allowedStatuses.map((s) => (
                  <option key={s} value={s}>
                    {PIPELINE_LABEL[s]}
                    {s === status ? " (unchanged)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={
                newStatus === "do_not_call" && status !== "do_not_call"
                  ? "inline-flex items-center justify-center rounded-md bg-rose-800 px-3 py-2 text-sm font-medium text-white hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-800 disabled:cursor-not-allowed disabled:opacity-60"
                  : buttonPrimary
              }
              disabled={!canSaveStep}
              onClick={saveStep}
            >
              {saving === "step" ? "Saving…" : `Save${newStatus === "do_not_call" && status !== "do_not_call" ? ": do not call" : ""}${goesNext ? " & next" : ""}`}
            </button>
            <button type="button" className={buttonSecondary} onClick={() => setStep(null)} disabled={busy}>
              Cancel
            </button>
            <span className="text-xs text-slate-500">
              {needsDate && !followUpAt ? "Pick a follow-up time to save." : "Ctrl+Enter saves · Esc cancels"}
            </span>
          </div>
        </div>
      )}

      <FormMessage error={error} />

      {nextLeadId && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={advance} onChange={(e) => setAdvance(e.target.checked)} />
          Open the next lead after saving
        </label>
      )}

      <div className="border-t border-dashed border-slate-300 pt-3">
        {!skipOpen ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-slate-600">Not calling this lead now?</span>
            <button
              type="button"
              onClick={() => {
                setSkipOpen(true);
                setStep(null);
              }}
              disabled={busy}
              className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 underline decoration-dotted hover:text-slate-900"
            >
              Skip this lead…
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3" role="group" aria-labelledby="skip-heading">
            <div>
              <h3 id="skip-heading" className="text-sm font-semibold text-slate-800">
                Skip without calling
              </h3>
              <p className="text-xs text-slate-600">
                Not a call: nothing is counted. The lead moves to the end of your queue until you call it.
              </p>
            </div>
            <fieldset className="grid gap-1.5 sm:grid-cols-2">
              <legend className="sr-only">Why are you skipping it?</legend>
              {SKIP_REASONS.map((r) => (
                <label key={r} className="flex items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 has-[:checked]:border-slate-800">
                  <input type="radio" name="skip-reason" checked={skipReason === r} onChange={() => setSkipReason(r)} />
                  {SKIP_REASON_LABEL[r]}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-col gap-1">
              <label htmlFor={skipNoteId} className={label}>
                Note {skipReason === "other" ? <span className="text-red-700">(required)</span> : <span className="font-normal text-slate-500">(optional)</span>}
              </label>
              <input id={skipNoteId} className={input} maxLength={500} value={skipNote} onChange={(e) => setSkipNote(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonSecondary}
                disabled={!skipReason || busy || (skipReason === "other" && !skipNote.trim())}
                onClick={skip}
              >
                {saving === "skip" ? "Skipping…" : nextLeadId ? "Skip & go to next lead" : "Skip lead"}
              </button>
              <button type="button" className="px-2 text-sm font-medium text-slate-600 hover:text-slate-900" onClick={() => setSkipOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
