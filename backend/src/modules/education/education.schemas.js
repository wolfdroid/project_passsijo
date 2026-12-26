import { z } from 'zod';

/** The body of POST /ai/education/questions. Unknown fields are refused. */
export const questionBody = (maxChars) =>
  z
    .object({
      question: z.string().trim().min(3).max(maxChars),
      language: z.enum(['id', 'en']).default('id'),
    })
    .strict();
