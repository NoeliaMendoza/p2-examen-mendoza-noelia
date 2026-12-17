# Auth0 y JWT en Videoteca

Como en **Clase 06 ESPE Access**, Express usa `express-oauth2-jwt-bearer` para comprobar firma RS256, emisor, audiencia y expiración del JWT de acceso. La aplicación usa el SDK oficial de Auth0 para React porque su interfaz es una SPA. El SDK ejecuta Authorization Code con PKCE y mantiene el token en memoria. El ID token identifica la sesión. Las solicitudes de la API llevan el **access token** como Bearer.

## Configurar Auth0

1. En **Applications → Applications**, crea **Videoteca Web** como **Single Page Application**. Copia el dominio y el Client ID. En **Allowed Callback URLs**, **Allowed Logout URLs** y **Allowed Web Origins** pon `http://127.0.0.1:5173`. Usa ese mismo host al abrir React.
2. En **Applications → APIs**, crea **Videoteca API** con el identificador `https://videoteca-api` y firma **RS256**. Añade los permisos `read:catalog` y `manage:catalog`. En la configuración de la API, activa **Enable RBAC** y **Add Permissions in the Access Token**.
3. En **Authentication → Social**, habilita [las conexiones de Google y GitHub](#conectar-google-y-github) para Videoteca Web.
   Para el acceso con correo y contraseña, en **Authentication → Database → Username-Password-Authentication → Applications** habilita Videoteca Web. Los usuarios se registran desde la pantalla de Auth0 con **Sign up** o se crean en **User Management → Users**. Auth0 almacena las contraseñas; la aplicación nunca las recibe.
4. En **User Management → Roles**, crea **Lector** con `read:catalog` y **Administrador** con ambos permisos. Inicia sesión una vez con cada cuenta de prueba para que aparezcan en **Users** y asigna el rol correspondiente. Cierra sesión y vuelve a iniciarla después de la asignación para recibir un JWT actualizado.

Referencias: [Auth0 para React](https://auth0.com/docs/quickstart/spa/react), [API Express](https://auth0.com/docs/quickstart/backend/nodejs), [RBAC](https://auth0.com/docs/manage-users/access-control/configure-core-rbac/enable-role-based-access-control-for-apis) y [conexión de Google](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google).

## Conectar Google y GitHub

Hay dos URLs de retorno. En **Videoteca Web → Settings**, registra `http://127.0.0.1:5173` en **Allowed Callback URLs**, **Allowed Logout URLs** y **Allowed Web Origins**. En Google Cloud y GitHub, registra `https://TU_DOMINIO_AUTH0/login/callback` como callback de cada proveedor.

- **Google.** En Google Cloud, crea un cliente OAuth de tipo **Web application** con el callback hacia Auth0. Si la aplicación está en modo **Testing**, incorpora tus cuentas en **Test users**. En **Auth0 → Authentication → Social**, crea o abre **Google** y guarda allí su Client ID y Client Secret. En **Applications**, habilita **Videoteca Web**. [Guía de Google para Auth0](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google)
- **GitHub.** En **GitHub → Settings → Developer settings → OAuth Apps**, crea una OAuth App. Usa `http://127.0.0.1:5173` en **Homepage URL** y el callback hacia Auth0 en **Authorization callback URL**. Genera su Client Secret y guarda las dos credenciales en **Auth0 → Authentication → Social → GitHub**. En **Applications**, habilita **Videoteca Web**. [Guía de GitHub para Auth0](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/github)

Mantén los nombres de conexión predeterminados `google-oauth2` y `github`, que usan los botones de Videoteca. Los secretos de los proveedores se guardan en Auth0. El `.env` de Videoteca sigue usando solo el dominio, el Client ID de la SPA y el Identifier de la API para autenticación.

Después del primer acceso, asigna el rol a cada identidad en **User Management → Users**, pestaña **Roles**. Un inicio con Google y otro con GitHub pueden crear dos identidades distintas aunque usen el mismo correo. Para las pruebas del informe puedes usar Google como lector y GitHub como administrador. Los permisos se asignan mediante los roles, independientemente del proveedor.

## Configuración local

Los tres datos se guardan una vez en el `.env` de la raíz del proyecto. Si todavía no existe, copia `.env.example` a `.env`.

| Variable | Valor de Auth0 |
| --- | --- |
| `AUTH0_DOMAIN` | Dominio de Videoteca Web sin `https://`. |
| `AUTH0_CLIENT_ID` | Client ID de Videoteca Web. |
| `AUTH0_AUDIENCE` | Identifier de Videoteca API. |

Desde `backend`, ejecuta `npm ci` y `npm start`. Desde `frontend`, ejecuta `npm ci` y `npm run dev`. Reinicia ambos procesos si ya estaban abiertos. Vite incorpora únicamente estos tres valores públicos de Auth0 al navegador. La SPA usa PKCE. Mantén fuera de Git el `.env` y evita mostrar credenciales en las capturas.

El catálogo activo es público. Las escrituras y las consultas de archivados requieren un JWT válido con `manage:catalog`. Sin configurar Auth0, estas operaciones y la comprobación de sesión devuelven `503`.

Las cuentas de correo, Google o GitHub que inician sesión por la SPA de Videoteca reciben `read:catalog` como permiso predeterminado de la aplicación. Ese acceso se decide en Express después de validar el JWT y comprobar a qué cliente se emitió. La asignación explícita del rol Lector en el panel es opcional. Para administrar, asigna el rol Administrador en Auth0 y vuelve a iniciar sesión.

## Probar en el navegador

1. Abre [Videoteca](http://127.0.0.1:5173) en una ventana privada. Busca un título y abre su ficha sin iniciar sesión. Para probar una cuenta, pulsa **Iniciar sesión** y elige **Google** o **GitHub**.
2. Con la cuenta lectora, captura **Lector**, el catálogo cargado y la barra de navegación.
3. Cierra sesión. Con la cuenta administradora, captura **Administrador** y la pantalla **Administración**. Crea o archiva un registro de prueba para demostrar una escritura autorizada.
4. Pulsa **Cerrar sesión** y comprueba que vuelves al catálogo y desaparece **Administración**. Usa perfiles de navegador distintos si el proveedor mantiene iniciada otra cuenta.

## Probar los códigos HTTP en Postman

Para obtener un access token de una cuenta concreta, usa **Authorization → OAuth 2.0 → Authorization Code (With PKCE)**, método **SHA-256** y **Authorize using browser**. Agrega a **Allowed Callback URLs** de Videoteca Web la URL que muestre Postman, normalmente `https://oauth.pstmn.io/v1/browser-callback`. Usa estos valores:

- **Auth URL** `https://TU_DOMINIO_AUTH0/authorize`.
- **Access Token URL** `https://TU_DOMINIO_AUTH0/oauth/token`.
- **Client ID** el de Videoteca Web. Deja **Client Secret** vacío. Usa envío de datos del cliente en el cuerpo si Postman pide elegir el método de autenticación del cliente.
- **Scope** `openid profile email read:catalog manage:catalog`.
- **Advanced → Auth Request** parámetro `audience` con el identificador de Videoteca API.

Pulsa **Get New Access Token**, inicia sesión con la cuenta elegida y selecciona **Use Token**. Mantén desactivada la sincronización o compartición del token. [Guía de OAuth 2.0 con PKCE en Postman](https://learning.postman.com/docs/use/send-requests/authorization/oauth-20/#specifying-an-authorization-code-with-pkce)

Las rutas de la tabla parten de `http://127.0.0.1:3001`. Para los POST, usa **Body → raw → JSON**, por ejemplo `{"title":"Película de prueba de permisos"}`. Cambia el título para distinguir cada prueba.

| Captura | Solicitud | Resultado esperado |
| --- | --- | --- |
| Catálogo público | `GET /api/movies` con **No Auth** | `200 OK` y el catálogo. |
| Sesión válida del lector | `GET /api/auth/session` con token del lector | `200 OK` con su permiso. |
| Sin credenciales | `GET /api/auth/session` con **No Auth** | `401 Unauthorized`. |
| JWT inválido | `GET /api/auth/session` con **Bearer Token** y el texto `token-invalido` | `401 Unauthorized`. Para demostrar expiración, repite con un access token que ya venció. |
| Escritura del lector | `POST /api/movies` con token del lector | `403 Forbidden`, sin alta en el catálogo. |
| Escritura del administrador | `POST /api/movies` con token del administrador | `201 Created` con el ID del registro. |

Captura la URL, el código HTTP y la respuesta. Usa la pestaña de resultados o **Headers de la respuesta** para mostrar `X-Request-Id`. Evita incluir la pestaña **Authorization**, los tokens o cookies en las imágenes. Usa un JWT real emitido para esta audiencia para probar los roles. La pestaña de prueba de una API en Auth0 puede emitir un token de máquina que no representa a un usuario.

En **Grafana → Explore → Loki**, busca el ID de la solicitud de Postman:

```logql
{service_name="videoteca-api"} | json | requestId="PEGA_EL_ID"
```

El backend registra `auth.session` al validar la sesión de la SPA, `auth.denied` en respuestas `401` y `403`, y `auth.logout` al iniciar el cierre local. Para rechazos ocurridos en la página de Auth0 antes de que Videoteca reciba un token, consulta **Monitoring → Logs** en Auth0 y captura el evento con los datos personales ocultos.

La suite `npm test` del backend comprueba firma RS256, emisor, audiencia, expiración y permisos con claves de prueba generadas localmente. El recorrido de Google y los roles del tenant se comprueban con las cuentas creadas en el Dashboard.
