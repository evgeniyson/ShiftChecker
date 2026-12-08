import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { STATUS_COLORS, type Brush } from './components/Calendar';
import { DaySheet } from './components/DaySheet';
import { PatternEditor } from './components/PatternEditor';
import { Icon, Sheet, Toast, useNow } from './components/ui';
import { MONTHS, WEEKDAYS_FULL, fmtDay, keyOf, parts, shiftMonth, weekdayMon } from './lib/date';
import type { DateKey } from './lib/types';
import { useCloudStatus } from './store/cloud';
import { store, useStore } from './store/store';
import { MonthScreen } from './screens/MonthScreen';
import { PayoutsScreen } from './screens/PayoutsScreen';
import { PrefsScreen } from './screens/PrefsScreen';
import { YearScreen } from './screens/YearScreen';

type Screen = 'month' | 'year' | 'payouts' | 'prefs';
const SCREENS: Screen[] = ['month', 'year', 'payouts', 'prefs'];

function screenFromHash(): Screen {
  const h = location.hash.replace('#', '') as Screen;
  return SCREENS.includes(h) ? h : 'month';
}

/** Тема: настройка пользователя → тема окна просмотра → системная. */
function useTheme(pref: 'auto' | 'night' | 'paper', calm: boolean): boolean {
  const [sys, setSys] = useState(() => detect());
  function detect(): 'night' | 'paper' {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return 'night';
    if (attr === 'light') return 'paper';
    return matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'night';
  }
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: light)');
    const on = () => setSys(detect());
    mq.addEventListener('change', on);
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      mq.removeEventListener('change', on);
      mo.disconnect();
    };
  }, []);
  const theme = pref === 'auto' ? sys : pref;
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-sc', theme);
    root.classList.toggle('calm', calm);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'paper' ? '#f1efea' : '#060608');
  }, [theme, calm]);
  return theme === 'paper';
}

