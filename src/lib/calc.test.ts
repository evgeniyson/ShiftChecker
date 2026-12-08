import { describe, expect, it } from 'vitest';
import { calcDay, earnedFraction, sumRange } from './calc';
import { addDays, monthGrid, overlapNight, spanMin } from './date';
import { defaultState, normalizeState } from './defaults';
import { applyPattern } from './patterns';
import { adjustPayDate, payoutsBetween, payoutsInMonth } from './payroll';
import type { AppState } from './types';

function state(mut?: (s: AppState) => void): AppState {
  const s = defaultState();
  s.settings.night.enabled = false;
  s.settings.holiday.enabled = false;
  s.settings.tax.enabled = false;
  s.settings.shiftTypes = [
    { id: 'd', name: 'день', short: 'день', color: '#fff', start: '09:00', end: '21:00', breakMin: 0, payMode: 'hourly', rate: 300, night: true },
    { id: 's', name: 'смена', short: 'см', color: '#fff', start: '08:00', end: '20:00', breakMin: 0, payMode: 'shift', rate: 4800, night: true },
    { id: 'n', name: 'ночь', short: 'ночь', color: '#fff', start: '20:00', end: '08:00', breakMin: 0, payMode: 'hourly', rate: 300, night: true },
  ];
  mut?.(s);
  return s;
}

describe('даты', () => {
  it('сетка месяца начинается с понедельника', () => {
    const g = monthGrid(2026, 11); // декабрь 2026, 1-е — вторник
    expect(g[0][0]).toBeNull();
    expect(g[0][1]).toBe('2026-12-01');
    expect(g.flat().filter(Boolean)).toHaveLength(31);
  });
  it('смена через полночь', () => {
    expect(spanMin('20:00', '08:00')).toBe(720);
    expect(overlapNight(20 * 60, 32 * 60, '22:00', '06:00')).toBe(480);
    expect(overlapNight(9 * 60, 21 * 60, '22:00', '06:00')).toBe(0);
    expect(overlapNight(0, 8 * 60, '22:00', '06:00')).toBe(360);
  });
});

describe('расчёт дня', () => {
  it('почасовая оплата с перерывом', () => {
    const s = state((x) => (x.settings.shiftTypes[0].breakMin = 60));
    const c = calcDay('2026-12-08', { status: 'work', shiftId: 'd' }, s.settings);
    expect(c.hours).toBe(11);
    expect(c.total).toBe(3300);
  });
  it('оплата за смену + премия − штраф + сверхурочка', () => {
    const s = state();
    const c = calcDay('2026-12-08', { status: 'work', shiftId: 's', bonus: 1000, deduction: 200, overtimeH: 2 }, s.settings);
    // 4800/12 = 400 ₽/ч, сверхурочно 2 × 400 × 1.5 = 1200
    expect(c.total).toBe(4800 + 1000 - 200 + 1200);
  });
  it('ночная надбавка 20%', () => {
    const s = state((x) => (x.settings.night.enabled = true));
    const c = calcDay('2026-12-08', { status: 'work', shiftId: 'n' }, s.settings);
    expect(c.nightHours).toBe(8);
    expect(c.night).toBeCloseTo(8 * 300 * 0.2);
    expect(c.total).toBeCloseTo(3600 + 480);
  });
  it('праздник ×2', () => {
    const s = state((x) => (x.settings.holiday.enabled = true));
    const c = calcDay('2027-01-07', { status: 'work', shiftId: 'd' }, s.settings);
    expect(c.holiday).toBe(true);
    expect(c.total).toBe(7200);
    const manual = calcDay('2027-01-07', { status: 'work', shiftId: 'd', holiday: false }, s.settings);
    expect(manual.total).toBe(3600);
  });
  it('отпуск оплачивается ставкой дня', () => {
    const s = state((x) => (x.settings.statusPay.vacation = 2000));
    expect(calcDay('2026-12-08', { status: 'vacation' }, s.settings).total).toBe(2000);
    expect(calcDay('2026-12-08', { status: 'off' }, s.settings).total).toBe(0);
  });
  it('живой счётчик: половина смены', () => {
    const s = state();
    const f = earnedFraction('2026-12-08', { status: 'work', shiftId: 'd' }, s.settings, new Date(2026, 11, 8, 15, 0));
    expect(f).toBeCloseTo(0.5);
  });
});

