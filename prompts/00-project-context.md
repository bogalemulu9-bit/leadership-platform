# Project context: Bank Leadership Platform

You are helping on the **Bank Leadership Platform**, a mobile-first app for leaders (first user: the Regional Director, South Region of Awash Bank, with 3 areas and 100 branches). It serves many organisations: banks, government offices, companies. The Super Admin creates organisations from a template and names their structure levels (up to 6) and positions; organisations can have their own positions that use the access of one of 9 standard positions (`role_key`: bank_admin, regional_director, area_manager, area_officer, branch_manager, branch_supervisor, branch_officer, assistant, reception). `reception` is the gate officer: it only registers visitors and sees today's visitor appointments (module `visitors`). Each organisation's admin creates its units and users. In code an organisation is still called a "bank" (`banks` table, `bank_id`); in the app it is shown with the organisation's own words.

Modules: Today, tasks and assignments, appointments and agenda, private notes, Head Office directives, reporting calendar, letters with signature, stamp, memo number, PDF and share links, branch dashboard from a weekly Excel upload, branch visits with checklist, audit findings, key customers, loan watchlist, staff records (private), contacts, broadcasts and VIP SMS (with consent), team chat with Telegram groups, email (IMAP/SMTP or Microsoft 365 sign-in), notifications and Android push, visitors and reception (gate, queue, appointment SMS, people-served report), personal contacts with follow-ups, meeting notes shared with chosen colleagues, AI assistant with any service (OpenAI-compatible, Claude, or a model on the own server; several in order), "Ask about my work" through fixed read-only questions run with the user's own access, translation, employees with leave (direct manager or manager then HR) and attendance (phone, phone at the office, supervisor, or machine import), performance management (each organisation's own KPIs, KPIs and weights per position, targets, monthly results, results plus behaviour, evaluations), projects (team, milestones, budget, health, updates and project tasks), approvals (request types with steps per organisation, amount thresholds, approve, send back or reject, attachments), budget and expenses (yearly budget per office and category, expenses approved through Approvals, roll-up from branch to region, warnings, Excel), assets (register per office, holder, condition, service intervals, faults as Repair requests, history, Excel), Super Admin controls (module names and descriptions per organisation; add, change, switch off and delete for every list), document library (kinds, versions, readers, read and confirm, sign-off), complaints and incidents (numbers, handler, deadlines, confidential categories, escalation, customer SMS, report), knowledge base (topics, answers, guides, lessons, review, search, helpful), English and Amharic, Gregorian and Ethiopian calendars, offline work, pilot tools.

## Stack

- `backend/`: Node.js 22, Express 5, TypeScript, Knex + PostgreSQL 16 (row-level security), zod, argon2, JWT. Tests: vitest against a real test database (`npm test`).
- `frontend/`: Expo (React Native + web), React Navigation, TanStack Query. Check with `npm run check`.
- `shared/`: roles and permissions, Ethiopian calendar, helpers used by both.
- `database/`: schema and table guide (`database/README.md`).

## Structure (MVC) — follow it exactly

Backend feature folder `backend/src/modules/<feature>/`:
- `<feature>.routes.ts`: URLs, sign-in/permission/module middleware, `ctrl.<handler>`. No logic.
- `<feature>.controller.ts`: one function per request: `parse(schema, input)` → `model.<fn>(req.ctx!, …)` → `res.json({ data })`. No database calls.
- `<feature>.schema.ts`: zod rules for input.
- `<feature>.model.ts`: all database work, each function wrapped in `withCtx(ctx, async (trx) => …)`.
- `<feature>.view.ts`: DTOs, HTML pages, PDF/Excel output.

Frontend `frontend/src/`: `models/` (api client, types), `views/` (screens), `components/` (UI kit: use `Screen`, `Field`, `Button`, `Row`, `Section`, `MoreDetails`…), `controllers/` (auth/session), `services/` (push, offline), `i18n/` (Amharic).

Details: `docs/ARCHITECTURE.md`.

## Rules — never break these

1. Every bank table has `bank_id` with row-level security; always query through `withCtx` with the request's context.
2. Private records (notes, staff records, personal appointments, private tasks, mail) are visible only to their owner, admins included. Staff records are never audit-logged in detail and never sent to AI.
3. Never store customer account numbers; refuse inputs that look like them.
4. Secrets are encrypted (`encryptJson`) and never returned (show `••••1234`).
5. Forms: only truly required fields are mandatory; everything else under "More details". Mobile first.
6. All user-facing text in plain English; add Amharic to `frontend/src/i18n/am.json`.
7. Write or update tests; `npm test` and `npm run check` must pass.
8. Do not bypass the bank's security policies (email access, VIP SMS consent, PIN for signing).

Answer in short steps. Show the files you change. Do not invent APIs: read the existing code first, and copy the style of the nearest similar feature.


## Standing rule: the Super Admin controls every module per organisation

The owner's requirement for every module, present and future: the Super Admin can manage it **per organisation**, based on that organisation's request.

- **Module name and description**: `PUT /platform/banks/:id/modules/:key/text` (already works for every module key, including new ones).
- **Every list a module has** (types, categories, kinds, KPIs…): add, change (name **and description**), switch off, and **delete**. Use `archived_at` and `removeItem()` from `backend/src/lib/listItems.ts`: delete when unused, archive when in use. Filter `archived_at IS NULL` everywhere the list is read, and make name-unique indexes partial (`WHERE archived_at IS NULL`).
- **Every rule** a module has (who may do what, whether approval is needed, warning levels…): a settings row per organisation with defaults.
- Endpoints for the Super Admin under `/platform/banks/:id/<module>/…` (using `inOrg(req)`), and the same for the organisation admin under `/<module>/setup/…`; one setup screen used by both (`route.params.bankId` decides the path), linked from the organisation page (`BankDetail`) and from Settings.
- A test for each module that the Super Admin can set its lists and rules for one organisation without changing another.
