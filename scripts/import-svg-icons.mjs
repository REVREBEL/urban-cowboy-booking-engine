import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { optimize } from 'svgo';
import { createD1Client } from './lib/d1-rest.mjs';
import { assertApprovedTarget, D1_TARGET, D1_STAGING_TARGET } from './lib/d1-target.mjs';
import { createIconImportApi } from './lib/icon-import-d1.mjs';
import { validateSvg } from './lib/svg-validator.mjs';
const { values: v } = parseArgs({ options: { env:{type:'string',default:'local'}, apply:{type:'boolean'}, manifest:{type:'string'}, report:{type:'string'}, 'confirm-production':{type:'boolean'}, 'allow-similar':{type:'boolean'}, replace:{type:'boolean'} } });
const targets={local:'http://127.0.0.1:3001',staging:'https://book-staging.urbancowboy.revrebel.io',production:'https://be-admin.urbancowboy.revrebel.io'};
if (!Object.hasOwn(targets,v.env)) throw Error('Invalid environment');
if (v.env==='production' && v.apply && !v['confirm-production']) throw Error('Production requires --confirm-production');
if (v.env!=='local' && !v.manifest) throw Error('Remote imports require a reviewed --manifest');
const base=targets[v.env], root=resolve('public/assets/icons');
const hash=s=>createHash('sha256').update(s).digest('hex');
function classify(file){const f=file.toLowerCase();if(f.startsWith('badges/policy/'))return 'policy';if(f.startsWith('badges/features/'))return 'rooms';if(f.startsWith('buildings/'))return 'location';if(/sauna|pool|campfire|trail.head|esopus.creek|game.tables|hammock/.test(f))return 'property';if(/ralph|bowling|restaurant/.test(f))return 'outlet';if(/best.rate|badges\/eligibility\//.test(f))return 'other';if(/^(amenities|detailed|icons-simple|badges\/features)\//.test(f))return 'rooms';return 'other';}
async function walk(dir){const result=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=resolve(dir,e.name);if(e.isDirectory())result.push(...await walk(p));else if(e.isFile()&&/\.svg$/i.test(e.name))result.push(p);}return result.sort();}
const headers={'Content-Type':'application/json',Origin:base};
if(process.env.ICON_IMPORT_COOKIE)headers.Cookie=process.env.ICON_IMPORT_COOKIE;
if(process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET){headers['CF-Access-Client-Id']=process.env.CF_ACCESS_CLIENT_ID;headers['CF-Access-Client-Secret']=process.env.CF_ACCESS_CLIENT_SECRET;}
async function localApi(path,body,method){
  const r=await fetch(base+path,{method:method||(body?'POST':'GET'),headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(30000)});
  const isJson = r.headers.get('content-type')?.includes('application/json');
  let data;
  try {
    data = isJson ? await r.json() : await r.text();
  } catch {
    data = null;
  }
  return {status:r.status,ok:r.ok,data};
}
const api=v.env==='local'?localApi:createIconImportApi(createD1Client(v.env==='production'?D1_TARGET:D1_STAGING_TARGET,assertApprovedTarget('.env').token),'urban-cowboy',Boolean(v.apply));
if(v.env!=='local' && v.replace) throw Error('Remote replacement is not supported by direct import; existing icons are preserved');
const eligible=new Set(['amenities','badges','buildings','detailed','icons-simple']);
function prepareSvg(raw){
  // Never optimize unvalidated input into an accepted SVG.
  const initial=validateSvg(raw);if(!initial)return null;
  const optimized=optimize(initial.sanitized,{multipass:true,plugins:[{name:'preset-default',params:{overrides:{removeViewBox:false,cleanupIds:false,convertPathData:{floatPrecision:3},cleanupNumericValues:{floatPrecision:3}}}},'removeDimensions']}).data;
  return validateSvg(optimized)||initial;
}
const list=await api('/api/admin/icons?status=all');if(!list.ok||list.status!==200||!Array.isArray(list.data?.items))throw Error('Registry read failed: '+list.status);
const categoryCodes=new Set(list.data.categories.map(c=>c.code));
const inventory=[];
for(const path of await walk(root)){const file=relative(root,path);if(!eligible.has(file.split('/')[0])||file.toLowerCase().startsWith('badges/eligibility/'))continue;const raw=await readFile(path,'utf8');const valid=prepareSvg(raw);const slug=basename(path,'.svg').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const category=classify(file);if(!categoryCodes.has(category))throw Error('Unknown system category: '+category);inventory.push({file,slug,name:slug.split('-').map(x=>x[0]?.toUpperCase()+x.slice(1)).join(' '),category,sourceHash:hash(raw),optimizedHash:valid?hash(valid.sanitized):null,originalSize:Buffer.byteLength(raw),size:valid?Buffer.byteLength(valid.sanitized):Buffer.byteLength(raw),reason:!valid?'invalid_svg':valid.sanitized.length>100000?'over_api_limit':null});}
const manifest=v.manifest?JSON.parse(await readFile(v.manifest,'utf8')):inventory;
if(!Array.isArray(manifest))throw Error('Manifest must be an array');
const indexed=new Map(inventory.map(x=>[x.file,x]));
for(const item of manifest){const current=indexed.get(item.file);if(!current||current.sourceHash!==item.sourceHash||current.optimizedHash!==item.optimizedHash)throw Error('Source changed: '+item.file);if(!/^[a-z0-9][a-z0-9-]*$/.test(item.slug)||!categoryCodes.has(item.category))throw Error('Invalid manifest entry: '+item.file);}
if(!v.manifest)await writeFile('svg-icon-import-manifest.json',JSON.stringify(inventory,null,2)+'\n');
const report=[];
const existing=new Map(list.data.items.map(x=>[x.slug,x]));
for(const item of manifest){const current=indexed.get(item.file);const entry={file:item.file,slug:item.slug};try{if(current.reason){report.push({...entry,status:'rejected',reason:current.reason});continue;}const svgContent=prepareSvg(await readFile(resolve(root,item.file),'utf8')).sanitized;const payload={name:item.name,slug:item.slug,category:item.category,svgContent,isGlobal:true,locationIds:[]};const check=await api('/api/admin/icons/check',payload);if(check.status!==200)throw Error('Duplicate check: '+check.status+' '+JSON.stringify(check.data));const matches=check.data.matches??[];if(item.decision==='replace'){if(!v.replace)throw Error('Approved replacement requires --replace');const target=list.data.items.find(x=>x.id===item.targetId);if(!target||target.svg_hash!==item.expectedHash)throw Error('Reviewed target changed');if(matches.some(x=>x.id!==target.id&&x.matchType!=='similar_name'))throw Error('Duplicate artwork belongs to another icon');if(!v.apply){report.push({...entry,status:'replace_ready'});continue;}const r=await api('/api/admin/icons/'+target.id+'/svg',{svgContent,expectedHash:item.expectedHash,category:item.category},'PUT');if(r.status!==200)throw Error('Replace: '+r.status+' '+JSON.stringify(r.data));report.push({...entry,status:r.data.unchanged?'skipped':'replaced',id:target.id});continue;}if(item.decision==='new'&&existing.has(item.slug))throw Error('Approved new slug already exists');if(matches.some(x=>x.matchType!=='similar_name')){report.push({...entry,status:'skipped',reason:'duplicate_svg'});continue;}if(existing.has(item.slug)){const old=existing.get(item.slug);if(!v.replace){report.push({...entry,status:'conflict',reason:'slug_exists'});continue;}if(!v.apply){report.push({...entry,status:'replace_ready'});continue;}const replaced=await api('/api/admin/icons/'+old.id+'/svg',{svgContent,expectedHash:old.svg_hash},'PUT');if(replaced.status!==200)throw Error('Replace: '+replaced.status+' '+JSON.stringify(replaced.data));report.push({...entry,status:replaced.data.unchanged?'skipped':'replaced',id:old.id,snapshotRefreshed:replaced.data.snapshotRefreshed});continue;}if(matches.length&&!v['allow-similar']&&item.decision!=='new'){report.push({...entry,status:'review',reason:'similar_name',matches});continue;}if(!v.apply){report.push({...entry,status:'ready'});continue;}const created=await api('/api/admin/icons',{...payload,confirmUnique:Boolean(v['allow-similar']||item.decision==='new')});if(created.status!==201)throw Error('Create: '+created.status+' '+JSON.stringify(created.data));existing.set(item.slug,created.data);report.push({...entry,status:'imported',id:created.data.id});}catch(e){report.push({...entry,status:'error',reason:e.message});}}
const counts=Object.groupBy(report,x=>x.status);console.log(Object.fromEntries(Object.entries(counts).map(([k,a])=>[k,a.length])));await writeFile(v.report||`svg-icon-import-${v.env}-report.json`,JSON.stringify(report,null,2)+'\n');if(report.some(x=>x.status==='error'))process.exitCode=1;