describe('выплаты', () => {
  it('аванс за 1–15 и зарплата за 16–конец прошлого месяца', () => {
    const s = state();
    s.settings.payroll.weekendShift = 'none';
    s.days = applyPattern({}, { steps: ['d', 'off'], from: '2026-11-01', to: '2026-12-31', overwrite: true, markOff: false });
    const now = new Date(2027, 0, 1);
    const dec = payoutsInMonth(s, 2026, 11, now);
    expect(dec.map((p) => p.name)).toEqual(['зарплата', 'аванс']);
    const nov = sumRange(s, '2026-11-16', '2026-11-30', now);
    expect(dec[0].gross).toBe(nov.gross);
    expect(dec[0].periodFrom).toBe('2026-11-16');
    const adv = sumRange(s, '2026-12-01', '2026-12-15', now);
    expect(dec[1].gross).toBe(adv.gross);
  });
  it('схема по умолчанию: 20-го за 1–15, 5-го следующего месяца за 16–конец', () => {
    const s = state();
    s.settings.payroll.weekendShift = 'none';
    s.days = applyPattern({}, { steps: ['d'], from: '2026-11-01', to: '2027-01-31', overwrite: true, markOff: false });
    const now = new Date(2027, 1, 1);
    const ps = payoutsBetween(s, '2026-12-01', '2027-01-31', now);
    const row = (p: (typeof ps)[number]) => `${p.date} ${p.periodFrom}..${p.periodTo} ${p.gross}`;
    expect(ps.map(row)).toEqual([
      `2026-12-05 2026-11-16..2026-11-30 ${15 * 3600}`,
      `2026-12-20 2026-12-01..2026-12-15 ${15 * 3600}`,
      `2027-01-05 2026-12-16..2026-12-31 ${16 * 3600}`,
      `2027-01-20 2027-01-01..2027-01-15 ${15 * 3600}`,
    ]);
  });
  it('по умолчанию выплата показывается ровно в указанное число', () => {
    const s = state();
    const ps = payoutsBetween(s, '2026-12-01', '2027-01-31', new Date(2027, 1, 1));
    expect(ps.map((p) => p.date)).toEqual(['2026-12-05', '2026-12-20', '2027-01-05', '2027-01-20']);
  });
  it('выплату с выходного можно переносить на рабочий день перед ним', () => {
    const s = state();
    s.settings.payroll.weekendShift = 'before';
    const ps = payoutsBetween(s, '2026-12-01', '2027-01-31', new Date(2027, 1, 1));
    expect(ps.map((p) => `${p.scheduled}→${p.date}`)).toEqual([
      '2026-12-05→2026-12-04', // сб → пт
      '2026-12-20→2026-12-18', // вс → пт
      '2027-01-05→2026-12-31', // новогодние каникулы
      '2027-01-20→2027-01-20',
    ]);
  });
  it('старые настройки по умолчанию (25-го и 10-го) переводятся на 20-е и 5-е', () => {
    const old = defaultState();
    old.version = 1;
    old.settings.payroll.rules = [
      { id: 'advance', name: 'аванс', day: 25, monthOffset: 0, mode: 'period', from: 1, to: 15, amount: 0 },
      { id: 'salary', name: 'зарплата', day: 10, monthOffset: -1, mode: 'period', from: 16, to: 31, amount: 0 },
    ];
    const migrated = normalizeState(JSON.parse(JSON.stringify(old)));
    expect(migrated.settings.payroll.rules.map((r) => r.day)).toEqual([20, 5]);
    expect(migrated.settings.payroll.weekendShift).toBe('none');
    // свои настройки в новой версии не трогаем
    const mine = normalizeState({ ...JSON.parse(JSON.stringify(old)), version: 3 });
    expect(mine.settings.payroll.rules.map((r) => r.day)).toEqual([25, 10]);
    const chosen = defaultState();
    chosen.settings.payroll.weekendShift = 'before';
    expect(normalizeState(JSON.parse(JSON.stringify(chosen))).settings.payroll.weekendShift).toBe('before');
  });
  it('фиксированный аванс + остаток', () => {
    const s = state();
    s.settings.payroll.weekendShift = 'none';
    s.settings.payroll.rules = [
      { id: 'a', name: 'аванс', day: 25, monthOffset: 0, mode: 'fixed', from: 1, to: 15, amount: 10000 },
      { id: 'b', name: 'зарплата', day: 10, monthOffset: -1, mode: 'remainder', from: 1, to: 31, amount: 0 },
    ];
    s.settings.extras = [{ id: 'x', name: 'надбавка', amount: 5000, enabled: true }];
    s.days = applyPattern({}, { steps: ['d'], from: '2026-12-01', to: '2026-12-10', overwrite: true, markOff: false });
    const now = new Date(2027, 1, 1);
    const ps = payoutsBetween(s, '2026-12-01', '2027-01-31', now);
    const adv = ps.find((p) => p.ruleId === 'a' && p.date === '2026-12-25')!;
    const rest = ps.find((p) => p.ruleId === 'b' && p.date === '2027-01-10')!;
    expect(adv.gross).toBe(10000);
    expect(rest.gross).toBe(10 * 3600 + 5000 - 10000);
  });
  it('перенос выплаты с выходного на пятницу', () => {
    expect(adjustPayDate('2026-10-10', 'before')).toBe('2026-10-09'); // сб → пт
    expect(adjustPayDate('2026-10-11', 'after')).toBe('2026-10-12'); // вс → пн
    expect(adjustPayDate('2027-01-10', 'before')).toBe('2026-12-31'); // каникулы
  });
  it('выплата раз в неделю', () => {
    const s = state();
    s.settings.payroll = { ...s.settings.payroll, kind: 'interval', weekendShift: 'none', interval: { everyDays: 7, anchor: '2026-12-07', lagDays: 1 } };
    s.days = applyPattern({}, { steps: ['d'], from: '2026-11-30', to: '2026-12-13', overwrite: true, markOff: false });
    const ps = payoutsBetween(s, '2026-12-01', '2026-12-31', new Date(2027, 0, 1));
    expect(ps[0].date).toBe('2026-12-07');
    expect(ps[0].periodFrom).toBe('2026-11-30');
    expect(ps[0].periodTo).toBe('2026-12-06');
    expect(ps[0].gross).toBe(7 * 3600);
    expect(ps.map((p) => p.date)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  });
  it('налог 13%', () => {
    const s = state((x) => (x.settings.tax.enabled = true));
    s.settings.payroll.weekendShift = 'none';
    s.days = { '2026-12-02': { status: 'work', shiftId: 'd' } };
    const p = payoutsInMonth(s, 2026, 11, new Date(2027, 0, 1)).find((x) => x.name === 'аванс')!;
    expect(p.net).toBeCloseTo(3600 * 0.87);
  });
});

describe('график', () => {
  it('2/2 не перезаписывает отмеченные дни', () => {
    const days = applyPattern({ '2026-12-02': { status: 'vacation' } }, {
      steps: ['d', 'd', 'off', 'off'], from: '2026-12-01', to: '2026-12-08', overwrite: false, markOff: true,
    });
    expect(days['2026-12-01'].status).toBe('work');
    expect(days['2026-12-02'].status).toBe('vacation');
    expect(days['2026-12-03'].status).toBe('off');
    expect(days[addDays('2026-12-01', 4)].status).toBe('work');
  });
});
