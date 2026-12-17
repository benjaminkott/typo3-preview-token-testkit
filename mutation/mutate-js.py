"""Same as mutate-php.py for the guards in TypeScript. Usage: python3 mutate-js.py <copy with Build/node_modules> [-k<part of a name>]
The JavaScript tests load the compiled files, so each mutation is built first."""
import os,subprocess,sys,pathlib,re
def runtests(copy,*args):
    """Runs Build/Scripts/runTests.sh of the copy and returns its output. Set RUNTESTS_ARGS for example to "-b docker"."""
    cmd=['./Build/Scripts/runTests.sh',*os.environ.get('RUNTESTS_ARGS','').split(),*args]
    out=subprocess.run(cmd,cwd=copy,capture_output=True,text=True,env={**os.environ,'CI':'true'})
    return re.sub(r'\x1b\[[0-9;]*m','',out.stdout+out.stderr)

c=pathlib.Path(sys.argv[1]); only=[a[2:] for a in sys.argv[2:] if a.startswith('-k')]
F='Build/Sources/TypeScript/backend/preview/preview-frame.ts'; N='Build/Sources/TypeScript/frontend/preview-navigation.ts'
M=[('backend: message of another window',F,"this.frame.contentWindow === null || event.source !== this.frame.contentWindow","this.frame.contentWindow === null"),
('backend: page without an origin (sandbox)',F,"event.origin === 'null'","event.origin === 'never'"),
('backend: page reports an address of another origin',F,"address.origin !== origin","address.origin === 'never'"),
('backend: token for another origin goes to the page',F,"address !== null && new URL(address).origin !== origin","address === 'never'"),
('backend: denied page loads again and again',F,"this.recoveries.has(address.href)","this.recoveries.has('never')"),
('backend: answer readable for any page',F,"address, opened: false }, origin)","address, opened: false }, '*')"),
('backend: address with token handed on',F,"address = withoutToken(new URL(value))","address = new URL(value)"),
('page: answer of another window',N,"event.source !== window.parent","event.source === undefined"),
('page: answer of another origin',N,"event.origin !== this.backendOrigin","event.origin === 'never'"),
('page: request readable for any window',N,"address: address.href }, this.backendOrigin)","address: address.href }, '*')"),
('page: address readable for any window',N,"address: window.location.href }, this.backendOrigin)","address: window.location.href }, '*')"),
('page: form for another origin asks for a token',N,"action.origin === window.location.origin ?","action.origin !== 'never' ?"),
]
for name,f,a,b in M:
    if only and not any(k in name for k in only): continue
    p=c/f; s=p.read_text(); assert s.count(a)==1,(name,s.count(a)); p.write_text(s.replace(a,b))
    run=lambda suite: runtests(c,'-s',suite)
    try:
        b=run('build')  # the tests load the compiled JavaScript
        if 'SUCCESS' not in b: print('NO BUILD',name,(re.findall(r'error TS.*',b) or [b[-200:]])[0],sep=' | ',flush=True); continue
        o=run('unitJavascript')
    finally: p.write_text(s)
    m=(re.findall(r'\d+ passed, \d+ failed',o) or ['no result'])[-1]; failed=re.findall(r'𐄂 (.*)',o)
    print('SURVIVED' if 'SUCCESS' in o else 'CAUGHT',name,m,'; '.join(failed[:2]),sep=' | ',flush=True)
print('restored, building again:','SUCCESS' in runtests(c,'-s','build'))
