"use client";

import { startCallTimer, useCallTimer } from "./callTimer";

/** A tel: link that also starts the call timer, unless it's already running for this lead. */
export default function DialLink({
  leadId,
  phone,
  className,
  children,
  primary = false,
}: {
  leadId: string;
  phone: string;
  className?: string;
  children: React.ReactNode;
  /** The page's main dial link, which the C shortcut presses. */
  primary?: boolean;
}) {
  const running = useCallTimer(leadId) !== null;
  return (
    <a
      href={`tel:${phone.replace(/\s+/g, "")}`}
      aria-label={`Call ${phone}`}
      data-dial={primary ? "" : undefined}
      className={className}
      onClick={() => {
        if (!running) startCallTimer(leadId);
      }}
    >
      {children}
    </a>
  );
}
