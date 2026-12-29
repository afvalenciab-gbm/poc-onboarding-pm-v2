import type { TicketListResponse, TicketSummary } from '@onboarding/contracts';
import { httpRequest } from '../../../shared/api/http';

export function listTickets(rfc: string, signal?: AbortSignal): Promise<TicketListResponse> {
  return httpRequest<TicketListResponse>(`/tickets?rfc=${encodeURIComponent(rfc)}`, { signal });
}

export function getTicket(id: string, signal?: AbortSignal): Promise<TicketSummary> {
  return httpRequest<TicketSummary>(`/tickets/${encodeURIComponent(id)}`, { signal });
}
