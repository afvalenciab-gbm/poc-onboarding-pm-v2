import type { AuditEventDto, ContinuationLinkResponse, DraftInput, RpcResult, SubmissionChecksResponse, TicketListResponse, TicketRefreshResponse, TicketSummary } from '@onboarding/contracts';
import { httpRequest } from '../../../shared/api/http';

export function listTickets(rfc: string, signal?: AbortSignal): Promise<TicketListResponse> {
  return httpRequest<TicketListResponse>(`/tickets?rfc=${encodeURIComponent(rfc)}`, { signal });
}

export function getTicket(id: string, signal?: AbortSignal): Promise<TicketSummary> {
  return httpRequest<TicketSummary>(`/tickets/${encodeURIComponent(id)}`, { signal });
}
export function getSubmissionChecks(id: string): Promise<SubmissionChecksResponse> {
  return httpRequest(`/tickets/${encodeURIComponent(id)}/checks`);
}
export function getTicketHistory(id: string): Promise<AuditEventDto[]> {
  return httpRequest(`/tickets/${encodeURIComponent(id)}/history`);
}
export function refreshTicket(id: string): Promise<TicketRefreshResponse> {
  return httpRequest(`/tickets/${encodeURIComponent(id)}/refresh`, { method: 'POST' });
}
export function deleteTicket(id: string): Promise<void> {
  return httpRequest<void>(`/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
export function createTicket(input: DraftInput, key: string): Promise<TicketSummary> {
  return httpRequest<TicketSummary>('/tickets', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });
}
export function updateTicket(id: string, input: DraftInput): Promise<TicketSummary> {
  return httpRequest<TicketSummary>(`/tickets/${encodeURIComponent(id)}/draft`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}
export function createContinuation(id: string): Promise<ContinuationLinkResponse> {
  return httpRequest<ContinuationLinkResponse>(`/tickets/${encodeURIComponent(id)}/continuation`, { method: 'POST' });
}
export function revokeContinuation(id: string): Promise<void> {
  return httpRequest<void>(`/tickets/${encodeURIComponent(id)}/continuation`, { method: 'DELETE' });
}
export function getRpc(id: string): Promise<RpcResult> {
  return httpRequest<RpcResult>(`/tickets/${encodeURIComponent(id)}/rpc`);
}
export function lookupRpc(id: string): Promise<RpcResult> {
  return httpRequest<RpcResult>(`/tickets/${encodeURIComponent(id)}/rpc/lookup`, { method: 'POST' });
}
export function createSubmission(id: string, legalName: string): Promise<TicketSummary> {
  return httpRequest<TicketSummary>(`/tickets/${encodeURIComponent(id)}/submission`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ legalName }),
  });
}
export function runVerification(id: string): Promise<TicketSummary> {
  return httpRequest<TicketSummary>(`/tickets/${encodeURIComponent(id)}/run`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: true }),
  });
}
export interface LocalDocument {
  id: string; class: string; source: 'rpc' | 'upload'; rpcDocumentId: string | null; nivaDocumentId: string | null;
  fileName: string | null; status: string; validationStatus: string | null; extractedData: unknown; validationErrors: unknown[];
}
export function listDocuments(id: string): Promise<LocalDocument[]> {
  return httpRequest<LocalDocument[]>(`/tickets/${encodeURIComponent(id)}/documents`);
}
export function importRpcDocument(id: string, documentId: string): Promise<{ nivaDocumentId: string; class: string; status: string; validationStatus: string | null }> {
  return httpRequest(`/tickets/${encodeURIComponent(id)}/documents/rpc/${encodeURIComponent(documentId)}/import`, { method: 'POST' });
}
export interface ManualUploadInput {
  documentClass: string;
  ineMode?: 'single' | 'separate';
  validationName?: string;
  files: Array<{ name: string; type: string; contents: string }>;
}
export function uploadManualDocument(id: string, input: ManualUploadInput) {
  return httpRequest<{ nivaDocumentId: string; class: string; status: string; validationStatus: string | null }>(
    `/tickets/${encodeURIComponent(id)}/documents`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) },
  );
}
export function deleteDocument(id: string, documentId: string): Promise<void> {
  return httpRequest<void>(`/tickets/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' });
}
export function documentFileUrl(id: string, documentId: string): string {
  return `/api/tickets/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/file`;
}
