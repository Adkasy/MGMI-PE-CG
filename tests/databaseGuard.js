export function assertTestDatabase(connectionString) {
  if (!connectionString) throw new Error('TEST_DATABASE_URL is required.');
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL.');
  }
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !database.endsWith('_test')) {
    throw new Error('Tests require a PostgreSQL database name ending in _test.');
  }
  // A query parameter can otherwise override the database in the URL path.
  if (url.searchParams.has('database') || url.searchParams.has('dbname')) {
    throw new Error('Database overrides are not allowed in TEST_DATABASE_URL.');
  }
  return connectionString;
}
