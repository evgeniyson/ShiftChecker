import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { spanMin, fmtHours, fmtDay, addDays, fmtRange, todayKey } from '../lib/date';
import { PALETTE, PAYROLL_PRESETS, defaultState, normalizeState, uid } from '../lib/defaults';
import { rub } from '../lib/money';
import { defaultExtrasRule, payoutsBetween } from '../lib/payroll';
import type { AppState, DateKey, MonthlyExtra, PayRule, Settings, ShiftType, ThemePref, WeekendShift } from '../lib/types';
import { useCloudStatus, type CloudStatus } from '../store/cloud';
import { store } from '../store/store';
import { PatternEditor } from '../components/PatternEditor';
import { Icon, NumField, Seg, TimeField, Toggle } from '../components/ui';

const upd = (fn: (s: Settings) => Settings, label?: string) => store.updateSettings(fn, label);

export function PrefsScreen({ state, today, now, toast }: { state: AppState; today: DateKey; now: Date; toast: (t: string) => void }) {
  return (
    <div className="prefs screen">
      <div className="prefs-col">
        <ShiftTypes state={state} />
        <Payroll state={state} today={today} now={now} />
      </div>
      <div className="prefs-col">
        <section className="card" id="pattern">
          <h2>Заполнить график</h2>
          <PatternEditor state={state} today={today} onDone={toast} />
        </section>
        <Rates state={state} />
        <View state={state} />
        <Data state={state} toast={toast} />
      </div>
    </div>
  );
}

