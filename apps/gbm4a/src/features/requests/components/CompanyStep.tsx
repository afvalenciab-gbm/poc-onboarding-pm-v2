import { useEffect, useRef, useState } from 'react';
import { Button } from '@gbm/starman/button';
import type { RpcProfile, TicketSummary } from '@onboarding/contracts';
import { useCreateSubmission, useLookupRpc, useRpc } from '../hooks/useTickets';

function present(value: unknown): value is string | number {
  return (typeof value === 'string' && value.trim().length > 0) || typeof value === 'number';
}
function formatNivaDate(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const hasTimestamp = /^\d{4}-\d{2}-\d{2}T/.test(value);
  if (!dateOnly && !hasTimestamp) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: dateOnly ? 'UTC' : 'America/Mexico_City',
  }).format(date);
}
function field(label: string, value: unknown): [string, string] | null {
  return present(value) ? [label, String(formatNivaDate(value))] : null;
}
function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function unique(fields: Array<[string, string] | null>) { return fields.filter((item): item is [string, string] => item !== null); }

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isLong = value.length > 300;
  const preview = isLong && !expanded ? `${value.slice(0, 300).trimEnd()}…` : value;
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setCopied(false); }
  }
  return <div className="company-row"><dt>{label}</dt><dd>
    <span className="company-value">{preview}</span>
    {isLong && <button type="button" className="company-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Mostrar menos' : 'Mostrar completo'}</button>}
    <button type="button" className="copy-button" onClick={copy} aria-label={`Copiar ${label}`} title={`Copiar ${label}`}>
      {copied ? '✓' : <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>}
    </button></dd></div>;
}
function Section({ title, fields, className = '' }: { title?: string; fields: Array<[string, string]>; className?: string }) {
  if (!fields.length) return null;
  return <div className={`company-section-wrap ${className}`}>
    {title && <h3 className="company-section-title">{title}</h3>}
    <section className="company-section"><dl>{fields.map(([label, value], index) =>
      <CopyRow key={`${label}-${index}`} label={label} value={value} />)}</dl></section>
  </div>;
}

function profileSections(profile: RpcProfile, ticket: TicketSummary) {
  const registration = obj(profile.registration_details);
  const general = unique([
    field('ID NIVA', profile.id), field('Razón social', profile.legal_name),
    field('Nombre', profile.name), field('RFC', profile.tax_status?.rfc ?? ticket.rfc),
    field('Tipo de sociedad', profile.entity_type),
    field('Industria', array(profile.industry).filter(present).join(', ')),
    field('País de constitución', profile.incorporation_country ?? profile.country_of_incorporation),
    field('Fecha de constitución (dd/mm/yyyy)', profile.incorporation_date),
    field('Domicilio fiscal', profile.fiscal_address ?? profile.tax_address),
    field('Nombres anteriores', array(profile.previous_legal_names).filter(present).join(', ')),
  ]);
  const register = unique([
    field('Folio mercantil', registration.fme), field('Estado del folio', registration.status),
    field('Jurisdicción', registration.jurisdiction), field('Duración', registration.duration),
    field('Objeto social', registration.business_purpose),
  ]);
  const owners = array(profile.owners).map((value) => {
    const owner = obj(value);
    return unique([field('Nombre', owner.name), field('CURP', owner.curp),
    field('Participación', present(owner.ownership_percentage) ? `${owner.ownership_percentage}%` : null)]);
  }).filter((fields) => fields.length);
  const representatives = array(profile.legal_representatives).flatMap((value) => {
    const representative = obj(value);
    const activeRoles = array(representative.roles).map(obj).filter((role) => !present(role.removed));
    if (!activeRoles.length) return [];
    const powers = activeRoles.flatMap((role) => array(role.powers).map(obj)).map((power) =>
      present(power.power) ? String(power.power) : present(power.type) ? String(power.type) : '').filter(Boolean);
    return [unique([field('Nombre', representative.name), field('CURP', representative.curp),
    field('Cargo', activeRoles.map((role) => role.title).filter(present).join(', ')),
    field('Poderes', [...new Set(powers)].join(', '))])];
  }).filter((fields) => fields.length);
  const documents = array(profile.documents).map(obj).map((document) => unique([
    field('Tipo de documento', document.document_type), field('ID de documento RPC', document.id),
    field('Escritura', document.deed_number), field('Fecha de inscripción (dd/mm/yyyy)', document.registration_date),
  ])).filter((fields) => fields.length);
  return { general, register, owners, representatives, documents };
}

