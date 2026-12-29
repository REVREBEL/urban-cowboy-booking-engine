import sys,json,pathlib
from playwright.sync_api import sync_playwright
file=pathlib.Path(sys.argv[1]).resolve(); results=[]; errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox']); page=b.new_page(viewport={'width':1440,'height':1000});page.on('pageerror',lambda e:errors.append(str(e)));page.goto(file.as_uri(),wait_until='domcontentloaded');page.wait_for_timeout(500)
 nav=page.locator('[data-nav]').evaluate_all('(els)=>[...new Set(els.map(e=>e.dataset.nav))]')
 for name in nav:
  try:
   el=page.locator('[data-nav]').filter(has_not=page.locator('nonexistent')).all(); target=next(e for e in el if e.get_attribute('data-nav')==name);target.evaluate('(e)=>e.click()');page.wait_for_timeout(80)
   data=page.evaluate('''()=>({placeholder:[...document.querySelectorAll('p')].some(e=>e.getClientRects().length&&e.textContent==='Layout not yet developed.'),visible:!!document.querySelector('.main')?.getClientRects().length,headings:[...document.querySelectorAll('h1')].filter(e=>e.getClientRects().length).map(e=>e.textContent),gaps:[...document.querySelectorAll('.admin-fields')].filter(e=>e.getClientRects().length).map(e=>({selector:e.className,gap:getComputedStyle(e).rowGap})).filter(e=>parseFloat(e.gap)<24)})''');results.append({'menu':name,**data})
  except Exception as e:results.append({'menu':name,'error':str(e)})
 b.close()
report={'routes':results,'pageErrors':errors};pathlib.Path(__file__).with_name('browser-report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
