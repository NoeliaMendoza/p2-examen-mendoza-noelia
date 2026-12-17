import { useState } from 'react';
import { listPath, useApi, useData } from './api.js';
import { displayDate, MoviePreview } from './movie-preview.jsx';

const labels = { movies: 'Películas', shows: 'Series', seasons: 'Temporadas' };
const names = { movies: 'película', shows: 'serie', seasons: 'temporada' };

export function Search({ initial = '', onSearch }) {
  const [value, setValue] = useState(initial);
  return <form role="search" className="search" onSubmit={event => { event.preventDefault(); onSearch(value.trim()); }}>
    <input aria-label="Buscar por título" placeholder="Buscar por título…" type="search" value={value}
      maxLength={120} onChange={event => setValue(event.target.value)} />
    <button type="submit">Buscar</button>
  </form>;
}

export function Pages({ page, hasNext, onPage }) {
  if (page === 1 && !hasNext) return null;
  return <nav className="pages" aria-label="Paginación">
    <button disabled={page === 1} onClick={() => onPage(page - 1)}>Anterior</button>
    <span>Página {page}</span>
    <button disabled={!hasNext || page === 99999} onClick={() => onPage(page + 1)}>Siguiente</button>
  </nav>;
}

function ShowPicker({ record, value, onChange }) {
  const [query, setQuery] = useState('');
  const result = useData(listPath('shows', query));
  const saved = useData(record.tv_show_id ? 'shows/' + record.tv_show_id : null);
  const options = result?.data ?? [];
  return <>
    <label>Buscar serie por título<input type="search" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} /></label>
    <label>Serie <select required value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Selecciona una serie</option>
      {value && !options.some(show => show.id === value) && <option value={value}>{saved?.data?.title ?? 'Serie #' + value}</option>}
      {options.map(show => <option value={show.id} key={show.id}>{show.title}</option>)}
    </select></label>
    {result?.error && <p role="alert">{result.error}</p>}
    {result?.data?.length === 0 && <p role="status">No se encontraron series.</p>}
  </>;
}

