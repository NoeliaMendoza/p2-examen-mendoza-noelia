# NetflixDB en Docker Desktop

`source/` conserva los tres archivos SQL del docente. `compose.yml` monta el de PostgreSQL en modo de solo lectura. La base se llama `netflixdb`, el servicio `db` y el usuario `netflix`. El archivo local `.env` contiene `NETFLIXDB_PASSWORD` y Git lo ignora.

## Levantar PostgreSQL e importar NetflixDB

Abre Docker Desktop. Desde la raíz del proyecto, ejecuta en PowerShell:

```powershell
docker compose --env-file .env -f database/compose.yml up -d --wait db
```

En el primer arranque con un volumen nuevo, la imagen oficial de PostgreSQL crea la base y ejecuta el SQL original. Los arranques posteriores reutilizan los datos del volumen. [Inicialización de la imagen oficial de PostgreSQL](https://hub.docker.com/_/postgres#initialization-scripts)

## Capturas para el informe

Ejecuta estos comandos desde la raíz después del arranque:

```powershell
docker compose --env-file .env -f database/compose.yml ps db
docker compose --env-file .env -f database/compose.yml logs --tail 20 db
```

Captura `db` en estado `healthy` y, en el primer arranque, los últimos `INSERT` junto al mensaje de inicialización completada.

Para capturar los conteos y las claves foráneas:

```powershell
docker compose --env-file .env -f database/compose.yml exec -T db psql -X -U netflix -d netflixdb -v ON_ERROR_STOP=1 -P pager=off -c "SELECT 'movie' AS tabla, count(*) AS filas FROM public.movie UNION ALL SELECT 'tv_show', count(*) FROM public.tv_show UNION ALL SELECT 'season', count(*) FROM public.season UNION ALL SELECT 'view_summary', count(*) FROM public.view_summary"
docker compose --env-file .env -f database/compose.yml exec -T db psql -X -U netflix -d netflixdb -P pager=off -c '\d public.season' -c '\d public.view_summary'
```

| Tabla | Filas esperadas en la carga inicial |
| --- | ---: |
| `movie` | 12 226 |
| `tv_show` | 4 875 |
| `season` | 8 900 |
| `view_summary` | 38 785 |

## Si ya levantaste el contenedor antes del cambio

Comprueba las tablas con `docker compose --env-file .env -f database/compose.yml exec -T db psql -X -U netflix -d netflixdb -c '\dt'`. Si ya aparece el catálogo, sigue con las capturas de verificación. Si la base está vacía, importa el SQL una vez en el volumen existente:

```powershell
docker compose --env-file .env -f database/compose.yml exec -T db psql -X -U netflix -d netflixdb -v ON_ERROR_STOP=1 --single-transaction -f /docker-entrypoint-initdb.d/10-netflixdb.sql
```

Si la carga anterior quedó incompleta, revisa primero `docker compose --env-file .env -f database/compose.yml logs db` para identificar el error y conserva el volumen mientras lo diagnosticas.
## Cambios de esquema de la aplicación

La [migración de archivado y vistas previas](migrations/001_archivado_y_vistas.sql) agrega `archived_at` a `movie`, `tv_show` y `season`. También agrega `preview_url` a `movie`. Las columnas nuevas admiten `NULL`, de modo que los datos importados empiezan activos y pueden seguir usando la vista previa ilustrativa. El backend aplica la migración al arrancar. Las claves foráneas y el archivo SQL del docente se conservan.
