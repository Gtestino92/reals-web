/**
 * Typed outcome of a failed recording attempt or a rejected recording. Each kind has one
 * actionable message; none of them disables later explicit attempts.
 * - `insecure` / `unsupported`: the page cannot record (no secure context, MediaRecorder or getUserMedia).
 * - `permission`, `device`, `microphone`: microphone acquisition was denied, found no usable device, or failed otherwise.
 *   A denial is refined when the permission state is known: `blocked` (denied in site settings, so it is not
 *   requested again), `system` (the site has permission but the browser or operating system refused the device)
 *   and `policy` (the page is not allowed to use the microphone at all).
 * - `initialization`: every recorder configuration was refused before recording started.
 * - `interrupted`: an established recording or its stream failed.
 * - `format`, `empty`, `malformed`, `too-large`, `too-long`: binary admission rejected the recorded bytes.
 */
export type AudioFailureKind = 'insecure' | 'unsupported' | 'permission' | 'blocked' | 'system' | 'policy' | 'device' | 'microphone' | 'initialization' | 'interrupted'
  | 'format' | 'empty' | 'malformed' | 'too-large' | 'too-long';

export const AUDIO_FAILURE_COPY: Readonly<Record<AudioFailureKind, string>> = {
  insecure: 'Para grabar audio, Reals tiene que abrirse en una conexión segura (HTTPS). Podés seguir con mensajes de texto.',
  unsupported: 'Este navegador no permite grabar audio. Podés usar mensajes de texto o la app de Android.',
  permission: 'No pudimos acceder al micrófono. Permití su uso en el navegador y volvé a intentar.',
  blocked: 'El micrófono está bloqueado para Reals en este navegador. Habilitalo en la configuración del sitio (junto a la dirección) y volvé a intentar.',
  system: 'El navegador no pudo usar el micrófono aunque Reals tiene permiso. Revisá el permiso de micrófono del navegador en la configuración del dispositivo.',
  policy: 'Esta página no tiene permitido usar el micrófono. Podés seguir con mensajes de texto.',
  device: 'No encontramos un micrófono disponible. Revisá que esté conectado y que otra aplicación no lo esté usando.',
  microphone: 'No pudimos usar el micrófono. Revisá el permiso y el dispositivo, y volvé a intentar.',
  initialization: 'No pudimos iniciar la grabación en este navegador. Volvé a intentar o escribí un mensaje.',
  interrupted: 'La grabación se interrumpió. Revisá el micrófono y volvé a intentar.',
  format: 'Este navegador no produjo un audio MP4/AAC compatible con Reals. Podés volver a intentar, usar texto o Android.',
  empty: 'La grabación quedó vacía. Volvé a intentar.',
  malformed: 'La grabación no tiene audio válido. Volvé a intentar.',
  'too-large': 'La grabación supera el tamaño permitido.',
  'too-long': 'La grabación supera la duración permitida.',
};

export class AudioFailure extends Error {
  constructor(readonly kind: AudioFailureKind) { super(AUDIO_FAILURE_COPY[kind]); this.name = 'AudioFailure'; }
}

/** Classify by the typed failure only; unexpected exceptions use the caller's fallback, never their text. */
export const failureKind = (error: unknown, fallback: AudioFailureKind): AudioFailureKind =>
  error instanceof AudioFailure ? error.kind : fallback;

/** DOMException/Error name without reading localized messages. */
export function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string' ? error.name : '';
}
