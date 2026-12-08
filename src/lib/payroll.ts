import { dayCalc, earnedFraction } from './calc';
import { addDays, daysInMonth, diffDays, eachDay, isWeekend, key, parts, shiftMonth } from './date';
import { isOfficialHoliday } from './holidays';
import { afterTax } from './money';
import type { AppState, DateKey, PayRule, Payout, Settings, WeekendShift } from './types';

function isDayOff(k: DateKey): boolean {
  return isWeekend(k) || isOfficialHoliday(k);
}

/** Перенос даты выплаты с выходного/праздника. */
export function adjustPayDate(k: DateKey, mode: WeekendShift): DateKey {
  if (mode === 'none') return k;
  const step = mode === 'before' ? -1 : 1;
  let d = k;
  for (let i = 0; i < 14 && isDayOff(d); i++) d = addDays(d, step);
  return d;
}

export function ruleDate(rule: PayRule, y: number, m: number): DateKey {
  return key(y, m, Math.min(Math.max(1, rule.day), daysInMonth(y, m)));
}

function monthBounds(y: number, m: number): [DateKey, DateKey] {
  return [key(y, m, 1), key(y, m, daysInMonth(y, m))];
}

function periodBounds(rule: PayRule, y: number, m: number): [DateKey, DateKey] {
  const dim = daysInMonth(y, m);
  const from = Math.min(Math.max(1, rule.from), dim);
  const to = Math.min(Math.max(from, rule.to), dim);
  return [key(y, m, from), key(y, m, to)];
}

interface Sum {
  gross: number;
  earned: number;
  shifts: number;
}

function sumDays(state: AppState, from: DateKey, to: DateKey, now: Date): Sum {
  const s: Sum = { gross: 0, earned: 0, shifts: 0 };
  eachDay(from, to, (k) => {
    const e = state.days[k];
    if (!e) return;
    const c = dayCalc(state, k);
    s.gross += c.total;
    s.earned += c.total * earnedFraction(k, e, state.settings, now);
    if (e.status === 'work') s.shifts++;
  });
  return s;
}

/** Правило, в которое по умолчанию попадают ежемесячные надбавки. */
export function defaultExtrasRule(settings: Settings): PayRule | undefined {
  const rules = settings.payroll.rules;
  return (
    rules.find((r) => r.mode === 'remainder') ??
    [...rules].filter((r) => r.mode === 'period').sort((a, b) => b.to - a.to)[0] ??
    rules[rules.length - 1]
  );
}

function extrasFor(settings: Settings, rule: PayRule): number {
  const fallback = defaultExtrasRule(settings);
  let s = 0;
  for (const x of settings.extras) {
    if (!x.enabled) continue;
    const owner = settings.payroll.rules.find((r) => r.id === x.ruleId) ?? fallback;
    if (owner?.id === rule.id) s += x.amount;
  }
  return s;
}

/** Сумма по правилу за расчётный месяц (y, m), без учёта налога. */
function ruleAmount(state: AppState, rule: PayRule, y: number, m: number, now: Date): Sum {
  const settings = state.settings;
  const extra = extrasFor(settings, rule);
  if (rule.mode === 'period') {
    const [a, b] = periodBounds(rule, y, m);
    const s = sumDays(state, a, b, now);
    return { gross: s.gross + extra, earned: s.earned + (s.earned > 0 ? extra : 0), shifts: s.shifts };
  }
  const [a, b] = monthBounds(y, m);
  const month = sumDays(state, a, b, now);
  if (rule.mode === 'fixed') {
    const g = Math.max(0, rule.amount) + extra;
    return { gross: g, earned: Math.min(g, month.earned), shifts: 0 };
  }
  // remainder: всё начисленное за месяц минус остальные выплаты за этот месяц
  let gross = month.gross;
  let earned = month.earned;
  const allExtras = settings.extras.filter((x) => x.enabled).reduce((t, x) => t + x.amount, 0);
  gross += allExtras;
  if (month.earned > 0) earned += allExtras;
  const firstRemainder = settings.payroll.rules.find((r) => r.mode === 'remainder');
  if (firstRemainder && firstRemainder.id !== rule.id) return { gross: 0, earned: 0, shifts: 0 };
  for (const other of settings.payroll.rules) {
    if (other.id === rule.id || other.mode === 'remainder') continue;
    const o = ruleAmount(state, other, y, m, now);
    gross -= o.gross;
    earned -= o.earned;
  }
  return { gross: Math.max(0, gross), earned: Math.max(0, earned), shifts: month.shifts };
}

