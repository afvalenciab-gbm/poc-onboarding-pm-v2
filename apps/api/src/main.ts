import express from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { unlinkSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { openDatabase, seedAdvisor, verifyPassword } from '@onboarding/database';
import {
  isLoginInput,
  isDraftInput,
  normalizeRfc,
  type Advisor,
  type TicketListResponse,
  type TicketSummary,
  type RpcResult,
  type RpcProfile,
} from '@onboarding/contracts';
import { isRecord, nivaRequest, NivaError, nonempty } from './niva';

try {
  loadEnvFile(resolve(__dirname, '../../../.env'));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const app = express();
const port = Number(process.env.API_PORT ?? 3001);
const db = openDatabase();
seedAdvisor(db, process.env.ADVISOR_TEST_PASSWORD || 'gbm4a1234');
app.use(express.json({ limit: '64kb' }));

type UserRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: 'advisor';
  password_hash: string;
};
type TicketRow = {
  id: string;
  creator_user_id: string;
  rfc: string;
  customer_email: string;
  profiler_json: string;
  status: TicketSummary['status'];
  area: TicketSummary['area'];
  assignee_user_id: string | null;
  niva_company_id: string | null;
  niva_submission_id: string | null;
  niva_status: TicketSummary['nivaStatus'];
  rpc_status: TicketSummary['rpcStatus'];
  current_step: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  creator_name: string;
  assignee_name: string | null;
  rpc_response_json: string | null;
  manual_legal_name: string | null;
};
const ticketSelect = `SELECT r.*,
  creator.first_name || ' ' || creator.last_name AS creator_name,
  assignee.first_name || ' ' || assignee.last_name AS assignee_name,
  rpc.response_json AS rpc_response_json
  FROM requests r
  JOIN users creator ON creator.id = r.creator_user_id
  LEFT JOIN users assignee ON assignee.id = r.assignee_user_id
  LEFT JOIN rpc_profiles rpc ON rpc.request_id = r.id`;
function ticketSummary(row: TicketRow): TicketSummary {
  let companyName: string | null = null;
  if (row.rpc_response_json) {
    try {
      const profile: unknown = JSON.parse(row.rpc_response_json);
      if (profile && typeof profile === 'object' && 'legal_name' in profile) {
        const name = profile.legal_name;
        if (typeof name === 'string' && name.trim()) companyName = name.trim();
      }
    } catch {
      // The stored response can be absent or malformed; the RFC remains available.
    }
  }
  return {
    id: row.id,
    creatorUserId: row.creator_user_id,
    rfc: row.rfc,
    customerEmail: row.customer_email,
    profiler: JSON.parse(row.profiler_json) as TicketSummary['profiler'],
    status: row.status,
    area: row.area,
    assigneeUserId: row.assignee_user_id,
    nivaCompanyId: row.niva_company_id,
    nivaSubmissionId: row.niva_submission_id,
    nivaStatus: row.niva_status,
    rpcStatus: row.rpc_status,
    currentStep: row.current_step,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    companyName,
    manualLegalName: row.manual_legal_name,
    creatorName: row.creator_name,
    assigneeName: row.assignee_name,
  };
}
const cookieName = 'gbm4a_session';
const sessionDays = 7;
function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
function advisor(row: UserRow): Advisor {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    role: row.role,
  };
}
function sessionUser(request: express.Request): UserRow | undefined {
  const token = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return undefined;
  return db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.role = 'advisor'`,
    )
    .get(tokenHash(token), new Date().toISOString()) as UserRow | undefined;
}
function requireAdvisor(
  request: express.Request,
  response: express.Response,
  next: express.NextFunction,
): void {
  if (!sessionUser(request)) {
    response.status(401).json({ error: 'Sesión requerida' });
    return;
  }
  next();
}
app.post('/api/session', (request, response) => {
  if (!isLoginInput(request.body)) {
    response.status(400).json({ error: 'Credenciales inválidas' });
    return;
  }
  const user = db
    .prepare('SELECT * FROM users WHERE email = ? AND role = ?')
    .get(request.body.email.trim().toLowerCase(), 'advisor') as UserRow | undefined;
  if (!user || !verifyPassword(request.body.password, user.password_hash)) {
    response.status(401).json({ error: 'Correo o contraseña incorrectos' });
    return;
  }
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + sessionDays * 86400_000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash(token),
    user.id,
    expires.toISOString(),
  );
  response.setHeader(
    'Set-Cookie',
    `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${sessionDays * 86400}`,
  );
  response.json({ advisor: advisor(user) });
});
app.get('/api/session', requireAdvisor, (request, response) =>
  response.json({ advisor: advisor(sessionUser(request)!) }),
);
app.delete('/api/session', requireAdvisor, (request, response) => {
  const token = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
  response.setHeader('Set-Cookie', `${cookieName}=; HttpOnly; SameSite=Lax; Path=/api; Max-Age=0`);
  response.status(204).end();
});
app.get('/api/advisor', requireAdvisor, (request, response) =>
  response.json(advisor(sessionUser(request)!)),
);

app.get('/api/tickets', requireAdvisor, (request, response) => {
  const user = sessionUser(request)!;
  const search = typeof request.query.rfc === 'string' ? request.query.rfc.trim().toUpperCase() : '';
  if (search.length > 32) {
    response.status(400).json({ error: 'Búsqueda RFC demasiado larga' });
    return;
  }
  const countRow = db.prepare(`SELECT
    COUNT(*) FILTER (WHERE closed_at IS NULL) AS open,
    COUNT(*) FILTER (WHERE closed_at IS NOT NULL) AS closed,
    COUNT(*) FILTER (WHERE closed_at IS NULL AND assignee_user_id = ?) AS pendingMine
    FROM requests WHERE creator_user_id = ?`).get(user.id, user.id);
  const counts = {
    open: Number(countRow?.open ?? 0),
    closed: Number(countRow?.closed ?? 0),
    pendingMine: Number(countRow?.pendingMine ?? 0),
  };
  const rows = db.prepare(`${ticketSelect}
    WHERE r.creator_user_id = ? AND (? = '' OR instr(upper(r.rfc), ?) > 0)
    ORDER BY r.updated_at DESC, r.id DESC`).all(user.id, search, search) as TicketRow[];
  response.json({ tickets: rows.map(ticketSummary), counts } satisfies TicketListResponse);
});
app.get('/api/tickets/:id', requireAdvisor, (request, response) => {
  const row = db.prepare(`${ticketSelect} WHERE r.id = ? AND r.creator_user_id = ?`)
    .get(request.params.id, sessionUser(request)!.id) as TicketRow | undefined;
  if (!row) {
    response.status(404).json({ error: 'Solicitud no encontrada' });
    return;
  }
  response.json(ticketSummary(row));
});

function findOwnedTicket(id: string, userId: string): TicketRow | undefined {
  return db.prepare(`${ticketSelect} WHERE r.id = ? AND r.creator_user_id = ?`)
    .get(id, userId) as TicketRow | undefined;
}
app.delete('/api/tickets/:id', requireAdvisor, (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) {
    response.status(404).json({ error: 'Solicitud no encontrada' });
    return;
  }
  const fileRows = db.prepare('SELECT internal_path FROM documents WHERE request_id = ? AND internal_path IS NOT NULL')
    .all(row.id) as { internal_path: string }[];
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM continuation_tokens WHERE request_id = ?').run(row.id);
    db.prepare('DELETE FROM audit_events WHERE request_id = ?').run(row.id);
    db.prepare('DELETE FROM documents WHERE request_id = ?').run(row.id);
    db.prepare('DELETE FROM rpc_profiles WHERE request_id = ?').run(row.id);
    db.prepare('DELETE FROM requests WHERE id = ?').run(row.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const uploadsRoot = resolve(process.env.APP_DATA_DIR || './data', 'uploads');
  for (const file of fileRows) {
    const path = resolve(process.env.APP_DATA_DIR || './data', file.internal_path);
    const withinUploads = relative(uploadsRoot, path);
    if (withinUploads.startsWith('..') || isAbsolute(withinUploads) || !withinUploads) continue;
    try {
      unlinkSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('No se pudo eliminar un archivo local del ticket:', error);
      }
    }
  }
  response.status(204).end();
});
function saveDraft(id: string, body: unknown, actorId: string | null): TicketRow | undefined {
  if (!isDraftInput(body)) return undefined;
  const row = db.prepare('SELECT status, niva_submission_id, rfc FROM requests WHERE id = ?')
    .get(id) as { status: string; niva_submission_id: string | null; rfc: string } | undefined;
  if (!row || row.status !== 'en_captura' || row.niva_submission_id) return undefined;
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    if (row.rfc !== normalizeRfc(body.rfc)) {
      db.prepare('DELETE FROM rpc_profiles WHERE request_id = ?').run(id);
      db.prepare(`UPDATE requests SET rpc_status = 'sin_consultar', niva_company_id = NULL,
        manual_legal_name = NULL WHERE id = ?`).run(id);
    }
    db.prepare(`UPDATE requests SET rfc = ?, customer_email = ?, profiler_json = ?,
      current_step = ?, updated_at = ? WHERE id = ?`).run(
      normalizeRfc(body.rfc), body.customerEmail.trim().toLowerCase(),
      JSON.stringify(body.profiler), body.currentStep ?? 'rpc', now, id,
    );
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(randomUUID(), id, actorId, 'borrador_actualizado', now);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db.prepare(`${ticketSelect} WHERE r.id = ?`).get(id) as TicketRow;
}

app.post('/api/tickets', requireAdvisor, (request, response) => {
  if (!isDraftInput(request.body)) {
    response.status(400).json({ error: 'Revisa el RFC, correo y perfilador' });
    return;
  }
  const key = request.header('Idempotency-Key');
  if (!key || !/^[0-9a-fA-F-]{36}$/.test(key)) {
    response.status(400).json({ error: 'Falta la clave de operación' });
    return;
  }
  const user = sessionUser(request)!;
  const existing = db.prepare(`${ticketSelect} WHERE r.creator_user_id = ? AND r.creation_key = ?`)
    .get(user.id, key) as TicketRow | undefined;
  if (existing) {
    response.json(ticketSummary(existing));
    return;
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO requests
      (id, creator_user_id, rfc, customer_email, profiler_json, status, area,
       assignee_user_id, current_step, creation_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'en_captura', 'asesoria', ?, 'rpc', ?, ?, ?)`).run(
      id, user.id, normalizeRfc(request.body.rfc), request.body.customerEmail.trim().toLowerCase(),
      JSON.stringify(request.body.profiler), user.id, key, now, now,
    );
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, created_at)
      VALUES (?, ?, ?, 'ticket_creado', ?)`).run(randomUUID(), id, user.id, now);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  response.status(201).json(ticketSummary(findOwnedTicket(id, user.id)!));
});

app.patch('/api/tickets/:id/draft', requireAdvisor, (request, response) => {
  const user = sessionUser(request)!;
  if (!findOwnedTicket(request.params.id, user.id)) {
    response.status(404).json({ error: 'Solicitud no encontrada' });
    return;
  }
  if (!isDraftInput(request.body)) {
    response.status(400).json({ error: 'Revisa el RFC, correo y perfilador' });
    return;
  }
  const updated = saveDraft(request.params.id, request.body, user.id);
  if (!updated) {
    response.status(409).json({ error: 'Este ticket ya no admite cambios en el perfilador' });
    return;
  }
  response.json(ticketSummary(updated));
});

function continuationTicket(token: string): TicketRow | undefined {
  if (!/^[a-f0-9]{64}$/.test(token)) return undefined;
  return db.prepare(`${ticketSelect}
    JOIN continuation_tokens ct ON ct.request_id = r.id
    WHERE ct.token_hash = ? AND ct.revoked_at IS NULL AND ct.expires_at > ?
      AND r.status = 'en_captura'`).get(tokenHash(token), new Date().toISOString()) as TicketRow | undefined;
}
app.post('/api/tickets/:id/continuation', requireAdvisor, (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) {
    response.status(404).json({ error: 'Solicitud no encontrada' });
    return;
  }
  if (row.status !== 'en_captura') {
    response.status(409).json({ error: 'Solo se puede compartir una solicitud en captura' });
    return;
  }
  const token = randomBytes(32).toString('hex');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE continuation_tokens SET revoked_at = ?
      WHERE request_id = ? AND revoked_at IS NULL`).run(now, row.id);
    db.prepare(`INSERT INTO continuation_tokens (token_hash, request_id, expires_at)
      VALUES (?, ?, ?)`).run(tokenHash(token), row.id, expiresAt);
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, created_at)
      VALUES (?, ?, ?, 'enlace_generado', ?)`).run(randomUUID(), row.id, sessionUser(request)!.id, now);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const sphereOrigin = process.env.SPHERE_ORIGIN || 'http://127.0.0.1:5175';
  response.setHeader('Cache-Control', 'no-store');
  response.json({ url: `${sphereOrigin}/continuar#token=${token}`, expiresAt });
});
app.delete('/api/tickets/:id/continuation', requireAdvisor, (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) {
    response.status(404).json({ error: 'Solicitud no encontrada' });
    return;
  }
  db.prepare(`UPDATE continuation_tokens SET revoked_at = ?
    WHERE request_id = ? AND revoked_at IS NULL`).run(new Date().toISOString(), row.id);
  response.status(204).end();
});
app.get('/api/continuations/:token', (request, response) => {
  const row = continuationTicket(request.params.token);
  if (!row) {
    response.status(404).json({ error: 'Enlace inválido o vencido' });
    return;
  }
  response.setHeader('Cache-Control', 'no-store');
  response.json({ ticket: ticketSummary(row), allowedSteps: ['rpc', 'documentos'] });
});
app.patch('/api/continuations/:token/draft', (request, response) => {
  const row = continuationTicket(request.params.token);
  if (!row) {
    response.status(404).json({ error: 'Enlace inválido o vencido' });
    return;
  }
  if (!isDraftInput(request.body)) {
    response.status(400).json({ error: 'Revisa el RFC, correo y perfilador' });
    return;
  }
  if (request.body.currentStep === 'rfc') {
    response.status(400).json({ error: 'El enlace comienza en RFC/RPC o documentos' });
    return;
  }
  const updated = saveDraft(row.id, request.body, null);
  if (!updated) {
    response.status(409).json({ error: 'Este ticket ya no admite cambios' });
    return;
  }
  response.setHeader('Cache-Control', 'no-store');
  response.json({ ticket: ticketSummary(updated), allowedSteps: ['rpc', 'documentos'] });
});

