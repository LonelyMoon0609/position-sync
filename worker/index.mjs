import { api, prune } from './api.mjs';
import { headers } from './headers.mjs';
import { assets } from './assets.mjs';

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        if (!env.DB) return Response.json({ error: '位置数据库未连接。' }, { status: 503 });
        const response = await api(request, env.DB);
        if (response.ok && (request.method === 'PUT' || url.pathname === '/api/state')) {
          context.waitUntil(prune(env.DB).catch(error => console.error(error.message)));
        }
        return response;
      }
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
      const asset = assets[url.pathname];
      if (!Object.hasOwn(assets, url.pathname)) return new Response('Not found', { status: 404 });
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(asset[1]), c => c.charCodeAt(0)), {
        headers: { ...headers, 'Content-Type': asset[0], 'Cache-Control': 'no-cache' },
      });
    } catch (error) {
      console.error(error.message);
      return Response.json({ error: '位置服务暂时不可用。' }, { status: 500 });
    }
  },
};

