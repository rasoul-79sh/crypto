"use client";

import { onWake } from "@/lib/wake";

/**
 * Browser-side WebSocket client for Toobit's PUBLIC market stream.
 * No credentials are involved: the public stream needs none.
 *
 * - One shared connection per browser tab.
 * - Ref-counted subscriptions; subscribe requests are batched.
 * - JSON heartbeat ({ ping }) and automatic reconnect with backoff,
 *   re-subscribing everything after a reconnect.
 */

export const TOOBIT_WS_URL =
  process.env.NEXT_PUBLIC_TOOBIT_WS_URL || "wss://stream.toobit.com/quote/ws/v1";

export type StreamStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

export interface RawKlinePush {
  t: number;
  s: string;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

export interface RawRealtimePush {
  t: number;
  s: string;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
  qv: string;
  m?: string; // 24h change ratio
}

export interface StreamMessage<T = unknown> {
  symbol: string;
  topic: string;
  params?: { klineType?: string; binary?: string | boolean; realtimeInterval?: string };
  data: T[];
  f?: boolean;
  sendTime?: number;
}

type Handler = (msg: StreamMessage) => void;

interface Sub {
  topic: string;
  symbol: string;
  handlers: Set<Handler>;
}

const PING_INTERVAL = 20_000;
const SILENCE_TIMEOUT = 60_000;
const CONNECT_TIMEOUT = 10_000;
const SUB_CHUNK = 20;

class ToobitStream {
  private ws: WebSocket | null = null;
  private readonly subs = new Map<string, Sub>();
  private readonly pendingSub = new Map<string, string[]>(); // topic -> symbols
  private readonly statusListeners = new Set<(s: StreamStatus) => void>();
  private status: StreamStatus = "idle";
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private flushScheduled = false;
  private attempts = 0;
  private lastMessageAt = 0;

  private key(topic: string, symbol: string) {
    return `${topic}|${symbol}`;
  }

  getStatus() {
    return this.status;
  }

  onStatus(listener: (s: StreamStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(s: StreamStatus) {
    this.status = s;
    this.statusListeners.forEach((l) => l(s));
  }

  subscribe(topic: string, symbol: string, handler: Handler): () => void {
    const k = this.key(topic, symbol);
    let sub = this.subs.get(k);
    if (!sub) {
      sub = { topic, symbol, handlers: new Set() };
      this.subs.set(k, sub);
      this.queueSub(topic, symbol);
    }
    sub.handlers.add(handler);
    this.ensureConnected();

    return () => {
      const s = this.subs.get(k);
      if (!s) return;
      s.handlers.delete(handler);
      if (s.handlers.size === 0) {
        this.subs.delete(k);
        this.send({ symbol, topic, event: "cancel", params: { binary: false } });
        if (this.subs.size === 0) this.scheduleIdleClose();
      }
    };
  }

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleIdleClose() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.subs.size === 0) this.close();
    }, 15_000);
  }

  private queueSub(topic: string, symbol: string) {
    const list = this.pendingSub.get(topic) ?? [];
    list.push(symbol);
    this.pendingSub.set(topic, list);
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      queueMicrotask(() => {
        this.flushScheduled = false;
        this.flush();
      });
    }
  }

  private flush() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return; // flushed on open
    for (const [topic, symbols] of this.pendingSub) {
      const live = symbols.filter((s) => this.subs.has(this.key(topic, s)));
      for (let i = 0; i < live.length; i += SUB_CHUNK) {
        this.send({
          symbol: live.slice(i, i + SUB_CHUNK).join(","),
          topic,
          event: "sub",
          params: { binary: false },
        });
      }
    }
    this.pendingSub.clear();
  }

  private send(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private ensureConnected() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (typeof window === "undefined") return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.reconnectTimer) return;
    this.connect();
  }

  private connect() {
    this.setStatus(this.attempts === 0 ? "connecting" : "reconnecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(TOOBIT_WS_URL);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    // A blocked address can hang for minutes without an error.
    const giveUp = setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) ws.close();
    }, CONNECT_TIMEOUT);

    ws.onopen = () => {
      clearTimeout(giveUp);
      this.attempts = 0;
      this.lastMessageAt = Date.now();
      this.setStatus("open");
      // (Re)subscribe everything we hold.
      this.pendingSub.clear();
      for (const sub of this.subs.values()) this.queueSub(sub.topic, sub.symbol);
      this.flush();
      this.startPing();
    };

    ws.onmessage = (ev) => {
      this.lastMessageAt = Date.now();
      if (typeof ev.data !== "string") return; // we always request binary:false
      let msg: unknown;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.dispatch(msg);
    };

    ws.onclose = () => {
      clearTimeout(giveUp);
      this.stopPing();
      if (this.ws === ws) this.ws = null;
      if (this.subs.size > 0) this.scheduleReconnect();
      else this.setStatus("closed");
    };

    ws.onerror = () => {
      // onclose follows; reconnect handled there.
    };
  }

  private dispatch(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const msg = raw as Partial<StreamMessage> & { pong?: number; code?: string; msg?: string };
    if (msg.pong !== undefined) return;
    if (!msg.topic || !msg.symbol || !Array.isArray(msg.data)) return;

    let topicKey = msg.topic;
    if (msg.topic === "kline") {
      const kt = msg.params?.klineType;
      if (!kt) return;
      topicKey = `kline_${kt}`;
    }
    const sub = this.subs.get(this.key(topicKey, msg.symbol));
    if (!sub) return;
    sub.handlers.forEach((h) => h(msg as StreamMessage));
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (Date.now() - this.lastMessageAt > SILENCE_TIMEOUT) {
        this.ws?.close();
        return;
      }
      this.send({ ping: Date.now() });
    }, PING_INTERVAL);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.attempts++;
    this.setStatus("reconnecting");
    const delay = Math.min(30_000, 1_000 * 2 ** Math.min(this.attempts - 1, 5));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.subs.size > 0) this.connect();
    }, delay);
  }

  /**
   * Called when the page comes back to the screen or the network returns. Phones cut the
   * connection in the background without telling the page, so do not wait for the timeout.
   */
  wake() {
    if (this.subs.size === 0) return;
    if (this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastMessageAt < PING_INTERVAL + 5_000) return;
    if (this.ws?.readyState === WebSocket.CONNECTING) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopPing();
    const old = this.ws;
    this.ws = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      old.close();
    }
    this.attempts = 1; // reported as "reconnecting", so charts reload the candles they missed
    this.connect();
  }

  private close() {
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.attempts = 0;
    this.setStatus("closed");
  }
}

let instance: ToobitStream | null = null;

export function getToobitStream(): ToobitStream {
  if (!instance) {
    const stream = new ToobitStream();
    instance = stream;
    onWake(() => stream.wake());
  }
  return instance;
}
