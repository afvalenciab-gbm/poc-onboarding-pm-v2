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
import { useTicket, useTickets } from './features/requests/hooks/useTickets';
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
    : new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function App() {
  const [email, setEmail] = useState('asesor.demo@gbm.com.mx');
  const [password, setPassword] = useState('');
  const [path, setPath] = useState(window.location.pathname);
  const [rfcSearch, setRfcSearch] = useState('');
  const session = useSession();
  const loginMutation = useLogin();
  const logoutMutation = useLogout();
  const advisor = session.data ?? null;
  const tickets = useTickets(rfcSearch, Boolean(advisor) && path === '/');
  const ticketId = path.startsWith('/solicitudes/') ? path.slice('/solicitudes/'.length) : null;
  const ticket = useTicket(ticketId, Boolean(advisor) && Boolean(ticketId));
  const list = tickets.data;
  const detail = ticket.data;
  const loginError = loginMutation.error instanceof HttpError && loginMutation.error.status === 401
    ? 'Correo o contraseña incorrectos'
    : loginMutation.isError ? 'No se pudo iniciar sesión' : '';
  function navigate(next: string) {
    window.history.pushState(null, '', next);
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
            <div className="breadcrumb">Inicio / Personas morales</div>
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
              <Typography variant="h3">Solicitudes recientes</Typography>
              <label className="search-field">Buscar por RFC
                <input type="search" value={rfcSearch} maxLength={32} placeholder="Ingresa un RFC"
                  onChange={(event) => setRfcSearch(event.target.value)} />
              </label>
            </div>
            {tickets.isError ? <p className="error" role="alert">No se pudieron cargar las solicitudes. Intenta de nuevo.</p> : tickets.isPending ? <p role="status">Cargando solicitudes…</p> : list?.tickets.length ? (
              <div className="table-scroll"><Table className="tickets-table">
                <Table.Header><Table.Row>
                  <Table.Head>Empresa / RFC</Table.Head><Table.Head>Estado</Table.Head><Table.Head>Verificación NIVA</Table.Head>
                  <Table.Head>Creador</Table.Head><Table.Head>Área</Table.Head><Table.Head>Responsable</Table.Head>
                  <Table.Head>Actualizado</Table.Head><Table.Head>Detalle</Table.Head>
                </Table.Row></Table.Header>
                <Table.Body>{list.tickets.map((ticket) => <Table.Row key={ticket.id}>
                  <Table.Cell><strong>{ticket.companyName || 'Razón social pendiente'}</strong><small>{ticket.rfc}</small></Table.Cell>
                  <Table.Cell><Badge>{statusNames[ticket.status]}</Badge></Table.Cell>
                  <Table.Cell>{ticket.nivaStatus ? nivaNames[ticket.nivaStatus] : 'Sin verificar'}</Table.Cell>
                  <Table.Cell>{ticket.creatorName}</Table.Cell><Table.Cell>{areaNames[ticket.area]}</Table.Cell>
                  <Table.Cell>{ticket.assigneeName || 'Sin asignar'}</Table.Cell>
                  <Table.Cell>{formatDate(ticket.updatedAt)}</Table.Cell>
                  <Table.Cell><button className="text-action" type="button" onClick={() => navigate(`/solicitudes/${ticket.id}`)}>Abrir →</button></Table.Cell>
                </Table.Row>)}</Table.Body>
              </Table></div>
            ) : <div className="empty-state">
              <strong>{rfcSearch ? 'No hay solicitudes con ese RFC' : 'Aún no hay solicitudes'}</strong>
              <p>{rfcSearch ? 'Prueba con otro RFC.' : 'Las solicitudes que crees aparecerán aquí.'}</p>
            </div>}
          </> : path === '/nueva-solicitud' ? <>
            <button className="text-action back-link" type="button" onClick={() => navigate('/')}>← Volver a solicitudes</button>
            <div className="empty-state"><Typography variant="h2">Nueva solicitud</Typography>
              <p>El formulario de RFC y perfilador se incorporará en el siguiente bloque.</p></div>
          </> : path.startsWith('/solicitudes/') ? <>
            <div className="breadcrumb">Inicio / Personas morales / Detalle de solicitud</div>
            <button className="text-action back-link" type="button" onClick={() => navigate('/')}>← Volver a solicitudes</button>
            {!ticketId || ticket.isError ? <p className="error" role="alert">No se pudo abrir la solicitud.</p> : ticket.isPending ? <p role="status">Cargando solicitud…</p> : detail && <>
              <div className="page-heading"><div><span className="eyebrow">DETALLE DE SOLICITUD</span>
                <Typography variant="h1">{detail.companyName || 'Razón social pendiente'}</Typography>
                <p>{detail.rfc} · CIB · {detail.customerEmail}</p></div>
                <Badge>{statusNames[detail.status]}</Badge></div>
              <div className="detail-grid">
                <Card className="detail-card"><Typography variant="h3">Datos de la solicitud</Typography>
                  <dl><div><dt>RFC</dt><dd>{detail.rfc}</dd></div>
                    <div><dt>Correo principal del cliente</dt><dd>{detail.customerEmail}</dd></div>
                    <div><dt>Tipo de cliente</dt><dd>PM Mexicana</dd></div>
                    <div><dt>Producto / subtipo</dt><dd>CIB · Sociedad mercantil</dd></div>
                    <div><dt>Estado del ticket</dt><dd>{statusNames[detail.status]}</dd></div>
                    <div><dt>Verificación NIVA</dt><dd>{detail.nivaStatus ? nivaNames[detail.nivaStatus] : 'Sin verificar'}</dd></div>
                    <div><dt>Creador</dt><dd>{detail.creatorName}</dd></div>
                    <div><dt>Área / responsable</dt><dd>{areaNames[detail.area]} · {detail.assigneeName || 'Sin asignar'}</dd></div>
                    <div><dt>Última actualización</dt><dd>{formatDate(detail.updatedAt)}</dd></div></dl>
                </Card>
                <Card className="detail-card"><Typography variant="h3">Expediente</Typography>
                  <p>La consulta RPC y los documentos se mostrarán aquí cuando se incorporen al flujo.</p>
                </Card>
              </div>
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
