# How the code is organised

The project follows **Model–View–Controller (MVC)**: each piece of code has one job, so a new developer (or an AI assistant) knows where to look and where to add things.

```
bank-leadership-platform/
├── backend/        Node.js 22 + Express 5 API (TypeScript)        → port 4000
├── frontend/       React Native app (Expo): Android, iPhone and web → port 8081
├── shared/         Code both use: roles and permissions, Ethiopian calendar, phone and date helpers
├── database/       Schema, table guide, local and server database setup, restore
├── deploy/         Server install (install.sh), backups, smoke test, test mail server
├── scripts/        One-command setup on your own PC (Windows and Mac/Linux)
├── prompts/        Ready prompts for building more with an AI assistant
├── docs/           Guides: local setup, architecture, deploy, Android app, Microsoft 365
├── Dockerfile, docker-compose.yml   How the server runs it (database + API + HTTPS)
└── package.json    One workspace: npm commands for everything (see docs/LOCAL-SETUP.md)
```

## Backend: one folder per feature, five files per folder

`backend/src/modules/<feature>/` — for example `tasks/`:

| File | Layer | Its job | It never… |
| --- | --- | --- | --- |
| `tasks.routes.ts` | Routes | Which URL goes to which controller, and who may call it (sign-in, permission, module switched on). | contains logic |
| `tasks.controller.ts` | **Controller** | One function per request: read and validate the input, call the model, send the answer. | talks to the database |
| `tasks.schema.ts` | **Model** (rules) | What valid input looks like (zod): required fields, lengths, dates. | knows about HTTP |
| `tasks.model.ts` | **Model** (data) | All database work, inside a transaction with the bank's security context: queries, checks of who may see what, notifications. | sends answers |
| `tasks.view.ts` | **View** | How data is shaped for the answer (DTOs), and pages, PDFs and Excel files. | queries the database |

Not every feature needs all five (a feature with no special output has no view file). Some features also have a `*.service.ts` (talks to an outside system: mail server, Expo push, AI masking) or `*.jobs.ts` (background work).

### One request, step by step: "create a task"

```
POST /api/v1/tasks  {title, dueDate, assigneeId}
 │
 ├─ tasks.routes.ts       tasksRouter.post('/', ctrl.create)         after requireAuth, requireModule('tasks'), requirePermission('tasks.use')
 ├─ tasks.controller.ts   create(req, res)
 │     body = parse(createSchema, req.body)        ← tasks.schema.ts (Model rules)
 │     task = await model.create(req.ctx, body)    ← tasks.model.ts  (Model data: check the assignee is in scope, insert, notify them)
 │     res.status(201).json({ data: task })
 └─ answer: 201 {"data": {...}}

GET /api/v1/tasks → controller list → model.list (query) → each row shaped by taskDto in tasks.view.ts (View: adds "overdue")
```

### Shared backend pieces

| Folder | What is there |
| --- | --- |
| `src/app.ts` | Builds the Express app: security headers, rate limits, the once-only check for offline changes, and every module's routes under `/api/v1`. |
| `src/server.ts` | Starts the server and the background worker; refuses to start with a database superuser. |
| `src/db/` | Database connection, `withCtx` (sets the bank's security context for row-level security), migrations, seed. |
| `src/middleware/` | Sign-in check, permissions, modules switched on per bank, once-only changes (Idempotency-Key). |
| `src/lib/` | Small shared tools: errors, validation, encryption of secrets, background jobs, file storage, audit log. |
| `src/integrations/` | Outside services: SMS providers, Telegram, Expo push, AI providers (ChatGPT, Gemini, Claude), Microsoft 365. |
| `tests/` | 81 tests that call the real API against a real test database. |

## Frontend: the same idea for an app

`frontend/src/`:

| Folder | Layer | What is there |
| --- | --- | --- |
| `models/` | **Model** | `api.ts` (talks to the backend, renews the session), `types.ts` (the data shapes). |
| `views/` | **View** | Every screen, grouped by feature (`views/tasks/`, `views/letters/`…). |
| `components/` | View parts | The UI kit used by every screen: buttons, fields, rows, sheets, date picker. It translates its own text. |
| `controllers/` | **Controller** | `AuthContext.tsx`: sign-in, PIN and fingerprint unlock, the session, offline start. |
| `services/` | | Phone alerts (`push.ts`), offline work and the waiting-changes outbox (`offline.ts`), opening files and links. |
| `navigation/` | | Which screens exist, tabs per role, deep links from notifications. |
| `i18n/` | | English → Amharic (`am.json`), language and calendar choice. |
| `theme/`, `utils/` | | Colours and fonts per bank; date helpers. |

Screens fetch data with TanStack Query (`useQuery` with the `api()` model) and save with `api()` or, for work that must also work offline, `sendOrQueue()` from `services/offline.ts`.

## Adding a feature (example: "meetings")

1. **Database**: new migration `backend/src/db/migrations/0012_meetings.ts` with `bank_id` and row-level security (see [database/README.md](../database/README.md)); register it in `src/db/migrate.ts`.
2. **Backend**: folder `backend/src/modules/meetings/` with `meetings.schema.ts`, `meetings.model.ts`, `meetings.view.ts`, `meetings.controller.ts`, `meetings.routes.ts` (copy `contacts/` as the simplest example). Mount the router in `src/app.ts`.
3. **Permission**: add `meetings.use` in `shared/src/index.ts` for the roles that may use it.
4. **Test**: `backend/tests/meetings.test.ts` (copy the style of `tests/offline.test.ts`), then `npm test`.
5. **Frontend**: types in `models/types.ts`, screens in `views/meetings/`, a route in `navigation/RootNavigator.tsx`, Amharic in `i18n/am.json`; then `npm run check`.

`prompts/` has ready prompts for each of these steps.

## Rules everyone follows

- Each organisation only sees its own data: always use `withCtx` with the request's context (never a raw query outside it). In code an organisation is a "bank" (`banks`, `bank_id`); the app shows each organisation's own words.
- Access comes only from the standard position (`role_key`, permissions in `shared/src/index.ts`). Names of positions and levels are just names, set per organisation; the organisation's own positions map to a standard one.
- Private things (notes, staff records, personal appointments, mail) are returned only to their owner, admins included.
- Every change that matters is written to the audit log (except staff records).
- Secrets are encrypted with `encryptJson`; never returned to the app (only `••••1234`).
- Only the fields a person must fill are required; everything else goes under "More details".
- Forms and screens are designed for a phone first.
- `npm test` and `npm run check` pass before anything is deployed.
