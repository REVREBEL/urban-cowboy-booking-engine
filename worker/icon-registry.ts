/** Validated SVG registry: location-aware reads, duplicate review, atomic icon/feature linkage. */
import { z } from "zod";
import { authorizePortfolioRequest, authorizePortfolioFilteredRequest, requestedProperty } from "./auth.ts";
import type { Env } from "./mews/_lib.ts";
import { refreshAmenitySnapshots } from "./amenity-publication.ts";

export type IconCtx = { request: Request; env: Env };
export type IconAuth = typeof authorizePortfolioRequest;
const jsonHeaders = { "Content-Type": "application/json", "Cache-Control": "no-store, private" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: jsonHeaders });

const iconUploadSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(160).regex(/^[a-z0-9][a-z0-9-]*$/),
  category: z.string().trim().min(1).max(100).default("other"),
  svgContent: z.string().min(20).max(100_000),
  isGlobal: z.boolean().optional(),
  locationIds: z.array(z.string().min(1).max(200)).max(100).default([]),
  amenitiesFeaturesId: z.string().min(1).max(200).optional(),
  confirmUnique: z.boolean().default(false),
});

/**
 * Accept the safe, static SVG subset used by the icon registry. Common SVG
 * exporters prepend an XML declaration and the standard external SVG 1.0
 * DTD. Those declarations are metadata only: remove them without ever
 * resolving or parsing an external entity. Internal subsets/entity declarations
 * remain forbidden, as do scripts, CSS and external resource references.
 */
