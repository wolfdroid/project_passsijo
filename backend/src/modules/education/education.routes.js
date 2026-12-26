/**
 * Education chatbot (any signed-in user).
 *
 *   POST /api/v1/ai/education/questions   body: { "question": "...", "language": "id" | "en", "history": [{ "question", "answer" }] }
 *        200 = ANSWERED, CHAT, NOT_FOUND or OUT_OF_SCOPE; 429 TOO_MANY_QUESTIONS (per day) or
 *        TOO_MANY_REQUESTS (at once); 502/503 AI_PROVIDER_ERROR when Gemini fails; 503 SERVICE_PAUSED when staff
 *        switched the AI service off; 503 CAPABILITY_DISABLED when EDUCATION is off or its model is not approved
 *
 * Research publishers, who write and approve the lessons (see research.routes.js):
 *   GET /api/v1/staff/ai/knowledge        every lesson, and why some are held back
 *
 * AI_OPS or ADMIN:
 *   GET /api/v1/staff/ai/capabilities             is EDUCATION on, and is its model approved?
 *   PUT /api/v1/staff/ai/capabilities/EDUCATION   body: { "action": "DISABLE", "reason": "..." } (audited)
 *   POST /api/v1/staff/ai/capabilities/EDUCATION/approval   body: { "reason": "..." }: approves the model (audited);
 *        409 EVALUATION_NOT_PASSED unless its newest run of `npm run education:evaluate` passed
 */
import { Router } from 'express';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { createEducationController } from './education.controller.js';
import { approvalBody, capabilityBody, capabilityParams, questionBody } from './education.schemas.js';
import { CAPABILITY_ROLES } from './education.service.js';

export function createEducationRouter({ educationService, authService, authenticate, config }) {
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

  router.get('/staff/ai/knowledge', authenticate, requireStaffRole({ authService, config }, 'RESEARCH_PUBLISHER'), controller.knowledge);

  const capabilityStaff = requireStaffRole({ authService, config }, ...CAPABILITY_ROLES);
  router.get('/staff/ai/capabilities', authenticate, capabilityStaff, controller.capabilities);
  router.put('/staff/ai/capabilities/:code', authenticate, capabilityStaff, validate({ params: capabilityParams, body: capabilityBody }), controller.switchCapability);
  router.post('/staff/ai/capabilities/:code/approval', authenticate, capabilityStaff, validate({ params: capabilityParams, body: approvalBody }), controller.approveModel);

  return router;
}
