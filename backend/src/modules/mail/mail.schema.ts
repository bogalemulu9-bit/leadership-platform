// Model: validation rules for data coming into mail.
import { z } from 'zod';
import { uuid } from '../../lib/validate';

export const addr = z.string().trim().toLowerCase().email('One of the addresses is not valid');

export const draftFields = {
  to: z.array(addr).max(50),
  cc: z.array(addr).max(50),
  bcc: z.array(addr).max(50),
  subject: z.string().max(300),
  body: z.string().max(100_000),
  attachmentIds: z.array(uuid).max(10),
};

// ---------------- Account ----------------

export const accountSchema = z.object({
  emailAddress: z.string().trim().toLowerCase().email('Enter your email address'),
  displayName: z.string().trim().max(120).nullable().optional(),
  password: z.string().min(1, 'Enter the mailbox password').max(500),
  username: z.string().trim().max(200).optional(),
  imapHost: z.string().trim().min(3, 'Enter the IMAP server').max(200),
  imapPort: z.number().int().min(1).max(65535).default(993),
  imapSecure: z.boolean().default(true),
  smtpHost: z.string().trim().min(3, 'Enter the SMTP server').max(200),
  smtpPort: z.number().int().min(1).max(65535).default(587),
  smtpSecure: z.boolean().default(false),
  allowSelfSigned: z.boolean().default(false),
});

// ---------------- Writing ----------------

export const draftSchema = z.object({
  accountId: uuid.optional(),
  to: draftFields.to.default([]),
  cc: draftFields.cc.default([]),
  bcc: draftFields.bcc.default([]),
  subject: draftFields.subject.default(''),
  body: draftFields.body.default(''),
  attachmentIds: draftFields.attachmentIds.default([]),
  inReplyTo: z.string().max(300).nullable().optional(),
});

/** Edits change only the fields sent (no defaults, so recipients are never cleared by accident). */
export const draftPatchSchema = z.object(draftFields).partial();
