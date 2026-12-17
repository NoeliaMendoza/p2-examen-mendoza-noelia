import { useState } from 'react';

const illustrations = ['/vista-bosque.jpg', '/vista-ciudad.jpg', '/vista-carretera.jpg'];

export function MoviePreview({ movie }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const custom = movie.preview_url && failedUrl !== movie.preview_url;
  const illustration = illustrations[Number(BigInt(movie.id) % BigInt(illustrations.length))];
  return <span className="movie-preview">
    <img src={custom ? movie.preview_url : illustration} alt="" loading="lazy" decoding="async"
      referrerPolicy="no-referrer" onError={custom ? () => setFailedUrl(movie.preview_url) : undefined} />
    {!custom && <span className="preview-label">Vista ilustrativa</span>}
  </span>;
}

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' });

export function displayDate(value) {
  return value ? dateFormat.format(new Date(value.slice(0, 10) + 'T00:00:00Z')) : '—';
}
