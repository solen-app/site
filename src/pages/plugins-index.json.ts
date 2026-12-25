import pluginsIndex from '../data/plugins-index.json';

export function GET() {
  return Response.json(pluginsIndex);
}
