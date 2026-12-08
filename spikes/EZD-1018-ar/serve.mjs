// EZD-1018 spike: serves ar-probe.html, detect.mjs and one USDZ for the device check (README.md).
// Usage: node spikes/EZD-1018-ar/serve.mjs <path-to-exported.usdz> [port]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const usdz = process.argv[2];
const port = Number(process.argv[3] ?? 8018);
if (!usdz) {
  console.error('usage: node serve.mjs <model.usdz> [port]');
  process.exit(1);
}
const files = {
  '/': ['ar-probe.html', 'text/html; charset=utf-8'],
  '/detect.mjs': ['detect.mjs', 'text/javascript; charset=utf-8'],
};
createServer((req, res) => {
  const path = (req.url ?? '/').split(/[?#]/)[0];
  if (path === '/model.usdz') {
    res.writeHead(200, { 'content-type': 'model/vnd.usdz+zip' }).end(readFileSync(usdz));
    return;
  }
  const hit = files[path];
  if (!hit) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': hit[1] }).end(readFileSync(join(here, hit[0])));
}).listen(port, () => console.log(`EZD-1018 probe on port ${port}`));
