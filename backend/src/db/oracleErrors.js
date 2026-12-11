/**
 * Helpers to recognise Oracle errors without showing raw database messages to clients.
 */

/** ORA error number, for example 1 for ORA-00001 (unique constraint). */
export const oracleErrorNumber = (error) => (typeof error?.errorNum === 'number' ? error.errorNum : null);

/**
 * Name of the violated constraint, upper case, without the schema.
 * Example: "ORA-00001: unique constraint (PASSSIJO_DEV.UQ_BNS_APP_USERS_USERNAME) violated" -> "UQ_BNS_APP_USERS_USERNAME".
 */
export function violatedConstraint(error) {
  const match = /\((?:[A-Z0-9_$#]+\.)?([A-Z0-9_$#]+)\)/.exec(String(error?.message ?? ''));
  return match ? match[1] : null;
}

export const isUniqueViolation = (error) => oracleErrorNumber(error) === 1;

/**
 * True when every pooled connection is busy and this request waited too long for one
 * (NJS-040 queue timeout, NJS-076 queue full). The database itself is fine; the API answers
 * 503 DATABASE_BUSY with Retry-After so clients back off (acceptance case OPS-01).
 */
export const isPoolBusy = (error) => ['NJS-040', 'NJS-076'].includes(String(error?.code ?? ''));

/**
 * True when the error means "the database is not reachable right now" (pool timeout, network,
 * database down). These become HTTP 503 instead of 500.
 */
export function isDatabaseUnavailable(error) {
  const code = String(error?.code ?? '');
  // NJS-510 connect timeout, NJS-518 service not registered yet (typical while the database
  // restarts), NJS-530 host not found; ORA-01034/01109 database not open, ORA-12528 not accepting.
  const unavailableCodes = [
    'NJS-040', 'NJS-500', 'NJS-501', 'NJS-503', 'NJS-510', 'NJS-511', 'NJS-518', 'NJS-521', 'NJS-530',
    'ORA-01033', 'ORA-01034', 'ORA-01109', 'ORA-03113', 'ORA-03114', 'ORA-03135', 'ORA-12514', 'ORA-12528', 'ORA-12541',
  ];
  if (unavailableCodes.includes(code)) return true;
  // NJS-123 = call timeout reached (DB_CALL_TIMEOUT_MS)
  return code === 'NJS-123' || code === 'DPI-1067';
}
