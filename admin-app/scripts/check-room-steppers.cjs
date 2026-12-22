const { chromium } = require("playwright");
(async()=>{
  const b=await chromium.launch({headless:true});
  const p=await b.newPage();
  await p.goto("http://127.0.0.1:3001/rooms",{waitUntil:"networkidle"});
  await p.getByRole("button",{name:/^Open room /}).first().click();
  await p.waitForTimeout(300);
  const buttons=await p.locator("button").evaluateAll((els)=>els.map((el)=>({
    text:(el.textContent||"").trim(),
    aria:el.getAttribute("aria-label"),
    title:el.getAttribute("title")
  })).filter((x)=>/bed/i.test((x.text||"")+" "+(x.aria||"")+" "+(x.title||""))));
  console.log(JSON.stringify(buttons,null,2));
  await b.close();
})();