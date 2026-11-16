'use strict';
const el = id => document.getElementById(id);
const platformLabels = { web: '网页端', android: 'Android', windows: 'Windows' };
const platformIcons = { web: '◫', android: '▯', windows: '⊞' };
const platformHint = new URLSearchParams(location.search).get('client');
const platform = Object.hasOwn(platformLabels, platformHint) ? platformHint : 'web';
const colors = ['#247866', '#3f62ac', '#a0447e', '#9b5526', '#186a8e', '#7551a2'];
const demoCenter = [22.309, 114.172];
const minute = 60_000;
const stateKey = 'position-sync-v1-' + platform;
const roomCodePattern = /^[a-f0-9]{64}$/;

function readPreferences() {
  try { return JSON.parse(localStorage.getItem(stateKey)) || {}; }
  catch { return {}; }
}

const saved = readPreferences();
let code = roomCodePattern.test(saved.code) ? saved.code : '';
let deviceKey = roomCodePattern.test(saved.deviceKey) ? saved.deviceKey : '';
let ownName = typeof saved.name === 'string' ? saved.name : '';
let sharing = Boolean(code && ownName && saved.sharing);
let room = null;
let selectedId = '';
let showTracks = true;
let lastRead = 0;
let timeOffset = 0;
let mapSnapshot = '';
let lastAttempt = 0;
let readRequest = null;
let uploadRequest = null;
let locationRun = 0;
let locating = false;
let fitOnRead = Boolean(code);

function savePreferences() {
  try { localStorage.setItem(stateKey, JSON.stringify({ code, deviceKey, name: ownName, sharing })); }
  catch { el('share-message').textContent = '本地存储不可用，关闭应用后需要重新加入空间。'; }
}

function newKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
}

function pointDemo(id, name, kind, path, age) {
  const at = Date.now() - age * minute;
  const track = path.map(([lat, lng], i) => ({
    lat, lng, accuracy: 12, at: at - (path.length - 1 - i) * minute,
  }));
  return { id, name, platform: kind, last: track.at(-1), track };
}

const demoDevices = [
  pointDemo('demo-1', '我的手机', 'android',
    [[22.304,114.162],[22.3025,114.165],[22.3016,114.168],[22.2993,114.170],[22.2968,114.172],[22.296,114.174]], 1),
  pointDemo('demo-2', '旅行笔记本', 'windows',
    [[22.2795,114.1565],[22.2812,114.1595],[22.2818,114.161],[22.281,114.164],[22.2796,114.1672],[22.279,114.1716]], 3),
  pointDemo('demo-3', '浏览器', 'web',
    [[22.3193,114.1695],[22.3196,114.172],[22.3202,114.174],[22.3205,114.177],[22.319,114.1805]], 8),
];
const map = L.map('map', { zoomControl: false, minZoom: 2, worldCopyJump: true }).setView(demoCenter, 13);
L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '缩小' }).addTo(map);
L.control.scale({ position: 'bottomright', imperial: false }).addTo(map);
map.attributionControl.setPrefix(false);
const osmCredit = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const carto = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png', {
  subdomains: 'abcd', maxZoom: 19,
  attribution: osmCredit + ' · © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>',
});
let tileFailures = 0;
let tileSuccesses = 0;

function tileLayer(layer, onFailure) {
  layer.on('tileload', () => {
    tileSuccesses++;
    el('map-warning').hidden = true;
  });
  layer.on('loading', () => { tileFailures = tileSuccesses = 0; });
  layer.on('tileerror', () => {
    if (++tileFailures >= 4 && tileSuccesses === 0) onFailure();
  });
  layer.addTo(map);
}
function switchBasemap() {
  if (!map.hasLayer(carto)) return;
  carto.off();
  map.removeLayer(carto);
  tileLayer(L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: osmCredit,
  }), () => { el('map-warning').hidden = false; });
  setTimeout(() => { if (!tileSuccesses) el('map-warning').hidden = false; }, 8_000);
}
tileLayer(carto, switchBasemap);
setTimeout(() => { if (!tileSuccesses) switchBasemap(); }, 5_000);

