/**
 * Синхронизация с облачным хранилищем, когда приложение открыто как артефакт Claude
 * (window.claude.use('db')). В обычном браузере/на хостинге модуль просто молчит,
 * и данные живут в localStorage.
 *
 * Раскладка: data/users/<id>/settings, …/received, …/m-YYYY-MM (дни месяца).
 */
import { useSyncExternalStore } from 'react';
import { STATE_VERSION, defaultSettings, normalizeState } from '../lib/defaults';
import type { AppState, DateKey, DayEntry } from '../lib/types';
import { store } from './store';

export type CloudStatus = 'local' | 'connecting' | 'synced' | 'saving' | 'offline' | 'error';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

let status: CloudStatus = 'local';
const statusListeners = new Set<() => void>();
function setStatus(s: CloudStatus) {
  if (s === status) return;
  status = s;
  for (const l of statusListeners) l();
}

export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => {
        statusListeners.delete(cb);
      };
    },
    () => status,
    () => status,
  );
}

const monthOf = (k: DateKey) => 'm-' + k.slice(0, 7);

function splitDays(days: Record<DateKey, DayEntry>): Record<string, Record<DateKey, DayEntry>> {
  const out: Record<string, Record<DateKey, DayEntry>> = {};
  for (const [k, v] of Object.entries(days)) (out[monthOf(k)] ??= {})[k] = v;
  return out;
}

function bodyFor(docId: string, s: AppState): Record<string, unknown> {
  if (docId === 'settings') return { settings: s.settings, version: STATE_VERSION };
  if (docId === 'received') return { received: s.received };
  return { days: splitDays(s.days)[docId] ?? {} };
}

function isEmptyState(s: AppState) {
  return Object.keys(s.days).length === 0 && Object.keys(s.received).length === 0;
}

export async function startCloud(): Promise<void> {
  const claude: Any = (window as Any).claude;
  if (!claude || typeof claude.use !== 'function') return;
  setStatus('connecting');

  let db: Any = null;
  let user: Any = null;
  try {
    [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  } catch {
    /* нет облака */
  }
  if (!db || !user) return setStatus('local');
  let id: string | null = null;
  try {
    id = await user.id();
  } catch {
    id = null;
  }
  if (!id) return setStatus('local');

  const coll = db.collection('data/users/' + id);
  const dirty = new Set<string>();
  const inflight = new Set<string>();
  let ready = false; // первый подтверждённый снимок получен
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let dead = false;

  const markAll = (s: AppState) => {
    dirty.add('settings');
    dirty.add('received');
    for (const m of Object.keys(splitDays(s.days))) dirty.add(m);
  };

  async function writeDoc(docId: string) {
    if (inflight.has(docId) || dead) return;
    inflight.add(docId);
    dirty.delete(docId);
    try {
      await coll.doc(docId).set(bodyFor(docId, store.get()));
    } catch (e: Any) {
      const code = e?.code;
      if (code === 'unavailable') {
        dirty.add(docId);
        setTimeout(scheduleFlush, 1500 + Math.random() * 1500);
      } else if (code === 'revoked' || code === 'not_granted' || code === 'invalid_argument') {
        dead = true;
        setStatus('local');
      } else {
        setStatus('error');
      }
    } finally {
      inflight.delete(docId);
      if (dirty.has(docId)) scheduleFlush();
      else if (!dirty.size && !inflight.size && !dead) setStatus('synced');
    }
  }

  function scheduleFlush() {
    if (!ready || dead) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      if (!dirty.size) return;
      setStatus('saving');
      for (const d of [...dirty]) void writeDoc(d);
    }, 700);
  }

  store.subscribe((next, prev, origin) => {
    if (origin === 'remote') return;
    if (next.settings !== prev.settings) dirty.add('settings');
    if (next.received !== prev.received) dirty.add('received');
    if (next.days !== prev.days) {
      const keys = new Set([...Object.keys(prev.days), ...Object.keys(next.days)]);
      for (const k of keys) if (prev.days[k] !== next.days[k]) dirty.add(monthOf(k));
    }
    if (dirty.size) scheduleFlush();
  });

  const loadTimer = setTimeout(() => {
    if (!ready) setStatus('offline');
  }, 10000);

  coll.onSnapshot(
    (snap: Any) => {
      if (snap.metadata?.fromCache) return;
      clearTimeout(loadTimer);
      // применяем только подтверждённые данные и не трогаем то, что ещё не отправлено
      const docs: Record<string, Any> = {};
      for (const d of snap.docs) if (d.exists) docs[d.id] = d.data();
      const local = store.get();

      if (!ready) {
        ready = true;
        if (Object.keys(docs).length === 0) {
          // облако пустое: переносим то, что уже введено на этом устройстве
          const touched = JSON.stringify({ ...local.settings, payroll: null }) !== JSON.stringify({ ...defaultSettings(), payroll: null })
            || JSON.stringify(local.settings.payroll.rules) !== JSON.stringify(defaultSettings().payroll.rules);
          if (!isEmptyState(local) || touched) markAll(local);
          if (dirty.size) scheduleFlush();
          else setStatus('synced');
          return;
        }
      }
      if (snap.metadata?.hasPendingWrites) return;

      const days: Record<DateKey, DayEntry> = {};
      const localMonths = splitDays(local.days);
      const months = new Set([
        ...Object.keys(localMonths),
        ...Object.keys(docs).filter((d) => d.startsWith('m-')),
      ]);
      for (const m of months) {
        const src = dirty.has(m) || inflight.has(m) ? localMonths[m] : docs[m]?.days ?? (docs[m] ? {} : localMonths[m]);
        Object.assign(days, src ?? {});
      }
      const useLocalSettings = dirty.has('settings') || !docs.settings?.settings;
      const settings = useLocalSettings ? local.settings : docs.settings.settings;
      // настройки из облака, сохранённые старой версией, проходят ту же миграцию
      const version = useLocalSettings ? STATE_VERSION : Number(docs.settings.version ?? 1);
      const received =
        dirty.has('received') || !docs.received?.received ? local.received : docs.received.received;
      const merged = normalizeState({ version, settings, days, received });
      if (JSON.stringify(merged) !== JSON.stringify(local)) store.applyRemote(merged);
      if (dirty.size) scheduleFlush();
      else if (!inflight.size) setStatus('synced');
    },
    (e: Any) => {
      clearTimeout(loadTimer);
      setStatus(e?.code === 'revoked' || e?.code === 'not_granted' ? 'local' : 'offline');
    },
  );
}
