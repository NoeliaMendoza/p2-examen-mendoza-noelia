import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Admin, Pages, Search } from './Admin.jsx';
import { listPath, useData } from './api.js';
import { displayDate, MoviePreview } from './movie-preview.jsx';
import { Auth } from './Auth.jsx';
import { useIdentity } from './auth-context.js';
import './styles.css';

const formatter = new Intl.NumberFormat('es-EC');
const catalogTabs = { movies: 'Películas', shows: 'Series' };

function Highlights() {
  const result = useData('highlights');
  const rows = result?.data;
  return <section className="highlights" aria-labelledby="highlights-title">
    <div className="section-title"><h2 id="highlights-title">Más vistos</h2>
      {!!rows?.length && <p>{rows[0].start_date} a {rows[0].end_date}</p>}</div>
    {!result && <p role="status">Cargando estadísticas…</p>}
    {result?.error && <p role="alert">{result.error}</p>}
    {rows?.length === 0 && <p>Sin estadísticas semanales disponibles.</p>}
    {!!rows?.length && <ol className="chart">
      {rows.map(row => <li key={row.id}>
        <span><strong>{row.title}</strong><small>{row.kind}{row.season_number != null && ' · Temporada ' + row.season_number}</small></span>
        <span className="chart-bar" aria-hidden="true"><i style={{ width: (100 * row.hours_viewed / (rows[0].hours_viewed || 1)) + '%' }} /></span>
        <span className="hours">{formatter.format(row.hours_viewed)} horas vistas
          {row.views != null && <small>{formatter.format(row.views)} visualizaciones</small>}
        </span>
      </li>)}
    </ol>}
  </section>;
}

function Detail({ selection, onClose }) {
  const dialog = useRef(null);
  const { type, item } = selection;
  const seasons = useData(type === 'shows' ? 'shows/' + item.id + '/seasons' : null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} onClose={onClose} aria-labelledby="detail-title">
    <div className="dialog-heading"><span>{type === 'movies' ? 'Película' : 'Serie'}</span>
      <button className="secondary" onClick={() => dialog.current.close()}>Cerrar</button></div>
    <h2 id="detail-title">{item.title}</h2>
    {type === 'movies' && <div className="detail-preview"><MoviePreview movie={item} /></div>}
    <dl><div><dt>Título original</dt><dd>{item.original_title || 'Sin dato'}</dd></div>
      <div><dt>Estreno</dt><dd>{displayDate(item.release_date)}</dd></div>
      <div><dt>Idioma o región</dt><dd>{item.locale || 'Sin dato'}</dd></div>
      {type === 'movies' && <div><dt>Duración</dt><dd>{item.runtime ? item.runtime + ' min' : 'Sin dato'}</dd></div>}
      <div><dt>Disponibilidad global</dt><dd>{item.available_globally === null ? 'Sin dato' : item.available_globally ? 'Sí' : 'No'}</dd></div>
    </dl>
    {type === 'shows' && <section className="season-detail"><h3>Temporadas</h3>
      {!seasons && <p role="status">Cargando temporadas…</p>}
      {seasons?.error && <p role="alert">{seasons.error}</p>}
      {seasons?.data?.length === 0 && <p>Esta serie aún no tiene temporadas registradas.</p>}
      {!!seasons?.data?.length && <ul>{seasons.data.map(season => <li key={season.id}>
        <strong>{season.title}</strong><small>{[
          season.season_number != null && 'Temporada ' + season.season_number,
          season.release_date?.slice(0, 4),
          season.runtime && season.runtime + ' min',
        ].filter(Boolean).join(' · ')}</small>
      </li>)}</ul>}
    </section>}
  </dialog>;
}