export function validateSvg(svg: string): { viewBox: string; sanitized: string; normalized: string } | null {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(svg)) return null;
  let source = svg.replace(/^\uFEFF/, "").trim();

  // XML declaration is permitted only at the document start.
  source = source.replace(/^<\?xml\s+version\s*=\s*["']1\.[0-9]["'](?:\s+encoding\s*=\s*["'][A-Za-z][A-Za-z0-9._-]*["'])?(?:\s+standalone\s*=\s*["'](?:yes|no)["'])?\s*\?>\s*/i, "");

  // Permit an external PUBLIC or SYSTEM SVG DTD declaration, but never an
  // internal subset ([...]) and never fetch/resolve the declared identifier.
  source = source.replace(/^<!DOCTYPE\s+svg\s+(?:PUBLIC\s+["'][^"']+["']\s+["'][^"']+["']|SYSTEM\s+["'][^"']+["'])\s*>\s*/i, "");
  source = source.trim();
  if (!source.startsWith("<svg") || !source.endsWith("</svg>")) return null;
  if (/<!|<\?|&(?:#|[a-z])/i.test(source)) return null;

  const allowedTags = new Set(["svg", "g", "path", "circle", "rect", "ellipse", "line", "polyline", "polygon", "title", "desc", "defs", "clippath", "mask", "lineargradient", "radialgradient", "stop"]);
  const allowedAttrs = new Set(["xmlns", "viewBox", "width", "height", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "opacity", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "transform", "id", "clip-path", "mask", "gradientUnits", "gradientTransform", "offset", "stop-color", "stop-opacity", "preserveAspectRatio", "role", "aria-hidden", "focusable", "version"]);
  const tags = [...source.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^<>]*?)\s*\/?>/g)];
  if (!tags.length || tags[0][1].toLowerCase() !== "svg") return null;
  // Every '<' must belong to one of the vetted tags; text/entities/comments
  // are deliberately outside this static icon dialect.
  if ((source.match(/</g) ?? []).length !== tags.length) return null;
  const stack: string[] = [];
  for (const match of tags) {
    const full = match[0];
    const tag = match[1].toLowerCase();
    if (!allowedTags.has(tag)) return null;
    const closing = full.startsWith("</");
    const selfClosing = full.endsWith("/>");
    if (closing) {
      if (match[2].trim() || stack.pop() !== tag) return null;
      continue;
    }
    let attributes = match[2].trim();
    while (attributes) {
      const attr = attributes.match(/^([A-Za-z][A-Za-z0-9-]*)\s*=\s*("[^"]*"|'[^']*')\s*/);
      if (!attr || !allowedAttrs.has(attr[1])) return null;
      const value = attr[2].slice(1, -1);
      if (attr[1] === "xmlns") {
        if (value !== "http://www.w3.org/2000/svg") return null;
      } else if (/url\s*\(|javascript:|data:|https?:|[<>&]/i.test(value)) return null;
      attributes = attributes.slice(attr[0].length);
    }
    if (!selfClosing) stack.push(tag);
  }
  if (stack.length) return null;
  const root = tags[0][0];
  const vb = root.match(/\bviewBox\s*=\s*["']([^"']+)["']/);
  const coordinates = vb?.[1].trim().split(/[\s,]+/).map(Number);
  if (!coordinates || coordinates.length !== 4 || !coordinates.every(Number.isFinite) || coordinates[2] <= 0 || coordinates[3] <= 0) return null;
  // Lossless optimization: retain geometry, paint, transforms and the original
  // coordinate system. Only remove root dimensions and redundant syntax.
  const optimizedRoot = root.replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, "");
  const sanitized = (optimizedRoot + source.slice(root.length))
    .replace(/\s+d\s*=\s*(["'])([^"']*)\1/g, (_match, quote, path) => {
      const compact = path.trim().replace(/\s+/g, " ").replace(/\s*,\s*/g, ",");
      return ` d=${quote}${compact}${quote}`;
    })
    .replace(/>\s+</g, "><").trim();
  return { viewBox: vb![1], sanitized, normalized: sanitized };
}

async function sha256(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}
const words = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
function similarNames(a: string, b: string) {
  const left = new Set(words(a)), right = new Set(words(b));
  const overlap = [...left].filter((word) => right.has(word)).length;
  return left.size && right.size && (a.toLowerCase() === b.toLowerCase() || overlap / Math.max(left.size, right.size) >= 0.5);
}

async function authorized(ctx: IconCtx, auth: IconAuth, role: "viewer" | "admin") {
  const result = await auth(ctx.request, ctx.env, role);
  return result instanceof Response || result.authorizedProperties === "all" ? result : json({error:"forbidden"},403);
}
async function ownedLocations(db: D1Database, tenant: string, ids: string[]) {
  if (new Set(ids).size !== ids.length) return false;
  if (!ids.length) return true;
  const sql = `SELECT id FROM locations WHERE tenant_id=?1 AND id IN (${ids.map((_,index)=>`?${index+2}`).join(",")})`;
  const rows = await db.prepare(sql).bind(tenant, ...ids).all();
  return (rows.results ?? []).length === ids.length;
}
async function uploadDefault(db: D1Database, tenant: string): Promise<boolean> {
  const row = await db.prepare("SELECT enabled,is_global,default_value,value FROM app_settings WHERE tenant_id=?1 AND setting_key='amenities_features.new_icon_global_default'").bind(tenant).first() as any;
  if (!row || row.enabled !== 1) return true;
  try { return JSON.parse(row.value ?? row.default_value) === true; }
  catch { return true; }
}

export async function checkIconDuplicates(db: D1Database, tenant: string, name: string, svg: string) {
  const valid = validateSvg(svg);
  if (!valid) return { error: "invalid_svg", matches: [] };
  const [hash, normalizedHash] = await Promise.all([sha256(valid.sanitized), sha256(valid.normalized)]);
  const candidates = await db.prepare("SELECT id,name,slug,svg_hash,normalized_svg_hash,svg_content FROM icons WHERE tenant_id=?1").bind(tenant).all();
  const matches = (candidates.results ?? []).flatMap((item: any) => {
    const matchType = item.svg_hash === hash ? "exact_svg" : (item.normalized_svg_hash === normalizedHash || validateSvg(item.svg_content)?.normalized === valid.normalized) ? "normalized_svg" : similarNames(name, item.name) ? "similar_name" : null;
    return matchType ? [{ id: item.id, name: item.name, slug: item.slug, matchType }] : [];
  }).sort((a,b)=>{
    const rank: Record<string,number> = {exact_svg:0, normalized_svg:1, similar_name:2};
    return rank[a.matchType]! - rank[b.matchType]!;
  });
  return { matches, hash, normalizedHash, viewBox: valid.viewBox };
}

const statusOptions = new Set(["active", "inactive", "archived", "all"]);

function validateStatus(s: string): string | null {
  const trimmed = s.trim().toLowerCase();
  if (statusOptions.has(trimmed)) return trimmed;
  return null;
}

function validateCategory(c: string): string | null {
  const trimmed = c.trim();
  if (trimmed.length >= 1 && trimmed.length <= 100) return trimmed;
  return null;
}

export async function listIcons(ctx: IconCtx, auth: IconAuth = authorizePortfolioFilteredRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "viewer");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const location = requestedProperty(ctx.request);
  if (location instanceof Response) return location;
  if (location && !await ownedLocations(db, principal.tenantId, [location])) return json({ error: "invalid_location" }, 400);

  const isAdmin = (principal as any).roles?.includes?.("admin") ?? false;
  const url = new URL(ctx.request.url);
  const catParam = url.searchParams.get("category");
  const statusParam = url.searchParams.get("status");

  let categoryFilter: string | null = null;
  if (catParam !== null) {
    const validated = validateCategory(catParam);
    if (!validated) return json({ error: "invalid_category" }, 400);
    categoryFilter = validated;
  }

  // Omitted status keeps the guest-safe active-only behavior; admins can opt
  // into inactive/archived or all explicitly. Viewers may not request non-active status.
  let statusFilter = "active";
  if (statusParam !== null) {
    const validated = validateStatus(statusParam);
    if (!validated) return json({ error: "invalid_status" }, 400);
    if (!isAdmin && validated !== "active") return json({ error: "forbidden" }, 403);
    statusFilter = validated;
  }

  // Fetch distinct categories for the facet within the same location scope.
  // Viewers only see categories from active icons they can access.
  let catsSql = `SELECT DISTINCT i.category FROM icons i WHERE i.tenant_id=?1`;
  const catsBinds: any[] = [principal.tenantId];
  let catsIdx = 2;
  if (!isAdmin) catsSql += ` AND i.status='active'`;
  if (location) {
    catsSql += ` AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id AND il.location_id=?${catsIdx}))`;
    catsBinds.push(location);
    catsIdx++;
  }
  const catsRows = await db.prepare(`SELECT DISTINCT c.id,c.code,c.name,c.description,c.sort_order
    FROM sys_content_categories c ${isAdmin ? "" : "JOIN icons i ON i.category_id=c.id"}
    ${isAdmin ? "" : "WHERE i.tenant_id=?1 AND i.status='active'"}
    ${!isAdmin && location ? "AND (i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id AND il.location_id=?2))" : ""}
    ${isAdmin ? "WHERE c.active=1" : "AND c.active=1"} ORDER BY c.sort_order,c.name`).bind(...(!isAdmin && location ? [principal.tenantId,location] : !isAdmin ? [principal.tenantId] : [])).all();
  const categories = (catsRows.results ?? []).map((r: any) => ({ id:r.id, code:r.code, name:r.name, description:r.description }));

  // Build the main icons query using parameterized ? placeholders
  let sql = `SELECT i.id,i.name,i.slug,c.code AS category,c.id AS category_id,c.name AS category_name,i.svg_hash,i.view_box,i.linked_ids,i.is_global,i.status,i.updated_at FROM icons i JOIN sys_content_categories c ON c.id=i.category_id WHERE i.tenant_id=?1`;
  const binds: any[] = [principal.tenantId];
  let bindIdx = 2;

  // Apply category filter (exact match, parameterized)
  if (categoryFilter) {
    sql += ` AND c.code=?${bindIdx}`;
    binds.push(categoryFilter);
    bindIdx++;
  }

  // Apply status filter (hardcoded values, no placeholder needed)
  if (statusFilter === "all") {
    // "all": no status filter, show all statuses
  } else if (statusFilter === "active") {
    sql += ` AND i.status='active'`;
  } else if (statusFilter === "inactive") {
    sql += ` AND i.status='inactive'`;
  } else if (statusFilter === "archived") {
    sql += ` AND i.status='archived'`;
  }

  // Apply location filter (preserving original logic with ? placeholders)
  if (location) {
    sql += ` AND (?${bindIdx} IS NULL OR i.is_global=1 OR EXISTS(SELECT 1 FROM icon_locations il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id AND il.location_id=?${bindIdx}))`;
    binds.push(location);
    bindIdx++;
  }

  sql += ` ORDER BY c.code,i.name`;

  const rows = await db.prepare(sql).bind(...binds).all();

  const assignments = await db.prepare("SELECT icon_id,location_id FROM icon_locations WHERE tenant_id=?1 ORDER BY location_id")
    .bind(principal.tenantId).all();
  const byIcon = new Map<string,string[]>();
  for (const row of assignments.results ?? []) {
    const id = String(row.icon_id), list = byIcon.get(id) ?? [];
    list.push(String(row.location_id));
    byIcon.set(id, list);
  }
  const iconItems = (rows.results ?? []).map((row: any) => ({
    ...row,
    linked_ids: JSON.parse(row.linked_ids),
    locationIds: byIcon.get(String(row.id)) ?? [],
  }));

  return json({ items: iconItems, categories });
}

