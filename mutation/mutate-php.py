"""Removes each guard of the preview token chain in a copy of a TYPO3 core checkout and runs the tests.
A guard is covered when a test fails without it. Usage: python3 mutate-php.py <copy> [<copy> ...] [-k<part of a name>]
Each copy runs one mutation at a time, so several copies run in parallel. Make them with
rsync -a --exclude .git <checkout>/ <copy>/ from a checkout with the chain and vendor/ installed;
this script never touches the checkout itself. A mutation that is NOT APPLIED no longer matches the code."""
import os, subprocess, sys, queue, threading, pathlib, re
def runtests(copy,*args):
    """Runs Build/Scripts/runTests.sh of the copy and returns its output. Set RUNTESTS_ARGS for example to "-b docker"."""
    cmd=['./Build/Scripts/runTests.sh',*os.environ.get('RUNTESTS_ARGS','').split(),*args]
    out=subprocess.run(cmd,cwd=copy,capture_output=True,text=True,env={**os.environ,'CI':'true'})
    return re.sub(r'\x1b\[[0-9;]*m','',out.stdout+out.stderr)

E='typo3/sysext/'
FE=[E+'frontend/Tests/Functional/'+x for x in ('Authentication/PreviewTokenUserAuthenticationTest.php','Middleware/PreviewTokenAuthenticatorTest.php','Middleware/PreviewTokenAuthenticatorCacheHashTest.php','Middleware/PreviewNavigationScriptTest.php','Preview')]
BE=[E+'backend/Tests/Functional/'+x for x in ('Controller/PreviewPageControllerTest.php','Controller/PreviewTokenControllerTest.php','Preview/PreviewTokenIssuerTest.php','Preview/PreviewTokenRequirementTest.php','Routing/PreviewUriBuilderTest.php')]+[E+'viewpage/Tests/Functional',E+'workspaces/Tests/Functional/Controller/PreviewControllerTest.php',E+'workspaces/Tests/Functional/Preview']
CO=[E+'core/Tests/Functional/Preview']
UN=[E+'core/Tests/Unit/Preview',E+'core/Tests/Unit/Http/CookieScopeTest.php',E+'frontend/Tests/Unit/Preview',E+'frontend/Tests/Unit/Page/CacheHashCalculatorTest.php']
SETS={'FE':('functional',FE),'BE':('functional',BE),'CO':('functional',CO),'UN':('unit',UN)}
tok=E+'core/Classes/Preview/PreviewToken.php'; svc=E+'core/Classes/Preview/PreviewTokenService.php'; hosts=E+'core/Classes/Preview/PreviewHosts.php'; scope=E+'core/Classes/Http/CookieScope.php'
iss=E+'backend/Classes/Preview/PreviewTokenIssuer.php'; req=E+'backend/Classes/Preview/PreviewTokenRequirement.php'; ctl=E+'backend/Classes/Controller/PreviewTokenController.php'; pag=E+'backend/Classes/Controller/PreviewPageController.php'
aut=E+'frontend/Classes/Middleware/PreviewTokenAuthenticator.php'; usr=E+'frontend/Classes/Authentication/PreviewTokenUserAuthentication.php'; per=E+'frontend/Classes/Middleware/PreviewTokenPagePermissions.php'; chk=E+'frontend/Classes/Preview/PreviewRequestCheck.php'; knd=E+'frontend/Classes/Preview/PreviewRequestKind.php'
fil=E+'frontend/Classes/EventListener/PreviewTokenUserFileGuard.php'; hok=E+'frontend/ext_localconf.php'; nav=E+'frontend/Classes/Middleware/PreviewNavigationScript.php'; bea=E+'frontend/Classes/Middleware/BackendUserAuthenticator.php'; wsp=E+'workspaces/Classes/Middleware/WorkspacePreview.php'; cha=E+'frontend/Classes/Page/CacheHashCalculator.php'
M=[
# one-time, short-lived, secret token
('token works twice',svc,"$row === false || $connection->delete(self::TABLE, ['token_hash' => $hash]) !== 1","$row === false",'CO FE'),
('two requests at the same time both get the token',svc," || $connection->delete(self::TABLE, ['token_hash' => $hash]) !== 1"," || $connection->delete(self::TABLE, ['token_hash' => $hash]) > 1",'CO FE'),
('token never expires',svc,"if ($row['expires'] < ","if (0 > ",'CO FE'),
('token lives longer than 60 seconds',svc,"LIFETIME = 60","LIFETIME = 600",'CO FE'),
('token in plain text in the table',svc,"return $this->hashService->hmac($value, self::class, HashAlgo::SHA256);","return $value;",'CO'),
('payload in plain text in the table',svc,"$this->cipherService->encryptToSerialized($payload, self::class, $hash)","$payload",'CO'),
('payload not bound to its row',svc,"self::class, $hash)","self::class, 'x')",'CO'),
('short token value',svc,"generateRandomHexString(64)","generateRandomHexString(8)",'CO'),
('debug output shows the session',tok,"return ['backendSessionId' => '(hidden)'] + get_object_vars($this);","return get_object_vars($this);",'CO UN'),
('redirect extends the life of the token',tok,"(string)$uri, $this->expires)","(string)$uri)",'CO FE'),
('missing table gives an error',svc,"throw new PreviewTokenDeniedException(PreviewDenialReason::Invalid, 'Table of","throw $exception; throw new PreviewTokenDeniedException(PreviewDenialReason::Invalid, 'Table of",'CO FE'),
# token fits only its address
('token opens another address',chk,"!$token->isIssuedFor($request->getUri())","false",'FE'),
('host not compared',tok,"strtolower($host) . ':'","':'",'UN'),
('port not compared',tok,"$uri->getPort() . $path","$path",'UN'),
('path not compared',tok,"$uri->getPort() . $path","$uri->getPort()",'UN'),
# who may use it
('logged out editor',chk,"!$this->hasActiveBackendSession($token)","false",'FE'),
('session expired',chk,"!$sessionManager->hasExpired($session) && ","",'FE'),
('session of another user',chk," && $session->getUserId() === $token->backendUserId","",'FE'),
('backend locked (IP, SSL, adminOnly)',chk,"!$this->isBackendAccessAllowed($backendUser, $request)","false",'FE'),
('IP mask',chk,"$ipMask && !GeneralUtility","false && !GeneralUtility",'FE'),
('lockSSL',chk,"$configuration['lockSSL'] && ","false && ",'FE'),
('adminOnly',chk,"$configuration['adminOnly'] >= 0 && $backendUser->isUserAllowedToLogin()","true",'FE'),
('disabled, expired or deleted editor',usr,"$this->getRawUserByUid($token->backendUserId)","($this->getRawUserByUid($token->backendUserId) ?: \\TYPO3\\CMS\\Core\\Utility\\GeneralUtility::makeInstance(\\TYPO3\\CMS\\Core\\Database\\ConnectionPool::class)->getConnectionForTable('be_users')->executeQuery('SELECT * FROM be_users WHERE uid=' . $token->backendUserId)->fetchAssociative())",'FE'),
('password in the user record',usr,"unset($record['password'], $record['mfa'], $record['password_reset_token']);","",'FE'),
# where it may be used
('window or foreign website',chk,"in_array(PreviewRequestKind::fromRequest($request), [PreviewRequestKind::Window, PreviewRequestKind::Other], true)","false",'FE'),
('foreign website only',chk,"[PreviewRequestKind::Window, PreviewRequestKind::Other]","[PreviewRequestKind::Window]",'FE'),
('window keeps the token in its address',aut,"PreviewRequestKind::fromRequest($request) === PreviewRequestKind::Window","false",'FE'),
('cross-site fetch counts as own request',knd,"=== 'same-origin' ? self::Subresource : self::Other","!== '' ? self::Subresource : self::Other",'UN FE'),
('frameset counts as window',knd,"in_array($destination, ['', 'frame'], true)","false",'UN FE'),
('site outside the preview',chk,"!$site instanceof Site || !$hosts->includesSite($site->getIdentifier())","false",'FE'),
('language without access',chk,"$language instanceof SiteLanguage && ","false && ",'FE'),
('page outside the mounts',per,"$GLOBALS['BE_USER']->isInWebMount($pageArguments->getPageId()) !== null","true",'FE'),
('error page outside the mounts',per,"$this->context->setAspect('backend.user', new UserAspect());","",'FE'),
('error page in the workspace',per,"$this->context->setAspect('workspace', new WorkspaceAspect());","",'FE'),
# read-only
('DataHandler: records',hok,"$GLOBALS['TYPO3_CONF_VARS']['SC_OPTIONS']['t3lib/class.t3lib_tcemain.php']['processDatamapClass']['typo3-frontend/preview-token-user'] = PreviewTokenUserDataHandlerGuard::class;","",'FE'),
('DataHandler: commands',hok,"$GLOBALS['TYPO3_CONF_VARS']['SC_OPTIONS']['t3lib/class.t3lib_tcemain.php']['processCmdmapClass']['typo3-frontend/preview-token-user'] = PreviewTokenUserDataHandlerGuard::class;","",'FE'),
('workspace change',usr,"return (int)$workspaceId === $this->lockedWorkspace && parent","return parent",'FE'),
('workspace without access',usr,"throw new PreviewTokenDeniedException(PreviewDenialReason::UserNotAvailable, 'Backend user of the preview token cannot enter","parent::setWorkspace($workspaceId); return; throw new PreviewTokenDeniedException(PreviewDenialReason::UserNotAvailable, 'Backend user of the preview token cannot enter",'FE'),
('user settings',usr,"// The user is read-only","parent::writeUC();",'FE'),
('session data',usr,"$this->setSessionData($key, $data);","parent::setAndSaveSessionData($key, $data);",'FE'),
('check() tables_modify',usr,"$type !== 'tables_modify' && ","",'FE'),
('page permission clause',usr,"((int)$perms & ~Permission::PAGE_SHOW) !== 0","false",'FE'),
('calcPerms',usr," & Permission::PAGE_SHOW;",";",'FE'),
('checkRecordEditAccess',usr,"return new AccessCheckResult(false, 'A read-only backend user cannot change records');","return parent::checkRecordEditAccess($table, $row, $newRecord, $checkFullLanguageAccess);",'FE'),
('backend session cookie wins over the token',bea,"$request->getAttribute(PreviewToken::REQUEST_ATTRIBUTE) !== null","false",'FE'),
('workspace preview link changes the token user',wsp,"$request->getAttribute(PreviewToken::REQUEST_ATTRIBUTE) !== null","false",'FE'),
# answer
('page cache',aut,"$cacheInstruction->disableCache('EXT:frontend: Preview token bypasses the page cache.');","",'FE'),
('Cache-Control',aut,"            ->withHeader('Cache-Control', 'private, no-store')\n","",'FE'),
('noindex',aut,"            ->withHeader('X-Robots-Tag', 'noindex');",";",'FE'),
('Referrer-Policy of the window redirect',aut,", 'Referrer-Policy' => 'no-referrer'","",'FE'),
('frame-ancestors instead of X-Frame-Options',aut,"return $response->withAddedHeader('Content-Security-Policy', \"frame-ancestors 'self' \" . $token->backendOrigin);","return $response;",'FE'),
('preview without frame-ancestors where the site sends no header',aut,"$response = $response->withoutHeader('X-Frame-Options');","if (!$response->hasHeader('X-Frame-Options')) { return $response; } $response = $response->withoutHeader('X-Frame-Options');",'FE'),
('frame-ancestors in the policy of the site',aut,"new UriValue($token->backendOrigin))","new UriValue('*'))",'FE'),
('redirect to a foreign host gets a token',aut,"!$hosts->allowsUri($location)","false",'FE'),
('redirect is sent as the browser may misread it',aut,"!$response->hasHeader('Location')","true",'FE'),
('script without preview',nav,"!$token instanceof PreviewToken","false",'FE'),
('navigation script in a fetched page',nav,"!in_array(PreviewRequestKind::fromRequest($request), [PreviewRequestKind::Frame, PreviewRequestKind::Unknown], true)","false",'FE'),
('cache hash covers the token',cha," || $key === PreviewTokenService::PARAMETER","",'UN FE'),
# backend
('issue: workspace without access',iss,"$backendUser->checkWorkspace($backendUser->workspace) === false","false",'BE'),
('issue: page without access',iss," || $backendUser->isInWebMount($pageId) === null","",'BE'),
('issue: page 0',iss,"$pageId < 1 || ","",'BE'),
('issue: no site',iss,"$hosts->isEmpty()","false",'BE'),
('issue: foreign host',iss,"!$hosts->allowsUri($frontendUri)","false",'BE'),
('ajax: page on a foreign origin',ctl,"!$this->hostsResolver->resolve($backendUser, $request->getUri())->allowsUri($origin->withPath('/'))","false",'BE'),
('ajax: address on the backend host',ctl,"if ($this->isOnHostOfBackend($request, $address))","if (false)",'BE'),
('ajax: simulation chosen by the page',ctl,"is_string($query[$name] ?? null) ? $query[$name] : null);","is_string($query[$name] ?? null) ? $query[$name] : \\TYPO3\\CMS\\Core\\Utility\\GeneralUtility::explodeUrl2Array($address->getQuery())[$name] ?? null);",'BE'),
('page: open redirect',pag,"!is_string($hmac) || !$this->hashService->validateHmac($url, 'backend-preview-url', $hmac)","false",'BE'),
('page: Cache-Control',pag,"            ->withHeader('Cache-Control', 'private, no-store')\n","",'BE'),
('page: Referrer-Policy',pag,"\n            ->withHeader('Referrer-Policy', 'no-referrer')","",'BE'),
('cookie scope: host that ends like the domain',scope,"str_ends_with($host, '.' . $domain)","str_ends_with($host, $domain)",'UN'),
('cookie scope: subdomain of a host-only cookie',scope,"if ($this->hostOnly)","if (false)",'UN'),
('cookie scope: path that starts alike',scope,"return $path[strlen($this->path)] === '/';","return true;",'UN'),
]
# files: each listener on its own
for name in ('file-contents-set','file-deleted','file-renamed','file-replaced','file-added','file-copied','file-created','file-moved','folder-deleted','folder-renamed','folder-added','folder-copied','folder-moved'):
    M.append(('files: '+name,fil,re.compile(r"    #\[AsEventListener\('typo3-frontend/preview-token-user/"+name+r"'[^\n]*\n"),'','FE'))
