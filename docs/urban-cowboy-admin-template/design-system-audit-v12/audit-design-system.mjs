import {migrateButtons} from './button-migration.mjs';
import {buttonContext,scanButtons} from './button-registry.mjs';
import {plan,apply} from './remediate.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const config=JSON.parse(fs.readFileSync(path.join(root,'design-system.rules.json'),'utf8')); const rules=config.rules;
const args=process.argv.slice(2), strict=args.includes('--strict'), fix=args.includes('--fix'), dry=args.includes('--dry-run');
const allowed=['--strict','--fix','--dry-run','--audit'];
const files=args.filter(x=>!x.startsWith('--'));
if(!files.length||args.some(x=>x.startsWith('--')&&!allowed.includes(x))){console.error('Usage: node audit-design-system.mjs FILE [--audit|--fix|--dry-run] [--strict]');process.exit(2)}
if(fix&&dry)throw Error('Choose --fix or --dry-run');
const changes=[];
{for(const file of files){const source=fs.readFileSync(file,'utf8');const migrated=migrateButtons(source);const edits=plan(migrated,file,config.remediation);if(migrated!==source)changes.push({file,rule:'DS-005',before:'Legacy or incomplete button component contract',after:'Canonical button CSS and home/login variants'});changes.push(...edits);if(fix&&!dry&&(edits.length||migrated!==source)){const updated=apply(migrated,edits);fs.copyFileSync(file,file+'.bak.'+Date.now(),fs.constants.COPYFILE_EXCL);fs.writeFileSync(file+'.tmp',updated,{flag:'wx'});fs.renameSync(file+'.tmp',file);}}}
fs.writeFileSync(path.join(root,'design-system-changes.json'),JSON.stringify({mode:dry?'dry-run':fix?'fix':'audit',changes},null,2));
console.log(`${changes.length} ${dry?'proposed':fix?'applied':'planned'} corrections`);
const findings=[];
for(const file of files){const source=fs.readFileSync(file,'utf8'); const lines=source.split('\n'); let offset=0;
for(let i=0;i<lines.length;i++){const line=lines[i];for(const rule of rules){if(rule.id==='DS-005')continue;for(const m of line.matchAll(new RegExp(rule.pattern,'g'))){findings.push({rule:rule.id,file:path.basename(file),line:i+1,column:m.index+1,actual:m[0].slice(0,240),...(rule.id==='DS-005'||rule.id==='DS-011'?buttonContext(source,offset+m.index,m[0].split('</button>')[0].match(/^<button[^>]*>/)?.[0]||m[0]):{}),expected:rule.expected,status:'review'});}}offset+=line.length+1;}}
for(const file of files){const source=fs.readFileSync(file,'utf8');for(const b of scanButtons(source)){if(b.valid||b.specialized)continue;const prefix=source.slice(0,b.offset);findings.push({rule:'DS-005',file:path.basename(file),line:prefix.split('\n').length,column:b.offset-prefix.lastIndexOf('\n'),actual:b.tag,...b.ctx,expected:b.v&&b.safe?'Explicit correction: button '+b.v:'Missing or unverified shared variant; manual review',status:'review'});}}
const exceptions=[];
for(let i=findings.length-1;i>=0;i--){const f=findings[i];let reason;
if(f.rule==='DS-004'&&(/textarea/.test(f.actual)||/select-menu/.test(f.actual)||/::after/.test(f.actual)||/opacity:0/.test(f.actual)||/width:16px;height:16px/.test(f.actual)))reason='Specialized dimensions; not standard single-line control';
if(f.rule==='DS-013')reason='Fallback definition; route traversal required';
if(reason){exceptions.push({...f,status:'excluded-from-static-review',reason});findings.splice(i,1);}}
const report={exceptions,plannedCorrections:changes.length,mode:'static candidate scan',files:files.map(x=>path.basename(x)),rules:rules.length,findings,limitations:['Candidates require review for cascade, embedded examples and intentional exceptions. Exclusions are recorded in JSON; route coverage remains a browser task.','No runtime, route traversal or computed-style validation.']};
fs.writeFileSync(path.join(root,'design-system-report.json'),JSON.stringify(report,null,2));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const headers=['Rule','Location','Source context (nearby)','Button label','Actual markup','Expected / reason'];
const table=(items)=>`<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr><tr>${headers.map(h=>`<th><input type="search" aria-label="Filter ${esc(h)}" placeholder="Filter…"></th>`).join('')}</tr></thead><tbody>${items.map(f=>`<tr>${[f.rule,`${f.file}:${f.line}:${f.column}`,f.context||'',f.label||'',f.markup||f.actual,f.reason||f.expected].map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
fs.writeFileSync(path.join(root,'design-system-report.html'),`<!doctype html><meta charset="utf-8"><title>Design system audit V12</title><style>body{font:15px system-ui;margin:24px;color:#222}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left;overflow-wrap:anywhere;vertical-align:top}input{width:100%;box-sizing:border-box;padding:6px}th{background:#f5f5f5}tr[hidden]{display:none}</style><h1>Design system audit V12</h1><p>${findings.length} review candidates · ${exceptions.length} static exclusions · ${rules.length} static rules</p><p>${report.limitations.map(esc).join(' ')} Source context is a nearby static hint, not a verified navigation path.</p><button id="clear">Clear filters</button><p id="count" aria-live="polite"></p>${table(findings)}<h2>Static exclusions</h2>${table(exceptions)}<script>function filter(){let counts=[];document.querySelectorAll('table').forEach(t=>{const q=[...t.querySelectorAll('input')].map(i=>i.value.toLowerCase());const rows=[...t.tBodies[0].rows];rows.forEach(r=>r.hidden=!q.every((v,i)=>r.cells[i].textContent.toLowerCase().includes(v)));counts.push(rows.filter(r=>!r.hidden).length+' of '+rows.length)});document.getElementById('count').textContent='Findings: '+counts[0]+' · Exclusions: '+counts[1]}document.addEventListener('input',filter);document.getElementById('clear').onclick=()=>{document.querySelectorAll('input').forEach(i=>i.value='');filter()};filter();</script>`);
console.log(`${findings.length} review candidates across ${files.length} files`);if(strict&&findings.length)process.exitCode=1;
