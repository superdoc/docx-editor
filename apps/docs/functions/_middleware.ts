import { markdownPathFor, prefersMarkdown } from '../lib/agent-markdown';
import { canonicalPath, siteOrigin } from '../lib/site-url';

interface Env {
  ASSETS: { fetch(input: Request | URL | string): Promise<Response> };
}

interface Context {
  request: Request;
  env: Env;
  next(): Promise<Response>;
}

function withAcceptInVary(response: Response): Response {
  const vary = response.headers.get('Vary');
  if (vary?.split(',').some((value) => value.trim().toLowerCase() === 'accept')) return response;
  const headers = new Headers(response.headers);
  headers.set('Vary', vary ? `${vary}, Accept` : 'Accept');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function markdownResponse(request: Request, markdown: Response): Response {
  const headers = new Headers({
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'public, max-age=0, must-revalidate',
    Vary: 'Accept',
    Link: `<${siteOrigin}${canonicalPath(new URL(request.url).pathname)}>; rel="canonical"`,
    'X-Content-Type-Options': 'nosniff',
  });
  return new Response(request.method === 'HEAD' ? null : markdown.body, { status: 200, headers });
}

export async function onRequest(context: Context): Promise<Response> {
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') return context.next();
  const markdownPath = markdownPathFor(new URL(request.url).pathname);
  if (!markdownPath || !prefersMarkdown(request.headers.get('Accept'))) return withAcceptInVary(await context.next());

  const markdown = await context.env.ASSETS.fetch(new URL(markdownPath, request.url));
  if (!markdown.ok) return withAcceptInVary(await context.next());
  return markdownResponse(request, markdown);
}
