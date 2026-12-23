import {
  elementsToAdd,
  inkAreaFor,
  isStillEmpty,
  PenPath,
} from "../renderer/inkLayer";
import {
  forgetCanvasScale,
  getCanvasScale,
  noteStroke,
} from "../renderer/canvasScale";
import { API } from "./helpers/api";

const page = { width: 1280, height: 800 };

describe("inkAreaFor", () => {
  it("stays the same while the stroke fits", () => {
    const area = inkAreaFor([600, 400, 600, 400], null, page, 2);
    expect(area.width).toBe(320);
    expect(inkAreaFor([500, 350, 700, 450], area, page, 2)).toBe(area);
  });

  it("grows around a stroke that leaves it, inside of the page", () => {
    const first = inkAreaFor([10, 10, 10, 10], null, page, 2);
    expect([first.x, first.y]).toEqual([0, 0]);
    const next = inkAreaFor([10, 10, 900, 60], first, page, 2);
    expect(next.x).toBe(0);
    expect(next.x + next.width).toBeGreaterThan(900);
    expect(next.x + next.width).toBeLessThanOrEqual(1280);
    expect(next.height).toBeLessThan(800);
  });

  it("is on whole device pixels", () => {
    for (const scale of [1.5, 1.75, 2.625]) {
      const { x, y } = inkAreaFor([777, 333, 777, 333], null, page, scale);
      expect(Math.abs(x * scale - Math.round(x * scale))).toBeLessThan(1e-6);
      expect(Math.abs(y * scale - Math.round(y * scale))).toBeLessThan(1e-6);
    }
  });

  it("holds a stroke that goes off the page", () => {
    const area = inkAreaFor([-300, 700, 1600, 1200], null, page, 1);
    expect(area).toEqual({ x: 0, y: 480, width: 1280, height: 320 });
  });
});

describe("elementsToAdd", () => {
  const state = (epoch: number, more = {}) => ({
    epoch,
    scale: 2,
    appState: { scrollX: 0, ...more },
    renderConfig: {},
  });
  const map = new Map() as any;
  const stroke = (props = {}) =>
    API.createElement({ type: "freedraw", x: 10, y: 10, ...props });

  it("adds a finished stroke, and nothing when there is nothing new", () => {
    const canvas = document.createElement("canvas");
    const [a, b] = [stroke(), stroke()];
    expect(elementsToAdd(canvas, state(1), [a], map)).toBe(null);
    expect(elementsToAdd(canvas, state(1), [a], map)).toEqual([]);
    expect(elementsToAdd(canvas, state(1), [a, b], map)).toEqual([b]);
  });

  it("draws it all again after anything else", () => {
    const canvas = document.createElement("canvas");
    const [a, b] = [stroke(), stroke()];
    elementsToAdd(canvas, state(1), [a, b], map);
    expect(elementsToAdd(canvas, state(2), [a, b], map)).toBe(null);
    expect(elementsToAdd(canvas, state(2, { scrollX: 5 }), [a, b], map)).toBe(
      null,
    );
    expect(elementsToAdd(canvas, state(2, { scrollX: 5 }), [b], map)).toBe(
      null,
    );
    (b as any).versionNonce++;
    expect(elementsToAdd(canvas, state(2, { scrollX: 5 }), [b], map)).toBe(
      null,
    );
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(elementsToAdd(canvas, state(2, { scrollX: 5 }), [b], map)).toBe(
      null,
    );
  });

  it("draws it all again for what may belong under something", () => {
    const canvas = document.createElement("canvas");
    const box = API.createElement({ type: "rectangle" });
    elementsToAdd(canvas, state(1), [], map);
    expect(elementsToAdd(canvas, state(1), [box], map)).toBe(null);
    const framed = stroke({ frameId: "frame" });
    expect(elementsToAdd(canvas, state(1), [box, framed], map)).toBe(null);
  });
});

describe("isStillEmpty", () => {
  const state = (epoch: number, appState: object) => ({
    epoch,
    scale: 2,
    appState,
    renderConfig: {},
  });

  it("is so after a touch of the pen, and not after anything else", () => {
    const canvas = document.createElement("canvas");
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 0 }), 0)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 0 }), 0)).toBe(
      true,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 1 }), 0)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [1], x: 1 }), 0)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 1 }), 0)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 1 }), 1)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(1, { snapLines: [], x: 1 }), 0)).toBe(
      false,
    );
    expect(isStillEmpty(canvas, state(2, { snapLines: [], x: 1 }), 0)).toBe(
      false,
    );
  });
});

describe("PenPath", () => {
  const event = (at: number, all: number[] = []) =>
    ({
      pointerId: 1,
      timeStamp: at,
      getCoalescedEvents: () => all.map((t) => event(t)),
    } as unknown as PointerEvent);
  const send = (e: PointerEvent) => {
    const real = new Event("pointermove");
    Object.defineProperties(real, {
      pointerId: { value: 1 },
      timeStamp: { value: e.timeStamp },
      getCoalescedEvents: { value: e.getCoalescedEvents },
    });
    window.dispatchEvent(real);
  };
  const times = (events: PointerEvent[]) => events.map((e) => e.timeStamp);

  it("adds nothing on a fast device", () => {
    const path = new PenPath(1, 0);
    send(event(16, [4, 8, 12, 16]));
    expect(times(path.take(event(16)))).toEqual([16]);
    path.stop();
  });

  it("fills in the way of a slow frame", () => {
    const path = new PenPath(1, 0);
    send(event(50, [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]));
    send(event(100, [55, 60, 65, 70, 75, 80, 85, 90, 95, 100]));
    expect(times(path.take(event(100)))).toEqual([15, 30, 45, 60, 75, 90, 100]);
    path.stop();
    send(event(200, [150, 200]));
    expect(times(path.take(event(200)))).toEqual([200]);
  });
});

describe("canvas scale", () => {
  const fast = Array(20).fill(16.7);
  const slow = Array(20).fill(40);
  const ratio = window.devicePixelRatio;
  const write = (frames: number[], times: number) =>
    Array.from({ length: times }, () => noteStroke(frames)).some(Boolean);

  beforeEach(() => {
    localStorage.removeItem("mb-canvas-scale");
    forgetCanvasScale();
    Object.defineProperty(window, "devicePixelRatio", {
      value: 2.25,
      configurable: true,
    });
  });
  afterAll(() => {
    localStorage.removeItem("mb-canvas-scale");
    forgetCanvasScale();
    Object.defineProperty(window, "devicePixelRatio", {
      value: ratio,
      configurable: true,
    });
  });

  it("is the screen's while the device keeps up", () => {
    expect(write(fast, 50)).toBe(false);
    expect(write(slow, 5)).toBe(false);
    expect(write(fast, 10)).toBe(false);
    expect(write([40, 40, 40], 50)).toBe(false);
    expect(write(Array(20).fill(33.4), 50)).toBe(false);
    expect(getCanvasScale()).toBe(2.25);
  });

  it("goes down in steps on a slow device, and is kept", () => {
    expect(write(slow, 8)).toBe(true);
    expect(getCanvasScale()).toBe(1.5);
    expect(write(fast, 30)).toBe(false);
    forgetCanvasScale();
    expect(getCanvasScale()).toBe(1.5);
    write(slow, 40);
    expect(getCanvasScale()).toBe(1);
  });
});
