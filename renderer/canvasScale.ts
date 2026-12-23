/**
 * MathbookLM: how many pixels the canvas has for each CSS pixel. It is the
 * screen's own number, until this device has shown that it can't keep up with
 * a pen at that sharpness. Then it is lowered, one step at a time.
 */
const STEPS = [1.5, 1.25, 1];
const KEY = "mb-canvas-scale";
/**
 * Longer than this on average is slow. Above 33.3: a device that saves its
 * battery shows 30 frames a second however little there is to draw.
 */
const SLOW_FRAME = 36;
const MIN_FRAMES = 8;
const STROKES = 10;
const SLOW_STROKES = 8;

const read = () => {
  try {
    const value = Number(localStorage.getItem(KEY));
    return STEPS.includes(value) ? value : Infinity;
  } catch {
    return Infinity;
  }
};

let most: number | null = null;
let strokes: boolean[] = [];

export const getCanvasScale = () =>
  Math.min(window.devicePixelRatio, (most ??= read()));

/** The times between the frames of one stroke. True when the scale is lower now. */
export const noteStroke = (frames: readonly number[]): boolean => {
  if (frames.length < MIN_FRAMES) {
    return false;
  }
  const average = frames.reduce((sum, ms) => sum + ms, 0) / frames.length;
  strokes = [...strokes, average > SLOW_FRAME].slice(-STROKES);
  if (strokes.filter(Boolean).length < SLOW_STROKES) {
    return false;
  }
  const next = STEPS.find((step) => step < getCanvasScale());
  strokes = [];
  if (!next) {
    return false;
  }
  most = next;
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    // for this visit only
  }
  return true;
};

/** For tests. */
export const forgetCanvasScale = () => {
  most = null;
  strokes = [];
};
