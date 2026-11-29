import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve, relative, isAbsolute, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', process.argv.includes('--dist') ? 'dist' : '.');
const port = Number(process.env.PORT || 4173);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
};

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const asset = pathname === '/' ? '/index.html'
      : pathname === '/rangelab-source.tar.gz' && !process.argv.includes('--dist')
        ? '/dist/rangelab-source.tar.gz' : pathname;
    const path = resolve(root, `.${asset}`);
    const fromRoot = relative(root, path);
    if (isAbsolute(fromRoot) || fromRoot.split(sep).some(part => part.startsWith('.')) || !(await stat(path)).isFile()) {
      throw new Error('File not found');
    }
    response.setHeader('Content-Type', `${types[extname(path)] || 'application/octet-stream'}; charset=utf-8`);
    response.setHeader('Cache-Control', 'no-cache');
    response.end(await readFile(path));
  } catch {
    response.writeHead(404).end('File not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`RangeLab is ready at http://127.0.0.1:${port}`));
