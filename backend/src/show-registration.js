import { CatalogError } from './catalog-error.js';

export function createShowRegistration(pool, repositoriesFor) {
  return async function registerShow(body, report) {
    if (!body?.show || !body?.firstSeason || Array.isArray(body.firstSeason)
      || typeof body.firstSeason !== 'object' || Object.hasOwn(body.firstSeason, 'tv_show_id')
      || Object.hasOwn(body.firstSeason, 'season_number')) {
      throw new CatalogError(400, 'Envía la serie y su primera temporada. La API asigna la serie y el número de temporada.');
    }

    const client = await pool.connect();
    let started = false;
    let show;
    let firstSeason;
    let discardClient;
    try {
      const { shows, seasons } = repositoriesFor(client);
      await client.query('BEGIN');
      started = true;
      show = await shows.create(body.show);
      firstSeason = await seasons.create({ ...body.firstSeason, tv_show_id: show.id, season_number: 1 });
      await client.query('COMMIT');
    } catch (error) {
      if (started) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          discardClient = rollbackError;
        }
        report({ outcome: discardClient ? 'rollback_failed' : 'rollback', showId: show?.id });
      }
      throw error;
    } finally {
      client.release(discardClient);
    }

    report({ outcome: 'commit', showId: show.id, seasonId: firstSeason.id });
    return { show, firstSeason };
  };
}