function rpcResult(id: string): RpcResult {
  const row = db.prepare(`SELECT status, response_json, queried_at, error_json
    FROM rpc_profiles WHERE request_id = ?`).get(id) as {
      status: RpcResult['status']; response_json: string | null; queried_at: string | null; error_json: string | null;
    } | undefined;
  const savedError = row?.error_json ? JSON.parse(row.error_json) as { message?: string; retryAfterSeconds?: number } : null;
  return {
    status: row?.status ?? 'sin_consultar',
    profile: row?.response_json ? JSON.parse(row.response_json) as RpcProfile : null,
    queriedAt: row?.queried_at ?? null,
    error: savedError?.message ?? null,
    retryAfterSeconds: savedError?.retryAfterSeconds ?? null,
  };
}
function persistRpc(id: string, status: RpcResult['status'], profile: RpcProfile | null,
  error: { message: string; retryAfterSeconds?: number } | null, actorId: string) {
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO rpc_profiles (request_id, response_json, response_type, queried_at, status, error_json)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(request_id) DO UPDATE SET
      response_json = excluded.response_json, response_type = excluded.response_type,
      queried_at = excluded.queried_at, status = excluded.status, error_json = excluded.error_json`).run(
      id, profile ? JSON.stringify(profile) : null,
      status === 'completa' || status === 'parcial' ? status : null,
      now, status, error ? JSON.stringify(error) : null,
    );
    db.prepare(`UPDATE requests SET rpc_status = ?, niva_company_id = ?, updated_at = ? WHERE id = ?`).run(
      status, profile ? nonempty(profile.id) : null, now, id,
    );
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, 'consulta_rpc', ?, ?)`).run(randomUUID(), id, actorId, JSON.stringify({ status }), now);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const rpcFlights = new Map<string, Promise<RpcResult>>();
async function lookupRpc(row: TicketRow, userId: string): Promise<RpcResult> {
  const existing = rpcFlights.get(row.id);
  if (existing) return existing;
  const operation = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await nivaRequest(`/rpc/companies/lookup?rfc=${encodeURIComponent(row.rfc)}&fast=false`);
        if (result.status === 202) {
          persistRpc(row.id, 'pendiente', null, null, userId);
          return rpcResult(row.id);
        }
        if (!isRecord(result.payload)) throw new NivaError(502, 'NIVA devolvió un perfil inválido');
        const profile = result.payload as RpcProfile;
        const complete = isRecord(profile.registration_details) && isRecord(profile.tax_status)
          && Array.isArray(profile.owners) && Array.isArray(profile.legal_representatives)
          && Array.isArray(profile.documents);
        persistRpc(row.id, complete ? 'completa' : 'parcial', profile, null, userId);
        return rpcResult(row.id);
      } catch (e) {
        const error = e instanceof NivaError ? e : new NivaError(502, 'Error inesperado al consultar NIVA');
        if (error.status === 503 && attempt < 2 && (error.retryAfterSeconds ?? 0) <= 30) {
          await new Promise((resolveDelay) => setTimeout(resolveDelay, (error.retryAfterSeconds ?? 2) * 1000));
          continue;
        }
        if (error.status === 504 && attempt < 1) continue;
        const message = error.status === 422 && /multiple companies/i.test(error.message)
          ? 'Hay varias empresas para este RFC. La resolución por ID está pendiente; no se puede continuar automáticamente.'
          : error.message;
        persistRpc(row.id, error.status === 404 ? 'ausente' : 'error', null,
          { message, retryAfterSeconds: error.retryAfterSeconds }, userId);
        return rpcResult(row.id);
      }
    }
    return rpcResult(row.id);
  })();
  rpcFlights.set(row.id, operation);
  try { return await operation; } finally { rpcFlights.delete(row.id); }
}
app.get('/api/tickets/:id/rpc', requireAdvisor, (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  response.json(rpcResult(row.id));
});
app.post('/api/tickets/:id/rpc/lookup', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const row = findOwnedTicket(request.params.id, user.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (row.status !== 'en_captura' || row.niva_submission_id) {
    response.status(409).json({ error: 'La consulta RPC ya no está disponible' }); return;
  }
  try { response.json(await lookupRpc(row, user.id)); }
  catch { response.status(500).json({ error: 'No se pudo guardar la consulta RPC' }); }
});

