import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import https from 'node:https';
import { createReadStream, readFileSync, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { api, prune } from './api.mjs';
import { headers } from './headers.mjs';

const defaultDb = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? resolve(process.env.LOCALAPPDATA, 'PositionSyncService', 'positions.sqlite')
  : fileURLToPath(new URL('./data/positions.sqlite', import.meta.url));
const data = resolve(process.env.POSITION_DB || defaultDb);
const web = resolve(fileURLToPath(new URL('./web', import.meta.url)));
mkdirSync(dirname(data), { recursive: true });
const sqlite = new DatabaseSync(data);
sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

const db = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    return { bind: (...values) => ({
      first: () => statement.get(...values),
      all: () => ({ results: statement.all(...values) }),
      run: () => statement.run(...values),
    }) };
  },
  batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const output = statements.map(statement => statement.run());
      sqlite.exec('COMMIT');
      return output;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
};

prune(db);
setInterval(() => {
  try { prune(db); } catch (error) { console.error(error); }
}, 60_000).unref();

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const tls = Boolean(process.env.TLS_CERT || process.env.TLS_KEY);
const protocol = tls ? 'https' : 'http';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png',
};
async function serve(req, res) {
  const send = (status, body, extra = {}) => {
    res.writeHead(status, { ...headers, ...extra });
    res.end(body);
  };
  try {
    const origin = process.env.PUBLIC_ORIGIN || protocol + '://' + req.headers.host;
    const url = new URL(req.url, origin);
    if (url.origin !== origin) return send(400, 'Invalid origin');
    if (url.pathname.startsWith('/api/')) {
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const request = new Request(url, {
        method: req.method, headers: req.headers,
        ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' }),
      });
      const result = await api(request, db);
      return send(result.status, Buffer.from(await result.arrayBuffer()), Object.fromEntries(result.headers));
    }
    if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'Method not allowed');
    const wanted = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const path = resolve(web, wanted);
    const type = types[extname(path)];
    if (!path.startsWith(web + sep) || !type) return send(404, 'Not found');
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) return send(404, 'Not found');
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    await pipeline(createReadStream(path), res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      send(500, JSON.stringify({ error: '位置服务暂时不可用。' }), { 'Content-Type': 'application/json' });
    }
  }
}

const server = tls
  ? https.createServer({ cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }, serve)
  : http.createServer(serve);
server.listen(port, host, () => console.log('位置同步 ' + protocol + '://' + host + ':' + server.address().port));
