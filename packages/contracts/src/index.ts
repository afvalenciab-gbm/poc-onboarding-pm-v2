export const ticketStatuses = ['en_captura', 'procesando', 'en_revision'] as const;
export type TicketStatus = (typeof ticketStatuses)[number];
export const nivaStatuses = [
  'pending',
  'processing',
  'needs_review',
  'pending_rfi',
  'approved',
  'rejected',
] as const;
export type NivaStatus = (typeof nivaStatuses)[number];
export const roles = ['advisor', 'legal', 'pld', 'onboarding'] as const;
export type Role = (typeof roles)[number];
export const areas = ['asesoria', 'legal', 'pld', 'onboarding'] as const;
export type Area = (typeof areas)[number];
export const rpcStatuses = [
  'sin_consultar',
  'pendiente',
  'completa',
  'parcial',
  'ausente',
  'error',
] as const;
export type RpcStatus = (typeof rpcStatuses)[number];
export const documentClasses = [
  'acta_constitutiva',
  'acta_asamblea',
  'poderes',
  'csf',
  'estado_cuenta',
  'domicilio',
  'ine',
] as const;
export type DocumentClass = (typeof documentClasses)[number];
export type DocumentSource = 'rpc' | 'upload';
export type DocumentStatus =
  | 'pendiente'
  | 'descargando'
  | 'cargando'
  | 'valido'
  | 'invalido'
  | 'error';
export interface Advisor {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
}
export interface SessionResponse {
  advisor: Advisor;
}
export interface LoginInput {
  email: string;
  password: string;
}
export interface Profiler {
  nationality: 'mx';
  product: 'cib';
  companyType: 'sociedad_mercantil';
}
export const profilerOptions = {
  nationality: [
    { value: 'mx', label: 'PM Mexicana', enabled: true },
    { value: 'foreign', label: 'PM Extranjera', enabled: false },
    { value: 'trust', label: 'Fideicomiso', enabled: false },
  ],
  product: [
    { value: 'cib', label: 'CIB', enabled: true },
    { value: 'fx', label: 'FX', enabled: false },
    { value: 'social_security', label: 'Previsión social', enabled: false },
  ],
  companyType: [
    { value: 'sociedad_mercantil', label: 'Sociedad mercantil', enabled: true },
    { value: 'fondo_ahorro', label: 'Fondo de ahorro', enabled: false },
    { value: 'fondo_pensiones', label: 'Fondo de pensiones', enabled: false },
    { value: 'caja_ahorro', label: 'Caja de ahorro', enabled: false },
  ],
} as const;
export const supportedProfiler: Profiler = {
  nationality: 'mx', product: 'cib', companyType: 'sociedad_mercantil',
};
export type DraftStep = 'rfc' | 'rpc' | 'documentos';
export interface DraftInput {
  rfc: string;
  customerEmail: string;
  profiler: Profiler;
  currentStep?: DraftStep;
}
export interface ContinuationLinkResponse {
  url: string;
  expiresAt: string;
}
export interface ContinuationResponse {
  ticket: RequestDto;
  allowedSteps: DraftStep[];
}
export interface RequestDto {
  id: string;
  creatorUserId: string;
  rfc: string;
  customerEmail: string;
  profiler: Profiler;
  status: TicketStatus;
  area: Area;
  assigneeUserId: string | null;
  nivaCompanyId: string | null;
  nivaSubmissionId: string | null;
  nivaStatus: NivaStatus | null;
  rpcStatus: RpcStatus;
  currentStep: string;
  createdAt: string;
  updatedAt: string;
}
export interface TicketSummary extends RequestDto {
  companyName: string | null;
  manualLegalName: string | null;
  creatorName: string;
  assigneeName: string | null;
  closedAt: string | null;
}
export interface RpcProfile {
  id?: string;
  legal_name?: string;
  name?: string;
  tax_status?: { rfc?: string; status?: string };
  entity_type?: string | null;
  industry?: string[] | null;
  incorporation_country?: string | null;
  country_of_incorporation?: string | null;
  incorporation_date?: string | null;
  fiscal_address?: string | null;
  tax_address?: string | null;
  previous_legal_names?: string[];
  registration_details?: Record<string, unknown>;
  owners?: Array<Record<string, unknown>>;
  legal_representatives?: Array<Record<string, unknown>>;
  documents?: Array<Record<string, unknown>>;
}
export interface RpcResult {
  status: RpcStatus;
  profile: RpcProfile | null;
  queriedAt: string | null;
  error: string | null;
  retryAfterSeconds: number | null;
}
export interface TicketCounts {
  open: number;
  closed: number;
  pendingMine: number;
}
export interface TicketListResponse {
  tickets: TicketSummary[];
  counts: TicketCounts;
}
export type SubmissionCheckOutcome = 'pass' | 'fail' | 'warn' | 'unverified';
export interface SubmissionCheck {
  name: string;
  outcome: SubmissionCheckOutcome;
  message: string;
}
export interface SubmissionChecksResponse {
  status: 'pending' | 'available';
  checks: SubmissionCheck[];
}
export interface TicketRefreshResponse {
  ticket: TicketSummary;
  checks: SubmissionChecksResponse;
}
export interface AuditEventDto {
  id: string;
  eventType: string;
  details: unknown;
  actorName: string | null;
  createdAt: string;
}
export interface DocumentDto {
  id: string;
  requestId: string;
  source: DocumentSource;
  class: DocumentClass;
  nivaType: string | null;
  nivaSubtype: string | null;
  rpcDocumentId: string | null;
  nivaDocumentId: string | null;
  personId: string | null;
  status: DocumentStatus;
  validationStatus: string | null;
  extractedData: unknown;
  createdAt: string;
}

