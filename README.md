# Videoteca: plataforma de streaming sobre NetflixDB

**Universidad de las Fuerzas Armadas ESPE**
**Evaluación del segundo parcial (Unidad 2):** desarrollo, seguridad y observabilidad de una plataforma de streaming
**Estudiante:** Noelia Kassandra Mendoza Jiler
**Fecha:** 17 de diciembre de 2026

---

## 1. Descripción

Videoteca es una aplicación web inspirada en la organización de contenidos de Netflix. Se construyó sobre la base de datos NetflixDB que proporcionó el docente y permite:

- consultar el catálogo de películas y series, buscar por título, ver la ficha de cada contenido y las temporadas de cada serie;
- presentar los contenidos más vistos a partir de `view_summary`;
- administrar películas, series y temporadas mediante tres módulos CRUD;
- autenticar usuarios con Auth0 y proveedores externos (Google y GitHub) y restringir las operaciones según los permisos del JWT;
- registrar los eventos de la aplicación como logs estructurados y consultarlos en Grafana y Loki.

## 2. Objetivo

Integrar en una aplicación funcional los contenidos de la Unidad 2: operaciones CRUD, principios SOLID, patrones de diseño, transacciones ACID, manejo de excepciones, autenticación basada en tokens (OAuth 2.0, OpenID Connect, JWT y Auth0) y observabilidad, demostrando su funcionamiento con evidencias técnicas verificables.

## 3. Tecnologías

| Capa | Tecnología |
| --- | --- |
| Lenguaje | JavaScript (Node.js 22.12 o posterior) |
| Backend | Express 5, `pg` (node-postgres) y `express-oauth2-jwt-bearer` |
| Frontend | React 19, Vite 7 y `@auth0/auth0-react` |
| Base de datos | PostgreSQL 17 en Docker (script `netflixdb-postgres.sql`) |
| Servicio de identidad | Auth0, con conexiones sociales de Google y GitHub |
| Observabilidad | Alternativa A: Grafana y Loki (imagen `grafana/otel-lgtm`) mediante OTLP/HTTP |
| Pruebas | `node:test` (pruebas automatizadas de JWT, permisos y errores) y Postman |

## 4. Arquitectura

```mermaid
flowchart LR
    React[SPA React] -->|HTTP + access token Bearer| API[API Express]
    React -->|OIDC: Authorization Code + PKCE| Auth0[Auth0]
    Auth0 -->|OAuth 2.0| IdP[Google / GitHub]
    API -->|Validación del JWT con JWKS: firma RS256, emisor, audiencia y expiración| Auth0
    API -->|SQL parametrizado y transacciones| DB[(PostgreSQL)]
    API -->|Eventos JSON por OTLP/HTTP| Collector[Colector OpenTelemetry]
    Collector --> Loki[Loki]
    Grafana -->|LogQL| Loki
```

La SPA inicia sesión en Auth0 con el flujo Authorization Code con PKCE. Auth0 delega la autenticación en Google o GitHub y emite un ID token, que identifica la sesión, y un access token (JWT) para la audiencia de la API. La SPA envía el access token en el encabezado `Authorization: Bearer`. La API valida el JWT con las claves públicas de Auth0 y comprueba los permisos `read:catalog` y `manage:catalog` antes de ejecutar cada operación.

### Estructura del proyecto

```text
├── backend/              API REST (Express)
│   ├── src/
│   │   ├── server.js            Punto de entrada: migración, dependencias y arranque
│   │   ├── app.js               Rutas, middleware de solicitudes y manejador de errores
│   │   ├── access.js            Validación de JWT y control de permisos
│   │   ├── catalog.js           Repositorios y validación de movie, tv_show y season
│   │   ├── show-registration.js Operación transaccional serie + primera temporada
│   │   ├── catalog-error.js     Excepción de negocio con código HTTP
│   │   ├── events.js            Publicación de eventos (patrón Observer)
│   │   ├── otlp-logs.js         Exportador de logs hacia el colector OTLP
│   │   └── db.js                Pool de conexiones y migración
│   ├── test/                    Pruebas automatizadas
│   └── AUTH0.md                 Configuración de Auth0 y pruebas de seguridad
├── frontend/             SPA React (catálogo, fichas, administración e inicio de sesión)
├── database/
│   ├── source/                  Scripts originales de NetflixDB (SQL Server, MySQL y PostgreSQL)
│   ├── migrations/              Modificaciones del esquema
│   └── compose.yml              Servicio PostgreSQL
├── observability/        Grafana, Loki y colector OpenTelemetry
└── postman/              Colección de pruebas funcionales
```

