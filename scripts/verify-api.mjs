import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { historyMs } from '../api.mjs';

const directory = await mkdtemp(join(tmpdir(), 'position-sync-check-'));
const filename = join(directory, 'check.sqlite');
let child, base;

async function start() {
  child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, POSITION_DB: filename, PORT: '0', HOST: '127.0.0.1', PUBLIC_ORIGIN: '', TLS_CERT: '', TLS_KEY: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const timer = setTimeout(() => child.kill(), 10_000);
  try {
    const [data] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
    base = String(data).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(base, 'Server announces its bound address');
  } finally { clearTimeout(timer); }
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
}

async function request(path, { method = 'GET', body, code, writer, origin } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(code && { Authorization: 'Bearer ' + code }),
      ...(writer && { 'X-Device-Key': writer }),
      ...(origin && { Origin: origin }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() };
}

async function makeRoom(name) {
  const created = await request('/api/rooms', { method: 'POST', body: { name }, origin: base });
  assert.equal(created.status, 201);
  return created.data.code;
}
async function location(code, writer, body) {
  return request('/api/location', { method: 'PUT', body, code, writer });
}

try {
  await start();
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await request('/api/state')).status, 401);
  assert.equal((await request('/api/rooms', { method: 'POST', origin: 'https://other.invalid', body: { name: 'blocked' } })).status, 403);
  const code = await makeRoom('同步测试');
  const other = await makeRoom('隔离空间');
  const deviceKeys = ['web', 'android', 'windows'].map(() => randomBytes(32).toString('hex'));
  const players = ['web', 'android', 'windows'].map((platform, index) => ({
    platform, name: '设备 ' + platform, lat: 22.29 + index / 100, lng: 114.17, accuracy: 5,
  }));

  await Promise.all(players.map(async (body, index) => {
    assert.equal((await location(code, deviceKeys[index], body)).status, 200);
  }));
  const db = new DatabaseSync(filename);
  const roomId = createHash('sha256').update(code).digest('hex');
  const newestPoint = Date.now();
  const twoMinutesAgo = newestPoint - 2 * 60_000;
  db.prepare('UPDATE positions SET at = ? WHERE room_id = ?').run(twoMinutesAgo, roomId);
  db.prepare('UPDATE devices SET seen_at = ? WHERE room_id = ?').run(twoMinutesAgo, roomId);
  assert.equal((await location(code, deviceKeys[1], { ...players[1], lat: 22.42 })).status, 200);
  assert.equal((await location(code, deviceKeys[1], { ...players[1], lat: 22.48 })).status, 200);
  assert.equal((await location(code, deviceKeys[1], { ...players[1], lat: 100 })).status, 400);
  const { data: first } = await request('/api/state', { code });
  const android = first.devices.find(device => device.platform === 'android');
  assert.equal(first.devices.length, 3);
  assert.equal(android.track.length, 2);
  assert.equal(android.last.lat, 22.42);
  assert.deepEqual((await request('/api/state', { code: other })).data.devices, []);

  const expired = Date.now() - historyMs - 60_000;
  db.prepare('UPDATE positions SET at = ? WHERE room_id = ? AND at = ?').run(expired, roomId, twoMinutesAgo);
  db.prepare('UPDATE devices SET seen_at = ? WHERE room_id = ? AND platform != ?').run(expired, roomId, 'android');
  db.close();
  await stop();
  await start();

  const { data: retained } = await request('/api/state', { code });
  assert.equal(retained.devices.length, 3);
  assert.equal(retained.devices.find(device => device.platform === 'windows').last.at, expired);
  assert.equal(retained.devices.find(device => device.platform === 'windows').track.length, 0);
  assert.equal(retained.devices.find(device => device.platform === 'android').track.length, 1);
  const persisted = new DatabaseSync(filename);
  assert.equal(persisted.prepare('SELECT count(*) AS count FROM positions').get().count, 1);
  persisted.close();
  console.log('PASS: three platforms, room isolation, upload cadence, restart, history expiry and last positions');
} finally {
  await stop();
  await rm(directory, { recursive: true, force: true });
}
