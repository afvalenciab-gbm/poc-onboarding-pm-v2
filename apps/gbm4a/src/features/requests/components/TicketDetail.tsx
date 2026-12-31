import { useState } from 'react';
import { Badge } from '@gbm/starman/badge';
import { Button } from '@gbm/starman/button';
import { Card } from '@gbm/starman/card';
import { Typography } from '@gbm/starman/typography';
import type { AuditEventDto, SubmissionChecksResponse, TicketSummary } from '@onboarding/contracts';
import { documentFileUrl, type LocalDocument } from '../api/tickets';
import { profileSections, Section } from './CompanyStep';
import { useDocuments, useRefreshTicket, useRpc, useSubmissionChecks, useTicketHistory } from '../hooks/useTickets';

const fieldNames: Record<string, string> = {
  id: 'ID NIVA', legal_name: 'Razón social', name: 'Nombre comercial', tax_status: 'Situación fiscal',
  rfc: 'RFC', status: 'Estado', entity_type: 'Tipo de sociedad', industry: 'Industria',
  incorporation_country: 'País de constitución', country_of_incorporation: 'País de constitución',
  incorporation_date: 'Fecha de constitución', fiscal_address: 'Domicilio fiscal', tax_address: 'Domicilio fiscal',
  previous_legal_names: 'Nombres legales previos', registration_details: 'Datos registrales', owners: 'Accionistas',
  legal_representatives: 'Representantes legales', documents: 'Documentos RPC',
  document_type: 'Tipo de documento', document_number: 'Número de documento', deed_number: 'Número de escritura',
  registration_date: 'Fecha de inscripción', issue_date: 'Fecha de emisión', expiration_date: 'Fecha de vencimiento',
  issuer: 'Emisor', authority: 'Autoridad', folio: 'Folio', fme: 'Folio mercantil', jurisdiction: 'Jurisdicción',
  full_name: 'Nombre completo', first_name: 'Nombre', last_name: 'Apellidos', curp: 'CURP', address: 'Domicilio',
  account_number: 'Número de cuenta', bank_name: 'Banco', clabe: 'CLABE', currency: 'Moneda',
  amount: 'Monto', date: 'Fecha', document_id: 'ID de documento',
  shareholders: 'Accionistas', officers: 'Representantes legales', representatives: 'Representantes legales',
};
const areaNames = ['Legal', 'PLD', 'Onboarding'];
const ticketAreaNames: Record<TicketSummary['area'], string> = { asesoria: 'Asesoría', legal: 'Legal', pld: 'PLD', onboarding: 'Onboarding' };
const nivaStatusNames: Record<NonNullable<TicketSummary['nivaStatus']>, string> = {
  pending: 'Pendiente', processing: 'Procesando', needs_review: 'Requiere revisión',
  pending_rfi: 'Pendiente de información', approved: 'Aprobada', rejected: 'Rechazada',
};
const eventNames: Record<string, string> = {
  ticket_creado: 'Solicitud creada', rpc_consultado: 'Consulta RPC', documento_cargado: 'Documento cargado',
  documento_rpc_importado: 'Documento RPC agregado', submission_creada: 'Submission creada',
  veracidad_confirmada: 'Información confirmada', verificacion_enviada: 'Verificación enviada', resultado_niva: 'Resultado NIVA recibido',
};
function label(key: string): string { return fieldNames[key] ?? key.replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase()); }
function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.length ? value.map((item) => display(item)).join(' · ') : '—';
  return JSON.stringify(value, null, 2) ?? '—';
}
function extractedFields(value: Record<string, unknown>): Array<[string, string]> {
  const excluded = /^(company_name_partial_match|merged_company_legal_names|watchlist|validation|validations|checks|metadata)$/i;
  const flatten = (input: Record<string, unknown>, prefix = ''): Array<[string, string]> => Object.entries(input).flatMap<[string, string]>(([key, item]) => {
    if (excluded.test(key) || item === null || item === undefined || item === '') return [];
    const fieldLabel = prefix ? `${prefix} · ${label(key)}` : label(key);
    if (Array.isArray(item)) {
      const values = item.filter((entry) => entry !== null && entry !== undefined && entry !== '');
      if (!values.length) return [];
      if (values.every((entry) => typeof entry !== 'object')) return [[fieldLabel, values.map((entry) => display(entry)).join(', ')] as [string, string]];
      return values.flatMap((entry, index) => entry && typeof entry === 'object' && !Array.isArray(entry)
        ? flatten(entry as Record<string, unknown>, `${fieldLabel} ${index + 1}`) : [[`${fieldLabel} ${index + 1}`, display(entry)] as [string, string]]);
    }
    if (typeof item === 'object') return flatten(item as Record<string, unknown>, fieldLabel);
    return [[fieldLabel, display(item)] as [string, string]];
  });
  return flatten(value);
}
function ExtractedData({ value }: { value: Record<string, unknown> }) {
  const scalarFields: Array<[string, string]> = [];
  const groups: Array<{ title: string; entries: Array<[string, Array<[string, string]>]> }> = [];
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item) && item.some((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))) {
      const title = label(key);
      const itemName = /owner|shareholder/i.test(key) ? 'Accionista' : /officer|representative/i.test(key) ? 'Representante legal' : title.replace(/s$/i, '');
      const entries = item.flatMap((entry, index) => entry && typeof entry === 'object' && !Array.isArray(entry)
        ? [[`${itemName} ${index + 1}`, extractedFields(entry as Record<string, unknown>)] as [string, Array<[string, string]>]] : []);
      if (entries.length) groups.push({ title, entries });
    } else {
      scalarFields.push(...extractedFields({ [key]: item }));
    }
  }
  if (!scalarFields.length && !groups.length) return <p className="detail-muted">Sin información extraída disponible.</p>;
  return <div className="document-extracted-data">
    {scalarFields.length > 0 && <Section fields={scalarFields} />}
    {groups.map((group, groupIndex) => <section className="document-extracted-group" key={`${group.title}-${groupIndex}`}>
      <h5>{group.title}</h5>
      {group.entries.map(([name, fields], index) => <div className="document-extracted-person" key={`${name}-${index}`}>
        <h6>{name}</h6><Section fields={fields} />
      </div>)}
    </section>)}
  </div>;
}
function checkStatus(checks: SubmissionChecksResponse | undefined): string {
  if (!checks || checks.status === 'pending') return 'Pendiente de resultado';
  return checks.checks.length ? `${checks.checks.length} checks recibidos` : 'Sin checks devueltos';
}
const checkOutcomeNames: Record<string, string> = { pass: 'Correcto', fail: 'Fallido', warn: 'Atención', unverified: 'Sin verificar' };
function DocumentAccordion({ document, ticketId }: { document: LocalDocument; ticketId: string }) {
  const name = document.fileName || document.class.replaceAll('_', ' ');
  return <details className="detail-accordion document-accordion">
    <summary><span><strong>{name}</strong><small>{document.class.replaceAll('_', ' ')} · {document.source === 'rpc' ? 'RPC' : 'Cargado'}</small></span>
      <span className="document-state">{document.validationStatus || document.status}</span></summary>
    <div className="detail-accordion-content">
      <dl className="detail-inline-fields">
        <div><dt>Estado</dt><dd>{document.status}</dd></div>
        <div><dt>Validación NIVA</dt><dd>{document.validationStatus || 'Sin resultado'}</dd></div>
        {document.nivaDocumentId && <div><dt>ID NIVA</dt><dd>{document.nivaDocumentId}</dd></div>}
      </dl>
      {document.fileName && <a className="text-action" href={documentFileUrl(ticketId, document.id)} target="_blank" rel="noreferrer">Descargar</a>}
      <h4>Información extraída</h4>
      {document.extractedData && typeof document.extractedData === 'object'
        ? <ExtractedData value={Array.isArray(document.extractedData)
          ? Object.fromEntries(document.extractedData.map((value, index) => [`Dato ${index + 1}`, value]))
          : document.extractedData as Record<string, unknown>} />
        : <p className="detail-muted">{document.extractedData ? display(document.extractedData) : 'NIVA no devolvió información extraída.'}</p>}
      {document.validationErrors.length > 0 && <><h4>Observaciones de validación</h4><ul className="detail-observations">{document.validationErrors.map((error, index) => <li key={index}>{display(error)}</li>)}</ul></>}
    </div>
  </details>;
}

