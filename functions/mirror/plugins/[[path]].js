import { mirrorPluginAsset } from '../../../delivery/plugin-mirror.js';

/** @param {{ request: Request; waitUntil: (promise: Promise<unknown>) => void }} context */
export async function onRequest({ request, waitUntil }) {
  return mirrorPluginAsset(request, { waitUntil });
}
