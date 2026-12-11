/**
 * Onboarding routes (slice C3; signed-in customers, own data only).
 *
 *   GET  /api/v1/risk-questionnaire           the current questions and options
 *   GET  /api/v1/risk-assessments             my risk profile results, newest first
 *   POST /api/v1/risk-assessments             answer the questionnaire
 *        body: { "questionnaireVersion": "SIM-RQ-3", "answers": { "q1": "B", ..., "q5": "A" } }
 *        201 = new result; 200 = the same answers are already my current result
 *   GET  /api/v1/applications                 my account applications
 *   POST /api/v1/applications                 apply; approved at once and the paper account is opened
 *        body: { "accountLabel": "Latihan" } (optional)                       (Idempotency-Key)
 *   GET  /api/v1/applications/:applicationId  one of my applications with its history
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireIdempotencyKey, sendIdempotentResult } from '../../middleware/requireIdempotencyKey.js';
import { validate } from '../../middleware/validate.js';
import { boundedText, idParam } from '../../shared/schemas.js';

const assessmentBody = z
  .object({
    questionnaireVersion: boundedText({ max: 30 }),
    // Question ids and option codes; completeness is checked against the questionnaire in the service.
    answers: z
      .record(z.string().regex(/^q\d{1,2}$/, 'Question ids look like "q1".'), z.string().regex(/^[A-Z]$/, 'Option codes are one capital letter.'))
      .refine((answers) => Object.keys(answers).length <= 20, 'Too many answers.'),
  })
  .strict();

const applicationBody = z.object({ accountLabel: boundedText({ max: 80 }).optional() }).strict();
const applicationParams = z.object({ applicationId: idParam }).strict();

export function createOnboardingRouter({ onboardingService, authenticate }) {
  const router = Router();

  router.get('/risk-questionnaire', authenticate, (_req, res) => {
    res.json(onboardingService.getQuestionnaire());
  });

  router.get('/risk-assessments', authenticate, async (req, res) => {
    res.json({ data: await onboardingService.listMyAssessments(req.auth.userId) });
  });

  router.post('/risk-assessments', authenticate, validate({ body: assessmentBody }), async (req, res) => {
    const result = await onboardingService.recordAssessment({ userId: req.auth.userId, userRole: req.auth.role, ...req.valid.body });
    res.status(result.created ? 201 : 200).json(result.assessment);
  });

  router.get('/applications', authenticate, async (req, res) => {
    res.json({ data: await onboardingService.listMyApplications(req.auth.userId) });
  });

  router.post('/applications', authenticate, requireIdempotencyKey(), validate({ body: applicationBody }), async (req, res) => {
    const result = await onboardingService.submitApplication({
      userId: req.auth.userId,
      userRole: req.auth.role,
      idempotencyKey: req.idempotencyKey,
      accountLabel: req.valid.body.accountLabel,
    });
    // A replayed rejection (for example 409 ACCOUNT_ALREADY_EXISTS) has no application to point to.
    const location = result.body?.applicationId ? { Location: `/api/v1/applications/${result.body.applicationId}` } : {};
    sendIdempotentResult(req, res, result, location);
  });

  router.get('/applications/:applicationId', authenticate, validate({ params: applicationParams }), async (req, res) => {
    res.json(await onboardingService.getMyApplication(req.auth.userId, req.valid.params.applicationId));
  });

  return router;
}
