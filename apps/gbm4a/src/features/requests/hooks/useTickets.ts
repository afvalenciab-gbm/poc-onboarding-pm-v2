import { useQuery } from '@tanstack/react-query';
import { getTicket, listTickets } from '../api/tickets';

export const ticketKeys = {
  all: ['tickets'] as const,
  list: (rfc: string) => ['tickets', 'list', rfc] as const,
  detail: (id: string) => ['tickets', 'detail', id] as const,
};

export function useTickets(rfc: string, enabled: boolean) {
  const normalizedRfc = rfc.trim().toUpperCase();
  return useQuery({
    queryKey: ticketKeys.list(normalizedRfc),
    queryFn: ({ signal }) => listTickets(normalizedRfc, signal),
    enabled,
  });
}

export function useTicket(id: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ticketKeys.detail(id ?? ''),
    queryFn: ({ signal }) => getTicket(id!, signal),
    enabled: enabled && Boolean(id),
  });
}
