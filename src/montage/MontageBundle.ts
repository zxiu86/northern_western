import { MontageDescriptor } from './MontageTypes';

const CSS_URL_RE = /url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi;
const ATTR_TAG_LINK_RE = /<link\b([^>]*?)>/gi;
const ATTR_TAG_SCRIPT_RE = /<script\b([^>]*?)>([\s\S]*?)<\/script>/gi;
const ATTR_TAG_IMG_RE = /<img\b([^>]*?)>/gi;

const bundledCache = new Map<string, string>();

function readAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = attrs.match(re);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}

function hasBooleanAttr(attrs: string, name: string): boolean {
  return new RegExp(`(?:^|\\s)${name}(?:=|\\s|$)`, 'i').test(attrs);
}

function isSkippableUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('//')
  );
}

function resolveUrl(ref: string, baseUrl: string): string {
  try {
    const docBase =
      typeof document !== 'undefined' && document.baseURI
        ? document.baseURI
        : typeof window !== 'undefined'
          ? window.location.href
          : 'http://localhost/';
    const fullBase = new URL(baseUrl.replace(/^\/+/, ''), docBase);
    return new URL(ref, fullBase).toString();
  } catch {
    return ref;
  }
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

async function fetchAsDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const mime = contentType.split(';')[0].trim() || 'application/octet-stream';
    const buf = await res.arrayBuffer();
    return `data:${mime};base64,${arrayBufferToBase64(buf)}`;
  } catch {
    return null;
  }
}

