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

/**
 * Structural reason for a binary admission failure, kept apart from the user-facing kind. It names a fixed
 * category only (never bytes, timestamps or browser text), so a physical QA report can identify the cause
 * without recovering the private recording.
 * - `container`: not an MP4 box stream (WebM, Ogg, ADTS, text). `structure`: truncated, malformed or missing boxes.
 * - `track`: not exactly one audio track, or inconsistent track identifiers. `codec`: unsupported sample entry or AAC configuration.
 * - `edit-list`: an edit-list layout whose presentation cannot be preserved. `fragment-timing`: fragment decode times
 *   that overlap, go backwards or leave an unsupported gap. `sample-table`: invalid sample sizes, offsets, references or tables.
 * - `duration`, `size`, `empty`: the admitted media exceeds the policy limits or contains no samples.
 */
export type AdmissionCode = 'container' | 'structure' | 'track' | 'codec' | 'edit-list' | 'fragment-timing' | 'sample-table' | 'duration' | 'size' | 'empty';

export class AudioFailure extends Error {
  constructor(readonly kind: AudioFailureKind, readonly code?: AdmissionCode) { super(AUDIO_FAILURE_COPY[kind]); this.name = 'AudioFailure'; }
}

/** Classify by the typed failure only; unexpected exceptions use the caller's fallback, never their text. */
export const failureKind = (error: unknown, fallback: AudioFailureKind): AudioFailureKind =>
  error instanceof AudioFailure ? error.kind : fallback;

/** DOMException/Error name without reading localized messages. */
export function errorName(error: unknown): string {
  return typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string' ? error.name : '';
}

/** Structural code of a typed admission failure; anything else has none. */
export const admissionCode = (error: unknown): AdmissionCode | undefined => error instanceof AudioFailure ? error.code : undefined;

/** Bounded, privacy-preserving context of one rejected recording: configuration labels and sizes only. */
export interface AdmissionContext { readonly requested?: string | undefined; readonly actual?: string | undefined; readonly container?: string | undefined; readonly bytes?: number | undefined }

const label = (value: string | undefined, fallback: string) => {
  // Browser MIME labels are short ASCII tokens; anything else is not echoed.
  const text = (value ?? '').trim();
  return /^[\x20-\x7e]{1,80}$/.test(text) ? text : fallback;
};

/**
 * One technical line for support, separated from the Spanish message: structural code, requested and actual
 * recorder MIME, detected container and byte count. It never contains audio bytes, device identifiers or exception text.
 */
export function admissionDetail(error: unknown, context: AdmissionContext): string {
  const parts = [`admisión ${admissionCode(error) ?? (error instanceof AudioFailure ? error.kind : 'sin código')}`,
    `pedido ${label(context.requested, 'predeterminado')}`, `grabador ${label(context.actual, 'sin tipo')}`];
  if (context.container) parts.push(`contenedor ${context.container}`);
  if (context.bytes !== undefined && Number.isSafeInteger(context.bytes) && context.bytes >= 0) parts.push(`${context.bytes} bytes`);
  return `Detalle técnico: ${parts.join(' · ')}`;
}
