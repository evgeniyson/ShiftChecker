import type { DateKey, HM } from './types';

const pad = (n: number) => (n < 10 ? '0' + n : String(n));

export function key(y: number, m: number, d: number): DateKey {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

export function keyOf(date: Date): DateKey {
  return key(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Разбирает 'YYYY-MM-DD' как локальную дату (не UTC). */
export function parse(k: DateKey): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function parts(k: DateKey): { y: number; m: number; d: number } {
  const [y, m, d] = k.split('-').map(Number);
  return { y, m: m - 1, d };
}

export function todayKey(): DateKey {
  return keyOf(new Date());
}

export function addDays(k: DateKey, n: number): DateKey {
  const { y, m, d } = parts(k);
  return keyOf(new Date(y, m, d + n));
}

export function diffDays(a: DateKey, b: DateKey): number {
  const pa = parts(a);
  const pb = parts(b);
  return Math.round((Date.UTC(pb.y, pb.m, pb.d) - Date.UTC(pa.y, pa.m, pa.d)) / 86400000);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

/** Нормализует (год, месяц) при выходе месяца за 0..11. */
export function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const t = y * 12 + m + delta;
  return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
}

/** День недели, понедельник = 0 … воскресенье = 6. */
export function weekdayMon(k: DateKey): number {
  return (parse(k).getDay() + 6) % 7;
}

export function isWeekend(k: DateKey): boolean {
  return weekdayMon(k) >= 5;
}

/** Сетка месяца с понедельника: массив недель, в каждой 7 ключей или null. */
export function monthGrid(y: number, m: number): (DateKey | null)[][] {
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const total = daysInMonth(y, m);
  const cells: (DateKey | null)[] = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(key(y, m, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (DateKey | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function eachDay(from: DateKey, to: DateKey, fn: (k: DateKey) => void): void {
  let k = from;
  let guard = 0;
  while (k <= to && guard++ < 4000) {
    fn(k);
    k = addDays(k, 1);
  }
}

export function toMin(t: HM): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function fromMin(min: number): HM {
  const v = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

/** Длительность смены в минутах; конец <= начала — через полночь. */
export function spanMin(start: HM, end: HM): number {
  const s = toMin(start);
  let e = toMin(end);
  if (e <= s) e += 1440;
  return e - s;
}

/** Пересечение [s,e) (минуты, e может быть > 1440) с ночным окном from–to. */
export function overlapNight(s: number, e: number, from: HM, to: HM): number {
  const nf = toMin(from);
  let nt = toMin(to);
  if (nt <= nf) nt += 1440;
  let total = 0;
  // окно может начаться накануне (−1440), сегодня или завтра
  for (const off of [-1440, 0, 1440]) {
    const a = Math.max(s, nf + off);
    const b = Math.min(e, nt + off);
    if (b > a) total += b - a;
  }
  return total;
}

export const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
];
export const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
export const MONTHS_PREP = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре',
];
export const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const WEEKDAYS_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

/** «8 декабря» */
export function fmtDay(k: DateKey): string {
  const { m, d } = parts(k);
  return `${d} ${MONTHS_GEN[m]}`;
}

/** «8 дек» */
export function fmtDayShort(k: DateKey): string {
  const { m, d } = parts(k);
  return `${d} ${MONTHS_SHORT[m]}`;
}

/** «1–15 дек», «16 ноя – 30 ноя» */
export function fmtRange(a: DateKey, b: DateKey): string {
  const pa = parts(a);
  const pb = parts(b);
  if (pa.y === pb.y && pa.m === pb.m) return `${pa.d}–${pb.d} ${MONTHS_SHORT[pa.m]}`;
  return `${fmtDayShort(a)} – ${fmtDayShort(b)}`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

/** «сегодня», «завтра», «через 5 дней», «3 дня назад» */
export function fmtRelative(k: DateKey, today: DateKey): string {
  const n = diffDays(today, k);
  if (n === 0) return 'сегодня';
  if (n === 1) return 'завтра';
  if (n === -1) return 'вчера';
  if (n > 0) return `через ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  return `${-n} ${plural(-n, 'день', 'дня', 'дней')} назад`;
}

export function fmtHours(h: number): string {
  const r = Math.round(h * 100) / 100;
  return (Number.isInteger(r) ? String(r) : r.toFixed(r * 10 === Math.round(r * 10) ? 1 : 2)).replace('.', ',');
}
