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
export function buttonEdits(source){const edits=[];for(const m of source.matchAll(/<button\b(?:"[^"]*"|'[^']*'|[^'">])*?>/g)){const tag=m[0],c=tag.match(/\bclass=(["'])(.*?)\1/);const v=variant(tag);if(c&&(/\$\{|\+/.test(c[2])||!c[2].split(/\s+/).some(x=>x==='button'||x==='btn')))continue;if(!v&&!c)continue;if(!v&&!c?.[2]?.split(/\s+/).some(x=>variants.includes(x)))continue;let cls=c?c[2].split(/\s+/).filter(Boolean):[];const old=cls.find(x=>variants.includes(x));if(old&&cls.includes('button'))continue;cls=cls.filter(x=>x!=='btn'&&x!=='button'&&!variants.includes(x));if(!v&&!old)continue;cls.unshift('button',v||old);const after=c?tag.replace(c[0],`class=${c[1]}${cls.join(' ')}${c[1]}`):tag.replace(/^<button\b/,`<button class="${cls.join(' ')}"`);if(after!==tag)edits.push({offset:m.index,before:tag,after,rule:'DS-005'});}return edits;}
