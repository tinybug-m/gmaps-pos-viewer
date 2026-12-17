import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

import FollowUpBadge from "@/components/FollowUpBadge";
import LeadDetails, { legalFormNeedsCheck } from "@/components/LeadDetails";
import PipelineBadge from "@/components/PipelineBadge";
import { card } from "@/components/ui/styles";
import { COUNTRY_COOKIE, parseCountry } from "@/lib/country";
import { can } from "@/lib/permissions";
import { nextInQueue, prevInQueue, queueForCountry, queueOrder } from "@/lib/queue";
import { formatDateTime, startOfDay } from "@/lib/time";
import { isTerminal, OUTCOME_LABEL } from "@/lib/workflow";
import { requireViewer } from "@/server/auth/session";
import { getLeadActivity } from "@/server/dal/activity";
import { getLeadForViewer, getQueue } from "@/server/dal/leads";
import { getDb } from "@/server/db/client";

import { draftForLead, emailReady, MAX_RECIPIENTS, RECENT_EMAIL_MS, recipientsFor } from "@/lib/email/outreach";
import { emailConfig, publicEmailSettings } from "@/server/email/config";

import CallLogger from "./CallLogger";
import EmailComposer from "./EmailComposer";
import { FollowUpPanel, NoteForm, StatusChanger } from "./LeadControls";
import LeaveGuard from "./LeaveGuard";
import MobileCallBar from "./MobileCallBar";
import Timeline from "./Timeline";
import CallBrief from "./CallBrief";

/** One lead load per request, shared by the tab title and the page. */
const loadLead = cache(async (id: string, now: Date) => getLeadForViewer(getDb(), await requireViewer(), id, now));
const requestNow = cache(() => new Date());

export async function generateMetadata(props: PageProps<"/leads/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const lead = await loadLead(id, requestNow());
  return { title: lead?.name ?? "Lead" };
}

