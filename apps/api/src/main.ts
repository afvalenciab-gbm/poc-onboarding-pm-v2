import express from 'express';

const app = express();
const port = Number(process.env.API_PORT ?? 3001);

app.get('/api/hello', (_request, response) => {
  response.json({ message: 'Hola mundo desde la API' });
});

app.listen(port, '127.0.0.1', () => {
  console.log('API disponible en http://127.0.0.1:' + port);
});
