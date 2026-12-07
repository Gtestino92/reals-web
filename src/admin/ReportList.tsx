import { useState } from 'react';
import { sources, statuses } from './model';
import type { Row } from './model';
import { formatDateTime, label, reportSummary, sourceLabels, statusLabels } from './reports';

export const reportLimit = 100;

export function ReportFilters({ apply }: { apply: (query: string) => void }) {
  const [status,setStatus] = useState('PENDING'), [source,setSource] = useState(''), [reported,setReported] = useState(''), [reporter,setReporter] = useState('');
  return <form className="admin-report-filters" onSubmit={e => { e.preventDefault(); const params = new URLSearchParams({ status }); if (source) params.set('source',source); if (reported) params.set('reportedUserId',reported); if (reporter) params.set('reporterUserId',reporter); apply(params.toString()); }}>
    <label>Estado<select value={status} onChange={e => setStatus(e.target.value)}>{statuses.map(s => <option key={s} value={s}>{label(statusLabels, s)}</option>)}</select></label>
    <label>Origen<select value={source} onChange={e => setSource(e.target.value)}><option value="">Todos</option>{sources.map(s => <option key={s} value={s}>{label(sourceLabels, s)}</option>)}</select></label>
    <label>ID de usuario reportado<input value={reported} onChange={e => setReported(e.target.value)} /></label>
    <label>ID de denunciante<input value={reporter} onChange={e => setReporter(e.target.value)} /></label>
    <button>Filtrar reportes</button>
  </form>;
}

export function reportListNotice(count: number) {
  return `El servidor devuelve hasta ${reportLimit} reportes: primero los de revisión prioritaria y luego los más recientes. ${count >= reportLimit ? 'Se alcanzó ese límite, así que puede haber más reportes: usá los filtros para acotar la búsqueda. ' : ''}`;
}

// Server order and priority are preserved; this only presents each validated row.
export function ReportItem({ row, selected, disabled, onSelect }: { row: Row; selected: boolean; disabled: boolean; onSelect: () => void }) {
  const report = reportSummary(row);
  return <button type="button" className="admin-item admin-report-item" data-priority={report.priority || undefined} aria-current={selected || undefined} disabled={disabled} onClick={onSelect}>
    {report.priority && <strong className="admin-priority">Prioritario · </strong>}
    <span className="admin-report-reason">{report.reason}</span>
    <span className="admin-report-meta"> · {report.status}</span>
    <span className="admin-report-meta"> · {report.createdAt ? <time dateTime={report.createdAt}>{formatDateTime(report.createdAt)}</time> : 'Fecha no informada'}</span>
    <span className="admin-report-meta"> · {report.context} · Origen: {report.source}</span>
  </button>;
}