export function TicketDetail({ ticket, onContinue, onDelete, deleting = false }: { ticket: TicketSummary; onContinue: () => void; onDelete: () => void; deleting?: boolean }) {
  const [rightTab, setRightTab] = useState<'approvals' | 'history'>('approvals');
  const rpc = useRpc(ticket.id);
  const documents = useDocuments(ticket.id);
  const checksQuery = useSubmissionChecks(ticket.id, Boolean(ticket.nivaSubmissionId));
  const history = useTicketHistory(ticket.id, rightTab === 'history');
  const refresh = useRefreshTicket(ticket.id);
  const profile = rpc.data?.profile;
  const sections = profile ? profileSections(profile, ticket) : null;
  const checkData = checksQuery.data;
  const checks = checkData?.checks ?? [];
  const refreshError = refresh.isError ? refresh.error.message : '';
  const hasRpcProfile = Boolean(profile && Object.values(profile).some((value) => value !== null && value !== undefined && value !== ''));
  return <>
    <div className="detail-toolbar">
      <Badge>{ticket.status === 'en_revision' ? 'En revisión' : ticket.status === 'procesando' ? 'Procesando' : 'En captura'}</Badge>
      <div className="detail-toolbar-actions">
        {ticket.status === 'en_captura' && <Button type="button" variant="primary" onClick={onContinue}>Continuar solicitud →</Button>}
        {ticket.nivaSubmissionId && <Button type="button" variant="secondary" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          {refresh.isPending ? 'Actualizando…' : 'Actualizar estado y checks'}
        </Button>}
        <button className="delete-icon-button" type="button" aria-label="Eliminar solicitud" title="Eliminar solicitud"
          disabled={deleting} onClick={onDelete}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" />
          </svg>
        </button>
      </div>
    </div>
    {refreshError && <p className="error" role="alert">{refreshError}</p>}
    <Card className="detail-summary-card">
      <dl className="detail-summary-fields">
        <div><dt>Entidad / RFC</dt><dd>{ticket.companyName ? `${ticket.companyName} · ` : ''}{ticket.rfc}</dd></div>
        <div><dt>Tipo de cliente</dt><dd>PM mexicana</dd></div>
        <div><dt>Producto / subtipo</dt><dd>CIB · Sociedad mercantil</dd></div>
        <div><dt>Área / responsable</dt><dd>{ticketAreaNames[ticket.area]} · {ticket.assigneeName || 'Sin asignar'}</dd></div>
        <div><dt>Verificación NIVA</dt><dd>{ticket.nivaStatus ? nivaStatusNames[ticket.nivaStatus] : 'Sin iniciar'}</dd></div>
      </dl>
    </Card>
    <section className="detail-checks-block" aria-labelledby="checks-title">
      <details className="detail-accordion checks-accordion">
        <summary><span><strong id="checks-title">Checks de verificación</strong><small>{checkStatus(checkData)}</small></span><span className="detail-chevron" aria-hidden="true">⌄</span></summary>
        <div className="detail-accordion-content">
          {checksQuery.isError ? <p className="error">No se pudieron consultar los checks. Usa “Actualizar estado y checks” para volver a intentar.</p>
            : checksQuery.isPending && ticket.nivaSubmissionId ? <p className="detail-muted">Consultando checks…</p>
              : checkData?.status !== 'available' || !ticket.nivaSubmissionId ? <p className="detail-muted">Los checks estarán disponibles cuando NIVA termine el procesamiento.</p>
                : checks.length ? <ul className="checks-list">{checks.map((check, index) => <li key={`${check.name}-${index}`}>
                  <div><strong>{check.name.replaceAll('_', ' ')}</strong><Badge className={`check-badge check-${check.outcome}`}>{checkOutcomeNames[check.outcome] ?? check.outcome}</Badge></div><p>{check.message}</p>
                </li>)}</ul> : <p className="detail-muted">NIVA no devolvió checks para esta solicitud.</p>}
        </div>
      </details>
    </section>
    <div className="detail-columns">
      <section className="detail-card detail-file-card">
        <Typography variant="h3">Expediente</Typography>
        <details className="detail-accordion" open>
          <summary><span><strong>Información de la empresa</strong><small>{rpc.data?.status === 'completa' ? 'Consulta RPC completa' : rpc.data?.status === 'parcial' ? 'Consulta RPC parcial' : rpc.data?.status === 'ausente' ? 'Sin coincidencia RPC' : rpc.data?.status === 'pendiente' ? 'Consulta pendiente' : 'Datos disponibles del ticket'}</small></span><span className="detail-chevron" aria-hidden="true">⌄</span></summary>
          <div className="detail-accordion-content">
            {sections ? <><Section title="Datos de la entidad" fields={[
              ...sections.general,
              ...(!sections.general.some(([name]) => name === 'RFC') ? [['RFC', ticket.rfc] as [string, string]] : []),
              ...(ticket.customerEmail ? [['Correo electrónico', ticket.customerEmail] as [string, string]] : []),
              ...(!profile?.legal_name && ticket.manualLegalName ? [['Razón social', ticket.manualLegalName] as [string, string]] : []),
            ]} /><Section title="Registro mercantil" fields={sections.register} />
              {!hasRpcProfile && <p className="detail-muted">No hay datos adicionales de RPC guardados para esta solicitud.</p>}</>
              : <Section title="Datos de la entidad" fields={[
                ['RFC', ticket.rfc], ...(ticket.manualLegalName ? [['Razón social', ticket.manualLegalName] as [string, string]] : []),
                ...(ticket.customerEmail ? [['Correo electrónico', ticket.customerEmail] as [string, string]] : []),
              ]} />}
          </div>
        </details>
        {sections?.owners.length ? <details className="detail-accordion"><summary><span><strong>Accionistas</strong><small>{sections.owners.length} registros</small></span><span className="detail-chevron" aria-hidden="true">⌄</span></summary><div className="detail-accordion-content"><section className="company-group"><div className="company-stack">{sections.owners.map((fields, index) => <Section key={index} title={`Accionista ${index + 1}`} fields={fields} />)}</div></section></div></details> : null}
        {sections?.representatives.length ? <details className="detail-accordion"><summary><span><strong>Representantes legales</strong><small>{sections.representatives.length} registros</small></span><span className="detail-chevron" aria-hidden="true">⌄</span></summary><div className="detail-accordion-content"><section className="company-group"><div className="company-stack">{sections.representatives.map((fields, index) => <Section key={index} title={`Representante ${index + 1}`} fields={fields} />)}</div></section></div></details> : null}
        <div className="detail-documents-heading"><Typography variant="h3">Documentos</Typography><span>{documents.data?.length ?? 0}</span></div>
        {documents.isError ? <p className="error">No se pudieron cargar los documentos guardados.</p> : documents.isPending ? <p className="detail-muted">Cargando documentos…</p> : documents.data?.length
          ? documents.data.map((document) => <DocumentAccordion key={document.id} document={document} ticketId={ticket.id} />)
          : <p className="detail-muted">Aún no hay documentos cargados en el expediente.</p>}
      </section>
      <Card className="detail-card detail-review-card">
        <div className="detail-tabs" role="tablist" aria-label="Actividad de la solicitud">
          <button type="button" role="tab" aria-selected={rightTab === 'approvals'} className={rightTab === 'approvals' ? 'active' : ''} onClick={() => setRightTab('approvals')}>Aprobaciones y comentarios</button>
          <button type="button" role="tab" aria-selected={rightTab === 'history'} className={rightTab === 'history' ? 'active' : ''} onClick={() => setRightTab('history')}>Historial</button>
        </div>
        {rightTab === 'approvals' ? <div className="area-accordions">{areaNames.map((area) => <details className="detail-accordion area-accordion" key={area}>
          <summary><strong>{area}</strong><Badge>{ticket.area.toLowerCase() === area.toLowerCase() ? 'En revisión' : 'Pendiente'}</Badge></summary>
          <div className="detail-accordion-content">
            <p className="detail-muted">Sin comentarios de esta área.</p>
            <textarea aria-label={`Respuesta para ${area}`} placeholder={`Escribe una respuesta para ${area}...`} readOnly />
            <Button type="button" variant="secondary" aria-disabled="true">Responder a {area}</Button>
          </div>
        </details>)}</div> : <div className="history-list">
          {history.isPending ? <p className="detail-muted">Cargando historial…</p> : history.isError ? <p className="error">No se pudo cargar el historial.</p> : history.data?.length
            ? history.data.map((event: AuditEventDto) => <article className="history-event" key={event.id}><span className="history-event-dot" /><div><strong>{eventNames[event.eventType] ?? event.eventType.replaceAll('_', ' ')}</strong><small>{event.actorName || 'Sistema'} · {new Date(event.createdAt).toLocaleString('es-MX')}</small>{event.details !== null && event.details !== undefined && <p>{display(event.details)}</p>}</div></article>)
            : <p className="detail-muted">Aún no hay eventos en el historial.</p>}
        </div>}
      </Card>
    </div>
  </>;
}
