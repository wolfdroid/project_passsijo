/**
 * SQL for the assistant's own gates: the EDUCATION switch (BNS_AI_CAPABILITY and its append-only events),
 * the approved models (BNS_AI_MODEL_RELEASE) and the evaluation runs that an approval needs.
 */
import { returningId } from '../../db/oracle.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam } from '../../shared/time.js';

const PROVIDER = 'GOOGLE';
const CAPABILITY = `(SELECT capability_id FROM bns_ai_capability WHERE code = 'EDUCATION')`;
const RELEASE = `(SELECT model_release_id FROM bns_ai_model_release WHERE provider = '${PROVIDER}' AND model_identifier = :model AND prompt_policy_version = :promptVersion)`;

export const educationRepository = {
  /** An event that has ended means off (AI guide v0.5, 7.1); without any event the default of the capability applies. */
  async findState(connection, { environment, now, model, promptVersion }) {
    const result = await connection.execute(
      `SELECT c.default_enabled,
              (SELECT MAX(CASE WHEN e.expires_at <= ${tsParam('now')} THEN 'DISABLE' ELSE e.action END) KEEP (DENSE_RANK LAST ORDER BY e.effective_at, e.ai_capability_event_id)
                 FROM bns_ai_capability_event e
                WHERE e.capability_id = c.capability_id AND e.environment = :environment
                  AND e.effective_at <= ${tsParam('now')}) AS action,
              (SELECT COUNT(*) FROM bns_ai_model_release WHERE model_release_id = ${RELEASE} AND status = 'APPROVED') AS approved
         FROM bns_ai_capability c WHERE c.code = 'EDUCATION'`,
      { environment, now, model, promptVersion },
    );
    const row = result.rows[0];
    return { enabled: row ? (row.ACTION ?? (Number(row.DEFAULT_ENABLED) === 1 ? 'ENABLE' : 'DISABLE')) === 'ENABLE' : false, modelApproved: Number(row?.APPROVED) === 1 };
  },

  async addCapabilityEvent(connection, { environment, action, now, actorUserId, reason }) {
    await connection.execute(
      `INSERT INTO bns_ai_capability_event (capability_id, environment, action, effective_at, actor_user_id, reason)
       VALUES (${CAPABILITY}, :environment, :action, ${tsParam('now')}, :actorUserId, :reason)`,
      { environment, action, now, actorUserId, reason },
    );
  },

  /** Starts a run. A model with prompts that was never evaluated gets its release row here, not approved yet. */
  async startRun(connection, { model, promptVersion, datasetUri, datasetSha256, evaluatorVersion, thresholds, now }) {
    await connection.execute(
      `INSERT INTO bns_ai_model_release (provider, model_identifier, prompt_policy_version, evaluation_reference, status)
       SELECT '${PROVIDER}', :model, :promptVersion, 'PENDING', 'DISABLED' FROM dual WHERE ${RELEASE} IS NULL`,
      { model, promptVersion },
    );
    const result = await connection.execute(
      `INSERT INTO bns_ai_evaluation_run (model_release_id, capability_id, dataset_uri, dataset_sha256, evaluator_version, thresholds, started_at, status)
       VALUES (${RELEASE}, ${CAPABILITY}, :datasetUri, :datasetSha256, :evaluatorVersion, :thresholds, ${tsParam('now')}, 'RUNNING')
       RETURNING evaluation_run_id INTO :id`,
      { model, promptVersion, datasetUri, datasetSha256, evaluatorVersion, thresholds: JSON.stringify(thresholds), now, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async finishRun(connection, { runId, status, metrics, results, now }) {
    for (const { id, passed, failure } of results) {
      await connection.execute(
        `INSERT INTO bns_ai_evaluation_result (evaluation_run_id, test_case_key, metric_code, passed, failure_reason)
         VALUES (:runId, :id, 'expected_answer', :passed, :failure)`,
        { runId, id, passed: passed ? 1 : 0, failure },
      );
    }
    await connection.execute(
      `UPDATE bns_ai_evaluation_run SET status = :status, summary_metrics = :metrics, completed_at = ${tsParam('now')} WHERE evaluation_run_id = :runId`,
      { runId, status, metrics: JSON.stringify(metrics), now },
    );
  },

  /** The newest run of this model with these prompts, or null. */
  async findNewestRun(connection, { model, promptVersion }) {
    const result = await connection.execute(
      `SELECT evaluation_run_id, status FROM bns_ai_evaluation_run WHERE model_release_id = ${RELEASE}
        ORDER BY evaluation_run_id DESC FETCH FIRST 1 ROW ONLY`,
      { model, promptVersion },
    );
    const row = result.rows[0];
    return row ? { runId: toId(row.EVALUATION_RUN_ID), status: row.STATUS } : null;
  },

  async approveRelease(connection, { model, promptVersion, runId }) {
    await connection.execute(
      `UPDATE bns_ai_model_release SET status = 'APPROVED', evaluation_reference = :reference WHERE model_release_id = ${RELEASE}`,
      { model, promptVersion, reference: `RUN-${runId}` },
    );
  },
};
