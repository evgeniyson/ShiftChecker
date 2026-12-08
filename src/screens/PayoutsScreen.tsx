import { useMemo, useState } from 'react';
import { MONTHS, addDays, fmtDay, fmtDayShort, fmtRange, fmtRelative, parts, shiftMonth, key, daysInMonth } from '../lib/date';
import { rub } from '../lib/money';
import { payoutsBetween } from '../lib/payroll';
import type { AppState, DateKey, Payout } from '../lib/types';
import { store } from '../store/store';
import { CountUp, NumField } from '../components/ui';

export function PayoutsScreen({ state, today, now, onEditSchedule }: { state: AppState; today: DateKey; now: Date; onEditSchedule: () => void }) {
  const { settings } = state;
  const [range, setRange] = useState(3);
  const t = parts(today);
  const a = shiftMonth(t.y, t.m, -range);
  const b = shiftMonth(t.y, t.m, 3);
  const list = useMemo(
    () => payoutsBetween(state, key(a.y, a.m, 1), key(b.y, b.m, daysInMonth(b.y, b.m)), now),
    [state, a.y, a.m, b.y, b.m, now],
  );
  const upcoming = list.filter((p) => p.date >= today && !state.received[p.key]);
  const next = upcoming[0];
  // сначала ближайшие по порядку, затем прошлые — от новых к старым
  const groups = useMemo(() => {
    const g: { label: string; items: Payout[]; past: boolean }[] = [];
    const push = (p: Payout, past: boolean) => {
      const { y, m } = parts(p.date);
      const label = `${MONTHS[m]} ${y}`;
      const last = g[g.length - 1];
      if (last?.label !== label || last.past !== past) g.push({ label, items: [], past });
      g[g.length - 1].items.push(p);
    };
    for (const p of list) if (p.date >= today) push(p, false);
    for (const p of [...list].reverse()) if (p.date < today) push(p, true);
    return g;
  }, [list, today]);
  const show = (p: Payout) => (settings.ui.showNet ? p.net : p.gross);
  const soon = upcoming.filter((p) => p.date <= addDays(today, 31)).reduce((s, p) => s + show(p), 0);

  return (
    <div className="layout screen">
      <div className="stack">
        <section className="card hero">
          {next ? (
            <>
              <div className="label">
                ближайшая выплата · {next.name} · {fmtRelative(next.date, today)}
              </div>
              <div className="big glow">
                <CountUp value={show(next)} />
                <span className="cur">₽</span>
              </div>
              <p className="muted" style={{ margin: '10px 0 0' }}>
                {fmtDay(next.date)}
                {next.date !== next.scheduled ? ` (по графику ${fmtDayShort(next.scheduled)}, перенос с выходного)` : ''} ·{' '}
                {next.mode === 'fixed' ? 'фиксированный аванс' : `за ${fmtRange(next.periodFrom, next.periodTo)}`}
                {next.shifts ? ` · ${next.shifts} смен` : ''}
              </p>
              {settings.tax.enabled && (
                <p className="faint" style={{ margin: '4px 0 0', fontSize: 13 }}>
                  до вычета {rub(next.gross)} · НДФЛ {settings.tax.percent}% · на руки {rub(next.net)}
                </p>
              )}
              {next.date > today && next.gross > 0 && next.earnedGross < next.gross && (
                <>
                  <div className="bar" style={{ marginTop: 14 }}>
                    <i style={{ width: `${Math.min(100, (next.earnedGross / next.gross) * 100)}%` }} />
                  </div>
                  <p className="faint" style={{ margin: '6px 0 0', fontSize: 13 }}>
                    уже заработано {rub(next.earnedGross)} из {rub(next.gross)} — остальное по графику
                  </p>
                </>
              )}
            </>
          ) : (
            <>
              <div className="label">ближайшая выплата</div>
              <div className="big">—</div>
              <p className="muted">Отметь смены в календаре, и здесь появится сумма.</p>
            </>
          )}
          <div className="stats" style={{ marginTop: 18 }}>
            <div className="stat">
              <b className="money">{rub(soon)}</b>
              <span>придёт за 31 день</span>
            </div>
            <div className="stat">
              <b>{upcoming.length}</b>
              <span>ожидается выплат</span>
            </div>
            <div className="stat">
              <b>{settings.payroll.kind === 'interval' ? `раз в ${settings.payroll.interval.everyDays} дн.` : settings.payroll.rules.map((r) => r.day === 31 ? 'посл.' : r.day).join(' и ')}</b>
              <span>{settings.payroll.kind === 'interval' ? 'периодичность' : 'числа выплат'}</span>
            </div>
          </div>
          <div className="actions" style={{ marginTop: 16 }}>
            <button className="pill-btn" onClick={onEditSchedule}>
              изменить дни выплат
            </button>
          </div>
        </section>
      </div>

      <div className="stack side">
        {groups.map((g, i) => (
          <section className="card" key={g.label + g.past}>
            <h2>
              {g.label}
              {g.past && !groups[i - 1]?.past && <span className="faint" style={{ fontWeight: 400 }}> · прошедшие</span>}
            </h2>
            <div className="list">
              {g.items.map((p) => (
                <PayoutRow key={p.key} p={p} state={state} today={today} />
              ))}
            </div>
          </section>
        ))}
        <button className="pill-btn" onClick={() => setRange((r) => r + 6)}>
          показать ещё полгода назад
        </button>
      </div>
    </div>
  );
}

