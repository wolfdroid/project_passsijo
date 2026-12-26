import { z } from 'zod';

/** How much of the chat a follow-up question may bring along. */
export const MAX_HISTORY = 3;
export const MAX_HISTORY_ANSWER_CHARS = 2000;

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
