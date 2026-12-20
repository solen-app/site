import type { APIRoute } from 'astro';
import { mirrorPluginAsset } from './plugin-mirror.js';

export const ALL: APIRoute = ({ request }) => mirrorPluginAsset(request);
