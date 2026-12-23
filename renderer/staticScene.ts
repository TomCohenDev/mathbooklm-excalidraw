import { FRAME_STYLE } from "../constants";
import { getElementAbsoluteCoords } from "../element";

import {
  elementOverlapsWithFrame,
  getTargetFrame,
  shouldApplyFrameClip,
} from "../frame";
import {
  isEmbeddableElement,
  isIframeLikeElement,
  isTextElement,
} from "../element/typeChecks";
import { renderElement } from "../renderer/renderElement";
import { createPlaceholderEmbeddableLabel } from "../element/embeddable";
import type { GridType } from "../constants";
import type { StaticCanvasAppState, Zoom } from "../types";
import type {
  ElementsMap,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from "../element/types";
import type {
  StaticCanvasRenderConfig,
  StaticSceneRenderConfig,
} from "../scene/types";
import {
  EXTERNAL_LINK_IMG,
  ELEMENT_LINK_IMG,
  getLinkHandleFromCoords,
} from "../components/hyperlink/helpers";
import { elementsToAdd } from "./inkLayer";
import { bootstrapCanvas, getNormalizedCanvasDimensions } from "./helpers";
import { throttleRAF } from "../utils";
import { getBoundTextElement } from "../element/textElement";
import { isElementLink } from "../element/elementLink";

type GridRenderParams = {
  context: CanvasRenderingContext2D;
  gridSize: number;
  gridStep: number;
  scrollX: number;
  scrollY: number;
  zoom: Zoom;
  width: number;
  height: number;
  gridColor: string;
  gridOpacity: number;
};

const applyGridPixelOffset = (
  context: CanvasRenderingContext2D,
  scrollX: number,
  scrollY: number,
  gridSize: number,
  zoom: Zoom,
) => {
  const offsetX = (scrollX % gridSize) - gridSize;
  const offsetY = (scrollY % gridSize) - gridSize;

  context.save();

  if (zoom.value === 1) {
    context.translate(offsetX % 1 ? 0 : 0.5, offsetY % 1 ? 0 : 0.5);
  }

  return { offsetX, offsetY };
};

const strokeGridSquare = ({
  context,
  gridSize,
  gridStep,
  scrollX,
  scrollY,
  zoom,
  width,
  height,
  gridColor,
}: GridRenderParams) => {
  const actualGridSize = gridSize * zoom.value;
  const spaceWidth = 1 / zoom.value;
  const { offsetX, offsetY } = applyGridPixelOffset(
    context,
    scrollX,
    scrollY,
    gridSize,
    zoom,
  );

  // vertical lines
  for (let x = offsetX; x < offsetX + width + gridSize * 2; x += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(x - scrollX) % (gridStep * gridSize) === 0;
    // don't render regular lines when zoomed out and they're barely visible
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const lineWidth = Math.min(1 / zoom.value, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = gridColor;
    context.moveTo(x, offsetY - gridSize);
    context.lineTo(x, Math.ceil(offsetY + height + gridSize * 2));
    context.stroke();
  }

  for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
    const isBold =
      gridStep > 1 && Math.round(y - scrollY) % (gridStep * gridSize) === 0;
    if (!isBold && actualGridSize < 10) {
      continue;
    }

    const lineWidth = Math.min(1 / zoom.value, isBold ? 4 : 1);
    context.lineWidth = lineWidth;
    const lineDash = [lineWidth * 3, spaceWidth + (lineWidth + spaceWidth)];

    context.beginPath();
    context.setLineDash(isBold ? [] : lineDash);
    context.strokeStyle = gridColor;
    context.moveTo(offsetX - gridSize, y);
    context.lineTo(Math.ceil(offsetX + width + gridSize * 2), y);
    context.stroke();
  }
  context.restore();
};

const strokeGridAxisLines = ({
  context,
  gridSize,
  scrollX,
  scrollY,
  zoom,
  width,
  height,
  gridColor,
  axis,
}: GridRenderParams & { axis: "both" | "vertical" | "horizontal" }) => {
  const actualGridSize = gridSize * zoom.value;
  if (actualGridSize < 10) {
    return;
  }

  const lineWidth = Math.min(1 / zoom.value, 1);
  const { offsetX, offsetY } = applyGridPixelOffset(
    context,
    scrollX,
    scrollY,
    gridSize,
    zoom,
  );

  context.lineWidth = lineWidth;
  context.setLineDash([]);
  context.strokeStyle = gridColor;

  if (axis !== "horizontal") {
    for (let x = offsetX; x < offsetX + width + gridSize * 2; x += gridSize) {
      context.beginPath();
      context.moveTo(x, offsetY - gridSize);
      context.lineTo(x, Math.ceil(offsetY + height + gridSize * 2));
      context.stroke();
    }
  }

  if (axis !== "vertical") {
    for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
      context.beginPath();
      context.moveTo(offsetX - gridSize, y);
      context.lineTo(Math.ceil(offsetX + width + gridSize * 2), y);
      context.stroke();
    }
  }

  context.restore();
};

