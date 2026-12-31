import React, { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge } from '@gbm/starman/badge';
import { Button } from '@gbm/starman/button';
import { Card } from '@gbm/starman/card';
import { Table } from '@gbm/starman/table';
import { Typography } from '@gbm/starman/typography';
import type { TicketSummary } from '@onboarding/contracts';
import { QueryProvider } from './app/query-provider';
import { useLogin, useLogout, useSession } from './features/session/hooks/useSession';
import { useDeleteTicket, useTicket, useTickets } from './features/requests/hooks/useTickets';
import { DraftForm } from './features/requests/components/DraftForm';
import { SubmissionSent } from './features/requests/components/SubmissionSent';
import { HttpError } from './shared/api/http';
import gbmForAdvisorsLogo from './assets/gbm-for-advisors.png';
import './style.css';

const emptyCounts = { open: 0, closed: 0, pendingMine: 0 };
const statusNames: Record<TicketSummary['status'], string> = {
  en_captura: 'En captura',
  procesando: 'Procesando',
  en_revision: 'En revisión',
};
const nivaNames: Record<NonNullable<TicketSummary['nivaStatus']>, string> = {
  pending: 'Pendiente',
  processing: 'Procesando',
  needs_review: 'Requiere revisión',
  pending_rfi: 'Pendiente de información',
  approved: 'Aprobada',
  rejected: 'Rechazada',
};
const areaNames: Record<TicketSummary['area'], string> = {
  asesoria: 'Asesor',
  legal: 'Legal',
  pld: 'PLD',
  onboarding: 'Onboarding',
};
function formatDate(value: string): string {
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(date);
}