## 5. Base de datos

Se eligió PostgreSQL. Docker Compose monta el script original `netflixdb-postgres.sql` como script de inicialización, de modo que la importación ocurre en el primer arranque del contenedor. Se conservan las entidades `movie`, `tv_show`, `season` y `view_summary`, con sus claves primarias, la restricción única `idx_tv_show_title` y las claves foráneas `season → tv_show`, `view_summary → movie` y `view_summary → season`.

| Tabla | Filas tras la importación |
| --- | ---: |
| `movie` | 12 226 |
| `tv_show` | 4 875 |
| `season` | 8 900 |
| `view_summary` | 38 785 |

### Modificaciones al esquema

Las migraciones [`001_archivado_y_vistas.sql`](database/migrations/001_archivado_y_vistas.sql) y [`002_reservas.sql`](database/migrations/002_reservas.sql) son idempotentes y la API las aplica al arrancar:

| Cambio | Propósito |
| --- | --- |
| `archived_at timestamptz` en `movie`, `tv_show` y `season` | Borrado lógico de los registros. |
| `preview_url text` en `movie` | Imagen de vista previa opcional (HTTPS). |
| Tabla `movie_reservation` (`movie_id` → `movie.id`, `user_sub`, `reserved_at`) | Reservas de películas por usuario. La clave primaria (`movie_id`, `user_sub`) impide reservas duplicadas. |

Los usuarios, roles y permisos se administran en Auth0 y no en la base de datos. Las reservas guardan solo el identificador `sub` del token, sin correo ni nombre.

### Estrategia de eliminación

Se evaluaron tres alternativas:

| Tipo | Efecto en NetflixDB | Decisión |
| --- | --- | --- |
| Eliminación física con `RESTRICT` (comportamiento actual de las FK) | Falla en cuanto el registro tiene estadísticas en `view_summary` o temporadas asociadas. | Descartada |
| Eliminación física en cascada (`ON DELETE CASCADE`) | Borra también las temporadas y el historial de visualización. Se pierde información estadística. | Descartada |
| Eliminación lógica (`archived_at`) | El registro deja de mostrarse, pero se conservan las relaciones y `view_summary`. Se puede restaurar. | **Adoptada** |

Al archivar una serie, sus temporadas dejan de mostrarse en el catálogo y en la administración. No se permite crear ni reasignar temporadas a una serie archivada o inexistente (`409 Conflict`).

## 6. Requisitos e instalación

**Requisitos:** Node.js 22.12 o posterior, Docker Desktop con Docker Compose y un tenant de Auth0.

1. Copiar `.env.example` a `.env` en la raíz y definir `NETFLIXDB_PASSWORD`, `GRAFANA_PASSWORD` y las tres variables públicas de Auth0 (`AUTH0_DOMAIN`, `AUTH0_CLIENT_ID` y `AUTH0_AUDIENCE`). La configuración del tenant, de las conexiones de Google y GitHub y de los roles se detalla en [backend/AUTH0.md](backend/AUTH0.md).
2. Levantar la base de datos y la observabilidad:

   ```powershell
   docker compose --env-file .env -f database/compose.yml up -d --wait
   docker compose --env-file .env -f observability/compose.yml up -d --wait
   ```

3. Iniciar la API (puerto 3001):

   ```powershell
   Set-Location .\backend
   npm ci
   npm start
   ```

4. En otra terminal, iniciar la SPA (puerto 5173):

   ```powershell
   Set-Location .\frontend
   npm ci
   npm run dev
   ```

| Servicio | URL |
| --- | --- |
| Aplicación web | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3001/api |
| Grafana | http://127.0.0.1:3030 (usuario `admin`, contraseña `GRAFANA_PASSWORD`) |

Si las variables de Auth0 no están definidas, la API arranca en modo local de solo lectura y las operaciones de administración responden `503`. Todas las evidencias de seguridad se obtienen con Auth0 configurado.

