/**
 * Education chatbot (any signed-in user).
 *
 *   POST /api/v1/ai/education/questions   body: { "question": "...", "language": "id" | "en" }
 *        200 = ANSWERED, NOT_FOUND or OUT_OF_SCOPE; 502/503 AI_PROVIDER_ERROR when Gemini fails
 */
import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { createEducationController } from './education.controller.js';
import { questionBody } from './education.schemas.js';

export function createEducationRouter({ educationService, authenticate }) {
  const router = Router();
  const controller = createEducationController({ educationService });

  router.post(
    '/ai/education/questions',
    authenticate,
    validate({ body: questionBody(educationService.maxQuestionChars) }),
    controller.ask,
    (error, req, _res, next) => {
      if (error.code === 'VALIDATION_FAILED') educationService.logInvalidInput(req.id);
      next(error);
    },
  );

  return router;
}
