import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import { Admin, Pages, Search } from './Admin.jsx';
import { listPath, useApi, useData } from './api.js';
import { displayDate, displayLocale, Facts, Modal, MoviePreview } from './movie-preview.jsx';
import { Auth } from './Auth.jsx';
import { useIdentity } from './auth-context.js';
import './styles.css';

const number = new Intl.NumberFormat('es-EC');
const compact = new Intl.NumberFormat('es-EC', { notation: 'compact', maximumFractionDigits: 1 });
const catalogTabs = { movies: 'Películas', shows: 'Series' };
const publicRequest = { publicRead: true };

function year(value) {
  return value?.slice(0, 4);
}

// Abre la ficha de un contenido de "Más vistos" (película o serie).
function highlightSelection(row) {
  if (row.movie_id) return { type: 'movies', id: row.movie_id };
  if (row.show_id) return { type: 'shows', id: row.show_id };
  return null;
}

function WeeklyTop({ highlights, onOpen }) {
  const rows = highlights?.data;
  if (!rows || rows.length < 2) return null;
  const max = rows[0].hours_viewed || 1;
  return <section className="weekly" aria-labelledby="weekly-title">
    <div className="section-head">
      <h2 id="weekly-title">Top {rows.length} de la semana</h2>
      <p>Por horas vistas</p>
    </div>
    <ol className="rank-list">
      {rows.map((row, index) => {
        const selection = highlightSelection(row);
        return <li key={row.id}>
          <button className="rank-item" disabled={!selection} onClick={() => onOpen(selection)}>
            <span className="rank-number" aria-hidden="true">{index + 1}</span>
            <span className="rank-text">
              <strong>{row.title}</strong>
              <Facts items={[row.kind, row.season_number != null && 'Temporada ' + row.season_number]} />
              <span className="rank-bar" aria-hidden="true"><i style={{ width: (100 * row.hours_viewed / max) + '%' }} /></span>
              <span className="rank-hours">{number.format(row.hours_viewed)} horas vistas</span>
            </span>
          </button>
        </li>;
      })}
    </ol>
  </section>;
}

