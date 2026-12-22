"use client";

/**
 * A tiny persistent store backed by `localStorage`.
 * - Same value instance until it changes (safe for `useSyncExternalStore`).
 * - Syncs across browser tabs through the `storage` event.
 */
export interface LocalStore<T> {
  get(): T;
  set(next: T | ((prev: T) => T)): void;
  subscribe(listener: () => void): () => void;
  getServerSnapshot(): T;
  /** Re-reads what is saved now, so a change made a moment ago in another tab is not overwritten. */
  refresh(): void;
}

export function createLocalStore<T>(key: string, initial: T, validate: (raw: unknown) => T): LocalStore<T> {
  let cache: T | undefined;
  const listeners = new Set<() => void>();

  const read = (): T => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = window.localStorage.getItem(key);
      return raw == null ? initial : validate(JSON.parse(raw));
    } catch {
      return initial;
    }
  };

  const get = () => {
    if (cache === undefined) cache = read();
    return cache;
  };

  const emit = () => listeners.forEach((l) => l());

  const set: LocalStore<T>["set"] = (next) => {
    const value = typeof next === "function" ? (next as (p: T) => T)(get()) : next;
    cache = value;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full or blocked: keep the in-memory value.
    }
    emit();
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key !== key) return;
    cache = read();
    emit();
  };

  const subscribe = (listener: () => void) => {
    if (listeners.size === 0 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  };

  const refresh = () => {
    try {
      const raw = window.localStorage.getItem(key);
      // Nothing saved (e.g. storage is blocked): keep the in-memory value.
      if (raw != null) cache = validate(JSON.parse(raw));
    } catch {
      // Unreadable: keep the in-memory value.
    }
  };

  return { get, set, subscribe, getServerSnapshot: () => initial, refresh };
}
