import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

/** Gain (green) and loss (red) area of one trade, from its entry to the right edge. */
export interface PlanBox {
  from: Time;
  entry: number;
  stop: number;
  target: number;
}

/** Price area in which the user should wait for an entry. */
export interface EntryArea {
  low: number;
  high: number;
  side: "long" | "short";
  text: string;
  /** Prices that should be visible together with the area. */
  show: number[];
}

/** Smallest drawn height, so that a narrow zone can still be seen. */
const MIN_AREA_PX = 10;

type AreaPx = { top: number; bottom: number; side: EntryArea["side"]; text: string };

/** Texts of the areas, drawn above the candles so they stay readable. */
class AreaLabels implements IPrimitivePaneRenderer {
  constructor(private readonly areas: AreaPx[]) {}

  draw(target: CanvasRenderingTarget2D) {
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      for (const a of this.areas) {
        // The label stands on the side price comes from.
        ctx.font = "bold 12px system-ui, sans-serif";
        ctx.direction = "rtl";
        ctx.textAlign = "left";
        const width = ctx.measureText(a.text).width + 16;
        const y = a.side === "long" ? a.top - 26 : a.bottom + 4;
        ctx.fillStyle = "rgba(251, 191, 36, 0.95)";
        ctx.fillRect(8, y, width, 22);
        ctx.fillStyle = "#1c1917";
        ctx.textBaseline = "middle";
        ctx.fillText(a.text, 16, y + 11);
      }
    });
  }
}

class PlanRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly boxes: { x: number; entry: number; stop: number; target: number }[],
    private readonly areas: AreaPx[],
  ) {}

  draw(target: CanvasRenderingTarget2D) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      for (const b of this.boxes) {
        const w = mediaSize.width - b.x;
        if (w <= 0) continue;
        ctx.fillStyle = "rgba(16, 185, 129, 0.13)";
        ctx.fillRect(b.x, b.target, w, b.entry - b.target);
        ctx.fillStyle = "rgba(244, 63, 94, 0.13)";
        ctx.fillRect(b.x, b.entry, w, b.stop - b.entry);
      }
      for (const a of this.areas) {
        const color = a.side === "long" ? "16, 185, 129" : "244, 63, 94";
        ctx.fillStyle = `rgba(${color}, 0.28)`;
        ctx.fillRect(0, a.top, mediaSize.width, a.bottom - a.top);
        ctx.strokeStyle = "rgb(251, 191, 36)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(1, a.top, mediaSize.width - 2, a.bottom - a.top);
        ctx.setLineDash([]);
      }
    });
  }
}

export class PlanPrimitive implements ISeriesPrimitive<Time> {
  private boxes: PlanBox[] = [];
  private areas: EntryArea[] = [];
  private params: SeriesAttachedParameter<Time> | null = null;
  private readonly views: IPrimitivePaneView[] = [
    { zOrder: () => "bottom", renderer: () => this.build() },
    { zOrder: () => "top", renderer: () => new AreaLabels(this.areasInPx()) },
  ];

  attached(param: SeriesAttachedParameter<Time>) {
    this.params = param;
  }

  detached() {
    this.params = null;
  }

  setBoxes(boxes: PlanBox[], areas: EntryArea[] = []) {
    this.boxes = boxes;
    this.areas = areas;
    this.params?.requestUpdate();
  }

  /** Stop and target must be visible without scrolling the price scale. */
  autoscaleInfo() {
    if (this.boxes.length + this.areas.length === 0) return null;
    // A short has its target below and its stop above, so both count on both sides.
    const edges = [...this.boxes.flatMap((b) => [b.stop, b.target]), ...this.areas.flatMap((a) => [a.low, a.high, ...a.show])];
    return { priceRange: { minValue: Math.min(...edges), maxValue: Math.max(...edges) } };
  }

  private areasInPx(): AreaPx[] {
    const series = this.params?.series;
    const out: AreaPx[] = [];
    for (const a of series ? this.areas : []) {
      const y1 = series!.priceToCoordinate(a.high);
      const y2 = series!.priceToCoordinate(a.low);
      if (y1 === null || y2 === null) continue;
      const extra = Math.max(0, MIN_AREA_PX - (y2 - y1)) / 2;
      out.push({ top: y1 - extra, bottom: y2 + extra, side: a.side, text: a.text });
    }
    return out;
  }

  private build(): IPrimitivePaneRenderer | null {
    if (!this.params) return null;
    const { chart, series } = this.params;
    const out = [];
    for (const b of this.boxes) {
      const entry = series.priceToCoordinate(b.entry);
      const stop = series.priceToCoordinate(b.stop);
      const target = series.priceToCoordinate(b.target);
      if (entry === null || stop === null || target === null) continue;
      out.push({ x: Math.max(0, chart.timeScale().timeToCoordinate(b.from) ?? 0), entry, stop, target });
    }
    return new PlanRenderer(out, this.areasInPx());
  }

  paneViews() {
    return this.views;
  }

  updateAllViews() {}
}
