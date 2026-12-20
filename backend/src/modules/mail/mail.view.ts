// View: how mail data is shaped for answers (DTOs, pages, documents).

export const accountDto = (a: any) => ({
  id: a.id,
  provider: a.provider,
  emailAddress: a.emailAddress,
  displayName: a.displayName,
  status: a.status,
  lastError: a.lastError,
  lastSyncAt: a.lastSyncAt,
  settings: { ...a.settings },
});

export const draftDto = (d: any) => ({
  id: d.id,
  accountId: d.accountId,
  ownerId: d.ownerId,
  authorId: d.authorId,
  authorName: d.authorName,
  ownerName: d.ownerName,
  fromAddress: d.emailAddress,
  to: d.toAddrs,
  cc: d.ccAddrs,
  bcc: d.bccAddrs,
  subject: d.subject,
  body: d.bodyText,
  attachmentIds: d.attachmentIds,
  inReplyTo: d.inReplyTo,
  status: d.status,
  error: d.error,
  sentAt: d.sentAt,
  updatedAt: d.updatedAt,
});
