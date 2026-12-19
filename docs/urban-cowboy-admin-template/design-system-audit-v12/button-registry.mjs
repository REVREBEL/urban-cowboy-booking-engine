export const variants=['primary','secondary','destructive','outline','ghost','link'];
export const exact={'data-c-add':'outline','data-lib-success':'outline','data-lib-error':'outline','data-b-new':'primary','data-b-rooms':'outline','data-b-remove':'destructive','data-e-open':'outline','data-r-go':'outline','data-r-policy-workspace':'outline','data-word-group':'outline','data-copy-inherit':'outline','data-theme-apply':'primary','data-theme-return':'ghost','data-ig-archive':'destructive','data-edit-pin':'outline','data-remove-pin':'destructive','data-r-premove':'destructive','data-r-add-region':'outline','data-r-region-remove':'destructive','data-b-image-remove':'destructive','data-r-remove-image':'destructive','data-avatar-remove':'destructive','data-cancel':'outline'};
export function variant(tag){if(/data-home-booking/.test(tag))return 'outline';if(/id="mockSignIn"/.test(tag))return 'primary';if(/data-home-nav=|data-nav=/.test(tag))return 'link';for(const m of tag.matchAll(/\bdata-[\w-]+/g)){if(Object.hasOwn(exact,m[0]))return exact[m[0]];}return null;}
export function buttonContext(source,offset,tag){
 const tail=source.slice(offset+tag.length,offset+tag.length+4000); const end=tail.indexOf('</button>');
 const body=end>=0&&!/<button\b/.test(tail.slice(0,end))?tail.slice(0,end):'';
 const label=body.includes('${')?'':body.replace(/<[^>]*>/g,'').trim();
 const accessible=tag.match(/aria-label=["']([^"']+)["']/)?.[1]||'';
 const before=source.slice(Math.max(0,offset-30000),offset);
 const fn=[...before.matchAll(/\bfunction\s+([\w$]+)\s*\(/g)].at(-1)?.[1]||'';
 const record=[...before.matchAll(/data-record=["']([^"']+)["']/g)].at(-1)?.[1]||'';
 const heading=[...before.matchAll(/<h[1-4]\b[^>]*>([^<]{1,120})<\/h[1-4]>/g)].at(-1)?.[1]||'';
 return {label:label||accessible,markup:end>=0&&body?tag+body+'</button>':tag,context:[fn?'Function: '+fn:'',record?'Nearby record: '+record:'',heading?'Nearby heading: '+heading:''].filter(Boolean).join(' · ')};
}
// Shared scanner: audit does not depend on whether a correction exists.
export function scanButtons(source){
 const result=[];
 for(const m of source.matchAll(/<button\b(?:"[^"]*"|'[^']*'|[^'">])*?>/gi)){
 const tag=m[0], c=tag.match(/\sclass\s*=\s*(["'])(.*?)\1/s), cls=c?c[2].split(/\s+/):[];
 const ctx=buttonContext(source,m.index,tag);
 const valid=cls.includes('button')&&cls.filter(x=>variants.includes(x)).length===1;
 const specialized=cls.some(x=>['stepper-btn','admin-tab','tab','theme-select-option','theme-select-trigger','lib-tab'].includes(x));
 let v=variant(tag);
 if(/\sdata-close(?:\s|=|>)/.test(tag)&&ctx.label==='Close')v='ghost';
 if(/\stype\s*=\s*["']submit["']/.test(tag)&&ctx.label==='Save draft')v='outline';
 const safe=!c||(!/\$\{|\+/.test(c[2])&&cls.every(x=>['button','btn','small','medium','large','icon',...variants].includes(x)));
 result.push({offset:m.index,tag,c,cls,ctx,valid,specialized,v,safe});
 }return result;
}
export function buttonEdits(source){const edits=[];for(const b of scanButtons(source)){
 if(b.valid||b.specialized||!b.v||!b.safe)continue;
 const cls=b.cls.filter(x=>x&&x!=='btn'&&x!=='button'&&!variants.includes(x));cls.unshift('button',b.v);
 const after=b.c?b.tag.replace(b.c[0],` class=${b.c[1]}${cls.join(' ')}${b.c[1]}`):b.tag.replace(/^<button\b/i,`<button class="${cls.join(' ')}"`);
 if(after!==b.tag)edits.push({offset:b.offset,before:b.tag,after,rule:'DS-005'});
 }return edits;}
