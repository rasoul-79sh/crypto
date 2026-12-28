import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

/** Gain (green) and loss (red) area of one trade, from its entry to the right edge. */
export interface PlanBox {
  from: Time;
  entry: number;
  stop: number;
  target: number;
}

class PlanRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly boxes: { x: number; entry: number; stop: number; target: number }[]) {}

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
    });
  }
}

export class PlanPrimitive implements ISeriesPrimitive<Time> {
  private boxes: PlanBox[] = [];
  private params: SeriesAttachedParameter<Time> | null = null;
  private readonly views: IPrimitivePaneView[] = [{ zOrder: () => "bottom", renderer: () => this.build() }];

  attached(param: SeriesAttachedParameter<Time>) {
    this.params = param;
  }

  detached() {
    this.params = null;
  }

  setBoxes(boxes: PlanBox[]) {
    this.boxes = boxes;
    this.params?.requestUpdate();
  }

  /** Stop and target must be visible without scrolling the price scale. */
  autoscaleInfo() {
    if (this.boxes.length === 0) return null;
    // A short has its target below and its stop above, so both count on both sides.
    const edges = this.boxes.flatMap((b) => [b.stop, b.target]);
    return { priceRange: { minValue: Math.min(...edges), maxValue: Math.max(...edges) } };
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
    return new PlanRenderer(out);
  }

  paneViews() {
    return this.views;
  }

  updateAllViews() {}
}
