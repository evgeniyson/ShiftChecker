import { useMemo } from 'react';
import { dayCalc, earnedFraction, nextShift, resolveShift, sumRange } from '../lib/calc';
import { MONTHS_PREP, WEEKDAYS_FULL, daysInMonth, fmtDay, fmtDayShort, fmtHours, fmtRange, fmtRelative, key, weekdayMon } from '../lib/date';
import { afterTax, rub } from '../lib/money';
import { nextPayout, payoutsInMonth } from '../lib/payroll';
import type { AppState, DateKey } from '../lib/types';
import { Calendar, type Brush } from '../components/Calendar';
import { MonthDots } from '../components/Dots';
import { CountUp, useNow } from '../components/ui';

interface Props {
  state: AppState;
  y: number;
  m: number;
  dir: 'next' | 'prev' | null;
  today: DateKey;
  now: Date;
  paper: boolean;
  brush: Brush | null;
  onOpenDay: (k: DateKey) => void;
  onGo: (where: 'payouts' | 'prefs-types' | 'prefs-payroll' | 'pattern') => void;
}

export function MonthScreen({ state, y, m, dir, today, now, paper, brush, onOpenDay, onGo }: Props) {
  const { settings } = state;
  const tax = (g: number) => (settings.ui.showNet ? afterTax(g, settings.tax.enabled, settings.tax.percent) : g);
  const from = key(y, m, 1);
  const to = key(y, m, daysInMonth(y, m));
  const sum = useMemo(() => sumRange(state, from, to, now), [state, from, to, now]);
  const payouts = useMemo(() => payoutsInMonth(state, y, m, now), [state, y, m, now]);
  const extras = settings.extras.filter((x) => x.enabled).reduce((t, x) => t + x.amount, 0);
  const forecast = sum.gross + extras;
  const isCurrent = today >= from && today <= to;
  const isPast = today > to;
  const earned = isPast ? forecast : isCurrent ? sum.earned : 0;
  const empty = Object.keys(state.days).length === 0;
  const goal = settings.goal;
  const goalPct = goal > 0 ? Math.min(1, tax(forecast) / goal) : 0;

  return (
    <div className="layout screen">
      <div className="stack">
        <section className="card hero" aria-label="итоги месяца">
          <div className="hero-figs">
            <div>
              <div className="label">
                {isPast ? `заработано в ${MONTHS_PREP[m]}` : isCurrent ? 'заработано к этой минуте' : 'прогноз на месяц'}
                {settings.ui.showNet && settings.tax.enabled ? ' · на руки' : ''}
              </div>
              <div className="big glow">
                <CountUp value={tax(isCurrent ? earned : forecast)} />
                <span className="cur">₽</span>
              </div>
            </div>
            <div className="hero-side">
              {isCurrent && (
                <>
                  <span className="muted">прогноз месяца</span>
                  <b className="num">{rub(tax(forecast))}</b>
                  <span className="muted">ещё {rub(tax(Math.max(0, forecast - earned)))}</span>
                </>
              )}
              {!isCurrent && (
                <>
                  <span className="muted">{sum.shifts} {sum.shifts === 1 ? 'смена' : sum.shifts < 5 && sum.shifts > 1 ? 'смены' : 'смен'}</span>
                  <b className="num">{fmtHours(sum.hours)} ч</b>
                </>
              )}
            </div>
          </div>
          <MonthDots state={state} y={y} m={m} today={today} paper={paper} payouts={payouts} />
          {goal > 0 && (
            <div className="goal">
              <span className="muted">цель {rub(goal)}</span>
              <span className="num">{Math.round(goalPct * 100)}%</span>
              <div className="goal-row" aria-hidden="true">
                {Array.from({ length: 20 }, (_, i) => (
                  <i key={i} className={i < Math.round(goalPct * 20) ? 'on' : ''} style={{ ['--i' as string]: i }} />
                ))}
              </div>
            </div>
          )}
        </section>

        {empty && (
          <section className="card onboard">
            <h2>Три шага, и всё считается само</h2>
            <ol>
              <li>
                <button onClick={() => onGo('prefs-types')}>
                  <i>1</i> Укажи ставку и время своих смен
                </button>
              </li>
              <li>
                <button onClick={() => onGo('prefs-payroll')}>
                  <i>2</i> Настрой, в какие дни приходят деньги
                </button>
              </li>
              <li>
                <button onClick={() => onGo('pattern')}>
                  <i>3</i> Заполни график (2/2, 5/2, сутки/трое…) или отмечай дни карандашом
                </button>
              </li>
            </ol>
          </section>
        )}

        <Calendar state={state} y={y} m={m} today={today} dir={dir} brush={brush} payouts={payouts} onOpenDay={onOpenDay} />
      </div>

      <div className="stack side">
        <div className="duo">
          <TodayTile state={state} today={today} onOpenDay={onOpenDay} />
          <PayoutTile state={state} today={today} now={now} onGo={() => onGo('payouts')} />
        </div>

        <section className="card">
          <h2>Выплаты в {MONTHS_PREP[m]}</h2>
          {payouts.length === 0 && <p className="empty">В этом месяце выплат нет.</p>}
          <div className="list">
            {payouts.map((p) => {
              const got = state.received[p.key];
              return (
                <button key={p.key} className="row-item" onClick={() => onGo('payouts')}>
                  <span className="datebox">
                    <b>{Number(p.date.slice(8))}</b>
                    <small>{fmtDayShort(p.date).split(' ')[1]}</small>
                  </span>
                  <span className="main">
                    <b>{p.name}</b>
                    <small>
                      {p.mode === 'fixed' ? 'фиксированная сумма' : p.mode === 'remainder' ? `остаток за ${fmtRange(p.periodFrom, p.periodTo)}` : `за ${fmtRange(p.periodFrom, p.periodTo)}`}
                      {p.date !== p.scheduled ? ` · перенесено с ${fmtDayShort(p.scheduled)}` : ''}
                    </small>
                  </span>
                  <span className="amt">
                    <b className="money">{rub(got ? got.amount : settings.ui.showNet ? p.net : p.gross)}</b>
                    <small>{got ? 'получено' : settings.tax.enabled ? `на руки ${rub(p.net)}` : fmtRelative(p.date, today)}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="card">
          <h2>Итоги месяца</h2>
          <div className="stats">
            <div className="stat">
              <b>{sum.shifts}</b>
              <span>смен{isCurrent ? `, отработано ${sum.shiftsDone}` : ''}</span>
            </div>
            <div className="stat">
              <b>{fmtHours(sum.hours)}</b>
              <span>часов</span>
            </div>
            <div className="stat">
              <b>{sum.shifts ? rub((sum.gross - sum.bonus + sum.deduction) / sum.shifts) : '—'}</b>
              <span>средняя смена</span>
            </div>
            <div className="stat">
              <b>{fmtHours(sum.nightHours)}</b>
              <span>ночных часов</span>
            </div>
            <div className="stat">
              <b>{rub(sum.bonus - sum.deduction)}</b>
              <span>премии − штрафы</span>
            </div>
            <div className="stat">
              <b>{sum.off + sum.vacation + sum.sick}</b>
              <span>дней отдыха</span>
            </div>
          </div>
          {extras !== 0 && (
            <p className="faint" style={{ margin: '14px 0 0', fontSize: 13 }}>
              В прогноз включены ежемесячные надбавки: {rub(extras)}.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function TodayTile({ state, today, onOpenDay }: { state: AppState; today: DateKey; onOpenDay: (k: DateKey) => void }) {
  const now = useNow(1000);
  const k = nextShift(state, now);
  const { settings } = state;
  const todayEntry = state.days[today];

  if (!k) {
    return (
      <button className="tile" onClick={() => onOpenDay(today)}>
        <span className="k">сегодня</span>
        <span className="v">{todayEntry?.status === 'off' ? 'выходной' : todayEntry?.status === 'vacation' ? 'отпуск' : todayEntry?.status === 'sick' ? 'больничный' : 'свободно'}</span>
        <span className="s">смен впереди нет — отметь их в календаре</span>
      </button>
    );
  }

  const e = state.days[k];
  const r = resolveShift(e, settings);
  const c = dayCalc(state, k);
  const f = earnedFraction(k, e, settings, now);
  const live = f > 0 && f < 1;

  if (live) {
    return (
      <button className="tile" onClick={() => onOpenDay(k)}>
        <span className="k">
          <i className="live-dot" /> смена идёт · до {r.end}
        </span>
        <span className="v money">
          <CountUp value={c.total * f} ms={900} format={rub} />
        </span>
        <span className="s">к концу смены {rub(c.total)}</span>
        <span className="bar">
          <i style={{ width: `${f * 100}%` }} />
        </span>
      </button>
    );
  }

  const isToday = k === today;
  return (
    <button className="tile" onClick={() => onOpenDay(k)}>
      <span className="k">{isToday ? 'сегодня смена' : `следующая смена · ${fmtRelative(k, today)}`}</span>
      <span className="v">
        {isToday ? `с ${r.start}` : `${WEEKDAYS_FULL[weekdayMon(k)].slice(0, 2)}, ${fmtDay(k)}`}
      </span>
      <span className="s">
        {r.type?.name ?? 'смена'} {r.start}–{r.end} · <span className="money">+{rub(c.total)}</span>
        {isToday ? ' к концу дня' : ''}
      </span>
    </button>
  );
}

function PayoutTile({ state, today, now, onGo }: { state: AppState; today: DateKey; now: Date; onGo: () => void }) {
  const p = useMemo(() => nextPayout(state, today, now), [state, today, now]);
  const showNet = state.settings.ui.showNet;
  if (!p) {
    return (
      <button className="tile" onClick={onGo}>
        <span className="k">ближайшая выплата</span>
        <span className="v">—</span>
        <span className="s">настрой дни выплат</span>
      </button>
    );
  }
  const pct = p.gross > 0 ? Math.min(1, p.earnedGross / p.gross) : 0;
  return (
    <button className="tile" onClick={onGo}>
      <span className="k">
        {p.name} · {fmtRelative(p.date, today)}
      </span>
      <span className="v money">
        <CountUp value={showNet ? p.net : p.gross} format={rub} />
      </span>
      <span className="s">
        {fmtDay(p.date)}
        {state.settings.tax.enabled && !showNet ? ` · на руки ${rub(p.net)}` : ''}
      </span>
      <span className="bar" title={`уже заработано ${Math.round(pct * 100)}%`}>
        <i style={{ width: `${pct * 100}%` }} />
      </span>
    </button>
  );
}
