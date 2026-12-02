import { describe, expect, it } from "vitest";

import {
  CALL_OUTCOMES,
  checkTransition,
  isConnect,
  isQuickOutcome,
  OUTCOME_GROUP_OF,
  OUTCOME_GROUPS,
  OUTCOME_HINT,
  OUTCOME_ORDER,
  isTerminal,
  needsReview,
  PIPELINE_STATUSES,
  requiresFollowUp,
  suggestedStatus,
} from "@/lib/workflow";

describe("suggestedStatus", () => {
  it.each([
    ["no_answer", "new", "in_progress"],
    ["no_answer", "interested", "interested"],
    ["busy", "callback", "callback"],
    ["voicemail", "new", "in_progress"],
    ["gatekeeper", "in_progress", "in_progress"],
    ["callback_requested", "new", "callback"],
    ["interested", "in_progress", "interested"],
    ["not_interested", "new", "in_progress"],
    ["not_interested", "interested", "interested"],
    ["wrong_number", "new", "invalid"],
    ["do_not_call", "interested", "do_not_call"],
  ] as const)("%s from %s → %s", (outcome, current, expected) => {
    expect(suggestedStatus(outcome, current)).toBe(expected);
  });

  it("never suggests closing a lead as won or lost", () => {
    for (const outcome of CALL_OUTCOMES) {
      for (const status of PIPELINE_STATUSES) {
        const s = suggestedStatus(outcome, status);
        if (s === "closed_won" || s === "closed_lost") expect(s).toBe(status);
      }
    }
  });
});

describe("rules", () => {
  it("knows terminal statuses", () => {
    expect(PIPELINE_STATUSES.filter(isTerminal)).toEqual(["closed_won", "closed_lost", "invalid", "do_not_call"]);
  });

  it("counts only reached contacts as connects", () => {
    expect(CALL_OUTCOMES.filter((o) => !isConnect(o))).toEqual(["no_answer", "busy", "voicemail"]);
  });

  it("requires a follow-up for callbacks", () => {
    expect(requiresFollowUp("callback_requested", "in_progress")).toBe(true);
    expect(requiresFollowUp("no_answer", "callback")).toBe(true);
    expect(requiresFollowUp(null, "callback")).toBe(true);
    expect(requiresFollowUp("no_answer", "in_progress")).toBe(false);
  });

  it("flags outcomes a supervisor should review", () => {
    expect(PIPELINE_STATUSES.filter(needsReview)).toEqual(["interested", "closed_won", "closed_lost", "do_not_call"]);
  });
});

describe("checkTransition", () => {
  it("lets callers move open leads forward, including closing them", () => {
    expect(checkTransition("in_progress", "closed_lost", "caller")).toEqual({ ok: true, changed: true });
    expect(checkTransition("interested", "closed_won", "caller")).toEqual({ ok: true, changed: true });
  });

  it("treats an unchanged status as a no-op", () => {
    expect(checkTransition("interested", "interested", "caller")).toEqual({ ok: true, changed: false });
    expect(checkTransition("closed_won", "closed_won", "caller")).toEqual({ ok: true, changed: false });
  });

  it("restricts reopening closed leads and resetting to new to admins", () => {
    for (const from of PIPELINE_STATUSES.filter(isTerminal)) {
      expect(checkTransition(from, "in_progress", "caller").ok).toBe(false);
      expect(checkTransition(from, "in_progress", "admin").ok).toBe(true);
    }
    expect(checkTransition("in_progress", "new", "caller").ok).toBe(false);
    expect(checkTransition("in_progress", "new", "admin").ok).toBe(true);
  });

  it("never lets supervisors change status", () => {
    expect(checkTransition("new", "in_progress", "supervisor").ok).toBe(false);
    expect(checkTransition("new", "new", "supervisor").ok).toBe(false);
  });
});

describe("outcome groups", () => {
  it("place every outcome in exactly one group, in key order", () => {
    expect([...OUTCOME_ORDER].sort()).toEqual([...CALL_OUTCOMES].sort());
    expect(new Set(OUTCOME_ORDER).size).toBe(CALL_OUTCOMES.length);
    for (const o of CALL_OUTCOMES) expect(OUTCOME_HINT[o]).toBeTruthy();
  });

  it("keep unanswered, unsuccessful and rejected apart", () => {
    expect(OUTCOME_GROUPS.map((g) => g.key)).toEqual(["unanswered", "positive", "unsuccessful", "rejected"]);
    expect(OUTCOME_GROUP_OF.no_answer).toBe("unanswered");
    expect(OUTCOME_GROUP_OF.gatekeeper).toBe("unsuccessful");
    expect(OUTCOME_GROUP_OF.not_interested).toBe("rejected");
    expect(OUTCOME_GROUP_OF.do_not_call).toBe("rejected");
  });
});

describe("isQuickOutcome", () => {
  it("saves unanswered calls and gatekeepers in one tap", () => {
    for (const o of ["no_answer", "busy", "voicemail", "gatekeeper"] as const) expect(isQuickOutcome(o, "in_progress")).toBe(true);
  });

  it("asks first when the outcome needs a date or can close the lead", () => {
    for (const o of ["callback_requested", "interested", "not_interested", "wrong_number", "do_not_call"] as const) {
      expect(isQuickOutcome(o, "in_progress")).toBe(false);
    }
  });

  it("asks for a new date when a callback lead isn't reached", () => {
    expect(isQuickOutcome("no_answer", "callback")).toBe(false);
  });
});
