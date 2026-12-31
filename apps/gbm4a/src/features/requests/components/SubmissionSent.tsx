import { Button } from '@gbm/starman/button';
import { Card } from '@gbm/starman/card';
import { Typography } from '@gbm/starman/typography';
import type { TicketSummary } from '@onboarding/contracts';

export function SubmissionSent({ ticket, onOpenRequest }: { ticket: TicketSummary; onOpenRequest: () => void }) {
  const stages = [
    { title: 'Solicitud iniciada', status: 'Completado', state: 'complete' },
    { title: 'Extracción de datos RPC o captura básica de información', status: 'Completado', state: 'complete' },
    { title: 'Captura de documentos', status: 'Completado', state: 'complete' },
    { title: 'Revisión de solicitud', status: 'En curso', state: 'active' },
    { title: 'Firma de contrato', status: 'Pendiente', state: 'pending' },
    { title: 'Activación', status: 'Pendiente', state: 'pending' },
  ] as const;
  return <section className="submission-sent">
    <nav className="breadcrumb" aria-label="Ruta de navegación"><button type="button" onClick={onOpenRequest}>Mis solicitudes</button><span aria-hidden="true"> / </span><span aria-current="page">Solicitud enviada</span></nav>
    <span className="eyebrow">SOLICITUD ENVIADA</span>
    <Typography variant="h1">Solicitud enviada</Typography>
    <p className="submission-sent-lead">Tu información quedó lista para revisión por el equipo de GBM.</p>
    <Card className="submission-status-card">
      <span className="submission-status-check" aria-hidden="true">✓</span>
      <div><strong>Solicitud {ticket.rfc}</strong><span>Estado actual: Verificación NIVA en curso</span></div>
    </Card>
    <ol className="submission-timeline" aria-label="Etapas de la solicitud">
      {stages.map((stage) => <li className={`submission-stage submission-stage-${stage.state}`} key={stage.title}>
        <span className="submission-stage-marker" aria-hidden="true" />
        <div><strong>{stage.title}</strong><span>{stage.status}</span></div>
      </li>)}
    </ol>
    <div className="submission-sent-actions"><Button type="button" variant="primary" onClick={onOpenRequest}>Ir a la solicitud</Button></div>
  </section>;
}
