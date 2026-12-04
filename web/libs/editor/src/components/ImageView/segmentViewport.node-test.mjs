import test from "node:test";
import assert from "node:assert/strict";
import { sourceSegments, buildSegmentLayout, defaultSegmentView, zoomViewport, panViewport, toScreen, toSource,
  updateViewport, toggleSegmentFocus, tileAtScreen, tileAtSource, clampSource, memoryKey, rememberSegmentView,
  recallSegmentView } from "./segmentViewport.js";

const config = { enabled:true, units:"percent", projectId:1, segments: Array.from({length:4},(_,i)=>({
  id:String(i), name:"Cam "+i, x:i%2*50,y:Math.floor(i/2)*50,width:50,height:50 })) };
const sources = sourceSegments(config,800,400,3840,1920);
const build = (view,w=1000,h=600,local=true) => buildSegmentLayout(sources,800,400,w,h,view,local);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+" != "+b);
test("each tile is independently zoomed and cursor source position remains fixed",()=>{
  const view=defaultSegmentView(), l=build(view), tile=l.tiles[1];
  const p={x:tile.dest.x+tile.dest.width*.6,y:tile.dest.y+tile.dest.height*.7};
  const source=toSource(tile,p);
  const next=build(updateViewport(view,tile,zoomViewport(tile,p,2)));
  assert.deepEqual(next.tiles[0],l.tiles[0]);
  near(toScreen(next.tiles[1],source).x,p.x);
  near(toScreen(next.tiles[1],source).y,p.y);
});
test("focus fills available canvas without distortion and overview survives",()=>{
  const view=defaultSegmentView(), tile=build(view).tiles[2];
  const zoomed=updateViewport(view,tile,zoomViewport(tile,{x:tile.dest.x+tile.dest.width/2,y:tile.dest.y+tile.dest.height/2},3));
  const focus=toggleSegmentFocus(zoomed,"2");
  const l=build(focus,1000,600,false);
  assert.equal(l.tiles.length,1); assert.equal(l.tiles[0].viewport.zoom,1);
  assert.equal(l.tiles[0].dest.width,1000); assert.equal(l.tiles[0].dest.height,500);
  assert.deepEqual(build(toggleSegmentFocus(focus,"2")),build(zoomed));
});
test("pan is clamped and state survives resize and frame change",()=>{
  const view=defaultSegmentView(), tile=build(view).tiles[0];
  const zoomed=updateViewport(view,tile,zoomViewport(tile,{x:250,y:175},4));
  const z=build(zoomed).tiles[0];
  const moved=updateViewport(zoomed,z,panViewport(z,1e6,-1e6));
  const key=memoryKey(config,"img"); rememberSegmentView(key,moved);
  const newFrame=build(recallSegmentView(key),700,400);
  assert.equal(newFrame.tiles[0].viewport.zoom,4);
  near(newFrame.tiles[0].viewport.fx,.125); near(newFrame.tiles[0].viewport.fy,.875);
  assert.equal(newFrame.tiles[1].viewport.zoom,1);
});
test("round trip, seam ownership and pixel resolution mismatch",()=>{
  const l=build(defaultSegmentView());
  const tile=tileAtSource(l,{x:400,y:200});
  assert.equal(tile.id,"3");
  const p={x:500,y:300};
  assert.equal(tileAtScreen(l,toScreen(tile,p)).id,"3");
  const q=toSource(tile,toScreen(tile,p)); near(q.x,p.x);near(q.y,p.y);
  assert.ok(clampSource(l.tiles[0],{x:1000,y:1000},l).x<400);
  assert.deepEqual(sourceSegments({...config,units:"pixels",reference_width:1920,reference_height:1080},800,400,3840,1920),[]);
  assert.equal(build(defaultSegmentView(),1000,600,false),null);
});
