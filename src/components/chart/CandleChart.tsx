"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { AnalysisResult } from "@/lib/analysis/types";
import { priceDecimals } from "@/lib/format";
import type { Candle } from "@/lib/types";
import { ZonesPrimitive, type ChartZone } from "./ZonesPrimitive";

const UP = "#10b981";
const DOWN = "#f43f5e";
const UP_FORMING = "rgba(16, 185, 129, 0.45)";
const DOWN_FORMING = "rgba(244, 63, 94, 0.45)";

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

function toVolume(c: Candle, forming: boolean): HistogramData<Time> {
  const up = c.close >= c.open;
  const alpha = forming ? 0.25 : 0.45;
  return {
    time: toChartTime(c.time),
    value: c.volume,
    color: up ? `rgba(16,185,129,${alpha})` : `rgba(244,63,94,${alpha})`,
  };
}

export interface CandleChartProps {
  closed: Candle[];
  forming: Candle | null;
  analysis: AnalysisResult | null;
  tickSize: number;
  /** Changes to this key reset the viewport (symbol / timeframe switch). */
  resetKey: string;
}

export function CandleChart({ closed, forming, analysis, tickSize, resetKey }: CandleChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const trendRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const zonesRef = useRef<ZonesPrimitive | null>(null);
  const loadedKeyRef = useRef<string>("");
  const lastCountRef = useRef(0);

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
      },
      grid: {
        vertLines: { color: "rgba(148, 163, 184, 0.06)" },
        horzLines: { color: "rgba(148, 163, 184, 0.06)" },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "rgba(148, 163, 184, 0.15)", scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: {
        borderColor: "rgba(148, 163, 184, 0.15)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
      },
      handleScroll: true, // drag / wheel to pan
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
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: "volume",
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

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
    const markers = createSeriesMarkers(candles, []);

    chartRef.current = chart;
    candleRef.current = candles;
    volumeRef.current = volume;
    trendRef.current = trend;
    zonesRef.current = zones;
    markersRef.current = markers;

    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      trendRef.current = null;
      zonesRef.current = null;
      markersRef.current = null;
      loadedKeyRef.current = "";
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

  // Candles + volume. Full reload on new history; cheap `update` for live ticks.
  useEffect(() => {
    const cs = candleRef.current;
    const vs = volumeRef.current;
    if (!cs || !vs) return;
    if (closed.length === 0) {
      cs.setData([]);
      vs.setData([]);
      loadedKeyRef.current = "";
      lastCountRef.current = 0;
      return;
    }

    const fullReload = loadedKeyRef.current !== resetKey || Math.abs(closed.length - lastCountRef.current) > 1;
    if (fullReload) {
      const data = closed.map((c) => toCandle(c, false));
      const vol = closed.map((c) => toVolume(c, false));
      if (forming) {
        data.push(toCandle(forming, true));
        vol.push(toVolume(forming, true));
      }
      cs.setData(data);
      vs.setData(vol);
      if (loadedKeyRef.current !== resetKey) {
        chartRef.current?.timeScale().setVisibleLogicalRange({
          from: Math.max(0, data.length - 150),
          to: data.length + 8,
        });
      }
      loadedKeyRef.current = resetKey;
    } else {
      // A candle just closed: repaint it with solid colours.
      if (closed.length === lastCountRef.current + 1) {
        const justClosed = closed[closed.length - 1];
        cs.update(toCandle(justClosed, false));
        vs.update(toVolume(justClosed, false));
      }
      if (forming) {
        cs.update(toCandle(forming, true));
        vs.update(toVolume(forming, true));
      }
    }
    lastCountRef.current = closed.length;
  }, [closed, forming, resetKey]);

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

    const line = analysis.trend.trendLine;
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
        label: `R${i + 1} · ${z.swingCount + z.touches} برخورد`,
      })),
      ...analysis.levels.supports.map((z, i) => ({
        id: z.id,
        kind: "support" as const,
        low: z.low,
        high: z.high,
        startTime: toChartTime(z.startTime),
        label: `S${i + 1} · ${z.swingCount + z.touches} برخورد`,
      })),
    ];
    zones.setZones(chartZones);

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
    markers.setMarkers(swingMarkers);
  }, [analysis]);

  return <div ref={containerRef} className="h-full w-full" dir="ltr" />;
}