export async function iconDuplicatePreview(ctx: IconCtx, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const input = iconUploadSchema.pick({name:true,slug:true,category:true,svgContent:true}).safeParse(raw);
  if (!input.success) return json({ error: "invalid_input" }, 400);
  const duplicates = await checkIconDuplicates(db, principal.tenantId, input.data.name, input.data.svgContent);
  if ("error" in duplicates) return json({ error: duplicates.error }, 400);
  return json(duplicates);
}

export async function createIcon(ctx: IconCtx, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const parsed = iconUploadSchema.safeParse(raw);
  if (!parsed.success) return json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  const value = parsed.data;
  const category = await db.prepare("SELECT id FROM sys_content_categories WHERE code=?1 AND active=1").bind(value.category).first() as {id:string}|null;
  if (!category) return json({ error: "invalid_category" }, 400);
  const validatedSvg = validateSvg(value.svgContent);
  if (!validatedSvg) return json({ error: "invalid_svg" }, 400);
  const global = value.isGlobal ?? await uploadDefault(db, principal.tenantId);
  if ((global && value.locationIds.length) || (!global && !value.locationIds.length)) {
    return json({ error: "invalid_icon_scope" }, 400);
  }
  if (!await ownedLocations(db, principal.tenantId, value.locationIds)) return json({ error: "invalid_location" }, 400);
  if (value.amenitiesFeaturesId) {
    const feature = await db.prepare("SELECT id,is_global FROM amenities_features WHERE tenant_id=?1 AND id=?2")
      .bind(principal.tenantId,value.amenitiesFeaturesId).first() as any;
    if (!feature) return json({ error: "feature_not_found" }, 404);
    if (!global) {
      if (feature.is_global===1) return json({error:"global_feature_requires_global_icon"},400);
      const assigned = await db.prepare("SELECT location_id FROM amenity_feature_locations WHERE tenant_id=?1 AND amenity_feature_id=?2")
        .bind(principal.tenantId,value.amenitiesFeaturesId).all();
      const allowed = new Set(value.locationIds);
      if ((assigned.results??[]).some(row=>!allowed.has(String(row.location_id)))) return json({error:"icon_missing_feature_location"},400);
    }
  }
  const duplicates = await checkIconDuplicates(db, principal.tenantId, value.name, value.svgContent);
  if ("error" in duplicates) return json({ error: duplicates.error }, 400);
  if (duplicates.matches.some(match => match.matchType !== "similar_name") || (duplicates.matches.length && !value.confirmUnique)) return json({ error: "possible_duplicate", matches: duplicates.matches }, 409);
  const id = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [db.prepare(`INSERT INTO icons
     (id,tenant_id,name,slug,category,category_id,svg_content,svg_hash,normalized_svg_hash,view_box,is_global)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)`)
     .bind(id,principal.tenantId,value.name,value.slug,value.category,category.id,validatedSvg.sanitized,duplicates.hash,duplicates.normalizedHash,duplicates.viewBox,global?1:0)];
  for (const locationId of value.locationIds) statements.push(db.prepare("INSERT INTO icon_locations(tenant_id,icon_id,location_id) VALUES (?1,?2,?3)")
    .bind(principal.tenantId,id,locationId));
  if (value.amenitiesFeaturesId) statements.push(db.prepare("UPDATE amenities_features SET icon_id=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
    .bind(id,principal.tenantId,value.amenitiesFeaturesId));
  if (value.amenitiesFeaturesId) statements.push(...featureScopeAssertions(db, principal.tenantId, value.amenitiesFeaturesId));
  try { await db.batch(statements); }
  catch (error) {
    if (isScopeConflict(error)) return json({error:"icon_not_available_at_feature_locations"},409);
    if (/UNIQUE constraint failed/.test(String(error))) return json({ error: /svg_hash/.test(String(error)) ? "duplicate_svg" : "icon_slug_conflict" }, 409);
    throw error;
  }
  const snapshotRefreshed = value.amenitiesFeaturesId
    ? await refreshAmenitySnapshots(db,principal.tenantId,["amenities","roomAmenities"]) : true;
  return json({ id, slug: value.slug, isGlobal: global,
    linkedFeatureId: value.amenitiesFeaturesId ?? null, snapshotRefreshed }, 201);
}

/** Replace artwork without changing the registry identity or its associations. */
export async function replaceIconSvg(ctx: IconCtx, id: string, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);
  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({error:"invalid_json"},400); }
  const parsed = z.object({svgContent:iconUploadSchema.shape.svgContent,expectedHash:z.string().regex(/^[a-f0-9]{64}$/),category:iconUploadSchema.shape.category.optional()}).strict().safeParse(raw);
  if (!parsed.success) return json({error:"invalid_input"},400);
  const tenant = principal.tenantId;
  const row = await db.prepare("SELECT name,svg_hash,category,category_id FROM icons WHERE tenant_id=?1 AND id=?2").bind(tenant,id).first<{name:string;svg_hash:string;category:string;category_id:string}>();
  if (!row) return json({error:"not_found"},404);
  if (row.svg_hash !== parsed.data.expectedHash) return json({error:"icon_changed"},409);
  const valid = validateSvg(parsed.data.svgContent);
  if (!valid) return json({error:"invalid_svg"},400);
  const duplicates = await checkIconDuplicates(db,tenant,row.name,parsed.data.svgContent);
  if ("error" in duplicates) return json({error:duplicates.error},400);
  const matches = duplicates.matches.filter(m=>m.id!==id && m.matchType!=="similar_name");
  if (matches.length) return json({error:"possible_duplicate",matches},409);
  const category = parsed.data.category ? await db.prepare("SELECT id,code FROM sys_content_categories WHERE code=?1 AND active=1").bind(parsed.data.category).first<{id:string;code:string}>() : {id:row.category_id,code:row.category};
  if (!category) return json({error:"invalid_category"},400);
  if (row.svg_hash===duplicates.hash && row.category_id===category.id) return json({id,svgHash:row.svg_hash,unchanged:true,snapshotRefreshed:true});
  const auditId=crypto.randomUUID();
  try {
    await db.batch([
      db.prepare("INSERT INTO audit_logs(id,tenant_id,actor,action,target_type,target_id,metadata_json) SELECT ?1,?2,?3,'icon_svg_replaced','icon',?4,?5 WHERE EXISTS(SELECT 1 FROM icons WHERE tenant_id=?2 AND id=?4 AND svg_hash=?6)").bind(auditId,tenant,principal.email||principal.sub,id,JSON.stringify({previousHash:row.svg_hash,newHash:duplicates.hash,previousCategory:row.category,newCategory:category.code}),row.svg_hash),
      db.prepare("UPDATE icons SET svg_content=?1,svg_hash=?2,normalized_svg_hash=?3,view_box=?4,category=?8,category_id=?9,updated_at=datetime('now') WHERE tenant_id=?5 AND id=?6 AND svg_hash=?7").bind(valid.sanitized,duplicates.hash,duplicates.normalizedHash,valid.viewBox,tenant,id,row.svg_hash,category.code,category.id),
    ]);
  } catch(e) { if (/UNIQUE constraint failed/.test(String(e))) return json({error:"duplicate_svg"},409); throw e; }
  if (!await db.prepare("SELECT id FROM audit_logs WHERE id=?1").bind(auditId).first()) return json({error:"icon_changed"},409);
  const snapshotRefreshed=await refreshAmenitySnapshots(db,tenant,["amenities","roomAmenities"]);
  return json({id,svgHash:duplicates.hash,snapshotRefreshed});
}

