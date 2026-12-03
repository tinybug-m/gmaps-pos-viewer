import { ExternalIcon, legalFormNeedsCheck, PersonRow, PhoneIcon } from "@/components/LeadDetails";
import CallBadge from "@/components/CallBadge";
import OutcomeChip from "@/components/OutcomeChip";
import { card } from "@/components/ui/styles";
import { curatedProblem, plainProblems } from "@/lib/email/outreach";
import { objectionsFor } from "@/lib/objections";
import { formatDateTime } from "@/lib/time";
import type { TimelineEntry } from "@/server/dal/activity";
import type { Lead } from "@/types/lead";

import AddEmailForm from "./AddEmailForm";
import CopyButton from "./CopyButton";
import DialLink from "./DialLink";

type CallEntry = Extract<TimelineEntry, { kind: "call" }>;

const linkButton =
  "inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800";

const disclosure = "group rounded-md border border-slate-200 text-sm";
const summary =
  "flex cursor-pointer list-none items-center gap-2 rounded-md px-3.5 py-2.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800 [&::-webkit-details-marker]:hidden";

function Chevron() {
  return (
    <span className="inline-block text-slate-500 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden>
      ›
    </span>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Everything a caller needs on one screen while dialling: the number, who to
 * ask for, what to open with, what's worth mentioning, and what happened
 * last time. The deeper research sits below it on the page.
 */
export default function CallBrief({
  lead,
  lastCall,
  openFollowUp,
  savedEmails = [],
  canAddEmail = false,
}: {
  lead: Omit<Lead, "searchText">;
  lastCall: CallEntry | null;
  openFollowUp: { dueAt: Date; note: string | null } | null;
  /** Addresses the team saved for this lead. */
  savedEmails?: { address: string; by: { name: string } }[];
  canAddEmail?: boolean;
}) {
  const o = lead.outreach;
  const phone = o?.phone ?? null;
  const askFor =
    o?.askFor ?? (o?.decisionMaker ? `${o.decisionMaker.name}${o.decisionMaker.role ? `, ${o.decisionMaker.role}` : ""}` : null);
  // When "ask for" already names the decision maker, don't list them again under other contacts.
  const dmElsewhere = !!o?.askFor && !!o.decisionMaker && !o.askFor.includes(o.decisionMaker.name);
  const others = o ? [...(dmElsewhere ? [o.decisionMaker!] : []), ...o.otherPeople] : [];
  const imported = new Set((o?.emails ?? []).map((e) => e.trim().toLowerCase()));
  const emails = [
    ...(o?.emails ?? []).map((address) => ({ address, addedBy: null as string | null })),
    ...savedEmails.filter((s) => !imported.has(s.address)).map((s) => ({ address: s.address, addedBy: s.by.name })),
  ];

  const facts: string[] = [];
  if (lead.rating !== null) facts.push(`Rated ${lead.rating.toFixed(1)}${lead.reviewCount !== null ? ` from ${lead.reviewCount.toLocaleString()} Google reviews` : " on Google"}`);
  if (lead.seoScore !== null) facts.push(`SEO score ${lead.seoScore}/100`);
  if (lead.branchCount !== null && lead.branchCount > 1) facts.push(`${lead.branchCount} branches`);

  const points: string[] = [];
  if (lead.status === "NO_WEBSITE") points.push("No website on Google Maps, so pitch a new site rather than a fix");
  else if (lead.crawlFailed) points.push("Their website didn't load when we scanned it");
  const curated = curatedProblem(lead.websiteIssue);
  if (curated) points.push(capitalize(curated));
  else points.push(...plainProblems(lead).map(capitalize));

  const worstProblem = curated ?? plainProblems(lead, 1)[0] ?? null;
  const objections = objectionsFor(lead, worstProblem);

  return (
    <section className={`${card} flex flex-col gap-5 p-4 sm:p-5`} aria-labelledby="brief-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="brief-heading" className="sr-only">
            Call brief
          </h2>
          <p className="text-sm font-medium text-slate-500">Ask for</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">{askFor ?? "The owner or manager"}</p>
        </div>
        {o && (o.shouldCall || o.callPriority) && <CallBadge outreach={o} />}
      </div>

      {phone ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <DialLink
            leadId={lead.id}
            phone={phone}
            primary
            className="group flex flex-1 items-center gap-4 rounded-lg bg-emerald-700 px-4 py-3.5 text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 [&>svg]:h-5 [&>svg]:w-5" aria-hidden>
              <PhoneIcon />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-2xl font-semibold tracking-tight tabular-nums sm:text-[1.75rem] sm:leading-9">{phone}</span>
              <span className="text-sm text-emerald-50">{o?.phoneOwner ? `${o.phoneOwner.trim().replace(/\.$/, "")}. ` : ""}Tap to call</span>
            </span>
          </DialLink>
          <CopyButton
            value={phone}
            label="Copy number"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800"
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 px-4 py-3">
          <p className="text-sm text-slate-700">No phone number on file. Google Maps usually lists one.</p>
          <a href={lead.mapsUrl} target="_blank" rel="noopener noreferrer" className={linkButton}>
            Find it on Google Maps
            <ExternalIcon />
          </a>
        </div>
      )}

      {o?.shouldCall === "NO" && (
        <p className="rounded-md bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">The call sheet says not to call this business. Check before you dial.</p>
      )}
      {o && legalFormNeedsCheck(o) && (
        <p className="rounded-md bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          <span className="font-semibold">Check TPS before dialling.</span> {o.legalForm}
        </p>
      )}

      {(lastCall || openFollowUp) && (
        <div className="flex flex-col gap-1.5 rounded-md bg-slate-50 px-3.5 py-3" data-testid="last-time">
          <h3 className="text-sm font-medium text-slate-500">Last time</h3>
          {lastCall && (
            <div className="flex flex-col gap-1 text-sm text-slate-800">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <OutcomeChip outcome={lastCall.outcome} />
                <span className="text-slate-600">
                  {formatDateTime(lastCall.at)}, by {lastCall.by.name}
                </span>
              </p>
              {lastCall.notes && <p className="whitespace-pre-line">{lastCall.notes}</p>}
            </div>
          )}
          {openFollowUp && (
            <p className="text-sm text-slate-800">
              Follow-up booked for <strong className="font-semibold">{formatDateTime(openFollowUp.dueAt)}</strong>
              {openFollowUp.note ? `: ${openFollowUp.note}` : ""}
            </p>
          )}
        </div>
      )}

      {(o?.pitchAngle || o?.callNote) && (
        <div className="flex flex-col gap-3">
          {o?.pitchAngle && (
            <div>
              <h3 className="text-sm font-medium text-slate-500">Open with</h3>
              <p className="mt-1 border-l-2 border-emerald-600 pl-3 text-[15px] leading-relaxed text-slate-900">{o.pitchAngle}</p>
            </div>
          )}
          {o?.callNote && (
            <div>
              <h3 className="text-sm font-medium text-slate-500">Call tip</h3>
              <p className="mt-1 text-sm text-slate-800">{o.callNote}</p>
            </div>
          )}
        </div>
      )}

      {(facts.length > 0 || points.length > 0) && (
        <div>
          <h3 className="text-sm font-medium text-slate-500">Worth mentioning</h3>
          {facts.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {facts.map((f) => (
                <li key={f} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums">
                  {f}
                </li>
              ))}
            </ul>
          )}
          {points.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-slate-800">
              {points.map((p) => (
                <li key={p} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
      <details className={disclosure} data-testid="objections">
        <summary className={summary}>
          <Chevron />
          If they push back
        </summary>
        <dl className="flex flex-col gap-3 border-t border-slate-200 px-3.5 py-3">
          {objections.map((ob) => (
            <div key={ob.says}>
              <dt className="font-semibold text-slate-900">&ldquo;{ob.says}&rdquo;</dt>
              <dd className="mt-0.5 leading-relaxed text-slate-700">{ob.reply}</dd>
            </div>
          ))}
        </dl>
      </details>

      {(others.length > 0 || emails.length > 0 || canAddEmail) && (
        <details className={disclosure}>
          <summary className={summary}>
            <Chevron />
            Other contacts{others.length + emails.length > 0 ? ` (${others.length + emails.length})` : ""}
          </summary>
          <ul className="flex flex-col gap-1.5 border-t border-slate-200 px-3.5 py-3">
            {others.map((p, i) => (
              <PersonRow key={`${p.name}-${i}`} person={p} isDecisionMaker={p === o?.decisionMaker} />
            ))}
            {emails.map((e) => (
              <li key={e.address}>
                <a href={`mailto:${e.address}`} className="text-slate-800 hover:underline">
                  {e.address}
                </a>
                {e.addedBy && <span className="ml-2 text-xs text-slate-500">added by {e.addedBy}</span>}
              </li>
            ))}
            {canAddEmail && (
              <li className="pt-1">
                <AddEmailForm leadId={lead.id} />
              </li>
            )}
          </ul>
        </details>
      )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {lead.websiteUrl ? (
          <a href={lead.websiteUrl} target="_blank" rel="noopener noreferrer" className={linkButton}>
            Visit website
            <ExternalIcon />
          </a>
        ) : (
          <span className="inline-flex items-center rounded-md bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-600">No website</span>
        )}
        {phone && (
          <a href={lead.mapsUrl} target="_blank" rel="noopener noreferrer" className={linkButton}>
            {lead.source === "trustpilot" ? "Search on Google Maps" : "Open in Google Maps"}
            <ExternalIcon />
          </a>
        )}
        {lead.trustpilotUrl && (
          <a href={lead.trustpilotUrl} target="_blank" rel="noopener noreferrer" className={linkButton}>
            Open on Trustpilot
            <ExternalIcon />
          </a>
        )}
      </div>
    </section>
  );
}
