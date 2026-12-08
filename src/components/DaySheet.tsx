import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { calcDay, findType, isHoliday, resolveShift } from '../lib/calc';
import { WEEKDAYS_FULL, addDays, fmtDay, fmtHours, fmtRelative, weekdayMon } from '../lib/date';
import { holidayName } from '../lib/holidays';
import { afterTax, rub } from '../lib/money';
import type { AppState, DateKey, DayEntry, DayStatus } from '../lib/types';
import { store } from '../store/store';
import { STATUS_COLORS } from './Calendar';
import { CountUp, Icon, NumField, Seg, Sheet, TimeField, Toggle } from './ui';

type Mode = DayStatus | 'none';

export function DaySheet({ state, k: initial, today, onClose }: { state: AppState; k: DateKey; today: DateKey; onClose: () => void }) {
  const [k, setK] = useState(initial);
  const [draft, setDraft] = useState<DayEntry | undefined>(state.days[initial]);
  const dirty = useRef(false);
  const { settings } = state;

  // сохраняем черновик при смене дня и закрытии
  const commit = () => {
    if (!dirty.current) return;
    dirty.current = false;
    store.setDay(k, draft ?? null, `день ${fmtDay(k)}`);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => commitRef.current(), []);

  const go = (delta: number) => {
    commit();
    const nk = addDays(k, delta);
    setK(nk);
    setDraft(store.get().days[nk]);
  };

  const set = (patch: Partial<DayEntry> | null, replace = false) => {
    dirty.current = true;
    setDraft((d) => {
      if (patch === null) return undefined;
      const base: DayEntry = replace || !d ? ({ status: 'work' } as DayEntry) : d;
      const next: DayEntry = { ...base, ...patch };
      for (const key of Object.keys(next) as (keyof DayEntry)[]) if (next[key] === undefined) delete next[key];
      return next;
    });
  };

  const mode: Mode = draft?.status ?? 'none';
  const setMode = (m: Mode) => {
    if (m === 'none') return set(null);
    if (m === 'work') {
      return set({ status: 'work', shiftId: draft?.shiftId ?? settings.shiftTypes[0]?.id, note: draft?.note }, true);
    }
    set({ status: m, note: draft?.note, bonus: draft?.bonus, deduction: draft?.deduction }, true);
  };

  const calc = calcDay(k, draft, settings);
  const hName = holidayName(k);
  const holiday = isHoliday(k, draft);
  const r = draft?.status === 'work' ? resolveShift(draft, settings) : null;
  const type = draft?.status === 'work' ? findType(settings, draft.shiftId) ?? settings.shiftTypes[0] : undefined;
  const net = afterTax(calc.total, settings.tax.enabled, settings.tax.percent);

  const title = `${WEEKDAYS_FULL[weekdayMon(k)]}, ${fmtDay(k)}`;
  const sub = [fmtRelative(k, today), hName?.toLowerCase()].filter(Boolean).join(' · ');

  return (
    <Sheet
      title={title}
      sub={sub}
      onClose={() => {
        commit();
        onClose();
      }}
      headExtra={
        <div className="month-nav">
          <button className="icon-btn" onClick={() => go(-1)} aria-label="предыдущий день">
            <Icon.prev />
          </button>
          <button className="icon-btn" onClick={() => go(1)} aria-label="следующий день">
            <Icon.next />
          </button>
        </div>
      }
      foot={(close) => (
        <>
          <button className="pill-btn danger" onClick={() => set(null)} disabled={!draft}>
            очистить
          </button>
          <span className="grow" />
          <button className="pill-btn primary" onClick={close}>
            готово
          </button>
        </>
      )}
    >
      <Seg<Mode>
        label="что в этот день"
        value={mode}
        onChange={setMode}
        options={[
          { v: 'work', l: 'смена' },
          { v: 'off', l: 'выходной' },
          { v: 'vacation', l: 'отпуск' },
          { v: 'sick', l: 'болезнь' },
        ]}
      />

      {mode === 'none' && (
        <p className="empty" style={{ margin: 0 }}>
          День пока не отмечен. Выберите «смена», чтобы посчитать заработок, или «выходной».
        </p>
      )}

      {draft?.status === 'work' && r && (
        <>
          <div className="types" role="group" aria-label="тип смены">
            {settings.shiftTypes.map((t) => (
              <button
                key={t.id}
                type="button"
                className="brush"
                aria-pressed={t.id === type?.id}
                style={{ '--c': t.color } as CSSProperties}
                onClick={() => set({ shiftId: t.id, start: undefined, end: undefined, breakMin: undefined, rate: undefined })}
              >
                <i />
                {t.name}
              </button>
            ))}
          </div>
          <div className="grid2">
            <TimeField label="начало" value={r.start} onChange={(v) => set({ start: v === type?.start ? undefined : v })} />
            <TimeField label="конец" value={r.end} onChange={(v) => set({ end: v === type?.end ? undefined : v })} />
          </div>
          <div className="grid3">
            <NumField
              label="перерыв"
              suffix="мин"
              min={0}
              value={draft.breakMin}
              placeholder={String(type?.breakMin ?? 0)}
              allowEmpty
              onChange={(v) => set({ breakMin: v })}
            />
            <NumField
              label={r.payMode === 'shift' ? 'ставка за смену' : 'ставка в час'}
              suffix="₽"
              min={0}
              value={draft.rate}
              placeholder={String(type?.rate ?? 0)}
              allowEmpty
              onChange={(v) => set({ rate: v })}
            />
            <NumField
              label="сверхурочно"
              suffix="ч"
              min={0}
              value={draft.overtimeH}
              placeholder="0"
              allowEmpty
              onChange={(v) => set({ overtimeH: v || undefined })}
            />
          </div>
        </>
      )}

      {draft && (
        <>
          <div className="grid2">
            <NumField label="премия" suffix="₽" min={0} value={draft.bonus} placeholder="0" allowEmpty onChange={(v) => set({ bonus: v || undefined })} />
            <NumField label="штраф / удержание" suffix="₽" min={0} value={draft.deduction} placeholder="0" allowEmpty onChange={(v) => set({ deduction: v || undefined })} />
          </div>
          {draft.status === 'work' && (
            <Toggle
              label="праздничный день"
              hint={
                draft.holiday === undefined
                  ? hName ? `по календарю: ${hName.toLowerCase()}` : 'по календарю — обычный день'
                  : 'отмечено вручную'
              }
              checked={holiday}
              onChange={(v) => set({ holiday: v === !!hName ? undefined : v })}
            />
          )}
          <label className="field">
            <span>заметка</span>
            <textarea value={draft.note ?? ''} placeholder="подменял коллегу, задержали на час…" onChange={(e) => set({ note: e.target.value || undefined })} />
          </label>

          <div className="breakdown" aria-live="polite">
            {draft.status === 'work' ? (
              <>
                <div className="r muted">
                  <span>часы</span>
                  <span>{fmtHours(calc.hours)} ч{calc.nightHours > 0 ? ` · ночью ${fmtHours(calc.nightHours)}` : ''}</span>
                </div>
                <div className="r">
                  <span>{r?.payMode === 'shift' ? 'оплата смены' : `${fmtHours(calc.hours - (draft.overtimeH ?? 0))} ч × ${rub(calc.hourlyRate)}`}</span>
                  <span>{rub(calc.base)}</span>
                </div>
                {calc.night > 0 && (
                  <div className="r">
                    <span>ночные +{settings.night.percent}%</span>
                    <span>{rub(calc.night)}</span>
                  </div>
                )}
                {calc.overtime > 0 && (
                  <div className="r">
                    <span>сверхурочные ×{settings.overtime.multiplier}</span>
                    <span>{rub(calc.overtime)}</span>
                  </div>
                )}
                {calc.multiplierExtra > 0 && (
                  <div className="r">
                    <span>{calc.holiday && settings.holiday.enabled ? 'праздничная доплата' : 'доплата за выходной'}</span>
                    <span>{rub(calc.multiplierExtra)}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="r">
                <span>{draft.status === 'off' ? 'выходной' : draft.status === 'vacation' ? 'отпускные за день' : 'больничный за день'}</span>
                <span>{rub(calc.statusPay)}</span>
              </div>
            )}
            {calc.bonus > 0 && (
              <div className="r">
                <span>премия</span>
                <span>+{rub(calc.bonus)}</span>
              </div>
            )}
            {calc.deduction > 0 && (
              <div className="r">
                <span>удержание</span>
                <span>−{rub(calc.deduction)}</span>
              </div>
            )}
            <div className="r total">
              <span>
                итого за день
                {settings.tax.enabled && <small className="muted" style={{ display: 'block', fontSize: 13 }}>на руки {rub(net)}</small>}
              </span>
              <span>
                <CountUp value={calc.total} ms={500} format={rub} />
              </span>
            </div>
          </div>
          {draft.status !== 'work' && draft.status !== 'off' && (
            <p className="faint" style={{ margin: 0, fontSize: 13 }}>
              Сумма за день {draft.status === 'vacation' ? 'отпуска' : 'больничного'} задаётся в настройках → «надбавки».
              <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 8, marginLeft: 6, background: STATUS_COLORS[draft.status] }} />
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}
