/**
 * Whether people may sign in with a password.
 *
 * On unless the operator says otherwise, and it can be switched off only where
 * single sign-on is there to replace it. It is a variable and not a setting so
 * that whoever runs the server can switch it back on when the provider is down
 * and nobody can get in to change a setting.
 */
export function passwordSignInAllowed(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.PASSWORD_SIGN_IN?.trim().toLowerCase() ?? '';
  if (value === '' || value === 'on' || value === 'true') return true;
  if (value !== 'off' && value !== 'false') throw new Error('Environment variable PASSWORD_SIGN_IN must be on or off');
  if (!env.OIDC_ISSUER?.trim()) {
    throw new Error('PASSWORD_SIGN_IN=off needs single sign-on (OIDC_ISSUER), or nobody could sign in');
  }
  return false;
}