/** Public, CDN-cacheable icon response; SVG is validated before storage. */
export async function serveIcon(ctx: IconCtx, id: string): Promise<Response> {
  const db = ctx.env.DB;
  if (!db) return new Response(null, { status: 503 });
  const url = new URL(ctx.request.url);
  const tenant = ctx.env.TENANT_ID?.trim() || "urban-cowboy";
  const location = url.searchParams.get("location");
  const row = await db.prepare(`SELECT i.svg_content,i.svg_hash,i.is_global,i.status,
     EXISTS (SELECT 1 FROM icon_locations il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id AND il.location_id=?3) AS allowed
     FROM icons i WHERE i.tenant_id=?1 AND i.id=?2`).bind(tenant,id,location).first() as any;
  if (!row || row.status!=="active" || (row.is_global!==1 && (!location || row.allowed!==1))) return new Response(null,{ status:404 });
  const headers = {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "public, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'none'; sandbox",
    "ETag": `"${row.svg_hash}"`,
  };
  if (ctx.request.headers.get("If-None-Match")===`"${row.svg_hash}"`) return new Response(null,{status:304,headers});
  return new Response(row.svg_content,{status:200,headers});
}

const scopeSchema = z.object({
  isGlobal: z.boolean(),
  locationIds: z.array(z.string().min(1).max(200)).max(100),
}).strict();
const iconLinkSchema = z.object({ iconId: z.string().uuid().nullable() }).strict();

