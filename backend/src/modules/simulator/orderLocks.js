/**
 * Locks an order together with everything that guards its money, in the one lock order used by
 * the whole application (developer guide 7.4):
 *
 *   1. run  ->  2. cash account  ->  3. position  ->  4. order  ->  5. reservation (caller)
 *
 * The API (placing / cancelling orders) and every worker job take locks in this same order, so
 * two transactions can never wait for each other in a circle (deadlock).
 *
 * The repositories are the owners' (accounts: run, portfolio: position, trading: order), passed in.
 */
export async function lockOrderWithRun(connection, { accountsRepository, positionsRepository, executionRepository }, ref) {
  const run = await accountsRepository.lockRunContext(connection, {
    userId: ref.userId,
    accountId: ref.accountId,
    paperRunId: ref.paperRunId,
  });
  const position = await positionsRepository.lockPosition(connection, { paperRunId: ref.paperRunId, instrumentId: ref.instrumentId });
  const order = await executionRepository.lockOrder(connection, ref.orderId);
  return { run, position, order };
}
