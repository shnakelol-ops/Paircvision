import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
for (const [name,url,w,h] of [['baseline_classic_internal','http://127.0.0.1:5199/internal/goal-view?goalview&capture',900,1200],['baseline_classic_slate','http://127.0.0.1:5199/internal/goal-view?goalview&board=slate&capture',900,1200]]) {
  const p = await b.newPage({ viewport:{width:w,height:h}});
  p.on('pageerror',e=>console.log('err',e.message));
  await p.goto(url); await p.waitForTimeout(14000);
  await p.screenshot({ path: 'out/'+name+'.png' }); console.log('shot',name); await p.close();
}
await b.close();
