/**
 * Lead workflow vocabulary. A call *outcome* records what happened on one
 * call; the *pipeline status* records where the lead stands. They are kept
 * separate: logging a call only suggests a status, it never closes a lead
 * on its own.
 */

export const PIPELINE_STATUSES = [
  "new",
  "in_progress",
  "callback",
  "interested",
  "closed_won",
  "closed_lost",
  "invalid",
  "do_not_call",
] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

export const CALL_OUTCOMES = [
  "no_answer",
  "busy",
  "voicemail",
  "gatekeeper",
  "callback_requested",
  "interested",
  "not_interested",
  "wrong_number",
  "do_not_call",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const ROLES = ["admin", "supervisor", "caller"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", supervisor: "Supervisor", caller: "Caller" };

const TERMINAL: ReadonlySet<PipelineStatus> = new Set(["closed_won", "closed_lost", "invalid", "do_not_call"]);

export function isTerminal(status: PipelineStatus): boolean {
  return TERMINAL.has(status);
}

export const PIPELINE_LABEL: Record<PipelineStatus, string> = {
  new: "New",
  in_progress: "In progress",
  callback: "Callback",
  interested: "Interested",
  closed_won: "Won",
  closed_lost: "Lost",
  invalid: "Invalid",
  do_not_call: "Do not call",
};

export const OUTCOME_LABEL: Record<CallOutcome, string> = {
  no_answer: "No answer",
  busy: "Busy",
  voicemail: "Voicemail",
  gatekeeper: "Gatekeeper",
  callback_requested: "Callback requested",
  interested: "Interested",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  do_not_call: "Do not call",
};

/** One line under each outcome button, so nobody has to guess what a label means mid-call. */
export const OUTCOME_HINT: Record<CallOutcome, string> = {
  no_answer: "It rang out",
  busy: "Line engaged",
  voicemail: "Voicemail or left a message",
  gatekeeper: "Staff wouldn't put me through",
  callback_requested: "Asked us to call back",
  interested: "Wants to hear more",
  not_interested: "Said no for now",
  wrong_number: "Number isn't this business",
  do_not_call: "Asked never to be called",
};

/**
 * Outcomes in the four groups the call panel shows, in screen order. The
 * groups keep apart things that are easy to mix up: nobody answered,
 * someone answered but it went nowhere, and the prospect said no. A skip is
 * not an outcome at all (nobody was called), so it isn't here.
 */
export const OUTCOME_GROUPS = [
  { key: "unanswered", label: "Unanswered", description: "Nobody picked up. The lead stays in your queue.", outcomes: ["no_answer", "busy", "voicemail"] },
  { key: "positive", label: "Positive", description: "They want to talk.", outcomes: ["interested", "callback_requested"] },
  { key: "unsuccessful", label: "Reached, no result", description: "Someone answered, but not the right person or business.", outcomes: ["gatekeeper", "wrong_number"] },
  { key: "rejected", label: "Rejected", description: "The prospect said no.", outcomes: ["not_interested", "do_not_call"] },
] as const satisfies readonly { key: string; label: string; description: string; outcomes: readonly CallOutcome[] }[];
export type OutcomeGroup = (typeof OUTCOME_GROUPS)[number]["key"];

/** Screen order; keys 1–9 follow it. */
export const OUTCOME_ORDER: readonly CallOutcome[] = OUTCOME_GROUPS.flatMap((g) => g.outcomes);

export const OUTCOME_GROUP_OF = Object.fromEntries(
  OUTCOME_GROUPS.flatMap((g) => g.outcomes.map((o) => [o, g.key])),
) as Record<CallOutcome, OutcomeGroup>;

/**
 * Outcomes saved with a single tap: nothing more to decide, and nothing
 * closes. Anything else (a callback date, closing the lead, a lead parked as
 * a callback that needs a new date) opens a short confirm step first.
 */
export function isQuickOutcome(outcome: CallOutcome, current: PipelineStatus): boolean {
  if (OUTCOME_GROUP_OF[outcome] !== "unanswered" && outcome !== "gatekeeper") return false;
  return !requiresFollowUp(outcome, suggestedStatus(outcome, current));
}

/** How long the person who logged a call (or a skip) can undo it outright, if nothing else happened on the lead since. */
export const UNDO_WINDOW_MS = 15 * 60_000;
/** How long callers can correct the outcome of their own calls. Admins can correct any call. */
export const CORRECTION_WINDOW_MS = 7 * 24 * 60 * 60_000;

/** Why a lead was passed over without calling. Skips are recorded, but they are not calls. */
export const SKIP_REASONS = ["closed_now", "no_phone", "already_contacted", "duplicate", "not_a_fit", "other"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  closed_now: "Closed right now",
  no_phone: "No usable phone number",
  already_contacted: "Already in touch another way",
  duplicate: "Duplicate of another lead",
  not_a_fit: "Not a fit for us",
  other: "Other reason",
};

/** Outcomes where nobody relevant was reached. Everything else counts as a connect. */
const NON_CONNECT: ReadonlySet<CallOutcome> = new Set(["no_answer", "busy", "voicemail"]);

export function isConnect(outcome: CallOutcome): boolean {
  return !NON_CONNECT.has(outcome);
}

/** The status the call form pre-selects for an outcome; the caller can change it before saving. */
export function suggestedStatus(outcome: CallOutcome, current: PipelineStatus): PipelineStatus {
  switch (outcome) {
    case "no_answer":
    case "busy":
    case "voicemail":
    case "gatekeeper":
      return current === "new" ? "in_progress" : current;
    case "callback_requested":
      return "callback";
    case "interested":
      return "interested";
    case "not_interested":
      return current === "new" ? "in_progress" : current;
    case "wrong_number":
      return "invalid";
    case "do_not_call":
      return "do_not_call";
  }
}

/** A requested callback, or a lead parked in `callback`, must have a date to call back on. */
export function requiresFollowUp(outcome: CallOutcome | null, status: PipelineStatus): boolean {
  return outcome === "callback_requested" || status === "callback";
}

/** Statuses a supervisor should look at when a lead reaches them. Their feedback clears the flag. */
const REVIEW: ReadonlySet<PipelineStatus> = new Set(["interested", "closed_won", "closed_lost", "do_not_call"]);

export function needsReview(status: PipelineStatus): boolean {
  return REVIEW.has(status);
}

export type TransitionCheck = { ok: true; changed: boolean } | { ok: false; reason: string };

/**
 * Whether `role` may move a lead from `from` to `to`. Supervisors never
 * change status; reopening a closed lead is admin-only.
 */
export function checkTransition(from: PipelineStatus, to: PipelineStatus, role: Role): TransitionCheck {
  if (role === "supervisor") return { ok: false, reason: "Supervisors can't change a lead's status." };
  if (from === to) return { ok: true, changed: false };
  if (isTerminal(from) && role !== "admin") {
    return { ok: false, reason: `This lead is ${PIPELINE_LABEL[from].toLowerCase()}; only an admin can reopen it.` };
  }
  if (to === "new" && role !== "admin") {
    return { ok: false, reason: "Only an admin can reset a lead to new." };
  }
  return { ok: true, changed: true };
}
