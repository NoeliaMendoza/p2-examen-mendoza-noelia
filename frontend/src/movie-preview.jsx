import { useEffect, useRef, useState } from 'react';

const illustrations = ['/vista-bosque.jpg', '/vista-ciudad.jpg', '/vista-carretera.jpg'];

export function MoviePreview({ movie, illustrate = false }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const custom = movie.preview_url && failedUrl !== movie.preview_url;
  if (!custom && !illustrate) return null;
  const source = custom ? movie.preview_url : illustrations[Number(BigInt(movie.id) % BigInt(illustrations.length))];
  return <span className="poster">
    <img src={source} alt="" loading="lazy" decoding="async"
      referrerPolicy="no-referrer" onError={custom ? () => setFailedUrl(movie.preview_url) : undefined} />
  </span>;
}

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' });
const languageNames = new Intl.DisplayNames(['es'], { type: 'language', fallback: 'none' });

export function displayLocale(value) {
  const code = value?.trim().replaceAll('_', '-');
  if (!code) return null;
  let label;
  try { label = languageNames.of(code); } catch { return code.toUpperCase(); }
  return label ? label.charAt(0).toLocaleUpperCase('es') + label.slice(1) + ' (' + code.toUpperCase() + ')' : code.toUpperCase();
}

export function displayDate(value) {
  return value ? dateFormat.format(new Date(value.slice(0, 10) + 'T00:00:00Z')) : '—';
}

// Lista de datos breves (año, duración, idioma) sin separadores tipográficos.
export function Facts({ items, className = 'facts' }) {
  const visible = items.filter(Boolean);
  if (!visible.length) return null;
  return <span className={className}>{visible.map(item => <span key={item}>{item}</span>)}</span>;
}

// Ventana modal accesible basada en <dialog>: Escape y el botón de cierre la cierran.
export function Modal({ title, label, onClose, wide = false, footer, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className={'modal' + (wide ? ' modal-wide' : '') + (footer ? ' modal-with-footer' : '')} onClose={onClose}
    aria-labelledby="modal-title" onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
    <div className="modal-body">
      <header className="modal-head">
        <div>{label && <p className="modal-label">{label}</p>}<h2 id="modal-title">{title}</h2></div>
        <button type="button" className="icon-button" aria-label="Cerrar" onClick={() => dialog.current.close()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      {children}
    </div>
    {footer && <footer className="modal-footer">{footer}</footer>}
  </dialog>;
}