function PayoutRow({ p, state, today }: { p: Payout; state: AppState; today: DateKey }) {
  const got = state.received[p.key];
  const [edit, setEdit] = useState(false);
  const [amount, setAmount] = useState<number | undefined>(Math.round(p.net));
  const { settings } = state;
  const expected = settings.ui.showNet ? p.net : p.gross;
  const diff = got ? got.amount - p.net : 0;

  return (
    <div>
      <div className="row-item">
        <span className="datebox">
          <b>{Number(p.date.slice(8))}</b>
          <small>{fmtDayShort(p.date).split(' ')[1]}</small>
        </span>
        <span className="main">
          <b>{p.name}</b>
          <small>
            {p.mode === 'fixed' ? 'фиксированная сумма' : p.mode === 'remainder' ? `остаток за ${fmtRange(p.periodFrom, p.periodTo)}` : `за ${fmtRange(p.periodFrom, p.periodTo)}`}
            {p.shifts ? ` · ${p.shifts} смен` : p.mode !== 'fixed' && !p.gross ? ' · смен пока нет' : ''}
          </small>
          {got && Math.abs(diff) >= 1 && (
            <small style={{ color: diff < 0 ? 'var(--coral)' : 'var(--mint)' }}>
              {diff < 0 ? 'меньше расчёта на ' : 'больше расчёта на '}
              {rub(Math.abs(diff))}
            </small>
          )}
        </span>
        <span className="amt">
          <b className={got ? 'money' : ''}>{rub(got ? got.amount : expected)}</b>
          {got ? (
            <button className="status-chip done" onClick={() => store.setReceived(p.key, null)} aria-label="снять отметку о получении">
              ✓ получено
            </button>
          ) : p.date <= today ? (
            <button className="status-chip" onClick={() => setEdit((v) => !v)}>
              отметить
            </button>
          ) : (
            <small>{fmtRelative(p.date, today)}</small>
          )}
        </span>
      </div>
      {edit && !got && (
        <div className="editor">
          <NumField label="сколько пришло на карту" suffix="₽" min={0} value={amount} allowEmpty onChange={setAmount} />
          <div className="actions">
            <button
              className="pill-btn primary"
              onClick={() => {
                store.setReceived(p.key, { amount: amount ?? Math.round(p.net), at: today });
                setEdit(false);
              }}
            >
              получено
            </button>
            <button className="pill-btn" onClick={() => setEdit(false)}>
              отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