/** Assert final state inside the same D1 transaction as the mutation. */
function featureScopeAssertions(db: D1Database, tenant: string, id: string, byIcon = false, checkRooms = false): D1PreparedStatement[] {
  const target = byIcon ? "a.icon_id" : "a.id";
  const roomCondition = checkRooms ? `OR EXISTS (SELECT 1 FROM room_type_amenities ra JOIN room_types rt ON rt.id=ra.room_type_id
    WHERE ra.amenity_id=a.id AND (rt.tenant_id<>a.tenant_id OR (a.is_global=0 AND NOT EXISTS
      (SELECT 1 FROM amenity_feature_locations f WHERE f.tenant_id=a.tenant_id AND f.amenity_feature_id=a.id AND f.location_id=rt.location_id AND f.enabled=1))))` : "";
  return [db.prepare(`INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS (
    SELECT 1 FROM amenities_features a LEFT JOIN icons i ON i.id=a.icon_id AND i.tenant_id=a.tenant_id
    WHERE a.tenant_id=?1 AND ${target}=?2 AND (
      (a.icon_id IS NOT NULL AND (i.id IS NULL OR i.status<>'active' OR (i.is_global=0 AND
        (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations f WHERE f.tenant_id=a.tenant_id AND f.amenity_feature_id=a.id AND NOT EXISTS
          (SELECT 1 FROM icon_locations il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id AND il.location_id=f.location_id)))))) ${roomCondition}))`)
    .bind(tenant,id), db.prepare("DELETE FROM amenity_registry_assertions")];
}
const isScopeConflict = (error: unknown) => /CHECK constraint failed: valid=1|amenity_registry_assertions/.test(String(error));

