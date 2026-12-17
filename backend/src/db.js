import { readFile } from 'node:fs/promises';
import pg from 'pg';

export async function migrateCatalog(pool) {
  for (const name of ['001_archivado_y_vistas.sql', '002_reservas.sql']) {
    await pool.query(await readFile(new URL('../../database/migrations/' + name, import.meta.url), 'utf8'));
  }
}

export function createPool() {
  const password = process.env.NETFLIXDB_PASSWORD;
  if (!password) {
    throw new Error('Define NETFLIXDB_PASSWORD en el archivo .env de la raíz.');
  }

  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: Number(process.env.NETFLIXDB_PORT || 5432),
    database: 'netflixdb',
    user: 'netflix',
    password,
    connectionTimeoutMillis: 3000,
  });

  pool.on('error', (error) => {
    console.error('Error en una conexión inactiva de PostgreSQL', { code: error.code });
  });
  return pool;
}
