Amharic for the app (`frontend/src/i18n/am.json`, English → Amharic).

Job: [translate the new strings listed below / review all strings in section X]
[paste the English strings]

Rules:
- Formal, clear Ethiopian business Amharic as used in Ethiopian banks (ቅርንጫፍ for branch, የሪጅን ዳይሬክተር for Regional Director, ተግባር for task, ደብዳቤ for letter).
- Keep placeholders like {0} and product names (Telegram, SMS, PDF, AI) as they are.
- Short labels for buttons; full sentences for explanations.
- Mark anything you are unsure about with "(check)" so a native speaker reviews it.
- Then run `npm run check:i18n -w frontend` (it checks the translation file loads and key phrases work).
