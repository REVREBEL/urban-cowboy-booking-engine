import sys, json, pathlib, os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    options={'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM_PATH'): options['executable_path']=os.environ['CHROMIUM_PATH']
    b=p.chromium.launch(**options)
    page=b.new_page()
    page.set_content(pathlib.Path(sys.argv[1]).read_text(),wait_until='domcontentloaded')
    results=[]
    for selector,variant in [('#mockSignIn','primary'),('[data-home-nav]:not([data-home-booking])','primary'),('[data-home-booking]','secondary')]:
        data=page.locator(selector).first.evaluate('''e=>{const s=getComputedStyle(e);return {classes:[...e.classList],minHeight:parseFloat(s.minHeight),padding:parseFloat(s.paddingLeft),radius:parseFloat(s.borderRadius),borderStyle:s.borderTopStyle,background:s.backgroundColor}}''')
        data['pass']='button' in data['classes'] and variant in data['classes'] and data['minHeight']>=32 and data['padding']>6 and data['borderStyle']=='solid'
        results.append({'selector':selector,**data})
    b.close()
print(json.dumps(results,indent=2))
sys.exit(0 if all(r['pass'] for r in results) else 1)
