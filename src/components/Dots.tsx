import { useMemo, useState } from 'react';
import { dayCalc } from '../lib/calc';
import { MONTHS_SHORT, daysInMonth, fmtDay, key } from '../lib/date';
import { rub } from '../lib/money';
import type { AppState, DateKey, Payout } from '../lib/types';
import { DotCanvas, warm, type Dot } from './DotCanvas';
import { useCalm } from './ui';

interface Pal {
  work: (t: number) => string;
  rest: string;
  vacation: string;
  sick: string;
  pay: string;
  holiday: string;
}

function palette(paper: boolean): Pal {
  return paper
    ? { work: () => '#0b0b0c', rest: '#b9b5ac', vacation: '#4f78b8', sick: '#e5533d', pay: '#e5533d', holiday: '#e5533d' }
    : { work: warm, rest: '#7c78a8', vacation: '#a8c6f0', sick: '#f2a0a6', pay: '#ffc15e', holiday: '#6a7fc4' };
}

/** Точечная гистограмма месяца: столбик точек на каждый день. */
export function MonthDots({
  state, y, m, today, paper, payouts,
}: { state: AppState; y: number; m: number; today: DateKey; paper: boolean; payouts: Payout[] }) {
  const calm = useCalm();
  const ROWS = 9;
  const n = daysInMonth(y, m);
  const dots = useMemo(() => {
    const pal = palette(paper);
    const out: Dot[] = [];
    let max = 0;
    let min = Infinity;
    for (let d = 1; d <= n; d++) {
      const k = key(y, m, d);
      const t = dayCalc(state, k).total;
      max = Math.max(max, t);
      if (state.days[k]?.status === 'work' && t > 0) min = Math.min(min, t);
    }
    const spread = (t: number) => (max > min ? (t - min) / (max - min) : 1);
    const payDays = new Set(payouts.map((p) => p.date));
    for (let d = 1; d <= n; d++) {
      const k = key(y, m, d);
      const e = state.days[k];
      const c = dayCalc(state, k);
      const future = k > today;
      const col = d - 1;
      if (payDays.has(k)) out.push({ col, row: 0, r: 0.5, color: pal.pay, glow: 1, ring: pal.pay });
      if (e?.status === 'work' && c.total > 0) {
        const v = max ? c.total / max : 0;
        const count = Math.max(1, Math.round(v * (ROWS - 1)));
        for (let i = 0; i < count; i++) {
          const t = i / (ROWS - 2);
          out.push({
            col, row: ROWS - 1 - i,
            r: 0.5 + 0.5 * v * (0.75 + 0.25 * t),
            color: pal.work(paper ? 0 : 0.12 + 0.4 * t + 0.48 * Math.sqrt(spread(c.total))),
            glow: future ? 0.12 : 0.45 + 0.55 * v,
            alpha: future ? (paper ? 0.28 : 0.42) : 1,
            core: !future && i === count - 1 && v > 0.9,
            pulse: k === today && i === count - 1,
          });
        }
      } else if (e) {
        const color = e.status === 'vacation' ? pal.vacation : e.status === 'sick' ? pal.sick : pal.rest;
        out.push({ col, row: ROWS - 1, r: e.status === 'off' ? 0.32 : 0.45, color, glow: 0.25, alpha: future ? 0.5 : 1, pulse: k === today });
      } else if (k === today) {
        out.push({ col, row: ROWS - 1, r: 0.3, color: paper ? '#0b0b0c' : '#ffffff', glow: 0.4, pulse: true });
      }
    }
    return out;
  }, [state, y, m, n, today, paper, payouts]);

  return (
    <>
      <DotCanvas
        className="month-dots"
        dots={dots}
        cols={n}
        rows={ROWS}
        paper={paper}
        calm={calm}
        origin={[0.5, 1]}
        ariaLabel={`заработок по дням: столбик точек на каждый день месяца, чем выше и крупнее — тем больше`}
      />
      <div className="dots-axis" aria-hidden="true">
        <span>1</span>
        <span>{Math.round(n / 2)}</span>
        <span>{n}</span>
      </div>
    </>
  );
}

