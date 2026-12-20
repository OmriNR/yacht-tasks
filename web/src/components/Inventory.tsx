import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { INVENTORY_CURRENCY, InventoryItem } from '../types';
import { api } from '../api';
import { searchMatch, fmtNum } from '../logic';
import { Icon } from './Icon';
import Modal from './Modal';

export default function Inventory() {
  const { state, run } = useStore();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Partial<InventoryItem> | null>(null);

  const grouped = useMemo(() => {
    const g = new Map<string, InventoryItem[]>();
    for (const i of state.inventory) {
      if (!searchMatch({ title: `${i.name} ${i.part_no}`, description: i.notes, area: i.area }, q)) continue;
      g.set(i.area, [...(g.get(i.area) || []), i]);
    }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0], 'he'));
  }, [state.inventory, q]);

  const low = state.inventory.filter((i) => i.min_qty != null && i.qty <= i.min_qty).length;
  const bump = (i: InventoryItem, d: number) => run(() => api.updateItem(i.id, { qty: Math.max(0, i.qty + d) }));

  return (
    <div className="inv">
      <div className="maint-top">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="חיפוש פריט או מק״ט…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn primary" onClick={() => setEditing({ qty: 1 })}><Icon name="plus" size={16} /> פריט חדש</button>
      </div>
      {low > 0 && <div className="notice"><Icon name="alert" /> {low} פריטים מתחת לכמות המינימום</div>}
      {grouped.map(([area, items]) => (
        <section key={area} className="inv-group">
          <h3>{area} <span className="count">{items.length}</span></h3>
          <div className="inv-list">
            {items.map((i) => {
              const isLow = i.min_qty != null && i.qty <= i.min_qty;
              return (
                <div key={i.id} className={`inv-row ${isLow ? 'low' : ''} ${i.qty === 0 ? 'empty-stock' : ''}`} onClick={() => setEditing(i)}>
                  <div className="inv-main">
                    <h4>{i.name}</h4>
                    <div className="card-meta">
                      {i.part_no && <span className="mono small">{i.part_no}</span>}
                      {i.price != null && <span className="muted small">{INVENTORY_CURRENCY}{i.price}</span>}
                      {i.notes && <span className="muted small ellipsis">{i.notes}</span>}
                      {(i.links || []).map((url) => (
                        <a key={url} className="shop-link" href={url} target="_blank" rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()} title={url}>
                          <Icon name="link" size={12} />{hostOf(url)}
                        </a>
                      ))}
                    </div>
                  </div>
                  <div className="stepper" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => bump(i, 1)} aria-label="הוסף"><Icon name="plus" size={14} /></button>
                    <span><b>{fmtNum(i.qty)}</b>{i.unit && <small> {i.unit}</small>}</span>
                    <button onClick={() => bump(i, -1)} disabled={i.qty <= 0} aria-label="הפחת"><Icon name="minus" size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!grouped.length && <p className="empty">אין פריטים{q && ' שמתאימים לחיפוש'}</p>}
      {editing && <ItemDialog item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** The shop's name from a link, e.g. "amazon.com" */
const hostOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};

const LINK_SLOTS = 3;

function ItemDialog({ item, onClose }: { item: Partial<InventoryItem>; onClose: () => void }) {
  const { run, areas } = useStore();
  const [f, setF] = useState<Partial<InventoryItem>>(item);
  const [links, setLinks] = useState<string[]>(() =>
    Array.from({ length: LINK_SLOTS }, (_, i) => item.links?.[i] || ''));
  const set = (k: keyof InventoryItem) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const save = async () => {
    if (!f.name?.trim()) return;
    const body = { ...f, links: links.map((l) => l.trim()).filter(Boolean) };
    const r = await run(() => (f.id ? api.updateItem(f.id!, body) : api.createItem(body)), 'נשמר');
    if (r) onClose();
  };
  const del = async () => {
    if (!f.id || !confirm(`למחוק את "${f.name}"?`)) return;
    await run(() => api.deleteItem(f.id!), 'הפריט נמחק');
    onClose();
  };
  return (
    <Modal title={f.id ? 'עריכת פריט' : 'פריט חדש'} onClose={onClose}>
      <div className="form-grid">
        <label className="field full"><span>שם</span><input autoFocus value={f.name ?? ''} onChange={set('name')} /></label>
        <label className="field"><span>מדור</span>
          <input list="areas-list" value={f.area ?? ''} onChange={set('area')} />
        </label>
        <label className="field"><span>מק״ט / מס׳ סידורי</span><input value={f.part_no ?? ''} onChange={set('part_no')} dir="auto" /></label>
        <label className="field"><span>כמות</span><input type="number" inputMode="decimal" value={f.qty ?? ''} onChange={set('qty')} /></label>
        <label className="field"><span>יחידה</span><input placeholder="ליטר, יח׳…" value={f.unit ?? ''} onChange={set('unit')} /></label>
        <label className="field"><span>מינימום במלאי</span><input type="number" inputMode="decimal" value={f.min_qty ?? ''} onChange={set('min_qty')} /></label>
        <label className="field"><span>מחיר ({INVENTORY_CURRENCY})</span><input type="number" inputMode="decimal" value={f.price ?? ''} onChange={set('price')} /></label>
        <label className="field full"><span>הערות</span><textarea rows={2} value={f.notes ?? ''} onChange={set('notes')} /></label>
        <div className="field full">
          <span>איפה לקנות (קישורים)</span>
          {links.map((l, i) => (
            <div key={i} className="link-input">
              <input dir="ltr" type="url" inputMode="url" placeholder="https://…" value={l} aria-label={`קישור ${i + 1}`}
                onChange={(e) => setLinks(links.map((x, j) => (j === i ? e.target.value : x)))} />
              {/^https?:\/\//i.test(l.trim()) && (
                <a className="icon-btn subtle" href={l.trim()} target="_blank" rel="noopener noreferrer" title="פתיחה" aria-label="פתיחת הקישור">
                  <Icon name="link" size={16} />
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
      <datalist id="areas-list">{areas.map((a) => <option key={a} value={a} />)}</datalist>
      <div className="modal-actions">
        <button className="btn primary" onClick={save} disabled={!f.name?.trim()}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
        {f.id && <button className="btn danger ms-auto" onClick={del}><Icon name="trash" size={16} /> מחיקה</button>}
      </div>
    </Modal>
  );
}
