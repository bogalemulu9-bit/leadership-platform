Change the app screen: **[screen, for example "Today"]** (in `frontend/src/views/`).

What should change: [describe what the leader should see or do]
Data it needs: [existing API endpoint, or "please add one"]

Rules:
- Use the UI kit in `frontend/src/components/` (`Screen`, `Section`, `Row`, `Field`, `Button`, `EmptyState`, `MoreDetails`), not new styles.
- Phone first: one column, big touch targets, short labels.
- Load data with `useQuery` and `api()` from `models/api.ts`; for saves that should also work offline use `sendOrQueue()` from `services/offline.ts`.
- Every new English text must get an Amharic entry in `frontend/src/i18n/am.json` (mark it for review by a native speaker).
- Run `npm run check` (types and translations) until it passes.