type SubmissionReply = { id: string; status: string };
const submissionFlights = new Map<string, Promise<TicketSummary>>();
async function createSubmission(row: TicketRow, user: UserRow, manualLegalName: string | null): Promise<TicketSummary> {
  const running = submissionFlights.get(row.id);
  if (running) return running;
  const operation = (async () => {
    const latest = findOwnedTicket(row.id, user.id)!;
    if (latest.niva_submission_id) return ticketSummary(latest);
    const rpc = rpcResult(row.id);
    if (!['completa', 'parcial', 'ausente'].includes(rpc.status))
      throw new NivaError(409, 'La consulta RPC debe terminar antes de continuar');
    const legalName = nonempty(rpc.profile?.legal_name) ?? manualLegalName;
    if (!legalName) throw new NivaError(400, 'Ingresa la razón social para continuar');
    let submission: SubmissionReply | null = null;
    try {
      const found = await nivaRequest(`/submissions/${encodeURIComponent(row.id)}`, { timeoutMs: 20_000 });
      if (isRecord(found.payload)) submission = found.payload as SubmissionReply;
    } catch (e) {
      if (!(e instanceof NivaError) || e.status !== 404) throw e;
    }
    if (!submission) {
      try {
        const created = await nivaRequest('/submissions', { method: 'POST', timeoutMs: 30_000,
          body: {
            country_code: 'mx', business_type: 'legal_entity', tax_id_number: row.rfc,
            legal_name: legalName,
            ...(nonempty(rpc.profile?.name) ? { trade_name: nonempty(rpc.profile?.name) } : {}),
            external_id: row.id,
            applicant: { first_name: user.first_name, last_name: user.last_name, email: user.email },
          },
        });
        if (isRecord(created.payload)) submission = created.payload as SubmissionReply;
      } catch (e) {
        if (!(e instanceof NivaError) || ![422, 500, 502, 503, 504].includes(e.status)) throw e;
        try {
          const recovered = await nivaRequest(`/submissions/${encodeURIComponent(row.id)}`, { timeoutMs: 20_000 });
          if (isRecord(recovered.payload)) submission = recovered.payload as SubmissionReply;
        } catch { /* The caller can retry; external_id prevents another submission. */ }
        if (!submission) throw e;
      }
    }
    if (!submission || !nonempty(submission.id) || !submission.id.startsWith('sub_'))
      throw new NivaError(502, 'NIVA no devolvió un ID de submission válido');
    if (!submission.status || submission.status !== 'pending')
      throw new NivaError(409, 'La submission recuperada no está pendiente');
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(`UPDATE requests SET niva_submission_id = ?, niva_status = 'pending',
        manual_legal_name = ?, current_step = 'documentos', updated_at = ? WHERE id = ? AND niva_submission_id IS NULL`).run(
        submission.id, nonempty(rpc.profile?.legal_name) ? null : legalName, now, row.id,
      );
      db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, created_at)
        VALUES (?, ?, ?, 'submission_creada', ?)`).run(randomUUID(), row.id, user.id, now);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return ticketSummary(findOwnedTicket(row.id, user.id)!);
  })();
  submissionFlights.set(row.id, operation);
  try { return await operation; } finally { submissionFlights.delete(row.id); }
}
app.post('/api/tickets/:id/submission', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const row = findOwnedTicket(request.params.id, user.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (row.status !== 'en_captura') { response.status(409).json({ error: 'La solicitud ya no está en captura' }); return; }
  const legalName = request.body && typeof request.body.legalName === 'string'
    ? nonempty(request.body.legalName) : null;
  if (legalName && legalName.length > 255) { response.status(400).json({ error: 'Razón social demasiado larga' }); return; }
  try { response.json(await createSubmission(row, user, legalName)); }
  catch (e) { response.status(e instanceof NivaError && e.status < 500 ? e.status : 502)
    .json({ error: e instanceof Error ? e.message : 'No se pudo crear la submission' }); }
});

app.get('/api/hello', (_request, response) => {
  response.json({ message: 'Hola mundo desde la API' });
});

app.listen(port, '127.0.0.1', () => {
  console.log('API disponible en http://127.0.0.1:' + port);
});
