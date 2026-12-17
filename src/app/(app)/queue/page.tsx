import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import FollowUpBadge from "@/components/FollowUpBadge";
import PipelineBadge from "@/components/PipelineBadge";
import { buttonSecondary, card, input } from "@/components/ui/styles";
import { countCountries, COUNTRY_COOKIE, COUNTRY_LABEL, parseCountry } from "@/lib/country";
import { can } from "@/lib/permissions";
import { QUEUE_SECTION_LABEL, QUEUE_SECTIONS, queueForCountry, queueOrder, type QueueSection } from "@/lib/queue";
import { formatDateTime } from "@/lib/time";
import { OUTCOME_LABEL } from "@/lib/workflow";
import { PhoneIcon } from "@/components/LeadDetails";
import { requireViewer } from "@/server/auth/session";
import { ASSIGNABLE_ROLES } from "@/server/dal/assignments";
import { getQueue } from "@/server/dal/leads";
import { getDashboard } from "@/server/dal/metrics";
import { listAssignees } from "@/server/dal/users";
import { getDb } from "@/server/db/client";
import type { TeamLead } from "@/types/lead";

import QueueCountrySwitch from "./QueueCountrySwitch";

export const metadata: Metadata = { title: "Queue" };

const SECTION_ACCENT: Record<QueueSection, string> = {
  overdue: "text-red-800",
  today: "text-amber-800",
  fresh: "text-slate-800",
  inProgress: "text-slate-800",
  skipped: "text-slate-600",
  later: "text-slate-500",
};

export default async function QueuePage(props: PageProps<"/queue">) {
  const viewer = await requireViewer();
  const db = getDb();
  const { user } = await props.searchParams;
  const viewAll = can(viewer, "leads.viewAll");
  const ownerId = typeof user === "string" && viewAll ? user : viewer.id;

  const [fullQueue, team, today] = await Promise.all([
    getQueue(db, viewer, ownerId),
    viewAll ? listAssignees(db, viewer) : Promise.resolve(null),
    getDashboard(db, viewer, "today"),
  ]);
  const members = (team ?? []).filter((u) => ASSIGNABLE_ROLES.includes(u.role));
  if (!fullQueue || (ownerId !== viewer.id && !members.some((m) => m.id === ownerId))) notFound();

  const owner = ownerId === viewer.id ? null : members.find((m) => m.id === ownerId)!;
  const country = parseCountry((await cookies()).get(COUNTRY_COOKIE)?.value);
  const counts = countCountries(QUEUE_SECTIONS.flatMap((s) => fullQueue[s]));
  const queue = queueForCountry(fullQueue, country);
  const total = queueOrder(queue).length;
  const first = queueOrder(queue)[0];
  const mine = today.people.find((p) => p.id === ownerId);
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const calls = mine?.calls ?? 0;
  const connects = mine?.connects ?? 0;
  const tally = [
    { label: plural(calls, "call", "calls"), value: calls },
    { label: plural(connects, "conversation", "conversations"), value: connects, hint: "Calls where someone picked up" },
    { label: "interested", value: mine?.interested ?? 0 },
  ];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{owner ? `${owner.name}'s queue` : "My queue"}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {total === 0 ? "Nothing to call." : `${total} open ${country ? `${COUNTRY_LABEL[country]} ` : ""}${total === 1 ? "lead" : "leads"}, in the order to call them.`}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {members.length > 0 && (
            <form className="flex items-end gap-2" action="/queue">
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                Show queue for
                <select name="user" defaultValue={ownerId} className={`${input} w-48`}>
                  {!members.some((m) => m.id === viewer.id) && <option value={viewer.id}>Me</option>}
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === viewer.id ? `${m.name} (me)` : m.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className={buttonSecondary}>
                Show
              </button>
            </form>
          )}
          {first && (
            <Link
              href={`/leads/${first}`}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
            >
              <PhoneIcon />
              {owner ? "Open first lead" : "Start calling"}
            </Link>
          )}
        </div>
      </div>

      <QueueCountrySwitch value={country} counts={counts} />

      <section aria-labelledby="today-heading" className={`${card} flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4`}>
        <h2 id="today-heading" className="text-sm font-medium text-slate-500">
          {owner ? `${owner.name.split(" ")[0]} today` : "You today"}
        </h2>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {tally.map((t) => (
            <div key={t.label} className="flex items-baseline gap-1.5" title={t.hint}>
              <dt className="order-2 text-sm text-slate-600">{t.label}</dt>
              <dd className="order-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{t.value}</dd>
            </div>
          ))}
        </dl>
        {queue.overdue.length > 0 && (
          <p className="text-sm font-medium text-red-800 sm:ml-auto">
            {queue.overdue.length} {queue.overdue.length === 1 ? "follow-up is" : "follow-ups are"} overdue
          </p>
        )}
      </section>

      {total === 0 && (
        <div className={`${card} px-6 py-10 text-center text-sm text-slate-500`}>
          {country && queueOrder(fullQueue).length > 0 ? (
            `No open ${COUNTRY_LABEL[country]} leads. Pick another country above.`
          ) : owner ? (
            `${owner.name} has no open leads.`
          ) : viewAll ? (
            <>
              No open leads are assigned to you.{" "}
              <Link href="/leads" className="font-medium text-slate-700 underline">
                Browse all leads
              </Link>
            </>
          ) : (
            "No open leads are assigned to you. Ask an admin for more."
          )}
        </div>
      )}

      {QUEUE_SECTIONS.filter((s) => queue[s].length > 0).map((section) => (
        <section key={section} aria-labelledby={`q-${section}`} className="flex flex-col gap-2">
          <h2 id={`q-${section}`} className={`text-sm font-semibold ${SECTION_ACCENT[section]}`}>
            {QUEUE_SECTION_LABEL[section]} ({queue[section].length})
          </h2>
          <ul className={`${card} divide-y divide-slate-100`}>
            {queue[section].map((lead) => (
              <QueueRow key={lead.id} lead={lead} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function QueueRow({ lead }: { lead: TeamLead }) {
  const w = lead.workflow;
  const phone = lead.outreach?.phone;
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <Link href={`/leads/${lead.id}`} className="font-medium text-slate-800 hover:underline">
          {lead.name}
        </Link>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-500">
          <span>{lead.category ? `${lead.category} in ${lead.city}` : lead.city}</span>
          {w.attemptCount > 0 && <span>{`${w.attemptCount} ${w.attemptCount === 1 ? "call" : "calls"}`}</span>}
          {w.lastOutcome && w.lastCallAt && <span>{`Last: ${OUTCOME_LABEL[w.lastOutcome]}, ${formatDateTime(w.lastCallAt)}`}</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <PipelineBadge status={w.pipelineStatus} />
        {w.followUp && <FollowUpBadge dueAt={w.followUp.dueAt} bucket={w.followUp.bucket} />}
        {phone && (
          <a href={`tel:${phone.replace(/\s+/g, "")}`} className="text-sm font-medium tabular-nums text-emerald-800 hover:underline">
            {phone}
          </a>
        )}
        <Link href={`/leads/${lead.id}`} aria-label={`Open ${lead.name}`} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          Open
        </Link>
      </div>
    </li>
  );
}
