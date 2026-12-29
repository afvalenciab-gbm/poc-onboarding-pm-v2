export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'HttpError';
  }
}

export async function httpRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...options,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('No se pudo conectar con la API');
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : 'La solicitud no pudo completarse';
    throw new HttpError(message, response.status);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}
