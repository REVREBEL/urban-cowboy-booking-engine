/** Shared SVG upload / reuse UI with explicit duplicate confirmation. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, UploadCloud, Image as ImageIcon } from "lucide-react";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Checkbox } from "../components/ui/checkbox";
import { Switch } from "../components/ui/switch.tsx";
import { Badge } from "../components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import type { DashboardApi } from "./api";
import { ErrorPanel, LoadingPanel } from "./states";
import { useDashboardResource } from "./useDashboardResource";

type Location = { id: string; name: string; slug: string };
type Match = { id: string; name: string; slug: string; matchType: string };
type Icon = {
  id: string; name: string; slug: string; category: string; status?: string; svg_hash: string;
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
  return <section className="space-y-5 rounded-xl border bg-card p-5 shadow-sm">
    <div className="flex items-start gap-3">
      <div className="rounded-lg bg-muted p-2"><UploadCloud className="h-5 w-5" /></div>
      <div className="min-w-0"><h3 className="font-heading text-lg">{feature?"Feature icon":"Upload SVG icon"}</h3>
        <p className="text-sm text-muted-foreground">Add a reusable SVG asset to the shared icon registry.</p></div>
    </div>
    {feature && <label className="flex flex-col gap-1 text-sm">
      <Label>Select existing icon</Label>
      <Select value={feature.iconId??""} disabled={busy} onValueChange={value=>void chooseExisting(value)}>
        <SelectTrigger><SelectValue placeholder="Choose an icon…" /></SelectTrigger>
        <SelectContent>{available.map(item=><SelectItem key={item.id} value={item.id}>{item.name} · {item.category}</SelectItem>)}</SelectContent>
      </Select>
    </label>}
    <div className="space-y-2"><Label htmlFor="icon-svg-upload">SVG file</Label>
      <Input id="icon-svg-upload" type="file" accept=".svg,image/svg+xml" disabled={busy} className="h-auto cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2" onChange={event=>{
        const file=event.target.files?.[0];if (!file)return;
        if (file.size>100_000){setStatus("SVG files must be 100 KB or smaller.");return;}
        void file.text().then(text=>{setSvg(text);setMatches(null);
          const n=file.name.replace(/\.svg$/i,"").replace(/[-_]+/g," ");setName(n);setSlug(slugify(file.name));
        }).catch(e=>setStatus(e instanceof Error?e.message:String(e)));
      }}/>
      <p className="text-xs text-muted-foreground">SVG only · maximum 100 KB. XML declarations and standard SVG DTD metadata are supported.</p>
    </div>
    {svg && <>
      <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-3">
        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-md bg-background"><img alt="SVG preview" src={`data:image/svg+xml,${encodeURIComponent(svg)}`} className="h-12 w-12 object-contain" /></div>
        <div className="min-w-0"><p className="text-sm font-medium">SVG loaded successfully</p><p className="truncate text-xs text-muted-foreground">{name || "Untitled icon"}.svg</p></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="icon-name">Icon name</Label><Input id="icon-name" value={name} onChange={e=>{setName(e.target.value);setMatches(null);}} /></div>
        <div className="space-y-2"><Label htmlFor="icon-slug">Icon path / slug</Label><Input id="icon-slug" value={slug} onChange={e=>{setSlug(slugify(e.target.value));setMatches(null);}} /></div>
        {!feature && <div className="space-y-2"><Label>Category</Label>
          <Select value={category} disabled={busy} onValueChange={setCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
            {(data?.registry.categories??[]).map(item=><SelectItem key={item.id} value={item.code}>{item.name}</SelectItem>)}
          </SelectContent></Select>
        </div>}
      </div>
    </>}
    {svg && <>
      <div className="flex items-center justify-between rounded-lg border p-3"><div><p className="text-sm font-medium">Available at every property</p><p className="text-xs text-muted-foreground">Make this icon globally reusable.</p></div><Switch checked={isGlobal} disabled={busy} onCheckedChange={checked=>{setIsGlobal(checked);if(checked)setLocationIds([]);}} /></div>
      {!isGlobal && <fieldset className="space-y-3 rounded-lg border p-3"><legend className="px-1 text-sm font-medium">Available locations</legend>
        <div className="grid gap-3 sm:grid-cols-2">{data?.defaults.locations.map(loc=><label key={loc.id} className="flex items-center gap-2 text-sm"><Checkbox checked={locationIds.includes(loc.id)} onCheckedChange={checked=>setLocationIds(v=>checked?[...v,loc.id]:v.filter(x=>x!==loc.id))}/>{loc.name}</label>)}</div>
      </fieldset>}
      {!matches && <button type="button" className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50" disabled={busy||(!isGlobal&&locationIds.length===0)} onClick={()=>void submit()}>{busy?"Checking…":"Check duplicates & upload"}</button>}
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
  </section>;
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
  const [replacement,setReplacement]=useState<{icon:Icon;svg:string}|null>(null);
  async function replaceArtwork() {
    if (!replacement) return;
    setBusy(true);setStatus("");setSnapshotFailed(false);
    try {
      const result=await api.put<SnapshotResult>(`/api/admin/icons/${replacement.icon.id}/svg`,{svgContent:replacement.svg,expectedHash:replacement.icon.svg_hash});
      setSnapshotFailed(result.snapshotRefreshed===false);setStatus("SVG replaced.");setReplacement(null);reload();
    } catch(e) {setStatus(e instanceof Error?e.message:String(e));}
    finally {setBusy(false);}
  }
  const [search,setSearch]=useState("");
  const visibleIcons=useMemo(()=>data?.registry.items.filter(icon=>`${icon.name} ${icon.slug} ${icon.category}`.toLowerCase().includes(search.toLowerCase()))??[],[data,search]);
  if (loading && !data) return <LoadingPanel label="Loading SVG icons"/>;
  if (error) return <ErrorPanel message={error} onRetry={reload}/>;
  return <div className="space-y-6">
    <div><div className="flex items-center gap-2"><h2 className="font-heading text-xl">Icons</h2><Badge variant="secondary">System registry</Badge></div>
      <p className="mt-1 text-sm text-muted-foreground">Manage reusable SVG assets, their categories, associations and property availability.</p></div>
    <IconUploadControl api={api} onSaved={reload}/>
    <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-heading text-lg">Saved icons</h3><p className="text-xs text-muted-foreground">{visibleIcons.length} of {data?.registry.items.length??0} icons</p></div></div>
      <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_180px_160px]">
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Search icons" placeholder="Search icons…" value={search} onChange={e=>setSearch(e.target.value)} className="pl-9"/></div>
        <Select value={category||"all"} onValueChange={value=>{setCategory(value==="all"?"":value);setStatus("");}}><SelectTrigger aria-label="Filter by category"><SelectValue placeholder="All categories"/></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{(data?.registry.categories??[]).map(value=><SelectItem key={value.id} value={value.code}>{value.name}</SelectItem>)}</SelectContent></Select>
        <Select value={statusFilter} onValueChange={value=>{setStatusFilter(value);setStatus("");}}><SelectTrigger aria-label="Filter by status"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem><SelectItem value="archived">Archived</SelectItem><SelectItem value="all">All statuses</SelectItem></SelectContent></Select>
      </div>
      {visibleIcons.length===0 ? <div className="grid min-h-36 place-items-center rounded-lg border border-dashed p-6 text-center"><div><ImageIcon className="mx-auto mb-2 h-7 w-7 text-muted-foreground"/><p className="text-sm font-medium">No icons found</p><p className="text-xs text-muted-foreground">Try another search or category filter.</p></div></div> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {visibleIcons.map(icon=><article key={icon.id} className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/30">
        <div className="flex items-center gap-3"><div className="grid h-14 w-14 shrink-0 place-items-center rounded-md bg-muted/50"><img alt={`${icon.name} icon`} src={`${previewUrl(icon)}${previewUrl(icon).includes("?")?"&":"?"}v=${icon.svg_hash}`} className="h-9 w-9 object-contain"/></div><div className="min-w-0"><strong className="block truncate text-sm">{icon.name}</strong><p className="truncate text-xs text-muted-foreground">{icon.slug}</p></div></div>
        <div className="flex flex-wrap gap-1.5"><Badge variant="outline" className="capitalize">{icon.category}</Badge><Badge variant={(icon.status??"active")==="active"?"secondary":"outline"}>{icon.status??"active"}</Badge><Badge variant="outline">{icon.is_global?"Global":`${icon.locationIds.length} locations`}</Badge></div>
        <p className="text-xs text-muted-foreground">{Object.values(icon.linked_ids).reduce((n,list)=>n+list.length,0)} linked records</p>
        <div className="mt-auto flex flex-wrap gap-2 border-t pt-3"><button type="button" className="h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted" onClick={()=>{setSelected(icon);setGlobal(icon.is_global===1);setAssigned([...icon.locationIds]);setStatus("");}}>Edit visibility</button><label className="flex h-8 cursor-pointer items-center rounded-md border px-3 text-xs font-medium hover:bg-muted">Replace SVG<input type="file" accept=".svg,image/svg+xml" className="sr-only" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];e.target.value="";if(file){try{setReplacement({icon,svg:await file.text()});setStatus("");}catch(err){setStatus(String(err));}}}}/></label><button type="button" className="h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted" disabled={busy} onClick={()=>void changeStatus(icon)}>{(icon.status??"active")==="active"?"Retire":"Restore"}</button></div>
      </article>)}
      </div>}
      {replacement && <div className="space-y-3 rounded-md border p-3"><h4>Replace {replacement.icon.name} artwork?</h4><img className="h-20 w-20 object-contain" alt="Replacement preview" src={`data:image/svg+xml,${encodeURIComponent(replacement.svg)}`}/><button type="button" className="oc-input" disabled={busy} onClick={()=>void replaceArtwork()}>Confirm replacement</button><button type="button" className="oc-input" disabled={busy} onClick={()=>setReplacement(null)}>Cancel</button></div>}
      {selected && <div className="space-y-3 rounded-md border p-3">
        <h4 className="text-sm font-medium">{selected.name} — visibility</h4>
        <div className="flex items-center justify-between"><Label>Available at every property</Label><Switch checked={global} onCheckedChange={checked=>{setGlobal(checked);if(checked)setAssigned([]);}}/></div>
        {!global && <div className="grid gap-3 sm:grid-cols-2">{data?.defaults.locations.map(loc=><label key={loc.id} className="flex items-center gap-2 text-sm"><Checkbox checked={assigned.includes(loc.id)} onCheckedChange={checked=>setAssigned(v=>checked?[...v,loc.id]:v.filter(x=>x!==loc.id))}/>{loc.name}</label>)}</div>}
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
