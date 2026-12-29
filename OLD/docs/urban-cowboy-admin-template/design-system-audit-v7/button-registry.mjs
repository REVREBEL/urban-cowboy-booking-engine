export const variants=['primary','secondary','destructive','outline','ghost','link'];
export const exact={'data-b-new':'primary','data-b-rooms':'secondary','data-b-remove':'destructive','data-e-open':'secondary','data-r-go':'secondary','data-r-policy-workspace':'secondary','data-word-group':'secondary','data-copy-inherit':'secondary','data-theme-apply':'primary','data-theme-return':'ghost','data-ig-archive':'destructive','data-edit-pin':'secondary','data-remove-pin':'destructive','data-r-premove':'destructive','data-r-add-region':'secondary','data-r-region-remove':'destructive','data-b-image-remove':'destructive','data-r-remove-image':'destructive','data-avatar-remove':'destructive','data-cancel':'secondary'};
export const actions={new:'primary',add:'primary',publish:'primary',preview:'secondary',discard:'secondary',save:'secondary',edit:'secondary',cancel:'secondary',delete:'destructive',remove:'destructive',back:'ghost'};
export function variant(tag){if(/data-home-booking/.test(tag))return 'secondary';if(/id="mockSignIn"|data-home-nav=/.test(tag))return 'primary';for(const m of tag.matchAll(/\bdata-[\w-]+/g)){if(exact[m[0]])return exact[m[0]];}for(const m of tag.matchAll(/\bdata-[\w-]+/g)){const a=m[0].split('-').at(-1);if(actions[a])return actions[a];}return null;}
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
export function fallbackVariant(tag,label){
 if(/sidebarToggle|actionFeedbackClose|data-(?:word|c)-view|data-e-everyday|data-r-pmove|data-engine-tab|data-copy-tab/.test(tag))return null;
 if(/data-close(?:\s|>)/.test(tag))return 'ghost';
 const l=label.replace(/^＋\s*/,'').trim().toLowerCase();
 if(/^(edit|view|preview|guest preview|save draft|save changes|cancel|discard edits|open content|open wordsmith)$/.test(l))return 'secondary';
 if(/^(publish|create draft|add photos|add hotspot|book now)$/.test(l))return 'primary';
 if(l==='remove logo')return 'destructive';
 if(l==='close'||l==='dismiss')return 'ghost';
 return null;
}
export function buttonEdits(source){const edits=[];for(const m of source.matchAll(/<button\b(?:"[^"]*"|'[^']*'|[^'">])*?>/g)){const tag=m[0],c=tag.match(/\bclass=(["'])(.*?)\1/);const v=variant(tag)||(!c?fallbackVariant(tag,buttonContext(source,m.index,tag).label):null);if(c&&(/\$\{|\+/.test(c[2])||!c[2].split(/\s+/).some(x=>x==='button'||x==='btn')))continue;if(!c&&!v)continue;let cls=c?c[2].split(/\s+/).filter(Boolean):[];const old=cls.find(x=>variants.includes(x));cls=cls.filter(x=>x!=='btn'&&x!=='button'&&!variants.includes(x));cls.unshift('button',v||old||'primary');const after=c?tag.replace(c[0],`class=${c[1]}${cls.join(' ')}${c[1]}`):tag.replace(/^<button\b/,`<button class="${cls.join(' ')}"`);if(after!==tag)edits.push({offset:m.index,before:tag,after,rule:'DS-005'});}return edits;}
