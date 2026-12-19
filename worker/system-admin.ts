import { z } from "zod";
import { requireSystemAdmin, type AuthEnv } from "./auth.ts";

type Env = AuthEnv & { DB?: D1Database };
const role = z.enum(["system_admin", "system_support"]);
const user = z.object({ email: z.string().trim().email().max(254), externalSubject: z.string().trim().min(1).max(255), displayName: z.string().trim().max(200).nullable(), roleId: role, status: z.enum(["active", "suspended"]) }).strict();
const access = z.object({ assignments: z.array(z.object({ tenantId: z.string().min(1), accessMode: z.enum(["read", "delegated"]), permissionIds: z.array(z.string().min(1)).max(50) }).strict()).max(100) }).strict();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store, private" } });

export async function systemAdminRoute(request: Request, env: Env, authorize = requireSystemAdmin): Promise<Response> {
  const principal = await authorize(request, env);
  if (principal instanceof Response) return principal;
  // Defense-in-depth: explicit platform role check
  if (principal.systemRole !== "system_admin") return json({ error: "system_admin_required" }, 403);
  const db = env.DB;
  if (!db) return json({ error: "directory_unavailable" }, 503);
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  const method = request.method;
  const audit = (action: string, id: string, metadata: unknown) => db.prepare("INSERT INTO audit_logs(id,actor,action,target_type,target_id,metadata_json) VALUES(?,?,?,'system_user',?,?)").bind(crypto.randomUUID(), principal.email, action, id, JSON.stringify(metadata));
  try {
    if (method === "GET") {
      const refs: Record<string,string> = { "/api/admin/system-roles": "SELECT id,code,name,description FROM system_roles WHERE active=1 ORDER BY name", "/api/admin/system-permissions": "SELECT id,code,name,description FROM system_permissions WHERE active=1 ORDER BY name", "/api/admin/system-tenants": "SELECT id,slug,name FROM tenants ORDER BY name", "/api/admin/system-users/audit": "SELECT id,actor,action,target_id,metadata_json,created_at FROM audit_logs WHERE target_type='system_user' ORDER BY created_at DESC,id DESC LIMIT 200" };
      if (refs[path]) return json({ items: (await db.prepare(refs[path]).all()).results });
      if (path === "/api/admin/system-users") {
        const items = (await db.prepare("SELECT id,email,external_subject,display_name,role_id,status,created_at,updated_at FROM system_users ORDER BY email").all()).results;
        const assignments = (await db.prepare("SELECT a.id,a.system_user_id,a.tenant_id,a.access_mode,p.permission_id FROM system_user_tenant_access a LEFT JOIN system_user_tenant_permissions p ON p.access_id=a.id ORDER BY a.tenant_id,p.permission_id").all()).results;
        return json({ items, assignments });
      }
    }
    const match = path.match(/^\/api\/admin\/system-users\/([^/]+)(\/access)?$/);
    if (method === "POST" && path === "/api/admin/system-users") {
      const parsed = user.safeParse(await request.json());
      if (!parsed.success) return json({ error: "invalid_input" }, 400);
      const v = parsed.data; const id = crypto.randomUUID();
      await db.batch([db.prepare("INSERT INTO system_users(id,email,external_subject,display_name,role_id,status) VALUES(?,?,?,?,?,?)").bind(id,v.email.toLowerCase(),v.externalSubject,v.displayName,v.roleId,v.status),audit("system_user_created",id,v)]);
      return json({ id },201);
    }
    if (!match || !((method === "PATCH" && !match[2]) || (method === "PUT" && match[2]))) return json({ error: "not_found" },404);
    const id = decodeURIComponent(match[1]);
    const before = await db.prepare("SELECT * FROM system_users WHERE id=?").bind(id).first<{id:string;external_subject:string;email:string;role_id:string;status:string}>();
    if (!before) return json({ error: "user_not_found" },404);
    if (before.external_subject === principal.sub || before.email.toLowerCase() === principal.email.toLowerCase()) return json({ error: "self_edit_forbidden" },403);
    if (method === "PATCH") {
      const parsed = user.partial().strict().safeParse(await request.json());
      if (!parsed.success || !Object.keys(parsed.data).length) return json({ error: "invalid_input" },400);
      const v = parsed.data;
      // Identity is immutable after provisioning; replacement requires a new record.
      if (v.externalSubject !== undefined || v.email !== undefined) return json({ error: "identity_immutable" },400);
      const nextRole = v.roleId ?? before.role_id, nextStatus = v.status ?? before.status;
      const statements = [db.prepare("UPDATE system_users SET display_name=CASE WHEN ? THEN ? ELSE display_name END,role_id=?,status=?,updated_at=datetime('now') WHERE id=?").bind(v.displayName !== undefined ? 1 : 0,v.displayName ?? null,nextRole,nextStatus,id)];
      // The existing assertion table provides a transactional CHECK guard.
      statements.push(db.prepare("INSERT INTO amenity_registry_assertions(valid) SELECT CASE WHEN EXISTS(SELECT 1 FROM system_users WHERE role_id='system_admin' AND status='active') THEN 1 ELSE 0 END"),db.prepare("DELETE FROM amenity_registry_assertions"));
      if (nextRole === "system_admin") statements.push(db.prepare("DELETE FROM system_user_tenant_access WHERE system_user_id=?").bind(id));
      statements.push(audit("system_user_updated",id,{before,changes:v}));
      await db.batch(statements); return json({ id });
    }
    if (before.role_id !== "system_support") return json({ error: "support_role_required" },400);
    const parsed = access.safeParse(await request.json());
    if (!parsed.success) return json({ error: "invalid_input" },400);
    const assignments = parsed.data.assignments;
    if (new Set(assignments.map(a=>a.tenantId)).size !== assignments.length) return json({ error: "duplicate_tenant" },400);
    const tenants = new Set((await db.prepare("SELECT id FROM tenants").all<{id:string}>()).results.map(r=>r.id));
    const permissions = new Set((await db.prepare("SELECT id FROM system_permissions WHERE active=1").all<{id:string}>()).results.map(r=>r.id));
    for (const a of assignments) if (!tenants.has(a.tenantId) || new Set(a.permissionIds).size !== a.permissionIds.length || a.permissionIds.some(p=>!permissions.has(p) || (a.accessMode === "read" && !["tenant.read","audit.read"].includes(p)))) return json({ error: "invalid_assignment" },400);
    const previous = (await db.prepare("SELECT a.tenant_id,a.access_mode,p.permission_id FROM system_user_tenant_access a LEFT JOIN system_user_tenant_permissions p ON p.access_id=a.id WHERE a.system_user_id=?").bind(id).all()).results;
    // Transactional concurrency guard: aborts if the target role was changed concurrently
    const statements = [db.prepare("INSERT INTO amenity_registry_assertions(valid) SELECT CASE WHEN EXISTS(SELECT 1 FROM system_users WHERE id=? AND role_id='system_support') THEN 1 ELSE 0 END").bind(id),db.prepare("DELETE FROM amenity_registry_assertions"),db.prepare("DELETE FROM system_user_tenant_access WHERE system_user_id=?").bind(id)];
    for (const a of assignments) { const aid = crypto.randomUUID(); statements.push(db.prepare("INSERT INTO system_user_tenant_access(id,system_user_id,tenant_id,access_mode) VALUES(?,?,?,?)").bind(aid,id,a.tenantId,a.accessMode)); for (const p of a.permissionIds) statements.push(db.prepare("INSERT INTO system_user_tenant_permissions(access_id,permission_id) VALUES(?,?)").bind(aid,p)); }
    statements.push(audit("system_user_access_updated",id,{before:previous,after:assignments}));
    await db.batch(statements); return json({ id });
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof URIError) return json({ error: "invalid_input" },400);
    if (/UNIQUE constraint/i.test(String(error))) return json({ error: "identity_conflict" },409);
    if (/CHECK constraint/i.test(String(error))) return json({ error: "administrator_or_role_conflict" },409);
    console.warn("[system-admin] operation failed",error); return json({ error: "directory_unavailable" },503);
  }
}
