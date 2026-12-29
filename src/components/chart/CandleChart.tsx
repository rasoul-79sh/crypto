"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { PATTERN_SHORT, type ReversalSignal } from "@/lib/analysis/reversals";
import type { AnalysisResult, PriceZone, TrendLine } from "@/lib/analysis/types";
import { priceDecimals } from "@/lib/format";
import type { Candle } from "@/lib/types";
import { HighlightsPrimitive } from "./HighlightsPrimitive";
import { PlanPrimitive, type EntryArea } from "./PlanPrimitive";
import { ZonesPrimitive, type ChartZone } from "./ZonesPrimitive";

const UP = "#10b981";
const DOWN = "#f43f5e";
const UP_FORMING = "rgba(16, 185, 129, 0.45)";
const DOWN_FORMING = "rgba(244, 63, 94, 0.45)";

/** Reversal candles have their own colours, apart from the green / red of the candles. */
const REVERSAL_COLOR = { up: "#38bdf8", down: "#e879f9", pending: "#fbbf24", failed: "#94a3b8" };
const reversalColor = (r: ReversalSignal) =>
  r.status === "worked" ? REVERSAL_COLOR[r.direction] : r.status === "pending" ? REVERSAL_COLOR.pending : REVERSAL_COLOR.failed;
const NO_REVERSALS: ReversalSignal[] = [];

/** Shift UTC timestamps so the time axis shows the viewer's local time. */
const tzOffsetSec = () => -new Date().getTimezoneOffset() * 60;
const toChartTime = (ms: number) => (Math.floor(ms / 1000) + tzOffsetSec()) as UTCTimestamp;

