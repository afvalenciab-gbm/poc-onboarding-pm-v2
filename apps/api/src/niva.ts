type NivaBody = Record<string, unknown> | null;

export class NivaError extends Error {
  constructor(readonly status: number, message: string, readonly details?: NivaBody, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

function responseErrorMessage(payload: NivaBody): string | null {
  if (!payload) return null;
  const errors = Array.isArray(payload.errors) ? payload.errors.map((item) => {
    if (typeof item === 'string') return item;
    if (!isRecord(item)) return '';
    const field = nonempty(item.field);
    const message = nonempty(item.message);
    return [field, message].filter(Boolean).join(': ');
  }).filter(Boolean).join('; ') : '';
  const message = nonempty(payload.message);
  if (errors && message) return `${message} (${errors})`;
  if (message || errors) return message || errors;
  return isRecord(payload.details) ? JSON.stringify(payload.details) : null;
}

function logNiva(event: Record<string, unknown>) {
  if (process.env.NIVA_DEBUG_LOG?.trim().toLowerCase() !== 'true') return;
  console.log(`[NIVA] ${JSON.stringify({ at: new Date().toISOString(), ...event })}`);
}

function config() {
  const base = process.env.NIVA_BASE_URL?.trim();
  const key = process.env.NIVA_API_KEY?.trim();
  if (!base || !key) throw new NivaError(503, 'La conexión con NIVA no está configurada');
  return { base: base.replace(/\/+$/, ''), key };
}

export async function nivaRequest(path: string, options: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; timeoutMs?: number } = {}) {
  const { base, key } = config();
  const method = options.method ?? 'GET';
  const url = `${base}${path}`;
  const startedAt = Date.now();
  logNiva({ direction: 'request', method, url, body: options.body ?? null });
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { apiKey: key, 'Accept-Language': 'es', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? 130_000),
    });
  } catch (error) {
    logNiva({ direction: 'error', method, url, durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error) });
    throw new NivaError(504, error instanceof Error && error.name === 'TimeoutError'
      ? 'NIVA tardó demasiado en responder' : 'No se pudo conectar con NIVA');
  }
  const payload = await response.json().catch(() => null) as NivaBody;
  const retryAfter = Number(response.headers.get('Retry-After'));
  logNiva({ direction: 'response', method, url, status: response.status,
    durationMs: Date.now() - startedAt, retryAfter: response.headers.get('Retry-After'), body: payload });
  if (!response.ok) {
    throw new NivaError(response.status, responseErrorMessage(payload) || `NIVA respondió ${response.status}`,
      payload, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined);
  }
  return { status: response.status, payload };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function nonempty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
