// Segment view state is display-only, expressed in normalized source coordinates.
// Never write it into a task, a region, or the annotation history.
export const defaultViewport = () => ({ zoom: 1, fx: 0.5, fy: 0.5 });
export const defaultSegmentView = () => ({ focused: null, overview: {}, focus: defaultViewport() });
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const memory = new Map();

export const memoryKey = (config, name) => config?.projectId == null ? null :
  JSON.stringify([config.projectId, name, config.units, config.reference_width,
    config.reference_height, config.segments]);
export const recallSegmentView = (key) => key ? memory.get(key) : undefined;
export const rememberSegmentView = (key, view) => {
  if (!key) return;
  memory.delete(key);
  memory.set(key, view);
  // Bound memory when a user opens many projects in a single SPA session.
  if (memory.size > 64) memory.delete(memory.keys().next().value);
};
export const forgetSegmentView = (key) => memory.delete(key);

export function sourceSegments(config, width, height, naturalWidth, naturalHeight) {
  if (!config?.enabled || !Array.isArray(config.segments) || ![width,height,naturalWidth,naturalHeight].every(v => Number.isFinite(v) && v > 1)) return [];
  const pixels = config.units === "pixels";
  if (pixels && (naturalWidth !== config.reference_width || naturalHeight !== config.reference_height)) return [];
  const w = pixels ? naturalWidth : 100;
  const h = pixels ? naturalHeight : 100;
  const result = [];
  for (const row of config.segments) {
    if (![row.x,row.y,row.width,row.height].every(Number.isFinite) || row.x < 0 || row.y < 0 ||
        row.width <= 0 || row.height <= 0 || row.x + row.width > w + 1e-8 || row.y + row.height > h + 1e-8) return [];
    result.push({ id: row.id, name: row.name, x: row.x / w * width, y: row.y / h * height,
      width: row.width / w * width, height: row.height / h * height });
  }
  return result;
}

export function fitRect(w, h, vw, vh) {
  const scale = Math.min(vw / w, vh / h);
  return { x: (vw-w*scale)/2, y: (vh-h*scale)/2, width: w*scale, height: h*scale, scale };
}

export function normalizeViewport(view = defaultViewport()) {
  const zoom = clamp(Number.isFinite(view.zoom) ? view.zoom : 1, 1, 64);
  const half = .5 / zoom;
  return { zoom, fx: clamp(Number.isFinite(view.fx) ? view.fx : .5, half, 1-half),
    fy: clamp(Number.isFinite(view.fy) ? view.fy : .5, half, 1-half) };
}

export function buildSegmentLayout(sources, width, height, vw, vh, view, localZoom) {
  if (!sources.length || ![width,height,vw,vh].every(v => Number.isFinite(v) && v > 1)) return null;
  const focused = sources.find(s => s.id === view.focused);
  if (!focused && !localZoom) return null;
  const fit = fitRect(width,height,vw,vh);
  const tiles = (focused ? [focused] : sources).map(source => {
    const dest = focused ? fitRect(source.width,source.height,vw,vh) :
      { x: fit.x + source.x*fit.scale, y: fit.y + source.y*fit.scale,
        width: source.width*fit.scale, height: source.height*fit.scale, scale: fit.scale };
    const viewport = normalizeViewport(focused ? view.focus : view.overview[source.id]);
    const scale = dest.scale * viewport.zoom;
    return { id: source.id, name: source.name, source, dest, viewport, scale, baseScale: fit.scale,
      tx: dest.x + dest.width/2 - (source.x + viewport.fx*source.width)*scale,
      ty: dest.y + dest.height/2 - (source.y + viewport.fy*source.height)*scale };
  });
  return { tiles, focused: focused?.id ?? null, width: vw, height: vh, sourceWidth: width, sourceHeight: height };
}

const contains = (rect, point) => point.x >= rect.x && point.y >= rect.y &&
  point.x < rect.x + rect.width && point.y < rect.y + rect.height;
const containsInclusive = (rect, point) => point.x >= rect.x && point.y >= rect.y &&
  point.x <= rect.x + rect.width && point.y <= rect.y + rect.height;
export const sourceAt = (sources, point) =>
  sources.find(s => contains(s,point)) ?? sources.find(s => containsInclusive(s,point));
export const tileAtScreen = (layout, point) => layout?.tiles.find(t => contains(t.dest,point)) ??
  layout?.tiles.find(t => containsInclusive(t.dest,point));
export const tileAtSource = (layout, point) => {
  const s = sourceAt(layout?.tiles.map(t => t.source) ?? [],point);
  return layout?.tiles.find(t => t.id === s?.id);
};
export const toSource = (tile, point) => ({ x: (point.x-tile.tx)/tile.scale, y: (point.y-tile.ty)/tile.scale });
export const toScreen = (tile, point) => ({ x: point.x*tile.scale+tile.tx, y: point.y*tile.scale+tile.ty });

// Keep centers in the original tile, including when dragged against a shared seam.
export function clampSource(tile, point, layout) {
  const s = tile.source;
  const right = s.x+s.width;
  const bottom = s.y+s.height;
  const epsilon = 1e-6;
  return { x: clamp(point.x,s.x,right < layout.sourceWidth-epsilon ? right-epsilon : right),
    y: clamp(point.y,s.y,bottom < layout.sourceHeight-epsilon ? bottom-epsilon : bottom) };
}

export function zoomViewport(tile, point, factor) {
  const prev = tile.viewport;
  const zoom = clamp(prev.zoom*factor,1,64);
  const x = (point.x-tile.dest.x)/tile.dest.width-.5;
  const y = (point.y-tile.dest.y)/tile.dest.height-.5;
  return normalizeViewport({ zoom, fx: prev.fx+x/prev.zoom-x/zoom, fy: prev.fy+y/prev.zoom-y/zoom });
}
export function panViewport(tile, dx, dy) {
  const prev = tile.viewport;
  return normalizeViewport({ zoom: prev.zoom, fx: prev.fx-dx/(tile.dest.width*prev.zoom),
    fy: prev.fy-dy/(tile.dest.height*prev.zoom) });
}
export const updateViewport = (view, tile, viewport) => view.focused === tile.id ?
  { ...view, focus: viewport } : { ...view, overview: { ...view.overview, [tile.id]: viewport } };

export function toggleSegmentFocus(view, id) {
  return view.focused === id || id == null ?
    { ...view, focused: null, focus: defaultViewport() } :
    { ...view, focused: id, focus: defaultViewport() };
}

export function regionAnchor(region) {
  if (region.type === "keypointregion") return { x: region.canvasX, y: region.canvasY };
  const b = region.bboxCoordsCanvas;
  if (b) return { x: (b.left+b.right)/2, y: (b.top+b.bottom)/2 };
  return { x: region.canvasX, y: region.canvasY };
}

// Read the current display mapping off the one canonical stage. The stage's
// original coordinate transform is still used when segmented mode is off.
export const stageSegmentLayout = (stage) => stage?.getAttr?.("segmentViewportLayout") ?? null;
