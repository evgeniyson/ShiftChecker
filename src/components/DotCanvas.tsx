import { useEffect, useRef, type CSSProperties } from 'react';

export interface Dot {
  col: number;
  row: number;
  /** Относительный радиус 0…1 (1 — почти во всю ячейку). */
  r: number;
  color: string;
  /** Сила свечения 0…1 (в теме «бумага» игнорируется). */
  glow: number;
  alpha?: number;
  /** Пульсирующее кольцо (сегодня). */
  pulse?: boolean;
  /** Кольцо вокруг точки (день выплаты). */
  ring?: string;
  /** Белое «ядро» как у ярких точек на референсе. */
  core?: boolean;
  id?: string;
}

interface Props {
  dots: Dot[];
  cols: number;
  rows: number;
  /** Фоновая сетка из мелких точек. */
  grid?: boolean;
  paper: boolean;
  calm: boolean;
  /** Откуда расходится волна появления (в долях 0…1). */
  origin?: [number, number];
  className?: string;
  style?: CSSProperties;
  ariaLabel: string;
  onHover?: (dot: Dot | null, x: number, y: number) => void;
  onPick?: (dot: Dot) => void;
}

const sprites = new Map<string, HTMLCanvasElement>();

/** Предрисованное свечение для цвета — быстрее, чем shadowBlur на каждый кадр. */
function glowSprite(color: string): HTMLCanvasElement {
  let s = sprites.get(color);
  if (s) return s;
  s = document.createElement('canvas');
  const size = 64;
  s.width = s.height = size;
  const g = s.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, hexA(color, 0.95));
  grd.addColorStop(0.2, hexA(color, 0.5));
  grd.addColorStop(0.45, hexA(color, 0.14));
  grd.addColorStop(1, hexA(color, 0));
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  sprites.set(color, s);
  return s;
}

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export function DotCanvas({
  dots, cols, rows, grid = true, paper, calm, origin = [0.5, 0.5], className, style, ariaLabel, onHover, onPick,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const data = useRef({ dots, cols, rows, grid, paper, calm, origin });
  const born = useRef(performance.now());
  const kick = useRef<() => void>(() => {});
  data.current = { dots, cols, rows, grid, paper, calm, origin };

  // новая форма данных — заново «проявляем» точки волной
  const shape = `${cols}x${rows}`;
  useEffect(() => {
    born.current = performance.now();
    kick.current();
  }, [shape]);

  useEffect(() => {
    kick.current();
  }, [dots, paper, calm]);

  useEffect(() => {
    const el = cvs.current!;
    const box = wrap.current!;
    const ctx = el.getContext('2d')!;
    let raf = 0;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let visible = true;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      W = box.clientWidth;
      H = box.clientHeight;
      el.width = Math.max(1, Math.round(W * dpr));
      el.height = Math.max(1, Math.round(H * dpr));
      kick.current();
    };

    const frame = (now: number) => {
      raf = 0;
      const d = data.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const cw = W / d.cols;
      const ch = H / d.rows;
      const cell = Math.min(cw, ch);
      const maxR = cell * 0.43;
      const intro = d.calm ? 2 : (now - born.current) / 1000;
      let animating = intro < 1.6;
      const t = now / 1000;

      if (d.grid) {
        ctx.fillStyle = d.paper ? 'rgba(0,0,0,0.13)' : 'rgba(150,150,190,0.16)';
        const gr = Math.max(0.6, cell * 0.06);
        for (let r = 0; r < d.rows; r++) {
          for (let c = 0; c < d.cols; c++) {
            ctx.beginPath();
            ctx.arc(cw * (c + 0.5), ch * (r + 0.5), gr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      const [ox, oy] = d.origin;
      for (const p of d.dots) {
        const cx = cw * (p.col + 0.5);
        const cy = ch * (p.row + 0.5);
        const dist = Math.hypot(p.col / d.cols - ox, (p.row / d.rows - oy) * (d.rows / d.cols));
        const k = Math.min(1, Math.max(0, (intro - dist * 0.9) / 0.55));
        if (k <= 0) continue;
        const s = d.calm ? 1 : easeOutBack(k);
        let r = Math.max(0.8, maxR * p.r * s);
        const a = (p.alpha ?? 1) * Math.min(1, k * 1.4);

        if (p.pulse && !d.calm) {
          animating = true;
          r *= 1 + 0.07 * Math.sin(t * 3);
        }

        if (!d.paper && p.glow > 0) {
          const shimmer = d.calm ? 1 : 0.85 + 0.15 * Math.sin(t * 1.4 + p.col * 0.45 + p.row * 0.3);
          if (!d.calm) animating = true;
          const gs = r * (1.7 + p.glow * 1.5);
          ctx.globalAlpha = a * p.glow * 0.5 * shimmer;
          ctx.drawImage(glowSprite(p.color), cx - gs, cy - gs, gs * 2, gs * 2);
        }

        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        if (p.core && !d.paper) {
          ctx.globalAlpha = a * 0.9;
          ctx.fillStyle = '#fffaf0';
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }

        if (p.ring) {
          ctx.globalAlpha = a;
          ctx.strokeStyle = p.ring;
          ctx.lineWidth = Math.max(1.2, cell * 0.07);
          ctx.beginPath();
          ctx.arc(cx, cy, maxR * 1.05, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (p.pulse) {
          const ph = d.calm ? 0.4 : (t * 0.8) % 1;
          ctx.globalAlpha = a * (1 - ph) * 0.9;
          ctx.strokeStyle = d.paper ? '#0b0b0c' : '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, maxR * (0.95 + ph * 0.35), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      if (animating && visible && !document.hidden) raf = requestAnimationFrame(frame);
    };

    kick.current = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(box);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) kick.current();
    });
    io.observe(box);
    const onVis = () => !document.hidden && kick.current();
    document.addEventListener('visibilitychange', onVis);
    resize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const pick = (e: React.PointerEvent) => {
    const box = wrap.current!.getBoundingClientRect();
    const d = data.current;
    const c = Math.floor(((e.clientX - box.left) / box.width) * d.cols);
    const r = Math.floor(((e.clientY - box.top) / box.height) * d.rows);
    return d.dots.find((p) => p.col === c && p.row === r && p.id) ?? null;
  };

  return (
    <div
      ref={wrap}
      className={'fig ' + (className ?? '')}
      style={style}
      role="img"
      aria-label={ariaLabel}
      onPointerMove={onHover ? (e) => onHover(pick(e), e.clientX, e.clientY) : undefined}
      onPointerLeave={onHover ? () => onHover(null, 0, 0) : undefined}
      onClick={onPick ? (e) => { const p = pick(e as unknown as React.PointerEvent); if (p) onPick(p); } : undefined}
    >
      <canvas ref={cvs} />
    </div>
  );
}

/** Тёплая шкала референса: от кораллово-красного к жёлтому. */
const WARM = ['#e5484d', '#ff6e5a', '#ff9a5a', '#ffc15e', '#ffe27a'];

export function warm(t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (WARM.length - 1);
  const i = Math.min(WARM.length - 2, Math.floor(x));
  return mix(WARM[i], WARM[i + 1], x - i);
}

export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => {
    const x = (pa >> s) & 255;
    const y = (pb >> s) & 255;
    return Math.round(x + (y - x) * t);
  };
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
