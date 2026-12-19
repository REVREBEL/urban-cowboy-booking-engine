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
{for(const file of files){const source=fs.readFileSync(file,'utf8');const edits=plan(source,file,config.remediation);changes.push(...edits);if(fix&&!dry&&edits.length){const updated=apply(source,edits);fs.copyFileSync(file,file+'.bak.'+Date.now(),fs.constants.COPYFILE_EXCL);fs.writeFileSync(file+'.tmp',updated,{flag:'wx'});fs.renameSync(file+'.tmp',file);}}}
fs.writeFileSync(path.join(root,'design-system-changes.json'),JSON.stringify({mode:dry?'dry-run':fix?'fix':'audit',changes},null,2));
console.log(`${changes.length} ${dry?'proposed':fix?'applied':'planned'} corrections`);
const findings=[];
for(const file of files){const source=fs.readFileSync(file,'utf8'); const lines=source.split('\n'); let offset=0;
for(let i=0;i<lines.length;i++){const line=lines[i];for(const rule of rules){for(const m of line.matchAll(new RegExp(rule.pattern,'g'))){findings.push({rule:rule.id,file:path.basename(file),line:i+1,column:m.index+1,actual:m[0].slice(0,240),expected:rule.expected,status:'review'});}}offset+=line.length+1;}}
const exceptions=[];
for(let i=findings.length-1;i>=0;i--){const f=findings[i];let reason;
if(f.rule==='DS-004'&&(/textarea/.test(f.actual)||/select-menu/.test(f.actual)||/::after/.test(f.actual)||/opacity:0/.test(f.actual)||/width:16px;height:16px/.test(f.actual)))reason='Specialized dimensions; not standard single-line control';
if(f.rule==='DS-013')reason='Fallback definition; route traversal required';
if(reason){exceptions.push({...f,status:'excluded-from-static-review',reason});findings.splice(i,1);}}
const report={exceptions,plannedCorrections:changes.length,mode:'static candidate scan',files:files.map(x=>path.basename(x)),rules:rules.length,findings,limitations:['Candidates require review for cascade, embedded examples and intentional exceptions. Exclusions are recorded in JSON; route coverage remains a browser task.','No runtime, route traversal or computed-style validation.']};
fs.writeFileSync(path.join(root,'design-system-report.json'),JSON.stringify(report,null,2));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
fs.writeFileSync(path.join(root,'design-system-report.html'),`<!doctype html><meta charset="utf-8"><title>Design system audit</title><style>body{font:15px system-ui;margin:40px;color:#222}table{border-collapse:collapse;width:100%}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left;overflow-wrap:anywhere}td{max-width:400px}</style><h1>Design system audit</h1><p>${findings.length} review candidates · ${exceptions.length} static exclusions · ${rules.length} static rules</p><p>${report.limitations.map(esc).join(' ')}</p><table><thead><tr><th>Rule</th><th>Location</th><th>Actual</th><th>Expected</th></tr></thead><tbody>${findings.map(f=>`<tr><td>${esc(f.rule)}</td><td>${esc(f.file)}:${f.line}:${f.column}</td><td>${esc(f.actual)}</td><td>${esc(f.expected)}</td></tr>`).join('')}</tbody></table><h2>Static exclusions</h2><table>${exceptions.map(f=>`<tr><td>${esc(f.rule)}</td><td>${esc(f.file)}:${f.line}:${f.column}</td><td>${esc(f.actual)}</td><td>${esc(f.reason)}</td></tr>`).join('')}</table>`);
console.log(`${findings.length} review candidates across ${files.length} files`);if(strict&&findings.length)process.exitCode=1;
