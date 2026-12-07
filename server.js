import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8088);
const TYPES = {
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8',
  '.svg':'image/svg+xml',
  '.png':'image/png',
  '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg',
  '.webp':'image/webp',
  '.ico':'image/x-icon',
  '.pdf':'application/pdf',
  '.mp4':'video/mp4'
};

const server = http.createServer((req,res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${HOST}:${PORT}`).pathname);
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(ROOT, `.${pathname}`);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(file,(statError,stat) => {
    if (statError || !stat.isFile()) {
      res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}); res.end('Not found'); return;
    }
    res.writeHead(200,{
      'Content-Type':TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control':'no-cache',
      'X-Content-Type-Options':'nosniff'
    });
    fs.createReadStream(file).pipe(res);
  });
});
server.listen(PORT,HOST,() => {
  console.log('');
  console.log('Markaz berjalan di: http://127.0.0.1:' + PORT);
  console.log('Biarkan jendela ini tetap terbuka selama menggunakan website.');
  console.log('Tekan Ctrl+C untuk menghentikan server.');
  console.log('');
});
