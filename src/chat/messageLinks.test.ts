import { describe, expect, it } from 'vitest';
import { linkDestination, linkifiedTextLimit, messagePresentation, youTubeVideo } from './messageLinks';

const links = (content: string) => messagePresentation(content).segments.filter(segment => segment.href !== undefined).map(({ text, href }) => ({ text, href }));
const joined = (content: string) => messagePresentation(content).segments.map(segment => segment.text).join('');

describe('message link parsing', () => {
  it('links HTTPS, HTTP and www URLs, normalizing only www to HTTPS', () => {
    expect(links('a https://example.com b')).toEqual([{ text: 'https://example.com', href: 'https://example.com/' }]);
    expect(links('http://example.org/path')).toEqual([{ text: 'http://example.org/path', href: 'http://example.org/path' }]);
    expect(links('www.example.com.ar/hola')).toEqual([{ text: 'www.example.com.ar/hola', href: 'https://www.example.com.ar/hola' }]);
    expect(links('HTTPS://EXAMPLE.COM/A')).toEqual([{ text: 'HTTPS://EXAMPLE.COM/A', href: 'https://example.com/A' }]);
  });

  it('keeps multiple URLs, surrounding text and line breaks byte-for-byte', () => {
    const content = 'Mirá https://a.example.com/x\ny también www.b.example.com, ¿ok?\r\n¡Chau! (http://c.example.net)';
    expect(links(content).map(link => link.text)).toEqual(['https://a.example.com/x', 'www.b.example.com', 'http://c.example.net']);
    expect(joined(content)).toBe(content);
    expect(messagePresentation(content).segments[0]).toEqual({ text: 'Mirá ' });
  });

  it('trims sentence punctuation and unbalanced closing brackets', () => {
    expect(links('Ver https://example.com/a.').map(link => link.text)).toEqual(['https://example.com/a']);
    expect(links('¿Viste https://example.com/a?!…').map(link => link.text)).toEqual(['https://example.com/a']);
    expect(links('(ver https://example.com/a)').map(link => link.text)).toEqual(['https://example.com/a']);
    expect(links('https://en.wikipedia.org/wiki/Ruby_(lenguaje)').map(link => link.text)).toEqual(['https://en.wikipedia.org/wiki/Ruby_(lenguaje)']);
    expect(links('(https://en.wikipedia.org/wiki/Ruby_(lenguaje)).').map(link => link.text)).toEqual(['https://en.wikipedia.org/wiki/Ruby_(lenguaje)']);
    expect(links('[https://example.com/a]').map(link => link.text)).toEqual(['https://example.com/a']);
    expect(links('"https://example.com/a"').map(link => link.text)).toEqual(['https://example.com/a']);
  });

  it('keeps query parameters and fragments', () => {
    expect(links('https://example.com/b?q=1&r=a%20b#sección,')).toEqual([{ text: 'https://example.com/b?q=1&r=a%20b#sección', href: 'https://example.com/b?q=1&r=a%20b#secci%C3%B3n' }]);
  });

  it('handles Unicode text around URLs and Unicode paths', () => {
    const content = 'Canción 🎵https://example.com/año 日本語';
    expect(links(content)).toEqual([{ text: 'https://example.com/año', href: 'https://example.com/a%C3%B1o' }]);
    expect(joined(content)).toBe(content);
    expect(links('acentoéhttps://example.com')).toEqual([]);
  });

  it('rejects malformed, single-label, IP and ambiguous destinations', () => {
    for (const content of ['https://', 'https://.', 'http://localhost:5173', 'https://192.168.0.1/admin', 'http://0x7f.1/', 'https://[::1]/',
      'https://example', 'https://exa_mple.com', 'https://example.com./', 'https://ex%61mple.com', 'https:///example.com', 'https://example.com:99999',
      'https://example.com/%zz', 'www.example', 'https://-example.com']) expect(links(content), content).toEqual([]);
  });

  it('never links unsupported or dangerous schemes', () => {
    for (const content of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)//https', 'data:text/html,<script>x</script>', 'vbscript:msgbox', 'file:///etc/passwd',
      'ftp://example.com', 'intent://example.com#Intent;scheme=https;end', 'mailto:ana@example.com', 'tel:+5491100000000', 'javascript://www.example.com/%0Aalert(1)',
      'xhttps://example.com', 'blob:https://example.com/id']) expect(links(content), content).toEqual([]);
  });

  it('does not linkify email addresses, telephone numbers or bare domains', () => {
    expect(links('ana@example.com, ana@www.example.com, +54 9 11 5555-0000, example.com, youtu.be/dQw4w9WgXcQ')).toEqual([]);
  });

  it('rejects embedded credentials and credential-based host tricks', () => {
    for (const content of ['https://user:pass@example.com', 'https://user@example.com', 'https://www.youtube.com@evil.example/watch?v=dQw4w9WgXcQ', 'https://:@example.com'])
      expect(links(content), content).toEqual([]);
  });

  it('refuses Unicode lookalike hosts but accepts explicit punycode', () => {
    expect(links('https://yоutube.com/watch?v=dQw4w9WgXcQ')).toEqual([]);
    expect(links('https://аpple.com')).toEqual([]);
    expect(links('https://xn--pple-43d.com/')).toEqual([{ text: 'https://xn--pple-43d.com/', href: 'https://xn--pple-43d.com/' }]);
  });

  it('keeps HTML-like text literal and stops at markup delimiters', () => {
    const content = '<a href="https://evil.example.com">x</a><img src=x onerror=alert(1)>';
    expect(links(content)).toEqual([{ text: 'https://evil.example.com', href: 'https://evil.example.com/' }]);
    expect(joined(content)).toBe(content);
  });

  it('stops before invisible and bidirectional controls', () => {
    expect(links('https://example.com/‮gnp.exe').map(link => link.text)).toEqual(['https://example.com/']);
    expect(links('https://example.com​evil').map(link => link.text)).toEqual(['https://example.com']);
  });

  it('linkifies only content within the chat text limit', () => {
    const url = 'https://example.com';
    expect(links(url + ' '.repeat(linkifiedTextLimit - url.length))).toHaveLength(1);
    const long = url + ' '.repeat(linkifiedTextLimit);
    expect(messagePresentation(long)).toEqual({ segments: [{ text: long }], video: null });
    expect(messagePresentation('')).toEqual({ segments: [], video: null });
  });

  it('validates destinations independently of scanning', () => {
    expect(linkDestination('https://example.com/a b')).toBeNull();
    expect(linkDestination('https://example.com\\@evil.example')).toBeNull();
    expect(linkDestination('www.example.com')).toBe('https://www.example.com/');
  });
});