/* ——— типы смен ——— */
function ShiftTypes({ state }: { state: AppState }) {
  const [open, setOpen] = useState<string | null>(null);
  const types = state.settings.shiftTypes;
  const patch = (id: string, p: Partial<ShiftType>) =>
    upd((s) => ({ ...s, shiftTypes: s.shiftTypes.map((t) => (t.id === id ? { ...t, ...p } : t)) }), 'тип смены');
  const add = () => {
    const t: ShiftType = {
      id: uid('t'), name: 'новая смена', short: 'смена', color: PALETTE[types.length % PALETTE.length],
      start: '09:00', end: '18:00', breakMin: 60, payMode: 'hourly', rate: types[0]?.rate ?? 300, night: true,
    };
    upd((s) => ({ ...s, shiftTypes: [...s.shiftTypes, t] }), 'новый тип смены');
    setOpen(t.id);
  };
  const remove = (id: string) => {
    upd((s) => ({ ...s, shiftTypes: s.shiftTypes.filter((t) => t.id !== id) }), 'удаление типа смены');
    setOpen(null);
  };
  const used = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of Object.values(state.days)) if (e.status === 'work' && e.shiftId) m[e.shiftId] = (m[e.shiftId] ?? 0) + 1;
    return m;
  }, [state.days]);

  return (
    <section className="card" id="types">
      <div className="sec-head">
        <h2>Смены и ставки</h2>
        <button className="icon-btn" onClick={add} aria-label="добавить тип смены">
          <Icon.plus />
        </button>
      </div>
      {types.map((t) => {
        const hours = (spanMin(t.start, t.end) - t.breakMin) / 60;
        return (
          <div key={t.id}>
            <button className="type-row" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>
              <span className="swatch" style={{ '--c': t.color } as CSSProperties}>
                {t.short.slice(0, 1)}
              </span>
              <span className="main" style={{ display: 'grid' }}>
                <b style={{ fontWeight: 600 }}>{t.name}</b>
                <small className="muted" style={{ fontSize: 13 }}>
                  {t.start}–{t.end} · {fmtHours(hours)} ч · {used[t.id] ?? 0} в календаре
                </small>
              </span>
              <span className="amt num" style={{ textAlign: 'right' }}>
                <b>{rub(t.rate)}</b>
                <small className="muted" style={{ display: 'block', fontSize: 13 }}>{t.payMode === 'hourly' ? 'в час' : 'за смену'}</small>
              </span>
            </button>
            {open === t.id && (
              <div className="editor">
                <div className="grid2">
                  <label className="field">
                    <span>название</span>
                    <input value={t.name} onChange={(e) => patch(t.id, { name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>подпись в календаре</span>
                    <input value={t.short} maxLength={8} onChange={(e) => patch(t.id, { short: e.target.value })} />
                  </label>
                </div>
                <div className="swatches" role="group" aria-label="цвет">
                  {PALETTE.map((c) => (
                    <button key={c} style={{ '--c': c } as CSSProperties} aria-pressed={t.color === c} aria-label={`цвет ${c}`} onClick={() => patch(t.id, { color: c })} />
                  ))}
                </div>
                <div className="grid3">
                  <TimeField label="начало" value={t.start} onChange={(v) => patch(t.id, { start: v })} />
                  <TimeField label="конец" value={t.end} onChange={(v) => patch(t.id, { end: v })} />
                  <NumField label="перерыв" suffix="мин" min={0} value={t.breakMin} onChange={(v) => patch(t.id, { breakMin: v ?? 0 })} />
                </div>
                <Seg<'hourly' | 'shift'>
                  label="как платят"
                  value={t.payMode}
                  onChange={(v) => patch(t.id, { payMode: v })}
                  options={[{ v: 'hourly', l: 'почасовая' }, { v: 'shift', l: 'за смену' }]}
                />
                <NumField
                  label={t.payMode === 'hourly' ? 'ставка за час' : 'оплата за смену'}
                  suffix="₽"
                  min={0}
                  value={t.rate}
                  onChange={(v) => patch(t.id, { rate: v ?? 0 })}
                />
                <p className="faint" style={{ margin: 0, fontSize: 13 }}>
                  {t.payMode === 'hourly'
                    ? `за смену выходит ${rub(t.rate * Math.max(0, hours))} (${fmtHours(hours)} ч)`
                    : `это ${rub(t.rate / Math.max(0.1, hours))} в час — по этой ставке считаются ночные и сверхурочные`}
                </p>
                <Toggle label="ночная надбавка" hint="для часов в ночном окне из раздела «надбавки»" checked={t.night} onChange={(v) => patch(t.id, { night: v })} />
                {types.length > 1 && (
                  <button className="pill-btn danger" onClick={() => remove(t.id)}>
                    удалить тип{used[t.id] ? ` (дни станут «${types.find((x) => x.id !== t.id)?.name}»)` : ''}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/* ——— выплаты ——— */
function Payroll({ state, today, now }: { state: AppState; today: DateKey; now: Date }) {
  const pr = state.settings.payroll;
  const setPr = (p: Partial<Settings['payroll']>) => upd((s) => ({ ...s, payroll: { ...s.payroll, ...p } }), 'график выплат');
  const patchRule = (id: string, p: Partial<PayRule>) => setPr({ rules: pr.rules.map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const preview = useMemo(() => payoutsBetween(state, today, addDays(today, 75), now).slice(0, 5), [state, today, now]);

  return (
    <section className="card" id="payroll">
      <h2>Когда приходят деньги</h2>
      <div style={{ display: 'grid', gap: 12 }}>
        <Seg<'monthly' | 'interval'>
          label="тип графика выплат"
          value={pr.kind}
          onChange={(v) => setPr({ kind: v })}
          options={[{ v: 'monthly', l: 'по числам месяца' }, { v: 'interval', l: 'каждые N дней' }]}
        />

        {pr.kind === 'monthly' ? (
          <>
            <div className="types" role="group" aria-label="шаблоны">
              {PAYROLL_PRESETS.map((p) => (
                <button key={p.id} className="brush" onClick={() => setPr({ rules: p.rules() })} title={p.hint}>
                  {p.name}
                </button>
              ))}
            </div>
            {pr.rules.map((r) => (
              <RuleCard key={r.id} r={r} onChange={(p) => patchRule(r.id, p)} onRemove={pr.rules.length > 1 ? () => setPr({ rules: pr.rules.filter((x) => x.id !== r.id) }) : undefined} />
            ))}
            <button
              className="pill-btn"
              onClick={() => setPr({ rules: [...pr.rules, { id: uid('r'), name: 'выплата', day: 15, monthOffset: 0, mode: 'period', from: 1, to: 31, amount: 0 }] })}
            >
              + ещё одна выплата в месяц
            </button>
          </>
        ) : (
          <>
            <div className="grid3">
              <NumField label="каждые" suffix="дн." min={1} value={pr.interval.everyDays} onChange={(v) => setPr({ interval: { ...pr.interval, everyDays: Math.max(1, Math.round(v ?? 7)) } })} />
              <label className="field">
                <span>одна из дат выплаты</span>
                <input type="date" value={pr.interval.anchor} onChange={(e) => e.target.value && setPr({ interval: { ...pr.interval, anchor: e.target.value } })} />
              </label>
              <NumField label="период закрывается за" suffix="дн." min={0} value={pr.interval.lagDays} onChange={(v) => setPr({ interval: { ...pr.interval, lagDays: Math.max(0, Math.round(v ?? 1)) } })} />
            </div>
            <p className="faint" style={{ margin: 0, fontSize: 13 }}>
              Например, «каждые 7 дней» и «за 1 день»: в понедельник платят за прошлую неделю с понедельника по воскресенье.
            </p>
          </>
        )}

        <div className="field">
          <span>переносить выплату, если число выпало на выходной или праздник</span>
          <Seg<WeekendShift>
            label="перенос выплаты"
            value={pr.weekendShift}
            onChange={(v) => setPr({ weekendShift: v })}
            options={[{ v: 'none', l: 'нет' }, { v: 'before', l: 'раньше' }, { v: 'after', l: 'позже' }]}
          />
          <small className="faint" style={{ fontSize: 13 }}>
            {pr.weekendShift === 'none'
              ? 'Выплата всегда показывается ровно в указанное число.'
              : pr.weekendShift === 'before'
                ? 'Если число выпало на субботу, воскресенье или праздник — выплата в последний рабочий день перед ним.'
                : 'Если число выпало на субботу, воскресенье или праздник — выплата в первый рабочий день после него.'}
          </small>
        </div>

        <div className="breakdown">
          <span className="label">ближайшие выплаты по этим правилам</span>
          {preview.length === 0 && <span className="faint">нет выплат в ближайшие 2,5 месяца</span>}
          {preview.map((p) => (
            <div className="r" key={p.key}>
              <span>
                {fmtDay(p.date)} · {p.name}
                <small className="faint" style={{ display: 'block', fontSize: 13 }}>
                  {p.mode === 'fixed' ? 'фикс.' : `за ${fmtRange(p.periodFrom, p.periodTo)}`}
                </small>
              </span>
              <span className="money">{rub(state.settings.ui.showNet ? p.net : p.gross)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function RuleCard({ r, onChange, onRemove }: { r: PayRule; onChange: (p: Partial<PayRule>) => void; onRemove?: () => void }) {
  return (
    <div className="rule">
      <div className="rule-head">
        <input className="input" value={r.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="название выплаты" />
        {onRemove && (
          <button className="icon-btn" onClick={onRemove} aria-label="удалить выплату">
            <Icon.trash />
          </button>
        )}
      </div>
      <div className="grid2">
        <NumField label="число месяца (31 = последнее)" min={1} value={r.day} onChange={(v) => onChange({ day: Math.min(31, Math.max(1, Math.round(v ?? 1))) })} />
        <div className="field">
          <span>за какой месяц</span>
          <Seg<'0' | '-1'>
            label="за какой месяц"
            value={r.monthOffset === 0 ? '0' : '-1'}
            onChange={(v) => onChange({ monthOffset: Number(v) })}
            options={[{ v: '0', l: 'текущий' }, { v: '-1', l: 'прошлый' }]}
          />
        </div>
      </div>
      <Seg<PayRule['mode']>
        label="как считается сумма"
        value={r.mode}
        onChange={(v) => onChange({ mode: v })}
        options={[{ v: 'period', l: 'за дни' }, { v: 'fixed', l: 'фикс. сумма' }, { v: 'remainder', l: 'остаток' }]}
      />
      {r.mode === 'period' && (
        <div className="grid2">
          <NumField label="с числа" min={1} value={r.from} onChange={(v) => onChange({ from: Math.min(31, Math.max(1, Math.round(v ?? 1))) })} />
          <NumField label="по число (31 = конец)" min={1} value={r.to} onChange={(v) => onChange({ to: Math.min(31, Math.max(1, Math.round(v ?? 31))) })} />
        </div>
      )}
      {r.mode === 'fixed' && <NumField label="сумма до налога" suffix="₽" min={0} value={r.amount} onChange={(v) => onChange({ amount: v ?? 0 })} />}
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        {r.mode === 'period' && `Сумма всех смен с ${r.from} ${r.to >= 31 ? 'числа до конца' : `по ${r.to} число`} ${r.monthOffset ? 'прошлого' : 'этого'} месяца.`}
        {r.mode === 'fixed' && 'Одна и та же сумма каждый месяц, например фиксированный аванс.'}
        {r.mode === 'remainder' && `Всё, что заработано за ${r.monthOffset ? 'прошлый' : 'этот'} месяц, минус остальные выплаты за него.`}
      </p>
    </div>
  );
}

/* ——— надбавки, налоги ——— */
function Rates({ state }: { state: AppState }) {
  const s = state.settings;
  const fallbackRule = defaultExtrasRule(s);
  const patchExtra = (id: string, p: Partial<MonthlyExtra>) =>
    upd((x) => ({ ...x, extras: x.extras.map((e) => (e.id === id ? { ...e, ...p } : e)) }), 'надбавка');
  return (
    <section className="card" id="rates">
      <h2>Надбавки, налоги, цель</h2>
      <div style={{ display: 'grid', gap: 10 }}>
        <Toggle label="ночные часы" hint={`+${s.night.percent}% к ставке с ${s.night.from} до ${s.night.to}`} checked={s.night.enabled} onChange={(v) => upd((x) => ({ ...x, night: { ...x.night, enabled: v } }))} />
        {s.night.enabled && (
          <div className="grid3">
            <TimeField label="ночь с" value={s.night.from} onChange={(v) => upd((x) => ({ ...x, night: { ...x.night, from: v } }))} />
            <TimeField label="до" value={s.night.to} onChange={(v) => upd((x) => ({ ...x, night: { ...x.night, to: v } }))} />
            <NumField label="надбавка" suffix="%" min={0} value={s.night.percent} onChange={(v) => upd((x) => ({ ...x, night: { ...x.night, percent: v ?? 0 } }))} />
          </div>
        )}
        <Toggle label="праздничные дни" hint={`работа в праздник ×${s.holiday.multiplier}`} checked={s.holiday.enabled} onChange={(v) => upd((x) => ({ ...x, holiday: { ...x.holiday, enabled: v } }))} />
        <Toggle label="выходные (сб, вс)" hint={`работа в выходной ×${s.weekend.multiplier}`} checked={s.weekend.enabled} onChange={(v) => upd((x) => ({ ...x, weekend: { ...x.weekend, enabled: v } }))} />
        <div className="grid3">
          {s.holiday.enabled && <NumField label="праздник" suffix="×" min={1} value={s.holiday.multiplier} onChange={(v) => upd((x) => ({ ...x, holiday: { ...x.holiday, multiplier: v ?? 2 } }))} />}
          {s.weekend.enabled && <NumField label="выходной" suffix="×" min={1} value={s.weekend.multiplier} onChange={(v) => upd((x) => ({ ...x, weekend: { ...x.weekend, multiplier: v ?? 1.5 } }))} />}
          <NumField label="сверхурочка" suffix="×" min={1} value={s.overtime.multiplier} onChange={(v) => upd((x) => ({ ...x, overtime: { multiplier: v ?? 1.5 } }))} />
        </div>
        <div className="grid2">
          <NumField label="отпуск, за день" suffix="₽" min={0} value={s.statusPay.vacation} onChange={(v) => upd((x) => ({ ...x, statusPay: { ...x.statusPay, vacation: v ?? 0 } }))} />
          <NumField label="больничный, за день" suffix="₽" min={0} value={s.statusPay.sick} onChange={(v) => upd((x) => ({ ...x, statusPay: { ...x.statusPay, sick: v ?? 0 } }))} />
        </div>
        <Toggle label="вычитать НДФЛ" hint={`показывать сумму на руки: −${s.tax.percent}%`} checked={s.tax.enabled} onChange={(v) => upd((x) => ({ ...x, tax: { ...x.tax, enabled: v } }))} />
        {s.tax.enabled && <NumField label="ставка налога" suffix="%" min={0} value={s.tax.percent} onChange={(v) => upd((x) => ({ ...x, tax: { ...x.tax, percent: Math.min(100, v ?? 13) } }))} />}

        <h3 style={{ margin: '10px 0 0' }}>Каждый месяц</h3>
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          Оклад, доплата за стаж, проезд — или удержание (минусом). Добавляется к выплате за месяц.
        </p>
        {s.extras.map((e) => (
          <div className="rule" key={e.id}>
            <div className="rule-head">
              <input className="input" value={e.name} onChange={(ev) => patchExtra(e.id, { name: ev.target.value })} aria-label="название" />
              <button className="icon-btn" onClick={() => upd((x) => ({ ...x, extras: x.extras.filter((y) => y.id !== e.id) }))} aria-label="удалить">
                <Icon.trash />
              </button>
            </div>
            <div className="grid2">
              <NumField label="сумма в месяц (− для удержания)" suffix="₽" value={e.amount} onChange={(v) => patchExtra(e.id, { amount: v ?? 0 })} />
              {s.payroll.kind === 'monthly' && (
                <label className="field">
                  <span>в какую выплату</span>
                  <select value={e.ruleId ?? ''} onChange={(ev) => patchExtra(e.id, { ruleId: ev.target.value || undefined })}>
                    <option value="">авто ({fallbackRule?.name ?? '—'})</option>
                    {s.payroll.rules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <Toggle label="учитывать" checked={e.enabled} onChange={(v) => patchExtra(e.id, { enabled: v })} />
          </div>
        ))}
        <button className="pill-btn" onClick={() => upd((x) => ({ ...x, extras: [...x.extras, { id: uid('x'), name: 'надбавка', amount: 5000, enabled: true }] }))}>
          + надбавка или удержание
        </button>

        <h3 style={{ margin: '10px 0 0' }}>Цель на месяц</h3>
        <NumField label="хочу зарабатывать в месяц (0 — без цели)" suffix="₽" min={0} value={s.goal} onChange={(v) => upd((x) => ({ ...x, goal: v ?? 0 }))} />
      </div>
    </section>
  );
}

/* ——— вид ——— */
function View({ state }: { state: AppState }) {
  const ui = state.settings.ui;
  const setUi = (p: Partial<Settings['ui']>) => upd((s) => ({ ...s, ui: { ...s.ui, ...p } }), 'вид');
  return (
    <section className="card" id="view">
      <h2>Вид</h2>
      <div style={{ display: 'grid', gap: 10 }}>
        <Seg<ThemePref>
          label="тема"
          value={ui.theme}
          onChange={(v) => setUi({ theme: v })}
          options={[{ v: 'auto', l: 'как в системе' }, { v: 'night', l: 'ночь' }, { v: 'paper', l: 'бумага' }]}
        />
        <Toggle label="суммы в ячейках календаря" checked={ui.moneyInCells} onChange={(v) => setUi({ moneyInCells: v })} />
        <Toggle label="показывать «на руки»" hint="итоги и выплаты после вычета налога" checked={ui.showNet} onChange={(v) => setUi({ showNet: v })} />
        <Toggle label="меньше анимации" checked={ui.reduceMotion} onChange={(v) => setUi({ reduceMotion: v })} />
      </div>
    </section>
  );
}

/* ——— данные ——— */
const SYNC_TEXT: Record<CloudStatus, string> = {
  local: 'данные хранятся в этом браузере',
  connecting: 'подключаюсь к облаку…',
  synced: 'синхронизировано с облаком',
  saving: 'сохраняю в облако…',
  offline: 'облако пока недоступно — изменения сохранены в браузере',
  error: 'не удалось сохранить в облако — попробую ещё раз',
};

function Data({ state, toast }: { state: AppState; toast: (t: string) => void }) {
  const cloud = useCloudStatus();
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const json = () => JSON.stringify(state, null, 1);
  const count = Object.keys(state.days).length;

  const load = (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !('settings' in parsed)) throw new Error('bad');
      store.replaceAll(normalizeState(parsed), 'импорт');
      setImporting(false);
      setText('');
      toast('данные загружены');
    } catch {
      toast('не получилось прочитать файл');
    }
  };

  const download = async () => {
    const name = `смены-${todayKey()}.json`;
    const claude = (window as unknown as { claude?: { use: (n: string) => Promise<unknown> } }).claude;
    if (claude) {
      try {
        const d = (await claude.use('downloads')) as { save: (x: { filename: string; data: string }) => Promise<unknown> } | null;
        if (d) {
          await d.save({ filename: name, data: json() });
          return;
        }
      } catch {
        /* пробуем обычным способом */
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <section className="card" id="data">
      <h2>Данные</h2>
      <div style={{ display: 'grid', gap: 12 }}>
        <span className={'sync ' + cloud}>
          <i /> {SYNC_TEXT[cloud]} · отмечено дней: {count}
        </span>
        <div className="actions">
          <button
            className="pill-btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(json());
                toast('копия скопирована');
              } catch {
                setImporting(true);
                setText(json());
              }
            }}
          >
            скопировать копию
          </button>
          <button className="pill-btn" onClick={download}>
            скачать файл
          </button>
          <button className="pill-btn" onClick={() => setImporting((v) => !v)}>
            загрузить
          </button>
        </div>
        {importing && (
          <div className="editor">
            <textarea className="textarea-code" value={text} onChange={(e) => setText(e.target.value)} placeholder="вставь сюда сохранённую копию (JSON)" />
            <input ref={file} type="file" accept="application/json,.json" className="hide" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) load(await f.text());
              e.target.value = '';
            }} />
            <div className="actions">
              <button className="pill-btn primary" disabled={!text.trim()} onClick={() => load(text)}>
                загрузить из текста
              </button>
              <button className="pill-btn" onClick={() => file.current?.click()}>
                выбрать файл
              </button>
            </div>
            <p className="faint" style={{ margin: 0, fontSize: 13 }}>Загрузка заменит текущие данные. Отменить можно кнопкой «отменить» сразу после.</p>
          </div>
        )}
        {!confirmReset ? (
          <button className="pill-btn danger" onClick={() => setConfirmReset(true)}>
            очистить всё
          </button>
        ) : (
          <Confirm
            text="Удалить все отметки и вернуть настройки по умолчанию?"
            onYes={() => {
              store.replaceAll(defaultState(), 'очистка');
              setConfirmReset(false);
              toast('всё очищено');
            }}
            onNo={() => setConfirmReset(false)}
          />
        )}
      </div>
    </section>
  );
}

function Confirm({ text, onYes, onNo }: { text: ReactNode; onYes: () => void; onNo: () => void }) {
  return (
    <div className="editor">
      <span>{text}</span>
      <div className="actions">
        <button className="pill-btn danger" onClick={onYes}>
          да, удалить
        </button>
        <button className="pill-btn" onClick={onNo}>
          отмена
        </button>
      </div>
    </div>
  );
}
