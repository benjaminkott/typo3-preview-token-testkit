// Every way to the next page and every form on the mini site, in a frame with a token. PASS or FAIL per line. The workspace is the one the user is in.
export default async (page0, cfg) => {
  const H=cfg.backend, OWN=cfg.site, USER=cfg.user, out=[]; let failed=0;
  const ctx=await page0.context().browser().newContext({ignoreHTTPSErrors:true,viewport:{width:1500,height:1300}}); const page=await ctx.newPage(); let net=[]; const T0=Date.now(), at=()=>((Date.now()-T0)/1000).toFixed(1)+'s '; const cut=u=>u.replace(/(__t3ct=.{4})[^&]*/,'$1').slice(0,160);
  page.on('response',r=>{ if(r.request().resourceType()==='document'||/preview\/token/.test(r.url())) net.push(at()+r.status()+' '+cut(r.url())); }); page.on('requestfailed',r=>net.push(at()+'failed '+r.failure()?.errorText+' '+cut(r.url())));
  const check=(n,ok,d)=>{ if(!ok) failed++; out.push(`${ok?'PASS':'FAIL'} ${n} -> ${d}${ok?'':' (at '+at().trim()+')'}${ok?'':'\n     '+net.slice(-8).join('\n     ')}`); };
  const limit=(p,ms,n)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error(n+': time limit')),ms))]);
  const state=f=>limit(f.evaluate(()=>({h1:document.querySelector('h1')?.innerText??document.body.innerText.slice(0,80),by:JSON.parse(document.querySelector('#debug')?.textContent??'null')?.preview['authenticated by']??'-',ws:document.querySelector('#ws')?.innerText??'-',url:location.href,res:[...document.querySelectorAll('.result,.error')].map(e=>e.innerText).join(' / ')})),1500,'state').catch(()=>null);
  // In a workspace there is a second frame with the live page, which gets no token
  const site=()=>page.frames().find(f=>f!==page.mainFrame()&&!/ADMCMD_prev=LIVE/.test(f.url())&&(f.url().startsWith(OWN+'/mini')||f.url().startsWith(H+'/mini')));
  const until=async(ok,ms=7000)=>{ const end=Date.now()+ms; let s=null; while(Date.now()<end){ const f=site(); s=f?await state(f):null; if(s&&ok(s)) return s; await page.waitForTimeout(200); } return s; };
  const text=s=>s?`"${s.h1}" by ${s.by}, workspace ${s.ws}${s.res?', '+s.res:''}`:'nothing'; let ws;
  try { await page.goto(H+'/typo3/'); await page.fill('#t3-username',USER); await page.fill('#t3-password',cfg.password); await page.click('#t3-login-submit'); await page.waitForURL(/typo3\/(main|module)/,{timeout:15000});
    const module=async(id,h1)=>{ await page.goto(H+'/typo3/module/page-preview?languages[0]=0&id='+id); const s=await until(s=>s.h1===h1); if(s?.h1!==h1) throw new Error('module shows '+text(s)); ws??=s.ws; await page.waitForTimeout(400); };
    const NAV='Navigation hidden page', good=h=>s=>s.h1===h&&s.by==='token'&&s.ws===ws;
    for(const id of ['link','link-anchor','shortcut','redirect-record','link-top','script','script-replace','script-form']) { await module(9252,NAV); await site().click('#'+id); const s=await until(good('Hidden')); check('#'+id,!!s&&good('Hidden')(s),text(s)); }
    await module(9252,NAV); await site().click('#redirect-visible'); let v=await until(good('Visible')); check('#redirect-visible',!!v&&good('Visible')(v),text(v));
    await module(9252,NAV); const before=site().url(); await site().click('#anchor-only'); await page.waitForTimeout(800); let s=await state(site()); check('#anchor-only stays on the page',good(NAV)(s)&&s.url.split('#')[0]===before.split('#')[0],text(s));
    await site().click('#reload'); await page.waitForTimeout(800); s=await until(good(NAV)); check('#reload',!!s&&good(NAV)(s),text(s));
    await module(9252,NAV); await site().click('#link'); await until(good('Hidden')); await site().evaluate(()=>history.back()); s=await until(good(NAV)); check('back after a link',!!s&&good(NAV)(s),text(s));
    await module(9252,NAV); const [tab]=await Promise.all([ctx.waitForEvent('page',{timeout:6000}),site().click('#link-blank')]); await tab.waitForLoadState(); await tab.waitForTimeout(500); s=await state(tab.mainFrame()); check('#link-blank: a new tab is no preview',s?.by!=='token'&&!/__t3ct/.test(tab.url())&&s?.h1!=='Hidden',text(s)); await tab.close();
    await module(9252,NAV); await site().click('#other-host'); await page.waitForTimeout(3000); s=site()?await state(site()):null; check('#other-host: the frame opens the host of the backend without a token, the backend stays open',s?.by!=='token'&&/\/typo3\//.test(page.url()),text(s));
    const FORM='Forms hidden page', name='Ada & Grace <3', message='50 % + grüße? #1=x';
    for(const [id,label,empty] of [['get','GET'],['post','POST'],['redirect','SAVED after redirect'],['post','ERROR',true]]) { await module(9254,FORM); const form=site().locator('#'+id); await form.locator('input[type=text]').fill(empty?'':name); await form.locator('select').selectOption('live'); await form.locator('textarea').fill(message); await form.locator('input[type=submit]').click();
      const want=empty?/^ERROR/:null, ok=s=>good(FORM)(s)&&(empty?want.test(s.res):s.res===`${label}: name=[${name}] topic=[live] message=[${message}]`); s=await until(ok); check(`form #${id}${empty?' with a missing name':''}`,!!s&&ok(s),text(s)); }
  } catch(e) { check('run completed',false,e.message.split('\n')[0]); } finally { await ctx.close(); }
  return `${USER}, workspace ${ws}: ${failed===0?'ALL PASS':failed+' FAILED'}\n`+out.join('\n');
}
