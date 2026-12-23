import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MailSettingsError, readMailSettings } from '@/lib/mail/settings';
import type { MailSettings } from '@/lib/mail/settings';
import { composeMessage, encodeHeader, sendMail } from '@/lib/mail/smtp';

describe('mail settings', () => {
  const base = { SMTP_HOST: 'mail.example.com', SMTP_FROM: 'Team wiki <wiki@example.com>' };

  it('is off until a host is named', () => {
    expect(readMailSettings({})).toBeNull();
    expect(readMailSettings({ SMTP_HOST: ' ' })).toBeNull();
  });

  it('reads a usual configuration', () => {
    expect(readMailSettings({ ...base, SMTP_USER: 'u', SMTP_PASSWORD: ' p ' })).toEqual({
      host: 'mail.example.com',
      port: 587,
      tls: 'starttls',
      fromAddress: 'wiki@example.com',
      fromName: 'Team wiki',
      login: { user: 'u', password: ' p ' },
    });
    expect(readMailSettings({ ...base, SMTP_PORT: '465' })?.tls).toBe('implicit');
    expect(readMailSettings({ ...base, SMTP_FROM: 'wiki@example.com' })?.fromName).toBe('clewwiki');
  });

  it('refuses half of one, and a password in the clear', () => {
    for (const wrong of [
      { SMTP_FROM: '' },
      { SMTP_FROM: 'x@example.com>\r\nRCPT TO:<y@example.com' },
      { SMTP_PORT: 'smtp' },
      { SMTP_TLS: 'yes' },
      { SMTP_USER: 'u' },
      { SMTP_USER: 'u', SMTP_PASSWORD: 'p', SMTP_TLS: 'none' },
    ]) {
      expect(() => readMailSettings({ ...base, ...wrong }), JSON.stringify(wrong)).toThrow(MailSettingsError);
    }
  });
});

