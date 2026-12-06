// One user-facing policy for completed audio: whole seconds, rounding a partial final second up.
// Sent messages, reply quotes and the draft preview all use it with the encoded-media duration
// (`durationMillis`/`audio.duration`). Live recording shows elapsed whole seconds instead.
// The 1 ms tolerance absorbs floating-point noise from media elements (for example 7.0000001 s).
export function audioSeconds(seconds: number) {
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.ceil(seconds - 0.001)) : 0;
}

export function formatAudioClock(seconds: number) {
  const total = audioSeconds(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
