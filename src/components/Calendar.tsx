import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { dayCalc, findType, resolveShift } from '../lib/calc';
import { WEEKDAYS, fmtDay, monthGrid, parts } from '../lib/date';
import { holidayName } from '../lib/holidays';
import { compact, rub } from '../lib/money';
import type { AppState, DateKey, DayEntry, Payout } from '../lib/types';
import { store } from '../store/store';

export type Brush =
  | { kind: 'shift'; id: string }
  | { kind: 'off' }
  | { kind: 'vacation' }
  | { kind: 'sick' }
  | { kind: 'erase' };

export const STATUS_COLORS = { vacation: '#a8c6f0', sick: '#f2a0a6' } as const;

function matches(e: DayEntry | undefined, b: Brush): boolean {
  if (!e) return b.kind === 'erase';
  if (b.kind === 'shift') return e.status === 'work' && e.shiftId === b.id;
  if (b.kind === 'erase') return false;
  return e.status === b.kind;
}

function entryFor(b: Brush, prev?: DayEntry): DayEntry | null {
  if (b.kind === 'erase') return null;
  const keep = prev?.note ? { note: prev.note } : {};
  if (b.kind === 'shift') return { status: 'work', shiftId: b.id, ...keep };
  return { status: b.kind, ...keep };
}

interface Props {
  state: AppState;
  y: number;
  m: number;
  today: DateKey;
  dir: 'next' | 'prev' | null;
  brush: Brush | null;
  payouts: Payout[];
  onOpenDay: (k: DateKey) => void;
}

