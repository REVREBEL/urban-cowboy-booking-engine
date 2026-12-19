"use client";
import { useCallback, useState } from "react";
import type { AmenityCreateFormProps } from "../../src/dashboard/RoomAmenitiesPanel.tsx";
import { useDashboardResource } from "../../src/dashboard/useDashboardResource.ts";
import { useAdminProperty } from "../lib/property-context.tsx";
import { loadAdminReferences } from "../lib/reference-data.ts";
import { Form, FormField, FormItem, FormLabel, FormControl } from "./ui/form.tsx";
import { HumanSelect } from "./ui/human-select.tsx";
import { CardSelect } from "./ui/card-select.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";


const categories = "amenity_feature_categories";
const types = "amenity_feature_types";
export function AdminAmenityCreateForm({api, collectionScope, onCreated}: AmenityCreateFormProps) {
  const {tenantId,canEdit} = useAdminProperty();
  const load = useCallback(() => loadAdminReferences(api,tenantId),[api,tenantId]);
  const references = useDashboardResource(load);
  const [name,setName] = useState("");
  const [category,setCategory] = useState("");
  const [type,setType] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const store = references.loading || references.error ? undefined : references.data ?? undefined;
  const allowed = collectionScope?.filterCategories.map(c=>c.toLowerCase());
  const categoryOptions = Object.values(store?.records[categories] ?? {}).filter(r=>r.metadata?.active === 1 && (!allowed || allowed.includes(r.id)));
  const typeOptions = Object.values(store?.records[types] ?? {}).filter(r=>r.metadata?.active === 1);
  const selectedCategory = category ? categoryOptions.find(r=>r.id === category) : categoryOptions[0];
  const selectedType = type ? typeOptions.find(r=>r.id === type) : typeOptions.find(r=>r.id === "feature") ?? typeOptions[0];
  if (!canEdit) return <p role="status">Feature creation requires administrator access.</p>;
  if (references.loading) return <p role="status">Loading authorized reference choices…</p>;
  if (references.error || !selectedCategory || !selectedType) return <p role="status">Feature creation unavailable: verified category and type choices are required.</p>;
  return <Form className="space-y-3 rounded-md border border-border p-3" isSubmitting={busy} onSubmit={async e=>{
    e.preventDefault();
    if (busy || !selectedCategory || !selectedType) return;
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
    if (!slug) {setError("Enter a valid feature name.");return;}
    setBusy(true);setError("");
    try {
      const result = await api.post<{id:string}>("/api/admin/amenities-features",{name:name.trim(),slug,typeId:selectedType.id,categoryId:selectedCategory.id,isGlobal:true,locationIds:[]});
      onCreated(result.id);
    } catch (cause) {setError(cause instanceof Error?cause.message:String(cause));}
    finally {setBusy(false);}
  }}>
    <FormField name="name"><FormItem><FormLabel schemaTable="amenities_features" schemaColumn="name">Feature name</FormLabel><FormControl><Input className="w-full" required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></FormControl></FormItem></FormField>
    <FormField name="category"><FormItem><FormLabel schemaTable="amenities_features" schemaColumn="category_id">Category</FormLabel><FormControl>{categoryOptions.length===1 ? <Input className="w-full" readOnly value={selectedCategory.name}/> : <HumanSelect required placeholder="" value={selectedCategory.id} onChange={e=>setCategory(e.target.value)} options={categoryOptions.map(r=>r.id)} domain={categories} store={store} tenantId={tenantId ?? undefined}/>}</FormControl></FormItem></FormField>
    <CardSelect label="Type" domain={types} store={store} tenantId={tenantId ?? undefined} options={typeOptions.map(r=>r.id)} value={selectedType.id} onChange={setType}/>
    <p className="text-xs text-muted-foreground">New features start global. Change location scope after creating them.</p>
    <Button type="submit" disabled={busy}>Create feature</Button>
    {error && <p role="alert">{error}</p>}
  </Form>;
}
