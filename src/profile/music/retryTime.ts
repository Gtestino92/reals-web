const minute = 60_000;
const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());

/** Local wall-clock phrase for when a limit resets, rounded up to the minute (never earlier than the reset). */
export function retryMoment(at: number, now = Date.now()) {
  const date = new Date(Math.ceil(at / minute) * minute);
  const time = date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const days = Math.round((day(date) - day(new Date(now))) / 86_400_000);
  if (days <= 0) return `a partir de las ${time}`;
  if (days === 1) return `mañana a partir de las ${time}`;
  return `a partir del ${date.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })} a las ${time}`;
}

/** Short waits stay in seconds; longer ones become a local time. */
export function retryAfter(seconds: number | undefined, now = Date.now()) {
  if (seconds === undefined) return 'más tarde';
  return seconds < 60 ? `en ${Math.max(seconds, 1)} segundos` : retryMoment(now + seconds * 1000, now);
}
