/**
 * Microphone permission state, read without ever requesting access. The Permissions API is optional:
 * where it is missing, or does not know the `microphone` name, the state is `unknown` and callers fall back
 * to an explicit request. Nothing here holds a stream.
 */
export type MicrophonePermission = 'granted' | 'denied' | 'prompt' | 'unknown';

/** Spanish label for diagnostics shown next to an acquisition failure. */
export const PERMISSION_LABEL: Readonly<Record<MicrophonePermission, string>> = {
  granted: 'concedido', denied: 'bloqueado', prompt: 'sin decidir', unknown: 'desconocido',
};

const known = (state: unknown): MicrophonePermission =>
  state === 'granted' || state === 'denied' || state === 'prompt' ? state : 'unknown';

/** Media devices objects (one per document) whose microphone was acquired in this document. */
const acquired = new WeakSet<object>();

/** Record that this document acquired the microphone once: later hold presses need no prompt. */
export function noteMicrophoneAcquired() {
  if (navigator.mediaDevices) acquired.add(navigator.mediaDevices);
}

/** Whether this document already acquired the microphone (a fact about the past, not a stream). */
export function microphoneAcquiredHere() {
  return !!navigator.mediaDevices && acquired.has(navigator.mediaDevices);
}

async function status(): Promise<PermissionStatus | null> {
  try {
    const permissions = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (typeof permissions?.query !== 'function') return null;
    // `microphone` is not in every browser's PermissionName list; an unknown name rejects with TypeError.
    return await permissions.query({ name: 'microphone' as PermissionName });
  } catch {
    return null;
  }
}

/** One read of the current state; never prompts. */
export async function readMicrophonePermission(): Promise<MicrophonePermission> {
  const current = await status();
  return current ? known(current.state) : 'unknown';
}

/**
 * Follow the state for as long as the returned cleanup is not called: once now, then on every change the
 * browser reports (a granted prompt, a reset in site settings). Never prompts.
 */
export function watchMicrophonePermission(onChange: (state: MicrophonePermission) => void): () => void {
  let active = true, current: PermissionStatus | null = null;
  const changed = () => { if (active && current) onChange(known(current.state)); };
  void status().then(result => {
    if (!active) return;
    current = result;
    onChange(result ? known(result.state) : 'unknown');
    result?.addEventListener('change', changed);
  });
  return () => { active = false; current?.removeEventListener('change', changed); };
}