const strokeGridDots = ({
  context,
  gridSize,
  scrollX,
  scrollY,
  zoom,
  width,
  height,
  gridColor,
}: GridRenderParams) => {
  const actualGridSize = gridSize * zoom.value;
  if (actualGridSize < 10) {
    return;
  }

  const dotRadius = Math.min(1 / zoom.value, 1.25);
  const { offsetX, offsetY } = applyGridPixelOffset(
    context,
    scrollX,
    scrollY,
    gridSize,
    zoom,
  );

  context.fillStyle = gridColor;

  for (let x = offsetX; x < offsetX + width + gridSize * 2; x += gridSize) {
    for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
      context.beginPath();
      context.arc(x, y, dotRadius, 0, Math.PI * 2);
      context.fill();
    }
  }

  context.restore();
};

const strokeGridIsometric = ({
  context,
  gridSize,
  scrollX,
  scrollY,
  zoom,
  width,
  height,
  gridColor,
}: GridRenderParams) => {
  const actualGridSize = gridSize * zoom.value;
  if (actualGridSize < 10) {
    return;
  }

  const lineWidth = Math.min(1 / zoom.value, 1);
  const { offsetX, offsetY } = applyGridPixelOffset(
    context,
    scrollX,
    scrollY,
    gridSize,
    zoom,
  );

  const span = width + height + gridSize * 4;
  const slope = 1 / Math.sqrt(3);

  context.lineWidth = lineWidth;
  context.setLineDash([]);
  context.strokeStyle = gridColor;

  for (let y = offsetY; y < offsetY + height + gridSize * 2; y += gridSize) {
    context.beginPath();
    context.moveTo(offsetX - gridSize, y);
    context.lineTo(Math.ceil(offsetX + width + gridSize * 2), y);
    context.stroke();
  }

  for (let i = -span; i < span; i += gridSize) {
    const xStart = offsetX - gridSize;
    const yStart = offsetY + i;
    context.beginPath();
    context.moveTo(xStart, yStart);
    context.lineTo(xStart + span, yStart + span * slope);
    context.stroke();
  }

  for (let i = -span; i < span; i += gridSize) {
    const xStart = offsetX - gridSize;
    const yStart = offsetY + i;
    context.beginPath();
    context.moveTo(xStart, yStart);
    context.lineTo(xStart + span, yStart - span * slope);
    context.stroke();
  }

  context.restore();
};

const strokeGridByType = (gridType: GridType, params: GridRenderParams) => {
  const { context, gridOpacity } = params;
  context.save();
  context.globalAlpha = gridOpacity / 100;
  switch (gridType) {
    case "dots":
      strokeGridDots({ ...params, gridSize: params.gridSize * 2.5 });
      break;
    case "boxes":
      strokeGridAxisLines({
        ...params,
        gridSize: params.gridSize * 2.5,
        axis: "both",
      });
      break;
    case "verticalLines":
      strokeGridAxisLines({
        ...params,
        gridSize: params.gridSize * 2.5,
        axis: "vertical",
      });
      break;
    case "horizontalLines":
      strokeGridAxisLines({
        ...params,
        gridSize: params.gridSize * 2.5,
        axis: "horizontal",
      });
      break;
    case "isometric":
      strokeGridIsometric({ ...params, gridSize: params.gridSize * 2.5 });
      break;
    case "square":
    default:
      strokeGridSquare(params);
  }
  context.restore();
};

const frameClip = (
  frame: ExcalidrawFrameLikeElement,
  context: CanvasRenderingContext2D,
  renderConfig: StaticCanvasRenderConfig,
  appState: StaticCanvasAppState,
) => {
  context.translate(frame.x + appState.scrollX, frame.y + appState.scrollY);
  context.beginPath();
  if (context.roundRect) {
    context.roundRect(
      0,
      0,
      frame.width,
      frame.height,
      FRAME_STYLE.radius / appState.zoom.value,
    );
  } else {
    context.rect(0, 0, frame.width, frame.height);
  }
  context.clip();
  context.translate(
    -(frame.x + appState.scrollX),
    -(frame.y + appState.scrollY),
  );
};

