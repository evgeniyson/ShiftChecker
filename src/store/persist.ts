import type { AppState } from '../lib/types';

export const LS_KEY = 'shiftchecker:v1';

export function loadLocal(): AppState | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as AppState) : null;
  } catch {
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let pending: AppState | null = null;

function flush() {
  if (!pending) return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(pending));
  } catch {
    /* хранилище недоступно — работаем в памяти */
  }
  pending = null;
}

export function saveLocal(state: AppState) {
  pending = state;
  clearTimeout(timer);
  timer = setTimeout(flush, 250);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
}
