import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  DEFAULT_CATEGORIES,
  isCategoryId,
  validateAlerts,
  type AlertCategory,
  type AlertCategoryId,
  type PriceAlert,
} from "./alerts-core";

/**
 * Shared alert storage for the whole group.
 *
 * Alerts live in ONE JSON file on the server that runs this app
 * (`data/alerts.json` by default, or the path in ALERTS_FILE), so everybody
 * who opens the site sees the same alerts.
 *
 * The file is the only source of truth: it is read again for every request and
 * every change is read-modify-write under a lock. Nothing is kept in memory
 * between requests, so a change can never be undone by an older in-memory copy
 * (for example a second `npm run dev` window, a hot reload, or several people
 * adding and deleting alerts at the same moment).
 */

interface StoreData {
  /** Goes up by one on every change; clients use it to ignore older answers. */
  version: number;
  categories: AlertCategory[];
  alerts: PriceAlert[];
}

const FILE = process.env.ALERTS_FILE?.trim() || path.join(process.cwd(), "data", "alerts.json");
const LOCK_DIR = `${FILE}.lock`;
/** A lock older than this was left behind by a crashed process and is removed. */
const STALE_LOCK_MS = 10_000;
const LOCK_WAIT_MS = 8_000;

function normaliseCategories(raw: unknown): AlertCategory[] {
  const byId = new Map<AlertCategoryId, string>();
  if (Array.isArray(raw)) {
    for (const c of raw) {
      if (c && typeof c === "object" && isCategoryId(c.id) && typeof c.name === "string" && c.name.trim()) {
        byId.set(c.id, c.name.trim().slice(0, 40));
      }
    }
  }
  return DEFAULT_CATEGORIES.map((d) => ({ id: d.id, name: byId.get(d.id) ?? d.name }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readFile(): Promise<StoreData> {
  let text: string | null = null;
  let mtime = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      text = await fs.readFile(FILE, "utf8");
      mtime = Math.floor((await fs.stat(FILE).catch(() => null))?.mtimeMs ?? 0);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") break;
      // Windows: the file can be briefly locked while it is being replaced.
      if (attempt === 4) throw err;
      await sleep(40);
    }
  }
  let parsed: unknown = null;
  if (text != null && text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      // Never silently start from an empty list: that would wipe everyone's alerts on the next save.
      throw new Error(`فایل هشدارها خراب است (${FILE}): ${(err as Error).message}`);
    }
  }
  const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Partial<StoreData>;
  return {
    // Files saved by the previous version have no counter yet: start from the file's save time.
    version: typeof obj.version === "number" && Number.isFinite(obj.version) ? obj.version : mtime,
    categories: normaliseCategories(obj.categories),
    alerts: validateAlerts(obj.alerts),
  };
}

async function writeFile(data: StoreData) {
  const snapshot = JSON.stringify(data, null, 2);
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.writeFile(tmp, snapshot, "utf8");
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, FILE);
      return;
    } catch {
      if (attempt < 4) {
        await sleep(50);
        continue;
      }
      // Windows can refuse a rename while another program (e.g. antivirus) holds the file.
      await fs.writeFile(FILE, snapshot, "utf8");
      await fs.rm(tmp, { force: true });
      return;
    }
  }
}

/** Cross-process lock: a directory that only one process can create at a time. */
async function withFileLock<T>(fn: () => Promise<T>): Promise<T> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await fs.mkdir(LOCK_DIR);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const stat = await fs.stat(LOCK_DIR).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
        await fs.rm(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > deadline) throw new Error("سرور مشغول ذخیره هشدارهاست؛ چند ثانیه بعد دوباره امتحان کنید.");
      await sleep(25 + Math.random() * 50);
    }
  }
  try {
    return await fn();
  } finally {
    await fs.rm(LOCK_DIR, { recursive: true, force: true }).catch(() => {});
  }
}

class AlertsStore {
  /** Serialises changes inside this process (the file lock covers other processes). */
  private chain: Promise<unknown> = Promise.resolve();

  /**
   * Reads the latest file, applies the change and saves it, all under the lock.
   * `fn` returns `{ result, changed }`; nothing is written when nothing changed.
   */
  private mutate<T>(fn: (d: StoreData) => { result: T; changed: boolean }): Promise<T> {
    const run = this.chain.then(() =>
      withFileLock(async () => {
        const d = await readFile();
        const { result, changed } = fn(d);
        if (changed) {
          d.version += 1;
          await writeFile(d);
        }
        return result;
      }),
    );
    this.chain = run.catch(() => {});
    return run;
  }

  async snapshot(): Promise<StoreData> {
    return readFile();
  }

  add(alert: PriceAlert) {
    return this.mutate((d) => {
      d.alerts = [...d.alerts.filter((a) => a.id !== alert.id), alert];
      return { result: alert, changed: true };
    });
  }

  remove(id: string) {
    return this.mutate((d) => {
      const before = d.alerts.length;
      d.alerts = d.alerts.filter((a) => a.id !== id);
      const changed = d.alerts.length !== before;
      return { result: changed, changed };
    });
  }

  update(id: string, patch: Partial<Pick<PriceAlert, "category" | "note">>) {
    return this.mutate((d) => {
      let found: PriceAlert | null = null;
      d.alerts = d.alerts.map((a) => {
        if (a.id !== id) return a;
        found = { ...a, ...patch };
        return found;
      });
      return { result: found as PriceAlert | null, changed: found !== null };
    });
  }

  /** Marks an alert as fired once (later reports are ignored). */
  markTriggered(id: string, price: number) {
    return this.mutate((d) => {
      let changed: PriceAlert | null = null;
      d.alerts = d.alerts.map((a) => {
        if (a.id !== id || a.triggeredAt != null) return a;
        changed = { ...a, triggeredAt: Date.now(), triggeredPrice: price };
        return changed;
      });
      return { result: changed as PriceAlert | null, changed: changed !== null };
    });
  }

  clearTriggered() {
    return this.mutate((d) => {
      const before = d.alerts.length;
      d.alerts = d.alerts.filter((a) => a.triggeredAt == null);
      return { result: undefined, changed: d.alerts.length !== before };
    });
  }

  renameCategory(id: AlertCategoryId, name: string) {
    return this.mutate((d) => {
      d.categories = d.categories.map((c) => (c.id === id ? { ...c, name } : c));
      return { result: d.categories, changed: true };
    });
  }

  async find(id: string): Promise<PriceAlert | undefined> {
    const d = await readFile();
    return d.alerts.find((a) => a.id === id);
  }
}

// One store per server process (survives hot reloads in `next dev`).
const g = globalThis as unknown as { __alertsStoreV2?: AlertsStore };
export const alertsStore = g.__alertsStoreV2 ?? (g.__alertsStoreV2 = new AlertsStore());
export const ALERTS_FILE_PATH = FILE;
