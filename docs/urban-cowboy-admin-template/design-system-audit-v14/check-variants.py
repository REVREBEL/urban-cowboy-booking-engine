import sys,json,os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']); page=b.new_page()
 page.set_content(open(sys.argv[1]).read(),wait_until='domcontentloaded')
 page.evaluate('''()=>{const d=document.createElement('div');d.style='position:fixed;top:0;left:0;z-index:999999;background:white;padding:20px';d.innerHTML=['primary','secondary','destructive','outline','ghost','link'].map(v=>`<button class="button ${v}" id="test-${v}">${v}</button>`).join('')+'<div class="stepper"><button class="stepper-btn" id="test-step">+</button></div>';document.body.append(d)}''')
 def style(loc):return loc.evaluate('e=>{let s=getComputedStyle(e);return {height:e.getBoundingClientRect().height,bg:s.backgroundColor,color:s.color,filter:s.filter,shadow:s.boxShadow,decoration:s.textDecorationLine,radius:s.borderRadius}}')
 results={}
 for v in ['primary','secondary','destructive','outline','ghost','link','step']:
  loc=page.locator('#test-'+v);page.mouse.move(900,700);page.wait_for_timeout(200);before=style(loc);loc.hover();page.wait_for_timeout(250);results[v]={'default':before,'hover':style(loc)}
 results['sidebar']=page.locator('.side nav').first.evaluate('e=>({scrollbar:getComputedStyle(e).scrollbarWidth,overflow:getComputedStyle(e).overflowY})')
 print(json.dumps(results,indent=2));b.close()
