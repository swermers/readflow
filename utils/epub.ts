import { deflateRawSync } from 'zlib';

export interface IssueEpubInput {
  title: string;
  author: string;
  date?: string | Date | null;
  htmlContent?: string | null;
  textContent?: string | null;
  identifier?: string;
}

/**
 * Sanitize a title into a clean filename with the given extension.
 */
export function sanitizeFilename(title: string, extension: string): string {
  const ext = extension.replace(/^\./, '').toLowerCase() || 'epub';
  const base = (title || 'ReadFlow Article')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  return `${base || 'readflow-article'}.${ext}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: '&#160;',
  iexcl: '&#161;',
  cent: '&#162;',
  pound: '&#163;',
  curren: '&#164;',
  yen: '&#165;',
  brvbar: '&#166;',
  sect: '&#167;',
  copy: '&#169;',
  ordf: '&#170;',
  laquo: '&#171;',
  not: '&#172;',
  shy: '&#173;',
  reg: '&#174;',
  deg: '&#176;',
  plusmn: '&#177;',
  sup2: '&#178;',
  sup3: '&#179;',
  micro: '&#181;',
  para: '&#182;',
  middot: '&#183;',
  sup1: '&#185;',
  ordm: '&#186;',
  raquo: '&#187;',
  frac14: '&#188;',
  frac12: '&#189;',
  frac34: '&#190;',
  iquest: '&#191;',
  times: '&#215;',
  divide: '&#247;',
  ndash: '&#8211;',
  mdash: '&#8212;',
  lsquo: '&#8216;',
  rsquo: '&#8217;',
  sbquo: '&#8218;',
  ldquo: '&#8220;',
  rdquo: '&#8221;',
  bdquo: '&#8222;',
  dagger: '&#8224;',
  Dagger: '&#8225;',
  bull: '&#8226;',
  hellip: '&#8230;',
  permil: '&#8240;',
  prime: '&#8242;',
  Prime: '&#8243;',
  lsaquo: '&#8249;',
  rsaquo: '&#8250;',
  oline: '&#8254;',
  euro: '&#8364;',
  trade: '&#8482;',
  larr: '&#8592;',
  uarr: '&#8593;',
  rarr: '&#8594;',
  darr: '&#8595;',
  harr: '&#8596;',
  minus: '&#8722;',
  approx: '&#8776;',
  ne: '&#8800;',
  le: '&#8804;',
  ge: '&#8805;',
  check: '&#10003;',
  ensp: '&#8194;',
  emsp: '&#8195;',
  thinsp: '&#8201;',
  zwnj: '&#8204;',
  zwj: '&#8205;',
};

function sanitizeXmlText(text: string): string {
  // Strip illegal XML 1.0 control characters
  const cleaned = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  return cleaned.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]+));|&/g, (match, dec, hex, named) => {
    if (dec) {
      const code = Number(dec);
      if (code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd)) {
        return `&#${code};`;
      }
      return '';
    }
    if (hex) {
      const code = parseInt(hex, 16);
      if (code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd)) {
        return `&#x${hex};`;
      }
      return '';
    }
    if (named) {
      if (named === 'amp' || named === 'lt' || named === 'gt' || named === 'quot' || named === 'apos') {
        return match;
      }
      return NAMED_HTML_ENTITIES[named] ?? '';
    }
    return '&amp;';
  });
}

const ALLOWED_TAGS = new Set([
  'p', 'div', 'span', 'br', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'small', 'sub', 'sup',
  'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'article', 'section', 'header', 'footer', 'aside', 'main',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const DROP_CONTENT_TAGS = new Set([
  'script', 'style', 'noscript', 'iframe', 'object', 'embed',
  'svg', 'form', 'button', 'input', 'select', 'textarea', 'head', 'title',
]);