function App() {
  const [email, setEmail] = useState('asesor.demo@gbm.com.mx');
  const [password, setPassword] = useState('');
  const [path, setPath] = useState(window.location.pathname);
  const [rfcSearch, setRfcSearch] = useState('');
  const session = useSession();
  const loginMutation = useLogin();
  const logoutMutation = useLogout();
  const deleteMutation = useDeleteTicket();
  const advisor = session.data ?? null;
  const tickets = useTickets(rfcSearch, Boolean(advisor) && path === '/');
  const isContinuing = path.endsWith('/continuar');
  const isSent = path.endsWith('/enviada');
  const ticketId = path.startsWith('/solicitudes/')
    ? path.slice('/solicitudes/'.length).replace(/\/(continuar|enviada)$/, '') : null;
  const ticket = useTicket(ticketId, Boolean(advisor) && Boolean(ticketId));
  const list = tickets.data;
  const detail = ticket.data;
  const loginError = loginMutation.error instanceof HttpError && loginMutation.error.status === 401
    ? 'Correo o contraseña incorrectos'
    : loginMutation.isError ? 'No se pudo iniciar sesión' : '';
  function navigate(next: string, state: { draftBackPath: string } | null = null) {
    if (next === path) return;
    window.history.pushState(state, '', next);
    setPath(next);
  }
  useEffect(() => {
    const handlePop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginMutation.isPending) return;
    loginMutation.mutate({ email, password }, {
      onSuccess: () => {
        setPassword('');
        navigate('/');
      },
    });
  }
  function logout() {
    if (logoutMutation.isPending) return;
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        setPassword('');
        navigate('/');
      },
    });
  }
  async function deleteRequest(request: TicketSummary) {
    if (deleteMutation.isPending) return;
    const externalNotice = request.nivaSubmissionId
      ? ' La submission en NIVA no se cancelará ni se eliminará.' : '';
    if (!window.confirm(`¿Eliminar la solicitud ${request.rfc}? Se borrará el expediente local y no se puede deshacer.${externalNotice}`)) return;
    try {
      await deleteMutation.mutateAsync(request.id);
      if (path !== '/') navigate('/');
    } catch {
      // The error is shown beside the action.
    }
  }
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-top">
          <a className="home-link" href="http://127.0.0.1:5173/"><span aria-hidden="true">←</span> Volver al Home</a>
        </div>
        <div className="header-main">
          <img className="brand-logo" src={gbmForAdvisorsLogo} alt="GBM for Advisors" />
          {advisor && <div className="user-menu">
            <span>{advisor.firstName} {advisor.lastName}<small>{advisor.email}</small></span>
            <Button type="button" variant="secondary" size="fit" disabled={logoutMutation.isPending} onClick={logout}>Cerrar sesión</Button>
          </div>}
        </div>
      </header>
      <main className="portal-main">
        {advisor && logoutMutation.isError && <p className="error" role="alert">No se pudo cerrar sesión. Intenta de nuevo.</p>}
        {session.isPending ? <p role="status">Cargando sesión…</p> : advisor ? (
          path === '/' ? <>
            <nav className="breadcrumb" aria-label="Ruta de navegación">
              <span aria-current="page">Mis solicitudes</span>
            </nav>
            <div className="page-heading">
              <div><span className="eyebrow">PORTAL DEL ASESOR</span><Typography variant="h1">Mis solicitudes</Typography>
                <p>Administra y acompaña las aperturas de tus clientes.</p></div>
              <Button type="button" variant="primary" onClick={() => navigate('/nueva-solicitud')}>＋ Nueva solicitud</Button>
            </div>
            <div className="stats-grid" aria-label="Resumen de solicitudes">
              <Card className="stat-card"><span>Tickets abiertos</span><strong>{list?.counts.open ?? emptyCounts.open}</strong></Card>
              <Card className="stat-card"><span>Tickets cerrados</span><strong>{list?.counts.closed ?? emptyCounts.closed}</strong></Card>
              <Card className="stat-card"><span>Pendientes de mi lado</span><strong>{list?.counts.pendingMine ?? emptyCounts.pendingMine}</strong></Card>
            </div>
            <div className="list-toolbar">
              <input className="search-field" type="search" value={rfcSearch} maxLength={32}
                aria-label="Buscar por RFC" placeholder="Ingresa un RFC"
                onChange={(event) => setRfcSearch(event.target.value)} />
            </div>
            {tickets.isError ? <p className="error" role="alert">No se pudieron cargar las solicitudes. Intenta de nuevo.</p> : tickets.isPending ? <p role="status">Cargando solicitudes…</p> : list?.tickets.length ? (
              <div className="table-scroll"><Table className="tickets-table">
                <Table.Header><Table.Row>
                  <Table.Head align="left">RFC / Razón social</Table.Head><Table.Head align="left">Estado</Table.Head><Table.Head align="left">Verificación NIVA</Table.Head>
                  <Table.Head align="left">Creador</Table.Head><Table.Head align="left">Área</Table.Head><Table.Head align="left">Responsable</Table.Head>
                  <Table.Head align="left">Actualizado</Table.Head><Table.Head align="left" aria-label="Abrir solicitud" />
                </Table.Row></Table.Header>
                <Table.Body>{list.tickets.map((ticket) => <Table.Row key={ticket.id}>
                  <Table.Cell align="left"><strong>{ticket.rfc}</strong>{ticket.companyName?.trim() && <small title={ticket.companyName.trim()}>{ticket.companyName.trim()}</small>}</Table.Cell>
                  <Table.Cell align="left"><Badge>{statusNames[ticket.status]}</Badge></Table.Cell>
                  <Table.Cell align="left">{ticket.nivaStatus ? nivaNames[ticket.nivaStatus] : 'Sin verificar'}</Table.Cell>
                  <Table.Cell align="left">{ticket.creatorName}</Table.Cell><Table.Cell align="left">{areaNames[ticket.area]}</Table.Cell>
                  <Table.Cell align="left">{ticket.assigneeName || 'Sin asignar'}</Table.Cell>
                  <Table.Cell align="left">{formatDate(ticket.updatedAt)}</Table.Cell>
                  <Table.Cell align="right">
                    <button className="text-action" type="button" onClick={() => navigate(`/solicitudes/${ticket.id}`)}>Abrir →</button>
                  </Table.Cell>
                </Table.Row>)}</Table.Body>
              </Table></div>
            ) : <div className="empty-state">
              <strong>{rfcSearch ? 'No hay solicitudes con ese RFC' : 'Aún no hay solicitudes'}</strong>
              <p>{rfcSearch ? 'Prueba con otro RFC.' : 'Las solicitudes que crees aparecerán aquí.'}</p>
            </div>}
          </> : path === '/nueva-solicitud' ? <DraftForm onBack={() => navigate('/')} onSaved={(id) => navigate(`/solicitudes/${id}/continuar`, { draftBackPath: '/' })} onSubmitted={(id) => navigate(`/solicitudes/${id}/enviada`)} />
          : isContinuing && ticketId ? (
            ticket.isPending ? <p role="status">Cargando borrador…</p> : ticket.isError || !detail ?
              <p className="error" role="alert">No se pudo abrir el borrador.</p> : detail.status === 'procesando' || detail.status === 'en_revision' ?
              <SubmissionSent ticket={detail} onOpenRequest={() => navigate(`/solicitudes/${detail.id}`)} /> : detail.status !== 'en_captura' ?
              <p className="error" role="alert">Esta solicitud ya no está en captura.</p> :
              <DraftForm key={detail.id} ticket={detail} onBack={() => navigate(window.history.state?.draftBackPath ?? '/')}
                onSaved={(id) => navigate(`/solicitudes/${id}/continuar`)} onSubmitted={(id) => navigate(`/solicitudes/${id}/enviada`)} />
          ) : isSent && ticketId ? (
            ticket.isPending ? <p role="status">Cargando solicitud enviada…</p> : ticket.isError || !detail ?
              <p className="error" role="alert">No se pudo cargar la solicitud enviada.</p> : detail.status !== 'procesando' && detail.status !== 'en_revision' ?
              <p className="error" role="alert">La solicitud todavía no aparece como enviada.</p> :
              <SubmissionSent ticket={detail} onOpenRequest={() => navigate(`/solicitudes/${detail.id}`)} />
          ) : path.startsWith('/solicitudes/') ? <>
            <nav className="breadcrumb" aria-label="Ruta de navegación">
              <button type="button" onClick={() => navigate('/')}>Mis solicitudes</button>
              <span aria-hidden="true"> / </span>
              <span aria-current="page">{detail?.rfc ?? 'Solicitud'}</span>
            </nav>
            <button className="text-action back-link" type="button" onClick={() => navigate('/')}>← Volver</button>
            {!ticketId || ticket.isError ? <p className="error" role="alert">No se pudo abrir la solicitud.</p> : ticket.isPending ? <p role="status">Cargando solicitud…</p> : detail && <>
              <div className="detail-heading"><span className="eyebrow">DETALLE DE SOLICITUD</span></div>
              {deleteMutation.isError && <p className="error delete-error" role="alert">{deleteMutation.error.message}</p>}
              <div className="detail-toolbar">
                <Badge>{statusNames[detail.status]}</Badge>
                <div className="detail-toolbar-actions">
                  {detail.status === 'en_captura' && <Button type="button" variant="primary" onClick={() => navigate(`/solicitudes/${detail.id}/continuar`, { draftBackPath: path })}>Continuar solicitud →</Button>}
                  <button className="delete-icon-button" type="button" aria-label="Eliminar solicitud" title="Eliminar solicitud"
                    disabled={deleteMutation.isPending} onClick={() => void deleteRequest(detail)}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" />
                    </svg>
                  </button>
                </div>
              </div>
              <Card className="detail-summary-card">
                <dl className="detail-summary-fields">
                  <div><dt>Entidad / RFC</dt><dd>{detail.companyName ? `${detail.companyName} · ` : ''}{detail.rfc}</dd></div>
                  <div><dt>Tipo de cliente</dt><dd>PM mexicana</dd></div>
                  <div><dt>Producto / subtipo</dt><dd>CIB · Sociedad mercantil</dd></div>
                  <div><dt>Área / responsable</dt><dd>{areaNames[detail.area]} · {detail.assigneeName || 'Sin asignar'}</dd></div>
                  <div><dt>Última actualización</dt><dd>{formatDate(detail.updatedAt)}</dd></div>
                </dl>
              </Card>
              <Card className="detail-card"><Typography variant="h3">Expediente</Typography>
                <p>La consulta RPC y los documentos se mostrarán aquí cuando se incorporen al flujo.</p>
              </Card>
            </>}
          </> : <div className="empty-state">Página no encontrada</div>
        ) : <section className="login-card">
          <Typography variant="h1">Iniciar sesión</Typography><Typography variant="body1">Acceso para asesores GBM</Typography>
          <form onSubmit={login}>
            <label>Correo institucional<input autoComplete="username" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Contraseña<input autoComplete="current-password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            {(loginError || session.isError) && <p className="error" role="alert">{loginError || 'No se pudo conectar con la API'}</p>}
            <Button type="submit" variant="primary" disabled={loginMutation.isPending}>{loginMutation.isPending ? 'Ingresando…' : 'Ingresar'}</Button>
          </form>
        </section>}
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryProvider><App /></QueryProvider></React.StrictMode>);
