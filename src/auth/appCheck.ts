import type { FirebaseApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } from 'firebase/app-check';
import type { AppCheck } from 'firebase/app-check';
import { appCheckSettings, isLocalVite } from '../config/environment';
import { AttestationDiagnostic, classifyAttestation } from './attestation';
import { ApiError } from './api';

export type AppCheckTokenProvider = (scope?: 'ordinary' | 'administrative' | 'phone-verification') => Promise<string | null>;
declare global {
  interface Window { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }
}
const instances = new WeakMap<FirebaseApp, AppCheck>();
function isLocalAppCheckHost(env: ImportMetaEnv, hostname: string): boolean {
  return isLocalVite(env) && (hostname === 'localhost' || hostname === '127.0.0.1');
}
export function localAppCheckDebugEnabled(env: ImportMetaEnv, hostname: string): boolean {
  return isLocalAppCheckHost(env, hostname) && env.VITE_FIREBASE_APP_CHECK_DEBUG === 'true';
}
export function appCheckTokens(app: FirebaseApp, env: ImportMetaEnv): AppCheckTokenProvider {
  // Debug is explicit and local-only; the SDK owns generation/exchange of its debug credential.
  return async (scope = 'administrative') => {
    const hostname = self.location.hostname;
    const debug = env.VITE_FIREBASE_APP_CHECK_DEBUG;
    if (scope === 'ordinary' && isLocalAppCheckHost(env, hostname) && (debug === undefined || debug === 'false')) return null;
    const settings = appCheckSettings(env);
    if (!settings) throw new ApiError('attestation', 0, 'APP_CHECK_NOT_CONFIGURED', {}, undefined, new AttestationDiagnostic('configuration'));
    const { provider, siteKey } = settings;
    let result;
    try {
      let instance = instances.get(app);
      if (!instance) {
        if (localAppCheckDebugEnabled(env, hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        else if (self.FIREBASE_APPCHECK_DEBUG_TOKEN !== undefined) self.FIREBASE_APPCHECK_DEBUG_TOKEN = false;
        instance = initializeAppCheck(app, { provider: provider === 'v3' ? new ReCaptchaV3Provider(siteKey) : new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
        instances.set(app, instance);
      }
      result = await getToken(instance);
    } catch (error) {
      throw new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, classifyAttestation(error));
    }
    if (typeof result?.token !== 'string' || !/^[\x21-\x7e]+$/.test(result.token)) {
      throw new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, new AttestationDiagnostic('empty'));
    }
    return result.token;
  };
}
