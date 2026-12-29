import type { Advisor, LoginInput, SessionResponse } from '@onboarding/contracts';
import { HttpError, httpRequest } from '../../../shared/api/http';

export async function getSession(signal?: AbortSignal): Promise<Advisor | null> {
  try {
    const result = await httpRequest<SessionResponse>('/session', { signal });
    return result.advisor;
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) return null;
    throw error;
  }
}

export async function login(input: LoginInput): Promise<Advisor> {
  const result = await httpRequest<SessionResponse>('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return result.advisor;
}

export function logout(): Promise<void> {
  return httpRequest<void>('/session', { method: 'DELETE' });
}
