import { useState } from 'react';
import { Button } from '@gbm/starman/button';
import { Typography } from '@gbm/starman/typography';

const clauses = [
  { title: 'Objeto del contrato', detail: 'Intermediación bursátil: compra, venta y custodia de valores por cuenta de la empresa.' },
  { title: 'Mandato general', detail: 'La empresa instruye a GBM para ejecutar operaciones conforme a sus instrucciones.' },
  { title: 'Guarda y administración de valores', detail: 'GBM custodia los valores y administra los derechos que generan.' },
  { title: 'Comisiones y cargos', detail: 'Conforme a la guía de servicios de inversión vigente.' },
  { title: 'Medios electrónicos', detail: 'Las instrucciones y el consentimiento por medios electrónicos tienen validez plena.' },
];

export function ContractStep({ onBack, onFinish, isPending, error }: {
  onBack: () => void;
  onFinish: () => void;
  isPending: boolean;
  error: string;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState('');
  return <section className="contract-step">
    <header className="contract-intro">
      <Typography variant="h3">Contrato de intermediación bursátil</Typography>
      <p>Revisa las cláusulas y confirma la información para enviar la solicitud a revisión.</p>
    </header>
    <div className="contract-clauses">
      <span className="contract-label">CLÁUSULAS PRINCIPALES</span>
      <div className="contract-clause-list">
        {clauses.map((clause) => <article className="contract-clause" key={clause.title}>
          <strong>{clause.title}</strong><p>{clause.detail}</p>
        </article>)}
      </div>
      <button className="contract-download" type="button" onClick={() => setDownloadMessage('La descarga del contrato estará disponible próximamente.')}>Ver contrato completo (PDF)</button>
      {downloadMessage && <p className="contract-download-message" role="status">{downloadMessage}</p>}
    </div>
    <label className="contract-confirmation">
      <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
      <span>Confirmo que la información proporcionada es válida y está actualizada.</span>
    </label>
    {error && <p className="error contract-error" role="alert">{error}</p>}
    <div className="contract-actions">
      <Button type="button" variant="secondary" onClick={onBack} disabled={isPending}>← Atrás</Button>
      <Button type="button" variant="primary" disabled={!confirmed || isPending} onClick={onFinish}>
        {isPending ? 'Enviando solicitud…' : 'Finalizar y enviar'}
      </Button>
    </div>
  </section>;
}
