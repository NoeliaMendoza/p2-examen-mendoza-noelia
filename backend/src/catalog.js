import { CatalogError } from './catalog-error.js';
import { createShowRegistration } from './show-registration.js';

const common = { title: 255, original_title: 255, release_date: 'date' };
const pageSize = 20;
export const resources = {
  movies: { table: 'movie', fields: { ...common, runtime: 'number', locale: 10, available_globally: 'boolean', preview_url: 'url' } },
  shows: {
    table: 'tv_show', fields: { ...common, locale: 10, available_globally: 'boolean' },
    // tv_show.release_date está vacío en toda NetflixDB: se informa el estreno de la primera temporada activa.
    computed: ['(SELECT min(s.release_date)::text FROM public.season s WHERE s.tv_show_id = tv_show.id AND s.archived_at IS NULL) AS first_release_date'],
  },
  seasons: {
    table: 'season', fields: { ...common, runtime: 'number', season_number: 'number', tv_show_id: 'id' },
    parent: { table: 'tv_show', column: 'tv_show_id', missing: 'La serie seleccionada no existe o está archivada.' },
  },
};

export function identifier(value) {
  if (!/^[1-9]\d{0,18}$/.test(String(value)) || BigInt(value) > 9223372036854775807n) {
    throw new CatalogError(400, 'Identificador inválido.');
  }
  return String(value);
}

function parseField(name, type, value) {
  if (value === '' || value === null) {
    if (name === 'title' || type === 'id') throw new CatalogError(400, 'Completa los campos obligatorios.');
    return null;
  }
  if (type === 'id') return identifier(value);
  if (type === 'url' && typeof value === 'string' && value.length <= 2048) {
    const url = URL.parse(value.trim());
    if (url?.protocol === 'https:' && !url.username && !url.password) return url.href;
  }
  if (type === 'boolean' && typeof value === 'boolean') return value;
  if (type === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647) return value;
  if (type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value && !value.startsWith('0000')) return value;
  }
  if (typeof type === 'number' && typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length && trimmed.length <= type) return trimmed;
  }
  throw new CatalogError(400, name + ' tiene un valor inválido.');
}

function requireRow(result) {
  if (!result.rows.length) throw new CatalogError(404, 'El registro no existe.');
  return result.rows[0];
}

function createRepository(pool, { table, fields, parent, computed = [] }) {
  // Una temporada deja de estar visible cuando su serie se archiva, aunque conserve su propio estado.
  const parentActive = parent ? ` AND NOT EXISTS (SELECT 1 FROM public.${parent.table} p
    WHERE p.id = ${table}.${parent.column} AND p.archived_at IS NOT NULL)` : '';
  async function requireActiveParent(values) {
    const entry = parent && values.find(([name]) => name === parent.column);
    if (!entry) return;
    const { rows } = await pool.query(`SELECT 1 FROM public.${parent.table} WHERE id = $1 AND archived_at IS NULL`, [entry[1]]);
    if (!rows.length) throw new CatalogError(409, parent.missing);
  }
  const columns = ['id', 'archived_at', 'created_date', 'modified_date', ...Object.keys(fields).map(name => name === 'release_date' ? 'release_date::text AS release_date' : name), ...computed].join(', ');
  function parseBody(body, creating) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new CatalogError(400, 'Envía el registro en JSON.');
    const names = Object.keys(body);
    if (names.some(name => !Object.hasOwn(fields, name))) throw new CatalogError(400, 'El registro contiene un campo desconocido.');
    if (!names.length || (creating && (!names.includes('title') || (table === 'season' && !names.includes('tv_show_id'))))) {
      throw new CatalogError(400, 'Completa los campos obligatorios.');
    }
    return names.map(name => [name, parseField(name, fields[name], body[name])]);
  }
  return {
    async list(title, page, archived = false) {
      const filter = `WHERE (archived_at IS NOT NULL) = $3${archived ? '' : parentActive}
        AND ($1 = '' OR strpos(lower(title), lower($1)) > 0)`;
      const { rows } = await pool.query(
        `SELECT totals.total, entries.*
         FROM (SELECT count(*) AS total FROM public.${table} ${filter}) totals
         LEFT JOIN (SELECT ${columns} FROM public.${table} ${filter}
           ORDER BY id LIMIT ${pageSize} OFFSET $2) entries ON true
         ORDER BY entries.id`, [title, (page - 1) * pageSize, archived]);
      const total = Number(rows[0].total);
      const pages = Math.ceil(total / pageSize);
      return { rows: rows.flatMap(({ total: _total, ...row }) => row.id == null ? [] : [row]), total, pages, hasNext: page < pages };
    },
    async get(id, archived = false) {
      return requireRow(await pool.query(`SELECT ${columns} FROM public.${table} WHERE id = $1 AND (archived_at IS NOT NULL) = $2${archived ? '' : parentActive}`, [id, archived]));
    },
    async create(body) {
      const values = parseBody(body, true);
      await requireActiveParent(values);
      const names = values.map(([name]) => name).join(', ');
      const params = values.map((_, index) => '$' + (index + 1)).join(', ');
      return requireRow(await pool.query(
        `INSERT INTO public.${table} (created_date, modified_date, ${names})
         VALUES (now(), now(), ${params}) RETURNING ${columns}`, values.map(([, value]) => value)));
    },
    async update(id, body) {
      const values = parseBody(body, false);
      await requireActiveParent(values);
      const setters = values.map(([name], index) => name + ' = $' + (index + 2)).join(', ');
      return requireRow(await pool.query(
        `UPDATE public.${table} SET modified_date = now(), ${setters}
         WHERE id = $1 AND archived_at IS NULL${parentActive} RETURNING ${columns}`, [id, ...values.map(([, value]) => value)]));
    },
    async remove(id) {
      requireRow(await pool.query(`UPDATE public.${table} SET archived_at = now(), modified_date = now()
        WHERE id = $1 AND archived_at IS NULL${parentActive} RETURNING id`, [id]));
    },
    async restore(id) {
      return requireRow(await pool.query(`UPDATE public.${table} SET archived_at = NULL, modified_date = now()
        WHERE id = $1 AND archived_at IS NOT NULL RETURNING ${columns}`, [id]));
    },
  };
}

