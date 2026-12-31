import express from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { openDatabase, seedAdvisor, verifyPassword } from '@onboarding/database';
import {
  isLoginInput,
  isDraftInput,
  normalizeRfc,
  type Advisor,
  type TicketListResponse,
  type TicketSummary,
  type SubmissionCheck,
  type SubmissionChecksResponse,
  type TicketRefreshResponse,
  type AuditEventDto,
  type RpcResult,
  type RpcProfile,
} from '@onboarding/contracts';
import { downloadRpcFile, isRecord, nivaRequest, NivaError, nonempty, uploadNivaFile } from './niva';
import { classifyRpcDocumentType, documentUploadTypes, type DocumentClass } from '@onboarding/contracts';

try {
  loadEnvFile(resolve(__dirname, '../../../.env'));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const app = express();
const port = Number(process.env.API_PORT ?? 3001);
const db = openDatabase();
seedAdvisor(db, process.env.ADVISOR_TEST_PASSWORD || 'gbm4a1234');
app.use(express.json({ limit: '32mb' }));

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

function mapNivaStatus(status: string): TicketSummary['nivaStatus'] {
  return status === 'needs_review' || status === 'approved' || status === 'rejected' ? status : null;
}
function saveNivaResult(row: TicketRow, nivaStatus: string, eventAt: string, actorUserId: string | null): void {
  const mapped = mapNivaStatus(nivaStatus);
  if (!mapped) return;
  if (row.niva_status === 'approved' || row.niva_status === 'rejected') return;
  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE requests SET status = 'en_revision', niva_status = ?, updated_at = ? WHERE id = ?`)
      .run(mapped, eventAt, row.id);
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, 'resultado_niva', ?, ?)`).run(randomUUID(), row.id, actorUserId,
        JSON.stringify({ nivaStatus: mapped }), eventAt);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

app.post('/api/webhooks/niva', (request, response) => {
  const body: unknown = request.body;
  if (!isRecord(body) || typeof body.event !== 'string' || !isRecord(body.payload)
    || typeof body.timestamp !== 'string' || !body.timestamp.trim()) {
    response.status(200).json({ received: true }); return;
  }
  if (body.event !== 'submission.status_updated') {
    response.status(200).json({ received: true }); return;
  }
  const submissionId = nonempty(body.payload.id);
  const nivaStatus = nonempty(body.payload.status);
  if (!submissionId || !nivaStatus) {
    response.status(400).json({ error: 'El evento requiere payload.id y payload.status' }); return;
  }
  const mapped = mapNivaStatus(nivaStatus);
  if (!mapped) { response.status(200).json({ received: true }); return; }
  const row = db.prepare(`${ticketSelect} WHERE r.niva_submission_id = ?`).get(submissionId) as TicketRow | undefined;
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  const eventAt = body.timestamp;
  try {
    saveNivaResult(row, nivaStatus, eventAt, null);
    response.status(200).json({ received: true });
  } catch { response.status(500).json({ error: 'No se pudo actualizar el estado de la solicitud' }); }
});

function findOwnedTicket(id: string, userId: string): TicketRow | undefined {
  return db.prepare(`${ticketSelect} WHERE r.id = ? AND r.creator_user_id = ?`)
    .get(id, userId) as TicketRow | undefined;
}
function normalizeChecks(payload: unknown): SubmissionCheck[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((value): SubmissionCheck[] => {
    if (!isRecord(value) || typeof value.name !== 'string' || typeof value.message !== 'string'
      || !['pass', 'fail', 'warn', 'unverified'].includes(String(value.outcome))) return [];
    return [{ name: value.name, outcome: value.outcome as SubmissionCheck['outcome'], message: value.message }];
  });
}
async function loadSubmissionChecks(submissionId: string): Promise<SubmissionChecksResponse> {
  try {
    const result = await nivaRequest(`/submissions/${encodeURIComponent(submissionId)}/checks`, { timeoutMs: 20_000 });
    return { status: 'available', checks: normalizeChecks(result.payload) };
  } catch (error) {
    if (error instanceof NivaError && error.status === 400) return { status: 'pending', checks: [] };
    throw error;
  }
}
app.get('/api/tickets/:id/checks', requireAdvisor, async (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (!row.niva_submission_id) { response.json({ status: 'pending', checks: [] } satisfies SubmissionChecksResponse); return; }
  try { response.json(await loadSubmissionChecks(row.niva_submission_id)); }
  catch (error) { response.status(error instanceof NivaError && error.status < 500 ? error.status : 502)
    .json({ error: error instanceof Error ? error.message : 'No se pudieron consultar los checks' }); }
});
app.get('/api/tickets/:id/history', requireAdvisor, (request, response) => {
  const row = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  const events = db.prepare(`SELECT e.id, e.event_type, e.details_json, e.created_at,
    u.first_name || ' ' || u.last_name AS actor_name FROM audit_events e
    LEFT JOIN users u ON u.id = e.actor_user_id WHERE e.request_id = ? ORDER BY e.created_at DESC, e.id DESC`)
    .all(row.id) as Array<{ id: string; event_type: string; details_json: string | null; created_at: string; actor_name: string | null }>;
  response.json(events.map((event): AuditEventDto => ({ id: event.id, eventType: event.event_type,
    details: event.details_json ? JSON.parse(event.details_json) : null, actorName: event.actor_name, createdAt: event.created_at })));
});
app.post('/api/tickets/:id/refresh', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const row = findOwnedTicket(request.params.id, user.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (!row.niva_submission_id) { response.status(409).json({ error: 'La solicitud todavía no tiene una submission de NIVA' }); return; }
  try {
    const submissionResult = await nivaRequest(`/submissions/${encodeURIComponent(row.niva_submission_id)}`, { timeoutMs: 20_000 });
    const submission = submissionResult.payload;
    if (isRecord(submission) && typeof submission.status === 'string') {
      const mapped = mapNivaStatus(submission.status);
      if (mapped) saveNivaResult(row, submission.status, nonempty(submission.updated_at) ?? new Date().toISOString(), user.id);
      else if (['pending', 'processing', 'pending_rfi'].includes(submission.status)
        && row.niva_status !== 'approved' && row.niva_status !== 'rejected') {
        const now = nonempty(submission.updated_at) ?? new Date().toISOString();
        db.prepare(`UPDATE requests SET niva_status = ?,
          status = CASE WHEN ? = 'processing' AND status = 'en_captura' THEN 'procesando' ELSE status END,
          updated_at = ? WHERE id = ?`).run(submission.status, submission.status, now, row.id);
      }
    }
    const checks = await loadSubmissionChecks(row.niva_submission_id);
    const updated = findOwnedTicket(row.id, user.id)!;
    response.json({ ticket: ticketSummary(updated), checks } satisfies TicketRefreshResponse);
  } catch (error) {
    response.status(error instanceof NivaError && error.status < 500 ? error.status : 502)
      .json({ error: error instanceof Error ? error.message : 'No se pudo actualizar la solicitud' });
  }
});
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
  if (row.status !== 'en_captura') {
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

const verificationFlights = new Map<string, Promise<TicketSummary>>();
async function runVerification(row: TicketRow, user: UserRow): Promise<TicketSummary> {
  const active = verificationFlights.get(row.id);
  if (active) return active;
  const operation = (async () => {
    const latest = findOwnedTicket(row.id, user.id)!;
    if (latest.status === 'procesando' || latest.status === 'en_revision') return ticketSummary(latest);
    if (latest.status !== 'en_captura') throw new NivaError(409, 'La solicitud ya no está en captura');
    if (!latest.niva_submission_id) throw new NivaError(409, 'La solicitud no tiene una submission de NIVA');
    if (requestConfirmation(latest.id) !== true) throw new NivaError(400, 'Confirma que la información es válida y está actualizada');
    if (!['pending', 'pending_rfi'].includes(latest.niva_status ?? ''))
      throw new NivaError(409, 'La submission debe estar pendiente para iniciar la verificación');
    const usableDocuments = db.prepare(`SELECT class FROM documents WHERE request_id = ? AND status = 'valido'
      AND validation_status = 'valid'`).all(latest.id) as Array<{ class: string }>;
    if (!usableDocuments.length) throw new NivaError(422, 'Carga al menos un documento válido antes de enviar');
    if (!usableDocuments.some((document) => document.class === 'acta_constitutiva'))
      throw new NivaError(422, 'Carga un acta constitutiva utilizable antes de enviar');

    let submission: SubmissionReply | null = null;
    try {
      const current = await nivaRequest(`/submissions/${encodeURIComponent(latest.niva_submission_id)}`, { timeoutMs: 20_000 });
      if (isRecord(current.payload)) submission = current.payload as SubmissionReply;
    } catch { /* The run endpoint remains the source of the actionable error. */ }
    if (submission?.status !== 'processing') {
      const result = await nivaRequest(`/submissions/${encodeURIComponent(latest.niva_submission_id)}/run`, {
        method: 'POST', timeoutMs: 30_000,
      });
      submission = isRecord(result.payload) ? result.payload as SubmissionReply : null;
    }
    if (!submission || submission.status !== 'processing')
      throw new NivaError(502, 'NIVA no confirmó el inicio de la verificación');
    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(`UPDATE requests SET status = 'procesando', niva_status = 'processing', current_step = 'contrato', updated_at = ?
        WHERE id = ? AND status = 'en_captura'`).run(now, latest.id);
      db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
        VALUES (?, ?, ?, 'verificacion_enviada', ?, ?)`).run(randomUUID(), latest.id, user.id,
        JSON.stringify({ nivaSubmissionId: latest.niva_submission_id, confirmedAt: confirmationRecord(latest.id)?.truth_confirmed_at }), now);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return ticketSummary(findOwnedTicket(latest.id, user.id)!);
  })();
  verificationFlights.set(row.id, operation);
  try { return await operation; } finally { verificationFlights.delete(row.id); }
}
function requestConfirmation(id: string): boolean {
  const row = confirmationRecord(id);
  return Boolean(row?.truth_confirmed_at && row.truth_confirmed_by);
}
function confirmationRecord(id: string): { truth_confirmed_at: string | null; truth_confirmed_by: string | null } | undefined {
  return db.prepare('SELECT truth_confirmed_at, truth_confirmed_by FROM requests WHERE id = ?')
    .get(id) as { truth_confirmed_at: string | null; truth_confirmed_by: string | null } | undefined;
}
app.post('/api/tickets/:id/run', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const row = findOwnedTicket(request.params.id, user.id);
  if (!row) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (request.body?.confirmed !== true) { response.status(400).json({ error: 'Confirma que la información es válida y está actualizada' }); return; }
  const now = new Date().toISOString();
  db.prepare(`UPDATE requests SET truth_confirmed_at = COALESCE(truth_confirmed_at, ?),
    truth_confirmed_by = COALESCE(truth_confirmed_by, ?), updated_at = ? WHERE id = ? AND status = 'en_captura'`)
    .run(now, user.id, now, row.id);
  db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, created_at)
    SELECT ?, ?, ?, 'veracidad_confirmada', ? WHERE NOT EXISTS
    (SELECT 1 FROM audit_events WHERE request_id = ? AND event_type = 'veracidad_confirmada')`)
    .run(randomUUID(), row.id, user.id, now, row.id);
  try { response.json(await runVerification(row, user)); }
  catch (error) { response.status(error instanceof NivaError ? error.status : 502)
    .json({ error: error instanceof Error ? error.message : 'No se pudo iniciar la verificación' }); }
});

const rpcDocumentFlights = new Map<string, Promise<unknown>>();
app.get('/api/tickets/:id/documents', requireAdvisor, (request, response) => {
  const ticket = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!ticket) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  const rows = db.prepare(`SELECT id, class, source, rpc_document_id, niva_document_id, file_name,
    status, validation_status, extraction_json, validation_errors_json, created_at FROM documents
    WHERE request_id = ? ORDER BY created_at, id`).all(ticket.id) as Array<Record<string, unknown>>;
  response.json(rows.map((row) => ({ id: row.id, class: row.class, source: row.source,
    rpcDocumentId: row.rpc_document_id, nivaDocumentId: row.niva_document_id, fileName: row.file_name,
    status: row.status, validationStatus: row.validation_status,
    extractedData: row.extraction_json ? JSON.parse(String(row.extraction_json)) : null,
    validationErrors: row.validation_errors_json ? JSON.parse(String(row.validation_errors_json)) : [],
    createdAt: row.created_at })));
});
app.get('/api/tickets/:id/documents/:documentId/file', requireAdvisor, (request, response) => {
  const ticket = findOwnedTicket(request.params.id, sessionUser(request)!.id);
  if (!ticket) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  const row = db.prepare('SELECT file_name, mime_type, internal_path FROM documents WHERE id = ? AND request_id = ?')
    .get(request.params.documentId, ticket.id) as { file_name: string | null; mime_type: string | null; internal_path: string | null } | undefined;
  if (!row?.internal_path) { response.status(404).json({ error: 'Archivo no disponible' }); return; }
  const dataRoot = resolve(process.env.APP_DATA_DIR || './data');
  const path = resolve(dataRoot, row.internal_path);
  const relativePath = relative(resolve(dataRoot, 'uploads'), path);
  if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) { response.status(400).json({ error: 'Ruta de archivo inválida' }); return; }
  try {
    response.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    response.setHeader('Content-Disposition', `attachment; filename="${(row.file_name || 'documento').replace(/["\r\n]/g, '_')}"`);
    response.send(readFileSync(path));
  } catch { response.status(404).json({ error: 'Archivo no disponible' }); }
});
app.delete('/api/tickets/:id/documents/:documentId', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const ticket = findOwnedTicket(request.params.id, user.id);
  if (!ticket) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  const document = db.prepare(`SELECT id, niva_document_id, person_id FROM documents WHERE id = ? AND request_id = ?`)
    .get(request.params.documentId, ticket.id) as { id: string; niva_document_id: string | null; person_id: string | null } | undefined;
  if (!document) { response.status(404).json({ error: 'Documento no encontrado' }); return; }
  const nivaDocumentId = document.niva_document_id ?? (document.person_id
    ? (db.prepare('SELECT niva_document_id FROM documents WHERE request_id = ? AND person_id = ? AND niva_document_id IS NOT NULL').get(ticket.id, document.person_id) as { niva_document_id: string } | undefined)?.niva_document_id
    : null);
  if (nivaDocumentId && ticket.niva_submission_id) {
    try {
      await nivaRequest(`/submissions/${encodeURIComponent(ticket.niva_submission_id)}/documents/${encodeURIComponent(nivaDocumentId)}`, { method: 'DELETE' });
    } catch (error) {
      response.status(error instanceof NivaError ? error.status : 502)
        .json({ error: error instanceof Error ? error.message : 'No se pudo eliminar el documento de NIVA' });
      return;
    }
  }
  const rows = document.person_id
    ? db.prepare('SELECT id, internal_path FROM documents WHERE request_id = ? AND person_id = ?').all(ticket.id, document.person_id) as Array<{ id: string; internal_path: string | null }>
    : [{ id: document.id, internal_path: (db.prepare('SELECT internal_path FROM documents WHERE id = ?').get(document.id) as { internal_path: string | null }).internal_path }];
  for (const row of rows) {
    if (row.internal_path) { try { unlinkSync(resolve(process.env.APP_DATA_DIR || './data', row.internal_path)); } catch { /* File may already be missing. */ } }
  }
  const deleteRows = db.prepare('DELETE FROM documents WHERE request_id = ? AND id = ?');
  for (const row of rows) deleteRows.run(ticket.id, row.id);
  db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
    VALUES (?, ?, ?, 'documento_eliminado', ?, ?)`).run(randomUUID(), ticket.id, user.id,
    JSON.stringify({ localDocumentId: document.id, nivaDocumentId }), new Date().toISOString());
  response.status(204).end();
});
app.post('/api/tickets/:id/documents/rpc/:documentId/import', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const ticket = findOwnedTicket(request.params.id, user.id);
  if (!ticket) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (ticket.status !== 'en_captura' || !ticket.niva_submission_id) {
    response.status(409).json({ error: 'La solicitud debe tener una submission activa en captura' }); return;
  }
  const profile = rpcResult(ticket.id).profile;
  const rpcDocument = profile?.documents?.find((item) => item.id === request.params.documentId);
  const documentClass = classifyRpcDocumentType(rpcDocument?.document_type);
  if (!rpcDocument || !documentClass || !request.params.documentId.startsWith('mxd_')) {
    response.status(400).json({ error: 'El documento no pertenece al perfil RPC o su clasificación requiere revisión' }); return;
  }
  const existing = db.prepare('SELECT * FROM documents WHERE rpc_document_id = ?').get(request.params.documentId) as Record<string, unknown> | undefined;
  if (existing?.request_id === ticket.id && existing.status === 'valido') {
    response.json({ id: existing.id, class: existing.class, status: existing.status, validationStatus: existing.validation_status }); return;
  }
  const flightKey = `${ticket.id}:${request.params.documentId}`;
  const running = rpcDocumentFlights.get(flightKey);
  if (running) { try { response.json(await running); } catch (error) { response.status(error instanceof NivaError ? error.status : 502).json({ error: error instanceof Error ? error.message : 'No se pudo importar el documento' }); } return; }
  const operation = (async () => {
    const downloaded = await downloadRpcFile(request.params.documentId);
    if (!downloaded.contentType.toLowerCase().includes('pdf')) throw new NivaError(415, 'El archivo del RPC no es PDF');
    const mapping = documentUploadTypes[documentClass as DocumentClass];
    const fileName = `${documentClass}-${request.params.documentId}.pdf`;
    const relativePath = `uploads/${randomUUID()}.pdf`;
    const fullPath = resolve(process.env.APP_DATA_DIR || './data', relativePath);
    mkdirSync(resolve(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, downloaded.bytes, { flag: 'wx' });
    let uploaded: Record<string, unknown>;
    try {
      uploaded = await uploadNivaFile(ticket.niva_submission_id!, {
        country_code: 'mx', document_type: mapping.nivaType, document_subtype: mapping.nivaSubtype,
        external_id: request.params.documentId,
      }, fileName, downloaded.contentType, downloaded.bytes);
    } catch (error) {
      try { unlinkSync(fullPath); } catch { /* Preserve the primary upload error. */ }
      throw error;
    }
    const validationStatus = nonempty(uploaded.validation_status);
    const valid = validationStatus === 'valid';
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO documents (id, request_id, source, class, niva_type, niva_subtype,
      rpc_document_id, niva_document_id, file_name, mime_type, file_size, internal_path, status,
      validation_status, validation_errors_json, extraction_json, parent_document_id, created_at, updated_at)
      VALUES (?, ?, 'rpc', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(rpc_document_id) DO UPDATE SET niva_document_id=excluded.niva_document_id,
      file_name=excluded.file_name, mime_type=excluded.mime_type, file_size=excluded.file_size,
      internal_path=excluded.internal_path, status=excluded.status, validation_status=excluded.validation_status,
      validation_errors_json=excluded.validation_errors_json, extraction_json=excluded.extraction_json,
      parent_document_id=excluded.parent_document_id, updated_at=excluded.updated_at`).run(
      id, ticket.id, documentClass, mapping.nivaType, mapping.nivaSubtype, request.params.documentId,
      nonempty(uploaded.id), fileName, downloaded.contentType, downloaded.bytes.length, relativePath,
      valid ? 'valido' : 'invalido', validationStatus,
      JSON.stringify(uploaded.validation_errors ?? []), JSON.stringify(uploaded.data ?? null),
      nonempty(uploaded.parent_document_id), now, now,
    );
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, 'documento_rpc_importado', ?, ?)`).run(randomUUID(), ticket.id, user.id,
      JSON.stringify({ rpcDocumentId: request.params.documentId, nivaDocumentId: uploaded.id, documentClass, valid }), now);
    return { nivaDocumentId: uploaded.id, class: documentClass, status: valid ? 'valido' : 'invalido', validationStatus };
  })();
  rpcDocumentFlights.set(flightKey, operation);
  try { response.status(201).json(await operation); }
  catch (error) { response.status(error instanceof NivaError ? error.status : 502).json({ error: error instanceof Error ? error.message : 'No se pudo importar el documento' }); }
  finally { rpcDocumentFlights.delete(flightKey); }
});

app.post('/api/tickets/:id/documents', requireAdvisor, async (request, response) => {
  const user = sessionUser(request)!;
  const ticket = findOwnedTicket(request.params.id, user.id);
  if (!ticket) { response.status(404).json({ error: 'Solicitud no encontrada' }); return; }
  if (ticket.status !== 'en_captura' || !ticket.niva_submission_id) {
    response.status(409).json({ error: 'La solicitud debe tener una submission activa en captura' }); return;
  }
  const input = request.body as { documentClass?: unknown; ineMode?: unknown; validationName?: unknown; files?: unknown };
  const documentClass = input?.documentClass;
  if (typeof documentClass !== 'string' || !Object.hasOwn(documentUploadTypes, documentClass)) {
    response.status(400).json({ error: 'Tipo de documento no válido' }); return;
  }
  const ineMode = input?.ineMode;
  const validationName = typeof input?.validationName === 'string' ? input.validationName.trim() : '';
  if (documentClass === 'ine' && (!validationName || validationName.length > 200)) {
    response.status(400).json({ error: 'Selecciona o escribe el nombre de la persona titular de la INE' }); return;
  }
  const expectedFiles = documentClass === 'ine' && ineMode === 'separate' ? 2 : 1;
  if (documentClass === 'ine' && ineMode !== 'single' && ineMode !== 'separate') {
    response.status(400).json({ error: 'Selecciona si la INE está en un archivo o en dos lados separados' }); return;
  }
  if (!Array.isArray(input.files) || input.files.length !== expectedFiles) {
    response.status(400).json({ error: documentClass === 'ine' ? (ineMode === 'separate' ? 'Selecciona frente y reverso del INE' : 'Selecciona un archivo con ambos lados de la INE') : 'Selecciona un archivo' }); return;
  }
  const files: Array<{ name: string; type: string; bytes: Buffer }> = [];
  let totalSize = 0;
  for (const value of input.files) {
    if (!isRecord(value) || typeof value.name !== 'string' || typeof value.type !== 'string' || typeof value.contents !== 'string' ||
      !/^[\w .()\-]{1,180}$/.test(value.name) || !/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(value.type) ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.contents)) {
      response.status(400).json({ error: 'Archivo inválido. Usa PDF, JPG, PNG o WEBP.' }); return;
    }
    const bytes = Buffer.from(value.contents, 'base64'); totalSize += bytes.length;
    if (!bytes.length || bytes.length > 12 * 1024 * 1024) { response.status(413).json({ error: 'Cada archivo debe pesar máximo 12 MB' }); return; }
    files.push({ name: value.name, type: value.type, bytes });
  }
  if (totalSize > 20 * 1024 * 1024) { response.status(413).json({ error: 'El conjunto de archivos debe pesar máximo 20 MB' }); return; }
  const mapping = documentUploadTypes[documentClass as DocumentClass];
  const flightKey = `${ticket.id}:manual:${documentClass}:${files.map((file) => `${file.name}:${file.bytes.length}`).join('|')}`;
  if (rpcDocumentFlights.has(flightKey)) { response.status(409).json({ error: 'La carga ya está en proceso' }); return; }
  const operation = (async () => {
    const fields: Record<string, string> = { country_code: 'mx', document_type: mapping.nivaType, document_subtype: mapping.nivaSubtype };
    if (documentClass === 'ine') {
      fields.sides = 'both';
      fields['validation_inputs[name]'] = validationName;
    }
    const uploaded = await uploadNivaFile(ticket.niva_submission_id!, fields, files[0].name, files[0].type, files[0].bytes,
      files.slice(1).map((file) => ({ fileName: file.name, contentType: file.type, bytes: file.bytes })));
    const relativePath = `uploads/${randomUUID()}`;
    const fullPath = resolve(process.env.APP_DATA_DIR || './data', relativePath);
    mkdirSync(resolve(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, files[0].bytes, { flag: 'wx' });
    const validationStatus = nonempty(uploaded.validation_status); const valid = validationStatus === 'valid';
    const now = new Date().toISOString(); const id = randomUUID();
    const personId = files.length === 2 ? randomUUID() : null;
    db.prepare(`INSERT INTO documents (id, request_id, source, class, niva_type, niva_subtype, niva_document_id, person_id,
      file_name, mime_type, file_size, internal_path, status, validation_status, validation_errors_json,
      extraction_json, parent_document_id, created_at, updated_at) VALUES (?, ?, 'upload', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, ticket.id, documentClass, mapping.nivaType, mapping.nivaSubtype, nonempty(uploaded.id), personId, files[0].name,
      files[0].type, files[0].bytes.length, relativePath, valid ? 'valido' : 'invalido', validationStatus,
      JSON.stringify(uploaded.validation_errors ?? []), JSON.stringify(uploaded.data ?? null), nonempty(uploaded.parent_document_id), now, now);
    if (files.length === 2) {
      const backPath = `uploads/${randomUUID()}`;
      const backFullPath = resolve(process.env.APP_DATA_DIR || './data', backPath);
      writeFileSync(backFullPath, files[1].bytes, { flag: 'wx' });
      db.prepare(`INSERT INTO documents (id, request_id, source, class, niva_type, niva_subtype, person_id, file_name,
        mime_type, file_size, internal_path, status, validation_status, validation_errors_json, extraction_json,
        parent_document_id, created_at, updated_at) VALUES (?, ?, 'upload', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        randomUUID(), ticket.id, documentClass, mapping.nivaType, mapping.nivaSubtype, personId, files[1].name,
        files[1].type, files[1].bytes.length, backPath, valid ? 'valido' : 'invalido', validationStatus,
        JSON.stringify(uploaded.validation_errors ?? []), JSON.stringify(uploaded.data ?? null), nonempty(uploaded.parent_document_id), now, now);
    }
    db.prepare(`INSERT INTO audit_events (id, request_id, actor_user_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, 'documento_cargado', ?, ?)`).run(randomUUID(), ticket.id, user.id,
      JSON.stringify({ nivaDocumentId: uploaded.id, documentClass, fileNames: files.map((file) => file.name), valid }), now);
    return { nivaDocumentId: uploaded.id, class: documentClass, status: valid ? 'valido' : 'invalido', validationStatus };
  })();
  rpcDocumentFlights.set(flightKey, operation);
  try { response.status(201).json(await operation); }
  catch (error) { response.status(error instanceof NivaError ? error.status : 502).json({ error: error instanceof Error ? error.message : 'No se pudo cargar el documento' }); }
  finally { rpcDocumentFlights.delete(flightKey); }
});

app.get('/api/hello', (_request, response) => {
  response.json({ message: 'Hola mundo desde la API' });
});

app.listen(port, '127.0.0.1', () => {
  console.log('API disponible en http://127.0.0.1:' + port);
});
