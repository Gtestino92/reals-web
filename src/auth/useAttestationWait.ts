import { useEffect, useState } from 'react';

export function useAttestationWait(deadline: number | undefined) {
  const [, refresh] = useState(0);
  const remaining = deadline === undefined ? 0 : deadline + 1 - Date.now();
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => refresh(value => value + 1), remaining);
    return () => window.clearTimeout(timer);
  }, [remaining]);
  return remaining > 0;
}
