import { useMemo, useState, type CSSProperties } from 'react';
import { addDays, daysInMonth, diffDays, fmtDay, key, parts, shiftMonth } from '../lib/date';
import { PRESETS, applyPattern, resolvePreset, type PatternStep } from '../lib/patterns';
import type { AppState, DateKey } from '../lib/types';
import { store } from '../store/store';
import { Icon, Seg, Toggle } from './ui';

export function PatternEditor({ state, today, onDone }: { state: AppState; today: DateKey; onDone?: (msg: string) => void }) {
  const types = state.settings.shiftTypes;
  const dayId = types[0]?.id ?? 'day';
  const nightId = types[1]?.id ?? dayId;
  const [preset, setPreset] = useState('2-2');
  const [steps, setSteps] = useState<PatternStep[]>(() => resolvePreset(PRESETS[0], dayId, nightId));
  const [from, setFrom] = useState<DateKey>(today);
  const [span, setSpan] = useState<'1' | '3' | '6' | '12'>('3');
  const [overwrite, setOverwrite] = useState(false);
  const [markOff, setMarkOff] = useState(true);

  const to = useMemo(() => {
    const p = parts(from);
    const e = shiftMonth(p.y, p.m, Number(span) - 1);
    return key(e.y, e.m, daysInMonth(e.y, e.m));
  }, [from, span]);

  const color = (s: PatternStep) => types.find((t) => t.id === s)?.color ?? 'var(--surface-3)';
  const label = (s: PatternStep) => (s === 'off' ? 'вых' : types.find((t) => t.id === s)?.short ?? '?');

  const pick = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p) setSteps(resolvePreset(p, dayId, nightId));
    if (id === '5-2') {
      // пятидневка логичнее с понедельника
      const wd = (new Date(parts(from).y, parts(from).m, parts(from).d).getDay() + 6) % 7;
      if (wd !== 0) setFrom(addDays(from, (7 - wd) % 7));
    }
  };

  const cycle = (i: number) => {
    const order: PatternStep[] = [...types.map((t) => t.id), 'off'];
    setPreset('custom');
    setSteps((s) => s.map((x, j) => (j === i ? order[(order.indexOf(x) + 1) % order.length] : x)));
  };

  const existing = useMemo(() => {
    let n = 0;
    const total = diffDays(from, to);
    for (let i = 0; i <= total; i++) if (state.days[addDays(from, i)]) n++;
    return n;
  }, [state.days, from, to]);

  const apply = () => {
    const days = applyPattern(state.days, { steps, from, to, overwrite, markOff });
    store.replaceDays(days, `график ${steps.length}-дневный`);
    onDone?.(`график заполнен с ${fmtDay(from)} по ${fmtDay(to)}`);
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="types" role="group" aria-label="готовые графики">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" className="brush" aria-pressed={preset === p.id} onClick={() => pick(p.id)} title={p.hint}>
            {p.name}
          </button>
        ))}
        <button type="button" className="brush" aria-pressed={preset === 'custom'} onClick={() => setPreset('custom')}>
          свой
        </button>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        {PRESETS.find((p) => p.id === preset)?.hint ?? 'нажимай на шаги, чтобы менять тип дня; «+» добавляет день в цикл'}
      </p>

      <div className="steps" aria-label="цикл графика">
        {steps.map((s, i) => (
          <button
            key={i + s}
            type="button"
            className={'step' + (s === 'off' ? ' off' : '')}
            style={{ '--c': color(s) } as CSSProperties}
            onClick={() => cycle(i)}
            aria-label={`день ${i + 1}: ${label(s)}, нажми чтобы сменить`}
          >
            {label(s)}
          </button>
        ))}
        <button type="button" className="step off" onClick={() => { setPreset('custom'); setSteps((s) => [...s, 'off']); }} aria-label="добавить день в цикл">
          <Icon.plus />
        </button>
        {steps.length > 1 && (
          <button type="button" className="step off" onClick={() => { setPreset('custom'); setSteps((s) => s.slice(0, -1)); }} aria-label="убрать последний день">
            −
          </button>
        )}
      </div>

      <div className="grid2">
        <label className="field">
          <span>первый день цикла</span>
          <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <div className="field">
          <span>на сколько месяцев</span>
          <Seg<'1' | '3' | '6' | '12'>
            label="длительность"
            value={span}
            onChange={setSpan}
            options={[{ v: '1', l: '1' }, { v: '3', l: '3' }, { v: '6', l: '6' }, { v: '12', l: '12' }]}
          />
        </div>
      </div>

      <div className="preview-dots" aria-hidden="true">
        {Array.from({ length: 28 }, (_, i) => {
          const s = steps[i % steps.length];
          return <i key={`${i}-${s}`} className={s === 'off' ? 'off' : ''} style={{ '--c': color(s), '--i': i } as CSSProperties} />;
        })}
      </div>

      <Toggle label="ставить «выходной» в дни отдыха" hint="иначе такие дни останутся пустыми" checked={markOff} onChange={setMarkOff} />
      <Toggle
        label="перезаписать уже отмеченные дни"
        hint={existing ? `в выбранном периоде отмечено дней: ${existing}` : 'в выбранном периоде пока пусто'}
        checked={overwrite}
        onChange={setOverwrite}
      />
      <button className="pill-btn primary" onClick={apply} disabled={!steps.some((s) => s !== 'off')}>
        заполнить до {fmtDay(to)}
      </button>
    </div>
  );
}
