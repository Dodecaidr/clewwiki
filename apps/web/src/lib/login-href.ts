import 'server-only';

import { headers } from 'next/headers';

import { REQUEST_PATH_HEADER, loginHrefFor } from './login-return';

/** The sign-in page, remembering the page being asked for now. */
export async function loginHref(): Promise<string> {
  return loginHrefFor((await headers()).get(REQUEST_PATH_HEADER));
}
