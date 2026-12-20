import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './mail.controller';

// Email: the user's own mailbox over IMAP/SMTP (works with Outlook/Exchange when the bank allows IMAP and SMTP).
// The module is off until the Super Admin switches it on for the bank, after the bank's IT agrees.
// Mailbox passwords are encrypted; only the owner reads their mail. Assistants write drafts for the person they assist.
export const mailRouter = Router();
mailRouter.use(requireAuth, requirePasswordChanged, requireModule('email'), requirePermission('email.use'));
mailRouter.get('/account', ctrl.getAccount);
/** Connect: both IMAP and SMTP are tried before anything is saved. */
mailRouter.put('/account', ctrl.setAccount);
mailRouter.delete('/account', ctrl.removeAccount);
/** List from the header cache; refresh=1 first fetches the newest 50 from the server. */
mailRouter.get('/messages', ctrl.listMessages);
mailRouter.get('/messages/:id', ctrl.getMessage);
/** A five-minute link to open one attachment in the browser or phone viewer. */
mailRouter.post('/messages/:id/attachments/:index/link', ctrl.messagesAttachmentsLink);
mailRouter.get('/drafts', ctrl.getDrafts);
mailRouter.post('/drafts', ctrl.drafts);
mailRouter.patch('/drafts/:id', ctrl.updateDrafts);
/** Assistant: send the draft to the mailbox owner for review. */
mailRouter.post('/drafts/:id/submit', ctrl.draftsSubmit);
/** Owner only: send over SMTP and save to Sent. */
mailRouter.post('/drafts/:id/send', ctrl.draftsSend);
mailRouter.delete('/drafts/:id', ctrl.removeDrafts);
