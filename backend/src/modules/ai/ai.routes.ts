import { Router } from 'express';
import { requireAuth, requirePasswordChanged } from '../../middleware/auth';
import * as ctrl from './ai.controller';

// AI assistant: answers, drafts, summaries and translations with the AI services the organisation connected
// (any OpenAI-compatible service such as DeepSeek or OpenRouter, Gemini, Claude, or a model on its own server).
// Names, emails and long numbers are masked before sending and restored after. Staff records are never sent.
// Only counts are logged (feature, tokens), never the text.
export const aiRouter = Router();
aiRouter.use(requireAuth, requirePasswordChanged);
aiRouter.get('/status', ctrl.getStatus);
aiRouter.post('/letter', ctrl.letter);
/** Ask about my work: answers from the app's data, read with the person's own access. */
aiRouter.post('/ask', ctrl.ask);
aiRouter.post('/translate', ctrl.translate);
aiRouter.put('/my-data', ctrl.myData);
aiRouter.post('/email', ctrl.email);
aiRouter.post('/summarize-email', ctrl.summarizeEmail);
/** A short spoken-style briefing built only from facts the app already shows on Today. */
aiRouter.post('/briefing', ctrl.briefing);
