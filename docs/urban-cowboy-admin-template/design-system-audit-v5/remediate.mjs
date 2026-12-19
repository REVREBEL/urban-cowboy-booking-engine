import {buttonEdits} from './button-registry.mjs';
export function plan(source,file,config){
 const edits=[];const add=(offset,before,after,rule)=>{if(before===after)return;const prefix=source.slice(0,offset);edits.push({file,rule,offset,line:prefix.split('\n').length,column:offset-prefix.lastIndexOf('\n'),before,after});};
 const mask=m=>m.replace(/[^\n]/g,' ');
 const html=source.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<template\b[^>]*>[\s\S]*?<\/template\s*>/gi,mask);
 const has=t=>new RegExp('(?:^|[;{])\\s*'+t+'\\s*:').test(html);
 for(const block of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)){
 const base=block.index+block[0].indexOf('>')+1,css=block[1].replace(/\/\*[\s\S]*?\*\//g,mask);
 for(const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
 const selector=r[1].trim(),start=base+r.index+r[1].length+1;
 if(!selector||selector.startsWith('@'))continue;
 const field=/^(?:[\w.#\s>:-]+\s)?\.admin-field(?:\s*:\s*not\(\.switch\))?$/.test(selector);
 const fields=/^(?:[\w.#\s>:-]+\s)?\.admin-fields$/.test(selector);
 const row=selector==='.user-field-row';
 const card=selector==='.admin-card';
 const button=/^\.button(?:\.secondary|\.primary)?$/.test(selector);
 const input=/^\.admin-field\s+(?:input|select)$/.test(selector);
 for(const d of r[2].matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)){
 const prop=d[1],v=d[2],pos=start+d.index+d[0].lastIndexOf(v);if(prop.startsWith('--'))continue;
 if(prop==='border-radius')for(const m of v.matchAll(/var\((--[\w-]+)\b/g)){const t=config.radiusAliases[m[1]];if(t&&has(t))add(pos+m.index+4,m[1],t,'DS-009');}
 const literal=v.match(/^\d+px(?=\s*(?:!important)?\s*$)/);let token,rule;
 if(literal){if(field&&['gap','row-gap'].includes(prop)){token='--ap-form-label-gap';rule='DS-003';}if((fields||row)&&['gap','row-gap','column-gap'].includes(prop)){token=prop==='column-gap'?'--ap-form-column-gap':'--ap-form-row-gap';rule='DS-003';if(prop==='gap'&&/grid/.test(r[2])){if(has('--ap-form-column-gap')&&has(token))add(pos,literal[0],`var(${token}) var(--ap-form-column-gap)` ,rule);continue;}}
 if(card&&prop==='padding'&&literal[0]==='36px'){token='--ap-card-padding';rule='DS-007';}
 if(input&&prop==='min-height'){token='--ap-control-height';rule='DS-004';}
 if(token&&has(token))add(pos,literal[0],`var(${token})`,rule);}
 const border=v.match(/^1px(?=\s+solid\b|\s*(?:!important)?\s*$)/);if(border&&['border','border-width'].includes(prop)&&(button||input)&&!selector.includes('.primary')){const t=button?'--ap-button-border-width':'--ap-input-border-width';if(has(t))add(pos,border[0],`var(${t})`,'DS-008');}
 }
 }
 }
 for(const e of buttonEdits(source))add(e.offset,e.before,e.after,e.rule);
 return edits.sort((a,b)=>a.offset-b.offset);
}
export function apply(source,edits){let end=source.length;for(const e of [...edits].reverse()){if(e.offset+e.before.length>end||source.slice(e.offset,e.offset+e.before.length)!==e.before)throw Error('Overlapping or stale edit');source=source.slice(0,e.offset)+e.after+source.slice(e.offset+e.before.length);end=e.offset;}return source;}
