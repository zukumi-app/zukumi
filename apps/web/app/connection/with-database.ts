/**
 * Works with a database of this browser and closes it. One that keeps nothing for the site has nothing in
 * there, which is no failure. Every other database that does not open may still hold something.
 */
export async function withDatabase<Database extends { close: () => void }, T>(
  open: () => Promise<Database>,
  use: (database: Database) => Promise<T>,
  otherwise: T,
): Promise<T> {
  let database: Database;
  try {
    database = await open();
  } catch (error) {
    if (keepsNothing(error)) return otherwise;
    throw error;
  }
  try {
    return await use(database);
  } finally {
    database.close();
  }
}

function keepsNothing(error: unknown): boolean {
  const isForbidden = error instanceof DOMException && error.name === 'SecurityError';
  return isForbidden || typeof indexedDB === 'undefined';
}
