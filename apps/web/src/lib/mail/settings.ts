/**
 * Where outgoing mail goes, when the operator set that up. Without it the
 * product works as it always did: links are handed over by people.
 *
 * Nothing is guessed. A half-written configuration is an error at start-up
 * rather than a reset message that silently never arrives.
 */

export type MailTls = 'starttls' | 'implicit' | 'none';

export interface MailSettings {
  host: string;
  port: number;
  tls: MailTls;
  /** The envelope sender, a bare address. */
  fromAddress: string;
  fromName: string;
  login: { user: string; password: string } | null;
}

export class MailSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailSettingsError';
  }
}

/** What may stand between `<` and `>` in the protocol: printable ASCII, one `@`, nothing that ends the command. */
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252}[A-Za-z0-9])?$/;

export function isPlainAddress(value: string): boolean {
  return ADDRESS.test(value);
}

type Env = Record<string, string | undefined>;

export function readMailSettings(env: Env = process.env): MailSettings | null {
  const get = (name: string): string => env[name]?.trim() ?? '';
  const host = get('SMTP_HOST');
  if (host === '') return null;

  const from = get('SMTP_FROM');
  const named = /^(.*?)\s*<([^<>]+)>$/.exec(from);
  const fromAddress = (named?.[2] ?? from).trim();
  if (!isPlainAddress(fromAddress)) {
    throw new MailSettingsError('SMTP_HOST is set, so SMTP_FROM must be an address, such as clewwiki <wiki@example.com>');
  }

  const rawPort = get('SMTP_PORT');
  const port = rawPort === '' ? 587 : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new MailSettingsError('SMTP_PORT must be a port number');

  const tls = get('SMTP_TLS').toLowerCase() || (port === 465 ? 'implicit' : 'starttls');
  if (tls !== 'starttls' && tls !== 'implicit' && tls !== 'none') {
    throw new MailSettingsError('SMTP_TLS must be starttls, implicit or none');
  }

  const user = get('SMTP_USER');
  // Not trimmed: a password is whatever it is.
  const password = env.SMTP_PASSWORD ?? '';
  if ((user === '') !== (password === '')) throw new MailSettingsError('SMTP_USER and SMTP_PASSWORD go together');
  if (user !== '' && tls === 'none') {
    throw new MailSettingsError('SMTP_TLS=none would send SMTP_PASSWORD unencrypted; use starttls or implicit');
  }

  return {
    host,
    port,
    tls,
    fromAddress,
    fromName: (named?.[1] ?? '').replace(/^"|"$/g, '').trim() || 'clewwiki',
    login: user === '' ? null : { user, password },
  };
}

export function mailConfigured(): boolean {
  return readMailSettings() !== null;
}
