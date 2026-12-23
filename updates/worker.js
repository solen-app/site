import { DurableObject } from 'cloudflare:workers';
import { UpdatesHubLogic } from './hub.js';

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
   * @param {Request} request
   * @param {{ UPDATES_HUB: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } } }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      url.pathname !== '/updates/live' &&
      url.pathname !== '/updates/latest' &&
      url.pathname !== '/updates/publish'
    ) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const id = env.UPDATES_HUB.idFromName('desktop-stable');
    const stub = env.UPDATES_HUB.get(id);
    return stub.fetch(request);
  },
};
