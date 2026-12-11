const categories = {
  'appCheck/initial-throttle': 'exchange',
  'appCheck/throttled': 'throttled',
  'appCheck/fetch-status-error': 'exchange',
  'appCheck/fetch-network-error': 'exchange',
  'appCheck/fetch-parse-error': 'exchange',
  'appCheck/exchange-timeout': 'exchange',
  'appCheck/recaptcha-error': 'provider',
  'appCheck/already-initialized': 'configuration',
  'appCheck/use-before-activation': 'configuration',
} as const;

type SdkCode = keyof typeof categories;
type Category = typeof categories[SdkCode] | 'rejected' | 'unknown' | 'empty';

export class AttestationDiagnostic {
  readonly origin = 'firebase-app-check';
  constructor(readonly category: Category, readonly sdkCode?: SdkCode, readonly httpStatus?: number, readonly allowRequestsAfter?: number) {}
}

function recognized(value: unknown): value is SdkCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(categories, value);
}

export function classifyAttestation(error: unknown): AttestationDiagnostic {
  if (!error || typeof error !== 'object' || !('code' in error) || !recognized(error.code)) return new AttestationDiagnostic('unknown');
  const code = error.code;
  const data = 'customData' in error && error.customData && typeof error.customData === 'object' ? error.customData : {};
  const throttle = code === 'appCheck/initial-throttle' || code === 'appCheck/throttled';
  const rawStatus = (throttle || code === 'appCheck/fetch-status-error') && 'httpStatus' in data && data.httpStatus;
  const status = typeof rawStatus === 'number' && Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : undefined;
  const rawDeadline = throttle && 'allowRequestsAfter' in data && data.allowRequestsAfter;
  const now = Date.now();
  const deadline = typeof rawDeadline === 'number' && Number.isSafeInteger(rawDeadline) && rawDeadline >= now && rawDeadline <= now + 86_400_000 ? rawDeadline : undefined;
  const rejected = code !== 'appCheck/throttled' && (status === 403 || status === 404);
  return new AttestationDiagnostic(rejected ? 'rejected' : categories[code], code, status, deadline);
}

export function attestationDiagnostic(error: unknown) {
  return error && typeof error === 'object' && 'attestation' in error && error.attestation instanceof AttestationDiagnostic ? error.attestation : undefined;
}

// Bound manual interactions while leaving exchange throttling to the SDK.
export function manualCheckAfter(error: unknown) {
  const deadline = attestationDiagnostic(error)?.allowRequestsAfter;
  return deadline === undefined ? undefined : Math.min(deadline, Date.now() + 1000);
}

export function attestationMessage(diagnostic: AttestationDiagnostic) {
  const messages = {
    rejected: 'Firebase rechazó la solicitud de verificación. Si el problema persiste, contactá al operador.',
    throttled: 'Firebase pausó temporalmente la verificación. Esperá antes de reintentar.',
    exchange: 'No pudimos completar la verificación con Firebase. Revisá la conexión e intentá más tarde.',
    configuration: 'Revisá la configuración de App Check con el operador.',
    provider: 'No se pudo completar la verificación con reCAPTCHA. Intentá más tarde.',
    empty: 'Firebase no devolvió una verificación válida. Intentá más tarde.',
    unknown: 'No pudimos verificar la aplicación con Firebase. Si el problema persiste, contactá al operador.',
  };
  const deadline = diagnostic.allowRequestsAfter;
  return messages[diagnostic.category] + (deadline === undefined ? '' : ' Firebase puede limitar las nuevas verificaciones hasta el ' + new Date(deadline).toLocaleString('es-AR') + '. Podés volver a comprobar si ya hay una verificación disponible.');
}
