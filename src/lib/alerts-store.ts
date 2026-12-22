import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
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
 * Where they live:
 * - Online hosting (Vercel etc.): one key in a Redis database, used as soon as
 *   its REST address and token are in the environment (Upstash / Vercel KV names).
 *   Those hosts have no permanent, writable disk, so a file cannot work there.
 * - Own computer or VPS: ONE JSON file, `data/alerts.json` by default (or the
 *   path in ALERTS_FILE). If that folder is write-protected, the file goes to
 *   `.toobit-dashboard` in the user's home folder instead.
 *
 * The stored copy is the only source of truth: it is read again for every request and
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

/** A storage problem whose message is meant to be shown to the user. */
export class AlertsStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlertsStorageError";
  }
}

const REDIS_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/$/, "");
const REDIS_TOKEN = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
const USE_REDIS = REDIS_URL !== "" && REDIS_TOKEN !== "";
const REDIS_KEY = "toobit-ta:shared-alerts";
/** Polls from several browsers within this time share one Redis read. */
const REDIS_CACHE_MS = 4_000;

const PRIMARY_FILE = process.env.ALERTS_FILE?.trim() || path.join(process.cwd(), "data", "alerts.json");
const NOT_WRITABLE = new Set(["EROFS", "EPERM", "EACCES", "ENOENT", "ENOTDIR", "EEXIST"]);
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

function parseStore(text: string | null, fallbackVersion: number, where: string): StoreData {
  let parsed: unknown = null;
  if (text != null && text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      // Never silently start from an empty list: that would wipe everyone's alerts on the next save.
      throw new AlertsStorageError(`فایل هشدارها خراب است (${where}): ${(err as Error).message}`);
    }
  }
  const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Partial<StoreData>;
  return {
    version: typeof obj.version === "number" && Number.isFinite(obj.version) ? obj.version : fallbackVersion,
    categories: normaliseCategories(obj.categories),
    alerts: validateAlerts(obj.alerts),
  };
}

type Change<T> = (d: StoreData) => { result: T; changed: boolean };

/* ---------- Redis (online hosting) ---------- */

