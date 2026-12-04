import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Stage, Layer, Group, Rect, Text, Image as KonvaImage, Transformer } from "react-konva";
import { observer } from "mobx-react";
import { getEnv } from "mobx-state-tree";
import Konva from "konva";
import Tree from "../../core/Tree";
import { ImageViewProvider } from "./ImageViewContext";
import { SkeletonRelationsLayer } from "./SkeletonRelationsLayer";
import { ReprojectionLayer } from "./ReprojectionLayer";
import { mapKonvaBrightness } from "../../utils/image";
import {
  defaultSegmentView, sourceSegments, buildSegmentLayout, tileAtScreen, sourceAt,
  regionAnchor, zoomViewport, panViewport, updateViewport, toggleSegmentFocus,
  memoryKey, recallSegmentView, rememberSegmentView, forgetSegmentView,
} from "./segmentViewport";

const Region = observer(({ region }) => Tree.renderItem(region, region.annotation, true));

const CameraImage = observer(({ item, image }) => {
  const ref = useRef(null);
  const brightness = mapKonvaBrightness(item.currentImageEntity.brightnessGrade);
  const contrast = item.currentImageEntity.contrastGrade - 100;
  useEffect(() => {
    const node = ref.current;
    if (!node || !image) return;
    node.clearCache();
    if (brightness !== 0 || contrast !== 0) {
      try {
        node.cache({ pixelRatio: 1 });
        node.filters([Konva.Filters.Brighten, Konva.Filters.Contrast]);
        node.brightness(brightness);
        node.contrast(contrast);
      } catch {
        node.clearCache();
        node.filters([]);
      }
    } else node.filters([]);
    node.getLayer()?.batchDraw();
  }, [image, brightness, contrast, item.stageWidth, item.stageHeight]);
  return <KonvaImage ref={ref} image={image} width={item.stageWidth} height={item.stageHeight} listening={false} />;
});

const BoxTransformer = observer(({ item, regions }) => {
  const ref = useRef(null);
  const selected = regions.filter(r => r.inSelection);
  const box = selected.length === 1 && item.selectedRegions.length === 1 &&
    selected[0].type === "rectangleregion" && selected[0].supportsTransform ? selected[0] : null;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const shape = box?.shapeRef;
    node.nodes(shape && shape.getStage() === node.getStage() ? [shape] : []);
    node.getLayer()?.batchDraw();
  });
  return <Transformer ref={ref} rotateEnabled={!!box?.canRotate} flipEnabled={false} anchorSize={8} keepRatio={false}
    boundBoxFunc={(oldBox, next) => next.width < 2 || next.height < 2 ? oldBox : next} />;
});

const CameraTile = observer(({ item, tile, sources, image }) => {
  const belongs = r => sourceAt(sources, regionAnchor(r))?.id === tile.id;
  const regions = item.regs.filter(belongs).sort((a,b) => Number(a.highlighted || a.selected) - Number(b.highlighted || b.selected));
  const suggested = item.suggestions.filter(belongs);
  const points = regions.filter(r => r.type === "keypointregion");
  const boxes = regions.filter(r => r.type !== "keypointregion");
  const drawing = item.drawingRegion;
  const { dest, source, scale, tx, ty } = tile;
  return <Group clipX={dest.x} clipY={dest.y} clipWidth={dest.width} clipHeight={dest.height}>
    <Group x={tx} y={ty} scaleX={scale} scaleY={scale}
      clipX={source.x} clipY={source.y} clipWidth={source.width} clipHeight={source.height}>
      <CameraImage item={item} image={image} />
      <ImageViewProvider value={{ suggestion: false, segmentScale: scale }}>
        {boxes.map(r => <Region key={r.id} region={r} />)}
        <SkeletonRelationsLayer item={item} embedded />
        <ReprojectionLayer item={item} embedded segmentScale={scale} />
        <BoxTransformer item={item} regions={boxes} />
        {points.map(r => <Region key={r.id} region={r} />)}
        {drawing && belongs(drawing) && <Region key={drawing.id} region={drawing} />}
      </ImageViewProvider>
      <ImageViewProvider value={{ suggestion: true, segmentScale: scale }}>
        {suggested.map(r => <Region key={r.id} region={r} />)}
      </ImageViewProvider>
    </Group>
    <Rect {...dest} stroke="#526171" strokeWidth={1} listening={false} />
    <Text x={dest.x+8} y={dest.y+8} text={tile.name} fontSize={15} fontStyle="bold"
      fill="white" stroke="#111827" strokeWidth={2} fillAfterStrokeEnabled listening={false} />
  </Group>;
});