export function App() {
  const state = useStore();
  const now = useNow(30000);
  const today = keyOf(now);
  const t = parts(today);
  const [screen, setScreen] = useState<Screen>(screenFromHash);
  const [ym, setYm] = useState({ y: t.y, m: t.m, dir: null as 'next' | 'prev' | null });
  const [year, setYear] = useState(t.y);
  const [openDay, setOpenDay] = useState<DateKey | null>(null);
  const [brush, setBrush] = useState<Brush | null>(null);
  const [painting, setPainting] = useState(false);
  const [pattern, setPattern] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo: boolean; id: number } | null>(null);
  const paper = useTheme(state.settings.ui.theme, state.settings.ui.reduceMotion);
  const cloud = useCloudStatus();
  const swipe = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const on = () => setScreen(screenFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const go = useCallback((s: Screen, anchor?: string) => {
    setPainting(false);
    if (location.hash !== '#' + s) {
      try {
        history.replaceState(null, '', '#' + s);
      } catch {
        location.hash = s;
      }
    }
    setScreen(s);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }, []);

  const showToast = useCallback((text: string, undo = false) => setToast({ text, undo, id: Date.now() }), []);

  // тост «отменить» после изменений в календаре
  useEffect(
    () =>
      store.subscribe((next, prev, origin) => {
        if (origin !== 'user') return;
        if (next.days !== prev.days || next.received !== prev.received) showToast(store.undoLabel(), true);
      }),
    [showToast],
  );

  useEffect(() => {
    document.body.classList.toggle('painting', painting);
    if (painting) {
      const cal = document.querySelector('.cal');
      if (cal && cal.getBoundingClientRect().top > window.innerHeight * 0.35) {
        cal.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [painting]);

  const moveMonth = useCallback((delta: number) => {
    setYm((c) => ({ ...shiftMonth(c.y, c.m, delta), dir: delta > 0 ? 'next' : 'prev' }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (openDay || pattern) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft' && screen === 'month') moveMonth(-1);
      if (e.key === 'ArrowRight' && screen === 'month') moveMonth(1);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && store.canUndo()) {
        e.preventDefault();
        store.undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDay, pattern, screen, moveMonth]);

  const brushes = useMemo(() => {
    const list: { b: Brush; label: string; color: string }[] = state.settings.shiftTypes.map((s) => ({
      b: { kind: 'shift', id: s.id }, label: s.name, color: s.color,
    }));
    list.push({ b: { kind: 'off' }, label: 'выходной', color: 'var(--surface-3)' });
    list.push({ b: { kind: 'vacation' }, label: 'отпуск', color: STATUS_COLORS.vacation });
    list.push({ b: { kind: 'sick' }, label: 'больничный', color: STATUS_COLORS.sick });
    list.push({ b: { kind: 'erase' }, label: 'стереть', color: 'transparent' });
    return list;
  }, [state.settings.shiftTypes]);

  const activeBrush = painting ? brush ?? brushes[0].b : null;
  const sameBrush = (a: Brush | null, b: Brush) => !!a && a.kind === b.kind && (a.kind !== 'shift' || (b.kind === 'shift' && a.id === b.id));

  const isCurMonth = ym.y === t.y && ym.m === t.m;
  const head = (() => {
    if (screen === 'month') return { title: MONTHS[ym.m], yr: String(ym.y) };
    if (screen === 'year') return { title: String(year), yr: 'год' };
    if (screen === 'payouts') return { title: 'выплаты', yr: '' };
    return { title: 'настройки', yr: '' };
  })();

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span>
            <b>смены</b>
            <br />и зарплата
          </span>
          <span>
            {WEEKDAYS_FULL[weekdayMon(today)]}
            <br />
            {fmtDay(today)}
            {cloud !== 'local' && <span className={'sync ' + cloud} title="синхронизация" style={{ marginLeft: 8 }}><i /></span>}
          </span>
        </div>
        <span />
        <h1 className="title" style={{ margin: 0 }}>
          <span key={head.title} className="screen" style={{ display: 'inline-block' }}>{head.title}</span>
          {head.yr && <span className="yr">{head.yr}</span>}
        </h1>
        {screen === 'month' && (
          <div className="month-nav">
            {!isCurMonth && (
              <button className="pill-btn" onClick={() => setYm({ y: t.y, m: t.m, dir: ym.y * 12 + ym.m > t.y * 12 + t.m ? 'prev' : 'next' })}>
                сегодня
              </button>
            )}
            <button className="icon-btn" onClick={() => moveMonth(-1)} aria-label="предыдущий месяц">
              <Icon.prev />
            </button>
            <button className="icon-btn" onClick={() => moveMonth(1)} aria-label="следующий месяц">
              <Icon.next />
            </button>
          </div>
        )}
        {screen === 'year' && (
          <div className="month-nav">
            <button className="icon-btn" onClick={() => setYear((v) => v - 1)} aria-label="предыдущий год">
              <Icon.prev />
            </button>
            <button className="icon-btn" onClick={() => setYear((v) => v + 1)} aria-label="следующий год">
              <Icon.next />
            </button>
          </div>
        )}
        {(screen === 'payouts' || screen === 'prefs') && <span />}
      </header>

      <main
        onTouchStart={(e) => {
          if (screen !== 'month' || painting) return;
          const p = e.touches[0];
          swipe.current = { x: p.clientX, y: p.clientY };
        }}
        onTouchEnd={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s || screen !== 'month' || painting) return;
          const p = e.changedTouches[0];
          const dx = p.clientX - s.x;
          const dy = p.clientY - s.y;
          if (Math.abs(dx) > 70 && Math.abs(dy) < 45 && (e.target as HTMLElement).closest('.cal')) moveMonth(dx < 0 ? 1 : -1);
        }}
      >
        {screen === 'month' && (
          <MonthScreen
            key="month"
            state={state}
            y={ym.y}
            m={ym.m}
            dir={ym.dir}
            today={today}
            now={now}
            paper={paper}
            brush={activeBrush}
            onOpenDay={setOpenDay}
            onGo={(w) => {
              if (w === 'payouts') go('payouts');
              else if (w === 'prefs-types') go('prefs', 'types');
              else if (w === 'prefs-payroll') go('prefs', 'payroll');
              else setPattern(true);
            }}
          />
        )}
        {screen === 'year' && (
          <YearScreen
            key="year"
            state={state}
            y={year}
            today={today}
            now={now}
            paper={paper}
            onPickMonth={(m) => {
              setYm({ y: year, m, dir: null });
              go('month');
            }}
            onOpenDay={setOpenDay}
          />
        )}
        {screen === 'payouts' && <PayoutsScreen key="payouts" state={state} today={today} now={now} onEditSchedule={() => go('prefs', 'payroll')} />}
        {screen === 'prefs' && <PrefsScreen key="prefs" state={state} today={today} now={now} toast={(x) => showToast(x)} />}
      </main>

      {screen === 'month' && !painting && (
        <button className={'fab' + (painting ? ' on' : '')} onClick={() => setPainting(true)} aria-label="быстро отметить смены">
          <Icon.pencil />
        </button>
      )}

      {painting && screen === 'month' ? (
        <div className="paintbar" role="toolbar" aria-label="отметка смен">
          <div className="brushes">
            {brushes.map(({ b, label, color }) => (
              <button
                key={label}
                className={'brush' + (b.kind === 'erase' ? ' erase' : '')}
                style={{ '--c': color } as CSSProperties}
                aria-pressed={sameBrush(activeBrush, b)}
                onClick={() => setBrush(b)}
              >
                <i />
                {label}
              </button>
            ))}
          </div>
          <span className="hint">Нажми на день или проведи пальцем по нескольким. Повторное нажатие снимает отметку.</span>
          <div className="row">
            <button className="icon-btn" onClick={() => store.undo()} aria-label="отменить" disabled={!store.canUndo()}>
              <Icon.undo />
            </button>
            <button className="pill-btn" onClick={() => setPattern(true)}>
              заполнить график
            </button>
            <span className="grow" />
            <button className="pill-btn primary" onClick={() => setPainting(false)}>
              готово
            </button>
          </div>
        </div>
      ) : (
        <nav className="nav" aria-label="разделы">
          {([
            ['month', 'месяц', Icon.month],
            ['year', 'год', Icon.year],
            ['payouts', 'выплаты', Icon.pay],
            ['prefs', 'настройки', Icon.prefs],
          ] as const).map(([s, label, I]) => (
            <button key={s} aria-current={screen === s ? 'page' : undefined} onClick={() => go(s)}>
              <I />
              {label}
            </button>
          ))}
        </nav>
      )}

      {openDay && <DaySheet key={openDay} state={state} k={openDay} today={today} onClose={() => setOpenDay(null)} />}
      {pattern && (
        <Sheet title="Заполнить график" sub="цикл повторяется с выбранного дня" onClose={() => setPattern(false)}>
          <PatternEditor
            state={state}
            today={today}
            onDone={(msg) => {
              setPattern(false);
              showToast(msg, true);
            }}
          />
        </Sheet>
      )}
      {toast && !painting && (
        <Toast
          key={toast.id}
          text={toast.text}
          action={toast.undo && store.canUndo() ? 'отменить' : undefined}
          onAction={() => store.undo()}
          onDone={() => setToast(null)}
        />
      )}
    </div>
  );
}
