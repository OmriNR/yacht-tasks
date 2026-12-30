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
  /** The cost in shekels, fixed when it was entered (euros at that day's Bank of Israel rate) */
  cost_ils: number | null;
  fx_rate: number | null;
  fx_date: string | null;
  /** 'boi' = Bank of Israel rate; 'manual' = the app's rate, used when the bank couldn't be reached */
  fx_source: 'boi' | 'manual' | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  done_hours: number | null;
  done_nm: number | null;
  sail_id: number | null;
  /** For faults: the day the fault happened (falls back to created_at) */
  fault_date: string | null;
  /** For faults: how it was fixed */
  solution: string;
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
  /** Up to three links to shops that sell the part */
  links: string[];
}

export type MeterKey = 'engine_hours' | 'nm';
export type Meters = Record<MeterKey, { value: number | null; updated_at: string | null }>;

export interface Settings {
  /** Shekels per euro, used to add up costs in different currencies */
  eur_rate: number;
  /** The day of the Bank of Israel rate in eur_rate; null when it was typed in by hand */
  eur_rate_date: string | null;
}

export type WindDir = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export type CrewRole = 'skipper' | 'crew' | 'guest';

/** A voyage as stored; its legs are the sails that point at it. See Voyage in sails.ts for the assembled one. */
export interface VoyageRow {
  id: number;
  title: string;
}

/** One leg of a voyage */
export interface Sail {
  id: number;
  voyage_id: number;
  /** Local wall-clock time, 'YYYY-MM-DDTHH:MM' */
  depart_at: string | null;
  arrive_at: string | null;
  from_place: string;
  to_place: string;
  engine_start: number | null;
  engine_end: number | null;
  distance_nm: number | null;
  avg_speed: number | null;
  max_speed: number | null;
  wind_speed: number | null;
  wind_gust: number | null;
  wind_dir: WindDir | null;
  wave_height: number | null;
  weather: string | null;
  fuel_added: number | null;
  notes: string;
  cover_photo_id: number | null;
  crew: { crew_id: number; role: CrewRole }[];
  created_at: string;
  updated_at: string;
}

export interface CrewMember {
  id: number;
  /** In English, as in the passport */
  name: string;
  passport_no: string;
  passport_country: string;
  birth_year: number | null;
  phone: string;
  phone2: string;
  /** Always the same role on every sail */
  role: CrewRole;
  passport_expiry: string | null;
}

export interface SailPhoto {
  id: number;
  sail_id: number;
  width: number;
  height: number;
  caption: string;
  created_at: string;
}

export interface SailLogEntry {
  id: number;
  sail_id: number;
  /** Local wall-clock time, 'YYYY-MM-DDTHH:MM' */
  at: string;
  lat: number | null;
  lon: number | null;
  /** Metres */
  accuracy: number | null;
  speed_kn: number | null;
  /** Degrees from north */
  course: number | null;
  note: string;
  /** Written by the half-hourly automatic log */
  auto: boolean;
}

export interface AppState {
  tasks: Task[];
  inventory: InventoryItem[];
  meters: Meters;
  settings: Settings;
  voyages: VoyageRow[];
  /** All legs, latest first */
  sails: Sail[];
  crew: CrewMember[];
  photos: SailPhoto[];
  log: SailLogEntry[];
}

export const WIND_DIRS: { key: WindDir; label: string; deg: number }[] = [
  { key: 'N', label: 'צפון', deg: 0 },
  { key: 'NE', label: 'צפון-מזרח', deg: 45 },
  { key: 'E', label: 'מזרח', deg: 90 },
  { key: 'SE', label: 'דרום-מזרח', deg: 135 },
  { key: 'S', label: 'דרום', deg: 180 },
  { key: 'SW', label: 'דרום-מערב', deg: 225 },
  { key: 'W', label: 'מערב', deg: 270 },
  { key: 'NW', label: 'צפון-מערב', deg: 315 },
];
export const WEATHER: { key: string; label: string; emoji: string }[] = [
  { key: 'clear', label: 'בהיר', emoji: '☀️' },
  { key: 'partly', label: 'מעונן חלקית', emoji: '⛅' },
  { key: 'cloudy', label: 'מעונן', emoji: '☁️' },
  { key: 'rain', label: 'גשם', emoji: '🌧️' },
  { key: 'storm', label: 'סערה', emoji: '⛈️' },
  { key: 'fog', label: 'ערפל', emoji: '🌫️' },
];
export const ROLE_LABEL: Record<CrewRole, string> = { skipper: 'סקיפר', crew: 'צוות', guest: 'אורח' };
export const KN = 'קשר';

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
  { name: 'תקלה קלה', priority: 3 },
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

/** Task types that are faults, most severe first: they show in the fault log, with a fault date and a solution */
export const FAULT_TYPES = ['תקלה חמורה', 'בטיחות', 'תקלה', 'תקלה קלה'];
export const isFault = (t: Pick<Task, 'type'>) => FAULT_TYPES.includes(t.type);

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