/** Feature visibility is separate from its assigned SVG; both are tenant scoped. */
export async function updateFeatureScope(ctx: IconCtx, featureId: string, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);
  let input: unknown;
  try { input = await ctx.request.json(); } catch { return json({error:"invalid_json"},400); }
  const result = scopeSchema.safeParse(input);
  if (!result.success) return json({error:"invalid_scope"},400);
  const data = result.data;
  if (data.isGlobal && data.locationIds.length) return json({error:"global_has_no_locations"},400);
  if (!data.isGlobal && !data.locationIds.length) return json({error:"location_required"},400);
  if (!await ownedLocations(db,principal.tenantId,data.locationIds)) return json({error:"invalid_location"},400);
  const feature = await db.prepare("SELECT id,icon_id FROM amenities_features WHERE tenant_id=?1 AND id=?2")
    .bind(principal.tenantId,featureId).first() as {id:string;icon_id:string|null}|null;
  if (!feature) return json({error:"not_found"},404);
  if (feature.icon_id && !await iconCompatible(db,principal.tenantId,feature.icon_id,data.isGlobal,data.locationIds)) {
    return json({error:"icon_not_available_at_feature_locations"},400);
  }
  const operations = [
    db.prepare("UPDATE amenities_features SET is_global=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
      .bind(data.isGlobal?1:0,principal.tenantId,featureId),
    data.locationIds.length
      ? db.prepare(`DELETE FROM amenity_feature_locations WHERE tenant_id=?1 AND amenity_feature_id=?2 AND location_id NOT IN (${data.locationIds.map((_, i) => `?${i + 3}`).join(",")})`)
          .bind(principal.tenantId, featureId, ...data.locationIds)
      : db.prepare("DELETE FROM amenity_feature_locations WHERE tenant_id=?1 AND amenity_feature_id=?2")
          .bind(principal.tenantId, featureId),
    ...data.locationIds.map(locationId=>db.prepare("INSERT OR IGNORE INTO amenity_feature_locations(tenant_id,amenity_feature_id,location_id) VALUES (?1,?2,?3)")
      .bind(principal.tenantId,featureId,locationId)),
  ];
  try { await db.batch([...operations, ...featureScopeAssertions(db,principal.tenantId,featureId,false,true)]); }
  catch(error) { if (isScopeConflict(error)) return json({error:"feature_scope_conflicts_with_room_assignments_or_icon"},409); throw error; }
  const snapshotRefreshed = await refreshAmenitySnapshots(db,principal.tenantId,["amenities","roomAmenities"]);
  return json({id:featureId,...data,snapshotRefreshed});
}

async function iconCompatible(db: D1Database, tenantId: string, iconId: string, isGlobal: boolean, locations: string[]) {
  const icon = await db.prepare("SELECT is_global FROM icons WHERE tenant_id=?1 AND id=?2 AND status='active'")
    .bind(tenantId,iconId).first() as {is_global:number}|null;
  if (!icon) return false;
  if (icon.is_global===1) return true;
  if (isGlobal) return false;
  const allowed = await db.prepare("SELECT location_id FROM icon_locations WHERE tenant_id=?1 AND icon_id=?2")
    .bind(tenantId,iconId).all();
  const set = new Set((allowed.results??[]).map(row=>String(row.location_id)));
  return locations.every(id=>set.has(id));
}

