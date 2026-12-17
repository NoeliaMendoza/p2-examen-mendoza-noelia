import { createApp } from './app.js';
import { createPool, migrateCatalog } from './db.js';
import { createCatalog } from './catalog.js';
import { createEvents } from './events.js';
import { createOtlpLogExporter } from './otlp-logs.js';

const pool = createPool();
try {
  await migrateCatalog(pool);
} catch (error) {
  console.error('No se pudo preparar NetflixDB.', { code: error.code });
  await pool.end();
  process.exit(1);
}
const app = createApp(createCatalog(pool), createEvents(undefined, createOtlpLogExporter()));

app.listen(3001, '127.0.0.1', () => {
  console.log('API disponible en http://127.0.0.1:3001');
});