export function Calendar({ state, y, m, today, dir, brush, payouts, onOpenDay }: Props) {
  const weeks = useMemo(() => monthGrid(y, m), [y, m]);
  const [preview, setPreview] = useState<Record<DateKey, DayEntry | null>>({});
  const [bursts, setBursts] = useState<Set<DateKey>>(new Set());
  const stroke = useRef<{ mode: 'apply' | 'erase'; touched: Set<DateKey>; patch: Record<DateKey, DayEntry | null> } | null>(null);
  const { settings } = state;
  const showNet = settings.ui.showNet;

  const payByDate = useMemo(() => {
    const map: Record<DateKey, Payout[]> = {};
    for (const p of payouts) (map[p.date] ??= []).push(p);
    return map;
  }, [payouts]);

  const entryOf = (k: DateKey) => (k in preview ? preview[k] ?? undefined : state.days[k]);

  const paintAt = (k: DateKey) => {
    const s = stroke.current;
    if (!s || !brush || s.touched.has(k)) return;
    s.touched.add(k);
    const cur = state.days[k];
    const next = s.mode === 'erase' ? null : entryFor(brush, cur);
    s.patch[k] = next;
    setPreview({ ...s.patch });
    setBursts((b) => new Set(b).add(k));
    setTimeout(() => setBursts((b) => {
      const n = new Set(b);
      n.delete(k);
      return n;
    }), 600);
    if (navigator.vibrate) {
      try {
        navigator.vibrate(6);
      } catch {
        /* нет вибрации */
      }
    }
  };

  const dayFromPoint = (x: number, yy: number): DateKey | null => {
    const el = document.elementFromPoint(x, yy) as HTMLElement | null;
    return (el?.closest('[data-day]') as HTMLElement | null)?.dataset.day ?? null;
  };

  const onDown = (e: React.PointerEvent) => {
    if (!brush) return;
    const k = dayFromPoint(e.clientX, e.clientY);
    if (!k) return;
    e.preventDefault();
    const mode = brush.kind !== 'erase' && matches(state.days[k], brush) ? 'erase' : 'apply';
    stroke.current = { mode, touched: new Set(), patch: {} };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    paintAt(k);
  };

  const onMove = (e: React.PointerEvent) => {
    if (!stroke.current) return;
    const k = dayFromPoint(e.clientX, e.clientY);
    if (k) paintAt(k);
  };

  const onUp = () => {
    const s = stroke.current;
    stroke.current = null;
    if (!s) return;
    const n = Object.keys(s.patch).length;
    if (n) store.patchDays(s.patch, n > 1 ? `${n} дн. в графике` : 'день в графике');
    setPreview({});
  };

  let idx = 0;
  return (
    <div className={'cal' + (brush ? ' painting' : '')}>
      <div className="cal-weekend-bg" />
      <div className="cal-head" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div
        key={`${y}-${m}`}
        className={'cal-body' + (dir ? ` slide-${dir}` : '')}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {weeks.map((w, wi) => (
          <div className="cal-week" key={wi}>
            {w.map((k, di) => {
              if (!k) return <div key={di} />;
              const i = idx++;
              const e = entryOf(k);
              const c = dayCalc(state, k);
              const calc = e === state.days[k] ? c : null;
              const hName = holidayName(k);
              const holiday = e?.holiday ?? !!hName;
              const pays = payByDate[k];
              const cls = [
                'day',
                k === today && 'today',
                k < today && 'past',
                k > today && 'future',
                holiday && 'holiday',
                bursts.has(k) && 'burst',
              ].filter(Boolean).join(' ');
              const type = e?.status === 'work' ? findType(settings, e.shiftId) ?? settings.shiftTypes[0] : undefined;
              const style = { '--i': i, '--c': type?.color } as CSSProperties;
              const label = describe(k, e, calc?.total, pays, hName, showNet, state);
              return (
                <button
                  key={k}
                  type="button"
                  className={cls}
                  style={style}
                  data-day={k}
                  aria-label={label}
                  title={label}
                  onClick={() => !brush && onOpenDay(k)}
                >
                  <span className="d">{parts(k).d}</span>
                  {pays && <i className="pay-mark" aria-hidden="true" />}
                  {e?.note && <i className="note-mark" aria-hidden="true" />}
                  {e && <Chip e={e} state={state} key={chipKey(e)} />}
                  {settings.ui.moneyInCells && calc && calc.total !== 0 && !(pays && payTotal(pays, showNet) > 0) && (
                    <span className="cell-money">{compact(calc.total)}</span>
                  )}
                  {pays && payTotal(pays, showNet) > 0 && (
                    <span className="cell-money" style={{ fontWeight: 600 }}>
                      ₽ {compact(payTotal(pays, showNet))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="cal-legend">
        {settings.shiftTypes.map((t) => (
          <span key={t.id}>
            <i style={{ '--c': t.color } as CSSProperties} />
            {t.name}
          </span>
        ))}
        <span>
          <i style={{ '--c': 'var(--pay)' } as CSSProperties} />
          выплата
        </span>
        <span>
          <i style={{ '--c': 'var(--coral)' } as CSSProperties} />
          праздник
        </span>
      </div>
    </div>
  );
}

function payTotal(pays: Payout[], showNet: boolean) {
  return pays.reduce((t, p) => t + (showNet ? p.net : p.gross), 0);
}

function chipKey(e: DayEntry) {
  return `${e.status}-${e.shiftId ?? ''}`;
}

function Chip({ e, state }: { e: DayEntry; state: AppState }) {
  if (e.status === 'work') {
    const r = resolveShift(e, state.settings);
    return (
      <span className="chip">
        <span className="t">{r.type?.short ?? 'смена'}</span>
        <span className="h">{r.start}</span>
      </span>
    );
  }
  if (e.status === 'off') {
    return (
      <span className="chip rest">
        <span className="t">вых</span>
      </span>
    );
  }
  const color = STATUS_COLORS[e.status];
  return (
    <span className="chip status" style={{ '--c': color } as CSSProperties}>
      <span className="t">{e.status === 'vacation' ? 'отпуск' : 'больн'}</span>
    </span>
  );
}

function describe(
  k: DateKey, e: DayEntry | undefined, total: number | undefined, pays: Payout[] | undefined,
  hName: string | null, showNet: boolean, state: AppState,
): string {
  const bits = [fmtDay(k)];
  if (hName) bits.push(hName.toLowerCase());
  if (e?.status === 'work') {
    const r = resolveShift(e, state.settings);
    bits.push(`${r.type?.name ?? 'смена'} ${r.start}–${r.end}`);
  } else if (e?.status === 'off') bits.push('выходной');
  else if (e?.status === 'vacation') bits.push('отпуск');
  else if (e?.status === 'sick') bits.push('больничный');
  if (total) bits.push(rub(total));
  for (const p of pays ?? []) bits.push(`${p.name}: ${rub(showNet ? p.net : p.gross)}`);
  return bits.join(' · ');
}
