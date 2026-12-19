/** Shared SVG upload / reuse UI with explicit duplicate confirmation. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardApi } from "./api";
import { ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";

type Location = { id: string; name: string; slug: string };
type Match = { id: string; name: string; slug: string; matchType: string };
type Icon = {
  id: string; name: string; slug: string; category: string; status?: string;
  is_global: number; locationIds: string[]; linked_ids: Record<string,string[]>;
};
type ContentCategory = { id:string; code:string; name:string; description?:string|null };
type Registry = { items: Icon[]; categories: ContentCategory[] };
type SnapshotResult = { snapshotRefreshed?: boolean };
function SnapshotRefreshWarning({api, onRecovered}: {api: DashboardApi; onRecovered: ()=>void}) {
  const [retrying,setRetrying]=useState(false);
  const [error,setError]=useState("");
  return <div role="alert" className="space-y-2 text-sm">
    <p>Saved, but guest snapshot refresh failed. Guest values may be stale.</p>
    <button type="button" className="oc-input" disabled={retrying} onClick={()=>{
      setRetrying(true);setError("");
      void api.post("/api/content/snapshots",{collection:"amenities"})
        .then(onRecovered).catch(e=>setError(e instanceof Error?e.message:String(e))).finally(()=>setRetrying(false));
    }}>Retry guest snapshot refresh</button>
    {error && <p>{error}</p>}
  </div>;
}
type Defaults = {
  items: Array<{settingKey:string;value:unknown;defaultValue:unknown;enabled:boolean}>;
  locations: Location[];
};
export type FeatureIconContext = {
  id: string; isGlobal: boolean; locationIds: string[]; iconId: string | null;
};
const slugify = (text: string) => text.toLowerCase().replace(/\.svg$/i, "").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,140);
const previewUrl = (icon: Pick<Icon,"id"|"is_global"|"locationIds">) =>
  `/api/icons/${encodeURIComponent(icon.id)}.svg${icon.is_global===1 || !icon.locationIds[0]
    ? "" : `?location=${encodeURIComponent(icon.locationIds[0])}`}`;

export function IconUploadControl({api, feature, onSaved}: {
  api: DashboardApi; feature?: FeatureIconContext; onSaved?: ()=>void;
}) {
  const load = useCallback(async ()=>{
    const [registry,defaults] = await Promise.all([
      api.get<Registry>("/api/admin/icons"),
      api.get<Defaults>("/api/admin/app-settings"),
    ]);
    return {registry,defaults};
  },[api]);
  const {data,error,loading,reload}=useDashboardResource(load);
  const [category,setCategory]=useState("other");
  const [name,setName]=useState("");
  const [slug,setSlug]=useState("");
  const [svg,setSvg]=useState("");
  const [isGlobal,setIsGlobal]=useState(true);
  const [locationIds,setLocationIds]=useState<string[]>([]);
  const [matches,setMatches]=useState<Match[]|null>(null);
  const [status,setStatus]=useState("");
  const [snapshotFailed,setSnapshotFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [scopeInitialized,setScopeInitialized]=useState(false);
  useEffect(()=>{
    if (!data || scopeInitialized) return;
    const defaultSetting=data.defaults.items.find(s=>s.settingKey==="amenities_features.new_icon_global_default");
    const global=defaultSetting?.enabled===true ? (defaultSetting.value ?? defaultSetting.defaultValue)===true : true;
    setIsGlobal(feature?.isGlobal ? true : global);
    setLocationIds(feature?.isGlobal?[]:feature?.locationIds ?? []);
    setScopeInitialized(true);
  },[data,feature?.id,scopeInitialized]);
  useEffect(()=>{setScopeInitialized(false);setMatches(null);setStatus("");},[feature?.id,feature?.isGlobal,feature?.locationIds.join("|")]);
  const available=data?.registry.items.filter(icon=>{
    if (!feature) return true;
    return icon.is_global===1 || (!feature.isGlobal && feature.locationIds.every(id=>icon.locationIds.includes(id)));
  }) ?? [];
  async function chooseExisting(iconId: string) {
    if (!feature) {setStatus("Existing icon selected. No duplicate was created.");setMatches(null);return;}
    setBusy(true);setStatus("");
    try {
      const result=await api.patch<SnapshotResult>(`/api/admin/amenities-features/${encodeURIComponent(feature.id)}/icon`,{iconId});
      setSnapshotFailed(result.snapshotRefreshed===false);setStatus("Existing icon linked to this feature.");setMatches(null);reload();onSaved?.();
    } catch(e) {setStatus(e instanceof Error?e.message:String(e));}
    finally {setBusy(false);}
  }
  async function submit(confirmUnique=false) {
    if (!svg || !name.trim() || !slug) {setStatus("Select an SVG file and provide its name.");return;}
    setBusy(true);setStatus("");
    try {
      if (!confirmUnique) {
        const result=await api.post<{matches:Match[]}>("/api/admin/icons/check",{
          name,slug,category:feature?"rooms":category,svgContent:svg,
        });
        if (result.matches.length) {setMatches(result.matches);return;}
      }
      const result=await api.post<{id:string} & SnapshotResult>("/api/admin/icons",{
        name,slug,category:feature?"rooms":category,svgContent:svg,
        isGlobal,locationIds:isGlobal?[]:locationIds,
        ...(feature?{amenitiesFeaturesId:feature.id}:{}),confirmUnique,
      });
      setSnapshotFailed(result.snapshotRefreshed===false);setStatus(`SVG uploaded as ${name}. ${feature?"Icon linked to feature.":""}`);
      setMatches(null);setSvg("");reload();onSaved?.();
    } catch(e) {setStatus(e instanceof Error?e.message:String(e));}
    finally {setBusy(false);}
  }
  if (loading && !data) return <LoadingPanel label="Loading icon registry"/>;
  if (error) return <ErrorPanel message={error} onRetry={reload}/>;
  return <div className="space-y-3 rounded-md border border-border p-3">
    <h4 className="font-heading text-base">{feature?"Feature icon":"Upload SVG icon"}</h4>
    {feature && <label className="flex flex-col gap-1 text-sm">
      Use an existing icon
      <select className="oc-input" value={feature.iconId??""} disabled={busy}
        onChange={e=>void chooseExisting(e.target.value)}>
        <option value="" disabled>Select an icon…</option>
        {available.map(item=><option key={item.id} value={item.id}>{item.name} ({item.category})</option>)}
      </select>
    </label>}
    <label className="flex flex-col gap-1 text-sm">SVG file
      <input type="file" accept=".svg,image/svg+xml" disabled={busy} onChange={event=>{
        const file=event.target.files?.[0];if (!file)return;
        if (file.size>100_000){setStatus("SVG files must be 100 KB or smaller.");return;}
        void file.text().then(text=>{setSvg(text);setMatches(null);
          const n=file.name.replace(/\.svg$/i,"").replace(/[-_]+/g," ");setName(n);setSlug(slugify(file.name));
        }).catch(e=>setStatus(e instanceof Error?e.message:String(e)));
      }}/>
    </label>
    {svg && <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm">Icon name
        <input className="oc-input" value={name} onChange={e=>{setName(e.target.value);setMatches(null);}}/>
      </label>
      <label className="flex flex-col gap-1 text-sm">Slug
        <input className="oc-input" value={slug} onChange={e=>{setSlug(slugify(e.target.value));setMatches(null);}}/>
      </label>
      {!feature && <label className="flex flex-col gap-1 text-sm">Category
        <select className="oc-input" value={category} disabled={busy} onChange={e=>setCategory(e.target.value)}>
          {(data?.registry.categories??[]).map(item=><option key={item.id} value={item.code}>{item.name}</option>)}
        </select>
      </label>}
    </div>}
    {svg && <>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={isGlobal} disabled={busy} onChange={e=>{setIsGlobal(e.target.checked);if(e.target.checked)setLocationIds([]);}}/>
        Global — available at every location
      </label>
      {!isGlobal && <fieldset className="space-y-1">
        <legend className="text-sm">Locations where this icon is available</legend>
        <div className="flex flex-wrap gap-3">{data?.defaults.locations.map(loc=><label key={loc.id} className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={locationIds.includes(loc.id)} onChange={e=>setLocationIds(v=>e.target.checked?[...v,loc.id]:v.filter(x=>x!==loc.id))}/>{loc.name}
        </label>)}</div>
      </fieldset>}
      {!matches && <button type="button" className="oc-input" disabled={busy||(!isGlobal&&locationIds.length===0)} onClick={()=>void submit()}>Check duplicates & upload</button>}
    </>}
    {matches && <div className="space-y-2 rounded-md border p-3" role="status">
      <strong className="text-sm">Possible existing icons</strong>
      <p className="text-xs text-muted-foreground">Select an existing icon, or confirm this is a unique upload.</p>
      {matches.map(match=><div key={match.id} className="flex items-center gap-3">
        <img alt="" src={previewUrl(data?.registry.items.find(icon=>icon.id===match.id) ?? {
          id:match.id,is_global:1,locationIds:[],
        })} className="h-9 w-9 object-contain"/>
        <span className="flex-1 text-sm">{match.name} — {match.matchType.replaceAll("_"," ")}</span>
        <button type="button" className="oc-input" disabled={busy} onClick={()=>void chooseExisting(match.id)}>Reuse</button>
      </div>)}
      {matches.some(match=>match.matchType!=="similar_name")
        ? <p className="text-sm">Identical SVG content must reuse the existing icon.</p>
        : <button type="button" className="oc-input" disabled={busy||(!isGlobal&&!locationIds.length)} onClick={()=>void submit(true)}>None match — upload unique SVG</button>}
    </div>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {snapshotFailed && <SnapshotRefreshWarning api={api} onRecovered={()=>setSnapshotFailed(false)}/>}
  </div>;
}

export function IconRegistryPanel({api}: {api:DashboardApi}) {
  const [category,setCategory]=useState("");
  const [statusFilter,setStatusFilter]=useState("active");
  const load=useCallback(()=>Promise.all([
    api.get<Registry>("/api/admin/icons",{category:category||undefined,status:statusFilter}),
    api.get<Defaults>("/api/admin/app-settings"),
  ]).then(([registry,defaults])=>({registry,defaults})),[api,category,statusFilter]);
  const {data,error,loading,reload}=useDashboardResource(load);
  const reloadRef = useRef(reload);
  useEffect(()=>{reloadRef.current = reload;},[reload]);
  const [selected,setSelected]=useState<Icon|null>(null);
  const [global,setGlobal]=useState(true);
  const [assigned,setAssigned]=useState<string[]>([]);
  const [status,setStatus]=useState("");
  const [snapshotFailed,setSnapshotFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  async function changeStatus(icon: Icon) {
    const next = (icon.status ?? "active") === "active" ? "inactive" : "active";
    setBusy(true);setStatus("");setSnapshotFailed(false);
    try {
      const result=await api.patch<{status:string}&SnapshotResult>(`/api/admin/icons/${encodeURIComponent(icon.id)}/status`,{status:next});
      setStatus(`${icon.name} is now ${result.status}.`);
      setSnapshotFailed(result.snapshotRefreshed === false);
      setSelected(null);
      reloadRef.current();
    } catch(e) {setStatus(e instanceof Error?e.message:String(e));}
    finally {setBusy(false);}
  }
  if (loading && !data) return <LoadingPanel label="Loading SVG icons"/>;
  if (error) return <ErrorPanel message={error} onRetry={reload}/>;
  return <div className="space-y-5">
    <div><h2 className="font-heading text-xl">Icons</h2>
      <p className="text-sm text-muted-foreground">Shared SVG registry, associations, duplicate review, and location visibility.</p></div>
    <IconUploadControl api={api} onSaved={reload}/>
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <h3 className="font-heading text-lg">Saved icons ({data?.registry.items.length??0})</h3>
        <label className="flex flex-col gap-1 text-sm">Category
          <select className="oc-input" value={category} onChange={event=>{setCategory(event.target.value);setStatus("");}}>
            <option value="">All categories</option>
            {(data?.registry.categories??[]).map(value=><option key={value.id} value={value.code}>{value.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Status
          <select className="oc-input" value={statusFilter} onChange={event=>{setStatusFilter(event.target.value);setStatus("");}}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      {data?.registry.items.map(icon=><div key={icon.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3">
        <div className="flex items-center gap-3">
          <img alt="" src={previewUrl(icon)} className="h-10 w-10 object-contain"/>
          <div><strong className="text-sm">{icon.name}</strong>
            <p className="text-xs text-muted-foreground">{icon.category} · {icon.status ?? "active"} · {icon.is_global?"Global":`${icon.locationIds.length} locations`}</p>
            <p className="text-xs text-muted-foreground">{Object.values(icon.linked_ids).reduce((n,list)=>n+list.length,0)} linked records</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="oc-input" onClick={()=>{setSelected(icon);setGlobal(icon.is_global===1);setAssigned([...icon.locationIds]);setStatus("");}}>Edit visibility</button>
          <button type="button" className="oc-input" disabled={busy} onClick={()=>void changeStatus(icon)}>
            {(icon.status ?? "active") === "active" ? "Retire" : "Restore"}
          </button>
        </div>
      </div>)}
      {selected && <div className="space-y-3 rounded-md border p-3">
        <h4 className="text-sm font-medium">{selected.name} — visibility</h4>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={global} onChange={e=>{setGlobal(e.target.checked);if(e.target.checked)setAssigned([]);}}/>Global</label>
        {!global && <div className="flex flex-wrap gap-3">{data?.defaults.locations.map(loc=><label key={loc.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={assigned.includes(loc.id)} onChange={e=>setAssigned(v=>e.target.checked?[...v,loc.id]:v.filter(x=>x!==loc.id))}/>{loc.name}
        </label>)}</div>}
        <div className="flex gap-3">
          <button type="button" className="oc-input" disabled={busy||(!global&&!assigned.length)} onClick={()=>{
            setBusy(true);setStatus("");setSnapshotFailed(false);void api.patch<SnapshotResult>(`/api/admin/icons/${selected.id}/scope`,{isGlobal:global,locationIds:global?[]:assigned})
              .then(result=>{setSnapshotFailed(result.snapshotRefreshed===false);setStatus("Icon visibility updated.");setSelected(null);reloadRef.current();}).catch(e=>setStatus(String(e))).finally(()=>setBusy(false));
          }}>Save visibility</button>
          <button type="button" className="oc-input" onClick={()=>setSelected(null)}>Cancel</button>
        </div>
      </div>}
      {status && <p role="status" className="text-sm">{status}</p>}
      {snapshotFailed && <SnapshotRefreshWarning api={api} onRecovered={()=>setSnapshotFailed(false)}/>}
    </section>
  </div>;
}

/** Scoped asset controls embedded in Amenities & Features content editor. */
export function FeatureAssetsPanel({api,feature,onSaved}: {
  api:DashboardApi; feature:FeatureIconContext; onSaved:()=>void;
}) {
  const load=useCallback(()=>api.get<Defaults>("/api/admin/app-settings"),[api]);
  const {data,error,loading}=useDashboardResource(load);
  const [global,setGlobal]=useState(feature.isGlobal);
  const [locations,setLocations]=useState(feature.locationIds);
  const [message,setMessage]=useState("");
  const [snapshotFailed,setSnapshotFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{setGlobal(feature.isGlobal);setLocations(feature.locationIds);},[feature.id,feature.isGlobal,feature.locationIds.join("|")]);
  if (loading) return <LoadingPanel label="Loading feature visibility"/>;
  if (error) return <ErrorPanel message={error}/>;
  return <section className="space-y-4">
    <div className="rounded-md border border-border p-3 space-y-3">
      <h4 className="font-heading text-base">Feature availability</h4>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={global} onChange={e=>{setGlobal(e.target.checked);if(e.target.checked)setLocations([]);}}/>Global — all locations</label>
      {!global && <div className="flex flex-wrap gap-3">{data?.locations.map(location=><label key={location.id} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={locations.includes(location.id)} onChange={e=>setLocations(previous=>e.target.checked?[...previous,location.id]:previous.filter(id=>id!==location.id))}/>{location.name}
      </label>)}</div>}
      <button type="button" className="oc-input" disabled={busy||(!global&&!locations.length)} onClick={()=>{
        setBusy(true);setMessage("");
        void api.patch<SnapshotResult>(`/api/admin/amenities-features/${encodeURIComponent(feature.id)}/scope`,{isGlobal:global,locationIds:global?[]:locations})
          .then(result=>{setSnapshotFailed(result.snapshotRefreshed===false);setMessage("Feature availability updated.");onSaved();})
          .catch(e=>setMessage(e instanceof Error?e.message:String(e))).finally(()=>setBusy(false));
      }}>Save availability</button>
      {message && <p role="status" className="text-sm">{message}</p>}
      {snapshotFailed && <SnapshotRefreshWarning api={api} onRecovered={()=>setSnapshotFailed(false)}/>}
    </div>
    <IconUploadControl key={feature.id} api={api} feature={feature} onSaved={onSaved}/>
  </section>;
}
