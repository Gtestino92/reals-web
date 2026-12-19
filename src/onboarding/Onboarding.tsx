import { SearchPreference } from '../home/SearchPreference';
import { readRequirements, reportPendingRequirements } from '../legal/requirements';
import { MyProfilePreview } from '../profile/MyProfilePreview';
import { useCallback, useId, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../auth/api';
import { errorCode, terminalCodes, verificationErrorMessage, verificationRateLimited } from '../auth/errors';
import { resendVerificationCooldownMs } from '../auth/session';
import type { SessionController } from '../auth/session';
import { countries, fullProfile, hasInteractions, photos } from './contracts';
import type { Country, Fields, FullProfile, Photo } from './contracts';
import { ProfileForm } from './ProfileForm';
import { CropDialog } from './CropDialog';
import { PhotoGrid } from './PhotoGrid';
import { photoPlacements } from './photoReorder';
import { photoFileError } from './photoFiles';
import './onboarding.css';
import { SessionLoading, useStartupDestination } from '../SessionLoading';
import { parseQueue } from '../home/contracts';
import type { Home as HomeComponent } from '../home/Home';
import { AccountSection } from '../home/AccountSection';
import { useHomeNavigation } from '../home/useHomeNavigation';
import type { HomeNavigation } from '../home/useHomeNavigation';
import { FavoriteSongEditor } from '../profile/music/FavoriteSongEditor';
import { useFavoriteSong } from '../profile/music/useFavoriteSong';
import { ProfileQuestions, isProfileQuestions } from '../profile/questions/ProfileQuestions';
import { useProfileQuestions } from '../profile/questions/useProfileQuestions';

const photoRequirements = {
  PROFILE_PHOTOS_REQUIRED: ['photos', 'foto validada', 'fotos validadas'],
  PROFILE_PERSON_PHOTO_REQUIRED: ['person photos', 'foto validada donde se te vea con claridad', 'fotos validadas donde se te vea con claridad'],
  PROFILE_FULL_BODY_PHOTO_REQUIRED: ['full-body photos', 'foto validada de cuerpo completo', 'fotos validadas de cuerpo completo'],
} as const;

export function onboardingError(error: unknown, activation = false) {
  if (error instanceof ApiError && error.kind === 'backend' && error.status === 409) {
    const requirement = Object.entries(photoRequirements).find(([code]) => code === error.code)?.[1];
    const detail = error.detail.message;
    if (requirement && detail) {
      const [suffix, singular, plural] = requirement;
      const match = /^Profile must have at least ([1-9][0-9]*) validated (photos|person photos|full-body photos)$/.exec(detail);
      const count = Number(match?.[1]);
      if (match?.[0] === detail && match?.[2] === suffix && Number.isSafeInteger(count)) {
        return `Necesitás al menos ${count} ${count === 1 ? singular : plural}.`;
      }
    }
  }
  const messages: Record<string,string> = {
    EMAIL_NOT_VERIFIED: activation ? 'Verificá tu email antes de activar el perfil.' : 'Verificá tu email antes de subir fotos o activar el perfil.',
    PROFILE_PHOTOS_REQUIRED: 'Necesitás más fotos validadas para activar el perfil.',
    PROFILE_PERSON_PHOTO_REQUIRED: 'Necesitás más fotos validadas donde se te vea con claridad.',
    PROFILE_FULL_BODY_PHOTO_REQUIRED: 'Necesitás más fotos validadas de cuerpo completo.',
    PROFILE_PHOTO_MODERATION_NOT_APPROVED: 'Hay fotos pendientes de aprobación o rechazadas. Revisá sus estados.',
    PROFILE_AUTHENTICITY_VERIFICATION_REQUIRED: 'Se requiere verificar la autenticidad de tu perfil antes de activarlo.',
    PROFILE_NOT_ACTIVATABLE: 'El perfil no se puede activar en su estado actual. Actualizá el estado.',
    LEGAL_ACTION_REQUIRED: 'Revisá los documentos legales vigentes antes de continuar.',
    INVALID_PROFILE_PHOTO: 'La foto no es válida. Usá JPEG o PNG y revisá el tamaño del archivo.',
    PROFILE_PHOTO_REJECTED: 'La foto fue rechazada. Elegí otra foto que cumpla las normas de la comunidad.',
    PHOTO_POSITION_OCCUPIED: 'La posición de la foto cambió. Actualizá el estado antes de reordenar.',
  };
  if (!(error instanceof ApiError)) return 'No pudimos completar la operación. Consultá el estado y volvé a intentar.';
  if (Object.hasOwn(messages, error.code)) return messages[error.code]!;
  if (!activation && error.status === 400 && error.kind === 'invalid') return 'El servidor rechazó los datos. Revisá los campos y usá texto simple, sin etiquetas HTML.';
  if (error.kind === 'invalid') return 'La respuesta del servidor no es válida. Consultá el estado antes de continuar.';
  if (error.kind === 'network') return 'No pudimos confirmar el resultado. Revisá tu conexión y actualizá el estado.';
  if (activation) return 'No pudimos activar tu perfil. Consultá el estado y volvé a intentar.';
  return `No se pudo completar la operación${error.code ? ` (${error.code})` : ''}. Revisá los datos y actualizá el estado.`;
}
interface Model { profile: FullProfile | null; photos: Photo[] | null; interactions: boolean | null }
export function Onboarding({ Home, active = true, controller, management, navigation: providedNavigation, onBack, onPreferencesSaved, onHomeInvalidated, onNavigationBlockedChange, onAccountAvailableChange, onAdminNavigationBlockedChange }: { Home: typeof HomeComponent; active?: boolean; onAdminNavigationBlockedChange?: ((blocked: boolean) => void) | undefined; controller: SessionController; management?: 'details' | 'filters'; navigation?: HomeNavigation; onAccountAvailableChange?: (available: boolean) => void; onBack?: () => void; onPreferencesSaved?: () => void; onHomeInvalidated?: () => void; onNavigationBlockedChange?: (blocked: boolean) => void }) {
  const [model, setModel] = useState<Model | null>(null), [catalog, setCatalog] = useState<Country[]>([]), [countryError,setCountryError] = useState('');
  const previousProfile = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    const id = model?.profile?.id;
    if (!management && previousProfile.current === null && id) window.scrollTo(0, 0);
    if (model) previousProfile.current = id ?? null;
  }, [model, management]);
  const [busy, setBusy] = useState(!management), [blocked,setBlocked] = useState(true);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [blockingRead, setBlockingRead] = useState(!!management);
  const [navigationLocked, setNavigationLocked] = useState(!management);
  const readError = useRef(false);
  const photoRead = useRef<AbortController>(null);
  const [photoReadError, setPhotoReadError] = useState('');
  const countryRead = useRef<AbortController>(null);
  const [error, setError] = useState<{ message: string; activation: boolean } | null>(null);
  const activationErrorId = useId();
  const [savingProfile, setSavingProfile] = useState<'create' | 'details' | 'filters' | null>(null);
  const [activating, setActivating] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; profileMode: 'create' | 'details' | 'filters' | null }>({ message: '', profileMode: null });
  const { message, profileMode: feedbackProfile } = feedback;
  const setMessage = (message: string) => setFeedback({ message, profileMode: null });
  const [verified,setVerified] = useState(controller.emailVerified), [success,setSuccess] = useState(false);
  const [crop,setCrop] = useState<{ file: File; photo: Photo | undefined; position: number } | null>(null);
  const cropOwned = useRef(false);
  const [photoError,setPhotoError] = useState('');
  const closeCrop = () => { cropOwned.current = false; setCrop(null); };
  const [sendAt,setSendAt] = useState(() => controller.snapshot.verificationDeliveryError?.resendAt ?? 0), [checkAt,setCheckAt] = useState(0), [now,setNow] = useState(Date.now());
  const [verificationFeedback, setVerificationFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const owner = useRef<{ abort: AbortController; locked: boolean; background: boolean; navigationLocked: boolean; reading: boolean; writeUncertain: boolean; operation: AbortController | null; creationNeedsCheck: boolean; activationNeedsCheck: boolean } | null>(null);
  const accountLocked = useRef(false);
  const [dirtyForms, setDirtyForms] = useState({ create: false, details: false, filters: false });
  const formDirty = Object.values(dirtyForms).some(Boolean);
  const reportFormDirty = useMemo(() => {
    const report = (mode: 'create' | 'details' | 'filters') => (dirty: boolean) => setDirtyForms(current => current[mode] === dirty ? current : { ...current, [mode]: dirty });
    return { create: report('create'), details: report('details'), filters: report('filters') };
  }, []);
  useLayoutEffect(() => { onAdminNavigationBlockedChange?.(formDirty); return () => onAdminNavigationBlockedChange?.(false); }, [formDirty, onAdminNavigationBlockedChange]);
  const [accountBusy, setAccountBusy] = useState(false);
  const nestedHomeLock = useRef(false);
  const [nestedHomeBlocked, setNestedHomeBlocked] = useState(false), [nestedManagement, setNestedManagement] = useState(false);
  const reportNestedHomeLock = useCallback((value: boolean) => { nestedHomeLock.current = value; setNestedHomeBlocked(value); onNavigationBlockedChange?.(value || !!owner.current?.navigationLocked || cropOwned.current || accountLocked.current); }, [onNavigationBlockedChange]);
  const setupNavigationEnabled = !management && model?.profile?.status !== 'ACTIVE';
  const setupNavigation = useHomeNavigation(() => (!owner.current?.locked || owner.current.background) && !cropOwned.current && !accountLocked.current && !nestedHomeLock.current, setupNavigationEnabled && !providedNavigation);
  const navigation = providedNavigation ?? setupNavigation;
  const setupEditing = setupNavigationEnabled && !!model?.profile && navigation.destination === 'setup-details';
  const setupEditEntry = useRef<HTMLButtonElement>(null), setupEditHeading = useRef<HTMLHeadingElement>(null);
  const setupEditScroll = useRef(0), wasSetupEditing = useRef(false);
  // An ACTIVE-management trail (a confirmed ACTIVE→DRAFT/INACTIVE transition, Back/Forward into an
  // older entry) has no setup surface: replace it so setup shows its main surface, never the editor.
  const retiredManagement = setupNavigationEnabled && navigation.trailIncludesActiveManagement;
  useLayoutEffect(() => { if (retiredManagement) navigation.retireToHome(); }, [retiredManagement, navigation]);
  useLayoutEffect(() => {
    if (setupEditing) {
      window.scrollTo(0, 0);
      setupEditHeading.current?.focus({ preventScroll: true });
    } else if (wasSetupEditing.current && navigation.destination === 'home') {
      setupEditEntry.current?.focus({ preventScroll: true });
      window.scrollTo(0, setupEditScroll.current);
    }
    wasSetupEditing.current = setupEditing;
  }, [setupEditing, navigation.destination]);
  const previewActive = navigation.destination === 'my-profile-preview';
  const previewEntry = useRef<HTMLButtonElement>(null), previewScroll = useRef(0), wasPreview = useRef(false);
  useLayoutEffect(() => {
    if (wasPreview.current && !previewActive) { previewEntry.current?.focus({ preventScroll: true }); window.scrollTo(0, previewScroll.current); }
    wasPreview.current = previewActive;
  }, [previewActive]);
  const questionsActive = isProfileQuestions(navigation.destination);
  const questions = useProfileQuestions(controller, active && questionsActive);
  // The favorite song is retained here across preview/questions/Preferences returns. It reads only for an owned
  // DRAFT/ACTIVE profile while its section is the visible destination; its first read joins this screen's boundary.
  const songEligible = !model || (!!model.profile && ['DRAFT', 'ACTIVE'].includes(model.profile.status) && model.profile.id === controller.snapshot.profile?.id);
  const songForeground = active && management !== 'filters' && !previewActive && !questionsActive && !setupEditing && !nestedManagement;
  const song = useFavoriteSong(controller, { enabled: songEligible, foreground: songForeground });
  // Setup joins only its first presentation; a profile created later reveals the section when its read settles.
  const songSetupReleased = useRef(false);
  const setupLoading = !management && ((!model && busy) || (song.initialPending && !songSetupReleased.current));
  if (!management && model && !setupLoading) songSetupReleased.current = true;
  const starting = useStartupDestination(!management && active && !busy && !setupLoading && !model?.interactions);
  useLayoutEffect(() => {
    if (questionsActive) setMessage('');
    if (questionsActive && !questions.identity) navigation.backTo(management ? 'profile' : 'home');
  }, [questionsActive, questions.identity, management, navigation]);
  const questionsEntry = useRef<HTMLButtonElement>(null), parentScroll = useRef(0), wasQuestions = useRef(false);
  useLayoutEffect(() => {
    if (wasQuestions.current && !questionsActive) {
      questionsEntry.current?.focus({ preventScroll: true });
      window.scrollTo(0, parentScroll.current);
    }
    wasQuestions.current = questionsActive;
  }, [questionsActive]);
  const openQuestions = () => {
    if (!owner.current || (owner.current.locked && !owner.current.background) || cropOwned.current || accountLocked.current || nestedHomeLock.current || nestedManagement || busy || blocked || !model || !['DRAFT', 'ACTIVE'].includes(model.profile?.status ?? '')) return;
    parentScroll.current = window.scrollY;
    navigation.open('profile-questions');
  };
  const loadCountries = async (lifetime: AbortSignal) => {
    countryRead.current?.abort();
    const request = new AbortController();
    countryRead.current = request;
    const signal = AbortSignal.any([lifetime, request.signal]);
    try {
      const result = countries(await controller.request('/reference/countries', signal));
      if (!signal.aborted) { setCatalog(result); setCountryError(result.length ? '' : 'No hay países disponibles.'); }
    } catch {
      if (!signal.aborted) setCountryError('No se pudo cargar el catálogo de países.');
    } finally {
      if (!signal.aborted) setLoadingCountries(false);
    }
  };
  const loadManagementPhotos = async (profile: FullProfile, lifetime: AbortSignal) => {
    photoRead.current?.abort();
    const request = new AbortController();
    photoRead.current = request;
    const signal = AbortSignal.any([lifetime, request.signal]);
    const account = controller.snapshot.account;
    const current = () => !signal.aborted && controller.snapshot.phase === 'ready' && controller.snapshot.account === account &&
      controller.snapshot.profile?.id === profile.id && controller.snapshot.profile.status === profile.status;
    try {
      const list = photos(await controller.request('/me/profile/photos', signal));
      if (!current()) return;
      setModel(existing => existing?.profile?.id === profile.id && existing.profile.status === profile.status
        ? { ...existing, photos: list } : existing);
      setPhotoReadError('');
    } catch (failure) {
      if (!current()) return;
      if (failure instanceof ApiError && (failure.kind === 'authorization' || failure.status === 401 || failure.status === 403)) {
        setModel(null);
        setBlocked(true);
        setError({ message: onboardingError(failure), activation: false });
      } else {
        setPhotoReadError('No pudimos actualizar tus fotos. Revisá tu conexión y volvé a intentar.');
      }
    }
  };
  const reconcile = async (signal: AbortSignal, verifyWrite: boolean, textWrite = false) => {
    const account = controller.snapshot.account;
    if (!account) throw new Error('Sesión no disponible');
    const readProfile = async (readSignal: AbortSignal) => {
      try { return fullProfile(await controller.request('/me/profile', readSignal), account.id); }
      catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'PROFILE_NOT_FOUND' || error.status !== 404) throw error;
        return null;
      }
    };
    const readQueue = async (readSignal: AbortSignal) =>
      !!parseQueue(await controller.request('/matchmaking/queue', readSignal), account.id);
    let profile: FullProfile | null;
    let queued = false;
    let requirements: Awaited<ReturnType<typeof readRequirements>> | undefined;
    if (management) {
      // Profile, queue and legal reads are independent of each other, so revalidation and write verification read
      // them together; the first failure aborts the rest. Only a revalidation leaves management on an active queue;
      // a verified write reports it through `queued`.
      const reads = new AbortController();
      const readSignal = AbortSignal.any([signal, reads.signal]);
      const activeQueue = Symbol();
      try {
        [profile, queued, requirements] = await Promise.all([
          readProfile(readSignal),
          readQueue(readSignal).then(inQueue => { if (inQueue && !verifyWrite) throw activeQueue; return inQueue; }),
          readRequirements(controller, readSignal),
        ]);
      } catch (error) {
        if (error === activeQueue) return null;
        throw error;
      } finally {
        reads.abort();
      }
    } else {
      profile = await readProfile(signal);
    }
    // A confirmed text-only details save leaves photos untouched: the confirmed list stays and is re-read off the
    // critical path. Photo and uncertain writes keep the blocking photo verification below.
    const progressivePhotos = (!verifyWrite || textWrite) && management === 'details' && profile?.status === 'ACTIVE';
    const retainPhotos = management === 'filters' || progressivePhotos;
    const list = !profile ? [] : retainPhotos ? null : photos(await controller.request('/me/profile/photos', signal));
    let interactions: boolean | null = false;
    if (profile?.status === 'DRAFT' || profile?.status === 'INACTIVE') {
      try { interactions = hasInteractions(await controller.request('/me/home',signal)); }
      catch (error) {
        if (
          signal.aborted ||
          (error instanceof ApiError && error.kind === 'authorization') ||
          terminalCodes.has(errorCode(error)) ||
          errorCode(error).startsWith('ACCOUNT_')
        ) throw error;
        interactions = null;
      }
    }
    signal.throwIfAborted();
    return { profile, photos: list, legal: requirements, interactions, queued, progressivePhotos, retainPhotos };
  };
  const run = async (task?: (signal: AbortSignal) => Promise<void>, activation = false, background = false, profileMode?: 'create' | 'details' | 'filters') => {
    const resource = owner.current;
    const account = controller.snapshot.account;
    const currentAccount = () => controller.snapshot.phase === 'ready' && controller.snapshot.account === account;
    if (!resource || resource.abort.signal.aborted || accountLocked.current || !account || !currentAccount() || (background && resource.writeUncertain)) return false;
    if (resource.locked) {
      if (background || !resource.background) return false;
      resource.operation?.abort();
    }
    photoRead.current?.abort();
    const operation = new AbortController();
    resource.operation = operation; resource.locked = true; resource.background = background;
    resource.reading = !task;
    resource.navigationLocked = resource.writeUncertain || (!background && (!management || !!task));
    if (resource.navigationLocked) onNavigationBlockedChange?.(true);
    if (!background) {
      setNavigationLocked(resource.navigationLocked); setBusy(true); setBlockingRead(!!management && !task);
      setSavingProfile(profileMode ?? null); setActivating(activation); setError(null); setMessage(''); setPhotoError('');
    }
    const signal = AbortSignal.any([resource.abort.signal, operation.signal]);
    let failure: unknown;
    let returnHome = false;
    let savedPreferences = false;
    const activeFilters = management === 'filters' && profileMode === 'filters' && model?.profile?.status === 'ACTIVE';
    const textWrite = !!task && management === 'details' && profileMode === 'details' && !resource.writeUncertain;
    try { if (task) await task(signal); }
    catch (e) { failure = e; }
    try {
      signal.throwIfAborted();
      const result = await reconcile(signal, !!task || resource.writeUncertain, textWrite && !failure);
      signal.throwIfAborted();
      if (!currentAccount()) return false;
      if (!result) {
        setBlocked(true);
        onHomeInvalidated?.();
        returnHome = true;
        return true;
      }
      if (foreground.current && result.legal && !result.legal.satisfied) reportPendingRequirements(controller, result.legal.documents);
      controller.installProfile(result.profile);
      setModel(existing => ({
        ...result,
        photos: result.retainPhotos && existing && existing.profile?.id === result.profile?.id &&
          existing.profile?.status === result.profile?.status
          ? existing.photos : result.photos,
      }));
      setVerified(controller.emailVerified);
      if (result.progressivePhotos && result.profile) void loadManagementPhotos(result.profile, resource.abort.signal);
      else if (management === 'details') setPhotoReadError('');
      const activated = result.profile?.status === 'ACTIVE';
      if (!failure && ((profileMode === 'create' && !result.profile) || (activation && !activated))) failure = new ApiError('invalid');
      const uncertain = failure instanceof ApiError && (failure.kind === 'network' || failure.kind === 'invalid' || ((activation || !!management) && (failure.kind === 'attestation' || failure.status >= 500 || failure.status === 408)));
      // A background 404 can arrive while a disconnected POST is still finishing.
      // Only a foreground check or a confirmed profile releases the creation gate.
      if (result.profile || !background) resource.creationNeedsCheck = false;
      if (profileMode === 'create' && !result.profile && (uncertain || errorCode(failure) === 'PROFILE_ALREADY_EXISTS')) resource.creationNeedsCheck = true;
      if (activated || !background) resource.activationNeedsCheck = false;
      if (activation && !activated && uncertain) resource.activationNeedsCheck = true;
      if (management && !background) {
        resource.writeUncertain = !!task && (uncertain || !(failure === undefined || failure instanceof ApiError));
      }
      setBlocked(result.queued || resource.creationNeedsCheck || resource.activationNeedsCheck || resource.writeUncertain || (uncertain && profileMode !== 'create' && !activation));
      if (!task && readError.current && !resource.writeUncertain) { readError.current = false; setError(null); }
      returnHome = result.queued && !failure;
      if (result.queued) onHomeInvalidated?.();
      savedPreferences = activeFilters && !failure && activated && result.profile?.id === model?.profile?.id;
      if (activated && !management) setError(current => current?.activation ? null : current);
      if ((management || profileMode && profileMode !== 'create') && task && !failure && !signal.aborted) setFeedback({ message: 'Cambios guardados.', profileMode: profileMode ?? null });
      if (activation && !failure && activated) setSuccess(true);
      if (failure && (profileMode !== 'create' || !result.profile) && (!activation || !activated)) {
        setError({ message: onboardingError(failure, activation), activation });
      }
    } catch (e) {
      if (!signal.aborted && currentAccount()) {
        if (profileMode === 'create') resource.creationNeedsCheck = true;
        if (activation) resource.activationNeedsCheck = true;
        const activationFeedback = resource.activationNeedsCheck;
        if (management && task) resource.writeUncertain = true;
        readError.current = !task && !resource.writeUncertain;
        const accessDenied = e instanceof ApiError && (e.kind === 'authorization' || e.status === 401 || e.status === 403);
        if (management && accessDenied) setModel(null);
        setBlocked(true); setError({ message: onboardingError(failure ?? e, activationFeedback), activation: activationFeedback });
      }
    }
    finally {
      if (owner.current === resource && !signal.aborted && resource.operation === operation && currentAccount()) {
        resource.locked = false; resource.background = false; resource.operation = null;
        if (resource.writeUncertain) onHomeInvalidated?.();
        resource.navigationLocked = resource.writeUncertain;
        setNavigationLocked(resource.navigationLocked); setBusy(false); setBlockingRead(false); setSavingProfile(null); setActivating(false);
        onNavigationBlockedChange?.(resource.navigationLocked || cropOwned.current || accountLocked.current || nestedHomeLock.current);
        if (savedPreferences) onPreferencesSaved?.();
        else if (returnHome) onBack?.();
      }
    }
    return true;
  };
  const foreground = useRef(active); foreground.current = active;
  const runLatest = useRef(run); runLatest.current = run;
  const previousEntry = useRef({ active, management });
  useLayoutEffect(() => {
    const previous = previousEntry.current;
    previousEntry.current = { active, management };
    const resource = owner.current;
    if (!resource) return;
    if (management && (!active || management !== previous.management)) photoRead.current?.abort();
    if (management && (!active || management !== previous.management) && resource.operation && resource.reading && !resource.navigationLocked) {
      resource.operation?.abort();
      resource.locked = false; resource.background = false; resource.operation = null;
      setBusy(false); setBlockingRead(false);
    }
    if (active && (!previous.active || management !== previous.management)) {
      void runLatest.current(undefined, false, !!management && !!model && !blocked);
    }
  }, [active, management]);
  useEffect(() => {
    const resource = { abort: new AbortController(), locked: false, background: false, navigationLocked: !management, reading: true, writeUncertain: false, operation: null as AbortController | null, creationNeedsCheck: false, activationNeedsCheck: false }; owner.current = resource;
    queueMicrotask(() => { if (!resource.abort.signal.aborted) { void loadCountries(resource.abort.signal); if (!management || foreground.current) void runLatest.current(); } });
    const resume = () => { if (foreground.current && document.visibilityState === 'visible') void runLatest.current(undefined, false, true); };
    document.addEventListener('visibilitychange',resume);
    return () => { resource.abort.abort(); document.removeEventListener('visibilitychange',resume); if (owner.current === resource) owner.current = null; };
    // Controller identity owns this component for its entire mounted lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller]);
  useEffect(() => { if (sendAt <= Date.now() && checkAt <= Date.now()) return; const timer = window.setInterval(() => setNow(Date.now()),1000); return () => clearInterval(timer); },[sendAt,checkAt]);
  const verifyEmail = (send: boolean) => {
    if (busy || blocked || accountBusy || Date.now() < (send ? sendAt : checkAt)) return;
    void run(async signal => {
      setVerificationFeedback(null);
      let value: boolean;
      try {
        value = await controller.verifyEmail(send, signal);
        signal.throwIfAborted();
      } catch (failure) {
        if (signal.aborted || (failure instanceof DOMException && failure.name === 'AbortError')) return;
        if (verificationRateLimited(failure)) {
          const at = Date.now();
          setNow(at);
          if (send) setSendAt(at + resendVerificationCooldownMs);
          else setCheckAt(at + 10_000);
        }
        setVerificationFeedback({ message: verificationErrorMessage(failure, send), error: true });
        return;
      }
      const at = Date.now();
      setNow(at);
      if (send) {
        setSendAt(at + resendVerificationCooldownMs);
        setVerificationFeedback({ message: 'Te enviamos un nuevo correo de verificación.', error: false });
      } else {
        setVerified(value);
        setCheckAt(at + 10_000);
        if (value) setMessage('Email verificado.');
        else setVerificationFeedback({ message: 'Todavía no vemos el email verificado. Abrí el link del correo y volvé a intentar.', error: false });
      }
    });
  };
  const writeProfile = (fields: Fields, mode: 'create' | 'details' | 'filters') => {
    if (blocked || (mode === 'create' && owner.current?.creationNeedsCheck)) return;
    void run(async signal => {
      const body = mode === 'create' ? fields : mode === 'details' ? { displayName: fields.displayName, city: fields.city, countryCode: fields.countryCode, bio: fields.bio } : { intention: fields.intention, lookingForGenders: fields.lookingForGenders, preferredMinAge: fields.preferredMinAge, preferredMaxAge: fields.preferredMaxAge, maxDistanceKm: fields.maxDistanceKm };
      const raw = await controller.request(mode === 'filters' ? '/me/profile/match-filters' : '/me/profile',signal,mode === 'create' ? 'POST' : mode === 'details' ? 'PATCH' : 'PUT',body);
      const result = fullProfile(raw,controller.snapshot.account?.id ?? '');
      if (mode === 'create' ? result.status !== 'DRAFT' : result.id !== model?.profile?.id) throw new ApiError('invalid');
    }, false, false, mode);
  };
  const mutatePhoto = (path: string, method: string, body?: unknown) => { if (!blocked && model?.photos && !photoReadError) void run(async signal => { await controller.request(`/me/profile/photos${path}`,signal,method,body); }); };
  const reorderPhoto = (photoId: string, target: number) => {
    const resource = owner.current;
    if (!resource || resource.abort.signal.aborted || (resource.locked && !resource.background) || accountLocked.current || busy || blocked || cropOwned.current || controller.snapshot.phase !== 'ready' || controller.snapshot.profile?.id !== model?.profile?.id) return;
    if (!model?.photos || photoReadError) return;
    const placements = photoPlacements(model.photos,photoId,target);
    if (placements) mutatePhoto('/reorder','PUT',{ placements });
  };
  const selectFiles = (files: File[], position: number, photo?: Photo) => {
    const resource = owner.current;
    if (!resource || resource.abort.signal.aborted || (resource.locked && !resource.background) || accountLocked.current || busy || blocked || !verified || !controller.emailVerified || cropOwned.current || controller.snapshot.phase !== 'ready' || controller.snapshot.profile?.id !== model?.profile?.id) return;
    if (!model?.photos || photoReadError) return;
    if (files.length !== 1) { setPhotoError('Elegí o soltá una sola foto JPEG o PNG por vez. No se admiten carpetas.'); return; }
    const file = files[0];
    if (!file) return;
    const invalid = photoFileError(file);
    if (invalid) { setPhotoError(invalid); return; }
    setPhotoError(''); cropOwned.current = true; setCrop({ file,position,photo });
  };
  const disabled = busy || blocked || accountBusy;
  // Activation applies to the persisted profile; unsaved editor input is neither required nor submitted.
  const activationDisabled = disabled || !!crop || !verified || nestedHomeBlocked || nestedManagement;
  const activate = () => {
    if (activationDisabled || cropOwned.current || nestedHomeLock.current || owner.current?.activationNeedsCheck) return;
    void run(async signal => {
      const emailVerified = await controller.verifyEmail(false, signal);
      signal.throwIfAborted();
      if (!emailVerified) throw new ApiError('backend', 409, 'EMAIL_NOT_VERIFIED');
      const result = fullProfile(await controller.request('/me/profile/activation', signal, 'POST'), controller.snapshot.account?.id ?? '');
      if (result.status !== 'ACTIVE' || result.id !== model?.profile?.id) throw new ApiError('invalid');
    }, true);
  };
  const uploadGuidance = blocked ? 'No pudimos confirmar el estado. Revisá el error y usá «Consultar estado» antes de subir fotos.'
    : !verified ? 'Verificá tu email antes de subir fotos. Usá «Reenviar correo» y «Ya verifiqué» en la sección anterior.'
    : crop ? 'Terminá o cancelá el recorte actual antes de elegir otra foto.'
    : 'Elegí o arrastrá una sola foto JPEG o PNG de hasta 15 MB. Podés recortarla antes de subirla.';
  useLayoutEffect(() => { onNavigationBlockedChange?.(active && (navigationLocked || !!crop || accountBusy || nestedHomeBlocked)); }, [active, navigationLocked, crop, accountBusy, nestedHomeBlocked, onNavigationBlockedChange]);
  const accountAvailable = !management && !!model && model.profile?.status !== 'ACTIVE';
  useLayoutEffect(() => { onAccountAvailableChange?.(accountAvailable); return () => onAccountAvailableChange?.(false); }, [accountAvailable, onAccountAvailableChange]);
  const creating = !!model && !model.profile;
  const initialDeliveryError = !verified ? controller.snapshot.verificationDeliveryError?.message : undefined;
  const activationInline = !!error?.activation && !setupEditing && !management && !!model?.profile && model.profile.status !== 'ACTIVE';
  const errorAlert = error && <p id={activationInline ? activationErrorId : undefined} role="alert">{error.message}</p>;
  const checkStatus = (error || blocked) && !busy && <button type="button" aria-describedby={activationInline ? activationErrorId : undefined} disabled={!!crop || ((creating || activationInline) && accountBusy) || (activationInline && (nestedHomeBlocked || nestedManagement))} onClick={() => void run()}>Consultar estado</button>;
  const questionsSection = ['DRAFT', 'ACTIVE'].includes(model?.profile?.status ?? '') && <section className="home-card profile-question-entry"><h3>Preguntas del perfil</h3><p>Son opcionales y públicas. Podés responder varias y elegir hasta tres para mostrar en tu perfil.</p><button ref={questionsEntry} type="button" className="login-button login-primary" disabled={disabled || !!crop || nestedHomeBlocked || nestedManagement} onClick={openQuestions}>Responder o editar</button></section>;
  const profileForm = (mode: 'details' | 'filters', profile: FullProfile) => (
      <ProfileForm key={profile.id} profile={profile} mode={mode} catalog={catalog} countryError={countryError}
        retryCountries={() => { const r = owner.current; if (r) void loadCountries(r.abort.signal); }}
        saving={savingProfile === mode} saved={feedbackProfile === mode} onDirtyChange={reportFormDirty[mode]}
        busy={disabled || !!crop || (management === 'details' && mode === 'details' && loadingCountries) || (!management && !setupEditing)} submit={writeProfile}/>
  );
  const editForm = (mode: 'details' | 'filters', profile: FullProfile) => (
    <FormSection key={mode} title={mode === 'details' ? 'Datos del perfil' : 'Preferencias de búsqueda'}>{profileForm(mode, profile)}</FormSection>
  );
  const [detailsVisited, setDetailsVisited] = useState(management === 'details');
  if (management === 'details' && !detailsVisited) setDetailsVisited(true);
  const preferenceOwner = JSON.stringify([controller.snapshot.account?.id, controller.sessionGeneration]);
  const [settledOwner, setSettledOwner] = useState<string | null>(null);
  const preferenceSettled = useCallback(() => setSettledOwner(preferenceOwner), [preferenceOwner]);
  const managementSkeleton = !!management && (blockingRead || (!model && !error) ||
    (management === 'filters' && settledOwner !== preferenceOwner) || (management === 'details' && song.initialPending));
  const retryManagementPhotos = () => {
    const resource = owner.current;
    const profile = model?.profile;
    if (resource && !resource.locked && profile?.status === 'ACTIVE' && !blocked) {
      void loadManagementPhotos(profile, resource.abort.signal);
    }
  };
  if (setupLoading) return starting ? null : <SessionLoading />;
  return <><div className="onboarding" hidden={questionsActive || previewActive} aria-busy={!management && busy}>
    {management && <header className="home-heading"><h2>{management === 'details' ? 'Tu perfil' : 'Preferencias'}</h2><button type="button" className="login-button login-outlined" disabled={navigationLocked || !!crop || accountBusy || nestedHomeBlocked} onClick={onBack}>Volver a Inicio</button></header>}
    <div>
    <div hidden={managementSkeleton}>
    {management && <div hidden={management !== 'filters'}><FormSection title="Preferencias de búsqueda">
      <SearchPreference key={preferenceOwner} controller={controller} active={active && management === 'filters'} onVerify={() => navigation.open('phone-verification')} onSettled={preferenceSettled}/>
      {model?.profile && profileForm('filters', model.profile)}
    </FormSection></div>}
    {!creating && !activationInline && errorAlert}{message && !feedbackProfile && <p role="status">{message}</p>}
    {busy && !activating && !managementSkeleton && <p className="home-loading-status" role="status">Actualizando estado…</p>}
    {!creating && !activationInline && checkStatus}
    {model && success && model.profile?.status === 'ACTIVE' ? <><h2>Tu perfil está activo</h2><p>Ya podés entrar a Inicio y buscar un chat cuando quieras.</p><p>Tus fotos quedaron guardadas. Si más adelante las cambiás, puede que revisemos tu perfil otra vez.</p><button onClick={() => setSuccess(false)}>Ir a Inicio</button></> : model && !model.profile ? <>
      <h2>Crear perfil</h2><p>Completá tus datos principales. Después vas a poder sumar fotos y activar tu perfil.</p>
      {initialDeliveryError && <p role="alert">{initialDeliveryError} Podés crear tu perfil y pedir otro correo desde la sección de verificación.</p>}
      <ProfileForm onDirtyChange={reportFormDirty.create} catalog={catalog} countryError={countryError} retryCountries={() => { const r = owner.current; if (r) void loadCountries(r.abort.signal); }} busy={disabled} saving={savingProfile === 'create'} submit={writeProfile} creationFeedback={<>{errorAlert}{checkStatus}</>} />
    </> : model?.profile ? <>
      {!management && <div hidden={!setupEditing} inert={!setupEditing}>
        <header className="home-heading setup-heading">
          <h2 ref={setupEditHeading} tabIndex={-1}>Datos y preferencias</h2>
          <button className="login-button login-outlined" type="button" disabled={busy || accountBusy} onClick={() => navigation.backTo('home')}>Volver a fotos y activación</button>
        </header>
        <p>Podés editar tus datos y preferencias antes de activar el perfil.</p>
        {editForm('details', model.profile)}
        {editForm('filters', model.profile)}
      </div>}
      <div hidden={setupEditing} inert={setupEditing} className={management ? undefined : 'profile-setup'}>
      {!management && <>
        <header className="home-heading setup-heading"><h2>Completá tu perfil</h2>
          <button type="button" ref={setupEditEntry} className="login-button login-outlined" disabled={busy || !!crop || accountBusy || nestedHomeBlocked || nestedManagement} onClick={() => { setupEditScroll.current = window.scrollY; navigation.open('setup-details'); }}>Editar datos y preferencias</button>
        </header>
        <p>{model.profile.status === 'DRAFT' ? 'Tu perfil está en borrador' : 'Tu perfil está inactivo'}</p>
      </>}
      {management && model.profile.status !== 'ACTIVE' && <p>Estado: {model.profile.status}</p>}
      {model.interactions === true && <aside><h3>Inicio: interacciones vigentes</h3><p>Tenés interacciones en curso. Podés consultarlas y continuarlas desde Actividad.</p></aside>}
      {model.interactions === true && <Home delegateProfileQuestions active={active && !setupEditing && !questionsActive && !previewActive && !managementSkeleton} controller={controller} navigation={setupNavigationEnabled ? navigation : undefined} onNavigationBlockedChange={reportNestedHomeLock} onManagementActiveChange={setNestedManagement} />}
      {model.interactions === null && <aside><h3>Inicio no disponible</h3><p>No pudimos consultar tus interacciones. Su estado es desconocido. Podés seguir completando el perfil o reintentar la consulta de Inicio.</p><button disabled={disabled || !!crop} onClick={() => void run()}>Reintentar Inicio</button></aside>}
      {!verified && <section id="email-verification" aria-label="Verificá tu email" tabIndex={-1}>
        <h3>Verificá tu email</h3>
        <p>Abrí el link del correo de verificación y volvé para continuar.</p>
        <button type="button" disabled={disabled || sendAt > now} onClick={() => verifyEmail(true)}>Reenviar correo{sendAt > now ? ` (${Math.ceil((sendAt-now)/1000)} s)` : ''}</button>
        <button type="button" disabled={disabled || checkAt > now} onClick={() => verifyEmail(false)}>Ya verifiqué</button>
        {verificationFeedback ? <p role={verificationFeedback.error ? 'alert' : 'status'}>{verificationFeedback.message}</p> : initialDeliveryError && <p role="alert">{initialDeliveryError}</p>}
      </section>}
      {management && detailsVisited && <div hidden={management !== 'details'}>{editForm('details', model.profile)}{questionsSection}</div>}
      {(!management || detailsVisited) && <PhotoSection hidden={management === 'filters'}>{management && <p>Hasta nueve fotos. Los cambios pueden requerir una nueva revisión del perfil. Revisá los estados de validación y moderación de cada foto.</p>}
        {photoReadError && <p role="alert">{photoReadError} <button type="button" disabled={disabled || !!crop} onClick={retryManagementPhotos}>Reintentar fotos</button></p>}
        {model.photos === null && !photoReadError && !error && <>
          <p role="status">Cargando fotos…</p>
          <div className="photo-grid photo-metadata-placeholder" aria-hidden="true">{Array.from({ length: 3 }, (_, index) => <div className="placeholder-photo" key={index} />)}</div>
        </>}
        {model.photos !== null && <>
          <p id="photo-upload-guidance" role="status">{uploadGuidance}</p>
          {!verified && <p><a href="#email-verification">Ir a la verificación de email</a></p>}
          {photoError && <p role="alert">{photoError}</p>}
          <PhotoGrid photos={model.photos} disabled={disabled || !!crop || !!photoReadError} uploadsDisabled={disabled || !verified || !!crop || !!photoReadError} onSelect={selectFiles} onMove={reorderPhoto}
            onRetryPhoto={management && model.profile.status === 'ACTIVE' ? retryManagementPhotos : () => { void run(undefined, false, true); }}
            onDelete={photo => { if (window.confirm('¿Eliminar esta foto?')) mutatePhoto(`/${encodeURIComponent(photo.id)}`,'DELETE'); }} />
        </>}
      </PhotoSection>}

      {!management && questionsSection}
      {songForeground && !managementSkeleton && song.state && <FavoriteSongEditor key={song.state.identity} model={song}/>}

      {!management && <section className="setup-activation" aria-label="Activación del perfil">
        <h3>Tu perfil está casi listo</h3>
        <p>Activar tu perfil es el último paso para empezar a usar Reals.</p>
        {!verified && <p id="activation-email-guidance">Verificá tu email y presioná «Ya verifiqué» antes de activar el perfil.</p>}
        {activationInline && errorAlert}
        {activationInline && checkStatus}
        <button type="button" className="profile-submit" aria-busy={activating} aria-describedby={[!verified && 'activation-email-guidance', activationInline && activationErrorId].filter(Boolean).join(' ') || undefined} disabled={activationDisabled} onClick={activate}>Activar perfil</button>
        <p className="setup-activation-progress" role="status">{activating ? 'Activando perfil…' : ''}</p>
      </section>}
      {['DRAFT', 'ACTIVE'].includes(model.profile.status) && <section hidden={management === 'filters'} className="home-card profile-question-entry"><button ref={previewEntry} type="button" className="login-button login-outlined" disabled={disabled || !!crop || nestedHomeBlocked || nestedManagement} onClick={() => { previewScroll.current = window.scrollY; navigation.open('my-profile-preview'); }}>Vista previa de mi perfil</button><p>{management ? 'Así se ven tus datos públicos confirmados. Los cambios sin guardar no se muestran.' : 'La vista previa es privada. Solo muestra los datos guardados y no activa ni publica tu perfil.'}</p></section>}
      </div>
    </> : null}
    {!management && model && model.profile?.status !== 'ACTIVE' && <div className={model.profile ? 'setup-account' : undefined}><AccountSection controller={controller} disabled={busy || !!crop} setup onNavigationBlockedChange={value => { accountLocked.current = value; setAccountBusy(value); onNavigationBlockedChange?.(value || !!owner.current?.navigationLocked || cropOwned.current || nestedHomeLock.current); }} /></div>}
    {crop && <CropDialog file={crop.file} onCancel={closeCrop} onConfirm={async blob => { if (blocked) return; const data = new FormData(); data.append('file',blob,'profile.jpg'); if (!crop.photo) data.append('position',String(crop.position)); const attempted = await run(async signal => { await controller.request(crop.photo ? `/me/profile/photos/${encodeURIComponent(crop.photo.id)}/file` : '/me/profile/photos',signal,crop.photo ? 'PUT' : 'POST',data); }); if (!attempted) throw new Error('Hay una operación en curso. Volvé a intentar.'); if (owner.current && !owner.current.abort.signal.aborted) closeCrop(); }}/ >}
    </div>
    {managementSkeleton && <><p className="home-loading-status" role="status">Cargando {management === 'details' ? 'perfil' : 'preferencias'}…</p><div className="home-placeholder management-placeholder" aria-hidden="true"><div className="home-card">{Array.from({ length: 4 }, (_, i) => <div className="placeholder-field" key={i}><span/><span/></div>)}</div></div></> }
    </div>
  </div>{previewActive && active && <MyProfilePreview controller={controller} onBack={() => navigation.backTo(management ? 'profile' : 'home')}/>}<ProfileQuestions model={questions} navigation={navigation} onReturn={() => navigation.backTo(management ? 'profile' : 'home')}/></>;
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title}><h3>{title}</h3>{children}</section>;
}

function PhotoSection({ children, hidden }: { children: React.ReactNode; hidden: boolean }) {
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  return <section className="photo-section" hidden={hidden}>
    <h3><button type="button" className="photo-section-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}><span>Fotos</span><span className="photo-section-chevron" aria-hidden="true">⌄</span></button></h3>
    <div id={id} className="photo-section-expansion" data-expanded={expanded} inert={!expanded}><div className="photo-section-content">{children}</div></div>
  </section>;
}
