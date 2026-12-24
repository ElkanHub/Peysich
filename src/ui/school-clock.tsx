"use client";
import { useEffect, useState } from "react";

/** Where the school day stands, ticking: opens at, time left, closed. */
export function SchoolClock({ open, close, off, className }: {
  open: string; close: string; /** weekend or holiday, already in words */ off: string | null; className?: string;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0), t = setInterval(tick, 30_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);
  const min = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
  let text = off ?? `School day ${open} to ${close}`;
  if (!off && now) {
    const at = now.getHours() * 60 + now.getMinutes(), left = min(close) - at;
    text = at < min(open) ? `Opens ${open}` : left > 0 ? `Closes in ${left >= 60 ? `${Math.floor(left / 60)}h ` : ""}${left % 60}m` : "School day over";
  }
  return <span className={className}>{text}</span>;
}