type LinkIconCanvas = HTMLCanvasElement & { zoom: number };

const linkIconCanvasCache: {
  regularLink: LinkIconCanvas | null;
  elementLink: LinkIconCanvas | null;
} = {
  regularLink: null,
  elementLink: null,
};

// MathbookLM: Markdown boxes (markdown-on-canvas-plan.md) and simulations
// (simulations-plan.md) use `.link` only as a validation-status/identity tag
// (see mathbooklm-website/src/canvas/markdownBox.ts, simulationElement.ts) —
// it's never a real, user-facing link, so the little "linked element" badge
// this function draws is never wanted for one.
const isMathbookMarkdownBoxLink = (link: string | null): boolean =>
  !!link && link.startsWith("mathbooklm://");

const renderLinkIcon = (
  element: NonDeletedExcalidrawElement,
  context: CanvasRenderingContext2D,
  appState: StaticCanvasAppState,
  elementsMap: ElementsMap,
) => {
  if (
    element.link &&
    !isMathbookMarkdownBoxLink(element.link) &&
    !appState.selectedElementIds[element.id]
  ) {
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
    const [x, y, width, height] = getLinkHandleFromCoords(
      [x1, y1, x2, y2],
      element.angle,
      appState,
    );
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    context.save();
    context.translate(appState.scrollX + centerX, appState.scrollY + centerY);
    context.rotate(element.angle);

    const canvasKey = isElementLink(element.link)
      ? "elementLink"
      : "regularLink";

    let linkCanvas = linkIconCanvasCache[canvasKey];

    if (!linkCanvas || linkCanvas.zoom !== appState.zoom.value) {
      linkCanvas = Object.assign(document.createElement("canvas"), {
        zoom: appState.zoom.value,
      });
      linkCanvas.width = width * window.devicePixelRatio * appState.zoom.value;
      linkCanvas.height =
        height * window.devicePixelRatio * appState.zoom.value;
      linkIconCanvasCache[canvasKey] = linkCanvas;

      const linkCanvasCacheContext = linkCanvas.getContext("2d")!;
      linkCanvasCacheContext.scale(
        window.devicePixelRatio * appState.zoom.value,
        window.devicePixelRatio * appState.zoom.value,
      );
      linkCanvasCacheContext.fillStyle = "#fff";
      linkCanvasCacheContext.fillRect(0, 0, width, height);

      if (canvasKey === "elementLink") {
        linkCanvasCacheContext.drawImage(ELEMENT_LINK_IMG, 0, 0, width, height);
      } else {
        linkCanvasCacheContext.drawImage(
          EXTERNAL_LINK_IMG,
          0,
          0,
          width,
          height,
        );
      }

      linkCanvasCacheContext.restore();
    }
    context.drawImage(linkCanvas, x - centerX, y - centerY, width, height);
    context.restore();
  }
};
const _renderStaticScene = ({
  canvas,
  rc,
  elementsMap,
  allElementsMap,
  visibleElements: allVisibleElements,
  scale,
  appState,
  renderConfig,
  page,
}: StaticSceneRenderConfig) => {
  if (canvas === null) {
    return;
  }

  const { renderGrid = true, isExporting } = renderConfig;

  const added = page
    ? elementsToAdd(canvas, page, allVisibleElements, elementsMap)
    : null;
  if (added && !added.length) {
    return;
  }
  const visibleElements = added ?? allVisibleElements;

  const [normalizedWidth, normalizedHeight] = getNormalizedCanvasDimensions(
    canvas,
    scale,
  );

  const context = added
    ? canvas.getContext("2d")!
    : bootstrapCanvas({
        canvas,
        scale,
        normalizedWidth,
        normalizedHeight,
        theme: appState.theme,
        isExporting,
        viewBackgroundColor: appState.viewBackgroundColor,
      });
  if (added) {
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  // Apply zoom
  context.scale(appState.zoom.value, appState.zoom.value);

  // Grid
  if (renderGrid && !added) {
    strokeGridByType(appState.gridType ?? "square", {
      context,
      gridSize: appState.gridSize,
      gridStep: appState.gridStep,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom,
      width: normalizedWidth / appState.zoom.value,
      height: normalizedHeight / appState.zoom.value,
      gridColor: appState.gridColor,
      gridOpacity: appState.gridOpacity,
    });
  }

  const groupsToBeAddedToFrame = new Set<string>();

  visibleElements.forEach((element) => {
    if (
      element.groupIds.length > 0 &&
      appState.frameToHighlight &&
      appState.selectedElementIds[element.id] &&
      (elementOverlapsWithFrame(
        element,
        appState.frameToHighlight,
        elementsMap,
      ) ||
        element.groupIds.find((groupId) => groupsToBeAddedToFrame.has(groupId)))
    ) {
      element.groupIds.forEach((groupId) =>
        groupsToBeAddedToFrame.add(groupId),
      );
    }
  });

  const inFrameGroupsMap = new Map<string, boolean>();

  // Paint visible elements
  visibleElements
    .filter((el) => !isIframeLikeElement(el))
    .forEach((element) => {
      try {
        const frameId = element.frameId || appState.frameToHighlight?.id;

        if (
          isTextElement(element) &&
          element.containerId &&
          elementsMap.has(element.containerId)
        ) {
          // will be rendered with the container
          return;
        }

        context.save();

        if (
          frameId &&
          appState.frameRendering.enabled &&
          appState.frameRendering.clip
        ) {
          const frame = getTargetFrame(element, elementsMap, appState);
          if (
            frame &&
            shouldApplyFrameClip(
              element,
              frame,
              appState,
              elementsMap,
              inFrameGroupsMap,
            )
          ) {
            frameClip(frame, context, renderConfig, appState);
          }
          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );
        } else {
          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );
        }

        const boundTextElement = getBoundTextElement(element, elementsMap);
        if (boundTextElement) {
          renderElement(
            boundTextElement,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );
        }

        context.restore();

        if (!isExporting) {
          renderLinkIcon(element, context, appState, elementsMap);
        }
      } catch (error: any) {
        console.error(
          error,
          element.id,
          element.x,
          element.y,
          element.width,
          element.height,
        );
      }
    });

  // render embeddables on top
  visibleElements
    .filter((el) => isIframeLikeElement(el))
    .forEach((element) => {
      try {
        const render = () => {
          renderElement(
            element,
            elementsMap,
            allElementsMap,
            rc,
            context,
            renderConfig,
            appState,
          );

          if (
            isIframeLikeElement(element) &&
            (isExporting ||
              (isEmbeddableElement(element) &&
                renderConfig.embedsValidationStatus.get(element.id) !==
                  true)) &&
            element.width &&
            element.height
          ) {
            const label = createPlaceholderEmbeddableLabel(element);
            renderElement(
              label,
              elementsMap,
              allElementsMap,
              rc,
              context,
              renderConfig,
              appState,
            );
          }
          if (!isExporting) {
            renderLinkIcon(element, context, appState, elementsMap);
          }
        };
        // - when exporting the whole canvas, we DO NOT apply clipping
        // - when we are exporting a particular frame, apply clipping
        //   if the containing frame is not selected, apply clipping
        const frameId = element.frameId || appState.frameToHighlight?.id;

        if (
          frameId &&
          appState.frameRendering.enabled &&
          appState.frameRendering.clip
        ) {
          context.save();

          const frame = getTargetFrame(element, elementsMap, appState);

          if (
            frame &&
            shouldApplyFrameClip(
              element,
              frame,
              appState,
              elementsMap,
              inFrameGroupsMap,
            )
          ) {
            frameClip(frame, context, renderConfig, appState);
          }
          render();
          context.restore();
        } else {
          render();
        }
      } catch (error: any) {
        console.error(error);
      }
    });

  // render pending nodes for flowcharts
  renderConfig.pendingFlowchartNodes?.forEach((element) => {
    try {
      renderElement(
        element,
        elementsMap,
        allElementsMap,
        rc,
        context,
        renderConfig,
        appState,
      );
    } catch (error) {
      console.error(error);
    }
  });
};

/** throttled to animation framerate */
export const renderStaticSceneThrottled = throttleRAF(
  (config: StaticSceneRenderConfig) => {
    _renderStaticScene(config);
  },
  { trailing: true },
);

/**
 * Static scene is the non-ui canvas where we render elements.
 */
export const renderStaticScene = (
  renderConfig: StaticSceneRenderConfig,
  throttle?: boolean,
) => {
  if (throttle) {
    renderStaticSceneThrottled(renderConfig);
    return;
  }

  _renderStaticScene(renderConfig);
};
