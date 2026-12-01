import { useEffect, useState } from "react";

import { nextDeadlineTransitionDelay } from "../model/deadline";

export function useLiveNow(dueDates: readonly string[], overrideNow?: number): number {
  const [now, setNow] = useState(() => Date.now());
  const dueDatesKey = dueDates.join("\n");

  useEffect(() => {
    if (overrideNow !== undefined) return;
    const dates = dueDatesKey ? dueDatesKey.split("\n") : [];
    const delay = nextDeadlineTransitionDelay(dates, Date.now());
    if (delay === null) return;
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [overrideNow, dueDatesKey, now]);

  return overrideNow ?? now;
}
