import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../auth/api';
import type { SessionController } from '../auth/session';
import { additionResult, contactStatus, type ImportMode, importResult, ownerPath, type ContactStatus } from './contracts';
import { invitationOffered, recordInvitation } from './invitationVisibility';
import { ProviderError, providers, syntheticContacts, type Providers, type PickContacts, type ContactRow } from './providers';
import { ContactHeader, ContactSkeleton } from './ContactLoading';
import { Selection, type RegisterContactDialog } from './Selection';
import { readVCard } from './vcard';
import './contacts.css';

const changed = 'El estado de tus contactos cambió. Revisalo y volvé a elegir si querés continuar.';
function writeError(error: unknown) {
  const code = error instanceof ApiError ? error.code : '';
  switch (code) {
    case 'CONTACT_MUTATION_STALE': case 'CONTACT_REVISION_REQUIRED': return changed;
    case 'CONTACT_CONSENT_REQUIRED': return 'Revisá y aceptá la versión vigente del consentimiento.';
    case 'CONTACT_IMPORT_DISABLED': return 'La importación está deshabilitada temporalmente.';
    case 'CONTACT_FULL_REPLACEMENT_REQUIRED': return 'Necesitás volver a sincronizar tu selección completa antes de agregar contactos.';
    case 'CONTACT_REPLACEMENT_LIMIT': return 'Alcanzaste el máximo compartido de adiciones y reemplazos en 24 horas. Probá más tarde.';
    case 'INVALID_CONTACT_SELECTION': return 'Revisá el país y excluí los teléfonos con formato inválido antes de volver a confirmar.';
    case 'CONTACT_SET_LIMIT': return 'La selección resultante superaría el total permitido de teléfonos sincronizados. Elegí menos números.';
    case 'CONTACT_INPUT_LIMIT': case 'CONTACT_BODY_LIMIT': return 'La selección supera el límite. Elegí menos números.';
    case 'LEGAL_ACTION_REQUIRED': return 'Revisá los documentos vigentes para continuar.';
    default: return 'No pudimos confirmar el resultado. Consultá el estado actualizado antes de decidir si querés repetir la acción.';
  }
}
// Definitive pre-write validation rejections (400/413): nothing was stored and the reviewed rows stay valid input,
// so the review is kept and its message asks to adjust it. Every other failure discards the review.
const reviewable = (error: unknown) => error instanceof ApiError &&
  ['INVALID_CONTACT_SELECTION', 'CONTACT_SET_LIMIT', 'CONTACT_INPUT_LIMIT', 'CONTACT_BODY_LIMIT'].includes(error.code ?? '');
