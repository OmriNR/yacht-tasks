export type Status = 'new' | 'in_progress' | 'done';
export type RecUnit = 'days' | 'weeks' | 'months' | 'years';
export type RecEvent = 'haulout' | 'presail' | 'asneeded';
export type Currency = 'ILS' | 'EUR';

export interface Task {
  id: number;
  parent_id: number | null;
  series_id: string | null;
  title: string;
  description: string;
  area: string;
  type: string;
  priority: number;
  status: Status;
  due_date: string | null;
  due_hours: number | null;
  due_nm: number | null;
  rec_every: number | null;
  rec_unit: RecUnit | null;
  rec_hours: number | null;
  rec_nm: number | null;
  rec_event: RecEvent | null;
  cost: number | null;
  currency: Currency;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  done_hours: number | null;
  done_nm: number | null;
}

export interface InventoryItem {
  id: number;
  name: string;
  area: string;
  part_no: string;
  qty: number;
  min_qty: number | null;
  unit: string;
  price: number | null;
  notes: string;
}

export type MeterKey = 'engine_hours' | 'nm';
export type Meters = Record<MeterKey, { value: number | null; updated_at: string | null }>;

export interface Settings {
  /** Shekels per euro, used to add up costs in different currencies */
  eur_rate: number;
}

export interface AppState {
  tasks: Task[];
  inventory: InventoryItem[];
  meters: Meters;
  settings: Settings;
}

export const STATUSES: { key: Status; label: string }[] = [
  { key: 'new', label: 'חדש' },
  { key: 'in_progress', label: 'בתהליך' },
  { key: 'done', label: 'הושלם' },
];
export const STATUS_LABEL: Record<Status, string> = { new: 'חדש', in_progress: 'בתהליך', done: 'הושלם' };

export const PRIORITIES = [
  { value: 1, label: 'דחוף' },
  { value: 2, label: 'גבוה' },
  { value: 3, label: 'בינוני' },
  { value: 4, label: 'נמוך' },
];
export const PRIORITY_LABEL: Record<number, string> = { 1: 'דחוף', 2: 'גבוה', 3: 'בינוני', 4: 'נמוך' };

/** Task types and the priority a new task of that type gets. Fixes come first. */
export const TYPES: { name: string; priority: number }[] = [
  { name: 'תקלה חמורה', priority: 1 },
  { name: 'תקלה', priority: 2 },
  { name: 'בטיחות', priority: 2 },
  { name: 'תחזוקה', priority: 3 },
  { name: 'החלפה', priority: 3 },
  { name: 'בדיקה', priority: 3 },
  { name: 'תשתית', priority: 3 },
  { name: 'טיפול', priority: 3 },
  { name: 'שפצור', priority: 3 },
  { name: 'לקנות', priority: 4 },
  { name: 'אסטטיקה', priority: 4 },
  { name: 'אחר', priority: 4 },
];

export const UNIT_LABEL: Record<RecUnit, string> = { days: 'ימים', weeks: 'שבועות', months: 'חודשים', years: 'שנים' };
export const EVENT_LABEL: Record<RecEvent, string> = {
  haulout: 'בכל הוצאה למספנה',
  presail: 'לפני כל הפלגה',
  asneeded: 'לפי הצורך',
};

export const HOURS = 'ש״מ';
export const NM = 'מ״י';
export const CURRENCY_SYMBOL: Record<Currency, string> = { ILS: '₪', EUR: '€' };
/** Inventory prices are kept in euros */
export const INVENTORY_CURRENCY = CURRENCY_SYMBOL.EUR;
