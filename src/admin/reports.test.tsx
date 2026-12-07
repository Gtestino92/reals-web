import { bootstrapSample } from '../test/startupSamples';
import { withEmptyLegalCatalog } from '../test/emptyLegalCatalog';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OperationalApp } from '../App';
import { ApiClient } from '../auth/api';
import type { AuthService, Identity } from '../auth/firebase';
import { appeal, audioMessage, diag, photo, reportDetail, summary, textMessage } from './fixtures';

// Synthetic safety-report DTOs only; no real report content or signed URLs.
let observer: (user: Identity | null) => void;
const user: Identity = { uid: 'admin', emailVerified: true, getIdToken: async () => 'synthetic', reload: async () => {} };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type Detail = Record<string, unknown>;
let reports: unknown[], details: Record<string, Detail | (() => Promise<Response>)>, decision: (path: string) => Promise<Response>;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
const posts = () => fetcher.mock.calls.filter(([path, options]) => options?.method === 'POST' && String(path).startsWith('/api/admin/safety-reports/'));
const reportReads = () => fetcher.mock.calls.filter(([path, options]) => String(path).startsWith('/api/admin/safety-reports') && options?.method !== 'POST').map(([path]) => String(path));
const report = (id: string, extra: Detail = {}) => ({ ...summary, id, ...extra });
const detailOf = (row: Detail, extra: Detail = {}) => ({ ...reportDetail, report: row, ...extra });

async function mount() {
  const service: AuthService = { googleContext: async () => ({ provider: 'google.com', authTime: Date.now() }), observe: next => { observer = next; queueMicrotask(() => next(user)); return () => {}; }, signOut: async () => { observer(null); }, signIn: async () => user, signUp: async () => user, google: async () => user, verify: async () => {} };
  render(<OperationalApp firebase={{ service, localVerification: false }} api={new ApiClient(withEmptyLegalCatalog(fetcher))} />);
  fireEvent.change(await screen.findByLabelText('Código de seis dígitos'), { target: { value: '012345' } });
  await screen.findByText('Lucía');
  fireEvent.click(screen.getByRole('button', { name: 'Reportes' }));
}
async function open(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }));
  return within(await screen.findByRole('region', { name: 'Detalle del reporte' }));
}
beforeEach(() => {
  window.history.replaceState(null, '', '/admin');
  reports = [summary]; details = { report: reportDetail };
  decision = async path => json({ ...summary, status: path.endsWith('/penalty') ? 'CONFIRMED' : path.endsWith('/abusive-dismissal') ? 'DISMISSED_ABUSIVE_OR_UNJUSTIFIED' : 'DISMISSED', priorityReview: false });
  fetcher = vi.fn(async (input, options) => {
    const path = String(input);
    if (path === '/api/me/bootstrap') return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, { id: 'p', userId: 'u', status: 'DRAFT' }));
    if (path === '/api/me') return json({ id: 'u', status: 'ACTIVE' });
    if (path === '/api/me/profile') return json({ id: 'p', userId: 'u', status: 'DRAFT' });
    if (path.startsWith('/api/admin-auth/')) { if (path.endsWith('/verify')) return json({ grant: 'A'.repeat(43), expiresAt: new Date(Date.now() + 60000).toISOString() }); return json({ configured: true, grantValid: !!options?.headers && new Headers(options.headers).has('X-Reals-Admin-Grant') }); }
    if (path === '/api/admin/diagnostics/matchmaking') return json(diag);
    if (path === '/api/admin/profile-photos/review') return json([photo]);
    if (path === '/api/admin/safety-reports/pending' || path.startsWith('/api/admin/safety-reports?')) return json(reports);
    if (options?.method === 'POST' && path.startsWith('/api/admin/safety-reports/')) return decision(path);
    const id = /^\/api\/admin\/safety-reports\/([^/?]+)$/.exec(path)?.[1];
    const found = id ? details[decodeURIComponent(id)] : undefined;
    if (found) return typeof found === 'function' ? found() : json(found);
    if (path.startsWith('/api/participant') || path.startsWith('/api/chats')) throw new Error(`Participant endpoint requested: ${path}`);
    return json({ code: 'NOT_FOUND' }, 404);
  });
});
afterEach(() => { window.history.replaceState(null, '', '/'); vi.unstubAllGlobals(); });

