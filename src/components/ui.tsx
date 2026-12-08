import { useEffect, useRef, useState, type ReactNode } from 'react';
import { num } from '../lib/money';

/** Плавный счётчик суммы. */
export function CountUp({ value, ms = 900, format = num }: { value: number; ms?: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const calm = useCalm();
  useEffect(() => {
    if (calm) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 4);
      const v = a + (value - a) * e;
      setShown(v);
      from.current = v;
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, calm]);
  return <>{format(shown)}</>;
}

export function useCalm(): boolean {
  const [calm, setCalm] = useState(() => document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mo = new MutationObserver(() =>
      setCalm(document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches),
    );
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return calm;
}

/** Текущее время, обновляется каждые `ms`. */
export function useNow(ms = 30000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    const vis = () => !document.hidden && setNow(new Date());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [ms]);
  return now;
}

export function Sheet({
  title, sub, onClose, children, foot, headExtra,
}: {
  title: ReactNode;
  sub?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode | ((close: () => void) => ReactNode);
  headExtra?: ReactNode;
}) {
  const [closing, setClosing] = useState(false);
  const calm = useCalm();
  const close = () => {
    if (closing) return;
    if (calm) return onClose();
    setClosing(true);
    setTimeout(onClose, 260);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <>
      <div className={'backdrop' + (closing ? ' closing' : '')} onClick={close} />
      <div className={'sheet' + (closing ? ' closing' : '')} role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h2>
            {title}
            {sub && <span className="sub">{sub}</span>}
          </h2>
          {headExtra}
          <button className="icon-btn" onClick={close} aria-label="закрыть">
            <Icon.close />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {foot && <div className="sheet-foot">{typeof foot === 'function' ? foot(close) : foot}</div>}
      </div>
    </>
  );
}

export function Seg<T extends string>({
  value, options, onChange, label,
}: {
  value: T;
  options: { v: T; l: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={o.v === value} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function Toggle({
  checked, onChange, label, hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="toggle">
      <span className="txt">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

/** Числовое поле: хранит черновик строкой, наружу отдаёт число. */
export function NumField({
  label, value, onChange, suffix, placeholder, min, step, allowEmpty,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  suffix?: string;
  placeholder?: string;
  min?: number;
  step?: number;
  allowEmpty?: boolean;
}) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value === undefined ? '' : String(value));
  }, [value]);
  return (
    <label className="field">
      <span>{label}</span>
      <div className="suffix">
        <input
          inputMode="decimal"
          value={draft}
          placeholder={placeholder}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false;
            setDraft(value === undefined ? '' : String(value));
          }}
          onChange={(e) => {
            const raw = e.target.value.replace(/\s/g, '').replace(',', '.');
            setDraft(e.target.value);
            if (raw === '') return onChange(allowEmpty ? undefined : 0);
            const n = Number(raw);
            if (!Number.isFinite(n)) return;
            onChange(min !== undefined ? Math.max(min, n) : n);
          }}
          step={step}
        />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  );
}

export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="time" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  );
}

export function Toast({ text, action, onAction, onDone }: { text: string; action?: string; onAction?: () => void; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const id = setTimeout(() => done.current(), 4200);
    return () => clearTimeout(id);
  }, [text]);
  return (
    <div className="toast" role="status">
      {text}
      {action && (
        <button
          onClick={() => {
            onAction?.();
            onDone();
          }}
        >
          {action}
        </button>
      )}
    </div>
  );
}

/** Иконки из точек — в духе референсов. */
const dot = (cx: number, cy: number, r: number, k?: string | number) => <circle key={k ?? `${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" />;

export const Icon = {
  month: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {[5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => dot(x, y, x === 12 && y === 12 ? 3 : 2)))}
    </svg>
  ),
  year: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {[4, 9.3, 14.6, 20].flatMap((y, j) => [4, 9.3, 14.6, 20].map((x, i) => dot(x, y, [1.2, 2.2, 1.6, 2.6][(i + j) % 4])))}
    </svg>
  ),
  pay: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return dot(12 + Math.cos(a) * 8, 12 + Math.sin(a) * 8, 1.5, i);
      })}
      {dot(12, 12, 3.2)}
    </svg>
  ),
  prefs: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {[6, 12, 18].map((y, j) => (
        <g key={y}>
          <rect x="3" y={y - 0.75} width="18" height="1.5" rx="0.75" fill="currentColor" opacity="0.45" />
          {dot([8, 16, 11][j], y, 2.6)}
        </g>
      ))}
    </svg>
  ),
  pencil: () => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
    </svg>
  ),
  close: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  prev: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  ),
  next: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 5l7 7-7 7" />
    </svg>
  ),
  undo: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  ),
  plus: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  trash: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  ),
};
