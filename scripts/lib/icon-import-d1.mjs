import { createHash, randomUUID } from 'node:crypto';
import { validateSvg } from './svg-validator.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const words = name => new Set(name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean));
function similar(a,b) {
  const x=words(a), y=words(b);
  return x.size && y.size && (a.toLowerCase()===b.toLowerCase() || [...x].filter(w=>y.has(w)).length/Math.max(x.size,y.size)>=0.5);
}
export function createIconImportApi(client, tenant='urban-cowboy', apply=false) {
  const t=q(tenant);
  let items, categories;
  const response=(status,data)=>({status,ok:status>=200&&status<300,data});
  async function load() {
    items=await client.query('SELECT id,name,slug,svg_hash,normalized_svg_hash,svg_content FROM icons WHERE tenant_id='+t);
    categories=await client.query('SELECT id,code FROM sys_content_categories WHERE active=1');
  }
  function check(body) {
    const valid=validateSvg(body.svgContent);
    if (!valid) throw Error('Invalid SVG');
    const h=hash(valid.sanitized), n=hash(valid.normalized);
    const matches=items.flatMap(i=>{
      const matchType=i.svg_hash===h?'exact_svg':i.normalized_svg_hash===n||validateSvg(i.svg_content)?.normalized===valid.normalized?'normalized_svg':similar(body.name,i.name)?'similar_name':null;
      return matchType?[{id:i.id,name:i.name,slug:i.slug,matchType}]:[];
    });
    return {matches,hash:h,normalizedHash:n,valid};
  }
  return async (path,body,method)=>{
    if(path==='/api/admin/icons?status=all') {
      if(!(await client.query('SELECT id FROM tenants WHERE id='+t)).length) throw Error('Tenant not found in target D1');
      await load(); return response(200,{items,categories});
    }
    if(path==='/api/admin/icons/check') return response(200,check(body));
    if(method==='PUT') return response(409,{error:'Direct replacement requires snapshot-safe publication; use Admin for existing icons'});
    if(path!=='/api/admin/icons'||!apply) throw Error('Unexpected or unauthorized import write');
    await load();
    const category=categories.find(c=>c.code===body.category);
    const c=check(body);
    if(!category||!body.name?.trim()||body.name.length>200||body.slug.length>160||body.svgContent.length>100000||!body.isGlobal||body.locationIds.length) return response(400,{error:'invalid_input'});
    if(c.matches.some(m=>m.matchType!=='similar_name')||(c.matches.length&&!body.confirmUnique)) return response(409,{error:'possible_duplicate',matches:c.matches});
    const id=randomUUID();
    const values=[id,tenant,body.name,body.slug,body.category,category.id,c.valid.sanitized,c.hash,c.normalizedHash,c.valid.viewBox].map(q).join(',');
    await client.executeSql('INSERT INTO icons (id,tenant_id,name,slug,category,category_id,svg_content,svg_hash,normalized_svg_hash,view_box,is_global) VALUES ('+values+',1)');
    return response(201,{id,slug:body.slug});
  };
}