async function redis<T>(command: string[]): Promise<T> {
  let res: Response;
  try {
    res = await fetch(REDIS_URL, {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (err) {
    console.error("[alerts] redis unreachable", err);
    throw new AlertsStorageError("اتصال به پایگاه داده هشدارها برقرار نشد؛ کمی بعد دوباره امتحان کنید.");
  }
  const body = (await res.json().catch(() => null)) as { result?: T; error?: string } | null;
  if (!res.ok || !body || body.error) {
    console.error("[alerts] redis error", res.status, body?.error);
    throw new AlertsStorageError(`پایگاه داده هشدارها خطا داد (${body?.error ?? `HTTP ${res.status}`}).`);
  }
  return body.result as T;
}

/** Saves only if nobody else saved since we read, so simultaneous changes are never lost. */
const COMPARE_AND_SET =
  "local c = redis.call('GET', KEYS[1]) or '' if c == ARGV[1] then redis.call('SET', KEYS[1], ARGV[2]) return 1 end return 0";

let redisCache: { at: number; data: StoreData } | null = null;

async function redisRead(): Promise<{ raw: string; data: StoreData }> {
  const raw = (await redis<string | null>(["GET", REDIS_KEY])) ?? "";
  return { raw, data: parseStore(raw, 0, "Redis") };
}

async function redisMutate<T>(fn: Change<T>): Promise<T> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const { raw, data } = await redisRead();
    const { result, changed } = fn(data);
    if (!changed) return result;
    data.version += 1;
    const saved = await redis<number>(["EVAL", COMPARE_AND_SET, "1", REDIS_KEY, raw, JSON.stringify(data)]);
    if (Number(saved) === 1) {
      redisCache = { at: Date.now(), data };
      return result;
    }
    await sleep(20 + Math.random() * 80);
  }
  throw new AlertsStorageError("سرور مشغول ذخیره هشدارهاست؛ چند ثانیه بعد دوباره امتحان کنید.");
}

/* ---------- JSON file (own computer / VPS) ---------- */

async function isWritable(file: string): Promise<boolean> {
  const dir = path.dirname(file);
  const probe = path.join(dir, `.write-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(probe, "");
    await fs.rm(probe, { force: true });
    return true;
  } catch (err) {
    if (!NOT_WRITABLE.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
    return false;
  }
}

function noStorageError(): AlertsStorageError {
  return new AlertsStorageError(
    process.env.VERCEL
      ? "هشدار ذخیره نشد: این هاست (Vercel) فضای ذخیره دائمی ندارد. در پنل Vercel از بخش Storage یک Upstash Redis به پروژه وصل و دوباره Redeploy کنید."
      : `هشدار ذخیره نشد: برنامه اجازه نوشتن در پوشه ${path.dirname(PRIMARY_FILE)} را ندارد. مسیر دیگری را در ALERTS_FILE (فایل .env.local) بگذارید.`,
  );
}

let resolvedFile: string | null = null;

/** The first location we may write to; decided once per server process. Null when there is none. */
async function storageFile(): Promise<string | null> {
  if (resolvedFile) return resolvedFile;
  if (await isWritable(PRIMARY_FILE)) return (resolvedFile = PRIMARY_FILE);
  // An online host may offer a writable but temporary folder: saving there would quietly lose alerts.
  if (process.env.ALERTS_FILE?.trim() || process.env.VERCEL) return null;
  const home = path.join(os.homedir(), ".toobit-dashboard", "alerts.json");
  if (!(await isWritable(home))) return null;
  // Take along alerts that were saved while the project folder was still writable.
  await fs.copyFile(PRIMARY_FILE, home, fs.constants.COPYFILE_EXCL).catch(() => {});
  console.warn(`[alerts] ${path.dirname(PRIMARY_FILE)} is write-protected, using ${home}`);
  return (resolvedFile = home);
}

async function readFile(FILE: string): Promise<StoreData> {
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
  // Files saved by the previous version have no counter yet: start from the file's save time.
  return parseStore(text, mtime, FILE);
}

async function writeFile(FILE: string, data: StoreData) {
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
async function withFileLock<T>(FILE: string, fn: () => Promise<T>): Promise<T> {
  const LOCK_DIR = `${FILE}.lock`;
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await fs.mkdir(LOCK_DIR);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      // Windows answers EPERM/EACCES/EBUSY (not EEXIST) while the previous lock is still being deleted.
      if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(code)) throw err;
      const stat = await fs.stat(LOCK_DIR).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
        await fs.rm(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > deadline) throw new AlertsStorageError("سرور مشغول ذخیره هشدارهاست؛ چند ثانیه بعد دوباره امتحان کنید.");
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
  private mutate<T>(fn: Change<T>): Promise<T> {
    const run = this.chain.then(async () => {
      if (USE_REDIS) return redisMutate(fn);
      const file = await storageFile();
      if (!file) throw noStorageError();
      return withFileLock(file, async () => {
        const d = await readFile(file);
        const { result, changed } = fn(d);
        if (changed) {
          d.version += 1;
          await writeFile(file, d);
        }
        return result;
      });
    });
    this.chain = run.catch(() => {});
    return run;
  }

  /** @param minVersion the version the caller already shows; a cached older copy is never returned. */
  async snapshot(minVersion = 0): Promise<StoreData> {
    if (USE_REDIS) {
      if (redisCache && Date.now() - redisCache.at < REDIS_CACHE_MS && redisCache.data.version >= minVersion) return redisCache.data;
      const { data } = await redisRead();
      redisCache = { at: Date.now(), data };
      return data;
    }
    return readFile((await storageFile()) ?? PRIMARY_FILE);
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
    const d = await this.snapshot(Number.MAX_SAFE_INTEGER);
    return d.alerts.find((a) => a.id === id);
  }
}

// One store per server process (survives hot reloads in `next dev`).
const g = globalThis as unknown as { __alertsStoreV3?: AlertsStore };
export const alertsStore = g.__alertsStoreV3 ?? (g.__alertsStoreV3 = new AlertsStore());
