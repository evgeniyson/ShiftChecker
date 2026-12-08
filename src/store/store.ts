import { useSyncExternalStore } from 'react';
import { normalizeState } from '../lib/defaults';
import type { AppState, DateKey, DayEntry, Received, Settings } from '../lib/types';
import { loadLocal, saveLocal } from './persist';

type Listener = (next: AppState, prev: AppState, origin: Origin) => void;
export type Origin = 'user' | 'remote' | 'undo';

const HISTORY_MAX = 60;

let state: AppState = normalizeState(loadLocal());
const past: { state: AppState; label: string }[] = [];
const listeners = new Set<Listener>();
const uiListeners = new Set<() => void>();

function emit(prev: AppState, origin: Origin) {
  saveLocal(state);
  for (const l of listeners) l(state, prev, origin);
  for (const l of uiListeners) l();
}

function commit(next: AppState, label: string, origin: Origin = 'user') {
  if (next === state) return;
  const prev = state;
  if (origin === 'user') {
    past.push({ state: prev, label });
    if (past.length > HISTORY_MAX) past.shift();
  }
  state = next;
  emit(prev, origin);
}

export const store = {
  get: () => state,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  canUndo: () => past.length > 0,
  undoLabel: () => past[past.length - 1]?.label ?? '',
  undo() {
    const last = past.pop();
    if (!last) return;
    const prev = state;
    state = last.state;
    emit(prev, 'undo');
  },

  setDay(k: DateKey, entry: DayEntry | null, label = 'изменение дня') {
    const days = { ...state.days };
    if (entry) days[k] = entry;
    else delete days[k];
    commit({ ...state, days }, label);
  },

  /** Пакетное изменение дней: null — очистить день. */
  patchDays(patch: Record<DateKey, DayEntry | null>, label = 'изменение дней') {
    const days = { ...state.days };
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (v) {
        if (days[k] !== v) changed = true;
        days[k] = v;
      } else if (days[k]) {
        delete days[k];
        changed = true;
      }
    }
    if (changed) commit({ ...state, days }, label);
  },

  replaceDays(days: Record<DateKey, DayEntry>, label = 'график') {
    commit({ ...state, days }, label);
  },

  updateSettings(fn: (s: Settings) => Settings, label = 'настройки') {
    const settings = fn(state.settings);
    if (settings !== state.settings) commit({ ...state, settings }, label);
  },

  setReceived(key: string, r: Received | null) {
    const received = { ...state.received };
    if (r) received[key] = r;
    else delete received[key];
    commit({ ...state, received }, r ? 'отметка выплаты' : 'снятие отметки');
  },

  replaceAll(next: AppState, label = 'импорт') {
    commit(normalizeState(next), label);
  },

  /** Применение данных с другого устройства (без истории и без обратной записи). */
  applyRemote(next: AppState) {
    commit(next, 'синхронизация', 'remote');
  },
};

function subscribeUI(cb: () => void) {
  uiListeners.add(cb);
  return () => {
    uiListeners.delete(cb);
  };
}

export function useStore(): AppState {
  return useSyncExternalStore(subscribeUI, store.get, store.get);
}