function extractSafeAttributes(tagName: string, rawAttrs: string): string {
  const attrs: string[] = [];
  const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\`]+)))?/g;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();

  while ((m = attrRegex.exec(rawAttrs)) !== null) {
    const name = m[1].toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    if (seen.has(name)) continue;

    if (tagName === 'a' && name === 'href') {
      const trimmed = rawVal.trim();
      if (/^(https?:|mailto:)/i.test(trimmed)) {
        seen.add(name);
        attrs.push(`href="${escapeXml(trimmed)}"`);
      }
    } else if (tagName === 'img' && (name === 'src' || name === 'alt')) {
      if (name === 'src') {
        const trimmed = rawVal.trim();
        if (/^https?:/i.test(trimmed)) {
          seen.add(name);
          attrs.push(`src="${escapeXml(trimmed)}"`);
        }
      } else {
        seen.add(name);
        attrs.push(`alt="${escapeXml(rawVal)}"`);
      }
    } else if ((tagName === 'td' || tagName === 'th') && (name === 'colspan' || name === 'rowspan')) {
      const num = parseInt(rawVal, 10);
      if (Number.isFinite(num) && num > 0 && num <= 20) {
        seen.add(name);
        attrs.push(`${name}="${num}"`);
      }
    }
  }

  if (tagName === 'img') {
    if (!seen.has('src')) return '';
    if (!seen.has('alt')) attrs.push('alt=""');
  }

  return attrs.length ? ' ' + attrs.join(' ') : '';
}

/**
 * Convert arbitrary newsletter HTML into well-formed XHTML fragment
 * suitable for Kindle's strict XML parser.
 */
export function htmlToSafeXhtml(rawHtml: string): string {
  if (!rawHtml) return '';

  // Remove doctype and comments first
  let html = rawHtml
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Remove drop-content blocks like <script>...</script> and <style>...</style>
  for (const tag of Array.from(DROP_CONTENT_TAGS)) {
    const blockRe = new RegExp(`<${tag}\b[^>]*>[\s\S]*?<\/${tag}\s*>`, 'gi');
    html = html.replace(blockRe, '');
    const selfRe = new RegExp(`<${tag}\b[^>]*\/?>`, 'gi');
    html = html.replace(selfRe, '');
  }

  const out: string[] = [];
  const stack: string[] = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(html)) !== null) {
    const [, closingSlash, rawTagName, rawAttrs, textNode] = match;

    if (textNode !== undefined) {
      out.push(sanitizeXmlText(textNode));
      continue;
    }

    const tag = rawTagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      continue;
    }

    if (closingSlash) {
      if (VOID_TAGS.has(tag)) continue;
      const idx = stack.lastIndexOf(tag);
      if (idx === -1) continue;
      // Close any unclosed inner tags cleanly
      while (stack.length > idx) {
        const popped = stack.pop()!;
        out.push(`</${popped}>`);
      }
      continue;
    }

    if (VOID_TAGS.has(tag)) {
      if (tag === 'img') {
        const safeAttrs = extractSafeAttributes('img', rawAttrs || '');
        if (safeAttrs) {
          out.push(`<img${safeAttrs} />`);
        }
      } else {
        out.push(`<${tag} />`);
      }
      continue;
    }

    const selfClosing = /\/\s*$/.test(rawAttrs || '');
    const cleanAttrs = extractSafeAttributes(tag, (rawAttrs || '').replace(/\/\s*$/, ''));

    // Auto-close <p> if another block tag opens inside it
    if (tag === 'p' && stack[stack.length - 1] === 'p') {
      stack.pop();
      out.push('</p>');
    }

    if (selfClosing) {
      out.push(`<${tag}${cleanAttrs}></${tag}>`);
    } else {
      out.push(`<${tag}${cleanAttrs}>`);
      stack.push(tag);
    }
  }

  while (stack.length > 0) {
    const popped = stack.pop()!;
    out.push(`</${popped}>`);
  }

  return out.join('');
}

function plainTextToXhtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    return '<p>No content available.</p>';
  }

  return paragraphs
    .map((p) => `<p>${escapeXml(p).replace(/\n/g, '<br />')}</p>`)
    .join('\n');
}

// ─── Minimal Spec-Compliant ZIP Writer ───────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  name: string;
  data: Buffer;
  compress: boolean;
}

function createZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const checksum = crc32(uncompressed);
    const compressed = entry.compress ? deflateRawSync(uncompressed) : uncompressed;
    const method = entry.compress ? 8 : 0;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract
    localHeader.writeUInt16LE(0, 6); // general purpose bit flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8); // flags
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Build a valid EPUB 3 Buffer from a ReadFlow newsletter issue.
 */
export function buildIssueEpub(input: IssueEpubInput): Buffer {
  const title = (input.title || 'ReadFlow Article').trim();
  const author = (input.author || 'ReadFlow').trim();
  const parsedDate = input.date ? new Date(input.date) : new Date();
  const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const isoModified = safeDate.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const displayDate = safeDate.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const identifier = input.identifier || `urn:readflow:issue:${Date.now()}`;

  let bodyXhtml = '';
  if (input.htmlContent && input.htmlContent.trim()) {
    bodyXhtml = htmlToSafeXhtml(input.htmlContent);
  }
  if (!bodyXhtml.trim() && input.textContent && input.textContent.trim()) {
    bodyXhtml = plainTextToXhtml(input.textContent);
  }
  if (!bodyXhtml.trim()) {
    bodyXhtml = '<p>No content available.</p>';
  }

  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`;

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(identifier)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${escapeXml(isoModified)}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml" />
    <item id="style" href="style.css" media-type="text/css" />
  </manifest>
  <spine>
    <itemref idref="chapter" />
  </spine>
</package>
`;

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Contents</title>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>Contents</h1>
      <ol>
        <li><a href="chapter.xhtml">${escapeXml(title)}</a></li>
      </ol>
    </nav>
  </body>
</html>
`;

  const styleCss = `body {
  font-family: Georgia, serif;
  line-height: 1.6;
  margin: 1.2em;
  color: #1a1a1a;
}
header.article-header {
  border-bottom: 1px solid #cccccc;
  margin-bottom: 1.5em;
  padding-bottom: 0.8em;
}
header.article-header h1 {
  font-size: 1.6em;
  line-height: 1.25;
  margin: 0 0 0.4em 0;
}
header.article-header .meta {
  font-size: 0.85em;
  color: #555555;
  margin: 0;
}
img {
  max-width: 100%;
  height: auto;
}
blockquote {
  border-left: 3px solid #999999;
  margin: 1em 0;
  padding-left: 1em;
  color: #444444;
}
pre, code {
  font-family: monospace;
  font-size: 0.9em;
}
a {
  color: #1a4d8f;
}
`;

  const chapterXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(title)}</title>
    <link rel="stylesheet" type="text/css" href="style.css" />
  </head>
  <body>
    <header class="article-header">
      <h1>${escapeXml(title)}</h1>
      <p class="meta">${escapeXml(author)} | ${escapeXml(displayDate)}</p>
    </header>
    <main>
      ${bodyXhtml}
    </main>
  </body>
</html>
`;

  return createZipBuffer([
    // EPUB 3 spec: mimetype must be the first entry, stored uncompressed
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'ascii'), compress: false },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8'), compress: true },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf, 'utf8'), compress: true },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(navXhtml, 'utf8'), compress: true },
    { name: 'OEBPS/style.css', data: Buffer.from(styleCss, 'utf8'), compress: true },
    { name: 'OEBPS/chapter.xhtml', data: Buffer.from(chapterXhtml, 'utf8'), compress: true },
  ]);
}
