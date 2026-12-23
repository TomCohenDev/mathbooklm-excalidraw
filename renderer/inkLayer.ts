/**
 * MathbookLM: writing by hand on slow devices. Painting pixels is most of the
 * work there, so a stroke that is being written gets a layer no bigger than it
 * needs, and a finished one is added to the page instead of drawing the page
 * again. How strokes look doesn't change: the same code draws them.
 */
import { getElementAbsoluteCoords, getElementBounds } from "../element";
import { isFreeDrawElement, isIframeLikeElement } from "../element/typeChecks";
import type {
  ExcalidrawFreeDrawElement,
  NonDeletedExcalidrawElement,
} from "../element/types";
import { getContainingFrame } from "../frame";
import { ShapeCache } from "../scene/ShapeCache";
import type {
  RenderableElementsMap,
  StaticCanvasRenderConfig,
} from "../scene/types";
import type { AppState } from "../types";
import { isShallowEqual } from "../utils";
import { drawElementOnCanvas, getRenderOpacity } from "./renderElement";
import type { RoughCanvas } from "roughjs/bin/canvas";

// ---------------------------------------------------------------- the layer

/** Part of the canvas, in its CSS pixels. */
export type InkArea = { x: number; y: number; width: number; height: number };

const AREA_SIZE = 320;
const AREA_GROWTH = 160;

const whole = (value: number, scale: number) =>
  Math.round(value * scale) / scale;

/**
 * Where the layer goes for a stroke with these bounds: the last area while the
 * stroke fits, else one around it with room to go on in every direction.
 */
export const inkAreaFor = (
  [x1, y1, x2, y2]: readonly [number, number, number, number],
  last: InkArea | null,
  page: { width: number; height: number },
  scale: number,
): InkArea => {
  // what is outside of the page isn't seen
  const left = Math.max(0, Math.min(x1, page.width));
  const top = Math.max(0, Math.min(y1, page.height));
  const right = Math.max(left, Math.min(x2, page.width));
  const bottom = Math.max(top, Math.min(y2, page.height));
  if (
    last &&
    left >= last.x &&
    top >= last.y &&
    right <= last.x + last.width &&
    bottom <= last.y + last.height
  ) {
    return last;
  }
  const along = (from: number, to: number, limit: number) => {
    const size = Math.min(
      limit,
      last
        ? Math.ceil((to - from) / AREA_GROWTH + 2) * AREA_GROWTH
        : Math.max(AREA_SIZE, to - from),
    );
    const start = Math.max(0, Math.min((from + to - size) / 2, limit - size));
    // on whole device pixels, or the browser would blur it
    return [whole(start, scale), Math.ceil(size * scale) / scale];
  };
  const [x, width] = along(left, right, page.width);
  const [y, height] = along(top, bottom, page.height);
  return { x, y, width, height };
};

