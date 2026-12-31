import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContinuation, createSubmission, createTicket, deleteTicket, getRpc, getTicket, getSubmissionChecks, getTicketHistory, listTickets, lookupRpc, refreshTicket, revokeContinuation, updateTicket, listDocuments, importRpcDocument, uploadManualDocument, deleteDocument, runVerification } from '../api/tickets';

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
export function useSubmissionChecks(id: string, enabled: boolean) {
  return useQuery({ queryKey: ['tickets', 'checks', id], queryFn: () => getSubmissionChecks(id), enabled });
}
export function useTicketHistory(id: string, enabled: boolean) {
  return useQuery({ queryKey: ['tickets', 'history', id], queryFn: () => getTicketHistory(id), enabled });
}
export function useRefreshTicket(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: () => refreshTicket(id), onSuccess: async (result) => {
    client.setQueryData(ticketKeys.detail(id), result.ticket);
    client.setQueryData(['tickets', 'checks', id], result.checks);
    await Promise.all([
      client.invalidateQueries({ queryKey: ticketKeys.all }),
      client.invalidateQueries({ queryKey: ['tickets', 'history', id] }),
    ]);
  } });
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
      void client.invalidateQueries({ queryKey: ['rpc', ticket.id] });
      void client.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
}
export function useRpc(id: string) {
  return useQuery({ queryKey: ['rpc', id], queryFn: () => getRpc(id) });
}
export function useDocuments(id: string) {
  return useQuery({ queryKey: ['documents', id], queryFn: () => listDocuments(id) });
}
export function useImportRpcDocument(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: ({ documentId }: { documentId: string }) => importRpcDocument(id, documentId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['documents', id] }) });
}
export function useUploadManualDocument(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: uploadManualDocument.bind(null, id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['documents', id] }) });
}
export function useDeleteDocument(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (documentId: string) => deleteDocument(id, documentId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['documents', id] }) });
}
export function useLookupRpc() {
  const client = useQueryClient();
  return useMutation({ mutationFn: lookupRpc, onSuccess: async (_result, id) => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['rpc', id] }),
      client.invalidateQueries({ queryKey: ticketKeys.detail(id) }),
      client.invalidateQueries({ queryKey: ticketKeys.all }),
    ]);
  } });
}
export function useCreateSubmission() {
  const client = useQueryClient();
  return useMutation({ mutationFn: ({ id, legalName }: { id: string; legalName: string }) => createSubmission(id, legalName),
    onSuccess: (ticket) => {
      client.setQueryData(ticketKeys.detail(ticket.id), ticket);
      void client.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
}
export function useRunVerification() {
  const client = useQueryClient();
  return useMutation({ mutationFn: runVerification, onSuccess: async (ticket) => {
    client.setQueryData(ticketKeys.detail(ticket.id), ticket);
    await client.invalidateQueries({ queryKey: ticketKeys.all });
  } });
}
export function useCreateContinuation() {
  return useMutation({ mutationFn: createContinuation });
}
export function useRevokeContinuation() {
  return useMutation({ mutationFn: revokeContinuation });
}
