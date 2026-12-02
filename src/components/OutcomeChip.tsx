import { OUTCOME_GROUP_OF, OUTCOME_LABEL, type CallOutcome, type OutcomeGroup } from "@/lib/workflow";

/** One colour family per outcome group, used by the call panel and the history so the two read the same. */
export const GROUP_TONE: Record<OutcomeGroup, { button: string; selected: string; chip: string; dot: string; legend: string }> = {
  unanswered: {
    button: "border-slate-300 bg-slate-50 text-slate-900 hover:border-slate-400 hover:bg-slate-100",
    selected: "border-slate-700 bg-slate-700 text-white",
    chip: "bg-slate-100 text-slate-800 ring-slate-300",
    dot: "bg-slate-500",
    legend: "text-slate-700",
  },
  positive: {
    button: "border-emerald-300 bg-emerald-50 text-emerald-950 hover:border-emerald-500 hover:bg-emerald-100",
    selected: "border-emerald-800 bg-emerald-800 text-white",
    chip: "bg-emerald-50 text-emerald-900 ring-emerald-300",
    dot: "bg-emerald-600",
    legend: "text-emerald-800",
  },
  unsuccessful: {
    button: "border-amber-300 bg-amber-50 text-amber-950 hover:border-amber-500 hover:bg-amber-100",
    selected: "border-amber-800 bg-amber-800 text-white",
    chip: "bg-amber-50 text-amber-900 ring-amber-300",
    dot: "bg-amber-500",
    legend: "text-amber-800",
  },
  rejected: {
    button: "border-rose-300 bg-rose-50 text-rose-950 hover:border-rose-500 hover:bg-rose-100",
    selected: "border-rose-800 bg-rose-800 text-white",
    chip: "bg-rose-50 text-rose-900 ring-rose-300",
    dot: "bg-rose-600",
    legend: "text-rose-800",
  },
};

export default function OutcomeChip({ outcome, struck = false }: { outcome: CallOutcome; struck?: boolean }) {
  const tone = GROUP_TONE[OUTCOME_GROUP_OF[outcome]];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tone.chip} ${struck ? "line-through" : ""}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden />
      {OUTCOME_LABEL[outcome]}
    </span>
  );
}
