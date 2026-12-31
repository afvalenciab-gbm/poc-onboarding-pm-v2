# Pruebas locales del webhook NIVA para GBM4A

La API local recibe actualizaciones de estado en `POST /api/webhooks/niva`. NIVA debe poder conectarse a esa ruta desde internet durante las pruebas; una dirección `localhost` solo es visible desde la máquina que ejecuta la API. Para probar entregas reales, configura temporalmente una URL pública que reenvíe solicitudes a la API local y registra esa URL en la configuración de webhooks de NIVA.

El handler de esta PoC conserva el comportamiento indicado en el Bloque 7.1: procesa únicamente `submission.status_updated`, no valida la firma del webhook ni deduplica por ID de mensaje. Acepta los resultados `needs_review`, `approved` y `rejected`; los demás estados se reconocen y se ignoran.

La URL pública de desarrollo debe retirarse al terminar las pruebas. No se configura ni se publica ninguna URL de túnel desde el código de la aplicación.
