import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@gbm/starman/button';
import { Card } from '@gbm/starman/card';
import { Typography } from '@gbm/starman/typography';
import { isMoralRfc, profilerOptions, supportedProfiler, type DraftInput, type TicketSummary } from '@onboarding/contracts';
import { useCreateContinuation, useCreateTicket, useLookupRpc, useRevokeContinuation, useUpdateTicket } from '../hooks/useTickets';
import { CompanyStep } from './CompanyStep';
import { DocumentsStep } from './DocumentsStep';
import { ContractStep } from './ContractStep';
import { useRunVerification } from '../hooks/useTickets';

const draftKeyName = 'gbm4a_draft_creation_key';
function creationKey(): string {
  let key = sessionStorage.getItem(draftKeyName);
  if (!key) {
    key = crypto.randomUUID();
    sessionStorage.setItem(draftKeyName, key);
  }
  return key;
}

export function DraftForm({ ticket, onSaved, onSubmitted, onBack }: {
  ticket?: TicketSummary;
  onSaved: (id: string) => void;
  onSubmitted: (id: string) => void;
  onBack: () => void;
}) {
  const [rfc, setRfc] = useState(ticket?.rfc ?? '');
  const [customerEmail, setCustomerEmail] = useState(ticket?.customerEmail ?? '');
  const [activeStep, setActiveStep] = useState(ticket?.currentStep === 'documentos' ? 2 : ticket ? 1 : 0);
  const [submissionId, setSubmissionId] = useState(ticket?.nivaSubmissionId ?? null);
  const run = useRunVerification();
  const canContinue = isMoralRfc(rfc) && customerEmail.trim().length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim());
  const steps = ['Perfilamiento', 'Entidad', 'Documentos', 'Contrato'];
  const visibleStep = ticket ? activeStep : 0;
  const stepTitle = steps[visibleStep];
  const currentStep = ticket?.currentStep === 'documentos' ? 'documentos' : 'rpc';
  const create = useCreateTicket();
  const update = useUpdateTicket();
  const lookup = useLookupRpc();
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !canContinue) return;
    const input: DraftInput = {
      rfc: rfc.trim().toUpperCase(),
      customerEmail: customerEmail.trim(),
      profiler: supportedProfiler, currentStep,
    };
    try {
      const saved = ticket
        ? await update.mutateAsync({ id: ticket.id, input })
        : await create.mutateAsync({ input, key: creationKey() });
      if (!ticket) sessionStorage.removeItem(draftKeyName);
      setActiveStep(1);
      onSaved(saved.id);
    } catch {
      // The mutation error is displayed below; the creation key stays for retry.
    }
  }

  return <>
    <button className="text-action back-link draft-back-link" type="button" onClick={onBack}><span className="company-button-arrow" aria-hidden="true">←</span> Volver</button>
    <div className="draft-top">
      <Typography variant="h1">{ticket ? 'Continuar solicitud' : 'Nueva solicitud'}</Typography>
      <div className="draft-progress" aria-label={`Paso ${visibleStep + 1} de 4`}><span style={{ width: `${(visibleStep + 1) * 25}%` }} /></div>
      <div className="draft-steps" aria-label="Etapas de la solicitud">
        {steps.map((step, index) =>
          <div key={step} className={index === visibleStep ? 'current' : ''} aria-current={index === visibleStep ? 'step' : undefined}>
            {ticket && index < 2 && (index !== 0 || !ticket.nivaSubmissionId) ? <button type="button" onClick={() => setActiveStep(index)}
              aria-label={`Ir a ${step}`}><span>{index + 1}</span>{step}</button>
              : <><span>{index + 1}</span>{step}</>}
          </div>)}
      </div>
    </div>
    <Card variant="light" className="detail-card draft-card">
      <header className={`draft-card-heading${visibleStep === 1 ? ' draft-card-heading-rpc' : ''}`}>
        <span className="draft-step-label">PASO {visibleStep + 1} DE 4</span>
        <Typography variant="h2">{visibleStep === 0 ? 'Perfilamiento de la solicitud' : stepTitle}</Typography>
        {visibleStep === 1 && ticket && <Button className="draft-heading-retry" type="button" variant="secondary" disabled={lookup.isPending} onClick={() => lookup.mutate(ticket.id)}>
          {lookup.isPending ? 'Buscando en RPC…' : 'Reintentar búsqueda en RPC'}
        </Button>}
        {visibleStep === 0 && <p>Cuéntanos qué tipo de apertura necesitas para preparar el expediente.</p>}
      </header>
      {visibleStep === 0 && <form onSubmit={submit} className="draft-fields">
          <label className="draft-wide"><span>RFC de la persona moral</span>
            <input value={rfc} onChange={(event) => setRfc(event.target.value.toUpperCase())}
              maxLength={12} minLength={12} pattern="[A-ZÑ&]{3}[0-9]{6}[A-Z0-9]{3}"
              placeholder="ABC123456A12" required aria-describedby="rfc-help" />
            <small id="rfc-help">12 caracteres, en mayúsculas.</small>
          </label>
          <label><span>Tipo de cliente</span><select defaultValue="mx" aria-label="Tipo de cliente">
            {profilerOptions.nationality.map((item) => <option key={item.value} value={item.value} disabled={!item.enabled}>{item.label}</option>)}
          </select></label>
          <label><span>Producto</span><select defaultValue="cib" aria-label="Producto">
            {profilerOptions.product.map((item) => <option key={item.value} value={item.value} disabled={!item.enabled}>{item.label}</option>)}
          </select></label>
          <label><span>Subtipo de cliente</span><select defaultValue="sociedad_mercantil" aria-label="Subtipo de cliente">
            {profilerOptions.companyType.map((item) => <option key={item.value} value={item.value} disabled={!item.enabled}>{item.label}</option>)}
          </select></label>
          <label><span>Correo principal del cliente</span>
            <input type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)}
              maxLength={254} placeholder="contacto@entidad.mx" required />
          </label>
          {error && <p className="error draft-wide" role="alert">{error.message}</p>}
          <div className="draft-actions draft-wide">
            <Button type="button" variant="secondary" onClick={onBack}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={saving || !canContinue}>
              {saving ? 'Guardando…' : <>Continuar <span className="company-button-arrow" aria-hidden="true">→</span></>}
            </Button>
          </div>
      </form>}
      {visibleStep === 1 && ticket && <CompanyStep ticket={ticket} lookup={lookup} onBack={() => setActiveStep(0)} onContinue={(saved) => { setSubmissionId(saved.nivaSubmissionId); setActiveStep(2); }} />}
      {visibleStep === 2 && ticket && <DocumentsStep ticket={ticket} submissionId={submissionId ?? ticket.nivaSubmissionId}
        onBack={() => setActiveStep(1)} onContinue={() => setActiveStep(3)} />}
      {visibleStep === 3 && ticket && <ContractStep onBack={() => setActiveStep(2)} isPending={run.isPending}
        error={run.error instanceof Error ? run.error.message : ''}
        onFinish={() => run.mutate(ticket.id, { onSuccess: (sent) => onSubmitted(sent.id) })} />}
    </Card>
    {ticket && <div hidden={visibleStep === 0}><ContinuationCard ticketId={ticket.id} /></div>}
  </>;
}