const layers = L.layerGroup().addTo(map);
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(el('map'));
function devices() { return code ? (room?.devices || []) : demoDevices; }
function color(device) {
  const position = demoDevices.findIndex(sample => sample.id === device.id);
  return colors[position < 0 ? parseInt(device.id.slice(0, 8), 16) % colors.length : position];
}
function positionTime(at) {
  return new Intl.DateTimeFormat('zh-HK', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at);
}
function age(at) {
  const minutes = Math.max(0, Math.floor((Date.now() + timeOffset - at) / minute));
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return minutes + ' 分钟前';
  if (minutes < 720) return Math.floor(minutes / 60) + ' 小时前';
  return '12 小时以上';
}

function currentTrack(track) {
  if (!code) return track;
  const threshold = Date.now() + timeOffset - 12 * 60 * minute;
  return track.filter(point => point.at >= threshold);
}

function fit(device) {
  const items = device ? [device] : devices();
  const points = items.flatMap(({ last, track }) =>
    [last, ...(showTracks ? currentTrack(track) : [])].filter(Boolean).map(point => [point.lat, point.lng]));
  if (!points.length) return;
  map.fitBounds(points, { padding: [50, 50], maxZoom: 16 });
}

function timeline(track) {
  const segments = [];
  let previous = null;
  for (const sample of track) {
    if (!previous || sample.at - previous.at > 150_000) segments.push([]);
    segments.at(-1).push([sample.lat, sample.lng]);
    previous = sample;
  }
  return segments;
}

function renderMap() {
  const view = devices().map(device => ({ ...device, track: currentTrack(device.track) }));
  const snapshot = JSON.stringify([showTracks, selectedId, view.map(({ id, name, last, track }) =>
    [id, name, last?.at, track[0]?.at, track.length])]);
  if (mapSnapshot === snapshot) return;
  mapSnapshot = snapshot;
  layers.clearLayers();
  for (const device of view) {
    const { last, track } = device;
    if (!last) continue;
    const hue = color(device);
    if (showTracks) {
      const segments = timeline(track);
      for (const segment of segments.filter(segment => segment.length === 1)) {
        L.circleMarker(segment[0], {
          radius: 4, color: hue, fillColor: '#fff', fillOpacity: .9, weight: 2, interactive: false,
        }).addTo(layers);
      }
      const route = segments.filter(segment => segment.length > 1);
      if (route.length) {
        L.polyline(route, { color: '#fff', weight: 8, opacity: .86, interactive: false }).addTo(layers);
        L.polyline(route, { color: hue, weight: 4, dashArray: '6 5', interactive: false }).addTo(layers);
      }
    }
    const marker = L.circleMarker([last.lat, last.lng], {
      radius: selectedId === device.id ? 10 : 8, color: '#fff', fillColor: hue, fillOpacity: 1, weight: 3,
    });
    const label = document.createElement('span');
    label.textContent = device.name;
    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = device.name;
    const info = document.createElement('p');
    info.textContent = '最后更新 ' + positionTime(last.at) + ' · 精度约 ' + Math.round(last.accuracy) + ' 米';
    details.append(title, info);
    marker.bindTooltip(label, { permanent: !code || selectedId === device.id, direction: 'top', offset: [0, -7], className: 'pin-name' });
    marker.bindPopup(details).addTo(layers);
  }
}

function renderDevices() {
  const list = el('device-list');
  const focusId = list.contains(document.activeElement) ? document.activeElement.dataset.id : '';
  const items = devices();
  el('device-count').textContent = items.length;
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = room ? '还没有设备上传位置。请在需要共享的设备上点击「开始共享」。' : '正在连接空间…';
    list.append(empty);
  }

  for (const device of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'device-card';
    button.dataset.id = device.id;
    button.setAttribute('aria-pressed', selectedId === device.id);
    button.title = device.last ? '最后更新 ' + positionTime(device.last.at) : '尚未定位';
    const icon = document.createElement('span');
    icon.className = 'device-icon';
    icon.style.setProperty('--device-color', color(device));
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = platformIcons[device.platform];
    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = device.name;
    const kind = document.createElement('small');
    kind.textContent = platformLabels[device.platform];
    text.append(name, kind);
    const time = document.createElement('span');
    time.className = 'last-age';
    time.textContent = device.last ? age(device.last.at) : '待定位';
    button.append(icon, text, time);
    list.append(button);
    button.addEventListener('click', () => {
      selectedId = selectedId === device.id ? '' : device.id;
      renderDevices();
      renderMap();
      fit(selectedId ? device : null);
    });
    if (device.id === focusId) button.focus({ preventScroll: true });
  }
}

