export const historyMs = 12 * 60 * 60 * 1000;
const minimumInterval = 45_000;
const platforms = new Set(['web', 'android', 'windows']);
const tokenPattern = /^[a-f0-9]{64}$/;
const stamp = () => Date.now();
const respond = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const failure = (message, status) => respond({ error: message }, status);

function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, '0')).join('');
}

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

function validName(name) {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 40;
}

async function readBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  try {
    let length = 0;
    const decoder = new TextDecoder();
    let input = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 2048) {
        await reader.cancel();
        return null;
      }
      input += decoder.decode(value, { stream: true });
    }
    return JSON.parse(input + decoder.decode());
  } catch {
    return null;
  }
}

export function prune(db, at = stamp()) {
  return db.prepare('DELETE FROM positions WHERE at < ?').bind(at - historyMs).run();
}

export async function api(request, db) {
  const url = new URL(request.url);
  const route = request.method + ' ' + url.pathname;
  const source = request.headers.get('Origin');
  if ((source && source !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return failure('请求必须来自当前位置服务。', 403);
  }

  if (route === 'GET /api/health') return respond({ ok: true });

  if (route === 'POST /api/rooms') {
    const body = await readBody(request);
    if (!validName(body?.name)) return failure('请输入 1–40 字的空间名称。', 400);
    const code = token();
    await db.prepare('INSERT INTO rooms(id, name) VALUES (?, ?)').bind(await digest(code), body.name.trim()).run();
    return respond({ code }, 201);
  }

  const code = (request.headers.get('Authorization') || '').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!code) return failure('请输入有效的邀请代码。', 401);
  const roomId = await digest(code);
  const room = await db.prepare('SELECT name FROM rooms WHERE id = ?').bind(roomId).first();
  if (!room) return failure('找不到该空间，请检查邀请代码和服务器地址。', 404);
  const at = stamp();

  if (route === 'GET /api/state') {
    const devices = await db.prepare(
      'SELECT id, name, platform, lat, lng, accuracy, seen_at AS at FROM devices WHERE room_id = ? ORDER BY seen_at DESC'
    ).bind(roomId).all();
    const history = await db.prepare(
      'SELECT device_id, at, lat, lng, accuracy FROM positions WHERE room_id = ? AND at >= ? ORDER BY at'
    ).bind(roomId, at - historyMs).all();
    const tracks = new Map();
    for (const { device_id, ...point } of history.results) {
      if (!tracks.has(device_id)) tracks.set(device_id, []);
      tracks.get(device_id).push(point);
    }
    return respond({
      name: room.name, now: at,
      devices: devices.results.map(({ id, name, platform, ...last }) => ({
        id, name, platform, last, track: tracks.get(id) || [],
      })),
    });
  }

  if (route !== 'PUT /api/location') return failure('找不到接口。', 404);
  const deviceToken = request.headers.get('X-Device-Key') || '';
  if (!tokenPattern.test(deviceToken)) return failure('设备凭据无效。', 401);
  const body = await readBody(request);
  if (!body || !validName(body.name) || !platforms.has(body.platform) ||
      ![body.lat, body.lng, body.accuracy].every(Number.isFinite) ||
      Math.abs(body.lat) > 90 || Math.abs(body.lng) > 180 || body.accuracy < 0) {
    return failure('位置或设备信息无效。', 400);
  }

  const id = await digest(deviceToken);
  const write = db.prepare(`
    INSERT INTO devices(room_id, id, name, platform, lat, lng, accuracy, seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(room_id, id) DO UPDATE SET name = excluded.name,
      platform = excluded.platform, lat = excluded.lat, lng = excluded.lng,
      accuracy = excluded.accuracy, seen_at = excluded.seen_at
    WHERE devices.seen_at <= excluded.seen_at - ?
  `).bind(roomId, id, body.name.trim(), body.platform, body.lat, body.lng, body.accuracy, at, minimumInterval);
  const point = db.prepare(`
    INSERT OR IGNORE INTO positions (room_id, device_id, at, lat, lng, accuracy)
    SELECT room_id, id, seen_at, lat, lng, accuracy FROM devices
    WHERE room_id = ? AND id = ? AND seen_at = ?
  `).bind(roomId, id, at);

  await db.batch([write, point]);
  return respond({ id });
}
