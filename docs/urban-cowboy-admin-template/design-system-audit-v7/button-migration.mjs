export function migrateButtons(source){
 let s=source.replace(/\.btn\b/g,'.button').replace(/(\bclass=["'])([^"']*)(["'])/g,(_,a,b,c)=>a+b.replace(/\bbtn\b/g,'button')+c);
 s=s.replace(/<button\b[^>]*>/g,tag=>{
  if(!/id="mockSignIn"|data-home-nav=/.test(tag))return tag;
  const variant=tag.includes('data-home-booking')?'secondary':'primary';
  return tag.replace(/class="[^"]*"/,`class="button ${variant}"`);
 });
 s=s.replace(/<style id="mock-signin-hover">[\s\S]*?<\/style>/g,'');
 s=s.replace(/<style id="canonical-button-variants">[\s\S]*?<\/style>/g,'');
 s=s.replace(/<style id="canonical-button-v7">[\s\S]*?<\/style>/g,'');
 const css=`<style id="canonical-button-v7">
:root{--primary:#333;--primary-foreground:#fff;--secondary:var(--ap-secondary-surface,#f3f3f3);--secondary-foreground:var(--ap-secondary-ink,#171717);--muted:#f3f3f3;--muted-foreground:#666;--accent:#e8e8e8;--accent-foreground:#171717;--destructive:#b91c1c;--destructive-foreground:#fff;--ap-button-primary:var(--primary);--ap-button-primary-foreground:var(--primary-foreground);--ap-button-secondary:var(--secondary);--ap-button-secondary-foreground:var(--secondary-foreground);--ap-button-destructive:var(--destructive);--ap-button-destructive-foreground:var(--destructive-foreground);--ap-button-accent:var(--accent);--ap-button-accent-foreground:var(--accent-foreground);--ap-button-disabled:var(--muted);--ap-button-disabled-foreground:var(--muted-foreground)}
button.button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;font:inherit;font-weight:500;line-height:20px;min-height:var(--button-height-medium,42px);height:auto;padding:0 var(--ap-button-padding,16px)!important;border:var(--ap-button-border-width,1px) solid var(--border,#aaa)!important;border-radius:var(--ap-button-radius,10px)!important;cursor:pointer;transition:background-color .16s,color .16s}
button.button.primary{background:var(--ap-button-primary)!important;color:var(--ap-button-primary-foreground)!important;border-color:var(--ap-button-primary)!important}
button.button.secondary{background:var(--ap-button-secondary)!important;color:var(--ap-button-secondary-foreground)!important}
button.button.destructive{background:var(--ap-button-destructive)!important;color:var(--ap-button-destructive-foreground)!important;border-color:var(--ap-button-destructive)!important}
button.button.outline,button.button.ghost,button.button.link{background:transparent!important;color:var(--ap-button-secondary-foreground)!important}
button.button.ghost,button.button.link{border-color:transparent!important}button.button.link{text-decoration:underline}
button.button:is(.primary,.secondary,.destructive):hover:not(:disabled){filter:brightness(.9)}
button.button:is(.outline,.ghost,.link):hover:not(:disabled){background:var(--ap-button-accent)!important;color:var(--ap-button-accent-foreground)!important}
button.button:focus-visible{outline:2px solid var(--ring,#555);outline-offset:3px}
button.button:disabled{background:var(--ap-button-disabled)!important;color:var(--ap-button-disabled-foreground)!important;border-color:var(--ap-button-disabled)!important;opacity:1!important;cursor:not-allowed;filter:none;box-shadow:none}
.login-panel button.button,.home-actions button.button{min-height:var(--button-height-large,54px);height:var(--button-height-large,54px)}
.collection-table tbody tr:hover button.button.secondary:not(:disabled){background:color-mix(in srgb,var(--ap-button-secondary),var(--ap-button-secondary-foreground) var(--ap-secondary-hover-strength,10%))!important}
.collection-table tbody tr:hover button.button.secondary:hover:not(:disabled){background:color-mix(in srgb,var(--ap-button-secondary),var(--ap-button-secondary-foreground) calc(var(--ap-secondary-hover-strength,10%) * var(--ap-list-hover-multiplier,2)))!important}
</style>`;
 return s.replace('</head>',css+'</head>');
}
