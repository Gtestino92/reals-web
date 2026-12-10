// WEB-LINKS-01: deterministic linkification of untrusted chat text and YouTube thumbnail selection.
// The text is never reserialized: segments concatenate to the exact original content. Only HTTP(S)
// destinations that the URL API accepts and that pass the checks below become anchors. Email addresses,
// telephone numbers and bare domain-like words stay text. Nothing here fetches, logs or persists.

export type MessageSegment = { readonly text: string; readonly href?: string };
export type YouTubeVideo = { readonly id: string; readonly href: string; readonly thumbnail: string };
export type MessagePresentation = { readonly segments: readonly MessageSegment[]; readonly video: YouTubeVideo | null };

/** The chat text limit (`chatMessageText`). Longer content is rendered literally without scanning. */
export const linkifiedTextLimit = 1000;

// A candidate starts at an explicit scheme or `www.` and runs until whitespace, a character that is unsafe
// in URLs, a typographic quote, or an invisible/bidirectional control (which could disguise the display).
const candidates = /(?:https?:\/\/|www\.)[^\s<>"`{}|\\^«»“”‘’​-‏‪-‮⁠-⁩﻿]+/giu;
// A candidate glued to a preceding word, scheme, path, address or query is not a link
// (`xhttps://`, `blob:https://`, `a@www.`, `//www.`).
const attached = /[\p{L}\p{N}\p{M}_@./\\:+\-%~#=&?]/u;
const trailingPunctuation = new Set(['.', ',', ';', ':', '!', '?', "'", '*', '…', '¡', '¿']);
const closing: Record<string, string> = { ')': '(', ']': '[' };
// Lowercase ASCII DNS name with an alphabetic or punycode top-level label: no IP literals, single labels or trailing dot.
const hostname = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

const count = (text: string, character: string) => text.split(character).length - 1;

/** Removes sentence punctuation and unbalanced closing brackets that follow a URL in prose. */
function trimCandidate(raw: string) {
  let end = raw.length;
  while (end > 0) {
    const last = raw[end - 1]!;
    const opening = closing[last];
    const kept = raw.slice(0, end);
    if (trailingPunctuation.has(last) || (opening && count(kept, last) > count(kept, opening))) end--;
    else break;
  }
  return raw.slice(0, end);
}

/** The navigable destination for a candidate, or null when it is malformed, unsupported or ambiguous. */
export function linkDestination(text: string): string | null {
  const www = /^www\./i.test(text);
  const href = www ? `https://${text}` : text;
  const authority = /^https?:\/\/([^/?#]*)/i.exec(href)?.[1];
  // Credentials (`user@host`) and non-ASCII authorities (Unicode lookalikes displayed as text) are refused.
  if (!authority || authority.includes('@') || /[^\x21-\x7e]/.test(authority)) return null;
  if (/[\s\u0000-\u001f\u007f\\]/u.test(href) || /%(?![\da-f]{2})/i.test(href)) return null;
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
  // The parsed host must be exactly the written one: no percent-decoding, numeric IPv4 shorthand or extra slashes.
  const written = authority.replace(/:\d{1,5}$/, '').toLowerCase();
  if (written !== url.hostname || !hostname.test(written)) return null;
  if (www && written.split('.').length < 3) return null;
  return url.href;
}

const youTubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const videoId = /^[A-Za-z0-9_-]{11}$/;

/** A YouTube video for an exact allowlisted host and layout; the thumbnail is built only from the validated ID. */
export function youTubeVideo(href: string): YouTubeVideo | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null;
  let id: string | undefined;
  if (youTubeHosts.has(url.hostname)) {
    if (url.pathname === '/watch') {
      const ids = url.searchParams.getAll('v');
      id = ids.length === 1 ? ids[0] : undefined;
    } else id = /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  } else if (url.hostname === 'youtu.be') id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!id || !videoId.test(id)) return null;
  return { id, href, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
}

/** Text and link segments plus at most one preview, for the first supported YouTube link. */
export function messagePresentation(content: string): MessagePresentation {
  if (content.length > linkifiedTextLimit) return { segments: [{ text: content }], video: null };
  const segments: MessageSegment[] = [];
  let cursor = 0, video: YouTubeVideo | null = null;
  for (const match of content.matchAll(candidates)) {
    const start = match.index;
    const previous = Array.from(content.slice(Math.max(0, start - 2), start)).at(-1);
    if (previous && attached.test(previous)) continue;
    const text = trimCandidate(match[0]);
    const href = linkDestination(text);
    if (!href) continue;
    if (start > cursor) segments.push({ text: content.slice(cursor, start) });
    segments.push({ text, href });
    cursor = start + text.length;
    video ??= youTubeVideo(href);
  }
  if (cursor < content.length) segments.push({ text: content.slice(cursor) });
  return { segments, video };
}