function Catalog() {
  const [type, setType] = useState('movies');
  const [title, setTitle] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const result = useData(listPath(type, title, page));
  return <>
    <section className="hero" aria-labelledby="home-title">
      <div className="shell"><div className="hero-copy"><h1 id="home-title">Películas y series</h1>
        <a className="primary-link" href="#catalogo">Explorar catálogo</a>
      </div></div>
    </section>
    <div className="shell catalog-body">
    <section id="catalogo" className="catalog" aria-labelledby="catalog-title">
      <div className="section-title"><h2 id="catalog-title">Catálogo</h2>
        <Search onSearch={value => { setTitle(value); setPage(1); }} /></div>
      <div className="tabs" aria-label="Tipos de contenido">{Object.entries(catalogTabs).map(([value, label]) =>
        <button key={value} className="tab" aria-pressed={type === value} onClick={() => { setType(value); setPage(1); }}>{label}</button>)}
      </div>
      {title && <p className="query">Resultados para «{title}»</p>}
      {!result && <p role="status">Cargando catálogo…</p>}
      {result?.error && <p className="error" role="alert">{result.error}</p>}
      {result?.data?.length === 0 && <p role="status">No encontramos títulos en esta página.</p>}
      {!!result?.data?.length && <ul className={type === 'movies' ? 'title-list movie-grid' : 'title-list'}>{result.data.map(item => <li key={item.id}>
        <button className="title-row" onClick={() => setDetail({ type, item })}>
          {type === 'movies' && <MoviePreview movie={item} />}
          <strong>{item.title}</strong>
          <span className="title-meta">{[item.release_date?.slice(0, 4), item.runtime && item.runtime + ' min', item.locale].filter(Boolean).join(' · ')}</span>
          <span className="arrow" aria-hidden="true">›</span>
        </button>
      </li>)}</ul>}
      {result?.data && <Pages page={page} hasNext={result.hasNext} onPage={setPage} />}
    </section>
    <Highlights />
    </div>
    {detail && <Detail selection={detail} onClose={() => setDetail(null)} />}
  </>;
}

function App() {
  const [screen, setScreen] = useState('catalog');
  const identity = useIdentity();
  const canRead = !identity.enabled || identity.permissions.includes('read:catalog');
  const canManage = identity.enabled && identity.permissions.includes('manage:catalog');
  const administering = screen === 'admin' && canManage;
  return <><header className="masthead"><div className="shell masthead-inner">
    <button className="brand" onClick={() => setScreen('catalog')}>Videoteca</button>
    <nav aria-label="Navegación principal">
      {canRead && <button className="nav-item" aria-current={!administering ? 'page' : undefined} onClick={() => setScreen('catalog')}>Catálogo</button>}
      {canManage && <button className="nav-item" aria-current={administering ? 'page' : undefined} onClick={() => setScreen('admin')}>Administración</button>}
      {identity.enabled && identity.isAuthenticated && <>
        {!identity.loading && (canRead || canManage) && <span className="account-role">{canManage ? 'Administrador' : 'Lector'}</span>}
        <button className="nav-item" onClick={identity.signOut}>Cerrar sesión</button>
      </>}
      {identity.enabled && !identity.isAuthenticated && !identity.loading && <button className="nav-item" onClick={() => identity.signIn()}>Iniciar sesión</button>}
    </nav>
  </div></header>
  <main>{administering ? <div className="shell"><Admin /></div> : canRead ? <Catalog /> : (
    <div className="shell admin">
      <h1>{identity.isAuthenticated ? 'Acceso al catálogo' : 'Películas y series'}</h1>
      {identity.loading && <p role="status">Comprobando sesión…</p>}
      {identity.failed && <p role="alert">No fue posible validar la sesión. Puedes volver a iniciar sesión.</p>}
      {!identity.loading && identity.isAuthenticated && !identity.failed && <p>Tu cuenta no tiene permiso de lectura.</p>}
      {!identity.loading && (!identity.isAuthenticated || identity.failed) && <div className="actions" aria-label="Opciones de inicio de sesión">
        <button onClick={() => identity.signIn('google-oauth2')}>Continuar con Google</button>
        <button className="secondary" onClick={() => identity.signIn('github')}>Continuar con GitHub</button>
      </div>}
    </div>
  )}</main></>;
}

createRoot(document.getElementById('root')).render(<StrictMode><Auth><App /></Auth></StrictMode>);
