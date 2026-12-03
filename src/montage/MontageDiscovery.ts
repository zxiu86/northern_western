import {
  MontageCatalogResponse,
  MontageDescriptor,
  MontageFileRole,
  MontageRawFileEntry,
  MontageRelatedFile,
} from './MontageTypes';

const HTML_EXT_RE = /\.(html?|xhtml)$/i;
const CSS_EXT_RE = /\.css$/i;
const JS_EXT_RE = /\.(js|mjs)$/i;

export function classifyMontageFileRole(filename: string): MontageFileRole {
  if (HTML_EXT_RE.test(filename)) return 'html';
  if (CSS_EXT_RE.test(filename)) return 'css';
  if (JS_EXT_RE.test(filename)) return 'js';
  return 'asset';
}

export function extractHtmlTitle(html: string): string | undefined {
  if (!html) return undefined;
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return undefined;
  const cleaned = match[1].replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeRelPath(rel: string): string {
  return rel.replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

function humanizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/\.(html?|xhtml)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Montage Overlay';
  return cleaned.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function sanitizeId(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'montage'
  );
}

function computeFilesSignature(files: MontageRelatedFile[]): string {
  const sorted = [...files].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return sorted
    .map((f) => `${f.relativePath}:${f.size}:${Math.round(f.mtimeMs)}`)
    .join('|');
}

function shouldIgnoreEntry(relPath: string): boolean {
  if (!relPath) return true;
  const segments = relPath.split('/');
  for (const seg of segments) {
    if (!seg || seg.startsWith('.') || seg === 'node_modules') {
      return true;
    }
  }
  return false;
}

/**
 * Pure filesystem-agnostic Montage auto-discovery processor.
 * Accepts arbitrary files inside `montages/` (subfolders with index.html + CSS/JS/assets,
 * or standalone root HTML files + optional matching-stem CSS/JS), pairs all related files,
 * and computes deterministic change signatures when files are added, edited, or deleted.
 */
export function processMontageDirectorySnapshot(
  rawEntries: MontageRawFileEntry[]
): MontageCatalogResponse {
  const normalizedEntries: Array<MontageRawFileEntry & { parts: string[]; name: string; role: MontageFileRole }> = [];

  for (const raw of rawEntries) {
    const relativePath = normalizeRelPath(raw.relativePath);
    if (shouldIgnoreEntry(relativePath)) continue;
    const parts = relativePath.split('/');
    const name = parts[parts.length - 1];
    normalizedEntries.push({
      ...raw,
      relativePath,
      parts,
      name,
      role: classifyMontageFileRole(name),
    });
  }

  normalizedEntries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const folderGroups = new Map<string, typeof normalizedEntries>();
  const rootFiles: typeof normalizedEntries = [];

  for (const entry of normalizedEntries) {
    if (entry.parts.length === 1) {
      rootFiles.push(entry);
    } else {
      const folderName = entry.parts[0];
      const bucket = folderGroups.get(folderName) ?? [];
      bucket.push(entry);
      folderGroups.set(folderName, bucket);
    }
  }

  const montages: MontageDescriptor[] = [];
  const usedIds = new Set<string>();
  const allocateUniqueId = (baseId: string): string => {
    let candidate = baseId;
    let n = 2;
    while (usedIds.has(candidate)) {
      candidate = `${baseId}-${n++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // 1. Folder-based montages: montages/<folder>/...
  for (const [folderName, group] of Array.from(folderGroups.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const htmlCandidates = group.filter((e) => e.role === 'html');
    if (htmlCandidates.length === 0) continue;

    // Prefer root-level index.html inside folder, then any index.html, then first html alphabetically
    const entryHtml =
      htmlCandidates.find((e) => e.relativePath === `${folderName}/index.html`) ??
      htmlCandidates.find((e) => e.name.toLowerCase() === 'index.html') ??
      htmlCandidates[0];

    const files: MontageRelatedFile[] = group.map((e) => ({
      relativePath: e.relativePath,
      name: e.name,
      role: e.role,
      size: e.size,
      mtimeMs: e.mtimeMs,
    }));

    const baseDirParts = entryHtml.parts.slice(0, -1);
    const baseDir = baseDirParts.length > 0 ? `${baseDirParts.join('/')}/` : `${folderName}/`;
    const id = allocateUniqueId(sanitizeId(folderName));
    const name = entryHtml.htmlTitle?.trim() || humanizeSlug(folderName);

    montages.push({
      id,
      name,
      entryPath: entryHtml.relativePath,
      entryUrl: `/montages/${entryHtml.relativePath}`,
      baseUrl: `/montages/${baseDir}`,
      kind: 'folder',
      hasCss: files.some((f) => f.role === 'css'),
      hasJs: files.some((f) => f.role === 'js'),
      files,
      signature: computeFilesSignature(files),
    });
  }

  // 2. Single-file root HTML montages: montages/<name>.html (+ optional matching-stem <name>.css / <name>.js)
  const rootHtmls = rootFiles.filter((e) => e.role === 'html');
  for (const htmlEntry of rootHtmls) {
    const stem = htmlEntry.name.replace(HTML_EXT_RE, '').toLowerCase();
    const pairedFiles = rootFiles.filter((candidate) => {
      if (candidate.relativePath === htmlEntry.relativePath) return true;
      if (candidate.role === 'css' || candidate.role === 'js') {
        const candStem = candidate.name.replace(/\.(css|js|mjs)$/i, '').toLowerCase();
        return candStem === stem;
      }
      return false;
    });

    const files: MontageRelatedFile[] = pairedFiles.map((e) => ({
      relativePath: e.relativePath,
      name: e.name,
      role: e.role,
      size: e.size,
      mtimeMs: e.mtimeMs,
    }));

    const id = allocateUniqueId(sanitizeId(stem));
    const name = htmlEntry.htmlTitle?.trim() || humanizeSlug(htmlEntry.name);

    montages.push({
      id,
      name,
      entryPath: htmlEntry.relativePath,
      entryUrl: `/montages/${htmlEntry.relativePath}`,
      baseUrl: '/montages/',
      kind: 'single-file',
      hasCss: files.some((f) => f.role === 'css'),
      hasJs: files.some((f) => f.role === 'js'),
      files,
      signature: computeFilesSignature(files),
    });
  }

  montages.sort((a, b) => a.name.localeCompare(b.name));

  const catalogSignature =
    montages.length === 0
      ? 'empty'
      : montages.map((m) => `${m.id}[${m.signature}]`).join(';');

  return {
    signature: catalogSignature,
    montages,
  };
}
