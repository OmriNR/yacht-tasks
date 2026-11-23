import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { SailPhoto } from '../types';
import { api, photoUrl } from '../api';
import { prepareImage } from '../images';
import { Icon } from './Icon';

/**
 * Photo collage for a sail. `ensureSail` returns the sail's id, saving a new sail first if needed,
 * so photos can be added straight from the "new sail" form.
 */
export default function Gallery({ photos, coverId, ensureSail, onSetCover }: {
  photos: SailPhoto[];
  coverId: number | null;
  ensureSail: () => Promise<number | undefined>;
  onSetCover: (id: number) => void;
}) {
  const { run, toast } = useStore();
  const [uploading, setUploading] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    if (input.current) input.current.value = '';
    const sailId = await ensureSail();
    if (!sailId) return;
    setUploading(list.length);
    let ok = 0;
    for (const f of list) {
      try {
        await api.addPhoto(sailId, await prepareImage(f));
        ok++;
      } catch (e) {
        toast((e as Error).message, 'error');
      }
      setUploading((n) => n - 1);
    }
    await run(async () => {}, ok ? (ok === 1 ? 'התמונה נוספה' : `${ok} תמונות נוספו`) : undefined);
  };

  // Cover first, then in upload order
  const ordered = [...photos].sort((a, b) => (a.id === coverId ? -1 : b.id === coverId ? 1 : a.id - b.id));

  return (
    <>
      <div className={`gallery n${Math.min(ordered.length + uploading, 5)}`}>
        {ordered.map((p, i) => (
          <button key={p.id} className="tile" onClick={() => setOpen(i)} aria-label={p.caption || `תמונה ${i + 1}`}>
            <img src={photoUrl(p.id, true)} alt={p.caption} loading="lazy" />
            {p.caption && <span className="tile-caption">{p.caption}</span>}
          </button>
        ))}
        {Array.from({ length: uploading }, (_, i) => <div key={`u${i}`} className="tile loading" />)}
        <button className="tile add" onClick={() => input.current?.click()} disabled={uploading > 0}>
          <Icon name="camera" size={26} />
          <span>{uploading ? 'מעלה…' : 'הוספת תמונות'}</span>
        </button>
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
      {open != null && ordered[open] && (
        <Lightbox photos={ordered} index={open} coverId={coverId} onIndex={setOpen} onClose={() => setOpen(null)} onSetCover={onSetCover} />
      )}
    </>
  );
}

function Lightbox({ photos, index, coverId, onIndex, onClose, onSetCover }: {
  photos: SailPhoto[]; index: number; coverId: number | null;
  onIndex: (i: number) => void; onClose: () => void; onSetCover: (id: number) => void;
}) {
  const { run } = useStore();
  const p = photos[index];
  const [caption, setCaption] = useState(p.caption);
  const touchX = useRef<number | null>(null);
  useEffect(() => setCaption(p.caption), [p.id, p.caption]);

  // In RTL "next" is to the left
  const go = (d: number) => onIndex((index + d + photos.length) % photos.length);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); }
      if (e.key === 'ArrowLeft') go(1);
      if (e.key === 'ArrowRight') go(-1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const saveCaption = () => caption !== p.caption && run(() => api.updatePhoto(p.id, caption.trim()));
  const del = async () => {
    if (!confirm('למחוק את התמונה?')) return;
    await run(() => api.deletePhoto(p.id), 'התמונה נמחקה');
    if (photos.length === 1) onClose();
    else if (index === photos.length - 1) onIndex(index - 1);
  };

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="תמונה"
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) go(dx > 0 ? 1 : -1);
      }}>
      <div className="lb-top">
        <button className="lb-btn" onClick={onClose} aria-label="סגירה"><Icon name="close" /></button>
        <span className="lb-count">{index + 1} / {photos.length}</span>
        <div className="lb-actions">
          <button className={`lb-btn ${p.id === coverId ? 'on' : ''}`} onClick={() => onSetCover(p.id)}
            title={p.id === coverId ? 'תמונת השער' : 'הגדרה כתמונת שער'} aria-label="תמונת שער">
            <Icon name="star" />
          </button>
          <a className="lb-btn" href={photoUrl(p.id)} download={`sail-photo-${p.id}.jpg`} title="הורדה" aria-label="הורדה">
            <Icon name="download" />
          </a>
          <button className="lb-btn" onClick={del} title="מחיקה" aria-label="מחיקה"><Icon name="trash" /></button>
        </div>
      </div>
      <div className="lb-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {photos.length > 1 && <button className="lb-nav prev" onClick={() => go(-1)} aria-label="הקודמת"><Icon name="back" size={28} /></button>}
        <img key={p.id} src={photoUrl(p.id)} alt={p.caption} style={{ aspectRatio: `${p.width} / ${p.height}` }} />
        {photos.length > 1 && <button className="lb-nav next" onClick={() => go(1)} aria-label="הבאה"><Icon name="next" size={28} /></button>}
      </div>
      <input className="lb-caption" placeholder="הוספת כיתוב…" value={caption} onChange={(e) => setCaption(e.target.value)}
        onBlur={saveCaption} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </div>
  );
}
