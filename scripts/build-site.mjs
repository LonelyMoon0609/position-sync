import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const assets = {};
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png',
};

async function addAssets(directory, prefix = '/') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await addAssets(path, prefix + entry.name + '/');
      continue;
    }
    const type = types[extname(entry.name)];
    if (!type) continue;
    const route = prefix === '/' && entry.name === 'index.html' ? '/' : prefix + entry.name;
    assets[route] = [type, (await readFile(path)).toString('base64')];
  }
}

await addAssets('web');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
const read = file => readFile(file, 'utf8');
const source = (await read('worker/index.mjs')).replace(/^import .*;\r?\n/gm, '');
const worker = [await read('api.mjs'), await read('headers.mjs'),
  'const assets = ' + JSON.stringify(assets) + ';', source].join('\n');
await writeFile('dist/server/index.js', worker);
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
