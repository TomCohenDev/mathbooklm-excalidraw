import React from "react";
import { Excalidraw } from "../index";
import { getCommonBounds } from "../element";
import { getTransformHandles } from "../element/transformHandles";
import { arrayToMap } from "../utils";
import { API } from "./helpers/api";
import { UI } from "./helpers/ui";
import { render } from "./test-utils";

const { h } = window;

/** middle of the element's rotation handle, on the screen */
const handleY = (id: string) => {
  const element = h.elements.find((el) => el.id === id)!;
  const [, y, , height] = getTransformHandles(
    element,
    h.state.zoom,
    arrayToMap(h.elements),
  ).rotation!;
  return y + height / 2;
};

describe("rotation handle", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  it("is on the lower side, whichever way up the element is", () => {
    for (const angle of [0, 0.4, 1.2, 2.5, Math.PI, 4, 6]) {
      const element = API.createElement({
        type: "rectangle",
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        angle: angle as any,
      });
      API.setElements([element]);
      expect(handleY(element.id)).toBeGreaterThan(150);
    }
  });

  it("turns the element with the pointer", () => {
    const element = UI.createElement("rectangle", {
      x: 100,
      y: 100,
      width: 100,
      height: 100,
    });
    // from below the centre to the left of it: a quarter turn clockwise
    const y = handleY(element.id) - 150;
    UI.rotate(element, [-y, -y]);
    expect(element.angle).toBeCloseTo(Math.PI / 2);
  });

  it("does not jump when an upside-down element is grabbed", () => {
    const element = API.createElement({
      type: "rectangle",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      angle: Math.PI as any,
    });
    API.setElements([element]);
    UI.rotate(element, [0, 5]);
    expect(h.elements[0].angle).toBeCloseTo(Math.PI);
  });

  it("does not jump when several elements are grabbed", () => {
    const a = UI.createElement("rectangle", { x: 0, y: 0, size: 50 });
    const b = UI.createElement("rectangle", { x: 100, y: 100, size: 50 });
    const before = getCommonBounds([a, b]);
    UI.rotate([a, b], [0, 5]);
    expect(Math.cos(a.angle)).toBeCloseTo(1);
    getCommonBounds([a.get(), b.get()]).forEach((v, i) =>
      expect(v).toBeCloseTo(before[i]),
    );
  });
});
