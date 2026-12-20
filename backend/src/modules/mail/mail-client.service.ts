import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { AppError } from '../../lib/errors';
import { decryptJson } from '../../lib/secrets';

export interface MailSettings {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  username: string;
  allowSelfSigned?: boolean;
  sentFolder?: string | null;
}

/** A mailbox password (IMAP/SMTP), or a Microsoft 365 access token (OAuth, XOAUTH2). */
export type MailCred = string | { accessToken: string };
const imapAuth = (s: MailSettings, c: MailCred) => (typeof c === 'string' ? { user: s.username, pass: c } : { user: s.username, accessToken: c.accessToken });
const smtpAuth = (s: MailSettings, c: MailCred) =>
  typeof c === 'string' ? { user: s.username, pass: c } : { type: 'OAuth2' as const, user: s.username, accessToken: c.accessToken };

/** Password mailboxes only. Use mailAccess() (mail.auth.ts), which also handles Microsoft 365. */
export const accountSecrets = (a: any) => ({
  settings: a.settings as MailSettings,
  password: decryptJson<{ password: string }>(a.credentialsEnc).password as MailCred,
});

/** Open an IMAP session, run fn, always log out. Mail-server errors become a clear message. */
export async function withImap<T>(s: MailSettings, password: MailCred, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const c = new ImapFlow({
    host: s.imapHost,
    port: s.imapPort,
    secure: s.imapSecure,
    auth: imapAuth(s, password),
    logger: false,
    tls: { rejectUnauthorized: !s.allowSelfSigned },
    disableAutoIdle: true,
    socketTimeout: 30_000,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  } as any);
  c.on('error', () => null);
  try {
    await c.connect();
  } catch (e: any) {
    const why = e?.authenticationFailed
      ? typeof password === 'string'
        ? 'the username or password was not accepted'
        : 'Microsoft did not accept the sign-in; connect the mailbox again'
      : e?.responseText || e?.code || e?.message || 'no answer';
    throw new AppError('VALIDATION_ERROR', `Could not sign in to the mail server (IMAP): ${why}`, { imapHost: 'Check the settings' });
  }
  try {
    return await fn(c);
  } finally {
    await c.logout().catch(() => c.close());
  }
}

export function smtpTransport(s: MailSettings, password: MailCred) {
  return nodemailer.createTransport({
    host: s.smtpHost,
    port: s.smtpPort,
    secure: s.smtpSecure,
    auth: smtpAuth(s, password) as any,
    tls: { rejectUnauthorized: !s.allowSelfSigned },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
}

export async function verifySmtp(s: MailSettings, password: MailCred) {
  try {
    await smtpTransport(s, password).verify();
  } catch (e: any) {
    throw new AppError('VALIDATION_ERROR', `Could not sign in to the mail server (SMTP): ${e?.response || e?.message || 'no answer'}`, {
      smtpHost: 'Check the settings',
    });
  }
}

/** The Sent folder, so mail sent from the app also shows in Outlook. */
export async function findSentFolder(c: ImapFlow): Promise<string | null> {
  const list = await c.list();
  const byUse = list.find((b: any) => b.specialUse === '\\Sent');
  if (byUse) return byUse.path;
  const byName = list.find((b: any) => /^(sent|sent items|sent messages|sent mail)$/i.test(b.name));
  return byName?.path ?? null;
}

function hasAttachment(node: any): boolean {
  if (!node) return false;
  if (node.disposition === 'attachment' || (node.dispositionParameters?.filename && node.disposition !== 'inline')) return true;
  return (node.childNodes ?? []).some(hasAttachment);
}

export interface Header {
  uid: number;
  messageId: string | null;
  fromAddr: string | null;
  fromName: string | null;
  to: string[];
  cc: string[];
  subject: string | null;
  receivedAt: Date;
  isRead: boolean;
  hasAttachments: boolean;
}

/** The newest `count` messages of a folder (headers only). */
export async function fetchHeaders(c: ImapFlow, folder: string, count = 50): Promise<Header[]> {
  const lock = await c.getMailboxLock(folder);
  try {
    const exists = (c.mailbox as any)?.exists ?? 0;
    if (!exists) return [];
    const out: Header[] = [];
    for await (const m of c.fetch(`${Math.max(1, exists - count + 1)}:*`, {
      uid: true,
      envelope: true,
      flags: true,
      bodyStructure: true,
      internalDate: true,
    })) {
      const e: any = m.envelope ?? {};
      const addr = (l: any[] | undefined) => (l ?? []).map((a) => a.address).filter(Boolean);
      out.push({
        uid: m.uid,
        messageId: e.messageId ?? null,
        fromAddr: e.from?.[0]?.address ?? null,
        fromName: e.from?.[0]?.name || null,
        to: addr(e.to),
        cc: addr(e.cc),
        subject: e.subject ?? null,
        receivedAt: new Date((m.internalDate as any) ?? e.date ?? Date.now()),
        isRead: m.flags?.has('\\Seen') ?? false,
        hasAttachments: hasAttachment(m.bodyStructure),
      });
    }
    return out;
  } finally {
    lock.release();
  }
}

/** Full message, parsed. Marks it read. */
export async function fetchMessage(c: ImapFlow, folder: string, uid: number, markSeen = true) {
  const lock = await c.getMailboxLock(folder);
  try {
    const m = await c.fetchOne(String(uid), { source: true }, { uid: true });
    if (!m || !m.source) return null;
    if (markSeen) await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => null);
    return simpleParser(m.source);
  } finally {
    lock.release();
  }
}

export interface Outgoing {
  from: { name: string | null; address: string };
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  attachments: { filename: string; content: Buffer; contentType: string }[];
  inReplyTo?: string | null;
}

/** Send over SMTP, then save a copy (with Bcc) to the Sent folder over IMAP. */
export async function sendMail(s: MailSettings, password: MailCred, mail: Outgoing) {
  const base = {
    from: mail.from.name ? { name: mail.from.name, address: mail.from.address } : mail.from.address,
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject,
    text: mail.text,
    attachments: mail.attachments,
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: [mail.inReplyTo] } : {}),
  };
  const info = await smtpTransport(s, password).sendMail(base);
  let savedToSent = false;
  try {
    const node: any = new MailComposer({ ...base, messageId: info.messageId }).compile();
    node.keepBcc = true;
    const raw: Buffer = await node.build();
    await withImap(s, password, async (c) => {
      const folder = s.sentFolder || (await findSentFolder(c));
      if (folder) {
        await c.append(folder, raw, ['\\Seen']);
        savedToSent = true;
      }
    });
  } catch {
    /* sending worked; the Sent copy is best effort */
  }
  return { messageId: info.messageId as string, savedToSent };
}