const monthYear = new Intl.DateTimeFormat('es-EC', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function period(start, end) {
  const format = value => monthYear.format(new Date(value + 'T00:00:00Z'));
  return format(start) + ' – ' + format(end);
}

// Estadísticas de view_summary: Top 10 semanal y totales semestrales del título.
function ViewingStats({ type, id }) {
  const stats = useData(type + '/' + id + '/views', 0, publicRequest);
  const data = stats?.data;
  return <section className="viewing" aria-labelledby="viewing-title">
    <h3 id="viewing-title">Visualización</h3>
    {!stats && <p role="status" className="muted">Cargando estadísticas…</p>}
    {stats?.error && <p className="notice error" role="alert">{stats.error}</p>}
    {data && !data.top10 && !data.periods.length && <p className="muted">NetflixDB no registra visualizaciones para este título.</p>}
    {data?.top10 && <dl className="stat-grid">
      <div><dt>Semanas en el Top 10</dt><dd>{number.format(data.top10.weeks)}</dd></div>
      {data.top10.best_rank != null && <div><dt>Mejor posición</dt><dd>N.º {data.top10.best_rank}</dd></div>}
      <div><dt>Mejor semana</dt><dd>{compact.format(data.top10.best_week_hours)} horas</dd></div>
      <div className="stat-wide"><dt>En el Top 10 entre</dt><dd>{displayDate(data.top10.first_week)} y {displayDate(data.top10.last_week)}</dd></div>
    </dl>}
    {!!data?.periods.length && <table className="period-table">
      <caption>Totales semestrales</caption>
      <thead><tr><th scope="col">Periodo</th><th scope="col">Horas vistas</th><th scope="col">Visualizaciones</th></tr></thead>
      <tbody>{data.periods.map(row => <tr key={row.start_date}>
        <td>{period(row.start_date, row.end_date)}</td>
        <td>{number.format(row.hours_viewed)}</td>
        <td>{row.views == null ? '—' : number.format(row.views)}</td>
      </tr>)}</tbody>
    </table>}
  </section>;
}

function Reservation({ movieId, onSignIn, confirming }) {
  const identity = useIdentity();
  const api = useApi();
  const path = 'movies/' + movieId + '/reservation';
  const status = useData(identity.isAuthenticated ? path : null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function reserve() {
    if (!identity.isAuthenticated) {
      onSignIn(movieId);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api(path, { method: 'PUT' });
      setSaved(result.reserved);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="reservation-actions">
      {saved || status?.data?.reserved ? <p className="reservation-confirmed" role="status">Ya tienes una reserva para esta película.</p> : <>
        {!identity.isAuthenticated && <p className="hint" id="reservation-hint">{identity.enabled ? 'Inicia sesión para guardar tu reserva.' : 'Las reservas requieren que Auth0 esté configurado.'}</p>}
        <button type="button" className="reservation-button" aria-describedby={identity.isAuthenticated ? undefined : 'reservation-hint'}
          disabled={!identity.enabled || identity.loading || busy || (identity.isAuthenticated && !status)} onClick={reserve}>
          {busy ? 'Guardando…' : confirming ? 'Confirmar reserva' : 'Reservar'}
        </button>
      </>}
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
  </>;
}

function Detail({ selection, onClose, onReservationSignIn }) {
  const { type } = selection;
  const loaded = useData(selection.item ? null : type + '/' + selection.id, 0, publicRequest);
  const item = selection.item ?? loaded?.data;
  const seasons = useData(type === 'shows' ? 'shows/' + selection.id + '/seasons' : null, 0, publicRequest);
  const fields = item ? [
    ['Título original', item.original_title],
    item.release_date ? ['Estreno', displayDate(item.release_date)]
      : ['Estreno (primera temporada)', item.first_release_date && displayDate(item.first_release_date)],
    ['Idioma o región', displayLocale(item.locale)],
    ['Duración', item.runtime != null && item.runtime + ' min'],
    ['Disponible en todo el mundo', item.available_globally == null ? null : item.available_globally ? 'Sí' : 'No'],
  ].filter(([, value]) => value) : [];
  const footer = item && type === 'movies' && <Reservation movieId={item.id}
    onSignIn={onReservationSignIn} confirming={selection.confirming} />;
  return <Modal title={item?.title ?? 'Cargando…'} label={type === 'movies' ? 'Película' : 'Serie'} onClose={onClose}
    wide={!!item?.preview_url} footer={footer}>
    {!item && !loaded?.error && <p role="status">Cargando ficha…</p>}
    {loaded?.error && <p className="notice error" role="alert">{loaded.error}</p>}
    {item && <div className={item.preview_url ? 'detail detail-with-art' : 'detail'}>
      {item.preview_url && <div className="detail-art"><MoviePreview movie={item} /></div>}
      <div>
        {fields.length > 0 && <dl className="fact-grid">{fields.map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        )}</dl>}
        {!fields.length && type === 'movies' && <p className="muted">NetflixDB solo tiene registrado el título de esta película.</p>}
        <ViewingStats type={type} id={item.id} />
        {type === 'shows' && <section className="seasons" aria-labelledby="seasons-title">
          <h3 id="seasons-title">Temporadas</h3>
          {!seasons && <p role="status">Cargando temporadas…</p>}
          {seasons?.error && <p className="notice error" role="alert">{seasons.error}</p>}
          {seasons?.data?.length === 0 && <p className="muted">Esta serie aún no tiene temporadas registradas.</p>}
          {!!seasons?.data?.length && <ol className="season-list">{seasons.data.map(season => <li key={season.id}>
            <span><strong>{season.title}</strong>
              {season.original_title && season.original_title !== season.title && <span className="muted">{season.original_title}</span>}
              <Facts items={[season.season_number != null && 'Temporada ' + season.season_number,
                season.release_date && displayDate(season.release_date), season.runtime != null && season.runtime + ' min']} /></span>
          </li>)}</ol>}
        </section>}
      </div>
    </div>}
  </Modal>;
}

function Catalog({ returnMovie, clearReturnMovie, onReservationSignIn }) {
  const [type, setType] = useState('movies');
  const [title, setTitle] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const selection = detail ?? (returnMovie && { type: 'movies', id: returnMovie, confirming: true });
  const highlights = useData('highlights', 0, publicRequest);
  const result = useData(listPath(type, title, page), 0, publicRequest);
  return <>
    <div className="shell page">
      <section id="catalogo" className="catalog" aria-labelledby="catalog-title">
        <div className="section-head">
          <h1 id="catalog-title">Catálogo</h1>
          <Search key={type} onSearch={value => { setTitle(value); setPage(1); }} />
        </div>
        <div className="catalog-tabs" role="group" aria-label="Tipo de contenido">{Object.entries(catalogTabs).map(([value, label]) =>
          <button key={value} aria-pressed={type === value} onClick={() => { setType(value); setTitle(''); setPage(1); }}>{label}</button>)}
        </div>
        {title && <p className="muted query">Resultados para «{title}». <button className="link-button" onClick={() => { setTitle(''); setPage(1); }}>Ver todo</button></p>}
        {!result && <p role="status" className="muted">Cargando catálogo…</p>}
        {result?.error && <p className="notice error" role="alert">{result.error}</p>}
        {result?.data?.length === 0 && <p role="status" className="empty">No hay títulos que coincidan con «{title}». Prueba con otra palabra del título.</p>}
        {!!result?.data?.length && <ul className="poster-grid">{result.data.map(item => <li key={item.id}>
          <button className="title-card" onClick={() => setDetail({ type, id: item.id, item })}>
            <MoviePreview movie={item} illustrate />
            <span className="title-card-info">
              <strong>{item.title}</strong>
              <Facts items={[year(item.release_date ?? item.first_release_date), item.runtime != null && item.runtime + ' min', displayLocale(item.locale)]} />
            </span>
          </button>
        </li>)}</ul>}
        {result?.data && <Pages page={page} hasNext={result.hasNext} total={result.total} pages={result.pages} onPage={value => {
          setPage(value); document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' });
        }} />}
      </section>
      <WeeklyTop highlights={highlights} onOpen={setDetail} />
    </div>
    {selection && <Detail key={selection.type + selection.id} selection={selection} onClose={() => {
      setDetail(null);
      clearReturnMovie?.();
    }} onReservationSignIn={onReservationSignIn} />}
  </>;
}

const DATABASE = 'Username-Password-Authentication';

// Formulario de correo: el correo se envía a Auth0 como login_hint y la contraseña se escribe en la
// página de Auth0 (Authorization Code + PKCE). Así la aplicación nunca recibe ni almacena contraseñas.
function EmailSignIn({ identity }) {
  const [email, setEmail] = useState('');
  return <form className="email-form" onSubmit={event => {
    event.preventDefault();
    identity.signIn(DATABASE, { login_hint: email.trim() });
  }}>
    <label className="field">Correo electrónico
      <input type="email" name="email" autoComplete="username" required maxLength={254}
        placeholder="nombre@correo.com" value={email} onChange={event => setEmail(event.target.value)} />
    </label>
    <button type="submit" className="wide">Continuar</button>
    <p className="hint">Al pulsar <strong>Continuar</strong>, irás a Auth0 para introducir tu contraseña.</p>
    <p className="signup">¿No tienes cuenta? <button type="button" className="link-button"
      onClick={() => identity.signIn(DATABASE, { screen_hint: 'signup', ...(email.trim() && { login_hint: email.trim() }) })}>Crear una cuenta</button></p>
  </form>;
}

function SignIn({ identity }) {
  return <div className="sign-in">
    <section className="sign-in-panel" aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">Inicia sesión en Videoteca</h1>
      {identity.loading && <p role="status">Comprobando la sesión…</p>}
      {identity.failed && <p className="notice error" role="alert">No se pudo validar la sesión. {identity.failureReason}</p>}
      {!identity.loading && <>
        <EmailSignIn identity={identity} />
        <p className="divider">o continúa con</p>
        <div className="provider-list">
          <button className="provider" onClick={() => identity.signIn('google-oauth2')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" /></svg>
            Google
          </button>
          <button className="provider" onClick={() => identity.signIn('github')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z" /></svg>
            GitHub
          </button>
        </div>
      </>}
    </section>
  </div>;
}

function MyReservations({ onCatalog }) {
  const api = useApi();
  const [revision, setRevision] = useState(0);
  const result = useData('reservations', revision);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [pendingCancel, setPendingCancel] = useState(null);
  const count = result?.data?.length;

  async function cancel(movie) {
    setBusyId(movie.movie_id);
    setFeedback(null);
    try {
      await api('movies/' + movie.movie_id + '/reservation', { method: 'DELETE' });
      setPendingCancel(null);
      setRevision(value => value + 1);
      setFeedback({ message: 'Reserva cancelada para «' + movie.title + '».' });
    } catch (failure) {
      setFeedback({ error: true, message: failure.message });
    } finally {
      setBusyId(null);
    }
  }

  return <section className="shell page reservations" aria-labelledby="reservations-title">
    <div className="section-head reservations-head">
      <div>
        <h1 id="reservations-title">Mis reservas</h1>
        {count > 0 && <p>{number.format(count)} {count === 1 ? 'película reservada' : 'películas reservadas'}</p>}
      </div>
      <button type="button" className="ghost small" onClick={onCatalog}>Explorar catálogo</button>
    </div>
    {!result && <p role="status" className="muted">Cargando reservas…</p>}
    {result?.error && <p role="alert" className="notice error">{result.error}</p>}
    {feedback && !pendingCancel && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'notice error' : 'reservation-confirmed'}>{feedback.message}</p>}
    {count === 0 && <div className="empty reservation-empty"><h2>Todavía no tienes reservas</h2>
      <p>Abre la ficha de una película del catálogo para reservarla.</p></div>}
    {count > 0 && <ul className="reservation-list">{result.data.map(movie => <li key={movie.movie_id}>
      <MoviePreview movie={{ ...movie, id: movie.movie_id }} illustrate />
      <div className="reservation-info">
        <h2>{movie.title}</h2>
        <Facts items={[year(movie.release_date), movie.runtime != null && movie.runtime + ' min']} />
        <p className="hint">Reservada el {displayDate(movie.reserved_at)}</p>
        {movie.archived_at && <p className="hint">Película archivada</p>}
      </div>
      <div className="reservation-card-actions">
        {!movie.archived_at && <button type="button" className="ghost small" onClick={() => setSelectedMovie(movie.movie_id)}>Ver ficha</button>}
        <button type="button" className="link-button danger-text" disabled={busyId !== null}
          onClick={() => { setFeedback(null); setPendingCancel(movie); }}>Cancelar reserva</button>
      </div>
    </li>)}</ul>}
    {selectedMovie && <Detail selection={{ type: 'movies', id: selectedMovie }} onClose={() => setSelectedMovie(null)} />}
    {pendingCancel && <Modal title="¿Cancelar la reserva?" onClose={() => setPendingCancel(null)}>
      <p>Se quitará «{pendingCancel.title}» de tus reservas.</p>
      {feedback?.error && <p className="notice error" role="alert">{feedback.message}</p>}
      <div className="modal-actions">
        <button type="button" className="ghost" disabled={busyId !== null} onClick={() => setPendingCancel(null)}>Conservar reserva</button>
        <button type="button" className="danger" disabled={busyId !== null} onClick={() => cancel(pendingCancel)}>
          {busyId ? 'Cancelando…' : 'Sí, cancelar'}
        </button>
      </div>
    </Modal>}
  </section>;
}

function App() {
  const [screen, setScreen] = useState(() => new URLSearchParams(window.location.search).has('error') ? 'login' : 'catalog');
  const [reservationMovie, setReservationMovie] = useState(null);
  const identity = useIdentity();
  const canRead = identity.enabled && identity.permissions.includes('read:catalog');
  const canManage = identity.enabled && identity.permissions.includes('manage:catalog');
  const administering = screen === 'admin' && canManage;
  const signedIn = identity.enabled && identity.isAuthenticated;
  const canReserve = signedIn && (canRead || canManage);
  const viewingReservations = screen === 'reservations' && canReserve;
  const signingIn = identity.enabled && screen === 'login' && (!signedIn || identity.failed);
  return <>
    <a className="skip-link" href="#contenido">Saltar al contenido</a>
    <header className="topbar"><div className="shell topbar-inner">
      <button className="brand" onClick={() => setScreen('catalog')}>
        <svg viewBox="0 0 32 32" aria-hidden="true"><path className="ticket" d="M4 8h24v5.2a2.8 2.8 0 0 0 0 5.6V24H4v-5.2a2.8 2.8 0 0 0 0-5.6z" /><path className="perforation" d="M12 10v12" /></svg>
        Videoteca
      </button>
      <nav aria-label="Navegación principal">
        <button className="nav-link" aria-current={!administering && !signingIn && !viewingReservations ? 'page' : undefined} onClick={() => setScreen('catalog')}>Catálogo</button>
        {canReserve && <button className="nav-link" aria-current={viewingReservations ? 'page' : undefined} onClick={() => setScreen('reservations')}>Mis reservas</button>}
        {canManage && <button className="nav-link" aria-current={administering ? 'page' : undefined} onClick={() => setScreen('admin')}>Administración</button>}
      </nav>
      <div className="account">
        {signedIn && !identity.loading && (canRead || canManage) && <span className="role-chip">{canManage ? 'Administrador' : 'Lector'}</span>}
        {signedIn && <button className="ghost small" onClick={identity.signOut}>Cerrar sesión</button>}
        {identity.enabled && !identity.isAuthenticated && !identity.loading && <button className="small" onClick={() => { setReservationMovie(null); setScreen('login'); }}>Iniciar sesión</button>}
      </div>
    </div></header>
    <main id="contenido">
      {administering ? <div className="shell page"><Admin /></div> : viewingReservations ? <MyReservations onCatalog={() => setScreen('catalog')} /> : signingIn ?
        <SignIn identity={{ ...identity, signIn: (connection, extra) => identity.signIn(connection, extra,
          reservationMovie ? { reservationMovie } : undefined) }} /> :
        <Catalog returnMovie={canReserve ? identity.returnMovie : null} clearReturnMovie={identity.clearReturnMovie}
          onReservationSignIn={id => { setReservationMovie(String(id)); setScreen('login'); }} />}
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<StrictMode><Auth><App /></Auth></StrictMode>);