export function createCatalog(pool) {
  return {
    ...Object.fromEntries(Object.entries(resources).map(([name, resource]) => [name, createRepository(pool, resource)])),
    registerShow: createShowRegistration(pool, (client) => ({
      shows: createRepository(client, resources.shows),
      seasons: createRepository(client, resources.seasons),
    })),
    async movieReservation(movieId, userSub) {
      return requireRow(await pool.query(`SELECT EXISTS (
          SELECT 1 FROM public.movie_reservation WHERE movie_id = m.id AND user_sub = $2
        ) AS reserved FROM public.movie m WHERE m.id = $1 AND m.archived_at IS NULL`, [movieId, userSub]));
    },
    async reserveMovie(movieId, userSub) {
      return requireRow(await pool.query(`WITH movie AS (
          SELECT id FROM public.movie WHERE id = $1 AND archived_at IS NULL FOR SHARE
        ), inserted AS (
          INSERT INTO public.movie_reservation (movie_id, user_sub)
          SELECT id, $2 FROM movie ON CONFLICT (movie_id, user_sub) DO NOTHING
          RETURNING movie_id
        ) SELECT true AS reserved, EXISTS (SELECT 1 FROM inserted) AS created FROM movie`, [movieId, userSub]));
    },
    async listReservations(userSub) {
      const { rows } = await pool.query(`SELECT m.id AS movie_id, m.title, m.preview_url, m.archived_at,
          m.release_date::text AS release_date, m.runtime, r.reserved_at
        FROM public.movie_reservation r JOIN public.movie m ON m.id = r.movie_id
        WHERE r.user_sub = $1 ORDER BY r.reserved_at DESC, r.movie_id`, [userSub]);
      return rows;
    },
    async cancelReservation(movieId, userSub) {
      await pool.query('DELETE FROM public.movie_reservation WHERE movie_id = $1 AND user_sub = $2', [movieId, userSub]);
    },
    async seasonsOf(showId) {
      const { rows } = await pool.query(`SELECT id, title, original_title, season_number, release_date::text AS release_date, runtime
        FROM public.season WHERE tv_show_id = $1 AND archived_at IS NULL ORDER BY season_number NULLS LAST, id`, [showId]);
      return rows;
    },
    // Estadísticas de view_summary de una película o de todas las temporadas activas de una serie.
    // Los periodos semestrales y semanales no se suman entre sí porque cubren las mismas fechas.
    async viewingStats(type, id) {
      const scope = type === 'movies'
        ? 'vs.movie_id = $1'
        : 'vs.season_id IN (SELECT s.id FROM public.season s WHERE s.tv_show_id = $1 AND s.archived_at IS NULL)';
      const [periods, weekly] = await Promise.all([
        pool.query(`SELECT vs.start_date::text AS start_date, vs.end_date::text AS end_date,
            sum(vs.hours_viewed)::bigint AS hours_viewed, sum(vs.views)::bigint AS views
          FROM public.view_summary vs WHERE ${scope} AND vs.duration = 'SEMI_ANNUALLY'
          GROUP BY vs.start_date, vs.end_date ORDER BY vs.start_date`, [id]),
        pool.query(`SELECT count(DISTINCT vs.end_date)::int AS weeks, min(vs.view_rank) AS best_rank,
            min(vs.start_date)::text AS first_week, max(vs.end_date)::text AS last_week,
            max(vs.hours_viewed) AS best_week_hours
          FROM public.view_summary vs WHERE ${scope} AND vs.duration = 'WEEKLY'`, [id]),
      ]);
      return { periods: periods.rows, top10: weekly.rows[0].weeks ? weekly.rows[0] : null };
    },
    async highlights() {
      const { rows } = await pool.query(`WITH latest AS (
          SELECT max(end_date) AS end_date FROM public.view_summary WHERE duration = 'WEEKLY'
        )
        SELECT vs.id, m.id AS movie_id, sh.id AS show_id, COALESCE(m.title, sh.title, s.title) AS title,
          CASE WHEN m.id IS NOT NULL THEN 'Película' ELSE 'Serie' END AS kind,
          s.season_number, vs.views, vs.hours_viewed, vs.start_date::text, vs.end_date::text
        FROM public.view_summary vs JOIN latest USING (end_date)
        LEFT JOIN public.movie m ON m.id = vs.movie_id
        LEFT JOIN public.season s ON s.id = vs.season_id
        LEFT JOIN public.tv_show sh ON sh.id = s.tv_show_id
        WHERE vs.duration = 'WEEKLY' AND COALESCE(m.title, sh.title, s.title) IS NOT NULL
          AND m.archived_at IS NULL AND s.archived_at IS NULL AND sh.archived_at IS NULL
        ORDER BY vs.hours_viewed DESC, vs.id LIMIT 10`);
      return rows;
    },
  };
}
