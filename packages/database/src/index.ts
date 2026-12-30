import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = randomUUID();
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [salt, digest] = stored.split(':');
  if (!salt || !digest || digest.length !== 128) return false;
  const expected = Buffer.from(digest, 'hex');
  return timingSafeEqual(scryptSync(password, salt, expected.length), expected);
}

export function openDatabase(dataDir = process.env.APP_DATA_DIR || './data'): DatabaseSync {
  const directory = resolve(dataDir);
  mkdirSync(resolve(directory, 'uploads'), { recursive: true });
  const db = new DatabaseSync(resolve(directory, 'onboarding.db'));
  db.exec(
    'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);',
  );
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 1').get()) {
    db.exec(`BEGIN;
      CREATE TABLE users (id TEXT PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('advisor','legal','pld','onboarding')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX sessions_user_idx ON sessions(user_id);
      CREATE TABLE requests (id TEXT PRIMARY KEY, creator_user_id TEXT NOT NULL REFERENCES users(id), rfc TEXT NOT NULL, customer_email TEXT NOT NULL, profiler_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('en_captura','procesando','en_revision')), area TEXT NOT NULL DEFAULT 'asesoria', assignee_user_id TEXT REFERENCES users(id), niva_company_id TEXT, niva_submission_id TEXT UNIQUE, niva_status TEXT, rpc_status TEXT NOT NULL DEFAULT 'sin_consultar', current_step TEXT NOT NULL DEFAULT 'rfc', truth_confirmed_at TEXT, truth_confirmed_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX requests_creator_idx ON requests(creator_user_id); CREATE INDEX requests_rfc_idx ON requests(rfc); CREATE INDEX requests_updated_idx ON requests(updated_at DESC); CREATE INDEX requests_submission_idx ON requests(niva_submission_id);
      CREATE TABLE rpc_profiles (request_id TEXT PRIMARY KEY REFERENCES requests(id), response_json TEXT, response_type TEXT CHECK(response_type IN ('completa','parcial')), queried_at TEXT, status TEXT NOT NULL DEFAULT 'sin_consultar', error_json TEXT);
      CREATE TABLE documents (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), source TEXT NOT NULL CHECK(source IN ('rpc','upload')), class TEXT NOT NULL, niva_type TEXT, niva_subtype TEXT, rpc_document_id TEXT UNIQUE, niva_document_id TEXT UNIQUE, person_id TEXT, file_name TEXT, mime_type TEXT, file_size INTEGER, internal_path TEXT, status TEXT NOT NULL DEFAULT 'pendiente', validation_status TEXT, validation_errors_json TEXT, extraction_json TEXT, parent_document_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX documents_request_idx ON documents(request_id); CREATE INDEX documents_person_idx ON documents(request_id, person_id);
      CREATE TABLE audit_events (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), actor_user_id TEXT REFERENCES users(id), event_type TEXT NOT NULL, details_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX audit_request_idx ON audit_events(request_id, created_at);
      INSERT INTO schema_migrations(version) VALUES (1); COMMIT;`);
  }
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 2').get()) {
    db.exec(`BEGIN;
      ALTER TABLE requests ADD COLUMN closed_at TEXT;
      CREATE INDEX requests_creator_updated_idx ON requests(creator_user_id, updated_at DESC);
      INSERT INTO schema_migrations(version) VALUES (2); COMMIT;`);
  }
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 3').get()) {
    db.exec(`BEGIN;
      ALTER TABLE requests ADD COLUMN creation_key TEXT;
      CREATE UNIQUE INDEX requests_creation_key_idx ON requests(creator_user_id, creation_key);
      CREATE TABLE continuation_tokens (
        token_hash TEXT PRIMARY KEY,
        request_id TEXT NOT NULL REFERENCES requests(id),
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX continuation_request_idx ON continuation_tokens(request_id);
      INSERT INTO schema_migrations(version) VALUES (3); COMMIT;`);
  }
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 4').get()) {
    const requestColumns = db.prepare('PRAGMA table_info(requests)').all() as Array<{ name: string }>;
    db.exec('BEGIN;');
    try {
      if (!requestColumns.some((column) => column.name === 'creation_key')) {
        db.exec('ALTER TABLE requests ADD COLUMN creation_key TEXT;');
      }
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS requests_creation_key_idx
        ON requests(creator_user_id, creation_key);
        INSERT INTO schema_migrations(version) VALUES (4);
        COMMIT;`);
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
  // Version 3 created continuation_tokens, but an existing database can have
  // the migration recorded without the table (for example after an interrupted
  // or manually repaired setup). Keep this repair as a later migration so
  // those databases are fixed on the next API startup.
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 5').get()) {
    db.exec(`BEGIN;
      CREATE TABLE IF NOT EXISTS continuation_tokens (
        token_hash TEXT PRIMARY KEY,
        request_id TEXT NOT NULL REFERENCES requests(id),
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS continuation_request_idx ON continuation_tokens(request_id);
      INSERT INTO schema_migrations(version) VALUES (5);
      COMMIT;`);
  }
  if (!db.prepare('SELECT version FROM schema_migrations WHERE version = 6').get()) {
    db.exec(`BEGIN;
      ALTER TABLE requests ADD COLUMN manual_legal_name TEXT;
      INSERT INTO schema_migrations(version) VALUES (6);
      COMMIT;`);
  }
  const requestColumns = db.prepare('PRAGMA table_info(requests)').all() as Array<{ name: string }>;
  if (!requestColumns.some((column) => column.name === 'creation_key')) {
    db.exec('ALTER TABLE requests ADD COLUMN creation_key TEXT;');
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS requests_creation_key_idx
    ON requests(creator_user_id, creation_key);`);
  return db;
}

export function seedAdvisor(db: DatabaseSync, password: string): void {
  if (password.length < 8)
    throw new Error('ADVISOR_TEST_PASSWORD debe tener al menos 8 caracteres');
  const email = 'asesor.demo@gbm.com.mx';
  if (!db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    db.prepare(
      'INSERT INTO users (id, first_name, last_name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(randomUUID(), 'Asesor', 'Demo', email, hashPassword(password), 'advisor');
  }
}
