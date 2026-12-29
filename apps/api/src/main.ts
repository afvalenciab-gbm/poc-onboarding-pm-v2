import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { openDatabase, seedAdvisor, verifyPassword } from '@onboarding/database';
import {
  isLoginInput,
  type Advisor,
  type TicketListResponse,
  type TicketSummary,
} from '@onboarding/contracts';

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

app.get('/api/hello', (_request, response) => {
  response.json({ message: 'Hola mundo desde la API' });
});

app.listen(port, '127.0.0.1', () => {
  console.log('API disponible en http://127.0.0.1:' + port);
});
