/**
 * Education chatbot (any signed-in user).
 *
 *   POST /api/v1/ai/education/questions   body: { "question": "...", "language": "id" | "en", "history": [{ "question", "answer" }] }
 *        200 = ANSWERED, CHAT, NOT_FOUND or OUT_OF_SCOPE; 429 TOO_MANY_QUESTIONS; 502/503 AI_PROVIDER_ERROR
 *        when Gemini fails; 503 SERVICE_PAUSED when staff switched the AI service off
 *
 * Research publishers, who write and approve the lessons (see research.routes.js):
 *   GET /api/v1/staff/ai/knowledge        every lesson, and why some are held back
 */
import { Router } from 'express';
import { questionRateLimit } from '../../middleware/rateLimit.js';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { createEducationController } from './education.controller.js';
import { questionBody } from './education.schemas.js';

export function createEducationRouter({ educationService, authService, authenticate, config }) {
  const router = Router();
  const controller = createEducationController({ educationService });

  router.post(
    '/ai/education/questions',
    authenticate,
    validate({ body: questionBody(educationService.maxQuestionChars) }),
    questionRateLimit(config.education.questionsPerHour),
    controller.ask,
    (error, req, _res, next) => {
      if (error.code === 'VALIDATION_FAILED') educationService.logInvalidInput(req.id);
      next(error);
    },
  );

  router.get('/staff/ai/knowledge', authenticate, requireStaffRole({ authService, config }, 'RESEARCH_PUBLISHER'), controller.knowledge);

  return router;
}
