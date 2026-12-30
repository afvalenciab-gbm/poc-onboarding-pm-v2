import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContinuation, createTicket, deleteTicket, getTicket, listTickets, revokeContinuation, updateTicket } from '../api/tickets';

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
export function useDeleteTicket() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: deleteTicket,
    onSuccess: async (_result, id) => {
      client.removeQueries({ queryKey: ticketKeys.detail(id) });
      await client.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
}
export function useCreateTicket() {
  const client = useQueryClient();
  return useMutation({ mutationFn: ({ input, key }: { input: Parameters<typeof createTicket>[0]; key: string }) => createTicket(input, key),
    onSuccess: (ticket) => {
      client.setQueryData(ticketKeys.detail(ticket.id), ticket);
      void client.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
}
export function useUpdateTicket() {
  const client = useQueryClient();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: Parameters<typeof updateTicket>[1] }) => updateTicket(id, input),
    onSuccess: (ticket) => {
      client.setQueryData(ticketKeys.detail(ticket.id), ticket);
      void client.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
}
export function useCreateContinuation() {
  return useMutation({ mutationFn: createContinuation });
}
export function useRevokeContinuation() {
  return useMutation({ mutationFn: revokeContinuation });
}