function connection(message, kind) {
  el('connection').dataset.state = kind;
  el('connection').lastElementChild.textContent = message;
}

function renderRoom() {
  el('room-name').textContent = code ? (room?.name || '共享空间') : '香港位置演示';
  el('room-description').textContent = code
    ? '有权限的设备可查看本空间的位置。点击设备名称，可在地图上定位。'
    : '以下是模拟设备和轨迹。连接自己的设备后，即可查看实际位置。';
  el('space-button').firstChild.textContent = code ? '空间邀请 ' : '连接设备 ';
  el('device-field').hidden = !code;
  el('location-button').disabled = !room || !code;
  el('fit-button').disabled = !devices().length;
  el('map-time').textContent = code ? (lastRead ? '同步于 ' + positionTime(lastRead) : '等待同步') : '演示数据';
  renderDevices();
  renderMap();
  renderSharing();
}

function renderSharing(message) {
  el('sharing-indicator').dataset.enabled = sharing;
  el('location-button').textContent = sharing ? '暂停共享' : '开始共享';
  if (!code) message = '加入空间后，可选择共享本机位置。';
  if (message) el('share-message').textContent = message;
}

async function call(path, options = {}) {
  const { key = code, body, signal, method = 'GET', writer } = options;
  const headers = { Accept: 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (writer) headers['X-Device-Key'] = writer;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method, signal, headers, cache: 'no-store', ...(body && { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || '位置服务不可用，请检查网络和登录。');
  return data;
}

function foreground() {
  return document.visibilityState === 'visible' && window.positionSyncForeground !== false;
}

async function refresh() {
  if (!code || !foreground() || readRequest) return;
  const controller = new AbortController();
  readRequest = controller;
  const current = code;
  try {
    const next = await call('/api/state', { signal: controller.signal });
    if (code !== current || controller.signal.aborted) return;
    room = next;
    lastRead = next.now;
    timeOffset = next.now - Date.now();
    connection('已同步', 'ready');
    renderRoom();
    if (fitOnRead && room.devices.length) {
      fitOnRead = false;
      fit();
    }
  } catch (error) {
    if (!controller.signal.aborted && code === current) {
      connection('同步失败', 'error');
      if (room) { renderDevices(); renderMap(); }
      if (!room) el('device-list').textContent = error.message;
    }
  } finally {
    if (readRequest === controller) readRequest = null;
  }
}

function stopSampling() {
  if (locating) lastAttempt = 0;
  locationRun++;
  locating = false;
  uploadRequest?.abort();
  uploadRequest = null;
}

function sample(force = false) {
  if (!code || !sharing || !foreground() || locating) return;
  if (!force && Date.now() - lastAttempt < minute) return;
  if (!window.isSecureContext || !navigator.geolocation) {
    renderSharing('请通过 HTTPS 打开本页，并在系统中允许定位。');
    return;
  }
  locating = true;
  lastAttempt = Date.now();
  const run = ++locationRun;
  const working = () => run === locationRun && foreground() && Boolean(code) && sharing;
  renderSharing('正在获取本机位置…');
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    if (!working()) return;
    const controller = new AbortController();
    uploadRequest = controller;
    try {
      await call('/api/location', {
        method: 'PUT', writer: deviceKey, signal: controller.signal,
        body: { name: ownName, platform, lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy },
      });
      if (!working()) return;
      renderSharing('共享中 · 前台每分钟更新');
      refresh();
    } catch (error) {
      if (working()) renderSharing('上传失败。' + error.message);
    } finally {
      if (uploadRequest === controller) uploadRequest = null;
      if (run === locationRun) locating = false;
    }
  }, error => {
    if (!working()) return;
    locating = false;
    if (error.code === 1) {
      sharing = false;
      savePreferences();
      renderSharing('定位权限被拒绝。请在系统和浏览器设置中允许定位，再开始共享。');
      return;
    }
    renderSharing('暂时无法定位，稍后将自动重试。');
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
}

el('device-name').value = ownName;
el('platform-name').textContent = platformLabels[platform];
el('device-name').addEventListener('change', () => {
  const value = el('device-name').value.trim();
  if (value) ownName = value;
  else el('device-name').value = ownName;
  savePreferences();
});
el('location-button').addEventListener('click', () => {
  if (sharing) {
    sharing = false;
    stopSampling();
    savePreferences();
    renderSharing('已暂停。本空间仍可查看最后一次位置。');
    return;
  }
  ownName = el('device-name').value.trim();
  if (!ownName) {
    renderSharing('请输入设备名称。');
    el('device-name').focus();
    return;
  }
  if (!window.isSecureContext || !navigator.geolocation) {
    renderSharing('请通过 HTTPS 打开本页，并在系统中允许定位。');
    return;
  }
  if (!deviceKey) deviceKey = newKey();
  sharing = true;
  savePreferences();
  sample(true);
});

const dialog = el('space-dialog');
el('space-button').addEventListener('click', () => {
  el('dialog-title').textContent = code ? '空间邀请' : '连接设备';
  el('dialog-message').textContent = '';
  el('join-options').hidden = Boolean(code);
  el('invite-options').hidden = !code;
  el('invite-code').value = code;
  dialog.showModal();
});
el('close-dialog').addEventListener('click', () => dialog.close());
el('copy-code').addEventListener('click', async () => {
  const field = el('invite-code');
  try {
    await navigator.clipboard.writeText(field.value);
    el('dialog-message').textContent = '已复制邀请代码。';
  } catch {
    field.select();
    el('dialog-message').textContent = '请复制所选的邀请代码。';
  }
});

function switchRoom(next, data = null) {
  readRequest?.abort();
  readRequest = null;
  stopSampling();
  sharing = false;
  lastAttempt = 0;
  code = next;
  room = data;
  lastRead = data?.now || 0;
  timeOffset = data ? data.now - Date.now() : 0;
  selectedId = '';
  savePreferences();
  connection(code ? '已同步' : '演示模式', code ? 'ready' : 'demo');
  renderRoom();
  if (code) renderSharing('点击「开始共享」授权并上传本机位置。');
  map.setView(code ? [20, 0] : demoCenter, code ? 2 : 13);
  fitOnRead = Boolean(code && !devices().length);
  fit();
  dialog.close();
  if (code) el('space-button').focus();
}

async function submit(event, action) {
  event.preventDefault();
  const inputs = [...el('join-form').elements, ...el('create-form').elements];
  inputs.forEach(input => { input.disabled = true; });
  el('dialog-message').textContent = '正在连接…';
  try {
    const next = await action();
    const data = await call('/api/state', { key: next });
    switchRoom(next, data);
  } catch (error) {
    el('dialog-message').textContent = error.message;
  } finally {
    inputs.forEach(input => { input.disabled = false; });
  }
}

el('join-form').addEventListener('submit', event => submit(event, () => {
  const value = el('join-code').value.trim().toLowerCase();
  if (!roomCodePattern.test(value)) throw new Error('请输入完整的邀请代码。');
  return value;
}));
el('create-form').addEventListener('submit', event => submit(event, async () => {
  const { code: created } = await call('/api/rooms', {
    method: 'POST', key: '', body: { name: el('create-name').value.trim() },
  });
  return created;
}));
el('leave-room').addEventListener('click', () => switchRoom(''));
el('track-button').addEventListener('click', () => {
  showTracks = !showTracks;
  el('track-button').setAttribute('aria-pressed', showTracks);
  renderMap();
});
el('fit-button').addEventListener('click', () => {
  selectedId = '';
  renderDevices();
  renderMap();
  fit();
});

function activeChanged() {
  if (!foreground()) {
    stopSampling();
    readRequest?.abort();
    readRequest = null;
    if (sharing) renderSharing('挂起时保留最后一次上传的位置。');
    return;
  }
  refresh();
  if (sharing) {
    renderSharing('共享已启用 · 前台每分钟更新');
    sample();
  }
}

document.addEventListener('visibilitychange', activeChanged);
document.addEventListener('position-sync-foreground', activeChanged);
window.addEventListener('online', activeChanged);
setInterval(refresh, 15_000);
setInterval(sample, 1_000);
renderRoom();
if (!code) fit();
if (code) {
  map.setView([20, 0], 2);
  connection('正在连接', 'demo');
  renderSharing('点击「开始共享」授权并上传本机位置。');
  activeChanged();
}