function ContinuationCard({ ticketId }: { ticketId: string }) {
  const [link, setLink] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const linkInput = useRef<HTMLInputElement>(null);
  const createLink = useCreateContinuation();
  const revokeLink = useRevokeContinuation();
  async function generateLink() {
    if (createLink.isPending) return;
    try {
      const result = await createLink.mutateAsync(ticketId);
      setLink(result.url);
      setCopyMessage('');
    } catch {
      setCopyMessage('No se pudo generar el enlace.');
    }
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyMessage('');
    } catch {
      linkInput.current?.focus();
      linkInput.current?.select();
      setCopyMessage('No se pudo copiar automáticamente. Copia el enlace seleccionado.');
    }
  }
  async function revoke() {
    try {
      await revokeLink.mutateAsync(ticketId);
      setLink('');
      setCopyMessage('');
    } catch {
      setCopyMessage('No se pudo revocar el enlace.');
    }
  }

  return <Card variant="light" className="detail-card continuation-card">
        <div className="continuation-row">
          <p>Comparte un enlace para que el cliente continúe la solicitud.</p>
          <button className="text-action continuation-generate" type="button" disabled={createLink.isPending} onClick={generateLink}>
            {createLink.isPending ? 'Generando…' : '+ Generar enlace'}
          </button>
        </div>
        {link && <div className="continuation-link-row">
          <div className="continuation-link-field" style={{ width: `${link.length + 8}ch` }}>
            <input ref={linkInput} className="continuation-link" aria-label="Enlace de continuación" readOnly value={link}
              onFocus={(event) => event.target.select()} />
            <button type="button" className="continuation-copy" onClick={copyLink} aria-label="Copiar enlace" title="Copiar enlace">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round">
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
              </svg>
            </button>
          </div>
          <button className="text-action danger-action" type="button" disabled={revokeLink.isPending} onClick={revoke}>Revocar</button>
        </div>}
        <p className="continuation-hint">Enlace válido durante 7 días. Generar otro revoca el anterior.</p>
        {copyMessage && <p className="continuation-message" role="status">{copyMessage}</p>}
    </Card>;
}