export function CompanyStep({ ticket, onContinue, onBack }: { ticket: TicketSummary; onContinue: (ticket: TicketSummary) => void; onBack: () => void }) {
  const rpc = useRpc(ticket.id);
  const lookup = useLookupRpc();
  const submission = useCreateSubmission();
  const requested = useRef(false);
  const [legalName, setLegalName] = useState(ticket.manualLegalName ?? '');
  useEffect(() => {
    if (rpc.data?.status === 'sin_consultar' && !requested.current) {
      requested.current = true;
      lookup.mutate(ticket.id);
    }
  }, [rpc.data?.status, ticket.id]);
  const result = rpc.data;
  const profile = result?.profile;
  const sections = profile ? profileSections(profile, ticket) : null;
  const ready = result?.status === 'completa' || result?.status === 'parcial' || result?.status === 'ausente';
  const needsLegalName = ready && !present(profile?.legal_name);
  async function continueToDocuments() {
    if (!ready || submission.isPending) return;
    try { const saved = await submission.mutateAsync({ id: ticket.id, legalName: legalName.trim() }); onContinue(saved); }
    catch { /* Displayed below. */ }
  }
  return <div className="company-step">
    <div className="company-intro"><h3>Datos recuperados de la entidad</h3><p>Datos consultados en el Registro Público de Comercio.</p></div>
    {(rpc.isPending || lookup.isPending || result?.status === 'sin_consultar') && <p className="company-state" role="status">Consultando información del RFC en NIVA…</p>}
    {rpc.isError && <p className="error" role="alert">No se pudo cargar la consulta guardada.</p>}
    {lookup.isError && <p className="error" role="alert">{lookup.error.message}</p>}
    {result?.status === 'pendiente' && <p className="company-state" role="status">NIVA sigue procesando el RFC. Reintenta la consulta más tarde.</p>}
    {result?.status === 'ausente' && <p className="company-state">{result.error ? `${result.error}. ` : 'NIVA confirmó que no encontró la empresa. '}Ingresa la razón social para continuar con captura manual.</p>}
    {result?.status === 'parcial' && <p className="company-state">NIVA devolvió información parcial. Se muestran solo los datos disponibles.</p>}
    {result?.status === 'error' && <p className="error" role="alert">{result.error || 'No se pudo consultar NIVA.'}</p>}
    {sections && <>
      <Section title="Datos de la entidad" fields={sections.general} />
      <Section title="Registro mercantil" fields={sections.register} />
      {sections.owners.length > 0 && <section className="company-group"><h3>Accionistas</h3><div className="company-stack">{sections.owners.map((fields, index) => <Section key={index} fields={fields} />)}</div></section>}
      {sections.representatives.length > 0 && <section className="company-group"><h3>Representantes legales activos</h3><div className="company-stack">{sections.representatives.map((fields, index) => <Section key={index} fields={fields} />)}</div></section>}
      {sections.documents.length > 0 && <section className="company-group"><h3>Documentos obtenidos del Registro público <span className="section-count">{sections.documents.length}</span></h3>
        <p className="section-note">La disponibilidad y clasificación de los archivos se confirmará en el paso de documentos.</p>
        <div className="company-stack">{sections.documents.map((fields, index) => <Section key={index} fields={fields} />)}</div></section>}
    </>}
    {needsLegalName && <label className="company-legal-name">Razón social
      <input value={legalName} onChange={(event) => setLegalName(event.target.value)} maxLength={255} placeholder="Razón social completa" /></label>}
    {submission.isError && <p className="error" role="alert">{submission.error.message}</p>}
    <div className="company-actions">
      <div className="company-back-actions">
        <Button type="button" variant="secondary" onClick={onBack}><span className="company-button-arrow" aria-hidden="true">←</span> Atrás</Button>
        {(result?.status === 'pendiente' || result?.status === 'error' || lookup.isError) && <Button type="button" variant="secondary" disabled={lookup.isPending} onClick={() => lookup.mutate(ticket.id)}>{lookup.isPending ? 'Consultando…' : 'Reintentar consulta'}</Button>}
      </div>
      <Button type="button" variant="primary" disabled={!ready || (needsLegalName && !legalName.trim()) || submission.isPending} onClick={() => void continueToDocuments()}>
        {submission.isPending ? 'Creando submission…' : <>Continuar <span className="company-button-arrow" aria-hidden="true">→</span></>}
      </Button>
    </div>
  </div>;
}
