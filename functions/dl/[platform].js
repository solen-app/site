import { download } from '../../delivery/download.js';
import release from '../../dist/release.json';

export function onRequest({ request, params }) {
  return download(request, params.platform, release);
}
