import { createRuntime } from './runtime.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

const { app } = createRuntime();
export default function handler(
  request: IncomingMessage,
  response: ServerResponse,
) {
  const incoming = new URL(request.url || '/', 'http://localhost');
  const route = incoming.searchParams.get('route');
  if (route === null || route.startsWith('/') || route.includes('..')) {
    response.statusCode = 404;
    response.end();
    return;
  }
  incoming.searchParams.delete('route');
  request.url = '/' + route + incoming.search;
  // Vercel supplies an own `query` property, which would mask Express's parser.
  delete (request as IncomingMessage & { query?: unknown }).query;
  app(request, response);
}
