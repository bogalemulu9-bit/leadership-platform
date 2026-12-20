# Connecting AI services

The platform works with **any AI service**: free or paid, in the cloud, or on your own server. The Super Admin (for an organisation, on its request) or the organisation's admin adds them under **Settings › Connections › AI services and rules**. Several services can be added; they are tried in order, so if the first is down or over its daily limit, the next one answers.

## Ready-made choices

| Service | Cost | Address (filled in for you) | Where to get the key |
|---|---|---|---|
| DeepSeek | Low cost | `https://api.deepseek.com` (model `deepseek-flash`) | platform.deepseek.com |
| OpenRouter | Many free models (names ending in `:free`), daily limits | `https://openrouter.ai/api/v1` (model `openrouter/free` picks a free model) | openrouter.ai |
| Gemini | Free tier with daily limits | `https://generativelanguage.googleapis.com/v1beta/openai` | aistudio.google.com |
| Groq | Free tier with daily limits | `https://api.groq.com/openai/v1` | console.groq.com |
| Mistral | Free and paid | `https://api.mistral.ai/v1` | console.mistral.ai |
| ChatGPT (OpenAI) | Paid | `https://api.openai.com/v1` | platform.openai.com |
| Claude (Anthropic) | Paid | built in | console.anthropic.com |
| Own server: Ollama | Free | `http://localhost:11434/v1` | no key |
| Own server: LM Studio | Free | `http://localhost:1234/v1` | no key |
| Other | | any OpenAI-compatible address | from the service |

Model names change often. Press **Load the models of this service** to choose from the service's current list, then **Test it**.

## Running the AI on your own server (data never leaves it)

On the Ubuntu server (at least 16 GB memory; a graphics card makes it much faster):

```bash
curl -fsSL https://ollama.com/install.sh | sh     # installs Ollama as a service on port 11434
ollama pull qwen3:8b                               # or another model; larger models need more memory
```

Then add the service **Own server: Ollama** with model `qwen3:8b`. Ollama listens only on the server itself by default, which is what you want: the app on the same server reaches it, the internet does not. Amharic answers from small local models are weaker than from large cloud models.

## What the AI may read

For each data area (appointments, tasks, visitors, branch results, letters, directives, contacts) the organisation chooses **Off**, **Own server** (only an AI on your own server may read it) or **Cloud** (a cloud AI may read it too, with names, emails and phone numbers replaced by placeholders such as `[PERSON 1]` and put back in the answer). Each person can switch areas off for themselves under **More › What the AI may read about me**. Notes, staff records and mail are never read by the AI.

The AI never queries the database itself. "Ask about my work" runs a fixed set of read-only questions **with the person's own access** (the same row-level security and part of the structure as their screens), and gives the AI only the results. Personal appointments go only to an AI on your own server; a cloud AI only learns how many there are.

Keys are encrypted (AES-256-GCM), never shown again (only `••••1234`), and every change is in the activity log. The usage log keeps counts only (feature, service, tokens), never the text.
