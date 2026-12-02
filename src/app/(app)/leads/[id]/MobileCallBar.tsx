"use client";

import { useEffect, useState } from "react";

import { PhoneIcon } from "@/components/LeadDetails";

import { formatElapsed, useCallTimer, useElapsed } from "./callTimer";
import DialLink from "./DialLink";

/**
 * On phones the brief pushes the call panel below the fold. This bar keeps
 * "call" and "log what happened" under the thumb, and hides itself once the
 * call panel is on screen.
 */
export default function MobileCallBar({ leadId, phone }: { leadId: string; phone: string | null }) {
  const [panelVisible, setPanelVisible] = useState(false);
  const startedAt = useCallTimer(leadId);
  const elapsed = useElapsed(startedAt);

  useEffect(() => {
    const panel = document.getElementById("log-call");
    if (!panel) return;
    const io = new IntersectionObserver(([entry]) => setPanelVisible(entry.isIntersecting), { threshold: 0.15 });
    io.observe(panel);
    return () => io.disconnect();
  }, []);

  // Lift the undo bar above this one while it's showing.
  useEffect(() => {
    if (panelVisible) return;
    const root = document.documentElement;
    root.style.setProperty("--call-bar-h", "5rem");
    return () => {
      root.style.removeProperty("--call-bar-h");
    };
  }, [panelVisible]);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur transition-transform duration-200 motion-reduce:transition-none lg:hidden ${
        panelVisible ? "pointer-events-none translate-y-full" : ""
      }`}
      inert={panelVisible}
      data-testid="mobile-call-bar"
    >
      <div className="mx-auto flex max-w-xl gap-2">
        {phone && (
          <DialLink
            leadId={leadId}
            phone={phone}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            <PhoneIcon />
            {startedAt !== null ? <span className="tabular-nums">On call {formatElapsed(elapsed)}</span> : "Call"}
          </DialLink>
        )}
        <a
          href="#log-call"
          className="flex flex-1 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800"
        >
          Log what happened
        </a>
      </div>
    </div>
  );
}
