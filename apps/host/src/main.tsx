import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@gbm/starman/button';
import { Typography } from '@gbm/starman/typography';

function App() {
  const [apiMessage, setApiMessage] = useState('Consultando la API...');

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/hello', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('La API no respondió correctamente');
        return response.json() as Promise<{ message: string }>;
      })
      .then((data) => setApiMessage(data.message))
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setApiMessage('No se pudo conectar con la API');
      });

    return () => controller.abort();
  }, []);

  return (
    <main style={{ maxWidth: '960px', margin: '0 auto', padding: '24px' }}>
      <Typography variant="h1">Host</Typography>
      <nav aria-label="Aplicaciones">
        <ul
          style={{ listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '12px', padding: 0 }}
        >
          <li>
            <Button
              type="button"
              size="fit"
              onClick={() => window.location.assign('http://127.0.0.1:5174')}
            >
              GBM4A · asesores
            </Button>
          </li>
          <li>
            <Button
              type="button"
              size="fit"
              onClick={() => window.location.assign('http://127.0.0.1:5175')}
            >
              Sphere · clientes
            </Button>
          </li>
          <li>
            <Button
              type="button"
              size="fit"
              onClick={() => window.location.assign('http://127.0.0.1:5176')}
            >
              Constantine · analistas
            </Button>
          </li>
        </ul>
      </nav>
      <div role="status">
        <Typography variant="body1">{apiMessage}</Typography>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
