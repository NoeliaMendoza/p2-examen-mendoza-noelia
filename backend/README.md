# API de NetflixDB

La API usa PostgreSQL en Docker y lee `NETFLIXDB_PASSWORD` y, si está definido, `NETFLIXDB_PORT` desde el `.env` de la raíz. Levanta PostgreSQL y verifica la carga según la [guía de base de datos](../database/README.md).

Desde la raíz del proyecto, ejecuta en PowerShell:

```powershell
Set-Location .\backend
npm ci
npm start
```

En Postman, envía `GET http://127.0.0.1:3001/api/movies`. La respuesta esperada es `200 OK` con las primeras 20 películas por ID. Para la evidencia, captura la URL, el estado y el cuerpo JSON.

Para comprobar la búsqueda directamente en la API, usa `GET http://127.0.0.1:3001/api/movies?q=shrek`. El parámetro `q` busca coincidencias parciales por título sin distinguir mayúsculas y minúsculas. La respuesta contiene hasta 20 coincidencias. Un título sin coincidencias devuelve `200 OK` con `[]`.

Las colecciones `/api/movies`, `/api/shows` y `/api/seasons` aceptan `GET` y `POST`. Cada registro se consulta, edita o archiva con `GET`, `PATCH` o `DELETE` sobre `/:id`. Para consultar archivados usa `?status=archived`. `PATCH /:id/restore` restaura un registro. En las colecciones, `page` selecciona páginas de 20 registros. La creación de temporadas exige `tv_show_id`. Archivar una serie oculta sus temporadas en el catálogo, en `/api/seasons` y en `/api/seasons/:id` sin cambiar sus estados individuales; al restaurar la serie vuelven a mostrarse. Crear o reasignar una temporada a una serie inexistente o archivada responde `409 Conflict`. Las relaciones y el historial de visualización se conservan.

`npm start` aplica las migraciones de archivado, vistas previas y reservas a la base existente antes de levantar la API. Las listas conservan sus respuestas en JSON y exponen `X-Total-Count` y `X-Total-Pages` con los totales del filtro actual.

## Reservas de películas

Con un JWT de usuario válido, `PUT /api/movies/:id/reservation` guarda una reserva personal para una película activa. Devuelve `201` al crearla y `200` si esa cuenta ya la tenía. `GET /api/movies/:id/reservation` consulta su estado, `GET /api/reservations` lista las reservas de la cuenta y `DELETE /api/movies/:id/reservation` cancela una reserva propia. La identidad se toma del JWT. Este registro del catálogo no incluye funciones de cine, cupos ni cobros.

`GET /api/shows/:id/seasons` devuelve las temporadas de una serie. `GET /api/movies/:id/views` y `GET /api/shows/:id/views` devuelven las estadísticas de `view_summary` del título: semanas en el Top 10, mejor posición, mejor semana y totales semestrales. Los periodos semanales y semestrales no se suman porque se superponen. Como `tv_show.release_date` está vacío en NetflixDB, las series incluyen `first_release_date`, la fecha de su primera temporada activa. `GET /api/highlights` muestra hasta diez contenidos por horas vistas en la última semana de `view_summary`.

Los endpoints se ejecutan en localhost. Configura la [autenticación con Auth0 y las pruebas de permisos](AUTH0.md) antes de usar la administración.

## Prueba de transacciones ACID

La opción **Administración → Series → Crear serie → Crear con primera temporada** llama a `POST /api/shows/with-first-season`. El servicio abre una conexión, crea la serie, usa el ID generado para insertar la temporada número `1` y confirma ambas filas con `COMMIT`. Ante un fallo durante la operación, ejecuta `ROLLBACK` antes de devolver el error.

En Postman, usa `POST http://127.0.0.1:3001/api/shows/with-first-season` y selecciona **Body → raw → JSON**. Usa títulos distintos si repites la prueba.

```json
{
  "show": { "title": "Evidencia ACID - confirmada" },
  "firstSeason": { "title": "Primera temporada ACID - confirmada", "runtime": 45 }
}
```

Captura el `201 Created` y los dos objetos. El campo `firstSeason.tv_show_id` debe coincidir con `show.id`.

```json
{
  "show": { "title": "Evidencia ACID - revertida" },
  "firstSeason": { "title": "Primera temporada ACID - revertida", "runtime": -1 }
}
```

Captura el `400 Bad Request` y el evento JSON `series.registration` con `outcome=rollback`. El servicio ya ejecutó el primer `INSERT` cuando valida la duración de la temporada. El encabezado `X-Request-Id` permite localizar los eventos correspondientes en la terminal del backend.

En DataGrip, ejecuta esta consulta y captura la cuadrícula. La primera fila debe mostrar `1` y `1`. La segunda debe mostrar `0` y `0`.

```sql
WITH casos (caso, serie, temporada) AS (
  VALUES
    ('COMMIT', 'Evidencia ACID - confirmada', 'Primera temporada ACID - confirmada'),
    ('ROLLBACK', 'Evidencia ACID - revertida', 'Primera temporada ACID - revertida')
)
SELECT caso,
       (SELECT count(*) FROM public.tv_show WHERE title = casos.serie) AS series,
       (SELECT count(*) FROM public.season WHERE title = casos.temporada) AS temporadas
FROM casos;
```

La **atomicidad** se demuestra con ambos resultados. La **consistencia** se comprueba con la clave foránea. El **aislamiento** impide que otra conexión vea la serie antes del `COMMIT`. La **durabilidad** permite consultar ambas filas después de cerrar la solicitud y reiniciar el servicio.

El patrón **Observer** usa `EventEmitter` en `src/events.js`. Las rutas publican eventos de solicitudes y cambios. La operación transaccional publica su resultado después de `COMMIT` o `ROLLBACK`. Un suscriptor convierte los eventos en JSON con hora, servicio, operación e identificador de solicitud. El servicio transaccional recibe el pool y la fábrica de repositorios como dependencias, y los repositorios concentran las consultas SQL.

El segundo suscriptor exporta esos mismos eventos por OTLP/HTTP. Consulta la [guía de Grafana y Loki](../observability/README.md) para arrancar el colector y buscar los eventos de la API.