export async function setFeatureIcon(ctx: IconCtx, featureId: string, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);
  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({error:"invalid_json"},400); }
  const result = iconLinkSchema.safeParse(raw);
  if (!result.success) return json({error:"invalid_icon"},400);
  const feature = await db.prepare("SELECT id,is_global FROM amenities_features WHERE tenant_id=?1 AND id=?2")
    .bind(principal.tenantId,featureId).first() as {id:string;is_global:number}|null;
  if (!feature) return json({error:"not_found"},404);
  if (result.data.iconId) {
    const rows = await db.prepare("SELECT location_id FROM amenity_feature_locations WHERE tenant_id=?1 AND amenity_feature_id=?2")
      .bind(principal.tenantId,featureId).all();
    if (!await iconCompatible(db,principal.tenantId,result.data.iconId,feature.is_global===1,
      (rows.results??[]).map(row=>String(row.location_id)))) return json({error:"icon_not_available_at_feature_locations"},400);
  }
  try { await db.batch([db.prepare("UPDATE amenities_features SET icon_id=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
    .bind(result.data.iconId,principal.tenantId,featureId), ...featureScopeAssertions(db,principal.tenantId,featureId)]); }
  catch(error) { if (isScopeConflict(error)) return json({error:"icon_not_available_at_feature_locations"},409); throw error; }
  const snapshotRefreshed = await refreshAmenitySnapshots(db,principal.tenantId,["amenities","roomAmenities"]);
  return json({id:featureId,iconId:result.data.iconId,snapshotRefreshed});
}

export async function updateIconScope(ctx: IconCtx, iconId: string, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx,auth,"admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);
  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({error:"invalid_json"},400); }
  const parsed = scopeSchema.safeParse(raw);
  if (!parsed.success) return json({error:"invalid_scope"},400);
  const input = parsed.data;
  if ((input.isGlobal && input.locationIds.length) || (!input.isGlobal && !input.locationIds.length)) return json({error:"invalid_scope"},400);
  if (!await ownedLocations(db,principal.tenantId,input.locationIds)) return json({error:"invalid_location"},400);
  const icon = await db.prepare("SELECT id FROM icons WHERE tenant_id=?1 AND id=?2")
    .bind(principal.tenantId,iconId).first();
  if (!icon) return json({error:"not_found"},404);
  if (!input.isGlobal) {
    // Reject any linked global features or features outside selected location scope.
    const features = await db.prepare("SELECT id,is_global FROM amenities_features WHERE tenant_id=?1 AND icon_id=?2")
      .bind(principal.tenantId,iconId).all();
    const allowed = new Set(input.locationIds);
    for (const feature of features.results??[]) {
      if (feature.is_global===1) return json({error:"icon_used_by_global_feature"},409);
      const assigned = await db.prepare("SELECT location_id FROM amenity_feature_locations WHERE tenant_id=?1 AND amenity_feature_id=?2")
        .bind(principal.tenantId,feature.id).all();
      if ((assigned.results??[]).some(row=>!allowed.has(String(row.location_id)))) {
        return json({error:"icon_used_by_other_locations"},409);
      }
    }
  }
  try { await db.batch([
    db.prepare("UPDATE icons SET is_global=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
      .bind(input.isGlobal?1:0,principal.tenantId,iconId),
    db.prepare("DELETE FROM icon_locations WHERE tenant_id=?1 AND icon_id=?2")
      .bind(principal.tenantId,iconId),
    ...input.locationIds.map(locationId=>db.prepare("INSERT INTO icon_locations(tenant_id,icon_id,location_id) VALUES (?1,?2,?3)")
      .bind(principal.tenantId,iconId,locationId)),
    ...featureScopeAssertions(db,principal.tenantId,iconId,true),
  ]); }
  catch(error) { if (isScopeConflict(error)) return json({error:"icon_used_by_other_locations"},409); throw error; }
  const snapshotRefreshed = await refreshAmenitySnapshots(db,principal.tenantId,["amenities","roomAmenities"]);
  return json({id:iconId,...input,snapshotRefreshed});
}

const statusUpdateSchema = z.object({ status: z.enum(["active", "inactive", "archived"]) }).strict();

