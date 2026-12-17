// Compares the preview with a token and the preview with the cookie for each page of the mini site (instance/deploy.sh).
// Returns only differences and what the preview shows. The workspace is the one the user is in, see instance/workspace.sh.
export default async (page0, cfg) => {
  const H=cfg.backend, OWN=cfg.site, USER=cfg.user;
  const out=[];
  const ctx=await page0.context().browser().newContext({ignoreHTTPSErrors:true,viewport:{width:1500,height:1300}});
  const page=await ctx.newPage(); const status={};
  page.on('response',r=>{ if(r.request().resourceType()==='document') status[r.url().replace(/#.*/,'')]=r.status(); });
  await page.goto(H+'/typo3/'); await page.fill('#t3-username',USER); await page.fill('#t3-password',cfg.password); await page.click('#t3-login-submit');
  try { await page.waitForURL(/typo3\/(main|module)/,{timeout:15000}); } catch { const t=await page.evaluate(()=>document.body.innerText.slice(0,300)); await ctx.close(); return 'LOGIN FAILED: '+t; }
  const read=async(uid,lang)=>{
    await page.goto(H+'/typo3/module/page-preview?id='+uid+'&languages[0]='+lang);
    const own=uid<9300, find=()=>page.frames().filter(f=>f.url().startsWith(own?OWN+'/mini':H+'/mini')&&!/ADMCMD_prev=LIVE/.test(f.url()));
    let f=null; for(let i=0;i<60&&!f;i++){ await page.waitForTimeout(250); f=find().find(x=>!lang||/\/mini\/de\//.test(x.url())); }
    if(!f) return {none:'no frame'};
    await f.waitForLoadState('load').catch(()=>{}); await page.waitForTimeout(300); f=find()[0]??f;
    const d=await f.evaluate(()=>{ const T=e=>(e?.textContent??'').replace(/\s+/g,' ').trim(), tree=u=>[...(u?.children??[])].map(li=>{const a=li.querySelector(':scope > a'),s=li.querySelector(':scope > ul');return T(a)+(s?'{'+tree(s)+'}':'');}).join(', ');
      if(!document.querySelector('#ws')) return {body:T(document.body).replace(/Request: \w+.*/,'').slice(0,160)};
      document.querySelectorAll('img').forEach(i=>i.loading='eager');
      const dbg=JSON.parse(document.querySelector('#debug').textContent);
      return {dbg,ws:T(document.querySelector('#ws')),h1:T(document.querySelector('h1')),menu:tree(document.querySelector('#main-menu > ul')),breadcrumb:tree(document.querySelector('.breadcrumb > ul')),languages:T(document.querySelector('.languages')),elements:[...document.querySelectorAll('main .frame')].map(e=>T(e.querySelector('header'))+(/Workspace text/.test(e.textContent)?' [changed]':'')+(e.querySelector('img')?' [image '+(new URL(e.querySelector('img').src).pathname.includes('_processed_')?'cropped':'original')+']':'')).join(' | ')}; });
    d.status=status[f.url().replace(/#.*/,'')]; const token=/__t3ct=/.test(f.url()); return {d,token};
  };
  const OFF=[0,11,12,13,14,15,16,17,18,19,20,31,32,33,34,35,36,41,42,43,44,52,54,57,61,62,63];
  // These values have to differ, because the two ways to the preview differ
  const clean=(d,peer)=>{ if(!d?.dbg) return d; const g=structuredClone(d.dbg); for(const k of ['authenticated by','backend window','token is for','workspace keyword (ADMCMD_prev)']) delete g.preview[k]; delete g['backend user'].class; for(const k of ['address','Sec-Fetch-Site','Referer','cookies']) delete g.request[k]; delete g.page.site; delete g['what is visible'].date; delete g['cache and version']['why not']; delete g['cache and version'].checkout;
    // A visitor sees the page, so the address has no token and no backend user. With a token the user is read-only and nothing is cached.
    const by=d.dbg.preview['authenticated by']; if(by.startsWith('nobody')||peer?.startsWith('nobody')) { delete g['backend user']; delete g['cache and version']['page cache allowed']; } else { if(by==='token'&&(g['backend user']['may edit this page']||g['cache and version']['page cache allowed'])) g.GUARD='token user may write or page is cached'; delete g['backend user']['may edit this page']; delete g['cache and version']['page cache allowed']; } for(const k of ['uid','uid of the version','uid of the translation']) g.page[k]=g.page[k]>0; return {...d,dbg:g}; };
  const same=s=>String(JSON.stringify(s)).replace(/Mini site \((own host, token|backend host, cookie)\)/g,'ROOT');
  let equal=0, menus=new Map();
  const PART=cfg.part, ALL=[...OFF.map(o=>[o,0]),[61,1],[62,1],[63,1]];
  for(const [o,l] of PART?ALL.slice(...PART):ALL){ const t=await read(9200+o,l), c=await read(9300+o,l), n=o+(l?' de':'');
    const by=x=>x.d?.dbg?.preview['authenticated by'], a=clean(t.d??t,by(c)), b=clean(c.d??c,by(t));
    if(same(a)!==same(b)){ const diff=[]; const walk=(x,y,p)=>{ if(x&&y&&typeof x==='object'&&typeof y==='object'&&!Array.isArray(x)){ for(const k of new Set([...Object.keys(x),...Object.keys(y)])) walk(x[k],y[k],p+'/'+k); } else if(same(x)!==same(y)) diff.push(`${p}: token=${same(x)} cookie=${same(y)}`); }; walk(a,b,''); out.push('DIFFERENT '+n+'\n   '+diff.join('\n   ')); } else equal++;
    const d=t.d??{}; let m=d.menu??''; if(!menus.has(m)) menus.set(m,menus.size+1);
    out.push(`${n}: ${d.status} ${t.token?'token':'-'} ws=${d.ws} "${d.h1??d.body}" menu#${menus.get(m)} crumb=${d.breadcrumb} :: ${d.elements}`); }
  await ctx.close(); return `EQUAL ${equal}\n`+same(out.join('\n')).slice(1,-1).replaceAll('\\n','\n').replaceAll('\\"','"')+'\n'+[...menus].map(([m,i])=>`menu#${i} ${m}`).join('\n');
}
