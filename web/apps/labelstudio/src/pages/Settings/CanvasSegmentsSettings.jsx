import { useEffect, useState } from "react";
import { useAPI } from "../../providers/ApiProvider";
import { useProject } from "../../providers/ProjectProvider";
import { cn } from "../../utils/bem";
import "./Skeleton3DSettings.scss";

const cls = (element) => cn("skeleton-3d-settings", element ? { elem: element } : {}).toClassName();
const keys = ["x", "y", "width", "height"];
const grid = (w, h, cameras = []) => Array.from({ length: 4 }, (_, i) => {
  const x = i % 2 ? Math.floor(w / 2) : 0;
  const y = i >= 2 ? Math.floor(h / 2) : 0;
  return { id: String(i), name: cameras.find(c => Number(c.slot) === i)?.name || "Camera " + (i + 1),
    x, y, width: i % 2 ? w - x : Math.floor(w / 2), height: i >= 2 ? h - y : Math.floor(h / 2) };
});
const defaults = () => ({ enabled: false, units: "percent", reference_width: 3840, reference_height: 2160,
  local_zoom: true, local_pan: true, remember_zoom: true, segments: grid(100, 100) });

export const CanvasSegmentsSettings = () => {
  const { project, fetchProject } = useProject();
  const api = useAPI();
  const [config, setConfig] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setConfig({ ...defaults(), ...project?.canvas_segments_config });
    setDirty(false); setError(""); setSaved(false);
  }, [project?.id, project?.canvas_segments_config]);
  const update = patch => { setConfig(old => ({ ...old, ...patch })); setDirty(true); setSaved(false); setError(""); };
  const change = (id, patch) => update({ segments: config.segments.map(s => s.id === id ? { ...s, ...patch } : s) });
  const w = config.units === "percent" ? 100 : Number(config.reference_width);
  const h = config.units === "percent" ? 100 : Number(config.reference_height);
  const units = next => {
    const rw = Number(config.reference_width), rh = Number(config.reference_height);
    if (!(rw > 0 && rh > 0)) { setError("Enter reference dimensions first."); return; }
    update({ units: next, segments: config.segments.map(s => {
      const row = { ...s };
      for (const [pos, size, total] of [["x","width",rw],["y","height",rh]]) {
        const cv = v => next === "pixels" ? Math.round(v * total / 100) : Number((v * 100 / total).toFixed(8));
        row[pos] = cv(Number(s[pos]));
        row[size] = Number((cv(Number(s[pos]) + Number(s[size])) - row[pos]).toFixed(8));
      }
      return row;
    }) });
  };
  const save = async e => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const body = { ...config, reference_width: Number(config.reference_width), reference_height: Number(config.reference_height),
        segments: config.segments.map(s => ({ ...s, ...Object.fromEntries(keys.map(k => [k, Number(s[k])])) })) };
      const result = await api.callApi("updateProject", { params: { pk: project.id }, body: { canvas_segments_config: body } });
      if (!result?.$meta?.ok) throw Error(JSON.stringify(result?.validation_errors ?? result?.canvas_segments_config ?? result?.detail ?? "Unable to save settings"));
      await fetchProject(project.id, true); setDirty(false); setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <div className={cls()}>
    <header className={cls("header")}><h1>Canvas segments</h1><p>Virtual camera viewports. Original annotation coordinates and calibration are unchanged.</p></header>
    <form onSubmit={save}><fieldset disabled={busy}>
      <section className={cls("overview")}><label><input type="checkbox" checked={config.enabled} onChange={e => update({ enabled: e.target.checked })}/> Enable canvas segments</label><p>Ctrl + double-click to focus a camera. Repeat or press Escape to return.</p></section>
      <section className={cls("section")}><h2>Segment geometry</h2>
        <div style={{display:"flex", gap:16, flexWrap:"wrap", alignItems:"end"}}>
          <label className={cls("field")}>Coordinates<select value={config.units} onChange={e => units(e.target.value)}><option value="percent">Relative (%)</option><option value="pixels">Pixels</option></select></label>
          {["reference_width","reference_height"].map(k => <label key={k} className={cls("field")}>{k === "reference_width" ? "Reference width" : "Reference height"}<input type="number" min="1" max="100000" required value={config[k]} onChange={e => update({ [k]: e.target.value })}/></label>)}
          <button type="button" onClick={() => update({ segments: grid(w,h,project?.skeleton_3d_config?.cameras) })}>Auto split 2 × 2</button>
        </div>
        <div style={{overflowX:"auto"}}><table style={{width:"100%",borderSpacing:8}}><thead><tr>{["Camera","X","Y","Width","Height",""].map((k,i) => <th key={i}>{k}</th>)}</tr></thead>
          <tbody>{config.segments.map(s => <tr key={s.id}>
            <td><input aria-label={"Camera name "+s.id} required maxLength={64} value={s.name} onChange={e => change(s.id,{name:e.target.value})} style={{width:"100%",minWidth:100}}/></td>
            {keys.map(k => <td key={k}><input aria-label={s.name+" "+k} type="number" required min={k === "x" || k === "y" ? 0 : config.units === "pixels" ? 1 : .00000001} step={config.units === "pixels" ? 1 : "any"} value={s[k]} onChange={e => change(s.id,{[k]:e.target.value})} style={{width:"100%",minWidth:65}}/></td>)}
            <td><button type="button" disabled={config.segments.length <= 1} onClick={() => update({segments:config.segments.filter(row => row.id !== s.id)})}>Remove</button></td>
          </tr>)}</tbody></table></div>
        <button type="button" disabled={config.segments.length >= 16} onClick={() => {let id=0; while(config.segments.some(s=>s.id===String(id))) id++; update({segments:[...config.segments,{id:String(id),name:"Camera "+(id+1),x:0,y:0,width:Math.min(w,10),height:Math.min(h,10)}]});}}>Add segment</button>
        {w>0 && h>0 && <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Segment preview" style={{width:"100%",maxHeight:300,background:"#151b24",marginTop:16}}>
          {config.segments.map((s,i)=><g key={s.id}><rect x={Number(s.x)} y={Number(s.y)} width={Math.max(0,Number(s.width))} height={Math.max(0,Number(s.height))} fill={["#24496a","#42566e","#475d56","#4d4666"][i%4]} stroke="#aab8ca" vectorEffect="non-scaling-stroke"/><text x={Number(s.x)+w*.015} y={Number(s.y)+h*.045} fill="white" fontSize={Math.min(w,h)*.03}>{s.name}</text></g>)}
        </svg>}
        <p>Segments must not overlap. Pixel mode requires matching image resolution; percent mode adapts to image size. 3D calibration retains its original mapping.</p>
      </section>
      <section className={cls("section")}><h2>Viewport controls</h2>
        {[["local_zoom","Zoom within individual segments"],["local_pan","Pan within individual segments"],["remember_zoom","Preserve segment zoom and pan between frames"]].map(([k,label])=><label key={k} style={{display:"block",margin:"12px 0"}}><input type="checkbox" checked={config[k]} onChange={e=>update({[k]:e.target.checked})}/> {label}</label>)}
      </section>
      <div className={cls("actions")}><span aria-live="polite">{dirty?"Unsaved changes":saved?"Saved. Reopen the editor.":""}</span><button className={cls("save")} type="submit" disabled={!dirty||busy}>{busy?"Saving…":"Save changes"}</button></div>
    </fieldset>{error && <div role="alert" className={cls("error")}>{error}</div>}</form>
  </div>;
};
CanvasSegmentsSettings.title = "Canvas segments";
CanvasSegmentsSettings.path = "/canvas-segments";