export async function setIconStatus(ctx: IconCtx, iconId: string, auth: IconAuth = authorizePortfolioRequest): Promise<Response> {
  const principal = await authorized(ctx, auth, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);

  let raw: unknown;
  try { raw = await ctx.request.json(); } catch { return json({error:"invalid_json"},400); }
  const result = statusUpdateSchema.safeParse(raw);
  if (!result.success) return json({error:"invalid_status"},400);
  const { status } = result.data;

  // Check icon exists in tenant
  const icon = await db.prepare("SELECT id FROM icons WHERE tenant_id=?1 AND id=?2")
    .bind(principal.tenantId, iconId).first() as any;
  if (!icon) return json({error:"not_found"},404);

  if (status !== "active") {
    // Atomically assert no links (icon_links + canonical feature.icon_id) and retire.
    const noLinks = db.prepare(`INSERT INTO amenity_registry_assertions(valid) SELECT NOT EXISTS (
      SELECT 1 FROM icons i WHERE i.tenant_id=?1 AND i.id=?2 AND (
        EXISTS (SELECT 1 FROM icon_links il WHERE il.tenant_id=i.tenant_id AND il.icon_id=i.id)
        OR EXISTS (SELECT 1 FROM amenities_features a WHERE a.tenant_id=i.tenant_id AND a.icon_id=i.id)
      )
    )`).bind(principal.tenantId, iconId);
    try {
      await db.batch([
        noLinks,
        db.prepare("DELETE FROM amenity_registry_assertions"),
        db.prepare("UPDATE icons SET status=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
          .bind(status, principal.tenantId, iconId),
      ]);
    } catch (error) {
      if (isScopeConflict(error)) return json({ error: "icon_linked_to_features" }, 409);
      throw error;
    }
  } else {
    await db.prepare("UPDATE icons SET status=?1,updated_at=datetime('now') WHERE tenant_id=?2 AND id=?3")
      .bind(status, principal.tenantId, iconId).run();
  }

  // Refresh amenity snapshots
  const snapshotRefreshed = await refreshAmenitySnapshots(db,principal.tenantId,["amenities","roomAmenities"]);

  return json({id: iconId, status, snapshotRefreshed});
}

const createFeatureSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  // COW-151: category and type codes are validated against the tenant's
  // amenity_feature_categories / amenity_feature_types lookup records below,
  // so the lookup tables — not a hardcoded enum — are authoritative.
  typeId: z.string().trim().min(1).max(100),
  categoryId: z.string().trim().min(1).max(100),
  isGlobal: z.boolean(),
  locationIds: z.array(z.string().min(1).max(200)).max(100),
}).strict();

/** A new feature can be created before uploading its icon; uploads link by ID atomically. */
export async function createAmenityFeature(ctx:IconCtx, auth:IconAuth=authorizePortfolioRequest):Promise<Response> {
  const principal=await authorized(ctx,auth,"admin");
  if (principal instanceof Response) return principal;
  const db=ctx.env.DB;
  if (!db) return json({error:"D1 not configured"},503);
  let body:unknown;
  try {body=await ctx.request.json();} catch {return json({error:"invalid_json"},400);}
  const result=createFeatureSchema.safeParse(body);
  if (!result.success) return json({error:"invalid_feature_input",issues:result.error.issues},400);
  const input=result.data;
  const category = await db.prepare("SELECT id FROM amenity_feature_categories WHERE tenant_id=?1 AND id=?2 AND active=1").bind(principal.tenantId,input.categoryId).first();
  const type = await db.prepare("SELECT id FROM amenity_feature_types WHERE tenant_id=?1 AND id=?2 AND active=1").bind(principal.tenantId,input.typeId).first();
  if (!category || !type) return json({error:"invalid_feature_reference"},400);
  if ((input.isGlobal&&input.locationIds.length)||(!input.isGlobal&&!input.locationIds.length)) return json({error:"invalid_feature_scope"},400);
  if (!await ownedLocations(db,principal.tenantId,input.locationIds)) return json({error:"invalid_location"},400);
  const existing=await db.prepare("SELECT id FROM amenities_features WHERE tenant_id=?1 AND slug=?2")
    .bind(principal.tenantId,input.slug).first();
  if (existing) return json({error:"feature_slug_conflict"},409);
  const id=crypto.randomUUID();
  try { await db.batch([
    db.prepare(`INSERT INTO amenities_features(id,tenant_id,name,slug,type_id,category_id,is_global,active)
      VALUES(?1,?2,?3,?4,?5,?6,?7,1)`)
      .bind(id,principal.tenantId,input.name,input.slug,input.typeId,input.categoryId,input.isGlobal?1:0),
    ...input.locationIds.map(locationId=>db.prepare("INSERT INTO amenity_feature_locations(tenant_id,amenity_feature_id,location_id) VALUES(?1,?2,?3)")
      .bind(principal.tenantId,id,locationId)),
  ]);
  } catch(error) { if (/UNIQUE constraint failed/.test(String(error))) return json({error:"feature_slug_conflict"},409); throw error; }
  return json({id,name:input.name,slug:input.slug,isGlobal:input.isGlobal,locationIds:input.locationIds},201);
}
