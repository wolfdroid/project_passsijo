import { z } from 'zod';
import { boundedText } from '../../shared/schemas.js';

/** How much of the chat a follow-up question may bring along. */
export const MAX_HISTORY = 3;
export const MAX_HISTORY_ANSWER_CHARS = 2000;

// Only the capability that exists; the others of BNS_AI_CAPABILITY are not built.
export const capabilityParams = z.object({ code: z.enum(['EDUCATION']) }).strict();
export const approvalBody = z.object({ reason: boundedText({ min: 10, max: 400 }) }).strict();
export const capabilityBody = approvalBody.extend({ action: z.enum(['ENABLE', 'DISABLE']) });

/** The body of POST /ai/education/questions. Unknown fields are refused. */
export const questionBody = (maxChars) => {
  const question = z.string().trim().min(2).max(maxChars); // "hi" and "ok" are chat too
  return z
    .object({
      question,
      language: z.enum(['id', 'en']).default('id'),
      history: z.array(z.object({ question, answer: z.string().trim().min(1).max(MAX_HISTORY_ANSWER_CHARS) }).strict()).max(MAX_HISTORY).default([]),
    })
    .strict();
};
