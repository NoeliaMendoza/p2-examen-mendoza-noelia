# Logs de Videoteca en Grafana y Loki

El ejemplo **Demo_Node_Grafana_ESPE_Observabilidad** de la Unidad 2.2 usa la imagen `grafana/otel-lgtm` y exporta eventos por OTLP/HTTP. Videoteca sigue el mismo flujo. El backend genera JSON, lo escribe en la consola y lo envía por `http://127.0.0.1:14318/v1/logs`. El colector del contenedor entrega los eventos a Loki y Grafana permite consultarlos con LogQL.

La imagen y la configuración se limitan al entorno local. La API sigue respondiendo si el colector se detiene. El exportador conserva un máximo de 256 registros pendientes en memoria mientras reintenta. La consola sigue recibiendo todos los eventos.

## Arrancar Grafana

Con Docker Desktop abierto, ejecuta desde la raíz:

```powershell
docker compose --env-file .env -f observability/compose.yml up -d --wait
docker compose --env-file .env -f observability/compose.yml ps
```

Grafana usa el puerto local `3030` y OTLP/HTTP usa `14318`, ambos enlazados a `127.0.0.1`. Si reproduces el proyecto en otro equipo, copia `.env.example` a `.env` en la raíz y configura `GRAFANA_PASSWORD` antes del primer arranque. Docker guarda Loki y Grafana en el volumen `lgtm_data`.

Abre [Grafana](http://127.0.0.1:3030), entra como `admin` con el valor de `GRAFANA_PASSWORD` del `.env` de la raíz y selecciona **Explore → Loki → Code**. Puedes seleccionar **Últimos 15 minutos** para las siguientes pruebas.

## Pruebas y capturas

1. Desde Postman, envía `GET http://127.0.0.1:3001/api/movies`. En Grafana, muestra los eventos de la API:

   ```logql
   {service_name="videoteca-api"} | json
   ```

2. Para generar un error controlado sin modificar los datos, envía `GET http://127.0.0.1:3001/api/shows/abc` con las credenciales de lector o administrador si Auth0 está configurado. Comprueba el `400` y copia el encabezado `X-Request-Id`. En Grafana, reemplaza `PEGA_EL_ID` por ese valor:

   ```logql
   {service_name="videoteca-api"} | json | requestId="PEGA_EL_ID"
   ```

   La consulta reúne `request.started`, `request.error` y `request.finished`. En el último evento se ven el código HTTP y la duración en milisegundos. Captura la consulta y los eventos, junto con una captura separada de Postman.

3. Para ver las operaciones de negocio, crea o archiva un registro de prueba o ejecuta la [prueba transaccional](../backend/README.md#prueba-de-transacciones-acid):

   ```logql
   {service_name="videoteca-api"} | json | event=~"catalog.changed|series.registration"
   ```

`catalog.changed` registra altas, modificaciones, archivados y restauraciones. `series.registration` registra `commit` o `rollback`. Con Auth0 configurado, `auth.session`, `auth.logout` y `auth.denied` registran la validación de sesión, la solicitud de cierre y el rechazo de credenciales o permisos. Consulta la [matriz de permisos](../backend/AUTH0.md#probar-los-códigos-http-en-postman) para generar estos eventos.

Referencias: [Grafana Docker OpenTelemetry LGTM](https://grafana.com/docs/opentelemetry/docker-lgtm/) y [especificación OTLP](https://opentelemetry.io/docs/specs/otlp/).
