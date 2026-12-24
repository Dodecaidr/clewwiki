import { toNextJsHandler } from 'better-auth/next-js';

import { auth } from '@/lib/auth';
import { oidcRedirectPath } from '@/lib/oidc';

const library = toNextJsHandler(auth);

/**
 * The one address of the library that a browser visits: where the identity
 * provider sends somebody back. Everything else it offers is called on the
 * server, behind this application's own limits and audit log, so the rest stays
 * shut, including whatever a later version of the library adds.
 */
function only(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> =>
    new URL(request.url).pathname === oidcRedirectPath() ? handler(request) : new Response(null, { status: 404 });
}

export const GET = only(library.GET);
export const POST = only(library.POST);
