"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { buttonPrimary, buttonSecondary, card, input, label } from "@/components/ui/styles";
import { leftoverPlaceholders, renderOutreach, type OutreachDraft, type OutreachSender, type Recipient } from "@/lib/email/outreach";
import { formatDateTime } from "@/lib/time";

import { sendLeadEmailAction } from "./actions";

/**
 * Write, review and send the outreach email from the lead page.
 *
 * The draft starts as the house template filled in from the lead. The
 * employee edits the words (never the design), sees the real email update
 * beside the form, then reviews it exactly as it will arrive before a
 * separate Send. Sending is one request with a fresh id, so a double click
 * can't send twice; the result lands in the lead's history.
 */

type Settings = { mode: "smtp" | "log" | "off"; from: string; sender: OutreachSender };
type LastEmail = { at: Date; to: string; by: string; subject: string } | null;
type Step = "edit" | "review" | "sent";

/** Recently emailed: the review step asks for a deliberate "send anyway". */
const RECENT_MS = 7 * 24 * 60 * 60_000;
const EMAIL_RE = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i;

export default function EmailComposer({
  leadId,
  leadName,
  initialDraft,
  recipients,
  settings,
  lastEmail,
  now,
}: {
  leadId: string;
  leadName: string;
  initialDraft: OutreachDraft;
  recipients: Recipient[];
  settings: Settings;
  lastEmail: LastEmail;
  now: Date;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const ids = { to: useId(), subject: useId(), message: useId(), closing: useId(), ps: useId(), help: useId() };
  const [draft, setDraft] = useState<OutreachDraft>(initialDraft);
  const [step, setStep] = useState<Step>("edit");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{ to: string; delivered: boolean } | null>(null);
  const [showText, setShowText] = useState(false);
  const [confirmRecent, setConfirmRecent] = useState(false);
  // The dialog's contents (and the preview, which loads the logo) exist only while it's open.
  const [isOpen, setIsOpen] = useState(false);
  const [sending, startSending] = useTransition();

  const rendered = useMemo(() => renderOutreach(draft, settings.sender), [draft, settings.sender]);
  const leftover = leftoverPlaceholders(draft);
  const toValid = EMAIL_RE.test(draft.to.trim());
  const problems = [
    ...(!draft.to.trim() ? ["Add the recipient's email address."] : !toValid ? ["The recipient's email address doesn't look right."] : []),
    ...(!draft.subject.trim() ? ["Add a subject."] : []),
    ...(!draft.message.trim() ? ["Write a message."] : []),
    ...rendered.warnings.map((w) => w.message),
  ];
  const ready = problems.length === 0 && leftover.length === 0;
  const recent = lastEmail && now.getTime() - lastEmail.at.getTime() < RECENT_MS ? lastEmail : null;
  const disabled = settings.mode === "off";

  const set = (field: keyof OutreachDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDraft((d) => ({ ...d, [field]: e.target.value }));

  function open() {
    if (step === "sent") {
      setDraft(initialDraft);
      setStep("edit");
      setSentInfo(null);
    }
    setError(null);
    setIsOpen(true);
    dialogRef.current?.showModal();
  }

  // The call panel asks for the email right after an "Interested" call.
  useEffect(() => {
    if (disabled) return;
    const onRequest = () => open();
    window.addEventListener("lead:write-email", onRequest);
    return () => window.removeEventListener("lead:write-email", onRequest);
  });

  function close() {
    if (sending) return;
    dialogRef.current?.close();
  }

  /** Jump to a leftover placeholder in the message so it can be typed over. */
  function selectPlaceholder(placeholder: string) {
    const el = messageRef.current;
    if (!el) return;
    const at = el.value.indexOf(placeholder);
    el.focus();
    if (at >= 0) el.setSelectionRange(at, at + placeholder.length);
  }

  function review() {
    if (!ready) return;
    setError(null);
    setConfirmRecent(false);
    setRequestId(crypto.randomUUID());
    setStep("review");
  }

  function send() {
    if (!requestId || sending || (recent && !confirmRecent)) return;
    setError(null);
    startSending(async () => {
      const result = await sendLeadEmailAction({
        leadId,
        requestId,
        to: draft.to.trim(),
        subject: draft.subject,
        message: draft.message,
        closing: draft.closing,
        postscript: draft.postscript,
      });
      if (!result.ok) {
        setError(result.message);
        // A failed attempt is final; trying again is a new attempt. A send still in flight keeps its id.
        if (result.code !== "conflict") setRequestId(crypto.randomUUID());
        return;
      }
      setSentInfo({ to: draft.to.trim(), delivered: result.delivered });
      setStep("sent");
    });
  }

  const preview = (
    <iframe
      title="Email preview"
      sandbox=""
      srcDoc={rendered.html}
      className="h-[560px] w-full rounded-md border border-slate-200 bg-white"
      data-testid="email-preview"
    />
  );

  return (
    <section className={`${card} flex flex-col gap-3 p-4`} aria-labelledby="email-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="email-heading" className="text-sm font-semibold text-slate-800">
          Email
        </h2>
        <button type="button" className={buttonSecondary} onClick={open} disabled={disabled}>
          Write email
        </button>
      </div>
      {lastEmail ? (
        <p className="text-xs text-slate-600">
          Last email: <span className="font-medium text-slate-800">{lastEmail.subject}</span> to {lastEmail.to}, {formatDateTime(lastEmail.at)} by{" "}
          {lastEmail.by}.
        </p>
      ) : (
        <p className="text-xs text-slate-600">The SEO package offer with a free website redesign, in the house email design, filled in for this business.</p>
      )}
      {settings.mode === "log" && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900">Development mode: emails are recorded here but not actually sent.</p>
      )}
      {disabled && <p className="text-xs text-slate-600">Email sending isn&apos;t set up on this server yet. Ask an admin.</p>}

      <dialog
        ref={dialogRef}
        aria-labelledby="compose-heading"
        className="m-auto w-[min(1200px,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] rounded-lg p-0 shadow-xl backdrop:bg-slate-900/50"
        onCancel={(e) => {
          if (sending) e.preventDefault();
        }}
        onClose={() => setIsOpen(false)}
      >
        {isOpen && (
          <div className="flex flex-col gap-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 id="compose-heading" className="text-lg font-semibold text-slate-800">
                  Email {leadName}
                </h2>
                <ol className="mt-1 flex gap-3 text-xs text-slate-500" aria-label="Steps">
                  <li className={step === "edit" ? "font-semibold text-slate-800" : ""} aria-current={step === "edit" ? "step" : undefined}>
                    1. Write
                  </li>
                  <li className={step === "review" ? "font-semibold text-slate-800" : ""} aria-current={step === "review" ? "step" : undefined}>
                    2. Review &amp; send
                  </li>
                </ol>
              </div>
              <button type="button" onClick={close} disabled={sending} className="rounded px-2 text-xl leading-none text-slate-500 hover:text-slate-900" aria-label="Close">
                ×
              </button>
            </div>

            {step === "edit" && (
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={ids.to} className={label}>
                      To
                    </label>
                    <input id={ids.to} type="email" className={input} value={draft.to} onChange={set("to")} autoComplete="off" list={`${ids.to}-list`} />
                    <datalist id={`${ids.to}-list`}>
                      {recipients.map((r) => (
                        <option key={r.address} value={r.address}>
                          {r.label}
                        </option>
                      ))}
                    </datalist>
                    {recipients.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {recipients.map((r) => (
                          <button
                            key={r.address}
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, to: r.address }))}
                            className={`rounded-full border px-2.5 py-0.5 text-xs ${draft.to === r.address ? "border-slate-800 bg-slate-800 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {recipients.length === 0 && <p className="text-xs text-slate-500">No email address on file for this business. Type one in.</p>}
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={ids.subject} className={label}>
                      Subject
                    </label>
                    <input id={ids.subject} className={input} value={draft.subject} onChange={set("subject")} maxLength={200} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={ids.message} className={label}>
                      Message
                    </label>
                    <textarea
                      ref={messageRef}
                      id={ids.message}
                      rows={12}
                      className={`${input} font-[inherit] leading-relaxed`}
                      value={draft.message}
                      onChange={set("message")}
                      aria-describedby={ids.help}
                      maxLength={10_000}
                    />
                    <p id={ids.help} className="text-xs text-slate-500">
                      A blank line starts a new paragraph. **Double asterisks** make words bold. Web addresses become links.
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={ids.closing} className={label}>
                      Closing line
                    </label>
                    <textarea id={ids.closing} rows={2} className={input} value={draft.closing} onChange={set("closing")} maxLength={1000} />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={ids.ps} className={label}>
                      After the signature
                    </label>
                    <input id={ids.ps} className={input} value={draft.postscript} onChange={set("postscript")} maxLength={1000} />
                  </div>
                  <p className="text-xs text-slate-600">
                    Signed: Cheers, {settings.sender.name} · {settings.sender.company} · {settings.sender.website}
                    {settings.sender.whatsapp ? ` · WhatsApp ${settings.sender.whatsapp}` : ""}
                  </p>

                  {(leftover.length > 0 || problems.length > 0) && (
                    <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
                      <p className="font-medium">Before you can send:</p>
                      <ul className="mt-1 list-disc pl-5">
                        {leftover.map((p) => (
                          <li key={p}>
                            Replace{" "}
                            <button type="button" className="font-mono underline" onClick={() => selectPlaceholder(p)}>
                              {p}
                            </button>{" "}
                            with the real words.
                          </li>
                        ))}
                        {problems.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={buttonPrimary} onClick={review} disabled={!ready}>
                      Review &amp; send →
                    </button>
                    <button type="button" className={buttonSecondary} onClick={close}>
                      Close
                    </button>
                    <button
                      type="button"
                      className="ml-auto text-xs font-medium text-slate-600 underline hover:text-slate-900"
                      onClick={() => setDraft(initialDraft)}
                    >
                      Start again from the template
                    </button>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-slate-700">Live preview</p>
                  {preview}
                </div>
              </div>
            )}

            {step === "review" && (
              <div className="flex flex-col gap-4">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-slate-50 px-4 py-3 text-sm">
                  <dt className="text-slate-500">From</dt>
                  <dd className="text-slate-800">{settings.from}</dd>
                  <dt className="text-slate-500">To</dt>
                  <dd className="font-medium text-slate-900">{draft.to.trim()}</dd>
                  <dt className="text-slate-500">Subject</dt>
                  <dd className="font-medium text-slate-900">{draft.subject.trim()}</dd>
                </dl>
                <div className="flex gap-3 text-sm">
                  <button type="button" onClick={() => setShowText(false)} className={showText ? "text-slate-600 underline" : "font-semibold text-slate-900"} aria-pressed={!showText}>
                    Designed email
                  </button>
                  <button type="button" onClick={() => setShowText(true)} className={showText ? "font-semibold text-slate-900" : "text-slate-600 underline"} aria-pressed={showText}>
                    Plain-text version
                  </button>
                </div>
                {showText ? (
                  <pre className="h-[560px] overflow-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white p-4 font-sans text-sm text-slate-800">
                    {rendered.text}
                  </pre>
                ) : (
                  preview
                )}
                {recent && (
                  <label className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    <input type="checkbox" className="mt-1" checked={confirmRecent} onChange={(e) => setConfirmRecent(e.target.checked)} />
                    <span>
                      {recent.by} already emailed {recent.to} on {formatDateTime(recent.at)} (&ldquo;{recent.subject}&rdquo;). Send this one anyway.
                    </span>
                  </label>
                )}
                {settings.mode === "log" && (
                  <p className="text-xs text-sky-900">Development mode: this will be recorded in the history, but not actually sent.</p>
                )}
                {error && (
                  <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={buttonPrimary} onClick={send} disabled={sending || (!!recent && !confirmRecent)}>
                    {sending ? "Sending…" : error ? "Try again" : `Send to ${draft.to.trim()}`}
                  </button>
                  <button type="button" className={buttonSecondary} onClick={() => setStep("edit")} disabled={sending}>
                    ← Back to edit
                  </button>
                </div>
              </div>
            )}

            {step === "sent" && sentInfo && (
              <div className="flex flex-col items-start gap-3 py-6" role="status">
                <p className="text-lg font-semibold text-emerald-800">
                  {sentInfo.delivered ? `✓ Email sent to ${sentInfo.to}` : `✓ Email recorded for ${sentInfo.to} (development mode: not actually sent)`}
                </p>
                <p className="text-sm text-slate-600">It&apos;s in this lead&apos;s history{sentInfo.delivered ? " and in the company mailbox's Sent folder" : ""}.</p>
                <button type="button" className={buttonPrimary} onClick={close}>
                  Done
                </button>
              </div>
            )}
          </div>
        )}
      </dialog>
    </section>
  );
}
