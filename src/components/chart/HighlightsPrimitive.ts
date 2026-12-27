import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

/** Frame around one or more neighbouring candles. */
export interface CandleHighlight {
  from: Time;
  to: Time;
  low: number;
  high: number;
  color: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

class HighlightsRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly boxes: Box[]) {}

  draw(target: CanvasRenderingTarget2D) {
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      for (const b of this.boxes) {
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, 3);
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = b.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
  }
}

/** Draws a frame around the candles of a reversal pattern. */
export class HighlightsPrimitive implements ISeriesPrimitive<Time> {
  private items: CandleHighlight[] = [];
  private params: SeriesAttachedParameter<Time> | null = null;
  private readonly views: IPrimitivePaneView[] = [{ zOrder: () => "bottom", renderer: () => this.build() }];

  attached(param: SeriesAttachedParameter<Time>) {
    this.params = param;
  }

  detached() {
    this.params = null;
  }

  setItems(items: CandleHighlight[]) {
    this.items = items;
    this.params?.requestUpdate();
  }

  private build(): IPrimitivePaneRenderer | null {
    if (!this.params) return null;
    const { chart, series } = this.params;
    const ts = chart.timeScale();
    const half = Math.max(3, ts.options().barSpacing / 2);
    const boxes: Box[] = [];
    for (const it of this.items) {
      const x1 = ts.timeToCoordinate(it.from);
      const x2 = ts.timeToCoordinate(it.to);
      const top = series.priceToCoordinate(it.high);
      const bottom = series.priceToCoordinate(it.low);
      if (x1 === null || x2 === null || top === null || bottom === null) continue;
      boxes.push({ x: x1 - half, y: top - 3, w: x2 - x1 + 2 * half, h: bottom - top + 6, color: it.color });
    }
    return new HighlightsRenderer(boxes);
  }

  paneViews() {
    return this.views;
  }

  updateAllViews() {}
}
