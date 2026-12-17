import { useCallback, useEffect, useState } from 'react';
import { listPath, useApi, useData } from './api.js';
import { displayDate, displayLocale, Modal, MoviePreview } from './movie-preview.jsx';

const labels = { movies: 'Películas', shows: 'Series', seasons: 'Temporadas' };
const names = { movies: 'película', shows: 'serie', seasons: 'temporada' };
const articles = { movies: 'Nueva película', shows: 'Nueva serie', seasons: 'Nueva temporada' };

export function Search({ initial = '', onSearch, label = 'Buscar por título' }) {
  const [value, setValue] = useState(initial);
  return <form role="search" className="search" onSubmit={event => { event.preventDefault(); onSearch(value.trim()); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
    <input aria-label={label} placeholder={label + '…'} type="search" value={value}
      maxLength={120} onChange={event => setValue(event.target.value)} />
    <button type="submit" className="small">Buscar</button>
  </form>;
}

const formatCount = new Intl.NumberFormat('es-EC');

export function Pages({ page, hasNext, total, pages, onPage }) {
  const empty = total === '0';
  const lastPage = Math.min(Number(pages), 99999);
  return <nav className="pages" aria-label="Paginación">
    <div className="page-control">
      <button className="page-step" aria-label="Página anterior" disabled={page === 1} onClick={() => onPage(page - 1)}>
        <span aria-hidden="true">‹</span>
      </button>
      <span className="page-position" aria-live="polite">
        {empty ? '0 páginas' : `Página ${formatCount.format(page)}${pages ? ' de ' + formatCount.format(pages) : ''}`}
      </span>
      <button className="page-step" aria-label="Página siguiente" disabled={!hasNext || page === 99999} onClick={() => onPage(page + 1)}>
        <span aria-hidden="true">›</span>
      </button>
    </div>
    {lastPage > 1 && <form className="page-jump" key={page} onSubmit={event => {
      event.preventDefault();
      const target = Number(new FormData(event.currentTarget).get('page'));
      if (Number.isInteger(target) && target >= 1 && target <= lastPage && target !== page) onPage(target);
    }}>
      <input type="number" name="page" aria-label="Número de página" placeholder={String(page)} min={1} max={lastPage} required />
      <button type="submit" className="ghost small" aria-label="Ir a la página indicada">Ir</button>
    </form>}
    {total != null && <p className="page-total">{formatCount.format(total)} {total === '1' ? 'registro' : 'registros'}</p>}
  </nav>;
}

function ShowPicker({ record, value, onChange }) {
  const [query, setQuery] = useState('');
  const result = useData(listPath('shows', query));
  const saved = useData(record.tv_show_id ? 'shows/' + record.tv_show_id : null);
  const options = result?.data ?? [];
  return <div className="field-group span-2">
    <label className="field">Buscar la serie<input type="search" value={query} maxLength={120}
      placeholder="Escribe parte del título" onChange={event => setQuery(event.target.value)} /></label>
    <label className="field">Serie<select required value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Selecciona una serie</option>
      {value && !options.some(show => show.id === value) && <option value={value}>{saved?.data?.title ?? 'Serie ' + value}</option>}
      {options.map(show => <option value={show.id} key={show.id}>{show.title}</option>)}
    </select></label>
    {result?.error && <p className="notice error span-2" role="alert">{result.error}</p>}
    {result?.data?.length === 0 && <p className="hint span-2" role="status">Ninguna serie activa coincide con esa búsqueda.</p>}
  </div>;
}

function RecordForm({ type, record, onSave, onClose }) {
  const api = useApi();
  const [showId, setShowId] = useState(record.tv_show_id ?? '');
  const [withFirstSeason, setWithFirstSeason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const firstSeason = { title: body.first_season_title };
    delete body.first_season_title;
    for (const field of ['runtime', 'season_number']) {
      if (field in body) body[field] = body[field] === '' ? null : Number(body[field]);
    }
    if ('available_globally' in body) body.available_globally = body.available_globally === '' ? null : body.available_globally === 'true';
    if (type === 'seasons') body.tv_show_id = showId;
    setBusy(true);
    setError('');
    try {
      if (withFirstSeason) {
        const saved = await api('shows/with-first-season', { method: 'POST', body: { show: body, firstSeason } });
        onSave('Serie y primera temporada creadas.', saved.show);
      } else {
        const saved = await api(type + (record.id ? '/' + record.id : ''), { method: record.id ? 'PATCH' : 'POST', body });
        onSave(record.id ? 'Cambios guardados.' : (type === 'shows' ? 'Serie creada.' : type === 'movies' ? 'Película creada.' : 'Temporada creada.'), saved);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <Modal title={record.id ? 'Editar «' + record.title + '»' : articles[type]} label={labels[type]} onClose={onClose}>
    <form onSubmit={save}>
      <fieldset disabled={busy} className="form-grid">
        <label className="field span-2"><span>Título <span className="required">(obligatorio)</span></span>
          <input name="title" required maxLength={255} defaultValue={record.title ?? ''} autoFocus /></label>
        <label className="field span-2">Título original<input name="original_title" maxLength={255} defaultValue={record.original_title ?? ''} /></label>
        <label className="field">Fecha de estreno<input type="date" name="release_date" defaultValue={record.release_date ?? ''} /></label>
        {type !== 'shows' && <label className="field">Duración (minutos)<input type="number" name="runtime" min="0" max="2147483647" defaultValue={record.runtime ?? ''} /></label>}
        {type !== 'seasons' && <>
          <label className="field">Idioma o región<input name="locale" maxLength={10} placeholder="es, en, ko…" defaultValue={record.locale ?? ''} /></label>
          <label className="field">Disponible en todo el mundo<select name="available_globally" defaultValue={String(record.available_globally ?? '')}>
            <option value="">Sin dato</option><option value="true">Sí</option><option value="false">No</option>
          </select></label>
        </>}
        {type === 'movies' && <label className="field span-2">Imagen de carátula (URL HTTPS)
          <input type="url" name="preview_url" maxLength={2048} placeholder="https://…" defaultValue={record.preview_url ?? ''} /></label>}
        {type === 'seasons' && <>
          <label className="field">Número de temporada<input type="number" name="season_number" min="0" max="2147483647" defaultValue={record.season_number ?? ''} /></label>
          <ShowPicker record={record} value={showId} onChange={setShowId} />
        </>}
        {type === 'shows' && !record.id && <div className="transaction-box span-2">
          <label className="check"><input type="checkbox" checked={withFirstSeason}
            onChange={event => setWithFirstSeason(event.target.checked)} /> Crear también la primera temporada</label>
          <p className="hint">La serie y su temporada se guardan en una sola transacción: si una falla, no se guarda ninguna.</p>
          {withFirstSeason && <label className="field">Título de la primera temporada
            <input name="first_season_title" required maxLength={255} /></label>}
        </div>}
      </fieldset>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="ghost" onClick={onClose} disabled={busy}>Cancelar</button>
        <button type="submit" disabled={busy}>{busy ? 'Guardando…' : record.id ? 'Guardar cambios' : 'Crear ' + names[type]}</button>
      </div>
    </form>
  </Modal>;
}

function RecordDetails({ type, status, id, onClose }) {
  const result = useData(type + '/' + id + '?' + new URLSearchParams({ status }));
  const record = result?.data;
  return <Modal title={record?.title ?? 'Cargando…'} label={'Ficha de ' + names[type]} onClose={onClose}>
    {!result && <p role="status">Cargando registro…</p>}
    {result?.error && <p role="alert" className="notice error">{result.error}</p>}
    {record && <>
      {type === 'movies' && <div className="detail-art small-art"><MoviePreview movie={record} illustrate /></div>}
      <dl className="fact-grid">
        <div><dt>ID</dt><dd>{record.id}</dd></div>
        <div><dt>Estado</dt><dd>{record.archived_at ? 'Archivado el ' + displayDate(record.archived_at) : 'Activo'}</dd></div>
        <div><dt>Título original</dt><dd>{record.original_title || '—'}</dd></div>
        <div><dt>Estreno</dt><dd>{displayDate(record.release_date)}</dd></div>
        <div><dt>Creado</dt><dd>{displayDate(record.created_date)}</dd></div>
        <div><dt>Última modificación</dt><dd>{displayDate(record.modified_date)}</dd></div>
        {'runtime' in record && <div><dt>Duración</dt><dd>{record.runtime == null ? '—' : record.runtime + ' min'}</dd></div>}
        {'locale' in record && <div><dt>Idioma o región</dt><dd>{displayLocale(record.locale) || '—'}</dd></div>}
        {'available_globally' in record && <div><dt>Disponible en todo el mundo</dt><dd>{record.available_globally == null ? '—' : record.available_globally ? 'Sí' : 'No'}</dd></div>}
        {type === 'seasons' && <><div><dt>Número de temporada</dt><dd>{record.season_number ?? '—'}</dd></div>
          <div><dt>ID de la serie</dt><dd>{record.tv_show_id ?? '—'}</dd></div></>}
      </dl>
    </>}
  </Modal>;
}

function Toast({ feedback, onDone }) {
  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timer = setTimeout(onDone, 4000);
    return () => clearTimeout(timer);
  }, [feedback, onDone]);
  if (!feedback) return null;
  return <div className={feedback.error ? 'toast toast-error' : 'toast'} role={feedback.error ? 'alert' : 'status'}>
    <span>{feedback.message}</span>
    <button className="link-button" onClick={onDone}>Cerrar</button>
  </div>;
}

export function Admin() {
  const api = useApi();
  const [type, setType] = useState('movies');
  const [status, setStatus] = useState('active');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const result = useData(listPath(type, query, page, status), revision);
  const clearFeedback = useCallback(() => setFeedback(null), []);

  function changeType(value) {
    setType(value); setStatus('active'); setQuery(''); setPage(1); resetPanel();
  }

  function resetPanel() {
    setEditor(null); setDetailId(null); setPendingDelete(null);
  }

  function finish(message, saved) {
    resetPanel(); setFeedback({ message });
    if (saved) {
      setQuery(saved.title.slice(0, 120));
      setPage(1);
    }
    setRevision(value => value + 1);
  }

  async function changeArchive(record, restore = false) {
    setBusy(true);
    try {
      await api(type + '/' + record.id + (restore ? '/restore' : ''), { method: restore ? 'PATCH' : 'DELETE' });
      if (page > 1 && result?.data?.length === 1) setPage(page - 1);
      finish(restore ? '«' + record.title + '» se restauró.' : '«' + record.title + '» se archivó.');
    } catch (error) {
      setPendingDelete(null); setFeedback({ message: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return <section className="admin" aria-labelledby="admin-title">
    <div className="admin-head">
      <div>
        <h1 id="admin-title">Administración</h1>
        <p className="muted">Crea, edita, archiva y restaura los títulos del catálogo.</p>
      </div>
      {status === 'active' && <button disabled={busy} onClick={() => { resetPanel(); setEditor({}); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>{articles[type]}</button>}
    </div>

    <div className="module-tabs" role="group" aria-label="Módulos">
      {Object.entries(labels).map(([value, label]) => <button key={value} aria-pressed={type === value}
        disabled={busy} onClick={() => changeType(value)}>{label}</button>)}
    </div>

    <div className="toolbar">
      <Search key={type + ':' + query} initial={query} onSearch={value => { setQuery(value); setPage(1); }} />
      <div className="segmented" role="group" aria-label="Estado de los registros">
        {[['active', 'Activos'], ['archived', 'Archivados']].map(([value, label]) =>
          <button key={value} aria-pressed={status === value} disabled={busy}
            onClick={() => { setStatus(value); setPage(1); resetPanel(); }}>{label}</button>)}
      </div>
    </div>

    {query && <p className="muted query">Mostrando resultados para «{query}». <button className="link-button" onClick={() => { setQuery(''); setPage(1); }}>Ver todo</button></p>}
    {!result && <p role="status" className="muted">Cargando registros…</p>}
    {result?.error && <p className="notice error" role="alert">{result.error}</p>}
    {result?.data && <>
      {result.data.length === 0 ? <p role="status" className="empty">
        {status === 'archived' ? 'No hay ' + labels[type].toLowerCase() + ' archivadas en esta página.' : 'No hay registros que coincidan. Crea uno nuevo o cambia la búsqueda.'}</p> :
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">ID</th><th scope="col">Título</th><th scope="col">Estreno</th>
            {type === 'seasons' && <th scope="col">Temporada</th>}<th scope="col">Estado</th><th scope="col"><span className="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>{result.data.map(record => <tr key={record.id}>
            <td className="id-cell">{record.id}</td>
            <td className="title-cell">{record.title}</td>
            <td>{displayDate(record.release_date)}</td>
            {type === 'seasons' && <td>{record.season_number ?? '—'}</td>}
            <td><span className={record.archived_at ? 'badge badge-archived' : 'badge'}>{record.archived_at ? 'Archivado' : 'Activo'}</span></td>
            <td className="row-actions">
              <button className="link-button" disabled={busy} onClick={() => { resetPanel(); setDetailId(record.id); }}>Ver</button>
              {status === 'active' ? <>
                <button className="link-button" disabled={busy} onClick={() => { resetPanel(); setEditor(record); }}>Editar</button>
                <button className="link-button danger-text" disabled={busy} onClick={() => { resetPanel(); setPendingDelete(record); }}>Archivar</button>
              </> : <button className="link-button" disabled={busy} onClick={() => changeArchive(record, true)}>Restaurar</button>}
            </td>
          </tr>)}</tbody>
        </table></div>}
      <Pages page={page} hasNext={result.hasNext} total={result.total} pages={result.pages} onPage={setPage} />
    </>}

    {detailId && <RecordDetails type={type} status={status} id={detailId} onClose={() => setDetailId(null)} />}
    {editor && <RecordForm key={type + (editor.id ?? 'new')} type={type} record={editor} onSave={finish} onClose={() => setEditor(null)} />}
    {pendingDelete && <Modal title={'¿Archivar «' + pendingDelete.title + '»?'} label={labels[type]} onClose={() => setPendingDelete(null)}>
      <p>El registro dejará de mostrarse en el catálogo. Se conservan sus relaciones y estadísticas, y puedes restaurarlo desde <strong>Archivados</strong>.
        {type === 'shows' && ' Sus temporadas también dejarán de mostrarse.'}</p>
      <div className="modal-actions">
        <button className="ghost" disabled={busy} onClick={() => setPendingDelete(null)}>Cancelar</button>
        <button className="danger" disabled={busy} onClick={() => changeArchive(pendingDelete)}>{busy ? 'Archivando…' : 'Archivar'}</button>
      </div>
    </Modal>}
    <Toast feedback={feedback} onDone={clearFeedback} />
  </section>;
}
