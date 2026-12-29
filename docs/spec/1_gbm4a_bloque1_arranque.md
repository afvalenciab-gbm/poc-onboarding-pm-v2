# Arranque local del Bloque 1

Requiere Node.js 22.13 o posterior y `npm install`. Desde la raíz del repositorio, iniciar `npm run dev` y abrir GBM4A en `http://127.0.0.1:5174`.

La API crea `data/onboarding.db` y `data/uploads` al iniciar. `APP_DATA_DIR` permite cambiar ese directorio. El esquema se migra con `schema_migrations` y la semilla crea una sola vez `asesor.demo@gbm.com.mx`. La contraseña inicial es `gbm4a1234`, configurable con `ADVISOR_TEST_PASSWORD` **antes del primer arranque**. Se almacena únicamente su hash scrypt; cambiar la variable después de crear el usuario no cambia la contraseña existente. Las variables de `.env.example` sirven de referencia: exportarlas en el entorno del proceso si se personalizan, pues `npm run dev` no carga `.env` automáticamente.

La sesión dura siete días, se conserva en SQLite y llega al navegador como cookie `HttpOnly` con `SameSite=Lax`. `POST /api/session` inicia sesión; `GET /api/session` consulta la sesión; `DELETE /api/session` la revoca. La API exige sesión de asesor en `GET /api/advisor`. Los siguientes bloques aplicarán la misma protección a los endpoints de tickets y documentos.

`NIVA_BASE_URL` y `NIVA_API_KEY` quedan reservadas para la integración posterior; ninguna se expone a GBM4A.
