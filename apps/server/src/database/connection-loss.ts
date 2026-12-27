/** Classes and codes of PostgreSQL for a connection that has ended or was not accepted. */
const sqlStates = /^(08\w{3}|57P0[1-3]|53300|25P03)$/;
const networkCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ENOTFOUND']);
/** The driver has no codes for these. */
const driverMessages = [
  'Connection terminated',
  'timeout exceeded when trying to connect',
  'Client has encountered a connection error',
];

/** Whether the database was out of reach, so that the same request can work a moment later. */
export function isConnectionLoss(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ('code' in error && typeof error.code === 'string') {
    return sqlStates.test(error.code) || networkCodes.has(error.code);
  }
  return driverMessages.some((message) => error.message.startsWith(message));
}