M.append(('files: processing folder stays writable',fil,"$storage->isWithinProcessingFolder($identifier)","false",'FE'))
todo=queue.Queue(); results={}
only=[a[2:] for a in sys.argv[1:] if a.startswith('-k')]
for i,m in enumerate(M):
    if not only or any(k in m[0] for k in only): todo.put((i,m))
def run(copy):
    root=pathlib.Path(copy)
    while True:
        try: i,(name,file,old,new,sets)=todo.get_nowait()
        except queue.Empty: return
        p=root/file; original=p.read_text()
        n=len(old.findall(original)) if hasattr(old,'findall') else original.count(old)
        if n==0 or (n!=1 and name!='payload not bound to its row'): results[i]=('NOT APPLIED',name,f'{n} matches'); print(*results[i],sep=' | ',flush=True); continue
        text=old.sub(new,original) if hasattr(old,'sub') else original.replace(old,new)
        try:
            p.write_text(text); verdict=('SURVIVED',name,sets)
            for s in sets.split():
                suite,paths=SETS[s]
                o=runtests(copy,'-s',suite,*(['-d','sqlite'] if suite=='functional' else []),*paths)
                if 'SUCCESS' in o: continue
                failed=[f for f in re.findall(r'^\d+\) (\S+)',o,re.M)]
                verdict=('CAUGHT' if failed else 'CRASH',name,f'{len(failed)} tests, first: '+(failed[0].split("\\")[-1] if failed else o[-300:].replace('\n',' '))); break
        finally: p.write_text(original)
        results[i]=verdict; print(*verdict,sep=' | ',flush=True)
ts=[threading.Thread(target=run,args=(c,)) for c in sys.argv[1:] if not c.startswith('-k')]
[t.start() for t in ts]; [t.join() for t in ts]
v=[r[0] for r in results.values()]; print('SUM',{k:v.count(k) for k in set(v)})