## 7. Funcionalidades y endpoints

| Método | Ruta | Permiso | Descripción |
| --- | --- | --- | --- |
| GET | `/api/{movies\|shows\|seasons}` | `read:catalog` | Listado paginado (`page`) y búsqueda por título (`q`). |
| GET | `/api/{recurso}/:id` | `read:catalog` | Detalle de un registro. |
| POST | `/api/{recurso}` | `manage:catalog` | Registro. |
| PATCH | `/api/{recurso}/:id` | `manage:catalog` | Modificación parcial. |
| DELETE | `/api/{recurso}/:id` | `manage:catalog` | Eliminación lógica (archivado). |
| GET | `/api/{recurso}?status=archived` | `manage:catalog` | Consulta de archivados. |
| PATCH | `/api/{recurso}/:id/restore` | `manage:catalog` | Restauración. |
| GET | `/api/shows/:id/seasons` | `read:catalog` | Temporadas de una serie. |
| GET | `/api/highlights` | `read:catalog` | Contenidos más vistos de la última semana de `view_summary`. |
| POST | `/api/shows/with-first-season` | `manage:catalog` | Registro transaccional de una serie y su primera temporada. |
| GET | `/api/auth/session` | JWT válido | Permisos de la sesión actual. |
| POST | `/api/auth/logout` | JWT válido | Registro del cierre de sesión. |

El catálogo activo se puede consultar sin cuenta. Las sesiones autenticadas distinguen **Lector** (`read:catalog`) y **Administrador** (`read:catalog` y `manage:catalog`). Solo la administración y la consulta de archivados requieren el permiso `manage:catalog`.

## 8. Principios SOLID y patrones de diseño

| Elemento | Ubicación | Justificación |
| --- | --- | --- |
| Principio de responsabilidad única (SRP) | `access.js`, `catalog.js`, `show-registration.js`, `events.js`, `otlp-logs.js` | Cada módulo tiene un único motivo de cambio: seguridad, persistencia, transacción, publicación de eventos o exportación de logs. |
| Principio de inversión de dependencias (DIP) | `createApp(catalog, publish, access)` en `app.js` y `createShowRegistration(pool, repositoriesFor)` | Las rutas y la transacción dependen de abstracciones inyectadas. Esto permite probar la API con repositorios simulados y claves RSA locales sin PostgreSQL ni Auth0. |
| Principio abierto/cerrado (OCP) | Objeto `resources` en `catalog.js` | Un nuevo recurso CRUD se agrega declarando su tabla y campos, sin modificar las rutas ni el repositorio genérico. |
| Patrón Observer | `events.js` | Las rutas publican eventos sin conocer a sus destinatarios. Dos suscriptores los procesan: la consola (JSON) y el exportador OTLP hacia Loki. El exportador se incorporó sin modificar las rutas. |

## 9. Transacciones ACID

`POST /api/shows/with-first-season` obtiene una conexión exclusiva del pool, ejecuta `BEGIN`, inserta la serie, inserta la temporada número 1 con el identificador generado y ejecuta `COMMIT`. Si cualquier paso falla, ejecuta `ROLLBACK` y publica el evento `series.registration` con `outcome=rollback`.

- **Atomicidad:** la serie y la temporada se guardan juntas o no se guarda ninguna.
- **Consistencia:** la clave foránea `fk_season_tv_show_id`, la restricción única del título y las validaciones de la capa de servicio se cumplen antes del `COMMIT`.
- **Aislamiento:** otras conexiones no ven la serie hasta el `COMMIT` (nivel *Read Committed* de PostgreSQL).
- **Durabilidad:** tras el `COMMIT`, los registros persisten aunque se reinicie el servicio.