function toCandle(c: Candle, forming: boolean): CandlestickData<Time> {
  const up = c.close >= c.open;
  const base = { time: toChartTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
  if (!forming) return base;
  const color = up ? UP_FORMING : DOWN_FORMING;
  return { ...base, color, wickColor: color, borderColor: up ? UP : DOWN };
}

/** e.g. "R1 · 78 · 4h ⇄": rank, score, confirming higher timeframes, role change. */
const zoneLabel = (side: "R" | "S", i: number, z: PriceZone) =>
  [`${side}${i + 1}`, z.strength, ...(z.timeframes.length ? [z.timeframes.join("+")] : [])].join(" · ") + (z.flipped ? " ⇄" : "");

/** Trade levels on the chart: a labelled line each, plus a gain / loss area per trade. */
export interface ChartPlan {
  lines: { price: number; title: string; tone: "entry" | "stop" | "target" | "wait" }[];
  /** `from` = open time (ms) of the candle the trade starts on. */
  boxes: { from: number; entry: number; stop: number; target: number }[];
  /** Areas in which to enter, highlighted over the whole width. */
  zones?: EntryArea[];
}
const NO_PLAN: ChartPlan = { lines: [], boxes: [] };
const PLAN_COLOR = { entry: "#e2e8f0", stop: DOWN, target: UP, wait: "#38bdf8" };

/** Closed values plus the value of the forming candle. `values[i]` belongs to `closed[i]`. */
export interface IndicatorLine {
  values: number[];
  live: number | null;
}

const EMA_COLOR = "#fbbf24";
const RSI_COLOR = "#a78bfa";

function toLine(closed: Candle[], values: number[]): LineData<Time>[] {
  const out: LineData<Time>[] = [];
  const n = Math.min(closed.length, values.length);
  for (let i = 0; i < n; i++) if (Number.isFinite(values[i])) out.push({ time: toChartTime(closed[i].time), value: values[i] });
  return out;
}

function showLive(series: ISeriesApi<"Line"> | null, forming: Candle | null, live: number | null | undefined) {
  if (series && forming && live != null && Number.isFinite(live)) series.update({ time: toChartTime(forming.time), value: live });
}

export interface CandleChartProps {
  closed: Candle[];
  forming: Candle | null;
  analysis: AnalysisResult | null;
  tickSize: number;
  /** Changes to this key reset the viewport (symbol / timeframe switch). */
  resetKey: string;
  /** null = hidden. */
  ema: IndicatorLine | null;
  /** null = hidden (its pane is removed). */
  rsi: IndicatorLine | null;
  rsiPeriod: number;
  showZones: boolean;
  /** Trend lines to draw instead of the one of the analysis; null = draw that one. */
  trendLines?: TrendLine[] | null;
  /** Reversal candles to mark; empty = none. */
  reversals?: ReversalSignal[];
  /** Scrolls to this candle (open time) whenever the object changes. */
  focus?: { time: number } | null;
  plan?: ChartPlan;
}

export function CandleChart({ closed, forming, analysis, tickSize, resetKey, ema, rsi, rsiPeriod, showZones, trendLines = null, reversals = NO_REVERSALS, focus = null, plan = NO_PLAN }: CandleChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const trendRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const zonesRef = useRef<ZonesPrimitive | null>(null);
  const highlightsRef = useRef<HighlightsPrimitive | null>(null);
  const planRef = useRef<PlanPrimitive | null>(null);
  const loadedKeyRef = useRef<string>("");
  const lastClosedRef = useRef<Candle[]>([]);
  const emaRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiRef = useRef<ISeriesApi<"Line"> | null>(null);

  // Create the chart once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#94a3b8",
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
        attributionLogo: false,
        panes: { separatorColor: "rgba(148, 163, 184, 0.2)", separatorHoverColor: "rgba(148, 163, 184, 0.3)" },
      },
      grid: {
        vertLines: { color: "rgba(148, 163, 184, 0.06)" },
        horzLines: { color: "rgba(148, 163, 184, 0.06)" },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "rgba(148, 163, 184, 0.15)", scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: {
        borderColor: "rgba(148, 163, 184, 0.15)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
      },
      // Drag / wheel to pan. A vertical swipe scrolls the page, otherwise a phone gets stuck on the chart.
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: true, // wheel / pinch to zoom
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
    });

    const trend = chart.addSeries(LineSeries, {
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
    });

    const zones = new ZonesPrimitive();
    candles.attachPrimitive(zones);
    const highlights = new HighlightsPrimitive();
    candles.attachPrimitive(highlights);
    const planBoxes = new PlanPrimitive();
    candles.attachPrimitive(planBoxes);
    const markers = createSeriesMarkers(candles, []);

    chartRef.current = chart;
    candleRef.current = candles;
    trendRef.current = trend;
    zonesRef.current = zones;
    highlightsRef.current = highlights;
    planRef.current = planBoxes;
    markersRef.current = markers;

    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      trendRef.current = null;
      zonesRef.current = null;
      highlightsRef.current = null;
      planRef.current = null;
      markersRef.current = null;
      emaRef.current = null;
      rsiRef.current = null;
      loadedKeyRef.current = "";
      lastClosedRef.current = [];
    };
  }, []);

  // Price precision follows the market tick size.
  useEffect(() => {
    const ref = closed[closed.length - 1]?.close ?? 1;
    const precision = priceDecimals(ref, tickSize);
    candleRef.current?.applyOptions({
      priceFormat: { type: "price", precision, minMove: tickSize > 0 ? tickSize : 10 ** -precision },
    });
    trendRef.current?.applyOptions({
      priceFormat: { type: "price", precision, minMove: tickSize > 0 ? tickSize : 10 ** -precision },
    });
  }, [tickSize, closed]);

  // Candles. Full reload on new history; cheap `update` for live ticks.
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs) return;
    if (closed.length === 0) {
      cs.setData([]);
      loadedKeyRef.current = "";
      lastClosedRef.current = [];
      return;
    }

    // Live ticks keep the same array; a closing candle appends exactly one to it.
    // Anything else (reload after a reconnect, corrected candle) repaints everything.
    const prev = lastClosedRef.current;
    const appended = closed.length === prev.length + 1 && closed[0] === prev[0] && closed[prev.length - 1] === prev[prev.length - 1];
    const fullReload = loadedKeyRef.current !== resetKey || (closed !== prev && !appended);
    if (fullReload) {
      const data = closed.map((c) => toCandle(c, false));
      if (forming) data.push(toCandle(forming, true));
      cs.setData(data);
      if (loadedKeyRef.current !== resetKey) {
        // Fewer candles on a narrow screen, so each one stays readable.
        const width = containerRef.current?.clientWidth ?? 1000;
        const count = Math.min(150, Math.max(55, Math.round(width / 6)));
        chartRef.current?.timeScale().setVisibleLogicalRange({
          from: Math.max(0, data.length - count),
          to: data.length + (width < 640 ? 4 : 8),
        });
      }
      loadedKeyRef.current = resetKey;
    } else {
      // A candle just closed: repaint it with solid colours.
      if (appended) {
        const justClosed = closed[closed.length - 1];
        cs.update(toCandle(justClosed, false));
      }
      if (forming) cs.update(toCandle(forming, true));
    }
    lastClosedRef.current = closed;
  }, [closed, forming, resetKey]);

  // EMA 200 on the price pane.
  const emaValues = ema?.values;
  const emaVisible = !!ema;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !emaVisible) return;
    const series = chart.addSeries(LineSeries, {
      color: EMA_COLOR,
      lineWidth: 2,
      title: "EMA 200",
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    emaRef.current = series;
    return () => {
      if (chartRef.current) chart.removeSeries(series);
      emaRef.current = null;
    };
  }, [emaVisible]);
  useEffect(() => {
    if (emaValues) emaRef.current?.setData(toLine(closed, emaValues));
  }, [closed, emaValues]);
  useEffect(() => showLive(emaRef.current, forming, ema?.live), [closed, emaValues, forming, ema?.live]);
  useEffect(() => {
    const precision = priceDecimals(closed[closed.length - 1]?.close ?? 1, tickSize);
    emaRef.current?.applyOptions({ priceFormat: { type: "price", precision, minMove: tickSize > 0 ? tickSize : 10 ** -precision } });
  }, [tickSize, closed, emaVisible]);

  // RSI in its own pane below the candles, with the 30 / 50 / 70 lines.
  const rsiValues = rsi?.values;
  const rsiVisible = !!rsi;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !rsiVisible) return;
    const series = chart.addSeries(
      LineSeries,
      {
        color: RSI_COLOR,
        lineWidth: 2,
        priceLineVisible: false,
        priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      },
      1,
    );
    for (const [price, color] of [
      [70, "rgba(244, 63, 94, 0.7)"],
      [50, "rgba(148, 163, 184, 0.45)"],
      [30, "rgba(16, 185, 129, 0.7)"],
    ] as const) {
      series.createPriceLine({ price, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
    }
    series.priceScale().applyOptions({ scaleMargins: { top: 0.05, bottom: 0.05 }, borderColor: "rgba(148, 163, 184, 0.15)" });
    const [main, pane] = chart.panes();
    main?.setStretchFactor(3.2);
    pane?.setStretchFactor(1);
    rsiRef.current = series;
    return () => {
      if (chartRef.current) chart.removeSeries(series); // the empty pane goes with it
      rsiRef.current = null;
    };
  }, [rsiVisible]);
  useEffect(() => {
    rsiRef.current?.applyOptions({ title: `RSI ${rsiPeriod}` });
  }, [rsiPeriod, rsiVisible]);
  useEffect(() => {
    if (rsiValues) rsiRef.current?.setData(toLine(closed, rsiValues));
  }, [closed, rsiValues]);
  useEffect(() => showLive(rsiRef.current, forming, rsi?.live), [closed, rsiValues, forming, rsi?.live]);

  // Trend lines given from outside (futures), one series each.
  const ownLines = trendLines !== null;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !trendLines) return;
    const series = trendLines.map((l) => {
      const now = l.extendedTo.price;
      const precision = priceDecimals(now, tickSize);
      const s = chart.addSeries(LineSeries, {
        color: l.direction === "up" ? UP : DOWN,
        lineWidth: 3,
        lineStyle: l.validated ? LineStyle.Solid : LineStyle.Dashed,
        title: l.direction === "up" ? "خط روند صعودی" : "خط روند نزولی",
        priceLineVisible: false,
        crosshairMarkerVisible: false,
        priceFormat: { type: "price", precision, minMove: tickSize > 0 ? tickSize : 10 ** -precision },
        // The end of the line is always inside the picture.
        autoscaleInfoProvider: () => ({ priceRange: { minValue: now, maxValue: now } }),
      });
      s.setData([l.from, l.to, l.extendedTo].map((p) => ({ time: toChartTime(p.time), value: p.price })).filter((p, i, arr) => i === 0 || p.time > arr[i - 1].time));
      return s;
    });
    return () => {
      if (chartRef.current) series.forEach((s) => chart.removeSeries(s));
    };
  }, [trendLines, tickSize]);

  // Analysis overlays: trend line, swing labels and S/R zones.
  useEffect(() => {
    const trend = trendRef.current;
    const zones = zonesRef.current;
    const markers = markersRef.current;
    if (!trend || !zones || !markers) return;

    if (!analysis) {
      trend.setData([]);
      zones.setZones([]);
      markers.setMarkers([]);
      return;
    }

    const line = ownLines ? null : analysis.trend.trendLine;
    if (line) {
      const color = line.direction === "up" ? UP : DOWN;
      trend.applyOptions({ color, lineStyle: line.validated ? LineStyle.Solid : LineStyle.Dashed });
      const pts = [line.from, line.to, line.extendedTo]
        .map((p) => ({ time: toChartTime(p.time), value: p.price }))
        .filter((p, i, arr) => i === 0 || p.time > arr[i - 1].time);
      trend.setData(pts);
    } else {
      trend.setData([]);
    }

    const chartZones: ChartZone[] = [
      ...analysis.levels.resistances.map((z, i) => ({
        id: z.id,
        kind: "resistance" as const,
        low: z.low,
        high: z.high,
        startTime: toChartTime(z.startTime),
        label: zoneLabel("R", i, z),
      })),
      ...analysis.levels.supports.map((z, i) => ({
        id: z.id,
        kind: "support" as const,
        low: z.low,
        high: z.high,
        startTime: toChartTime(z.startTime),
        label: zoneLabel("S", i, z),
      })),
    ];
    zones.setZones(showZones ? chartZones : []);

    const swingMarkers: SeriesMarker<Time>[] = analysis.trend.swings
      .filter((s) => s.label)
      .slice(-10)
      .map((s) => ({
        time: toChartTime(s.time),
        position: s.type === "high" ? "aboveBar" : "belowBar",
        color: s.label === "HH" || s.label === "HL" ? UP : s.label === "LH" || s.label === "LL" ? DOWN : "#94a3b8",
        shape: "circle",
        size: 0.6,
        text: s.label!,
      }));
    const reversalMarkers: SeriesMarker<Time>[] = reversals.map((r) => ({
      time: toChartTime(r.time),
      position: r.direction === "up" ? "belowBar" : "aboveBar",
      color: reversalColor(r),
      shape: r.direction === "up" ? "arrowUp" : "arrowDown",
      size: 1.2,
      text: PATTERN_SHORT[r.pattern],
    }));
    markers.setMarkers([...swingMarkers, ...reversalMarkers].sort((a, b) => (a.time as number) - (b.time as number)));
  }, [analysis, showZones, reversals, ownLines]);

  // Frames around the reversal candles.
  useEffect(() => {
    highlightsRef.current?.setItems(
      reversals.map((r) => ({
        from: toChartTime(r.startTime),
        to: toChartTime(r.time),
        low: r.low,
        high: r.high,
        color: reversalColor(r),
      })),
    );
  }, [reversals]);

  // Entry, stop and target of the signal and of the user's own buys.
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs) return;
    const lines = plan.lines.map((l) =>
      cs.createPriceLine({
        price: l.price,
        title: l.title,
        color: PLAN_COLOR[l.tone],
        lineWidth: 1,
        lineStyle: l.tone === "wait" ? LineStyle.Dotted : LineStyle.Dashed,
        axisLabelVisible: true,
      }),
    );
    planRef.current?.setBoxes(plan.boxes.map((b) => ({ ...b, from: toChartTime(b.from) })), plan.zones);
    return () => {
      if (candleRef.current) lines.forEach((l) => cs.removePriceLine(l));
    };
  }, [plan]);

  // Bring a chosen candle to the middle of the chart, keeping the zoom.
  useEffect(() => {
    const ts = chartRef.current?.timeScale();
    const range = ts?.getVisibleLogicalRange();
    const index = focus ? lastClosedRef.current.findIndex((c) => c.time === focus.time) : -1;
    if (!ts || !range || index < 0) return;
    const half = (range.to - range.from) / 2;
    ts.setVisibleLogicalRange({ from: index - half, to: index + half });
  }, [focus]);

  return <div ref={containerRef} className="h-full w-full" dir="ltr" />;
}