it('labels report filters in Spanish while sending the unchanged API values', async () => {
  await mount();
  const status = await screen.findByRole('combobox', { name: 'Estado' }), source = screen.getByRole('combobox', { name: 'Origen' });
  expect(within(status).getAllByRole('option').map(o => [o.textContent, (o as HTMLOptionElement).value])).toEqual([
    ['Pendiente', 'PENDING'], ['Desestimado', 'DISMISSED'], ['Desestimado por abusivo o injustificado', 'DISMISSED_ABUSIVE_OR_UNJUSTIFIED'], ['Confirmado con sanción', 'CONFIRMED'],
  ]);
  expect(within(source).getAllByRole('option').map(o => [o.textContent, (o as HTMLOptionElement).value])).toEqual([['Todos', ''], ['Usuario', 'USER'], ['Administración', 'ADMIN'], ['Sistema', 'SYSTEM']]);
  fireEvent.change(status, { target: { value: 'DISMISSED_ABUSIVE_OR_UNJUSTIFIED' } });
  fireEvent.change(source, { target: { value: 'SYSTEM' } });
  fireEvent.change(screen.getByLabelText('ID de usuario reportado'), { target: { value: 'target' } });
  fireEvent.click(screen.getByRole('button', { name: 'Filtrar reportes' }));
  await waitFor(() => expect(reportReads().at(-1)).toBe('/api/admin/safety-reports?status=DISMISSED_ABUSIVE_OR_UNJUSTIFIED&source=SYSTEM&reportedUserId=target'));
});

it('keeps server priority and order and presents readable report entries', async () => {
  reports = [
    report('child', { createdAt: '2026-01-01T09:00:00Z' }),
    report('newer', { reason: 'HARASSMENT', priorityReview: false, source: 'SYSTEM', contextType: 'PROFILE_PHOTO', createdAt: '2026-01-05T09:00:00Z' }),
    report('older', { reason: 'OTHER', priorityReview: false, contextType: 'VISUAL_PROFILE', createdAt: '2026-01-03T09:00:00Z' }),
  ];
  await mount();
  const list = within(await screen.findByRole('region', { name: 'Lista' }));
  await list.findByRole('button', { name: /Riesgo para la seguridad infantil/ });
  const items = list.getAllByRole('button').filter(button => button.classList.contains('admin-report-item'));
  expect(items.map(item => item.querySelector('.admin-report-reason')?.textContent)).toEqual(['Riesgo para la seguridad infantil', 'Acoso', 'Otro motivo']);
  expect(items[0]).toHaveAttribute('data-priority', 'true');
  expect(items[0]).toHaveTextContent('Prioritario');
  expect(items[1]).not.toHaveTextContent('Prioritario');
  expect(items[1]).toHaveTextContent('Pendiente');
  expect(items[1]).toHaveTextContent('Foto de perfil · Origen: Sistema');
  expect(items[1]?.querySelector('time')).toHaveAttribute('dateTime', '2026-01-05T09:00:00Z');
  expect(screen.getByText(/devuelve hasta 100 reportes: primero los de revisión prioritaria/)).toBeVisible();
  expect(screen.queryByText(/Lista completa recibida del servidor/)).toBeNull();
  expect(screen.queryByText(/Se alcanzó ese límite/)).toBeNull();
});

it('explains the 100-report backend limit and paginates locally without new reads', async () => {
  reports = Array.from({ length: 100 }, (_, index) => report(`r${index}`, { priorityReview: false, reason: index === 20 ? 'HARASSMENT' : 'OTHER' }));
  await mount();
  await screen.findByText(/Se alcanzó ese límite, así que puede haber más reportes/);
  expect(screen.getByText(/Página 1 de 5/)).toBeVisible();
  const reads = reportReads().length;
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
  expect(screen.getByRole('button', { name: /Acoso/ })).toBeVisible();
  expect(reportReads()).toHaveLength(reads);
});