describe('sending', () => {
  let folder = '';
  let key = '';
  let cert = '';
  const open: net.Server[] = [];

  beforeAll(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'clewwiki-mail-'));
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', path.join(folder, 'key.pem'), '-out', path.join(folder, 'cert.pem')],
      { stdio: 'ignore' },
    );
    key = readFileSync(path.join(folder, 'key.pem'), 'utf8');
    cert = readFileSync(path.join(folder, 'cert.pem'), 'utf8');
  });
  afterAll(() => {
    for (const server of open) server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  /** A mail server that remembers what it was told, and whether it was told over TLS. */
  async function server(options: { starttls?: boolean; implicit?: boolean; refuse?: string; inject?: boolean }) {
    const heard: Array<{ line: string; secure: boolean }> = [];
    const talk = (socket: net.Socket, secure: boolean): void => {
      let data = false;
      let buffer = '';
      const say = (text: string) => socket.write(`${text}\r\n`);
      socket.on('error', () => undefined);
      socket.on('data', (chunk) => {
        buffer += chunk.toString();
        let at = buffer.indexOf('\r\n');
        while (at !== -1) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 2);
          at = buffer.indexOf('\r\n');
          heard.push({ line, secure });
          if (data) {
            if (line === '.') {
              data = false;
              say('250 kept');
            }
            continue;
          }
          const verb = line.split(' ')[0]!.toUpperCase();
          if (options.refuse === verb) say('550 not here');
          else if (verb === 'EHLO') say(`250-hello\r\n${!secure && options.starttls ? '250-STARTTLS\r\n' : ''}250 AUTH LOGIN PLAIN`);
          else if (verb === 'STARTTLS') {
            socket.removeAllListeners('data');
            socket.write(options.inject ? '220 go\r\n250 injected\r\n' : '220 go\r\n');
            const secured = new tls.TLSSocket(socket, { isServer: true, key, cert });
            talk(secured, true);
            return;
          } else if (verb === 'AUTH') say('235 welcome');
          else if (verb === 'DATA') {
            data = true;
            say('354 go on');
          } else if (verb === 'QUIT') {
            say('221 bye');
            socket.end();
          } else say('250 ok');
        }
      });
    };
    const greet = (socket: net.Socket, secure: boolean) => {
      socket.write('220 test\r\n');
      talk(socket, secure);
    };
    const listener = options.implicit
      ? tls.createServer({ key, cert }, (socket) => greet(socket, true))
      : net.createServer((socket) => greet(socket, false));
    listener.on('tlsClientError', () => undefined);
    open.push(listener);
    await new Promise<void>((resolve) => listener.listen(0, 'localhost', resolve));
    return { heard, port: (listener.address() as net.AddressInfo).port };
  }

  const settings = (port: number, more: Partial<MailSettings> = {}): MailSettings => ({
    host: 'localhost',
    port,
    tls: 'starttls',
    fromAddress: 'wiki@example.com',
    fromName: 'clewwiki',
    login: { user: 'user', password: 'secret' },
    ...more,
  });
  const message = { to: 'ada@example.com', subject: 'Новый пароль', text: 'Привет.\n.\nhttps://wiki.example.com/reset/x' };

  it('goes over to TLS before it says anything that matters', async () => {
    const { heard, port } = await server({ starttls: true });
    await sendMail(settings(port), message, { ca: cert });
    expect(heard.filter((entry) => !entry.secure).map((entry) => entry.line)).toEqual(['EHLO example.com', 'STARTTLS']);
    const said = heard.filter((entry) => entry.secure).map((entry) => entry.line);
    expect(said).toContain(`AUTH PLAIN ${Buffer.from('\0user\0secret').toString('base64')}`);
    expect(said).toContain('RCPT TO:<ada@example.com>');
    const text = said.slice(said.indexOf('DATA') + 1);
    expect(Buffer.from(text.slice(text.indexOf('') + 1, text.indexOf('.')).join(''), 'base64').toString()).toBe(
      'Привет.\r\n.\r\nhttps://wiki.example.com/reset/x',
    );
  });

  it('speaks TLS from the first byte when told to', async () => {
    const { heard, port } = await server({ implicit: true });
    await sendMail(settings(port, { tls: 'implicit' }), message, { ca: cert });
    expect(heard.every((entry) => entry.secure)).toBe(true);
    expect(heard.some((entry) => entry.line === '.')).toBe(true);
  });

  it('gives no password to a server it cannot verify, or one that will not encrypt', async () => {
    const stranger = await server({ starttls: true });
    await expect(sendMail(settings(stranger.port), message)).rejects.toThrow();
    const plain = await server({});
    await expect(sendMail(settings(plain.port), message)).rejects.toThrow(/STARTTLS/);
    expect([...stranger.heard, ...plain.heard].some((entry) => entry.line.startsWith('AUTH'))).toBe(false);
  });

  it('does not take what came before TLS for an answer after it', async () => {
    const { heard, port } = await server({ starttls: true, inject: true });
    await sendMail(settings(port), message, { ca: cert }).catch(() => undefined);
    // Had the injected line been believed, the login would have gone out before the second greeting was answered.
    const said = heard.filter((entry) => entry.secure).map((entry) => entry.line.split(' ')[0]);
    if (said.length > 0) expect(said.slice(0, 2)).toEqual(['EHLO', 'AUTH']);
  });

  it('says what was refused, without the password', async () => {
    const { port } = await server({ starttls: true, refuse: 'AUTH' });
    const error = await sendMail(settings(port), message, { ca: cert }).catch((reason: Error) => reason);
    expect(String(error)).toMatch(/refused the login: 550/);
    expect(String(error)).not.toContain(Buffer.from('\0user\0secret').toString('base64'));
  });

  it('refuses an address that would say more than an address', async () => {
    await expect(sendMail(settings(1), { ...message, to: 'a@example.com>\r\nRCPT TO:<b@example.com' })).rejects.toThrow(/recipient/);
  });

  it('writes headers any mail program can read', () => {
    const long = 'Очень длинная тема письма, которая не помещается в одно закодированное слово';
    const decoded = encodeHeader(long)
      .split('\r\n ')
      .map((word) => {
        expect(word.length).toBeLessThanOrEqual(75);
        return Buffer.from(/^=\?UTF-8\?B\?(.+)\?=$/.exec(word)![1]!, 'base64').toString();
      })
      .join('');
    expect(decoded).toBe(long);
    expect(encodeHeader('one\r\nBcc: x@example.com')).toBe('one Bcc: x@example.com');
    const raw = composeMessage(settings(1), message, new Date('2026-12-01T10:00:00Z'));
    expect(raw).toContain('Date: Tue, 01 Dec 2026 10:00:00 +0000');
    expect(raw.split('\r\n').every((line) => line.length <= 78)).toBe(true);
  });
});