describe('YouTube previews', () => {
  const id = 'dQw4w9WgXcQ', thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  it('recognizes watch, shortened and Shorts layouts on exact hosts', () => {
    for (const href of [`https://youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?v=${id}&t=42s#x`, `https://m.youtube.com/watch?feature=share&v=${id}`,
      `http://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`, `https://youtu.be/${id}?si=abc`, `https://www.youtube.com/shorts/${id}`, `https://youtube.com/shorts/${id}/`])
      expect(youTubeVideo(href), href).toEqual({ id, href, thumbnail });
  });

  it('rejects invalid IDs and unrecognized layouts', () => {
    for (const href of [`https://www.youtube.com/watch?v=${id}x`, 'https://www.youtube.com/watch?v=short', `https://www.youtube.com/watch?v=${id.slice(0, 10)}%21`,
      `https://www.youtube.com/watch?v=${id}&v=${id}`, 'https://www.youtube.com/watch', `https://www.youtube.com/embed/${id}`, `https://www.youtube.com/watch/?v=${id}`,
      `https://youtu.be/${id}/extra`, `https://youtu.be/`, `https://www.youtube.com/shorts/${id}/x`, `https://www.youtube.com/@canal`, `https://www.youtube.com:8443/watch?v=${id}`,
      `https://youtu.be/%64Qw4w9WgXcQ`]) expect(youTubeVideo(href), href).toBeNull();
  });

  it('rejects lookalike and non-allowlisted hosts', () => {
    for (const href of [`https://youtube.com.evil.example/watch?v=${id}`, `https://evilyoutube.com/watch?v=${id}`, `https://www.youtube.co/watch?v=${id}`,
      `https://music.youtube.com/watch?v=${id}`, `https://youtube-nocookie.com/watch?v=${id}`, `https://youtu.be.evil.example/${id}`, `https://www.youtu.be/${id}`,
      `https://xn--youtube-.com/watch?v=${id}`, `https://user@youtu.be/${id}`]) expect(youTubeVideo(href), href).toBeNull();
    expect(messagePresentation(`https://www.youtube.com@evil.example/watch?v=${id}`).video).toBeNull();
    expect(messagePresentation(`https://youtube.com.evil.example/watch?v=${id}`).video).toBeNull();
  });

  it('builds the thumbnail only from the validated ID and selects one preview per message', () => {
    const content = `https://example.com/x.jpg https://youtu.be/${id} https://www.youtube.com/watch?v=aaaaaaaaaaa`;
    const { video, segments } = messagePresentation(content);
    expect(video).toEqual({ id, href: `https://youtu.be/${id}`, thumbnail });
    expect(segments.filter(segment => segment.href)).toHaveLength(3);
    expect(messagePresentation('https://example.com/image.png https://i.ytimg.com/vi/abc/hqdefault.jpg').video).toBeNull();
  });

  it('takes the preview from www-normalized links', () => {
    expect(messagePresentation(`www.youtube.com/watch?v=${id}`).video).toEqual({ id, href: `https://www.youtube.com/watch?v=${id}`, thumbnail });
  });
});
