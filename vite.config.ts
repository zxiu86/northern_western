import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import type {IncomingMessage, ServerResponse} from 'http';
import {defineConfig, type Plugin} from 'vite';
import {
  extractHtmlTitle,
  processMontageDirectorySnapshot,
} from './src/montage/MontageDiscovery';
import type {MontageRawFileEntry} from './src/montage/MontageTypes';

const MONTAGE_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

function scanMontageRawEntries(montagesRoot: string): MontageRawFileEntry[] {
  if (!fs.existsSync(montagesRoot)) {
    return [];
  }
  const entries: MontageRawFileEntry[] = [];
  const walk = (dir: string): void => {
    const dirents = fs.readdirSync(dir, {withFileTypes: true});
    for (const d of dirents) {
      if (!d.name || d.name.startsWith('.') || d.name === 'node_modules') {
        continue;
      }
      const fullPath = path.join(dir, d.name);
      if (d.isDirectory()) {
        walk(fullPath);
      } else if (d.isFile()) {
        const stat = fs.statSync(fullPath);
        const rel = path.relative(montagesRoot, fullPath).replace(/\\/g, '/');
        let htmlTitle: string | undefined;
        if (/\.(html?|xhtml)$/i.test(d.name) && stat.size <= 512 * 1024) {
          try {
            const snippet = fs.readFileSync(fullPath, 'utf8').slice(0, 8192);
            htmlTitle = extractHtmlTitle(snippet);
          } catch {
            // Ignore unreadable title
          }
        }
        entries.push({
          relativePath: rel,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          htmlTitle,
        });
      }
    }
  };
  walk(montagesRoot);
  return entries;
}

function createTwinBankMontagePlugin(rootDir: string): Plugin {
  const montagesRoot = path.resolve(rootDir, 'montages');
  if (!fs.existsSync(montagesRoot)) {
    fs.mkdirSync(montagesRoot, {recursive: true});
  }

  return {
    name: 'twin-bank-montage-discovery',
    configureServer(server) {
      server.middlewares.use(
        '/api/montages',
        (req: IncomingMessage, res: ServerResponse, next: () => void) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            next();
            return;
          }
          try {
            const raw = scanMontageRawEntries(montagesRoot);
            const catalog = processMontageDirectorySnapshot(raw);
            const body = JSON.stringify(catalog);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.end(req.method === 'HEAD' ? undefined : body);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : 'Failed to scan montages directory',
              })
            );
          }
        }
      );

      server.middlewares.use(
        '/montages',
        (req: IncomingMessage, res: ServerResponse, next: () => void) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            next();
            return;
          }
          const reqPath = (req.url || '/').split('?')[0];
          let decoded = reqPath;
          try {
            decoded = decodeURIComponent(reqPath);
          } catch {
            res.statusCode = 400;
            res.end('Bad Request');
            return;
          }
          const cleanRel = decoded.replace(/^\/+/, '');
          const resolved = path.resolve(montagesRoot, cleanRel);
          const rootPrefix = montagesRoot + path.sep;
          if (resolved !== montagesRoot && !resolved.startsWith(rootPrefix)) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }

          let targetFile = resolved;
          if (fs.existsSync(targetFile) && fs.statSync(targetFile).isDirectory()) {
            targetFile = path.join(targetFile, 'index.html');
          }
          if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
            res.statusCode = 404;
            res.end('Not Found');
            return;
          }

          const ext = path.extname(targetFile).toLowerCase();
          const mime = MONTAGE_MIME_TYPES[ext] || 'application/octet-stream';
          res.statusCode = 200;
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(targetFile).pipe(res);
        }
      );
    },
    closeBundle(error?: Error): void {
      if (error) {
        return;
      }
      const distDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(distDir)) {
        return;
      }
      const distMontages = path.resolve(distDir, 'montages');
      if (fs.existsSync(montagesRoot)) {
        fs.cpSync(montagesRoot, distMontages, {recursive: true, force: true});
      }
      const distApiDir = path.resolve(distDir, 'api');
      fs.mkdirSync(distApiDir, {recursive: true});
      const catalog = processMontageDirectorySnapshot(scanMontageRawEntries(montagesRoot));
      fs.writeFileSync(
        path.resolve(distApiDir, 'montages.json'),
        JSON.stringify(catalog, null, 2),
        'utf8'
      );
    },
  };
}

export default defineConfig(() => {
  return {
    base: process.env.VITE_BASE_PATH || './',
    plugins: [
      react(),
      tailwindcss(),
      createTwinBankMontagePlugin(__dirname),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