it('organizes the selected report into readable sections with honest participants and counters', async () => {
  const system = report('system', { source: 'SYSTEM', reporter: null, priorityReview: false, reason: 'INAPPROPRIATE_BEHAVIOR' });
  reports = [system];
  details = { system: detailOf(system, { messages: [textMessage, { ...textMessage, id: 'stranger', senderUserId: 'someone-else', content: 'Otro remitente' }, { ...textMessage, id: 'nosender', senderUserId: null, content: 'Sin remitente' }] }) };
  await mount();
  const detail = await open(/Comportamiento inapropiado/);
  expect(detail.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Resumen', 'Descripción del reporte', 'Participantes', 'Historial del usuario reportado', 'Conversación', 'Acciones de moderación']);
  expect(detail.getByText('Comportamiento inapropiado')).toBeVisible();
  expect(detail.getByText('Sin denunciante registrado (origen: Sistema).')).toBeVisible();
  expect(within(detail.getByRole('article', { name: 'Usuario reportado' })).getByText('target')).toBeVisible();
  const history = within(detail.getByRole('heading', { name: 'Historial del usuario reportado' }).closest('section')!);
  expect(history.getByText('Reportes pendientes (sin resolver)').nextSibling).toHaveTextContent('2');
  expect(history.getByText('Reportes confirmados (total)').nextSibling).toHaveTextContent('1');
  expect(history.getByText('Reportes confirmados en los últimos 30 días').nextSibling).toHaveTextContent('0');
  expect(history.getByText(/no indican una falta confirmada/)).toBeVisible();
  const messages = within(detail.getByRole('list', { name: 'Mensajes' })).getAllByRole('listitem');
  expect(messages.map(m => m.querySelector('strong')?.textContent)).toEqual(['Usuario reportado', 'Remitente desconocido', 'Remitente desconocido']);
  expect(messages.map(m => m.dataset.role)).toEqual(['reported', 'unknown', 'unknown']);
  expect(screen.getByRole('button', { name: /Comportamiento inapropiado/ })).toHaveAttribute('aria-current', 'true');
});

it('renders text and audio evidence chronologically as literal text with opt-in audio', async () => {
  details = { report: detailOf(summary, { details: '<img src=x onerror=alert(1)> https://untrusted.invalid', messages: [audioMessage, { ...textMessage, content: '<b>hola</b>\nhttps://untrusted.invalid/link' }] }) };
  await mount();
  const detail = await open(/Prioritario/);
  expect(detail.getByText('<img src=x onerror=alert(1)> https://untrusted.invalid')).toBeVisible();
  const items = within(detail.getByRole('list', { name: 'Mensajes' })).getAllByRole('listitem');
  expect(items.map(m => m.querySelector('strong')?.textContent)).toEqual(['Usuario reportado', 'Denunciante']);
  expect(items[0]?.querySelector('.admin-message-text')?.textContent).toBe('<b>hola</b>\nhttps://untrusted.invalid/link');
  expect(items[0]?.querySelector('time')).toHaveAttribute('dateTime', textMessage.sentAt);
  expect(within(items[1]!).getByText('Audio de 1:05')).toBeVisible();
  const region = screen.getByRole('region', { name: 'Detalle del reporte' });
  expect(region.querySelector('a, b, img, script')).toBeNull();
  expect(document.querySelector('audio')).toBeNull();
  expect(within(items[1]!).getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  expect(within(items[1]!).getByLabelText('Tiempo de audio')).toHaveTextContent('0:00 / 1:05');
  expect(region).not.toHaveTextContent('signature=synthetic');
});

it('distinguishes captured evidence metadata from the currently available conversation', async () => {
  details = { report: detailOf(summary, { messages: [textMessage, { ...audioMessage, audio: { ...audioMessage.audio, url: 'javascript:alert(1)' } }, { ...textMessage, id: 'image', messageType: 'IMAGE', content: null }] }) };
  await mount();
  const detail = await open(/Prioritario/);
  expect(detail.getByText(/Evidencia capturada:/)).toHaveTextContent('2 mensajes');
  expect(detail.getByText(/mensajes disponibles hoy en el chat asociado, no una copia verificada e inmutable/)).toBeVisible();
  expect(detail.getByText(/Hay 3 mensajes disponibles y la evidencia capturada registró 2/)).toHaveTextContent('por sí sola no indica una manipulación');
  expect(detail.getByText('El audio no está disponible: el servidor no envió una dirección válida.')).toBeVisible();
  expect(detail.queryByRole('button', { name: 'Reproducir audio' })).toBeNull();
  expect(detail.getByText('Tipo de mensaje no admitido (IMAGE).')).toBeVisible();
});

it.each([
  ['no conversation context', { report: report('report', { chatId: null, contextType: 'PROFILE_PHOTO' }), evidence: null, messages: [] }, 'Este reporte no tiene una conversación asociada.'],
  ['an empty chat', { evidence: null, messages: [] }, 'No hay mensajes disponibles en el chat asociado.'],
])('handles %s explicitly', async (_name, extra, expected) => {
  details = { report: detailOf(summary, extra) };
  await mount();
  const detail = await open(/Prioritario/);
  expect(detail.getByText(expected)).toBeVisible();
  expect(detail.getByText('No hay metadatos de evidencia capturada para este reporte.')).toBeVisible();
});

it.each([
  ['duplicate message IDs', { messages: [textMessage, { ...textMessage, content: 'Duplicado' }] }],
  ['a message without an ID', { messages: [{ ...textMessage, id: '' }] }],
  ['an unknown report status', { report: report('report', { status: 'ESCALATED' }) }],
])('fails closed on %s without rendering partial evidence', async (_name, extra) => {
  details = { report: detailOf(summary, extra) };
  await mount();
  fireEvent.click(await screen.findByRole('button', { name: /Prioritario/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo obtener el estado');
  expect(screen.queryByRole('region', { name: 'Detalle del reporte' })).toBeNull();
  expect(screen.queryByText('Mensaje sintético')).toBeNull();
});

it('keeps technical identifiers and hashes in an expandable section', async () => {
  await mount();
  const detail = await open(/Prioritario/);
  const technical = detail.getByText('Detalles técnicos').closest('details')!;
  expect(technical).not.toHaveAttribute('open');
  expect(within(technical).getByText('a'.repeat(64))).not.toBeVisible();
  fireEvent.click(detail.getByText('Detalles técnicos'));
  expect(technical).toHaveAttribute('open');
  expect(within(technical).getByText('a'.repeat(64))).toBeVisible();
  expect(within(technical).getByText('Hash SHA-256 de la transcripción')).toBeVisible();
  expect(within(technical).getByText('evidence')).toBeVisible();
});

it('shows an existing decision and penalty without moderation actions', async () => {
  const resolved = report('report', { status: 'CONFIRMED', priorityReview: false, reviewedAt: '2026-01-03T10:00:00Z', penaltyId: 'penalty' });
  reports = [resolved];
  details = { report: detailOf(resolved, { verdictNotes: 'Notas sintéticas', penalty: { id: 'penalty', userId: 'target', type: 'TEMPORARY_BAN', active: true, createdAt: '2026-01-03T10:00:00Z', expiresAt: '2026-01-04T10:00:00Z', sourceReportId: 'report' } }) };
  await mount();
  const detail = await open(/Confirmado con sanción/);
  expect(detail.getByRole('heading', { name: 'Decisión registrada' })).toBeVisible();
  expect(detail.getByText('Notas sintéticas')).toBeVisible();
  expect(detail.getByText('Suspensión temporal')).toBeVisible();
  expect(detail.getByText('Este reporte ya fue resuelto y no admite nuevas decisiones.')).toBeVisible();
  for (const name of [/Desestimar/, /Aplicar suspensión/]) expect(detail.queryByRole('button', { name })).toBeNull();
  expect(detail.queryByLabelText(/Notas/)).toBeNull();
});

it.each([
  ['Desestimar reporte', '', '', '', 'dismissal', { notes: null }, 'Ningún usuario recibe una sanción.'],
  ['Desestimar por abusivo o injustificado', 'Nota sintética', '', '', 'abusive-dismissal', { notes: 'Nota sintética' }, 'Usuario afectado: Denunciante reporter'],
  ['Aplicar suspensión temporal', '', 'Motivo sintético', '48', 'penalty', { notes: null, type: 'TEMPORARY_BAN', durationHours: 48, reason: 'Motivo sintético' }, 'Usuario afectado: Usuario reportado target'],
  ['Aplicar suspensión permanente', 'Nota', 'Motivo sintético', '48', 'penalty', { notes: 'Nota', type: 'PERMANENT_BAN', durationHours: null, reason: 'Motivo sintético' }, 'Usuario afectado: Usuario reportado target'],
])('%s confirms the exact target and payload once', async (name, notes, reason, hours, endpoint, body, target) => {
  await mount();
  const detail = await open(/Prioritario/);
  if (notes) fireEvent.change(detail.getByLabelText(/Notas/), { target: { value: notes } });
  if (reason) fireEvent.change(detail.getByLabelText('Motivo de la sanción'), { target: { value: reason } });
  if (hours) fireEvent.change(detail.getByLabelText(/Duración temporal/), { target: { value: hours } });
  const button = detail.getByRole('button', { name });
  expect(button).toHaveAccessibleDescription(/./);
  fireEvent.click(button);
  const dialog = screen.getByRole('dialog', { name });
  expect(dialog).toHaveTextContent(target);
  if (endpoint === 'abusive-dismissal') expect(dialog).toHaveTextContent('confiabilidad del denunciante');
  expect(posts()).toHaveLength(0);
  const confirm = within(dialog).getByRole('button', { name: 'Confirmar decisión' });
  fireEvent.click(confirm); fireEvent.click(confirm);
  await screen.findByText('Decisión confirmada por el servidor.');
  expect(posts().map(([path, options]) => [path, JSON.parse(String(options?.body))])).toEqual([[`/api/admin/safety-reports/report/${endpoint}`, body]]);
});

it.each([
  ['Aplicar suspensión temporal', '', '24', 'Ingresá un motivo válido'],
  ['Aplicar suspensión temporal', 'Motivo', '1.5', 'La duración debe ser un entero positivo'],
  ['Aplicar suspensión permanente', '<b>x</b>', '', 'Ingresá un motivo válido'],
])('%s validates its sanction fields without a request', async (name, reason, hours, message) => {
  await mount();
  const detail = await open(/Prioritario/);
  fireEvent.change(detail.getByLabelText('Motivo de la sanción'), { target: { value: reason } });
  fireEvent.change(detail.getByLabelText(/Duración temporal/), { target: { value: hours } });
  fireEvent.click(detail.getByRole('button', { name }));
  expect(detail.getByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(detail.getByLabelText('Motivo de la sanción')).toHaveValue(reason);
  expect(posts()).toHaveLength(0);
});

it('reconciles an uncertain sanction by reading state and never repeats the POST', async () => {
  decision = async () => json({ code: 'UNAVAILABLE' }, 503);
  await mount();
  const detail = await open(/Prioritario/);
  fireEvent.change(detail.getByLabelText('Motivo de la sanción'), { target: { value: 'Motivo' } });
  fireEvent.click(detail.getByRole('button', { name: 'Aplicar suspensión permanente' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar decisión' }));
  await screen.findByText('Resultado incierto o conflicto. Consultá el estado antes de otra decisión.');
  expect(screen.queryByRole('region', { name: 'Detalle del reporte' })).toBeNull();
  expect(posts()).toHaveLength(1);
  expect(reportReads().at(-1)).toBe('/api/admin/safety-reports/pending');
});

it('never lets a different report inherit unsaved moderation notes', async () => {
  reports = [summary, report('second', { reason: 'HARASSMENT', priorityReview: false })];
  details = { report: reportDetail, second: detailOf(report('second', { reason: 'HARASSMENT', priorityReview: false }), { details: 'Segundo reporte' }) };
  await mount();
  const first = await open(/Prioritario/);
  fireEvent.change(first.getByLabelText(/Notas/), { target: { value: 'Notas del primero' } });
  fireEvent.change(first.getByLabelText('Motivo de la sanción'), { target: { value: 'Motivo del primero' } });
  const second = await open(/Acoso/);
  await second.findByText('Segundo reporte');
  expect(second.getByLabelText(/Notas/)).toHaveValue('');
  expect(second.getByLabelText('Motivo de la sanción')).toHaveValue('');
  expect(screen.getByRole('button', { name: /Acoso/ })).toHaveAttribute('aria-current', 'true');
  expect(screen.getByRole('button', { name: /Prioritario/ })).not.toHaveAttribute('aria-current');
  const again = await open(/Prioritario/);
  await again.findByText('Descripción sintética');
  expect(again.getByLabelText(/Notas/)).toHaveValue('');
});

// jsdom has no layout: the stub only answers the admin breakpoint query that Admin.tsx observes.
const narrow = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(max-width: 700px)', addEventListener: () => {}, removeEventListener: () => {} })));
const surfaces = () => { const panels = document.querySelector('.admin-panels')!; return { panels, list: panels.querySelector<HTMLElement>('.admin-list')!, detail: panels.querySelector<HTMLElement>('.admin-report') }; };

it('shows only the list or the selected report on narrow layouts and returns focus to the selected report', async () => {
  narrow();
  await mount();
  fireEvent.click(await screen.findByRole('button', { name: /Prioritario/ }));
  await screen.findByRole('region', { name: 'Detalle del reporte' });
  const { panels, list, detail } = surfaces();
  expect(panels).toHaveAttribute('data-view', 'detail');
  expect(list).not.toBeVisible();
  expect(screen.queryByRole('button', { name: /Prioritario/ })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Detalle del reporte' })).toHaveFocus();
  expect(screen.getByText('Mensaje sintético')).toHaveClass('admin-message-text');
  fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista de reportes' }));
  expect(panels).not.toHaveAttribute('data-view');
  expect(list).toBeVisible();
  expect(screen.getByRole('button', { name: /Prioritario/ })).toHaveFocus();
  // Still mounted for draft continuity, but neither visible nor reachable.
  expect(detail).toBeInTheDocument();
  expect(detail).not.toBeVisible();
  expect(screen.queryByRole('region', { name: 'Detalle del reporte' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Desestimar reporte' })).toBeNull();
});

it('keeps the same report draft across narrow list/detail navigation without reloading it', async () => {
  narrow();
  await mount();
  const detail = await open(/Prioritario/);
  fireEvent.change(detail.getByLabelText(/Notas/), { target: { value: 'Notas sin guardar' } });
  fireEvent.change(detail.getByLabelText('Motivo de la sanción'), { target: { value: 'Motivo sin guardar' } });
  fireEvent.change(detail.getByLabelText(/Duración temporal/), { target: { value: '72' } });
  const region = screen.getByRole('region', { name: 'Detalle del reporte' }), reads = reportReads().length;
  fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista de reportes' }));
  fireEvent.click(screen.getByRole('button', { name: /Prioritario/ }));
  expect(screen.getByRole('region', { name: 'Detalle del reporte' })).toBe(region);
  expect(screen.getByRole('heading', { name: 'Detalle del reporte' })).toHaveFocus();
  expect(detail.getByLabelText(/Notas/)).toHaveValue('Notas sin guardar');
  expect(detail.getByLabelText('Motivo de la sanción')).toHaveValue('Motivo sin guardar');
  expect(detail.getByLabelText(/Duración temporal/)).toHaveValue('72');
  expect(reportReads()).toHaveLength(reads);
  expect(surfaces().list).not.toBeVisible();
});

it('keeps the desktop list and detail visible together and does not reload the selected report', async () => {
  await mount();
  const detail = await open(/Prioritario/);
  fireEvent.change(detail.getByLabelText(/Notas/), { target: { value: 'Notas sin guardar' } });
  const { list } = surfaces(), reads = reportReads().length;
  expect(list).toBeVisible();
  expect(screen.getByRole('region', { name: 'Detalle del reporte' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Prioritario/ }));
  expect(reportReads()).toHaveLength(reads);
  expect(detail.getByLabelText(/Notas/)).toHaveValue('Notas sin guardar');
});

it('opens an appeal source report as a read-only workspace with a safe return', async () => {
  const resolved = report('report', { status: 'CONFIRMED', priorityReview: false });
  details = { report: detailOf(resolved, { details: 'Descripción de origen' }) };
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (input, options) => String(input) === '/api/admin/penalty-appeals/pending' ? json([appeal]) : base(input, options));
  await mount();
  await screen.findByRole('button', { name: /Prioritario/ });
  fireEvent.click(screen.getByRole('button', { name: 'Apelaciones' }));
  fireEvent.click(await screen.findByRole('button', { name: 'penalty' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ver reporte de origen' }));
  const detail = within(await screen.findByRole('region', { name: 'Detalle del reporte' }));
  expect(detail.getByText('Descripción de origen')).toBeVisible();
  expect(detail.getByText('Este reporte ya fue resuelto y no admite nuevas decisiones.')).toBeVisible();
  expect(detail.getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Apelaciones' }));
  await screen.findByRole('button', { name: 'penalty' });
  expect(screen.queryByRole('region', { name: 'Detalle del reporte' })).toBeNull();
});