interface ImportChoice { mode: ImportMode; revision: string; consentVersion: number; state: ContactStatus['state'] }
interface Intent extends ImportChoice { native: boolean; rows: ContactRow[] }
export default function Contacts({ controller, onBack, registerContactDialog, sources = providers }: {
  controller: SessionController; onBack: () => void; sources?: Providers; registerContactDialog?: RegisterContactDialog;
}) {
  const [confirmation, setConfirmation] = useState<'selection' | 'consent' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const title = useId(), description = useId();
  const addHint = useId(), replaceHint = useId();
  const deleteHint = useId(), withdrawHint = useId();
  const googleHint = useId(), vcardHint = useId();
  const deviceSource = useId(), vcardSource = useId(), googleSource = useId(), vcardHelpPanel = useId();
  // Presentation only: the vCard export guide is collapsed until requested and owns no contact state.
  const [vcardHelp, setVcardHelp] = useState(false);
  const vcardHelpTrigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!confirmation) return;
    const node = dialog.current;
    node?.showModal();
    node?.querySelector('button')?.focus();
    const unregister = registerContactDialog?.(() => setConfirmation(null));
    return () => {
      unregister?.();
      node?.close();
      opener.current?.focus({ preventScroll: true });
    };
  }, [confirmation, registerContactDialog]);
  const [status, setStatus] = useState<ContactStatus | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [phase, setPhase] = useState<'idle' | 'native' | 'provider' | 'writing'>('idle');
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState('');
  // A write outcome shown beside the control that caused it (review confirmation or privacy actions).
  const [placed, setPlaced] = useState<{ text: string; at: 'review' | 'privacy' } | null>(null);
  // A successful selection DELETE made the installed status obsolete: it is withdrawn, and the management
  // shell stays with operation-local progress (no counts, no deleted data) until an authoritative read installs.
  const [settling, setSettling] = useState(false);
  // A settled write that removed the focused control (review or delete button) hands focus to the heading of the
  // region holding its outcome, only if focus fell to the document body.
  const returnFocus = useRef<'page' | 'privacy' | null>(null);
  const [picker, setPicker] = useState<PickContacts | null>(null);
  const [google, setGoogle] = useState<PickContacts | null>(null);
  const [googleFailed, setGoogleFailed] = useState(false);
  const [googleRetry, setGoogleRetry] = useState(0);
  const [probeFailed, setProbeFailed] = useState(false);
  const [probing, setProbing] = useState(!!sources.picker);
  const fileInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const [mutation, setMutation] = useState('');
  const [reconciling, setReconciling] = useState(false);
  const lifetime = useRef<AbortSignal | null>(null);
  const read = useRef<AbortController | null>(null);
  const operation = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const activeChoice = useRef<ImportChoice | null>(null);
  const [chooser, setChooser] = useState<ImportChoice | null>(null);
  const installedRevision = useRef('');
  function install(next: ContactStatus | null) {
    // Every authoritative status keeps the Home invitation consistent (consent accepted or withdrawn).
    if (next) recordInvitation(controller.snapshot.account?.id, invitationOffered(next));
    if (installedRevision.current !== next?.mutationRevision) setConfirmation(null);
    installedRevision.current = next?.mutationRevision ?? '';
    if (next) setSettling(false);
    setStatus(next);
  }
  function settle() { operation.current = null; setMutation(''); writing.current = false; setPhase('idle'); }
  function release() {
    operation.current?.abort(); settle(); activeChoice.current = null; setChooser(null);
    setIntent(null); setPlaced(current => current?.at === 'review' ? null : current);
  }
  async function refresh(message?: string) {
    if (!lifetime.current || lifetime.current.aborted || writing.current) return;
    read.current?.abort();
    const request = new AbortController();
    read.current = request;
    const signal = AbortSignal.any([request.signal, lifetime.current]);
    if (!installedRevision.current) {
      setStale(false);
      if (message === '') setNotice('');
    }
    const timeout = !installedRevision.current ? window.setTimeout(() => {
      if (!signal.aborted) {
        request.abort(); setStale(true); setNotice('La consulta está demorando. Reintentá la consulta.');
      }
    }, 20000) : undefined;
    try {
      const next = contactStatus(await controller.request(ownerPath, signal));
      signal.throwIfAborted();
      const choice = activeChoice.current;
      if (choice && (next.mutationRevision !== choice.revision || next.state !== choice.state || !next.importAvailable ||
          next.requiredConsentVersion !== choice.consentVersion || next.acceptedConsentVersion !== choice.consentVersion)) {
        release(); setNotice(changed);
      } else if (message !== undefined) setNotice(message);
      else if (installedRevision.current && next.mutationRevision !== installedRevision.current) setNotice(changed);
      setStale(false); install(next);
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof ApiError && (error.kind === 'authorization' || error.kind === 'invalid')) {
          // Definitive denial withdraws the confirmed Home invitation; transient failures keep it.
          recordInvitation(controller.snapshot.account?.id, null);
          release(); install(null); setSettling(false); setPlaced(null);
        }
        const failure = error instanceof ApiError && error.kind === 'authorization' ? 'Tu cuenta no tiene acceso a Contactos en este momento. Reintentá la consulta más tarde.' :
          'No pudimos consultar el estado. Reintentá la consulta.';
        setStale(true); setNotice([message, failure].filter(Boolean).join(' '));
      }
    } finally { window.clearTimeout(timeout); }
  }
  useLayoutEffect(() => {
    root.current?.querySelector('h2')?.focus({ preventScroll: true });
    const owner = new AbortController();
    const session = controller.sessionSignal;
    const signal = AbortSignal.any([owner.signal, session]);
    lifetime.current = signal;
    const reset = () => { read.current?.abort(); release(); install(null); setSettling(false); setNotice(''); setPlaced(null); setGoogle(null); setGoogleFailed(false); setGoogleRetry(value => value + 1); };
    const resume = () => { if (document.visibilityState === 'visible') void refresh(); };
    signal.addEventListener('abort', reset, { once: true });
    window.addEventListener('pagehide', reset); window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    void refresh();
    return () => {
      owner.abort(); window.removeEventListener('pagehide', reset); window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [controller]);
  const available = !!status?.importAvailable;
  const googleAllowed = !!status && available &&
    status.acceptedConsentVersion === status.requiredConsentVersion;

  useEffect(() => {
    setGoogle(null);
    setGoogleFailed(false);

    if (!googleAllowed || !sources.google) return;

    const signal = lifetime.current;
    if (!signal || signal.aborted) return;

    let live = true;
    const prepare = sources.google;

    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return prepare();
      })
      .then(select => {
        if (live && !signal.aborted) {
          setGoogle(() => select);
        }
      })
      .catch(() => {
        if (live && !signal.aborted) {
          setGoogleFailed(true);
        }
      });

    return () => { live = false; };
  }, [controller, googleAllowed, sources, googleRetry]);

  useEffect(() => {
    if (!available || !sources.picker) { setPicker(null); setProbing(!!sources.picker); return; }
    let live = true;
    setProbeFailed(false); setProbing(true);
    const fail = () => { if (live) { setPicker(null); setProbeFailed(true); setProbing(false); live = false; } };
    const timeout = window.setTimeout(fail, 10000);
    Promise.resolve().then(() => sources.picker?.()).then(result => {
      if (live) { setPicker(() => result ?? null); setProbing(false); }
    }, fail).finally(() => window.clearTimeout(timeout));
    return () => { live = false; window.clearTimeout(timeout); };
  }, [available, sources]);
  function begin(next: 'writing' | 'provider' | 'native') {
    if (!lifetime.current || lifetime.current.aborted || operation.current) return null;
    if (next === 'writing') read.current?.abort();
    const task = new AbortController();
    operation.current = task; writing.current = next === 'writing';
    setPhase(next); setPlaced(null);
    if (next !== 'native') setNotice('');
    return AbortSignal.any([lifetime.current, task.signal]);
  }
  async function pick(choice: ImportChoice, source: PickContacts, native = false) {
    if (!status || !available || status.acceptedConsentVersion !== status.requiredConsentVersion) return;
    const signal = begin(native ? 'native' : 'provider');
    if (!signal) return;
    activeChoice.current = choice;
    try {
      const rows = await source(signal);
      signal.throwIfAborted();
      if (rows.length) {
        setIntent({ ...choice, rows, native });
        if (native) setNotice(current => current === notice ? '' : current);
      } else {
        activeChoice.current = chooser;
        if (!native) setNotice(status.state === 'NOT_CONFIGURED' ? 'No se eligieron teléfonos.' : 'No se eligieron teléfonos. Tu selección anterior sigue vigente.');
      }
    } catch (e) {
      if (!signal.aborted) {
        activeChoice.current = chooser;
        const cancelled = e instanceof DOMException && e.name === 'AbortError';
        if (native && cancelled) return;
        const denied = e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'NotAllowedError');
        setNotice(e instanceof ProviderError ? e.message : cancelled ? 'Cancelaste la selección.' : denied ?
          'El navegador no permitió el acceso a tus contactos.' : 'No se completó la selección. Podés volver a abrir el proveedor.');
      }
    } finally { if (!signal.aborted) { operation.current = null; setPhase('idle'); } }
  }

  function choiceFor(mode: ImportMode, owner: ContactStatus): ImportChoice {
    return { mode, revision: owner.mutationRevision, state: owner.state, consentVersion: owner.requiredConsentVersion };
  }
  function chooseMode(mode: ImportMode) {
    if (!status) return;
    const choice = choiceFor(mode, status);
    if (picker && !sources.google && !sources.vcard) { void pick(choice, picker, true); return; }
    activeChoice.current = choice;
    setChooser(choice);

  }
  async function mutate(path: 'selection' | 'selection/additions' | 'consent', method: 'PUT' | 'DELETE', body?: unknown, expected?: string, submitted?: number) {
    const signal = begin('writing');
    if (!signal) return;
    if (submitted === undefined) setIntent(null);
    setMutation(method + path);
    let message = '';
    let reconcile = false, returnToAccount = false, failed = false, keepReview = false;
    try {
      const raw = await controller.request(ownerPath + '/' + path, signal, method, body, undefined, expected);
      signal.throwIfAborted();
      if (method === 'DELETE') { reconcile = true; returnToAccount = path === 'consent'; message = path === 'consent' ? 'Deshabilitaste los contactos en común.' : 'Borraste los contactos compartidos. Tu consentimiento sigue vigente.'; }
      else if (submitted !== undefined && path === 'selection/additions') {
        const result = additionResult(raw, submitted);
        install(result.status);
        const { addedDistinctCount: added, totalDistinctCount: total } = result;
        message = added ? `Agregaste ${added} ${added === 1 ? 'teléfono' : 'teléfonos'}. Tenés ${total} ${total === 1 ? 'sincronizado' : 'sincronizados'}.` :
          'Todos los contactos seleccionados ya estaban sincronizados.';
      } else if (submitted !== undefined) {
        const result = importResult(raw, submitted); install(result.status);
        message = `Sincronizaste ${result.distinctCount} ${result.distinctCount === 1 ? 'teléfono' : 'teléfonos'}.`;
      } else {
        const next = contactStatus(raw);
        if (next.acceptedConsentVersion !== next.requiredConsentVersion) throw new ApiError('invalid');
        install(next); message = 'Consentimiento registrado. Ahora podés elegir tus contactos.';
      }
    } catch (error) { if (!signal.aborted) { message = writeError(error); reconcile = true; failed = true; keepReview = submitted !== undefined && reviewable(error); } }
    finally {
      if (!signal.aborted) {
        // The outcome stays beside the control that caused it; the review keeps its choices only after a
        // definitive validation rejection, and the reconciliation read still verifies its revision.
        if (keepReview) settle(); else release();
        const at = keepReview ? 'review' : method === 'DELETE' ? 'privacy' : null;
        if (at) { setPlaced({ text: message, at }); setNotice(''); } else setNotice(message);
        // A failed write leaves the confirmed status compatible: keep it and reconcile in place with
        // actions locked. A successful DELETE made it obsolete, so it is withdrawn while re-reading.
        if (failed) { setReconciling(true); void refresh(at ? '' : message).finally(() => setReconciling(false)); }
        else if (reconcile) { install(null); setSettling(!returnToAccount); void refresh(at ? '' : message); }
        if (!keepReview && (submitted !== undefined || method === 'DELETE')) returnFocus.current = at === 'privacy' ? 'privacy' : 'page';
        if (returnToAccount) onBack();
      }
    }
  }
  useLayoutEffect(() => {
    const target = returnFocus.current;
    if (!target) return;
    returnFocus.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    root.current?.querySelector<HTMLElement>(target === 'privacy' ? '.contact-privacy h3' : 'h2')?.focus();
  });
  const consent = status && status.acceptedConsentVersion === status.requiredConsentVersion;
  const canImport = !stale && available && (!!picker || !!sources.google || !!sources.vcard);
  const busy = phase !== 'idle' || reconciling || settling;
  const discovering = available && probing && !sources.google && !sources.vcard;
  const initialLoading = (!status && !stale && !settling) || (discovering && status?.acceptedConsentVersion === null);
  const privacyNotice = placed?.at === 'privacy' && <p className="contact-notice contact-operation-notice" role="status">{placed.text}</p>;
  return <section ref={root} className="home-account contacts"><ContactHeader onBack={() => { if (phase === 'native') release(); onBack(); }}/>
    {initialLoading && <ContactSkeleton/>}
    {notice && <p className="contact-notice" role="status">{notice}</p>}
    {stale && <button onClick={() => void refresh('')}>Reintentar</button>}
    {/* The settling shell occupies the same card and privacy slots as the managed status, so the transition keeps
        their nodes, geometry and the placed outcome instead of remounting through the initial skeleton. */}
    {(status ? !initialLoading : settling) && <>{!status ? <section className="home-card contact-settling" aria-busy={!stale}>
      <h3>Actualizando tus contactos</h3>
      {!stale && <p role="status">Confirmando el estado actualizado…</p>}
      <div className="contact-skeleton-actions" aria-hidden="true"><span className="placeholder-control"/><span className="placeholder-control"/></div>
    </section> : !intent?.native && <section className="home-card">
      <h3>{status.acceptedConsentVersion === null ? 'Compartí tus contactos' : status.state === 'SYNCED' ? 'Contactos sincronizados' :
        status.state === 'RESYNC_REQUIRED' ? 'Necesitás volver a sincronizar' : 'Todavía no importaste contactos'}</h3>
      {status.state === 'SYNCED' && typeof status.totalDistinctCount === 'number' &&
        <p><strong>{status.totalDistinctCount} {status.totalDistinctCount === 1 ? 'teléfono' : 'teléfonos'}</strong></p>}
      {status.syncedAt && <p>Última sincronización: <time dateTime={status.syncedAt}>{new Date(status.syncedAt).toLocaleString('es-AR')}</time></p>}
      {!stale && !canImport && !discovering && <p>{!available ? 'Las importaciones están pausadas por el momento.' : !sources.picker && !sources.google ? 'Por ahora no hay fuentes de contactos habilitadas.' :
        probeFailed ? 'No pudimos comprobar el selector. Volvé a entrar en Contactos para reintentar.' : 'Este navegador no ofrece el selector de contactos del dispositivo.'}</p>}
      {discovering && <ContactSkeleton actionsOnly/>}
      {!canImport && !discovering && status.state === 'SYNCED' && <p>Tus contactos compartidos siguen sincronizados con tu cuenta. Podés borrarlos desde este dispositivo.</p>}
      {!consent && <><p>Participar es opcional. Los teléfonos que elijas ayudan a priorizar personas compatibles. Durante el primer chat ambas personas pueden ver un rango de contactos en común. Nadie ve los nombres ni los números de la otra agenda.</p>
      <p>Los nombres se usan solo en tu dispositivo. Los números seleccionados se envían a Reals y se transforman en identificadores protegidos. Reals no conserva los números originales. Podés agregar contactos, reemplazar o borrar la selección y retirar tu consentimiento. Una coincidencia no verifica identidad ni garantiza seguridad.</p>
      <button onClick={() => controller.legalEvents.dispatchEvent(new Event('inspect'))}>Consultar los documentos vigentes de Reals</button>
      {canImport && <button className="contact-primary" aria-busy={mutation === 'PUTconsent'} disabled={busy} onClick={() => void mutate('consent', 'PUT', { version: status.requiredConsentVersion }, status.mutationRevision)}>Acepto participar</button>}
      <button disabled={busy} onClick={onBack}>Ahora no</button></>}
      {consent && canImport && !intent && <>
        {status.state !== 'NOT_CONFIGURED' && !chooser ? <>
          <h4 className="contact-section-title">Administrar contactos</h4>
          {status.state === 'SYNCED' && <div className="contact-operation">
            <button className="contact-primary" aria-describedby={addHint} disabled={busy} onClick={() => chooseMode('ADD')}>Agregar contactos</button>
            <p id={addHint} className="contact-operation-hint">Conservá los contactos sincronizados y agregá otros.</p>
          </div>}
          <div className="contact-operation">
            <button className={status.state === 'SYNCED' ? undefined : 'contact-primary'} aria-describedby={replaceHint} disabled={busy} onClick={() => chooseMode('REPLACE')}>Reemplazar selección</button>
            <p id={replaceHint} className="contact-operation-hint">{status.state === 'SYNCED'
              ? 'Se quitarán los teléfonos que no incluyas en la nueva selección.'
              : 'Volvé a elegir todos los teléfonos que querés sincronizar.'}</p>
          </div>
        </> : <>
          {chooser && <h3>{chooser.mode === 'ADD' ? 'Agregar contactos' : 'Reemplazar selección'}</h3>}
          <h4 className="contact-section-title">Origen de los contactos</h4>
          <p>Elegí de dónde importarlos. Podrás revisar los teléfonos antes de sincronizarlos.</p>
          {/* Each source is its own labelled group, so the file guidance never reads as part of Google Contacts. */}
          {picker && <div className="contact-source" role="group" aria-labelledby={deviceSource}>
            <h5 id={deviceSource} className="contact-source-title">Desde este dispositivo</h5>
            <button disabled={busy} onClick={() => void pick(chooser ?? choiceFor('REPLACE', status), picker, true)}>{syntheticContacts ? 'Elegir contactos sintéticos' : 'Elegir del dispositivo'}</button>
          </div>}
          {sources.vcard && <div className="contact-source" role="group" aria-labelledby={vcardSource}>
            <h5 id={vcardSource} className="contact-source-title">Desde un archivo (vCard)</h5>
            <div className="contact-operation">
            <input key={status.mutationRevision + (chooser?.mode ?? '')} ref={fileInput} type="file" hidden accept=".vcf,text/vcard,text/x-vcard"
              aria-label="Archivo de contactos" disabled={busy} onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void pick(chooser ?? choiceFor('REPLACE', status), signal => readVCard(file, signal));
              }}/>
              <button aria-describedby={vcardHint} disabled={busy} onClick={() => fileInput.current?.click()}>Importar archivo de contactos (.vcf)</button>
              <p id={vcardHint} className="contact-operation-hint">Usá un archivo vCard exportado desde iCloud o la agenda de tu dispositivo.</p>
              {/* Manual export guidance (IOS-02A): shown wherever the vCard source is, without platform detection. */}
              {/* An inline callout instead of a floating tooltip: the steps stay readable while scrolling or switching
                  apps and never cover the import action. */}
              <div className="contact-help" onKeyDown={event => {
                if (event.key === 'Escape' && vcardHelp) {
                  event.preventDefault(); event.stopPropagation();
                  setVcardHelp(false); vcardHelpTrigger.current?.focus();
                }
              }}>
                <button type="button" ref={vcardHelpTrigger} className="contact-help-trigger" aria-expanded={vcardHelp}
                  aria-controls={vcardHelp ? vcardHelpPanel : undefined} onClick={() => setVcardHelp(open => !open)}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                    <circle cx="12" cy="12" r="8.25"/><path d="M12 11v5"/><path d="M12 7.6v.1"/>
                  </svg>
                  <span>¿Cómo obtengo este archivo en iPhone?</span>
                  <svg aria-hidden="true" className="contact-help-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6"/>
                  </svg>
                </button>
                {vcardHelp && <div id={vcardHelpPanel} className="contact-help-panel">
                  <ol>
                    <li>Abrí la app Contactos y tocá «Listas».</li>
                    <li>Mantené presionada la lista que querés compartir y elegí «Exportar».</li>
                    <li>Elegí solo los campos necesarios: nombre y teléfono.</li>
                    <li>Guardá el archivo en Archivos.</li>
                    <li>Volvé a Reals, tocá «Importar archivo de contactos (.vcf)» y elegí el archivo.</li>
                  </ol>
                </div>}
              </div>
            </div>
          </div>}
          {sources.google && <div className="contact-source" role="group" aria-labelledby={googleSource}>
          <h5 id={googleSource} className="contact-source-title">Desde Google Contactos</h5>
          <div className="contact-operation">
          <button
            aria-describedby={googleHint}
            disabled={busy || (!google && !googleFailed)}
            aria-busy={(!google && !googleFailed) || phase === 'provider'}
            onClick={() => {
              if (googleFailed) {
                setGoogleFailed(false);
                setGoogleRetry(value => value + 1);
                return;
              }

              if (google) {
                void pick(chooser ?? choiceFor('REPLACE', status), google);
              }
            }}
          >{googleFailed ? 'Reintentar conexión con Google' : 'Importar desde Google (elegir cuenta)'}</button>
          <p id={googleHint} className="contact-operation-hint">Importá los contactos guardados en la cuenta de Google que elijas. Tu dispositivo o iCloud pueden tener otros contactos.</p>
          </div>
          </div>}
          {chooser && <button className="contact-back-action" disabled={busy} onClick={release}>Volver a elegir operación</button>}
        </>}
      </>}
      {phase === 'provider' && <button onClick={release}>Cancelar</button>}
    </section>}
    {intent && <Selection registerContactDialog={registerContactDialog} pending={phase === 'writing'} error={placed?.at === 'review' ? placed.text : null} disabled={stale || busy} rows={intent.rows} countryCode={controller.snapshot.profile?.countryCode} initial={intent.state === 'NOT_CONFIGURED'} mode={intent.mode} cancel={release} confirm={numbers => void mutate(intent.mode === 'ADD' ? 'selection/additions' : 'selection', 'PUT', { numbers }, intent.revision, numbers.length)}/>}
    {(!status || status.acceptedConsentVersion !== null) && <section className="home-card contact-privacy"><h3 tabIndex={-1}>Privacidad</h3>
      {status && status.state !== 'NOT_CONFIGURED' && <div className="contact-operation">
        <button className="contact-danger" aria-describedby={deleteHint} aria-busy={mutation === 'DELETEselection'} disabled={busy} onClick={e => { opener.current = e.currentTarget; setConfirmation('selection'); }}>Borrar contactos compartidos</button>
        <p id={deleteHint} className="contact-operation-hint">Elimina la selección, pero conserva tu consentimiento.</p>
      </div>}
      <div className="contact-operation">
        <button className="contact-danger" aria-describedby={withdrawHint} aria-busy={mutation === 'DELETEconsent'} disabled={busy} onClick={e => { opener.current = e.currentTarget; setConfirmation('consent'); }}>Deshabilitar contactos en común</button>
        <p id={withdrawHint} className="contact-operation-hint">Elimina la selección y retira tu consentimiento.</p>
      </div>
      {privacyNotice}
    </section>}</>}
    {confirmation && <dialog ref={dialog} className="reals-sign-out-dialog" aria-labelledby={title} aria-describedby={description}
      onCancel={event => { event.preventDefault(); setConfirmation(null); }}>
      <h2 id={title}>{confirmation === 'selection' ? '¿Borrar los contactos compartidos?' : '¿Deshabilitar los contactos en común?'}</h2>
      <p id={description}>{confirmation === 'selection' ? 'Se borrará la selección actual y conservarás tu consentimiento.' :
        'Se borrarán los teléfonos compartidos y retirarás tu consentimiento para priorizar encuentros y mostrar coincidencias. Para volver a usar la función tendrás que aceptar e importar tus contactos nuevamente.'}</p>
      <div className="sign-out-actions"><button onClick={() => setConfirmation(null)}>Cancelar</button>
        <button className="contact-primary" onClick={() => {
          setConfirmation(null);
          void mutate(confirmation, 'DELETE');
        }}>{confirmation === 'selection' ? 'Borrar contactos' : 'Deshabilitar'}</button></div>
    </dialog>}
  </section>;
}
