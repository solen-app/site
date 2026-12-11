import type { APIRoute } from 'astro';
import release from '../src/data/release.json';
import { download } from './download.js';

export const ALL: APIRoute = ({ request, params }) => download(request, params.platform ?? '', release);
