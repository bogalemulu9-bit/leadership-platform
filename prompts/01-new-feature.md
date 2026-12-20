Add a new feature: **[name, for example "Meetings register"]**.

What it is for: [one or two sentences, from the leader's point of view]
Who uses it: [roles, for example Regional Director and Area Managers]
What they record: [fields; mark which ones are really required]
Who may see what: [for example "only the creator", or "the creator and their managers up the structure"]
Notifications or reminders: [if any]

Do it in this order, following the MVC structure in `00-project-context.md`:
1. Migration `backend/src/db/migrations/00NN_<name>.ts` (with `bank_id` and row-level security), registered in `backend/src/db/migrate.ts`.
2. Permission in `shared/src/index.ts` and the module key if it can be switched off per bank.
3. Backend folder `backend/src/modules/<name>/` with schema, model, view, controller, routes; mount it in `backend/src/app.ts`. Copy the style of `modules/contacts/` or `modules/notes/`.
4. Tests in `backend/tests/<name>.test.ts`: create, list, edit, delete, and that another bank and an unauthorised role cannot see or change it.
5. Frontend: types in `frontend/src/models/types.ts`, list and form screens in `frontend/src/views/<name>/` (mandatory fields first, the rest under "More details"), navigation entry, Amharic strings.
6. Run `npm test` and `npm run check` and fix everything until both pass.
