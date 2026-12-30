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

export async function downloadRpcFile(documentId: string): Promise<{ bytes: Buffer; contentType: string }> {
  const { base, key } = config();
  let response: Response;
  try {
    response = await fetch(`${base}/rpc/documents/${encodeURIComponent(documentId)}/file`, {
      headers: { apiKey: key, 'Accept-Language': 'es' },
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new NivaError(504, error instanceof Error && error.name === 'TimeoutError'
      ? 'NIVA tardó demasiado en preparar el archivo RPC' : 'No se pudo conectar con NIVA para descargar el archivo RPC');
  }
  if (response.status === 302) {
    const location = response.headers.get('location');
    if (!location) throw new NivaError(502, 'NIVA redirigió la descarga sin indicar el archivo');
    let file: Response;
    try { file = await fetch(location, { signal: AbortSignal.timeout(60_000) }); }
    catch { throw new NivaError(502, 'No se pudo recuperar el archivo temporal del RPC'); }
    if (!file.ok) throw new NivaError(502, `El almacenamiento temporal respondió ${file.status}`);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!bytes.length || bytes.length > 100 * 1024 * 1024) throw new NivaError(502, 'El archivo RPC está vacío o supera 100 MB');
    return { bytes, contentType: file.headers.get('content-type')?.split(';')[0] || 'application/pdf' };
  }
  const payload = await response.json().catch(() => null) as NivaBody;
  if (response.status === 404) throw new NivaError(404, responseErrorMessage(payload) || 'El archivo RPC aún no está disponible');
  if (response.status === 401) throw new NivaError(502, 'NIVA rechazó las credenciales para descargar el archivo RPC');
  if (response.status >= 500) throw new NivaError(502, 'NIVA no pudo preparar el archivo RPC; intenta más tarde');
  throw new NivaError(502, responseErrorMessage(payload) || `NIVA respondió ${response.status} al descargar el archivo RPC`);
}

export async function uploadNivaFile(submissionId: string, fields: Record<string, string>, fileName: string, contentType: string, bytes: Buffer, extraFiles: Array<{ fileName: string; contentType: string; bytes: Buffer }> = []) {
  const { base, key } = config();
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  const fileBytes = new Uint8Array(bytes.length);
  fileBytes.set(bytes);
  if (fields.sides === 'both') {
    form.append('files[]', new Blob([fileBytes.buffer], { type: contentType }), fileName);
    for (const extra of extraFiles) { const value = new Uint8Array(extra.bytes.length); value.set(extra.bytes); form.append('files[]', new Blob([value.buffer], { type: extra.contentType }), extra.fileName); }
  } else form.append('file', new Blob([fileBytes.buffer], { type: contentType }), fileName);
  let response: Response;
  try {
    response = await fetch(`${base}/submissions/${encodeURIComponent(submissionId)}/documents`, {
      method: 'POST', headers: { apiKey: key, 'Accept-Language': 'es' }, body: form,
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    throw new NivaError(504, error instanceof Error && error.name === 'TimeoutError'
      ? 'NIVA tardó demasiado en validar el documento' : 'No se pudo cargar el documento a NIVA');
  }
  const payload = await response.json().catch(() => null) as NivaBody;
  if (!response.ok) throw new NivaError(response.status, responseErrorMessage(payload) || `NIVA respondió ${response.status} al cargar el documento`, payload);
  if (!isRecord(payload) || !nonempty(payload.id)) throw new NivaError(502, 'NIVA no devolvió el documento cargado');
  return payload;
}

export async function nivaRequest(path: string, options: { method?: 'GET' | 'POST' | 'DELETE'; body?: Record<string, unknown>; timeoutMs?: number } = {}) {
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
