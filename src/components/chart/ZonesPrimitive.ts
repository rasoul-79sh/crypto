import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

export interface ChartZone {
  id: string;
  kind: "support" | "resistance";
  low: number;
  high: number;
  /** Chart time (seconds) where the zone begins; it extends to the right edge. */
  startTime: Time;
  label: string;
}

const COLORS = {
  support: { fill: "rgba(16, 185, 129, 0.16)", stroke: "rgba(16, 185, 129, 0.85)", text: "#34d399" },
  resistance: { fill: "rgba(244, 63, 94, 0.16)", stroke: "rgba(244, 63, 94, 0.85)", text: "#fb7185" },
};

interface DrawRect {
  x: number;
  yTop: number;
  yBottom: number;
  kind: ChartZone["kind"];
  label: string;
}

class ZonesRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly rects: DrawRect[]) {}

  draw(target: CanvasRenderingTarget2D) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      for (const r of this.rects) {
        const c = COLORS[r.kind];
        const x = Math.max(0, r.x);
        const width = mediaSize.width - x;
        if (width <= 0) continue;
        const top = Math.min(r.yTop, r.yBottom);
        const height = Math.max(2, Math.abs(r.yBottom - r.yTop));

        ctx.fillStyle = c.fill;
        ctx.fillRect(x, top, width, height);

        ctx.strokeStyle = c.stroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x, top + 0.5);
        ctx.lineTo(mediaSize.width, top + 0.5);
        ctx.moveTo(x, top + height - 0.5);
        ctx.lineTo(mediaSize.width, top + height - 0.5);
        ctx.stroke();

        // Left edge marks where the zone was born.
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x + 0.5, top);
        ctx.lineTo(x + 0.5, top + height);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = "600 11px ui-sans-serif, system-ui, sans-serif";
        ctx.fillStyle = c.text;
        ctx.textBaseline = "bottom";
        ctx.fillText(r.label, x + 6, top - 2 > 10 ? top - 2 : top + 12);
      }
    });
  }
}

class ZonesPaneView implements IPrimitivePaneView {
  constructor(private readonly source: ZonesPrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }

  renderer(): IPrimitivePaneRenderer | null {
    const p = this.source.params;
    if (!p) return null;
    const { chart, series } = p;
    const ts = chart.timeScale();
    const rects: DrawRect[] = [];
    for (const z of this.source.zones) {
      const yTop = series.priceToCoordinate(z.high);
      const yBottom = series.priceToCoordinate(z.low);
      if (yTop === null || yBottom === null) continue;
      let x: number | null = ts.timeToCoordinate(z.startTime);
      if (x === null) {
        // Start time is outside the loaded data: draw from the left edge.
        const range = ts.getVisibleRange();
        x = range && (z.startTime as number) > (range.to as number) ? null : 0;
      }
      if (x === null) continue;
      rects.push({ x, yTop, yBottom, kind: z.kind, label: z.label });
    }
    return new ZonesRenderer(rects);
  }
}

/**
 * Draws support (green) and resistance (red) zones as rectangles that start at
 * the zone's first pivot and extend to the right edge of the chart.
 */
export class ZonesPrimitive implements ISeriesPrimitive<Time> {
  zones: ChartZone[] = [];
  params: SeriesAttachedParameter<Time> | null = null;
  private readonly views = [new ZonesPaneView(this)];

  attached(param: SeriesAttachedParameter<Time>) {
    this.params = param;
  }

  detached() {
    this.params = null;
  }

  setZones(zones: ChartZone[]) {
    this.zones = zones;
    this.params?.requestUpdate();
  }

  /**
   * Keep the nearest zone of each side inside the price autoscale. Farther zones are
   * drawn when they fit, but they may not squash the candles.
   */
  autoscaleInfo() {
    const nearest = (["support", "resistance"] as const)
      .map((k) => this.zones.find((z) => z.kind === k)) // setZones gets each side sorted by distance
      .filter((z) => z !== undefined);
    if (nearest.length === 0) return null;
    return {
      priceRange: {
        minValue: Math.min(...nearest.map((z) => z.low)),
        maxValue: Math.max(...nearest.map((z) => z.high)),
      },
    };
  }

  paneViews() {
    return this.views;
  }

  updateAllViews() {}
}