/** Все выплаты, фактическая дата которых попадает в [from, to]. */
export function payoutsBetween(state: AppState, from: DateKey, to: DateKey, now: Date): Payout[] {
  const { settings } = state;
  const { payroll, tax } = settings;
  const out: Payout[] = [];

  if (payroll.kind === 'interval') {
    const n = Math.max(1, Math.round(payroll.interval.everyDays));
    const lag = Math.max(0, Math.round(payroll.interval.lagDays));
    const anchor = payroll.interval.anchor;
    const startK = Math.floor((diffDays(anchor, from) - 14) / n);
    const endK = Math.ceil((diffDays(anchor, to) + 14) / n);
    for (let i = startK; i <= endK; i++) {
      const scheduled = addDays(anchor, i * n);
      const date = adjustPayDate(scheduled, payroll.weekendShift);
      if (date < from || date > to) continue;
      const periodTo = addDays(scheduled, -lag);
      const periodFrom = addDays(periodTo, -(n - 1));
      const s = sumDays(state, periodFrom, periodTo, now);
      // ежемесячные надбавки — в выплату, чей период содержит последний день месяца
      let extra = 0;
      eachDay(periodFrom, periodTo, (k) => {
        const p = parts(k);
        if (p.d === daysInMonth(p.y, p.m)) {
          extra += settings.extras.filter((x) => x.enabled).reduce((t, x) => t + x.amount, 0);
        }
      });
      const gross = s.gross + extra;
      out.push({
        key: `interval@${scheduled}`, ruleId: 'interval', name: 'зарплата', scheduled, date,
        periodFrom, periodTo, mode: 'interval', gross,
        net: afterTax(gross, tax.enabled, tax.percent),
        earnedGross: s.earned + (s.earned > 0 ? extra : 0), shifts: s.shifts,
      });
    }
  } else {
    const pf = parts(from);
    const pt = parts(to);
    const span = (pt.y - pf.y) * 12 + (pt.m - pf.m);
    for (let i = -1; i <= span + 1; i++) {
      const { y, m } = shiftMonth(pf.y, pf.m, i);
      for (const rule of payroll.rules) {
        const scheduled = ruleDate(rule, y, m);
        const date = adjustPayDate(scheduled, payroll.weekendShift);
        if (date < from || date > to) continue;
        const t = shiftMonth(y, m, rule.monthOffset);
        const [a, b] = rule.mode === 'period' ? periodBounds(rule, t.y, t.m) : monthBounds(t.y, t.m);
        const s = ruleAmount(state, rule, t.y, t.m, now);
        out.push({
          key: `${rule.id}@${scheduled}`, ruleId: rule.id, name: rule.name, scheduled, date,
          periodFrom: a, periodTo: b, mode: rule.mode, gross: s.gross,
          net: afterTax(s.gross, tax.enabled, tax.percent),
          earnedGross: s.earned, shifts: s.shifts,
        });
      }
    }
  }
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.name.localeCompare(y.name)));
}

/** Выплаты месяца (по фактической дате). */
export function payoutsInMonth(state: AppState, y: number, m: number, now: Date): Payout[] {
  return payoutsBetween(state, key(y, m, 1), key(y, m, daysInMonth(y, m)), now);
}

/** Ближайшая выплата начиная с сегодняшнего дня. */
export function nextPayout(state: AppState, today: DateKey, now: Date): Payout | null {
  const list = payoutsBetween(state, today, addDays(today, 120), now);
  return list.find((p) => !state.received[p.key]) ?? list[0] ?? null;
}
