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
 * who opens the site sees the same alerts. Writes are serialised and written
 * atomically (temp file + rename) so the file is never half-written.
 */

interface StoreData {
  categories: AlertCategory[];
  alerts: PriceAlert[];
}

const FILE = process.env.ALERTS_FILE?.trim() || path.join(process.cwd(), "data", "alerts.json");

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

class AlertsStore {
  private data: StoreData | null = null;
  private loading: Promise<StoreData> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  /** Bumped on every change; clients use it to skip identical payloads. */
  version = Date.now();

  private async load(): Promise<StoreData> {
    if (this.data) return this.data;
    this.loading ??= (async () => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error("[alerts] could not read", FILE, err);
      }
      const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Partial<StoreData>;
      this.data = { categories: normaliseCategories(obj.categories), alerts: validateAlerts(obj.alerts) };
      return this.data;
    })();
    return this.loading;
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeChain = this.writeChain.then(async () => {
      await fs.mkdir(path.dirname(FILE), { recursive: true });
      const tmp = `${FILE}.${process.pid}.tmp`;
      await fs.writeFile(tmp, snapshot, "utf8");
      try {
        await fs.rename(tmp, FILE);
      } catch {
        // Windows can refuse a rename while another program (e.g. antivirus) holds the file.
        await fs.writeFile(FILE, snapshot, "utf8");
        await fs.rm(tmp, { force: true });
      }
    });
    return this.writeChain;
  }

  /** Runs a change on the data, saves it, and returns the change's result. */
  private async mutate<T>(fn: (d: StoreData) => T): Promise<T> {
    const d = await this.load();
    const result = fn(d);
    this.version = Date.now();
    await this.persist();
    return result;
  }

  async snapshot(): Promise<StoreData & { version: number }> {
    const d = await this.load();
    return { categories: d.categories, alerts: d.alerts, version: this.version };
  }

  add(alert: PriceAlert) {
    return this.mutate((d) => {
      d.alerts = [...d.alerts, alert];
      return alert;
    });
  }

  remove(id: string) {
    return this.mutate((d) => {
      const before = d.alerts.length;
      d.alerts = d.alerts.filter((a) => a.id !== id);
      return d.alerts.length !== before;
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
      return found;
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
      return changed;
    });
  }

  clearTriggered() {
    return this.mutate((d) => {
      d.alerts = d.alerts.filter((a) => a.triggeredAt == null);
    });
  }

  renameCategory(id: AlertCategoryId, name: string) {
    return this.mutate((d) => {
      d.categories = d.categories.map((c) => (c.id === id ? { ...c, name } : c));
      return d.categories;
    });
  }

  async find(id: string): Promise<PriceAlert | undefined> {
    const d = await this.load();
    return d.alerts.find((a) => a.id === id);
  }
}

// One store per server process (survives hot reloads in `next dev`).
const g = globalThis as unknown as { __alertsStore?: AlertsStore };
export const alertsStore = g.__alertsStore ?? (g.__alertsStore = new AlertsStore());
export const ALERTS_FILE_PATH = FILE;