El procedimiento de verificación se encuentra en [backend/README.md](backend/README.md#prueba-de-transacciones-acid).

## 10. Gestión de errores

La API centraliza el tratamiento de excepciones en un manejador de errores de Express. Las respuestas al cliente contienen solo un mensaje controlado, y los detalles se registran en los logs sin incluir tokens, contraseñas ni cadenas de conexión.

| Código | Escenario |
| --- | --- |
| 400 | Validación: identificador, campo desconocido, tipo inválido, JSON mal formado. |
| 401 | Token ausente, inválido o caducado. |
| 403 | Token válido sin el permiso requerido. |
| 404 | Recurso o ruta inexistente. |
| 409 | Título de serie duplicado o temporada asociada a una serie inexistente o archivada. |
| 500 | Fallo interno, por ejemplo, la base de datos no está disponible. |
| 503 | Auth0 no configurado (modo local). |

## 11. Observabilidad

Cada solicitud recibe un identificador (`X-Request-Id`) que se propaga a todos sus eventos. Los eventos se emiten en JSON con los campos `timestamp`, `level`, `service`, `event`, `operation`, `requestId`, `outcome`, `status`, `durationMs` y `user` (claim `sub`), según corresponda.

| Evento | Situación |
| --- | --- |
| `request.started` / `request.finished` | Solicitud recibida y finalizada, con código HTTP y duración. |
| `auth.session` / `auth.logout` | Inicio de sesión validado y cierre de sesión. |
| `auth.login_failed` | Inicio de sesión rechazado por Auth0 (por ejemplo `access_denied`), informado por la SPA con el código OAuth y la conexión. |
| `auth.denied` | Acceso rechazado, con su motivo: `missing_token`, `invalid_token`, `token_expired`, `invalid_request` o `insufficient_permission`. |
| `catalog.changed` | Creación, modificación, archivado o restauración de un registro. |
| `series.registration` | Resultado de la transacción: `commit` o `rollback`. |
| `request.error` | Excepción, con nombre, mensaje y, en errores internos, la pila de llamadas. |

Consultas de ejemplo en **Grafana → Explore → Loki**:

```logql
{service_name="videoteca-api"} | json
{service_name="videoteca-api"} | json | requestId="<X-Request-Id>"
{service_name="videoteca-api"} | json | level="error"
{service_name="videoteca-api"} | json | event="auth.denied"
```

Cuando Auth0 rechaza un inicio de sesión y regresa a la aplicación con un error, la SPA lo informa a `POST /api/auth/login-failed` y queda registrado como `auth.login_failed`. Solo se aceptan el código de error OAuth y el nombre de la conexión, validados con una expresión regular, para no registrar texto libre ni datos personales. Los intentos que no regresan a la aplicación (por ejemplo, una contraseña incorrecta que el usuario corrige en la misma página) quedan en **Auth0 → Monitoring → Logs**.

El archivo [`observability/grafana-dashboard.json`](observability/grafana-dashboard.json) es un tablero importable con el total de solicitudes, errores, accesos denegados por motivo, códigos HTTP en el tiempo, la duración p95 por operación, los cambios del catálogo y un filtro por `X-Request-Id`. Más detalles en [observability/README.md](observability/README.md).

## 12. Pruebas

- **Automatizadas:** `npm --prefix backend test` verifica la firma RS256, el emisor, la audiencia, la expiración y los permisos del JWT con claves generadas localmente, la clasificación de los accesos denegados, la ausencia del token en los logs, el registro de inicios de sesión rechazados y la respuesta controlada ante un fallo interno.
- **Funcionales:** la colección [`postman/videoteca.postman_collection.json`](postman/videoteca.postman_collection.json) cubre el catálogo, los tres CRUD, los escenarios 200/401/403, la transacción con `COMMIT` y `ROLLBACK` y los errores 400, 404, 409 y 500. Los tokens se asignan como variables locales y no se incluyen en el repositorio.

## 13. Seguridad de la información

Las contraseñas, secretos y tokens se mantienen fuera del repositorio. El archivo `.env` está excluido por `.gitignore`. El frontend solo recibe el dominio de Auth0, el Client ID de la SPA y el identificador de la API, que son valores públicos. Los secretos de Google y GitHub se almacenan en Auth0. Los servicios de Docker se publican únicamente en `127.0.0.1`.

## 14. Créditos

NetflixDB es un proyecto de Luis Rocha distribuido bajo [su licencia](https://github.com/lerocha/netflixdb/blob/main/LICENSE). Los scripts conservan su atribución original. Las fotografías del catálogo y del inicio de sesión provienen de Pexels. Sus fuentes se indican en [frontend/README.md](frontend/README.md).