/** Год в точках: каждая точка — день, размер — заработок. */
export function YearDots({
  state, y, today, paper, portrait, onPickDay,
}: { state: AppState; y: number; today: DateKey; paper: boolean; portrait: boolean; onPickDay: (k: DateKey) => void }) {
  const calm = useCalm();
  const [tip, setTip] = useState<{ x: number; y: number; k: DateKey } | null>(null);

  const dots = useMemo(() => {
    const pal = palette(paper);
    const out: Dot[] = [];
    let max = 0;
    let min = Infinity;
    for (let m = 0; m < 12; m++) {
      for (let d = 1; d <= daysInMonth(y, m); d++) {
        const k = key(y, m, d);
        const t = dayCalc(state, k).total;
        max = Math.max(max, t);
        if (state.days[k]?.status === 'work' && t > 0) min = Math.min(min, t);
      }
    }
    const spread = (t: number) => (max > min ? (t - min) / (max - min) : 1);
    for (let m = 0; m < 12; m++) {
      for (let d = 1; d <= daysInMonth(y, m); d++) {
        const k = key(y, m, d);
        const e = state.days[k];
        const c = dayCalc(state, k);
        const col = portrait ? m : d - 1;
        const row = portrait ? d - 1 : m;
        const future = k > today;
        const base = { col, row, id: k, pulse: k === today };
        if (e?.status === 'work' && c.total > 0) {
          const v = max ? c.total / max : 0;
          out.push({
            ...base, r: 0.42 + 0.58 * Math.sqrt(v), color: pal.work(0.2 + 0.8 * Math.sqrt(spread(c.total))),
            glow: future ? 0.1 : 0.25 + 0.6 * spread(c.total), alpha: future ? (paper ? 0.3 : 0.45) : 1,
            core: !future && v > 0.92,
          });
        } else if (e) {
          const color = e.status === 'vacation' ? pal.vacation : e.status === 'sick' ? pal.sick : pal.rest;
          out.push({ ...base, r: e.status === 'off' ? 0.26 : 0.4, color, glow: 0.2, alpha: future ? 0.55 : 0.95 });
        } else if (c.holiday) {
          out.push({ ...base, r: 0.22, color: pal.holiday, glow: 0.3 });
        } else {
          out.push({ ...base, r: 0.12, color: paper ? '#c9c5bc' : '#3b3a52', glow: 0 });
        }
      }
    }
    return out;
  }, [state, y, today, paper, portrait]);

  const cols = portrait ? 12 : 31;
  const rows = portrait ? 31 : 12;
  const tipDay = tip ? state.days[tip.k] : undefined;
  const tipCalc = tip ? dayCalc(state, tip.k) : null;

  return (
    <div className="year-fig">
      <div className={'year-grid' + (portrait ? ' portrait' : '')}>
        <span />
        <div className="year-top" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }} aria-hidden="true">
          {Array.from({ length: cols }, (_, i) => (
            <span key={i}>{portrait ? MONTHS_SHORT[i][0] : (i + 1) % 5 === 0 || i === 0 ? i + 1 : ''}</span>
          ))}
        </div>
        <div className="year-labels" style={{ gridTemplateRows: `repeat(${rows}, minmax(0,1fr))` }} aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <span key={i}>{portrait ? ((i + 1) % 5 === 0 || i === 0 ? i + 1 : '') : MONTHS_SHORT[i]}</span>
          ))}
        </div>
        <DotCanvas
          dots={dots}
          cols={cols}
          rows={rows}
          grid={false}
          paper={paper}
          calm={calm}
          origin={[0.5, 0.5]}
          style={{ aspectRatio: yearAspect(portrait), cursor: 'pointer' }}
          ariaLabel={`${y} год точками: каждая точка — день, крупные и яркие — дни с наибольшим заработком`}
          onHover={(d, x, yy) => setTip(d?.id ? { x, y: yy, k: d.id } : null)}
          onPick={(d) => d.id && onPickDay(d.id)}
        />
      </div>
      {tip && (
        <div className="tooltip" style={{ left: tip.x, top: tip.y }}>
          <b>{fmtDay(tip.k)}</b>
          <br />
          {tipDay?.status === 'work' ? `смена · ${rub(tipCalc?.total ?? 0)}` :
            tipDay?.status === 'off' ? 'выходной' :
            tipDay?.status === 'vacation' ? `отпуск${tipCalc?.total ? ' · ' + rub(tipCalc.total) : ''}` :
            tipDay?.status === 'sick' ? `больничный${tipCalc?.total ? ' · ' + rub(tipCalc.total) : ''}` :
            tipCalc?.holiday ? 'праздник' : 'не отмечено'}
        </div>
      )}
    </div>
  );
}

/** Высота холста года подстраивается под ориентацию. */
export function yearAspect(portrait: boolean): string {
  return portrait ? '12 / 31' : '31 / 12';
}
