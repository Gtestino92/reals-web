import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionController } from '../auth/session';
import { SignOutButton } from '../auth/SignOutButton';
import { AdminStore } from './store';
import { mediaUrl, payload, record } from './model';
import type { Action, Row, Section } from './model';
import { Confirmation } from './Confirmation';
import { ReportFilters, ReportItem, reportListNotice } from './ReportList';
import { ReportReview } from './ReportReview';
import './admin.css';
const sections: Section[] = ['photos','reports','appeals','diagnostics'];
const labels: Record<Section,string> = { photos: 'Fotografías', reports: 'Reportes', appeals: 'Apelaciones', diagnostics: 'Diagnóstico' };
const actions: Record<Action,string> = { APPROVED: 'Aprobar fotografía', REJECTED: 'Rechazar fotografía', dismissal: 'Desestimar reporte', 'abusive-dismissal': 'Desestimar por abusivo o injustificado', TEMPORARY_BAN: 'Aplicar suspensión temporal', PERMANENT_BAN: 'Aplicar suspensión permanente', APPROVE: 'Aprobar apelación', REJECT: 'Rechazar apelación' };
// Same breakpoint as admin.css: narrow layouts show the report list or the selected report, never both.
const narrowQuery = '(max-width: 700px)';
const subscribeNarrow = (notify: () => void) => { const query = window.matchMedia?.(narrowQuery); query?.addEventListener?.('change', notify); return () => query?.removeEventListener?.('change', notify); };
const isNarrow = () => window.matchMedia?.(narrowQuery).matches === true;
const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : typeof value === 'boolean' ? (value ? 'Sí' : 'No') : '—';
function Fields({ row }: { row: Row }) { return <dl>{Object.entries(row).filter(([key,value]) => !['readUrl','url','messages','audio','report'].includes(key) && (value === null || typeof value !== 'object')).map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{text(value)}</dd></div>)}</dl>; }
// Photo and appeal review. Safety reports use ReportReview.
function Review({ store, row, section }: { store: AdminStore; row: Row; section: 'photos' | 'appeals' }) {
  const [notes,setNotes] = useState('');
  const [mediaError,setMediaError] = useState(false);
  const [error,setError] = useState(''), [confirmation,setConfirmation] = useState<{ action: Action; body: unknown } | null>(null);
  const target = text(row.userId);
  const available: Action[] = section === 'photos' ? ['APPROVED','REJECTED'] : ['APPROVE','REJECT'];
  const url = mediaUrl(row.readUrl);
  return <section aria-label="Detalle"><h2>Detalle</h2>{url && <img className="admin-preview" src={url} referrerPolicy="no-referrer" alt="Fotografía en revisión" onError={e => { e.currentTarget.hidden = true; setMediaError(true); }} />}{mediaError && <p role="alert">No se pudo cargar la fotografía. <button onClick={() => void store.load()}>Consultar estado</button></p>}<Fields row={row} />
    {section === 'appeals' && typeof row.sourceReportId === 'string' && <button onClick={() => store.sourceReport(String(row.sourceReportId))}>Ver reporte de origen</button>}
    <label>Notas{section === 'appeals' ? ' (obligatorias)' : ' (opcionales)'}<textarea maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} /></label>{available.map(action => <button key={action} onClick={() => { try { setConfirmation({ action, body: payload(action,notes,'','',row) }); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Revisá los campos.'); } }}>{actions[action]}</button>)}
    {error && <p role="alert">{error}</p>}{confirmation && <Confirmation title={actions[confirmation.action]} onCancel={() => setConfirmation(null)} onConfirm={() => { const c = confirmation; setConfirmation(null); void store.decide(c.action,c.body); }}><p>Usuario destinatario: <strong>{target}</strong></p><Fields row={record(confirmation.body)} /></Confirmation>}
  </section>;
}
export default function Admin({ controller, onReturn, onRevoked, onNavigationBlockedChange }: { controller: SessionController; onReturn?: () => void; onRevoked?: (() => void) | undefined; onNavigationBlockedChange?: ((blocked: boolean) => void) | undefined }) {
  const [store] = useState(() => new AdminStore(controller));
  const s = useSyncExternalStore(store.subscribe,store.getSnapshot);
  const [page,setPage] = useState(0);
  // Narrow layouts show either the report list or the selected report.
  const [reportView,setReportView] = useState<'list' | 'detail'>('list');
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  const selectedReportId = s.section === 'reports' && s.selected ? String(record(s.selected.report).id) : null;
  const detailView = s.section === 'reports' && selectedReportId !== null && reportView === 'detail';
  const previousReportView = useRef(reportView);
  useLayoutEffect(() => {
    // Returning to the list restores focus to the selected report entry.
    if (previousReportView.current === 'detail' && reportView === 'list') document.querySelector<HTMLElement>('.admin-report-item[aria-current]')?.focus();
    previousReportView.current = reportView;
  }, [reportView]);
  useLayoutEffect(() => {
    // Also covers full-document navigation and bfcache; restore must reauthorize.
    const meta = document.createElement('meta'); meta.name = 'referrer'; meta.content = 'no-referrer'; document.head.append(meta);
    const hide = () => store.dispose(), show = (event: PageTransitionEvent) => { if (event.persisted) store.start(); };
    const resume = () => { if (document.visibilityState === 'visible') void store.load(true); };
    document.addEventListener('visibilitychange', resume); window.addEventListener('pagehide',hide); window.addEventListener('pageshow',show); store.start();
    return () => { store.dispose(); meta.remove(); document.removeEventListener('visibilitychange', resume); window.removeEventListener('pagehide',hide); window.removeEventListener('pageshow',show); };
  },[store]);
  useLayoutEffect(() => { setPage(p => Math.min(p, Math.max(0, Math.ceil(s.rows.length / 20) - 1))); },[s.rows]);
  useLayoutEffect(() => { onNavigationBlockedChange?.(s.busy && s.blocked); return () => onNavigationBlockedChange?.(false); }, [s.busy, s.blocked, onNavigationBlockedChange]);
  const revoke = () => {
    if (s.busy) return;
    void controller.revokeAdminAccess();
    (onRevoked ?? onReturn)?.();
  };
  return <main className="admin"><header><h1>Reals Admin</h1><button disabled={s.busy && s.blocked} onClick={onReturn}>Volver a Reals</button><button disabled={s.busy} onClick={revoke}>Cerrar acceso administrativo</button><SignOutButton onConfirm={controller.signOut} /></header>
    {s.access === 'denied' ? <p role="status">Acceso no disponible para esta sesión.</p> : s.access === 'checking' ? <p role="status">Verificando acceso…</p> : s.access === 'error' ? <><p role="alert">No se pudo verificar el acceso.</p><button onClick={store.authorize}>Reintentar verificación</button></> : <>
      <nav aria-label="Secciones de administración">{sections.map(key => <button key={key} aria-current={s.section === key ? 'page' : undefined} disabled={s.busy} onClick={() => store.navigate(key)}>{labels[key]}</button>)}</nav>
      <h2>{labels[s.section]}</h2>{(s.error || s.blocked) && !s.busy && <button onClick={() => void store.load()}>Consultar estado</button>}
      {s.notice && <p role="status">{s.notice}</p>}{s.error && <p role="alert">{s.error}</p>}{s.busy && <p role="status">Cargando…</p>}
      {s.section === 'reports' && s.sourceReportId === null && <fieldset disabled={s.busy}><ReportFilters apply={query => store.navigate('reports',query)} /></fieldset>}
      {s.sourceReportId !== null ? <><h3>Reporte de origen de la apelación</h3><button disabled={s.busy && s.blocked} onClick={() => store.navigate('appeals')}>Volver a Apelaciones</button>{s.selected && !s.busy && !s.blocked && <ReportReview key={s.sourceReportId} store={store} row={s.selected} />}</> : s.section === 'diagnostics' ? !s.busy && s.diagnostics && <Fields row={s.diagnostics} /> : <><p>{s.section === 'photos' ? 'Máximo 100 fotografías, de más antiguas a más nuevas. ' : s.section === 'reports' ? reportListNotice(s.rows.length) : 'Lista completa recibida del servidor. '}Paginación local de 20: no reduce el trabajo de red ni de base de datos.</p>
      <div className="admin-panels" data-view={detailView ? 'detail' : undefined}><section aria-label="Lista" className="admin-list" hidden={narrow && detailView}>{!s.busy && !s.error && s.rows.length === 0 && <p>{s.section === 'reports' ? 'No hay reportes para estos filtros.' : 'No hay elementos.'}</p>}{s.rows.slice(page*20,page*20+20).map(row => s.section === 'reports' ? <ReportItem key={String(row.id)} row={row} selected={String(row.id) === selectedReportId} disabled={s.busy || s.blocked} onSelect={() => { setReportView('detail'); if (String(row.id) !== selectedReportId) void store.select(row); }} /> : <button className="admin-item" disabled={s.busy || s.blocked} key={String(row.photoId ?? row.penaltyId)} onClick={() => void store.select(row)}>{row.priorityReview === true && <strong>Prioritario · </strong>}{s.section === 'photos' && mediaUrl(row.readUrl) && <img className="admin-thumbnail" src={mediaUrl(row.readUrl) ?? undefined} loading="lazy" referrerPolicy="no-referrer" alt="" />}{text(row.displayName ?? row.id ?? row.penaltyId)}{s.section === 'photos' && <span> · Posición {text(row.position)}</span>}</button>)}<div><button disabled={page === 0 || s.busy} onClick={() => setPage(p => p-1)}>Anterior</button><span> Página {page+1} de {Math.max(1,Math.ceil(s.rows.length/20))} </span><button disabled={(page+1)*20 >= s.rows.length || s.busy} onClick={() => setPage(p => p+1)}>Siguiente</button></div></section>{s.selected && !s.busy && !s.blocked && (s.section === 'reports' ? <ReportReview key={selectedReportId} store={store} row={s.selected} concealed={narrow && reportView === 'list'} onBackToList={() => setReportView('list')} /> : <Review key={text(s.selected.photoId ?? s.selected.penaltyId)} store={store} row={s.selected} section={s.section} />)}</div></>}
    </>}
  </main>;
}
