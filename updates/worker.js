import { DurableObject } from 'cloudflare:workers';
import { PUBLISH_BODY_LIMIT, UpdatesHubLogic } from './hub.js';
import { readLimitedBytes } from './verify.js';

export class UpdatesHub extends DurableObject {
  /**
   * @param {any} ctx
   * @param {{ GITHUB_TOKEN?: string }} env
   */
  constructor(ctx, env) {
    super(ctx, env);
    // 休眠态边缘自动响应文本 ping -> pong，0 计算时长唤醒
    const PairCtor = /** @type {{ WebSocketRequestResponsePair: new (req: string, res: string) => any }} */ (
      /** @type {unknown} */ (globalThis)
    ).WebSocketRequestResponsePair;
    this.ctx.setWebSocketAutoResponse(new PairCtor('ping', 'pong'));
    this.logic = new UpdatesHubLogic(ctx, env);
  }

  /** @param {Request} request */
  fetch(request) {
    return this.logic.fetch(request);
  }

  /**
   * @param {WebSocket} ws
   * @param {string | ArrayBuffer} message
   */
  webSocketMessage(ws, message) {
    this.logic.webSocketMessage(ws, message);
  }

  /**
   * @param {WebSocket} ws
   * @param {number} code
   * @param {string} reason
   */
  webSocketClose(ws, code, reason) {
    this.logic.webSocketClose(ws, code, reason);
  }

  /** @param {WebSocket} ws */
  webSocketError(ws) {
    this.logic.webSocketError(ws);
  }
}

export default {
  /**
   * 在无状态边缘层前置拦截无效方法、非 WebSocket 升级与超大 POST 请求体，防止无谓唤醒或冲击单例 Durable Object。
   *
   * @param {Request} request
   * @param {{ UPDATES_HUB: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } } }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const baseHeaders = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };

    if (url.pathname === '/updates/live') {
      if (request.method !== 'GET') {
        return new Response('Use GET.', {
          status: 405,
          headers: { Allow: 'GET', ...baseHeaders },
        });
      }
      const upgrade = request.headers.get('upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', {
          status: 426,
          headers: { Upgrade: 'websocket', ...baseHeaders },
        });
      }
      const id = env.UPDATES_HUB.idFromName('desktop-stable');
      return env.UPDATES_HUB.get(id).fetch(request);
    }

    if (url.pathname === '/updates/latest') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Use GET or HEAD.', {
          status: 405,
          headers: { Allow: 'GET, HEAD', ...baseHeaders },
        });
      }
      const id = env.UPDATES_HUB.idFromName('desktop-stable');
      return env.UPDATES_HUB.get(id).fetch(request);
    }

    if (url.pathname === '/updates/publish') {
      if (request.method !== 'POST') {
        return new Response('Use POST.', {
          status: 405,
          headers: { Allow: 'POST', ...baseHeaders },
        });
      }
      let bodyBytes;
      try {
        bodyBytes = await readLimitedBytes(request, PUBLISH_BODY_LIMIT);
      } catch {
        return Response.json(
          { error: 'Request body too large.' },
          { status: 413, headers: baseHeaders },
        );
      }
      const forwarded = new Request(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyBytes.byteLength > 0 ? bodyBytes : null,
      });
      const id = env.UPDATES_HUB.idFromName('desktop-stable');
      return env.UPDATES_HUB.get(id).fetch(forwarded);
    }

    return new Response('Not Found', {
      status: 404,
      headers: baseHeaders,
    });
  },
};
