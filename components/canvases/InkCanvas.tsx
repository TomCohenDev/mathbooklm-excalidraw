import { useEffect, useRef } from "react";
import rough from "roughjs/bin/rough";
import type { RoughCanvas } from "roughjs/bin/canvas";
import { isFreeDrawElement } from "../../element/typeChecks";
import { renderInk, type InkArea } from "../../renderer/inkLayer";
import type {
  RenderableElementsMap,
  StaticCanvasRenderConfig,
} from "../../scene/types";
import type { AppState } from "../../types";

interface InkCanvasProps {
  appState: AppState;
  elementsMap: RenderableElementsMap;
  scale: number;
  renderConfig: StaticCanvasRenderConfig;
}

/** MathbookLM: the stroke that is being written. Stays between strokes: making a canvas is slow. */
const InkCanvas = (props: InkCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rcRef = useRef<RoughCanvas | null>(null);
  const shownRef = useRef<{ id: string; area: InkArea; view: string } | null>(
    null,
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const { appState, scale } = props;
    const element = appState.newElement;
    if (!element || !isFreeDrawElement(element)) {
      if (shownRef.current) {
        shownRef.current = null;
        canvas.style.display = "none";
      }
      return;
    }
    rcRef.current ??= rough.canvas(canvas);
    const view = [
      appState.width,
      appState.height,
      appState.zoom.value,
      appState.scrollX,
      appState.scrollY,
      scale,
    ].join();
    const last = shownRef.current;
    const area = renderInk(
      canvas,
      rcRef.current,
      element,
      last?.id === element.id && last.view === view ? last.area : null,
      props.elementsMap,
      scale,
      appState,
      props.renderConfig,
    );
    if (!last) {
      canvas.style.display = "";
    }
    shownRef.current = { id: element.id, area, view };
  });

  return (
    <canvas
      className="excalidraw__canvas ink"
      style={{ display: "none", pointerEvents: "none" }}
      ref={canvasRef}
    />
  );
};

export default InkCanvas;
