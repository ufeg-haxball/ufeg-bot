const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { Pool } = require('pg');

class PostgresDocumentError extends Error {
  constructor(code) { super(code); this.code = code; this.name = 'PostgresDocumentError'; }
}
const fail = code => { throw new PostgresDocumentError(code); };
const queries = Object.freeze({
  room_document_get: ['SELECT public.room_document_get($1::text) AS value', ['p_path']],
  room_document_apply: ['SELECT public.room_document_apply($1::jsonb) AS value', ['p_changes']],
  room_document_cas: ['SELECT public.room_document_cas($1::text, $2::jsonb, $3::jsonb) AS value', ['p_path', 'p_expected', 'p_value']],
  room_document_compare_apply: ['SELECT public.room_document_compare_apply($1::jsonb, $2::jsonb) AS value', ['p_expected', 'p_changes']],
});

function poolOptions({ dbUrl = process.env.SUPABASE_DB_URL,
  caFile = process.env.SUPABASE_DB_CA_FILE || resolve(__dirname, '../../../supabase/setup/certs/prod-ca-2021.crt'),
  timeoutMs = 10000 } = {}) {
  if (!dbUrl) fail('supabase_db_url_missing');
  let connection;
  try { connection = new URL(dbUrl.trim()); } catch { fail('supabase_db_url_invalid'); }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) fail('supabase_db_url_invalid');
  // pg connection-string SSL options override the explicit SSL object. Only the
  // configured CA is authoritative; never let sslmode=disable/no-verify bypass it.
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl']) connection.searchParams.delete(key);
  let ca;
  try { ca = readFileSync(caFile, 'utf8'); } catch { fail('supabase_db_ca_missing'); }
  return { connectionString: connection.toString(), ssl: { ca, rejectUnauthorized: true },
    max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs, statement_timeout: timeoutMs,
    idle_in_transaction_session_timeout: timeoutMs, keepAlive: true,
    allowExitOnIdle: true, application_name: 'ufeg-bot' };
}

function createPostgresDocumentStore({ pool, ...options } = {}) {
  const ownedPool = pool ?? new Pool(poolOptions(options));
  let closed = false, closePromise;
  // Idle connection failures must not crash Node or expose connection credentials.
  ownedPool.on('error', () => {});
  return {
    async rpc(name, params) {
      if (closed) fail('database_closed');
      if (!Object.hasOwn(queries, name)) fail('unsupported_database_operation');
      const [text, keys] = queries[name];
      const values = keys.map(key => {
        if (!Object.hasOwn(params, key)) fail('invalid_database_parameters');
        // A null top-level RPC argument is SQL NULL, not the jsonb literal null.
        // Preserve this distinction for CAS on a missing document.
        return key === 'p_path' || params[key] == null ? params[key] : JSON.stringify(params[key]);
      });
      try {
        // Each function invocation is one PostgreSQL transaction. Existing
        // advisory locks and CAS semantics run unchanged inside the database.
        const result = await ownedPool.query({ text, values });
        return result.rows[0]?.value ?? null;
      } catch (error) {
        if (error?.code === '57014' || /query read timeout|timeout exceeded/iu.test(error?.message || '')) fail('request_timeout');
        fail('database_error'); // no SQL detail, password, host or connection URL
      }
    },
    close() {
      if (!closePromise) { closed = true; closePromise = ownedPool.end(); }
      return closePromise;
    },
  };
}

// All lazily created room repositories share one bounded pool per process.
let defaultStore;
function getPostgresDocumentStore() { return defaultStore ??= createPostgresDocumentStore(); }
async function closePostgresDocumentStore() {
  if (!defaultStore) return;
  const store = defaultStore; defaultStore = undefined;
  await store.close();
}
module.exports = { createPostgresDocumentStore, getPostgresDocumentStore,
  closePostgresDocumentStore, poolOptions, PostgresDocumentError };
