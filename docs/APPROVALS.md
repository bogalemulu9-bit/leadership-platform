# Approvals

Any request that needs a yes from someone above: a purchase, an expense claim, travel, training, a document to sign off, or a general request.

## For everyone

1. **More → Approvals → New request.** Choose the kind of request and say what you ask for. Requests with money need the amount. Details and files are under "Details and attachments".
2. Before you send, the form shows **who it goes to**, in order (for example: Area Manager → Regional Director).
3. You get a notification at each step, and when it is approved, rejected or sent back.
4. **Sent back:** open it, tap **Change and send again**. It starts again from the first approver; the earlier round stays on the request.
5. You can cancel a request until it is decided.

## For approvers

- Requests waiting for you are on **Today** ("To approve") and in **Approvals → To approve**, marked "Your turn".
- **Approve** (a comment is optional), **Send back** (say what to change) or **Reject** (say why).
- Only the one who asked, the approvers and the organisation admin can see a request and its files.

## Setting up (Super Admin or organisation admin)

Super Admin: **Organisations → the organisation → Approval types**. Organisation admin: **Settings → Approval types**.

Each request type has a name, whether it has an amount, and its steps. A step's approver is one of:

| Approver | Who it is |
|---|---|
| Direct manager | The manager on the person's profile, otherwise the head of their office (as in Leave). |
| The manager above | The manager of the one who approved the step before. |
| A position | The nearest person above with that position (e.g. Regional Director); otherwise anyone with it. |
| A named person | One person, e.g. the Finance Manager. |

A step can apply **only from an amount**, e.g. the Regional Director only from 50,000 ETB.

Rules: the one who asks never approves their own request, and a person already in the list is not asked twice. When no approver is found (for example no manager is set), the organisation admin approves.

Every organisation starts with: General request, Purchase request (manager, then the manager above from 50,000 ETB), Expense claim, Travel request, Training request and Document sign-off (manager).

## Privacy

- Comments are not written to the audit log; only who decided what, and when.
- Files are stored as private files and opened through five-minute links, after checking again that the person may see the request.
- The admin can give a waiting step to someone else (e.g. when the approver is on leave); this is recorded in the audit log.

## Later modules

Budget and expenses, and the document library, will send their requests through the same approvals (`source_type` and `source_id` on a request link it to its record).
