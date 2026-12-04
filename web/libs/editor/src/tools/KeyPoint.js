import { types } from "mobx-state-tree";

import BaseTool from "./Base";
import { stageSegmentLayout, tileAtSource, clampSource } from "../components/ImageView/segmentViewport";
import ToolMixin from "../mixins/Tool";
import { NodeViews } from "../components/Node/Node";
import { DrawingTool } from "../mixins/DrawingTool";

const _Tool = types
  .model("KeyPointTool", {
    default: types.optional(types.boolean, true),
    group: "segmentation",
    shortcut: "tool:key-point",
    smart: true,
  })
  .views(() => ({
    get tagTypes() {
      return {
        stateTypes: "keypointlabels",
        controlTagTypes: ["keypointlabels", "keypoint"],
      };
    },
    get viewTooltip() {
      return "Key Point";
    },
    get iconComponent() {
      return self.dynamic ? NodeViews.KeyPointRegionModel.altIcon : NodeViews.KeyPointRegionModel.icon;
    },
  }))
  .actions((self) => ({
    clickEv(ev, [x, y]) {
      if (!self.canStartDrawing()) return;
      if (!self.isAllowedInteraction(ev)) return;

      const c = self.control;

      if (c.type === "keypointlabels" && !c.isSelected) return;
      if (self.annotation.isReadOnly()) return;

      // Ignore clicks in the empty canvas margins rather than creating an
      // invisible point. Coordinates here are image-relative percentages.
      if (![x, y].every(Number.isFinite) || x < 0 || x > 100 || y < 0 || y > 100) return;
      const image = self.obj;
      const layout = stageSegmentLayout(image.stageRef);
      const tile = layout && tileAtSource(layout, { x: image.internalToCanvasX(x), y: image.internalToCanvasY(y) });
      if (layout && !tile) return;
      const snapped = self.control?.getSnappedPoint({ x, y }) ?? { x, y };
      if (![snapped.x, snapped.y].every(Number.isFinite)) return;
      let point = { x: Math.max(0, Math.min(100, snapped.x)), y: Math.max(0, Math.min(100, snapped.y)) };
      if (tile) {
        const bounded = clampSource(tile, { x: image.internalToCanvasX(point.x), y: image.internalToCanvasY(point.y) }, layout);
        point = { x: image.canvasToInternalX(bounded.x), y: image.canvasToInternalY(bounded.y) };
      }
      const keyPoint = self.createRegion({
        ...point,
        // strokeWidth is visual only, so it's in screen dimensions in config
        width: self.obj.canvasToInternalX(Number(c.strokewidth)),
        dynamic: self.dynamic,
        negative: self.dynamic && ev.altKey,
      });

      keyPoint.setDrawing(false);
      keyPoint.notifyDrawingFinished();
    },
  }));

const KeyPoint = types.compose(_Tool.name, ToolMixin, BaseTool, DrawingTool, _Tool);

export { KeyPoint };
