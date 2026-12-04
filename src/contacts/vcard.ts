import { contactLimits, ProviderError, type ContactRow } from './providers';

const maxBytes = 4 * 1024 * 1024;
const malformed = () => new ProviderError('El archivo de contactos está incompleto o dañado. Volvé a exportarlo.');
const unsupported = () => new ProviderError('Este formato no es compatible. Exportá una vCard en UTF-8 con teléfonos de texto.');

function nameParts(value: string, structured: boolean) {
  const parts: string[] = [];
  let part = '';
  for (let i = 0; i < value.length; i++) {
    let char = value.charAt(i);
    if (char === '\\') {
      char = value.charAt(++i);
      if (!char) throw malformed();
      if (/^n$/i.test(char)) char = ' ';
    } else if (structured && char === ';') {
      parts.push(part);
      part = '';
      continue;
    }
    part += char;
  }
  parts.push(part);
  return structured ? [parts[3], parts[1], parts[2], parts[0], parts[4]].filter(Boolean).join(' ') : parts[0] ?? '';
}

export function parseVCard(text: string): ContactRow[] {
  if (text.length > maxBytes) throw malformed();
  if (!text.trim()) throw new ProviderError('El archivo está vacío.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(text)) throw unsupported();
  const rows: ContactRow[] = [];
  let open = false, version = '', first = 0, full = '', structured = '', cards = 0;
  // Cap allocation before splitting, including files made entirely of short lines.
  let lines = 1;
  for (const char of text) if (char === '\n' && ++lines > 80000) throw new ProviderError('El archivo tiene demasiadas líneas. Exportá menos contactos.');
  let binaryContinuation = false, quotedContinuation = false;
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (quotedContinuation) {
      quotedContinuation = line.endsWith('=');
      continue;
    }
    if (binaryContinuation && /^[A-Za-z0-9+/]+={0,2}$/.test(line)) continue;
    binaryContinuation = false;
    if (!line) continue;
    if (/^BEGIN:VCARD$/i.test(line)) {
      if (open) throw malformed();
      open = true; first = rows.length; version = full = structured = '';
      continue;
    }
    if (!open) throw malformed();
    if (/^END:VCARD$/i.test(line)) {
      if (!version) throw malformed();
      for (let i = first; i < rows.length; i++) rows[i]!.name = full || structured;
      open = false; cards++;
      continue;
    }
    // A quoted parameter may itself contain a colon or semicolon.
    const header = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:[^":;\r\n]|"[^"\r\n]*")*)*):/.exec(line.slice(0, 2048));
    if (!header) throw malformed();
    const key = header[1]!.toUpperCase();
    if (!['VERSION', 'FN', 'N', 'TEL'].includes(key)) {
      binaryContinuation = /;(?:ENCODING=)?BASE64(?:;|$)/i.test(header[2]!);
      // Legacy soft continuations can resemble properties on the following line.
      quotedContinuation = /QUOTED-PRINTABLE/i.test(header[2]!) && line.endsWith('=');
      continue;
    }
    const value = line.slice(header[0].length).trim();
    if (/;(?:BASE64|QUOTED-PRINTABLE)(?:;|$)|;ENCODING=|;CHARSET=(?!"?(?:UTF-8|US-ASCII)"?(?:;|$))/i.test(header[2]!)) throw unsupported();
    if (key === 'VERSION') {
      if (version || !['2.1','3.0','4.0'].includes(value)) throw unsupported();
      version = value;
    } else if (key === 'TEL') {
      const number = value.replace(/^tel:/i, '');
      if (!number) throw malformed();
      if (number.length > contactLimits.number || rows.length >= contactLimits.rows) throw new ProviderError('El archivo supera el límite de 4000 teléfonos o de 64 caracteres por teléfono. Revisá la exportación.');
      rows.push({ name: '', number });
    } else {
      if (value.length > 1000) throw new ProviderError('Un nombre es demasiado largo. Acortalo antes de importar.');
      const name = nameParts(value, key === 'N');
      if (name.length > contactLimits.name) throw new ProviderError('Un nombre supera los 200 caracteres. Acortalo antes de importar.');
      if (key === 'FN') full = name; else structured = name;
    }
  }
  if (open || !cards) throw malformed();
  if (!rows.length) throw new ProviderError('El archivo no contiene teléfonos.');
  return rows;
}

export async function readVCard(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  if (file.size > maxBytes) throw new ProviderError('El archivo supera los 4 MiB. Exportá menos contactos.');
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    signal.addEventListener('abort', abort, { once: true });
    reader.onloadend = () => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason);
      else if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new ProviderError('No pudimos leer el archivo. Volvé a elegirlo.'));
    };
    reader.readAsArrayBuffer(file);
  });
  signal.throwIfAborted();
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw unsupported(); }
  return parseVCard(text);
}