async function fetchTextSafe(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function inlineCssUrls(cssText: string, cssUrl: string): Promise<string> {
  const matches: Array<{ full: string; rawRef: string }> = [];
  let m: RegExpExecArray | null;
  CSS_URL_RE.lastIndex = 0;
  while ((m = CSS_URL_RE.exec(cssText)) !== null) {
    matches.push({ full: m[0], rawRef: m[2] });
  }
  if (matches.length === 0) return cssText;

  const replacementMap = new Map<string, string>();
  await Promise.all(
    matches.map(async ({ rawRef }) => {
      if (isSkippableUrl(rawRef) || replacementMap.has(rawRef)) return;
      const absUrl = resolveUrl(rawRef, cssUrl);
      const dataUri = await fetchAsDataUri(absUrl);
      if (dataUri) {
        replacementMap.set(rawRef, dataUri);
      }
    })
  );

  return cssText.replace(CSS_URL_RE, (whole, _quote, rawRef: string) => {
    const dataUri = replacementMap.get(rawRef);
    return dataUri ? `url("${dataUri}")` : whole;
  });
}

function escapeClosingTag(text: string, tag: 'style' | 'script'): string {
  const re = new RegExp(`</${tag}`, 'gi');
  return text.replace(re, `<\\/${tag}`);
}

export function clearMontageBundleCache(montageId?: string): void {
  if (!montageId) {
    bundledCache.clear();
    return;
  }
  for (const key of Array.from(bundledCache.keys())) {
    if (key.startsWith(`${montageId}::`)) {
      bundledCache.delete(key);
    }
  }
}

/**
 * Fetches a discovered HTML montage and resolves its related CSS, JS, and local
 * assets into a self-contained HTML string. Converting relative URLs to inline
 * content / data URIs prevents CORS or canvas-tainting in <foreignObject> rasterization
 * while executing vanilla HTML/CSS/JS naturally in both Live Preview and Export.
 */
export async function bundleMontageToSelfContainedHtml(
  montage: MontageDescriptor
): Promise<string> {
  const cacheKey = `${montage.id}::${montage.signature}`;
  const cached = bundledCache.get(cacheKey);
  if (cached) return cached;

  const cleanRelEntry = montage.entryUrl.replace(/^\/+/, '');
  const resolvedEntryUrl = resolveUrl(cleanRelEntry, '');
  const rawHtml = await fetchTextSafe(resolvedEntryUrl);
  if (rawHtml === null) {
    throw new Error(`Unable to load montage HTML from ${resolvedEntryUrl}`);
  }

  let html = rawHtml;

  // 1. Strip any audio/video audio-only elements per constraint (audio stays solely in world system)
  html = html.replace(/<audio\b[\s\S]*?<\/audio>/gi, '').replace(/<audio\b[^>]*\/?>/gi, '');

  // 2. Inline external CSS <link rel="stylesheet" href="...">
  const linkTags: Array<{ full: string; href: string }> = [];
  ATTR_TAG_LINK_RE.lastIndex = 0;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = ATTR_TAG_LINK_RE.exec(html)) !== null) {
    const attrs = linkMatch[1];
    const rel = (readAttr(attrs, 'rel') || '').toLowerCase();
    const href = readAttr(attrs, 'href');
    if (rel === 'stylesheet' && href && !isSkippableUrl(href)) {
      linkTags.push({ full: linkMatch[0], href });
    }
  }

  const inlinedCssByTag = new Map<string, string>();
  await Promise.all(
    linkTags.map(async ({ full, href }) => {
      const absCssUrl = resolveUrl(href, resolvedEntryUrl);
      const css = await fetchTextSafe(absCssUrl);
      if (css !== null) {
        const selfContainedCss = await inlineCssUrls(css, absCssUrl);
        inlinedCssByTag.set(
          full,
          `<style data-montage-src="${href.replace(/"/g, '&quot;')}">\n${escapeClosingTag(selfContainedCss, 'style')}\n</style>`
        );
      }
    })
  );
  for (const [tag, replacement] of inlinedCssByTag.entries()) {
    html = html.replace(tag, () => replacement);
  }

  // Also resolve any relative CSS url(...) in existing inline <style> blocks
  const styleBlocks = Array.from(html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi));
  for (const sb of styleBlocks) {
    const full = sb[0];
    const attrs = sb[1];
    if (attrs.includes('data-montage-src')) continue;
    const updatedCss = await inlineCssUrls(sb[2], resolvedEntryUrl);
    html = html.replace(full, () => `<style${attrs}>${escapeClosingTag(updatedCss, 'style')}</style>`);
  }

  // 3. Inline relative <img src="..."> as data URIs
  const imgTags: Array<{ full: string; src: string }> = [];
  ATTR_TAG_IMG_RE.lastIndex = 0;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = ATTR_TAG_IMG_RE.exec(html)) !== null) {
    const src = readAttr(imgMatch[1], 'src');
    if (src && !isSkippableUrl(src)) {
      imgTags.push({ full: imgMatch[0], src });
    }
  }
  const imgDataMap = new Map<string, string>();
  await Promise.all(
    imgTags.map(async ({ src }) => {
      if (imgDataMap.has(src)) return;
      const absImgUrl = resolveUrl(src, resolvedEntryUrl);
      const dataUri = await fetchAsDataUri(absImgUrl);
      if (dataUri) imgDataMap.set(src, dataUri);
    })
  );
  for (const { full, src } of imgTags) {
    const dataUri = imgDataMap.get(src);
    if (dataUri) {
      const updated = full.replace(src, () => dataUri);
      html = html.replace(full, () => updated);
    }
  }

  // 4. Inline external <script src="..."> (preserving defer semantics on inlined scripts!)
  const scriptTags: Array<{
    full: string;
    attrs: string;
    src: string | null;
    inlineCode: string;
  }> = [];
  ATTR_TAG_SCRIPT_RE.lastIndex = 0;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = ATTR_TAG_SCRIPT_RE.exec(html)) !== null) {
    const attrs = scriptMatch[1];
    const src = readAttr(attrs, 'src');
    if (src && !isSkippableUrl(src)) {
      scriptTags.push({
        full: scriptMatch[0],
        attrs,
        src,
        inlineCode: scriptMatch[2],
      });
    }
  }

  const deferredScriptsToAppend: string[] = [];
  for (const st of scriptTags) {
    if (!st.src) continue;
    const absJsUrl = resolveUrl(st.src, resolvedEntryUrl);
    const jsText = await fetchTextSafe(absJsUrl);
    if (jsText === null) continue;

    const escapedJs = escapeClosingTag(jsText, 'script');
    const isDefer = hasBooleanAttr(st.attrs, 'defer');
    const isModule = /\btype\s*=\s*["']module["']/i.test(st.attrs);
    const typeAttr = isModule ? ' type="module"' : '';
    const inlineScriptTag = `<script${typeAttr} data-montage-src="${st.src.replace(/"/g, '&quot;')}">\n${escapedJs}\n</script>`;

    if (isDefer) {
      // Inline <script defer> is ignored by browsers; move to end of <body> to match HTML5 defer timing cleanly
      html = html.replace(st.full, () => '');
      deferredScriptsToAppend.push(inlineScriptTag);
    } else {
      html = html.replace(st.full, () => inlineScriptTag);
    }
  }

  if (deferredScriptsToAppend.length > 0) {
    const bundleBlock = deferredScriptsToAppend.join('\n');
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, () => `${bundleBlock}\n</body>`);
    } else {
      html = `${html}\n${bundleBlock}`;
    }
  }

  bundledCache.set(cacheKey, html);
  return html;
}
