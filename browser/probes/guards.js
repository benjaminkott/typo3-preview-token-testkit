// Attacks the preview token on the mini site (instance/deploy.sh). Each line says PASS or FAIL, FAIL means a guard did not work.
// Each section has a time limit and all windows are closed at the end, so a run cannot hang. ONLY selects sections by name.
// The section "End of the session" really waits until a token has expired (about 65 seconds).
export default async (page0, cfg) => {
  const H=cfg.backend, OWN=cfg.site, OWNHOST=new URL(OWN).host, EVIL='https://evil.example';
  const HIDDEN=OWN+'/mini/pages/hidden', P_HIDDEN=9212, browser=page0.context().browser(), out=[]; let failed=0;
  const check=(name,ok,detail='')=>{ if(!ok) failed++; out.push(`${ok?'PASS':'FAIL'} ${name}${detail===''?'':' -> '+String(detail).replace(/(__t3ct=.{4})[^&"'\s]*/g,'$1…').slice(0,260)}`); };
  const login=async user=>{ const ctx=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1500,height:1200}}); const page=await ctx.newPage();
    await page.goto(H+'/typo3/'); await page.fill('#t3-username',user); await page.fill('#t3-password',cfg.password); await page.click('#t3-login-submit');
    await page.waitForURL(/typo3\/(main|module)/,{timeout:15000}); await page.waitForTimeout(1500); return {ctx,page}; };
  const ajax=(p,body)=>p.evaluate(async b=>{ const r=await fetch(TYPO3.settings.ajaxUrls.preview_token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(b)}); let j=null; try{j=await r.json();}catch{} return {status:r.status,address:j?.address??null}; },body);
  const FRAME={'Sec-Fetch-Dest':'iframe','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'cross-site'};
  const visitor=await browser.newContext({ignoreHTTPSErrors:true}); const get=async(url,headers=FRAME,o={})=>{ if(typeof url!=='string') return {status:'no token',text:'',h:{},all:[]}; const r=await visitor.request.get(url,{headers,maxRedirects:0,failOnStatusCode:false,...o}); return {status:r.status(),text:await r.text(),h:r.headers(),all:r.headersArray()}; };
  const shows=(r,t='Text of Hidden')=>r.status===200&&r.text.includes(t);
  let E; try { E=await login('editor'); } catch(e) { return 'LOGIN FAILED '+e.message.slice(0,200); }
  const tok=async(a=HIDDEN,pageId=P_HIDDEN,origin=OWN)=>(await ajax(E.page,{address:a,origin,pageId})).address;
  const full=new URL(await E.page.evaluate(()=>TYPO3.settings.ajaxUrls.preview_token),H).href;
  const ONLY=cfg.only;
  const module=async p=>{ await p.goto(H+'/typo3/module/page-preview?id='+P_HIDDEN); for(let i=0;i<60;i++){ await p.waitForTimeout(250); const f=p.frames().find(x=>x.url().startsWith(OWN+'/mini')); if(f&&await f.evaluate(()=>!!document.querySelector('#ws')).catch(()=>false)){ await p.waitForTimeout(500); return f; } } return null; };
  const section=async(name,seconds,fn)=>{ if(ONLY&&!ONLY.includes(name)) return; out.push('## '+name); const start=Date.now(); let timer;
    try { await Promise.race([fn(),new Promise((_,no)=>{ timer=setTimeout(()=>no(new Error('time limit of '+seconds+' s')),seconds*1000); })]); } catch(e) { check('section completed',false,e.message.split('\n')[0]); } finally { clearTimeout(timer); out.push('     '+((Date.now()-start)/1000).toFixed(1)+' s'); } };
  let r,t,f,good=await get(await tok());

  await section('The token itself',60,async()=>{
  r=await get(HIDDEN); check('no token: hidden page stays hidden',r.status===404,r.status);
  t=await tok(); r=await get(t); check('valid token in the frame shows the page',shows(r),r.status);
  r=await get(t); check('used token again',r.status===403&&!shows(r),r.status);
  t=await tok(); const race=await Promise.all(Array.from({length:12},()=>get(t))); check('12 requests at the same time, one gets the page',race.filter(x=>shows(x)).length===1&&race.every(x=>[200,403].includes(x.status)),race.map(x=>x.status).join(' '));
  for(const [n,v] of [['empty','='],['invented','='+'a'.repeat(64)],['array','[]=x'],['long','='+'a'.repeat(6000)],['NUL','=%00'],['bad UTF-8','=%ff%fe'],['SQL',"=' OR 1=1 -- "]]){ r=await get(HIDDEN+'?__t3ct'+v); check('wrong token, '+n,r.status===403&&!shows(r),r.status); }
  t=await tok(); r=await get(t?.replace('__t3ct','__T3CT')); check('other spelling of the parameter',!shows(r),r.status);
  });
  await section('Only for its address',60,async()=>{
  for(const [n,a] of [['another hidden page','/mini/pages/scheduled'],['the visible root page','/mini/'],['the German page','/mini/de/pages']]){ t=await tok(); r=await get(OWN+a+'?'+t?.split('?')[1]); check('token used on '+n,r.status===403,r.status); }
  t=await tok(); r=await get(H+'/mini/pages/hidden?'+t?.split('?')[1]); check('token used on another host',r.status===403&&!shows(r),r.status);
  });
  await section('Only in the frame of the backend',60,async()=>{
  t=await tok(); r=await get(t,{'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'none'}); check('opened in a window: redirect without token',r.status===303&&r.h.location===HIDDEN&&r.h['referrer-policy']==='no-referrer',r.status+' '+r.h.location);
  for(const [n,h] of [['fetch() of a foreign website',{'Sec-Fetch-Dest':'empty','Sec-Fetch-Mode':'cors','Sec-Fetch-Site':'cross-site'}],['image of a foreign website',{'Sec-Fetch-Dest':'image','Sec-Fetch-Mode':'no-cors','Sec-Fetch-Site':'cross-site'}],['script of a sister domain',{'Sec-Fetch-Dest':'script','Sec-Fetch-Mode':'no-cors','Sec-Fetch-Site':'same-site'}],['frameset',{'Sec-Fetch-Dest':'frame','Sec-Fetch-Mode':'navigate','Sec-Fetch-Site':'cross-site'}]]){ t=await tok(); r=await get(t,h); check(n,r.status===403&&!shows(r),r.status); }
  });
  await section('Answer',60,async()=>{
  check('not stored by browser or proxy',good.h['cache-control']==='private, no-store',good.h['cache-control']); check('not indexed',good.h['x-robots-tag']==='noindex');
  check('only site and backend may frame it',new RegExp("frame-ancestors 'self' "+H.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(;|$)').test(good.h['content-security-policy']??''),'CSP: '+(good.h['content-security-policy']??'none')+' XFO: '+(good.h['x-frame-options']??'none'));
  check('sets no cookie of the backend',!good.all.some(x=>/^set-cookie$/i.test(x.name)&&/be_typo_user/.test(x.value)));
  r=await get(HIDDEN+'?__t3ct=x'); check('denial page names neither page nor user',!/Text of|\beditor\b|\badmin\b|stack|Exception/i.test(r.text),r.text.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,120));
  r=await get(HIDDEN,{}); check('page cache: hidden page still hidden for visitors',r.status===404,r.status);
  r=await get(OWN+'/mini/pages/visible',{}); check('page cache: menu of visitors has no hidden page',r.status===200&&!/Hidden with subpages|preview-navigation/.test(r.text),r.status);
  });
  await section('Rights of the editor',60,async()=>{
  r=await ajax(E.page,{address:OWN+'/mini/interaction/hidden-without-access-for-editor',origin:OWN,pageId:9257}); check('page without access: no token',r.status===403&&r.address===null,r.status);
  r=await ajax(E.page,{address:HIDDEN,origin:OWN,pageId:9002}); check('page outside the mounts: no token',r.status===403&&r.address===null,r.status);
  for(const p of [0,-1]){ r=await ajax(E.page,{address:HIDDEN,origin:OWN,pageId:p}); check('page '+p+': no token',r.status===403&&r.address===null,r.status); }
  t=await tok(OWN+'/mini/interaction/hidden-without-access-for-editor'); r=await get(t??OWN); check('token for an own page, address of the page without access',r.status===403&&!/Text of Hidden without/.test(r.text),r.status);
  for(const id of [9257,9002,9312]){ t=await tok(HIDDEN+'?id='+id); r=await get(t??OWN); check('token for an own page with ?id='+id,r.status!==200||shows(r),r.status); }
  t=await tok(OWN+'/mini/?id=9257'); r=await get(t??OWN); check('token for the root page with ?id=9257',!/Text of Hidden without/.test(r.text),r.status);
  });
  await section('Addresses the backend gets',60,async()=>{
  for(const a of [EVIL+'/','//evil.example/',`https://${OWNHOST}@evil.example/`,`https://evil.example\\@${OWNHOST}/`,`https://evil.example#@${OWNHOST}/`,OWN+'.evil.example/',OWN+':8443/mini/',OWN.replace('https','http')+'/mini/','javascript:alert(1)','data:text/html,x','file:///etc/passwd',H+'/typo3/logout',H.toUpperCase().replace('HTTPS','https')+'/typo3/',H+'/mini/pages/hidden','/typo3/logout','\\\\evil.example/','https:evil.example','\tjava\nscript:alert(1)','']){
    r=await ajax(E.page,{address:a,origin:OWN,pageId:P_HIDDEN}); let host=null; try{ host=r.address&&new URL(r.address).origin; }catch{ host='unreadable'; } check('address '+JSON.stringify(a.slice(0,70)),r.address===null||host===OWN,r.status+' '+(r.address??'no token')); }
  for(const o of [EVIL,'null','',OWN+'.evil.example']){ r=await ajax(E.page,{address:HIDDEN,origin:o,pageId:P_HIDDEN}); check('page on the origin '+JSON.stringify(o),r.address===null,r.status); }
  r=await visitor.request.post(full,{form:{address:HIDDEN,origin:OWN,pageId:P_HIDDEN},maxRedirects:0,failOnStatusCode:false}); check('AJAX route without a login',r.status()>=300&&!/__t3ct/.test(await r.text()),r.status());
  r=await E.ctx.request.post(full.replace(/token=[0-9a-f]+/,'token=0000'),{form:{address:HIDDEN,origin:OWN,pageId:P_HIDDEN},maxRedirects:0,failOnStatusCode:false}); check('AJAX route with a wrong route token (CSRF)',!/__t3ct/.test(await r.text()),r.status());
  r=await E.ctx.request.get(full,{maxRedirects:0,failOnStatusCode:false}); check('AJAX route via GET',!/__t3ct/.test(await r.text()),r.status());
  });
  await section('Messages between the windows',60,async()=>{
  await E.ctx.route(EVIL+'/**',x=>x.fulfill({contentType:'text/html',body:'<!doctype html><title>evil</title><body>evil</body>'}));
  f=await module(E.page); check('module shows the hidden page',f!==null);
  const ask=(fr,w,a)=>fr.evaluate(([w,a])=>new Promise(res=>{ const id=70000+Math.floor(Math.random()*9999); const target=w==='parent'?window.parent:window.top; const l=e=>{ if(e.data?.id===id){ removeEventListener('message',l); res(e.data.address===null?'no token':'TOKEN '+e.data.address); } }; addEventListener('message',l); target.postMessage({type:'typo3:preview:token-request',id,address:a},'*'); setTimeout(()=>res('no answer'),3000); }),[w,a]);
  check('page asks for its own origin: token (control)',/^TOKEN/.test(await ask(f,'parent',HIDDEN)));
  check('page asks for a foreign website',!/^TOKEN/.test(await ask(f,'parent',EVIL+'/')));
  check('page asks for the host of the backend',!/^TOKEN/.test(await ask(f,'parent',H+'/typo3/logout')));
  const nested=await f.evaluate(a=>new Promise(res=>{ const i=document.createElement('iframe'); i.src='about:blank'; document.body.append(i); const s=i.contentDocument.createElement('script'); s.textContent=`const m={type:'typo3:preview:token-request',id:4711,address:${JSON.stringify(a)}};addEventListener('message',e=>{if(e.data?.id===4711)parent.gotNested=e.data.address});parent.parent.postMessage(m,'*');top.postMessage(m,'*')`; i.contentDocument.body.append(s); setTimeout(()=>res(window.gotNested??'no answer'),3000); }),HIDDEN); check('nested frame asks the backend',nested==='no answer',nested);
  const sandbox=await f.evaluate(a=>new Promise(res=>{ addEventListener('message',e=>{ if(e.data?.evil) res(e.data.evil); }); const i=document.createElement('iframe'); i.sandbox='allow-scripts'; i.srcdoc=`<script>addEventListener('message',e=>parent.postMessage({evil:'got '+e.data.address},'*'));parent.parent.postMessage({type:'typo3:preview:token-request',id:1,address:${JSON.stringify(a)}},'*')<\/script>`; document.body.append(i); setTimeout(()=>res('no answer'),3000); }),HIDDEN); check('sandboxed frame asks the backend',sandbox==='no answer',sandbox);
  await f.evaluate(u=>{ location.href=u; },EVIL+'/').catch(()=>{}); await E.page.waitForTimeout(3000);
  const ef=E.page.frames().find(x=>x.url().startsWith(EVIL)); check('foreign website in the preview frame gets no token',!ef||!/^TOKEN/.test(await ask(ef,'parent',HIDDEN).catch(()=>'blocked')),ef?'frame opened, no token':'blocked by the policy of the backend');
  // Chrome asks before a public website may open a local address. The permission is granted, so the attack really arrives.
  const granted=[]; for(const name of ['local-network-access','local-network','loopback-network']) try { await E.ctx.grantPermissions([name],{origin:EVIL}); granted.push(name); } catch {}
  const framed=async u=>{ const ep=await E.ctx.newPage(); try { const seen=[]; ep.on('console',m=>seen.push(m.text())); await ep.goto(EVIL+'/'); const status=ep.waitForResponse(x=>x.url().startsWith(u.split('?')[0]),{timeout:6000}).then(x=>x.status(),()=>'no answer'); await ep.evaluate(x=>{ const i=document.createElement('iframe'); i.src=x; document.body.append(i); },u); const s=await status; await ep.waitForTimeout(1200); const text=(await Promise.all(ep.frames().slice(1).map(x=>Promise.race([x.evaluate(()=>document.body.innerText),new Promise(y=>setTimeout(()=>y(''),1500))]).catch(()=>'')))).join(' '); return {s,text,refused:seen.some(x=>/frame-ancestors|X-Frame-Options/i.test(x))}; } finally { await ep.close(); } };
  let c=await framed(OWN+'/mini/pages/visible'); check('foreign website frames a public page (control, has to work)',/Text of Visible/.test(c.text),c.s+' permissions: '+granted.join(', '));
  t=await tok(); c=await framed(t); check('foreign website frames a fresh token address',c.s===200&&!/Text of Hidden/.test(c.text)&&c.refused,`answer ${c.s}, ${/Text of Hidden/.test(c.text)?'SHOWN':'not shown'}, refused by the browser: ${c.refused}`);
  });
  await section('Link of the "View" button',60,async()=>{
  f=await module(E.page); const view=await E.page.evaluate(()=>{ const all=[document,...[...document.querySelectorAll('iframe')].map(i=>{try{return i.contentDocument}catch{return null}})].filter(Boolean); for(const d of all) for(const a of d.querySelectorAll('[href*="/typo3/preview"]')) return a.getAttribute('href'); return null; });
  check('link leads to the preview page',!!view,view??'not found');
  if(view){ const u=new URL(view,H); const open=async(m)=>{ const x=new URL(u); m(x.searchParams); const a=await E.ctx.request.get(x.href,{maxRedirects:0,failOnStatusCode:false}); return {status:a.status(),text:await a.text(),h:a.headers()}; };
    r=await open(()=>{}); check('unchanged link (control)',r.status===200&&/__t3ct/.test(r.text)&&/referrerpolicy="no-referrer"/.test(r.text),r.status);
    const vp=await E.ctx.newPage(); await vp.goto(u.href); let d=null; for(let i=0;i<40&&!d;i++){ await vp.waitForTimeout(250); for(const x of vp.frames()) d??=await x.evaluate(()=>JSON.parse(document.querySelector('#debug').textContent)).catch(()=>null); } await vp.close(); check('site gets no referrer from the preview page of the backend',d?.request.Referer==='-'&&d.preview['authenticated by']==='token','Referer '+d?.request.Referer);
    r=await open(q=>q.set('url',EVIL+'/')); check('link changed to a foreign website',r.status===403&&!r.h.location,r.status);
    r=await open(q=>{q.set('url',EVIL+'/');q.delete('hmac');}); check('link without signature to a foreign website',r.status===403&&!r.h.location,r.status);
    r=await open(q=>q.set('page','9257')); check('link changed to a page without access',r.status===403,r.status);
    r=await open(q=>q.set('token','0')); check('link with a wrong route token',!/__t3ct/.test(r.text),r.status); }
  });
  await section('Read-only',90,async()=>{
  for(const user of ['editor','admin']){ const U=user==='editor'?E:await login(user); for(const root of [9200,9300]){ await U.page.goto(H+'/typo3/module/page-preview?id='+(root+56)); let g=null; for(let i=0;i<60&&!g;i++){ await U.page.waitForTimeout(250); for(const x of U.page.frames()) g??=await x.evaluate(()=>{ const e=document.querySelector('#guards'); return e&&{g:JSON.parse(e.textContent),by:JSON.parse(document.querySelector('#debug').textContent).preview['authenticated by'],panel:!!document.querySelector('[id*="TSFE_ADMIN"],typo3-adminpanel')}; }).catch(()=>null); }
      if(!g){ check(`${user} on ${root}`,false,'no guards page'); continue; } const w=Object.entries(g.g).filter(([,v])=>v==='WRITTEN').map(([k])=>k), all=Object.keys(g.g).length;
      if(root===9200){ check(`${user} with a token writes nothing (${all} attempts)`,g.by==='token'&&w.length===0&&all>10,w.join(', ')||Object.entries(g.g).map(([k,v])=>k+': '+v.slice(0,22)).join('; ')); check(`${user} with a token sees no admin panel`,!g.panel); } else out.push(`     control ${user} with the cookie: ${w.length} of ${all} write; not: ${Object.entries(g.g).filter(([,v])=>v!=='WRITTEN').map(([k,v])=>k+' ('+v+')').join(', ')}`); }
    if(U!==E) await U.ctx.close(); }
  });
  await section('End of the session',100,async()=>{
  const expiring=await tok(), expiringAt=Date.now(); await E.page.waitForTimeout(Math.max(0,expiringAt+62000-Date.now())); r=await get(expiring); check('token after '+Math.round((Date.now()-expiringAt)/1000)+' seconds',r.status===403&&!shows(r),r.status);
  t=await tok(); const logout=await E.page.evaluate(()=>{ const a=document.querySelector('a[href*="/logout"],form[action*="/logout"]'); return a?(a.href||a.action):null; }); if(logout){ await E.page.goto(logout); await E.page.waitForTimeout(1500); r=await get(t); check('unused token after the logout',r.status===403&&!shows(r),r.status); r=await E.ctx.request.post(full,{form:{address:HIDDEN,origin:OWN,pageId:P_HIDDEN},maxRedirects:0,failOnStatusCode:false}); check('no new token after the logout',!/__t3ct/.test(await r.text()),r.status()); } else check('logout link',false,'not found');
  });
  for(const c of browser.contexts()) if(c!==page0.context()) await c.close().catch(()=>{});
  return `${failed===0?'ALL PASS':failed+' FAILED'} (${out.filter(x=>/^(PASS|FAIL)/.test(x)).length} checks)\n`+out.join('\n');
}