export default async function LeadPage(props: PageProps<"/leads/[id]">) {
  const viewer = await requireViewer();
  const { id } = await props.params;
  const db = getDb();
  const now = requestNow();
  // Someone else's lead and a lead that doesn't exist look the same: 404.
  const [lead, activity] = await Promise.all([loadLead(id, now), getLeadActivity(db, viewer, id, now)]);
  if (!lead || !activity) notFound();

  const w = lead.workflow;
  const ref = { assignedTo: w.assignee?.id ?? null };
  const terminal = isTerminal(w.pipelineStatus);
  const editable = !w.archived;
  const canLog = editable && can(viewer, "lead.logCall", ref) && (!terminal || viewer.role === "admin");
  const canStatus = editable && can(viewer, "lead.changeStatus", ref);
  const canFollowUp = editable && !terminal && can(viewer, "lead.manageFollowUp", ref);
  const canNote = editable && can(viewer, "lead.addNote", ref);
  const canEmail = editable && can(viewer, "lead.sendEmail", ref);
  const canAddEmail = editable && can(viewer, "lead.addContact", ref);
  const emailSettings = canEmail ? publicEmailSettings(emailConfig(), viewer.name) : null;
  const lastEmail = activity.entries.find((e) => e.kind === "email" && e.status === "sent");
  const draft = emailSettings ? draftForLead(lead, emailSettings.sender) : null;
  const recipients = recipientsFor(lead, activity.contactEmails);
  // One-click email from the call panel, only when the filled-in template can go out as it is.
  const quickEmail =
    emailSettings && emailSettings.mode !== "off" && draft && emailReady(draft, emailSettings.sender)
      ? { draft, recipients: recipients.slice(0, MAX_RECIPIENTS), recentlyEmailed: !!lastEmail && now.getTime() - lastEmail.at.getTime() < RECENT_EMAIL_MS }
      : null;

  // "Next" walks the queue of whoever owns this lead, so an admin covering for a caller follows their order.
  // It stays in the country picked on the queue page, unless this lead itself is from another one.
  const country = parseCountry((await cookies()).get(COUNTRY_COOKIE)?.value);
  const fullQueue = w.assignee && canLog ? await getQueue(db, viewer, w.assignee.id, now) : null;
  const queue = fullQueue && queueForCountry(fullQueue, country === lead.country ? country : null);
  const order = queue ? queueOrder(queue) : [];
  const nextLeadId = queue ? nextInQueue(order, lead.id) : null;
  const prevLeadId = queue ? prevInQueue(order, lead.id) : null;
  const position = order.indexOf(lead.id);
  const backHref = viewer.role === "caller" ? "/queue" : "/leads";
  // A queued lead must get a call, a skip or a status change today before "Next" opens.
  const today = startOfDay(now);
  const handledToday = activity.entries.some(
    (e) => (e.kind === "status" || ((e.kind === "call" || e.kind === "skip") && !e.voided)) && e.at >= today,
  );
  const mustRecord = position >= 0 && !terminal && !handledToday;

  const lastCall = activity.entries.find((e) => e.kind === "call" && !e.voided);
  const showAssignee = !w.assignee || w.assignee.id !== viewer.id;
  const closedForCaller = terminal && !canLog && can(viewer, "lead.logCall", ref);
  // Without a call panel (supervisors, read-only leads) the side column holds the history and notes instead.
  const reviewing = !canLog && !closedForCaller;
  const timeline = <Timeline entries={activity.entries} canVoid={can(viewer, "entries.void")} status={w.pipelineStatus} now={now} />;
  const noteForm = canNote && <NoteForm leadId={lead.id} canFeedback={can(viewer, "lead.addFeedback")} assigneeName={w.assignee?.name ?? null} />;

  return (
    <div className={`mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 ${canLog ? "pb-28 lg:pb-6" : ""}`}>
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Link href={backHref} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
            <span aria-hidden>‹</span> {viewer.role === "caller" ? "My queue" : "All leads"}
          </Link>
          {queue && (prevLeadId || nextLeadId) && (
            // Plain browsing: nothing is recorded. A deliberate skip, with a reason, lives in the call panel.
            <nav aria-label="Queue" className="flex items-center gap-2 text-sm">
              {prevLeadId ? (
                <Link href={`/leads/${prevLeadId}`} className={queueButton} data-queue="prev">
                  <span aria-hidden>‹</span> Previous
                </Link>
              ) : (
                <span className={`${queueButton} invisible`} aria-hidden>
                  ‹ Previous
                </span>
              )}
              {position >= 0 && (
                <span className="flex flex-col items-center gap-1 px-1.5 text-xs font-medium tabular-nums text-slate-600">
                  {position + 1} of {order.length}
                  <span className="h-1 w-14 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                    <span className="block h-full rounded-full bg-slate-700" style={{ width: `${((position + 1) / order.length) * 100}%` }} />
                  </span>
                </span>
              )}
              {nextLeadId &&
                (mustRecord ? (
                  <span
                    aria-disabled="true"
                    className={`${queueButton} cursor-not-allowed border-dashed text-slate-500`}
                    title="Log what happened or skip this lead first"
                  >
                    Next <span aria-hidden>›</span>
                    <span className="sr-only">(log or skip first)</span>
                  </span>
                ) : (
                  <Link href={`/leads/${nextLeadId}`} className={queueButton} data-queue="next">
                    Next <span aria-hidden>›</span>
                  </Link>
                ))}
            </nav>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[1.75rem]">{lead.name}</h1>
            <PipelineBadge status={w.pipelineStatus} />
            {w.followUp && <FollowUpBadge dueAt={w.followUp.dueAt} bucket={w.followUp.bucket} />}
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>{lead.category ? `${lead.category} in ${lead.city}` : lead.city}</span>
            <span>
              {activity.liveCalls === 0 ? "Not called yet" : `${activity.liveCalls} ${activity.liveCalls === 1 ? "call" : "calls"}`}
              {w.lastCallAt && w.lastOutcome && (
                <span className="text-slate-500">
                  , last {OUTCOME_LABEL[w.lastOutcome].toLowerCase()} {formatDateTime(w.lastCallAt)}
                </span>
              )}
            </span>
            {showAssignee && (
              <span>
                {w.assignee ? (
                  <>
                    Assigned to <span className="font-medium text-slate-800">{w.assignee.name}</span>
                    {w.assignee.isActive ? "" : " (deactivated)"}
                  </>
                ) : (
                  "Unassigned"
                )}
              </span>
            )}
          </p>
          {mustRecord && nextLeadId && (
            <p className="text-xs text-slate-500">Log what happened, or skip this lead, to unlock Next.</p>
          )}
        </div>
      </header>

      {w.archived && (
        <p className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">This lead is archived. Its history is read-only.</p>
      )}
      {w.skippedAt && !terminal && (
        <p className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">
          Skipped without calling on {formatDateTime(w.skippedAt)}. It waits at the end of the queue until someone calls it.
        </p>
      )}
      {w.reviewRequested && can(viewer, "lead.addFeedback") && (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Waiting for review. Leave feedback below to clear it from the review list.
        </p>
      )}

      {/*
        Mobile reads top to bottom: brief, call panel, then everything else.
        From lg the call panel takes the right column and stays in view while the left scrolls.
        Keyed by lead so drafts never follow "Save & next" onto another lead; a refresh of the same lead keeps them.
      */}
      <div key={lead.id} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:grid-rows-[auto_1fr] lg:gap-6 xl:grid-cols-[minmax(0,1fr)_34rem]">
        <LeaveGuard active={mustRecord} />
        {canLog && <MobileCallBar leadId={lead.id} phone={lead.outreach?.phone ?? null} />}
        <CallBrief
          lead={lead}
          lastCall={lastCall?.kind === "call" ? lastCall : null}
          openFollowUp={activity.openFollowUp}
          savedEmails={activity.contactEmails}
          canAddEmail={canAddEmail}
        />

        <div className="flex flex-col gap-5 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto lg:p-px">
          {canLog && (
            <CallLogger
              leadId={lead.id}
              leadName={lead.name}
              undoable={activity.undoable}
              version={w.version}
              status={w.pipelineStatus}
              role={viewer.role}
              nextLeadId={nextLeadId}
              canEmail={!!emailSettings && emailSettings.mode !== "off"}
              quickEmail={quickEmail}
            />
          )}
          {closedForCaller && (
            <p className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-700">
              This lead is closed. Ask an admin if it should be reopened.
            </p>
          )}
          {reviewing && (
            <>
              {noteForm}
              {timeline}
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-2">
          {emailSettings && (
            <EmailComposer
              leadId={lead.id}
              leadName={lead.name}
              initialDraft={draft!}
              recipients={recipients}
              settings={emailSettings}
              lastEmail={lastEmail?.kind === "email" ? { at: lastEmail.at, to: lastEmail.to, by: lastEmail.by.name, subject: lastEmail.subject } : null}
              now={now}
            />
          )}
          <section className={`${card} p-4 sm:p-5`} aria-labelledby="research-heading">
            <h2 id="research-heading" className="mb-4 text-sm font-semibold text-slate-800">
              Business and website
            </h2>
            <LeadDetails lead={lead} withOutreach={false} />
            {/* A TPS warning already quotes it in the brief. */}
            {lead.outreach?.legalForm && !legalFormNeedsCheck(lead.outreach) && (
              <p className="mt-5 text-sm text-slate-700">
                <span className="font-medium text-slate-900">Company record:</span> {lead.outreach.legalForm}
              </p>
            )}
          </section>
          {!reviewing && timeline}
          {canFollowUp && <FollowUpPanel leadId={lead.id} status={w.pipelineStatus} openFollowUp={activity.openFollowUp} />}
          {!reviewing && noteForm}
          {canStatus && <StatusChanger key={`${w.pipelineStatus}-${w.version}`} leadId={lead.id} version={w.version} status={w.pipelineStatus} role={viewer.role} />}
        </div>
      </div>
    </div>
  );
}

const queueButton =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800";