function RecordForm({ type, record, onSave, onCancel }) {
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
        onSave(record.id ? 'Cambios guardados.' : 'Registro creado.', saved);
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <form className="editor" onSubmit={save}>
    <h3>{record.id ? 'Editar ' : 'Nueva '}{names[type]}</h3>
    <fieldset disabled={busy} className="form-grid">
      <label>Título<input name="title" required maxLength={255} defaultValue={record.title ?? ''} /></label>
      <label>Título original<input name="original_title" maxLength={255} defaultValue={record.original_title ?? ''} /></label>
      <label>Fecha de estreno<input type="date" name="release_date" defaultValue={record.release_date ?? ''} /></label>
      {type !== 'shows' && <label>Duración en minutos<input type="number" name="runtime" min="0" max="2147483647" defaultValue={record.runtime ?? ''} /></label>}
      {type === 'movies' && <label>Imagen de vista previa (URL HTTPS)<input type="url" name="preview_url" maxLength={2048} defaultValue={record.preview_url ?? ''} /></label>}
      {type !== 'seasons' && <>
        <label>Idioma o región<input name="locale" maxLength={10} defaultValue={record.locale ?? ''} /></label>
        <label>Disponible globalmente<select name="available_globally" defaultValue={String(record.available_globally ?? '')}>
          <option value="">Sin dato</option><option value="true">Sí</option><option value="false">No</option>
        </select></label>
      </>}
      {type === 'seasons' && <>
        <label>Número de temporada<input type="number" name="season_number" min="0" max="2147483647" defaultValue={record.season_number ?? ''} /></label>
        <ShowPicker record={record} value={showId} onChange={setShowId} />
      </>}
      {type === 'shows' && !record.id && <>
        <label className="checkbox-field"><input type="checkbox" checked={withFirstSeason}
          onChange={event => setWithFirstSeason(event.target.checked)} /> Crear con primera temporada</label>
        {withFirstSeason && <label>Título de la primera temporada<input name="first_season_title" required maxLength={255} /></label>}
      </>}
    </fieldset>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions"><button type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}

function RecordDetails({ type, status, id, onClose }) {
  const result = useData(type + '/' + id + '?' + new URLSearchParams({ status }));
  const record = result?.data;
  return <section className="editor" aria-label="Ficha del registro">
    <div className="section-title"><h3>{record?.title ?? 'Consultar registro'}</h3><button className="secondary" onClick={onClose}>Cerrar ficha</button></div>
    {!result && <p role="status">Cargando registro…</p>}
    {result?.error && <p role="alert" className="error">{result.error}</p>}
    {record && <>
      {type === 'movies' && <div className="detail-preview"><MoviePreview movie={record} /></div>}
      <dl><div><dt>ID</dt><dd>{record.id}</dd></div><div><dt>Estado</dt><dd>{record.archived_at ? 'Archivado el ' + displayDate(record.archived_at) : 'Activo'}</dd></div>
        <div><dt>Título original</dt><dd>{record.original_title || '—'}</dd></div><div><dt>Estreno</dt><dd>{displayDate(record.release_date)}</dd></div>
        {'runtime' in record && <div><dt>Duración</dt><dd>{record.runtime == null ? '—' : record.runtime + ' min'}</dd></div>}
        {'locale' in record && <div><dt>Idioma o región</dt><dd>{record.locale || '—'}</dd></div>}
        {'available_globally' in record && <div><dt>Disponibilidad global</dt><dd>{record.available_globally == null ? '—' : record.available_globally ? 'Sí' : 'No'}</dd></div>}
        {type === 'seasons' && <><div><dt>Temporada</dt><dd>{record.season_number ?? '—'}</dd></div><div><dt>ID de serie</dt><dd>{record.tv_show_id ?? '—'}</dd></div></>}
      </dl>
    </>}
  </section>;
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

  function changeType(value) {
    setType(value); setStatus('active'); setQuery(''); setPage(1); resetPanel();
  }

  function resetPanel() {
    setEditor(null); setDetailId(null); setPendingDelete(null); setFeedback(null);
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
      finish(restore ? 'Registro restaurado.' : 'Registro archivado.');
    } catch (error) {
      setPendingDelete(null); setFeedback({ message: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return <section className="admin">
    <h1>Administración</h1>
    <div className="tabs" aria-label="Módulos de administración">
      {Object.entries(labels).map(([value, label]) => <button key={value} className="tab" aria-pressed={type === value}
        disabled={busy} onClick={() => changeType(value)}>{label}</button>)}
    </div>
    <div className="toolbar">
      <Search key={type + ':' + query} initial={query} onSearch={value => { setQuery(value); setPage(1); }} />
      <div className="actions toolbar-actions"><label>Estado <select value={status} disabled={busy} onChange={event => {
        setStatus(event.target.value); setPage(1); resetPanel();
      }}><option value="active">Activos</option><option value="archived">Archivados</option></select></label>
      {status === 'active' && <button disabled={busy} onClick={() => { resetPanel(); setEditor({}); }}>Crear {names[type]}</button>}</div>
    </div>
    {detailId && <RecordDetails type={type} status={status} id={detailId} onClose={() => setDetailId(null)} />}
    {editor && <RecordForm key={type + (editor.id ?? 'new')} type={type} record={editor} onSave={finish} onCancel={() => setEditor(null)} />}
    {pendingDelete && <section className="editor" aria-label="Confirmar archivado">
      <p>¿Archivar «{pendingDelete.title}»? {type === 'shows' && 'Sus temporadas también dejarán de mostrarse en el catálogo.'}</p>
      <div className="actions"><button className="danger" disabled={busy} onClick={() => changeArchive(pendingDelete)}>Confirmar archivado</button>
        <button className="secondary" disabled={busy} onClick={() => setPendingDelete(null)}>Cancelar</button></div>
    </section>}
    {feedback && <p className={feedback.error ? 'error' : 'success'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {!result && <p role="status">Cargando registros…</p>}
    {result?.error && <p className="error" role="alert">{result.error}</p>}
    {result?.data && <>
      {result.data.length === 0 ? <p role="status">No hay registros en esta página.</p> :
        <div className="table-wrap"><table><thead><tr><th>ID</th><th>Título</th><th>Estreno</th><th>Acciones</th></tr></thead>
          <tbody>{result.data.map(record => <tr key={record.id}><td>{record.id}</td><td>{record.title}</td><td>{displayDate(record.release_date)}</td>
            <td className="row-actions"><button className="text-button" disabled={busy} onClick={() => { resetPanel(); setDetailId(record.id); }}>Ver</button>
              {status === 'active' ? <><button className="text-button" disabled={busy} onClick={() => { resetPanel(); setEditor(record); }}>Editar</button>
                <button className="text-button remove" disabled={busy} onClick={() => { resetPanel(); setPendingDelete(record); }}>Archivar</button></>
                : <button className="text-button" disabled={busy} onClick={() => changeArchive(record, true)}>Restaurar</button>}</td></tr>)}</tbody>
        </table></div>}
      <Pages page={page} hasNext={result.hasNext} onPage={setPage} />
    </>}
  </section>;
}