export interface DocumentRequirement {
  class: DocumentClass;
  label: string;
  nivaType: string;
  nivaSubtype: string;
  coveredByRpc: boolean;
  rpcDocuments: Array<{ id: string | null; documentType: string; deedNumber: string | null; status: 'available' | 'unavailable' | 'uncertain' }>;
  uploadedDocuments: DocumentDto[];
  status: 'covered' | 'pending' | 'rpc_unavailable' | 'rpc_uncertain';
}

export const documentUploadTypes: Record<DocumentClass, { label: string; nivaType: string; nivaSubtype: string }> = {
  acta_constitutiva: { label: 'Acta constitutiva', nivaType: 'formation', nivaSubtype: 'acta_constitutiva' },
  acta_asamblea: { label: 'Acta de asamblea', nivaType: 'corporate_resolution', nivaSubtype: 'acta_asamblea' },
  poderes: { label: 'Poderes notariales', nivaType: 'power_of_attorney', nivaSubtype: 'poderes' },
  csf: { label: 'Constancia de Situación Fiscal (CSF)', nivaType: 'tax_registration', nivaSubtype: 'csf' },
  estado_cuenta: { label: 'Estado de cuenta bancario', nivaType: 'bank_statement', nivaSubtype: 'bank_statement' },
  domicilio: { label: 'Comprobante de domicilio', nivaType: 'address_proof', nivaSubtype: 'utility_bill' },
  ine: { label: 'INE', nivaType: 'photo_identification', nivaSubtype: 'ine' },
};

/** RPC names are trámite labels; only explicit, high confidence aliases cover a requirement. */
export function classifyRpcDocumentType(value: unknown): DocumentClass | null {
  if (typeof value !== 'string') return null;
  const normalized = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\bm\s*4\b/.test(normalized) || /constitucion\s+de\s+sociedad/.test(normalized)) return 'acta_constitutiva';
  if (/\bm\s*2\b/.test(normalized) || /\bm\s*1\b/.test(normalized) || /asamblea|sesion\s+de\s+consejo/.test(normalized)) return 'acta_asamblea';
  if (/\bm\s*10\b/.test(normalized) || /\bm\s*28\b/.test(normalized) || /poder/.test(normalized)) return 'poderes';
  return null;
}
export function isLoginInput(value: unknown): value is LoginInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  return (
    typeof input.email === 'string' &&
    input.email.length <= 254 &&
    typeof input.password === 'string' &&
    input.password.length > 0 &&
    input.password.length <= 1024
  );
}
export function isSupportedProfiler(value: unknown): value is Profiler {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  return (
    input.nationality === 'mx' &&
    input.product === 'cib' &&
    input.companyType === 'sociedad_mercantil'
  );
}
export function normalizeRfc(value: string): string {
  return value.trim().toUpperCase();
}
export function isMoralRfc(value: string): boolean {
  return /^[A-ZÑ&]{3}\d{6}[A-Z0-9]{3}$/.test(normalizeRfc(value));
}
export function isDraftInput(value: unknown): value is DraftInput {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  return typeof input.rfc === 'string' && isMoralRfc(input.rfc) &&
    typeof input.customerEmail === 'string' && input.customerEmail.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customerEmail.trim()) &&
    isSupportedProfiler(input.profiler) &&
    (input.currentStep === undefined || input.currentStep === 'rfc' ||
      input.currentStep === 'rpc' || input.currentStep === 'documentos');
}
