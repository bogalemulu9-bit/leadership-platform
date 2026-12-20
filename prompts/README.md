# Prompts for building more with an AI assistant

Use these with any AI coding assistant (Claude, ChatGPT, Gemini…), ideally one that can read and edit the project folder.

1. Start every new chat with **`00-project-context.md`** (paste it, or point the assistant to it).
2. Then paste the prompt for the job, and fill in the parts in **[square brackets]**.
3. Ask it to run `npm test` and `npm run check`, and read what it changed before you keep it.

| File | Use it to |
| --- | --- |
| `00-project-context.md` | Explain the project, its structure and its rules (always first) |
| `01-new-feature.md` | Add a whole feature: database, backend, screens, tests |
| `02-new-screen.md` | Add or change a screen in the app |
| `03-database-change.md` | Add a table or a column safely |
| `04-fix-a-bug.md` | Find and fix a problem, with a test so it stays fixed |
| `05-amharic.md` | Translate new text, or review the Amharic |
| `06-tests.md` | Add tests for something that has none |
| `07-deploy-update.md` | Put a new version on the server |
| `08-review.md` | Ask for a careful review before going live |

Never paste passwords, `.env` files, server keys or real customer data into an AI chat.