export const renderInk = (
  canvas: HTMLCanvasElement,
  rc: RoughCanvas,
  element: ExcalidrawFreeDrawElement,
  last: InkArea | null,
  elementsMap: RenderableElementsMap,
  scale: number,
  appState: AppState,
  renderConfig: StaticCanvasRenderConfig,
): InkArea => {
  const zoom = appState.zoom.value;
  const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
  const pad = element.strokeWidth * 6 * zoom + 2;
  const area = inkAreaFor(
    [
      (x1 + appState.scrollX) * zoom - pad,
      (y1 + appState.scrollY) * zoom - pad,
      (x2 + appState.scrollX) * zoom + pad,
      (y2 + appState.scrollY) * zoom + pad,
    ],
    last,
    appState,
    scale,
  );
  const width = Math.round(area.width * scale);
  const height = Math.round(area.height * scale);
  // setting the size makes a new bitmap, even when it is the same
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${area.width}px`;
    canvas.style.height = `${area.height}px`;
  }
  if (area !== last) {
    canvas.style.left = `${area.x}px`;
    canvas.style.top = `${area.y}px`;
  }

  const context = canvas.getContext("2d")!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);
  context.setTransform(
    zoom * scale,
    0,
    0,
    zoom * scale,
    ((element.x + appState.scrollX) * zoom - area.x) * scale,
    ((element.y + appState.scrollY) * zoom - area.y) * scale,
  );
  context.globalAlpha = getRenderOpacity(
    element,
    getContainingFrame(element, elementsMap),
    renderConfig.elementsPendingErasure,
    null,
  );
  ShapeCache.generateElementShape(element, null);
  drawElementOnCanvas(element, rc, context, renderConfig, appState);
  context.globalAlpha = 1;
  return area;
};

// ----------------------------------------------------------------- the page

/** What a canvas shows, to tell what has to be drawn on it the next time. */
export type PageState = {
  /** Scene.getInkEpoch(): the same while only strokes were started or finished */
  epoch: number;
  scale: number;
  appState: object;
  renderConfig: object;
};

type Shown = PageState & {
  elements: readonly (readonly [NonDeletedExcalidrawElement, number])[];
};

const shown = new WeakMap<HTMLCanvasElement, Shown>();
const watched = new WeakSet<HTMLCanvasElement>();

/** The canvas was emptied: all of it has to be drawn. */
export const forgetPage = (canvas: HTMLCanvasElement) => {
  shown.delete(canvas);
};

/**
 * The elements to draw on top of what the canvas shows (often none), or null
 * when it all has to be drawn again.
 */
export const elementsToAdd = (
  canvas: HTMLCanvasElement,
  page: PageState,
  elements: readonly NonDeletedExcalidrawElement[],
  elementsMap: RenderableElementsMap,
): readonly NonDeletedExcalidrawElement[] | null => {
  const before = shown.get(canvas);
  shown.set(canvas, {
    ...page,
    elements: elements.map((el) => [el, el.versionNonce] as const),
  });
  if (!watched.has(canvas)) {
    watched.add(canvas);
    // The browser may drop a canvas to save memory.
    for (const type of ["contextlost", "contextrestored"]) {
      canvas.addEventListener(type, () => shown.delete(canvas));
    }
  }
  if (
    !before ||
    before.epoch !== page.epoch ||
    before.scale !== page.scale ||
    before.elements.length > elements.length ||
    !before.elements.every(
      ([el, nonce], i) => el === elements[i] && nonce === el.versionNonce,
    ) ||
    !isShallowEqual(before.appState as any, page.appState as any) ||
    !isShallowEqual(before.renderConfig as any, page.renderConfig as any)
  ) {
    return null;
  }
  const added = elements.slice(before.elements.length);
  if (!added.length) {
    return added;
  }
  // Embeds are drawn above everything else.
  const embeds = elements
    .filter((el) => isIframeLikeElement(el))
    .map((el) => getElementBounds(el, elementsMap));
  const simple = added.every((el) => {
    if (!isFreeDrawElement(el) || el.frameId || el.link) {
      return false;
    }
    const [x1, y1, x2, y2] = getElementBounds(el, elementsMap);
    const pad = el.strokeWidth * 6;
    return !embeds.some(
      ([ex1, ey1, ex2, ey2]) =>
        x1 - pad < ex2 && x2 + pad > ex1 && y1 - pad < ey2 && y2 + pad > ey1,
    );
  });
  return simple ? added : null;
};

const emptied = new WeakMap<HTMLCanvasElement, PageState>();
const isEmptyList = (value: unknown) =>
  value === null || (Array.isArray(value) && !value.length);
/** Every touch of the pen makes new empty lists. */
const sameList = (a: unknown, b: unknown) =>
  a === b || (isEmptyList(a) && isEmptyList(b));
const sameGroups = (a: object, b: object) =>
  a === b || (!Object.keys(a).length && !Object.keys(b).length);
const LISTS: Record<string, (a: any, b: any) => boolean> = {
  snapLines: sameList,
  suggestedBindings: sameList,
  searchMatches: sameList,
  selectedGroupIds: sameGroups,
};

/** The layer above the page (selections, handles, cursors) has only a stroke's start or end since it was drawn. */
export const isStillEmpty = (
  canvas: HTMLCanvasElement,
  page: PageState,
  selected: number,
): boolean => {
  const before = emptied.get(canvas);
  if (selected) {
    emptied.delete(canvas);
    return false;
  }
  emptied.set(canvas, page);
  return (
    !!before &&
    before.epoch === page.epoch &&
    before.scale === page.scale &&
    isShallowEqual(
      before.appState as Record<string, unknown>,
      page.appState as Record<string, unknown>,
      LISTS,
    )
  );
};

// ---------------------------------------------------------- slow frames

/** A frame longer than this has more of the pen's way in it than its end. */
const SLOW_FRAME = 25;
const STEP = 12;

/**
 * Where the pen was during a slow frame. The browser gives one place for each
 * frame, so on a slow device letters would get corners. On a fast one this
 * adds nothing.
 */
export class PenPath {
  private events: PointerEvent[] = [];
  private last: number;
  /** The times between the frames, for canvasScale.ts. */
  readonly frames: number[] = [];
  private frame = 0;
  private raf = 0;

  constructor(private pointerId: number, start: number) {
    this.last = start;
    window.addEventListener("pointermove", this.collect, true);
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.frame) {
      this.frames.push(now - this.frame);
    }
    this.frame = now;
    this.raf = requestAnimationFrame(this.tick);
  };

  private collect = (event: PointerEvent) => {
    if (event.pointerId === this.pointerId) {
      const all = event.getCoalescedEvents?.() ?? [];
      this.events.push(...(all.length ? all : [event]));
    }
  };

  /** From the last call up to `event`, which is the last one. */
  take(event: PointerEvent): PointerEvent[] {
    const way: PointerEvent[] = [];
    if (event.timeStamp - this.last > SLOW_FRAME) {
      for (const e of this.events) {
        if (
          e.timeStamp - this.last >= STEP &&
          event.timeStamp - e.timeStamp >= STEP / 2
        ) {
          way.push(e);
          this.last = e.timeStamp;
        }
      }
    }
    this.events = this.events.filter((e) => e.timeStamp > event.timeStamp);
    this.last = event.timeStamp;
    return [...way, event];
  }

  stop() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointermove", this.collect, true);
    this.events = [];
  }
}
