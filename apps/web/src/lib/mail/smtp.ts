import 'server-only';

import { randomUUID } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

import { isPlainAddress } from './settings';
import type { MailSettings } from './settings';

/**
 * Sends one plain-text message through the operator's mail server.
 *
 * Enough of SMTP for that and no more: one recipient, one text part, TLS from
 * the first byte or through STARTTLS, and a password only ever after TLS. The
 * certificate is checked against the configured host name.
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export class MailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailError';
  }
}

const TIMEOUT_MS = 15_000;
const MAX_REPLY = 64 * 1024;

interface Reply {
  code: number;
  lines: string[];
}

/** One conversation: a command goes out, a whole reply comes back. */
class Conversation {
  private buffer = '';
  private waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;

  constructor(private socket: net.Socket) {
    this.listen();
  }

  private listen(): void {
    this.socket.setEncoding('utf8');
    this.socket.setTimeout(TIMEOUT_MS, () => this.fail(new MailError('The mail server did not answer in time')));
    this.socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      if (this.buffer.length > MAX_REPLY) this.fail(new MailError('The mail server sent an endless reply'));
      this.deliver();
    });
    this.socket.on('error', (error) => this.fail(error));
    this.socket.on('close', () => this.fail(new MailError('The mail server closed the connection')));
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.socket.destroy();
    this.waiting?.reject(this.failure);
    this.waiting = null;
  }

  private deliver(): void {
    if (!this.waiting) return;
    const whole = /^((?:\d{3}-[^\n]*\n)*\d{3}(?: [^\n]*)?\r?\n)/.exec(this.buffer)?.[1];
    if (whole === undefined) return;
    this.buffer = this.buffer.slice(whole.length);
    const lines = whole.split(/\r?\n/).filter((line) => line !== '');
    const { resolve } = this.waiting;
    this.waiting = null;
    resolve({ code: Number(lines[0]?.slice(0, 3)), lines: lines.map((line) => line.slice(4)) });
  }

  reply(): Promise<Reply> {
    return new Promise((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        return;
      }
      this.waiting = { resolve, reject };
      this.deliver();
    });
  }

  /** `label` is what an error calls the command: the command itself may hold a password. */
  async send(command: string, expected: number, label = command.split(' ')[0]): Promise<Reply> {
    this.socket.write(`${command}\r\n`);
    return this.expect(expected, label);
  }

  async expect(code: number, label = 'greeting'): Promise<Reply> {
    const reply = await this.reply();
    if (reply.code !== code) {
      throw new MailError(`The mail server refused ${label}: ${reply.code} ${reply.lines.join(' ').slice(0, 300)}`);
    }
    return reply;
  }

  /** Continues over TLS. Whatever was received in the clear is dropped, so it cannot pass for an encrypted reply. */
  async secure(options: tls.ConnectionOptions): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners();
    plain.setTimeout(0);
    this.buffer = '';
    const secured = tls.connect({ ...options, socket: plain });
    this.socket = secured;
    await handshake(secured);
    this.listen();
  }

  end(): void {
    this.socket.removeAllListeners();
    this.socket.on('error', () => undefined);
    this.socket.end();
    this.socket.destroySoon();
  }
}

function handshake(socket: net.Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const event = socket instanceof tls.TLSSocket ? 'secureConnect' : 'connect';
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new MailError('The mail server could not be reached in time'));
    }, TIMEOUT_MS);
    socket.once(event, () => {
      clearTimeout(timer);
      socket.removeAllListeners('error');
      resolve();
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** A header value in any language, in pieces no longer than the format allows. */
export function encodeHeader(value: string): string {
  const flat = value.replace(/[\r\n\t]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(flat)) return flat;
  const words: string[] = [];
  let piece = '';
  for (const character of flat) {
    if (Buffer.byteLength(piece + character) > 42) {
      words.push(piece);
      piece = '';
    }
    piece += character;
  }
  if (piece !== '') words.push(piece);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString('base64')}?=`).join('\r\n ');
}

export function composeMessage(settings: MailSettings, message: MailMessage, now: Date = new Date()): string {
  const domain = settings.fromAddress.slice(settings.fromAddress.lastIndexOf('@') + 1);
  const name = /^[\x20-\x7e]*$/.test(settings.fromName)
    ? `"${settings.fromName.replace(/["\\]/g, '')}"`
    : encodeHeader(settings.fromName);
  const body = Buffer.from(message.text.replace(/\r?\n/g, '\r\n')).toString('base64');
  return [
    `From: ${name} <${settings.fromAddress}>`,
    `To: <${message.to}>`,
    `Subject: ${encodeHeader(message.subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    // Keeps an out-of-office reply from answering a machine.
    'Auto-Submitted: auto-generated',
    '',
    ...(body.match(/.{1,76}/g) ?? ['']),
  ].join('\r\n');
}

export async function sendMail(
  settings: MailSettings,
  message: MailMessage,
  /** Extra certificate authorities. Tests only. */
  trust: Pick<tls.ConnectionOptions, 'ca'> = {},
): Promise<void> {
  if (!isPlainAddress(message.to)) throw new MailError('The recipient address cannot be used with this mail server');
  const { host, port } = settings;
  const secure: tls.ConnectionOptions = { host, ...(net.isIP(host) === 0 ? { servername: host } : {}), ...trust };

  const socket = settings.tls === 'implicit' ? tls.connect({ ...secure, port }) : net.connect({ host, port });
  await handshake(socket);
  const talk = new Conversation(socket);
  try {
    const hello = `EHLO ${settings.fromAddress.slice(settings.fromAddress.lastIndexOf('@') + 1)}`;
    await talk.expect(220);
    let offers = (await talk.send(hello, 250)).lines;
    if (settings.tls === 'starttls') {
      if (!offers.some((line) => line.toUpperCase() === 'STARTTLS')) {
        throw new MailError('The mail server does not offer STARTTLS; set SMTP_TLS to implicit or none');
      }
      await talk.send('STARTTLS', 220);
      await talk.secure(secure);
      offers = (await talk.send(hello, 250)).lines;
    }
    if (settings.login) {
      const { user, password } = settings.login;
      const methods = offers.find((line) => /^AUTH[ =]/i.test(line))?.toUpperCase().split(/[ =]/) ?? [];
      const base64 = (value: string) => Buffer.from(value).toString('base64');
      if (methods.includes('PLAIN') || !methods.includes('LOGIN')) {
        await talk.send(`AUTH PLAIN ${base64(`\0${user}\0${password}`)}`, 235, 'the login');
      } else {
        await talk.send('AUTH LOGIN', 334, 'the login');
        await talk.send(base64(user), 334, 'the login');
        await talk.send(base64(password), 235, 'the login');
      }
    }
    await talk.send(`MAIL FROM:<${settings.fromAddress}>`, 250, 'the sender');
    await talk.send(`RCPT TO:<${message.to}>`, 250, 'the recipient');
    await talk.send('DATA', 354);
    // No line of the message can begin with a dot: headers do not, and the body is base64.
    await talk.send(`${composeMessage(settings, message)}\r\n.`, 250, 'the message');
    await talk.send('QUIT', 221).catch(() => undefined);
  } finally {
    talk.end();
  }
}