// The ordinary Stage stays available when local zoom is disabled or the geometry
// does not match the image. No cropped images or duplicate annotation models.
export const SegmentedStage = observer(({ item, fallback, handlers }) => {
  const config = getEnv(item.store).canvasSegments;
  const key = memoryKey(config, item.name);
  const [view, setView] = useState(() => config?.remember_zoom ? recallSegmentView(key) ?? defaultSegmentView() : defaultSegmentView());
  const current = useRef(view);
  const stage = useRef(null);
  const host = useRef(null);
  const gesture = useRef(null);
  const lastCtrlPress = useRef(null);
  const focusPress = useRef(false);
  const previousFrame = useRef(item.currentImage);
  const sources = sourceSegments(config,item.stageWidth,item.stageHeight,item.naturalWidth,item.naturalHeight);
  const supported = sources.length > 0 && !item.rotation;
  const layout = supported ? buildSegmentLayout(sources,item.stageWidth,item.stageHeight,item.containerWidth,item.containerHeight,view,config.local_zoom) : null;
  const change = next => {
    current.current = next;
    setView(next);
    if (config?.remember_zoom) rememberSegmentView(key,next);
  };
  useEffect(() => {
    change(config?.remember_zoom ? recallSegmentView(key) ?? defaultSegmentView() : defaultSegmentView());
    if (!config?.remember_zoom) forgetSegmentView(key);
  }, [key, config?.remember_zoom]);
  useLayoutEffect(() => {
    if (previousFrame.current !== item.currentImage) {
      previousFrame.current = item.currentImage;
      if (!config?.remember_zoom) change(defaultSegmentView());
    }
  }, [item.currentImage, config?.remember_zoom]);
  useLayoutEffect(() => {
    stage.current?.setAttr("segmentViewportLayout",layout);
    stage.current?.batchDraw();
  }, [layout]);

  // Reserve Ctrl+double-click on empty image space for camera focus.
  // Ctrl+click on an annotation must reach the native Konva selection handler.
  const point = e => {
    const element = stage.current?.container() ?? item.stageRef?.container();
    const rect = element?.getBoundingClientRect();
    return rect ? { x:e.clientX-rect.left, y:e.clientY-rect.top } : null;
  };
  const tileFor = e => {
    const p = point(e);
    return p && layout ? tileAtScreen(layout,p) : null;
  };
  const consume = e => { e.preventDefault(); e.stopPropagation(); };
  const panEvent = e => e.button === 1 || (e.button === 0 && (e.shiftKey ||
    item.getToolsManager().findSelectedTool()?.fullName === "ZoomPanTool"));
  const hitsAnnotation = e => {
    const activeStage = stage.current ?? item.stageRef;
    const p = point(e);
    // Images, skeletons and reprojection layers are non-listening; any
    // interactive hit belongs to an annotation or its selection handles.
    return !!(p && activeStage?.getIntersection(p));
  };
  const onDown = e => {
    focusPress.current = false;
    if (!supported || item.pendingImageIndex != null) return;
    if (e.button === 0 && (e.ctrlKey || e.metaKey)) {
      if (hitsAnnotation(e)) {
        lastCtrlPress.current = null;
        return;
      }
      focusPress.current = true;
      consume(e);
      const last = lastCtrlPress.current;
      const now = performance.now();
      if (last && now-last.time < 450 && Math.hypot(e.clientX-last.x,e.clientY-last.y)<8) {
        lastCtrlPress.current=null;
        onDouble(e);
      } else lastCtrlPress.current={time:now,x:e.clientX,y:e.clientY};
      return;
    }
    const tile = tileFor(e);
    if (layout && panEvent(e)) {
      consume(e);
      if (tile && config.local_pan) {
        gesture.current = { id:tile.id, x:e.clientX, y:e.clientY };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
    }
  };
  const onMove = e => {
    if (!gesture.current) return;
    consume(e);
    const g = gesture.current;
    const tile = layout?.tiles.find(t=>t.id===g.id);
    if (tile) change(updateViewport(current.current,tile,panViewport(tile,e.clientX-g.x,e.clientY-g.y)));
    g.x=e.clientX; g.y=e.clientY;
  };
  const onUp = e => {
    if (gesture.current) {
      consume(e);
      gesture.current=null;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } else if (focusPress.current && e.button===0) consume(e);
  };
  const onDouble = e => {
    if (!supported || !(e.ctrlKey || e.metaKey) || e.button !== 0 || item.isDrawing || item.pendingImageIndex != null) return;
    consume(e);
    if (current.current.focused != null) { change(toggleSegmentFocus(current.current,null)); return; }
    const p = point(e);
    if (!p) return;
    let id = layout ? tileAtScreen(layout,p)?.id : null;
    if (!layout) {
      const [x,y] = item.fixZoomedCoords([p.x,p.y]);
      id = sourceAt(sources,{x,y})?.id;
    }
    if (id != null) change(toggleSegmentFocus(current.current,id));
  };
  useEffect(() => {
    const node=host.current;
    if (!node || !layout) return;
    const wheel=e=>{
      if (item.pendingImageIndex != null || item.isDrawing) return;
      const tile=tileFor(e);
      if (!tile) { if(e.ctrlKey||e.metaKey) consume(e); return; }
      if (e.ctrlKey || e.metaKey) {
        consume(e);
        const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?layout.height:1);
        const sign=item.store.settings.invertedZoom ? 1 : -1;
        change(updateViewport(current.current,tile,zoomViewport(tile,point(e),Math.exp(Math.max(-.3,Math.min(.3,sign*delta*.009))))));
      } else if (config.local_pan) {
        consume(e);
        change(updateViewport(current.current,tile,panViewport(tile,-e.deltaX,-e.deltaY)));
      } else consume(e);
    };
    node.addEventListener("wheel",wheel,{passive:false,capture:true});
    return ()=>node.removeEventListener("wheel",wheel,true);
  },[layout,config?.local_pan,item]);
  useEffect(()=>{
    const escape=e=>{
      if (e.key==="Escape" && current.current.focused!=null && !item.isDrawing &&
        !e.target?.closest?.("input,textarea,select,[contenteditable=true]")) {
        e.preventDefault(); e.stopImmediatePropagation(); change(toggleSegmentFocus(current.current,null));
      }
    };
    window.addEventListener("keydown",escape,true);
    return ()=>window.removeEventListener("keydown",escape,true);
  },[item,key]);
  // A new annotation owns a different ImageEntity even when it shows the
  // same task image. DOM refs are assigned after render, and image.complete
  // is not observable. Always resolve the current source independently.
  const imageEntity = item.currentImageEntity;
  const src = imageEntity?.currentSrc;
  const [loaded, setLoaded] = useState(null);
  const matches = (candidate) => {
    if (!src || !candidate?.complete || !candidate.naturalWidth) return false;
    try {
      return candidate.src === new URL(src, document.baseURI).href;
    } catch {
      return false;
    }
  };
  const domImage = matches(item.imageRef) ? item.imageRef : null;
  const decoded = matches(imageEntity?.decodedImage) ? imageEntity.decodedImage : null;
  const image = domImage ?? decoded ?? (loaded?.source === src && matches(loaded.image) ? loaded.image : null);

  useEffect(() => {
    if (!layout || !src || !imageEntity?.downloaded) return;
    if (domImage || decoded) {
      // Hold a source-keyed reference even if annotation replacement clears
      // the old DOM ref before the new image element has been mounted.
      setLoaded({ source: src, image: domImage ?? decoded });
      return;
    }
    let cancelled = false;
    const candidate = new window.Image();
    if (item.imageCrossOrigin) candidate.crossOrigin = item.imageCrossOrigin;
    const ready = () => {
      if (!cancelled && candidate.naturalWidth > 0) setLoaded({ source: src, image: candidate });
    };
    candidate.onload = ready;
    candidate.onerror = () => {
      if (!cancelled) console.warn("Segmented canvas could not load its current image");
    };
    candidate.src = src;
    if (candidate.complete) ready();
    return () => {
      cancelled = true;
      candidate.onload = null;
      candidate.onerror = null;
    };
    // Only restart loading for actual source changes, not for each zoom/pan.
  }, [!!layout, src, imageEntity, imageEntity?.downloaded, domImage, decoded, item.imageCrossOrigin]);
  const stageRef=useMemo(()=>node=>{stage.current=node;item.setStageRef(node);},[item]);
  if (!supported) return fallback;
  return <div ref={host} style={{position:"absolute",inset:0,touchAction:"none"}}
    onPointerDownCapture={onDown} onPointerMoveCapture={onMove} onPointerUpCapture={onUp}
    onPointerCancelCapture={()=>{gesture.current=null;focusPress.current=false;lastCtrlPress.current=null;}}
    onMouseDownCapture={e=>{if (focusPress.current && e.button===0 || layout&&panEvent(e)&&!((e.ctrlKey||e.metaKey)&&e.button===0)) consume(e);}}
    onMouseUpCapture={e=>{if (focusPress.current && e.button===0 || gesture.current) consume(e);}}
    onClickCapture={e=>{if (focusPress.current && e.button===0) consume(e);}}
    onDoubleClickCapture={e=>{if(focusPress.current && (e.ctrlKey||e.metaKey)) consume(e);}}>
    {layout ? <Stage ref={stageRef} width={layout.width} height={layout.height} style={{position:"absolute",inset:0,pointerEvents:item.pendingImageIndex!=null?"none":"auto"}}
      onMouseDown={e=>{const t=tileAtScreen(layout,e.currentTarget.getPointerPosition());if(!t)return;e.currentTarget.setAttr("segmentGestureTile",t.id);handlers.onMouseDown(e);}}
      onMouseMove={handlers.onMouseMove}
      onMouseUp={e=>{handlers.onMouseUp(e);e.currentTarget.setAttr("segmentGestureTile",null);}}
      onClick={handlers.onClick}>
      <Layer imageSmoothingEnabled={item.smoothingEnabled}>
        <Rect width={layout.width} height={layout.height} fill="#161c24" listening={false}/>
        {layout.tiles.map(tile=><CameraTile key={tile.id} item={item} tile={tile} sources={sources} image={image}/>)}
      </Layer>
    </Stage> : fallback}
  </div>;
});
