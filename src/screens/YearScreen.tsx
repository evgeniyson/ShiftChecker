import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { sumRange } from '../lib/calc';
import { MONTHS, daysInMonth, fmtHours, key, parts } from '../lib/date';
import { afterTax, rub } from '../lib/money';
import { payoutsBetween } from '../lib/payroll';
import type { AppState, DateKey } from '../lib/types';
import { YearDots } from '../components/Dots';
import { CountUp } from '../components/ui';

interface Props {
  state: AppState;
  y: number;
  today: DateKey;
  now: Date;
  paper: boolean;
  onPickMonth: (m: number) => void;
  onOpenDay: (k: DateKey) => void;
}

export function YearScreen({ state, y, today, now, paper, onPickMonth, onOpenDay }: Props) {
  const { settings } = state;
  const net = (g: number) => (settings.ui.showNet ? afterTax(g, settings.tax.enabled, settings.tax.percent) : g);
  const box = useRef<HTMLDivElement>(null);
  const [portrait, setPortrait] = useState(false);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setPortrait(el.clientWidth < 540));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const extras = settings.extras.filter((x) => x.enabled).reduce((t, x) => t + x.amount, 0);
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, m) => {
        const s = sumRange(state, key(y, m, 1), key(y, m, daysInMonth(y, m)), now);
        const has = s.shifts + s.vacation + s.sick > 0;
        return { m, ...s, gross: s.gross + (has ? extras : 0), earned: s.earned + (has && s.earned > 0 ? extras : 0) };
      }),
    [state, y, now, extras],
  );
  const year = months.reduce(
    (a, b) => ({
      gross: a.gross + b.gross, earned: a.earned + b.earned, shifts: a.shifts + b.shifts, hours: a.hours + b.hours,
      night: a.night + b.nightHours, off: a.off + b.off + b.vacation + b.sick,
    }),
    { gross: 0, earned: 0, shifts: 0, hours: 0, night: 0, off: 0 },
  );
  const received = useMemo(() => {
    const list = payoutsBetween(state, key(y, 0, 1), key(y, 11, 31), now);
    let got = 0;
    let wait = 0;
    for (const p of list) {
      const r = state.received[p.key];
      if (r) got += r.amount;
      else if (p.date >= today) wait += settings.ui.showNet ? p.net : p.gross;
    }
    return { got, wait };
  }, [state, y, now, today, settings.ui.showNet]);

  const max = Math.max(1, ...months.map((x) => x.gross));
  const best = months.reduce((a, b) => (b.gross > a.gross ? b : a), months[0]);
  const curYear = parts(today).y;

  return (
    <div className="layout screen">
      <section className="card hero" ref={box}>
        <div className="hero-figs" style={{ marginBottom: 18 }}>
          <div>
            <div className="label">{y === curYear ? 'заработано с начала года' : y < curYear ? `заработано за ${y}` : `прогноз на ${y}`}</div>
            <div className="big glow">
              <CountUp value={net(y === curYear ? year.earned : year.gross)} />
              <span className="cur">₽</span>
            </div>
          </div>
          <div className="hero-side">
            {y === curYear && (
              <>
                <span className="muted">прогноз года</span>
                <b className="num">{rub(net(year.gross))}</b>
              </>
            )}
            <span className="muted">
              {year.shifts} смен · {fmtHours(year.hours)} ч
            </span>
          </div>
        </div>
        <YearDots state={state} y={y} today={today} paper={paper} portrait={portrait} onPickDay={onOpenDay} />
        <p className="faint" style={{ margin: '12px 0 0', fontSize: 13 }}>
          Каждая точка — день. Крупнее и теплее — больше заработано, бледные — запланировано, лавандовые — отдых. Нажми на точку, чтобы открыть день.
        </p>
      </section>

      <div className="stack side">
        <section className="card">
          <h2>По месяцам</h2>
          <div className="mbars">
            {months.map((x, i) => {
              const plan = Math.max(0, x.gross - x.earned);
              return (
                <button key={x.m} className="mbar" onClick={() => onPickMonth(x.m)} style={{ '--i': i } as CSSProperties}>
                  <span>{MONTHS[x.m]}</span>
                  <span className="track">
                    <i className="plan" style={{ width: `${(x.gross / max) * 100}%` }} />
                    {x.earned > 0 && <i style={{ width: `${(x.earned / max) * 100}%`, ['--i' as string]: i }} />}
                  </span>
                  <span className="amt">
                    {x.gross ? rub(net(x.gross)) : <span className="faint">—</span>}
                    {plan > 1 && x.earned > 0 && <small className="faint" style={{ display: 'block', fontSize: 13 }}>ещё {rub(net(plan))}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2>Год в цифрах</h2>
          <div className="stats">
            <div className="stat">
              <b>{year.shifts}</b>
              <span>смен</span>
            </div>
            <div className="stat">
              <b>{fmtHours(year.hours)}</b>
              <span>часов</span>
            </div>
            <div className="stat">
              <b>{year.shifts ? rub(year.gross / Math.max(1, months.filter((x) => x.gross > 0).length)) : '—'}</b>
              <span>в среднем за месяц</span>
            </div>
            <div className="stat">
              <b>{best.gross ? MONTHS[best.m] : '—'}</b>
              <span>лучший месяц</span>
            </div>
            <div className="stat">
              <b className="money">{rub(received.got)}</b>
              <span>получено</span>
            </div>
            <div className="stat">
              <b>{rub(received.wait)}</b>
              <span>ещё придёт</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
