// The guards of the chain in PHP. Each mutation replaces `from` by `to` in `file`, which removes the guard,
// and runs the tests of `tests`. A guard is covered when a test fails. `all` replaces each occurrence,
// otherwise `from` has to occur exactly once.

const SYSEXT = 'typo3/sysext';

// Test sets: suite of runTests.sh and paths
export const TEST_SETS = {
  FE: {
    suite: 'functional',
    paths: [
      'Authentication/PreviewTokenUserAuthenticationTest.php',
      'Middleware/PreviewTokenAuthenticatorTest.php',
      'Middleware/PreviewTokenAuthenticatorCacheHashTest.php',
      'Middleware/PreviewNavigationScriptTest.php',
      'Preview',
    ].map((path) => `${SYSEXT}/frontend/Tests/Functional/${path}`),
  },
  BE: {
    suite: 'functional',
    paths: [
      ...[
        'Controller/PreviewPageControllerTest.php',
        'Controller/PreviewTokenControllerTest.php',
        'Preview/PreviewTokenIssuerTest.php',
        'Preview/PreviewTokenRequirementTest.php',
        'Routing/PreviewUriBuilderTest.php',
      ].map((path) => `${SYSEXT}/backend/Tests/Functional/${path}`),
      `${SYSEXT}/viewpage/Tests/Functional`,
      `${SYSEXT}/workspaces/Tests/Functional/Controller/PreviewControllerTest.php`,
      `${SYSEXT}/workspaces/Tests/Functional/Preview`,
    ],
  },
  CO: {
    suite: 'functional',
    paths: [`${SYSEXT}/core/Tests/Functional/Preview`],
  },
  UN: {
    suite: 'unit',
    paths: [
      `${SYSEXT}/core/Tests/Unit/Preview`,
      `${SYSEXT}/core/Tests/Unit/Http/CookieScopeTest.php`,
      `${SYSEXT}/frontend/Tests/Unit/Preview`,
      `${SYSEXT}/frontend/Tests/Unit/Page/CacheHashCalculatorTest.php`,
    ],
  },
};

const TOKEN = `${SYSEXT}/core/Classes/Preview/PreviewToken.php`;
const TOKEN_SERVICE = `${SYSEXT}/core/Classes/Preview/PreviewTokenService.php`;
const VISITOR_ACCESS = `${SYSEXT}/core/Classes/Preview/VisitorAccess.php`;
const COOKIE_SCOPE = `${SYSEXT}/core/Classes/Http/CookieScope.php`;
const ISSUER = `${SYSEXT}/backend/Classes/Preview/PreviewTokenIssuer.php`;
const REQUIREMENT = `${SYSEXT}/backend/Classes/Preview/PreviewTokenRequirement.php`;
const TOKEN_CONTROLLER = `${SYSEXT}/backend/Classes/Controller/PreviewTokenController.php`;
const PAGE_CONTROLLER = `${SYSEXT}/backend/Classes/Controller/PreviewPageController.php`;
const VIEW_MODULE = `${SYSEXT}/viewpage/Classes/Controller/ViewModuleController.php`;
const WORKSPACE_PREVIEW_PAGE = `${SYSEXT}/workspaces/Classes/Controller/PreviewController.php`;
const PAGE_TEMPLATE = `${SYSEXT}/backend/Resources/Private/Templates/PreviewPage/Show.fluid.html`;
const AJAX_ROUTES = `${SYSEXT}/backend/Configuration/Backend/AjaxRoutes.php`;
const AUTHENTICATOR = `${SYSEXT}/frontend/Classes/Middleware/PreviewTokenAuthenticator.php`;
const TOKEN_USER = `${SYSEXT}/frontend/Classes/Authentication/PreviewTokenUserAuthentication.php`;
const VOTER = `${SYSEXT}/frontend/Classes/Security/Authorization/PreviewTokenUserVoter.php`;
const PAGE_PERMISSIONS = `${SYSEXT}/frontend/Classes/Middleware/PreviewTokenPagePermissions.php`;
const REQUEST_CHECK = `${SYSEXT}/frontend/Classes/Preview/PreviewRequestCheck.php`;
const REQUEST_KIND = `${SYSEXT}/frontend/Classes/Preview/PreviewRequestKind.php`;
const DENIAL_PAGE = `${SYSEXT}/frontend/Classes/Preview/PreviewDenialPage.php`;
const FILE_GUARD = `${SYSEXT}/frontend/Classes/EventListener/PreviewTokenUserFileGuard.php`;
const EXT_LOCALCONF = `${SYSEXT}/frontend/ext_localconf.php`;
const NAVIGATION_SCRIPT = `${SYSEXT}/frontend/Classes/Middleware/PreviewNavigationScript.php`;
const BACKEND_USER_AUTHENTICATOR = `${SYSEXT}/frontend/Classes/Middleware/BackendUserAuthenticator.php`;
const WORKSPACE_PREVIEW = `${SYSEXT}/workspaces/Classes/Middleware/WorkspacePreview.php`;
const CACHE_HASH = `${SYSEXT}/frontend/Classes/Page/CacheHashCalculator.php`;

// The file guard has one listener per file and folder event; each is removed on its own
const FILE_EVENTS = [
  'file-contents-set', 'file-deleted', 'file-renamed', 'file-replaced', 'file-added', 'file-copied', 'file-created',
  'file-moved', 'folder-deleted', 'folder-renamed', 'folder-added', 'folder-copied', 'folder-moved',
];

export const MUTATIONS = [
  // One-time, short-lived, secret token
  { name: "token works twice", file: TOKEN_SERVICE, from: "$row === false || $connection->delete(self::TABLE, ['token_hash' => $hash]) !== 1", to: "$row === false", tests: "CO FE" },
  { name: "two requests at the same time both get the token", file: TOKEN_SERVICE, from: " || $connection->delete(self::TABLE, ['token_hash' => $hash]) !== 1", to: " || $connection->delete(self::TABLE, ['token_hash' => $hash]) > 1", tests: "CO FE" },
  { name: "token never expires", file: TOKEN_SERVICE, from: "if ($row['expires'] < ", to: "if (0 > ", tests: "CO FE" },
  { name: "token lives longer than 60 seconds", file: TOKEN_SERVICE, from: "LIFETIME = 60", to: "LIFETIME = 600", tests: "CO FE" },
  { name: "token in plain text in the table", file: TOKEN_SERVICE, from: "return $this->hashService->hmac($value, self::class, HashAlgo::SHA256);", to: "return $value;", tests: "CO" },
  { name: "payload in plain text in the table", file: TOKEN_SERVICE, from: "$this->cipherService->encryptToSerialized($payload, self::class, $hash)", to: "$payload", tests: "CO" },
  { name: "payload not bound to its row", file: TOKEN_SERVICE, from: "self::class, $hash)", to: "self::class, 'x')", tests: "CO", all: true },
  { name: "short token value", file: TOKEN_SERVICE, from: "generateRandomHexString(64)", to: "generateRandomHexString(8)", tests: "CO" },
  { name: "debug output shows the session", file: TOKEN, from: "return ['backendSessionId' => '(hidden)'] + get_object_vars($this);", to: "return get_object_vars($this);", tests: "CO UN" },
  { name: "redirect extends the life of the token", file: TOKEN, from: "(string)$uri, $this->expires)", to: "(string)$uri)", tests: "CO FE" },
  { name: "missing table gives an error", file: TOKEN_SERVICE, from: "throw new PreviewTokenDeniedException(PreviewDenialReason::NotAvailable, 'Table of", to: "throw $exception; throw new PreviewTokenDeniedException(PreviewDenialReason::NotAvailable, 'Table of", tests: "CO FE" },
  // Token fits only its address
  { name: "token opens another address", file: REQUEST_CHECK, from: "!$token->isIssuedFor($request->getUri())", to: "false", tests: "FE" },
  { name: "host not compared", file: TOKEN, from: "strtolower($host) . ':'", to: "':'", tests: "UN" },
  { name: "port not compared", file: TOKEN, from: "$uri->getPort() . $path", to: "$path", tests: "UN" },
  { name: "path not compared", file: TOKEN, from: "$uri->getPort() . $path", to: "$uri->getPort()", tests: "UN" },
  // Who may use it
  { name: "logged out editor", file: REQUEST_CHECK, from: "!$this->hasActiveBackendSession($token)", to: "false", tests: "FE" },
  { name: "session expired", file: REQUEST_CHECK, from: "!$sessionManager->hasExpired($session) && ", to: "", tests: "FE" },
  { name: "session of another user", file: REQUEST_CHECK, from: " && $session->getUserId() === $token->backendUserId", to: "", tests: "FE" },
  { name: "backend locked (IP, SSL, adminOnly)", file: REQUEST_CHECK, from: "!$this->isBackendAccessAllowed($backendUser, $request)", to: "false", tests: "FE" },
  { name: "IP mask", file: REQUEST_CHECK, from: "$ipMask && !GeneralUtility", to: "false && !GeneralUtility", tests: "FE" },
  { name: "lockSSL", file: REQUEST_CHECK, from: "$configuration['lockSSL'] && ", to: "false && ", tests: "FE" },
  { name: "adminOnly", file: REQUEST_CHECK, from: "$configuration['adminOnly'] >= 0 && $backendUser->isUserAllowedToLogin()", to: "true", tests: "FE" },
  { name: "disabled, expired or deleted editor", file: TOKEN_USER, from: "$this->getRawUserByUid($token->backendUserId)", to: "($this->getRawUserByUid($token->backendUserId) ?: \\TYPO3\\CMS\\Core\\Utility\\GeneralUtility::makeInstance(\\TYPO3\\CMS\\Core\\Database\\ConnectionPool::class)->getConnectionForTable('be_users')->executeQuery('SELECT * FROM be_users WHERE uid=' . $token->backendUserId)->fetchAssociative())", tests: "FE" },
  { name: "password in the user record", file: TOKEN_USER, from: "unset($record['password'], $record['mfa'], $record['password_reset_token']);", to: "", tests: "FE" },
  // Where it may be used
  { name: "window or foreign website", file: REQUEST_CHECK, from: "in_array(PreviewRequestKind::fromRequest($request), [PreviewRequestKind::Window, PreviewRequestKind::Other], true)", to: "false", tests: "FE" },
  { name: "foreign website only", file: REQUEST_CHECK, from: "[PreviewRequestKind::Window, PreviewRequestKind::Other]", to: "[PreviewRequestKind::Window]", tests: "FE" },
  { name: "window leaves the token valid", file: AUTHENTICATOR, from: "$this->tokenService->redeem(is_string($value) ? $value : '');\n            } catch", to: "} catch", tests: "FE" },
  { name: "token opens another page by its ID in the query", file: TOKEN, from: "\n            && $this->getPageArguments($uri) === $this->getPageArguments($issuedUri)", to: "", tests: "UN FE" },
  { name: "window keeps the token in its address", file: AUTHENTICATOR, from: "PreviewRequestKind::fromRequest($request) === PreviewRequestKind::Window", to: "false", tests: "FE" },
  { name: "cross-site fetch counts as own request", file: REQUEST_KIND, from: "=== 'same-origin' ? self::Subresource : self::Other", to: "!== '' ? self::Subresource : self::Other", tests: "UN FE" },
  { name: "frameset counts as window", file: REQUEST_KIND, from: "in_array($destination, ['', 'frame'], true)", to: "false", tests: "UN FE" },
  { name: "site outside the preview", file: REQUEST_CHECK, from: "!$site instanceof Site || !$hosts->includesSite($site->getIdentifier())", to: "false", tests: "FE" },
  { name: "language without access", file: REQUEST_CHECK, from: "$language instanceof SiteLanguage && ", to: "false && ", tests: "FE" },
  { name: "page outside the mounts", file: PAGE_PERMISSIONS, from: "$GLOBALS['BE_USER']->isInWebMount($pageArguments->getPageId()) !== null", to: "true", tests: "FE" },
  { name: "page without access: shown although no visitor sees it", file: PAGE_PERMISSIONS, from: "!$this->canVisitorSeePage($pageArguments->getPageId(), $request->getAttribute('language'))", to: "false", tests: "FE" },
  { name: "page without access: shown if the visitor check fails", file: PAGE_PERMISSIONS, from: "return false;", to: "return true;", tests: "FE" },
  { name: "page without access: language not checked", file: PAGE_PERMISSIONS, from: "$language?->getLanguageId() ?? LanguageMarker::DEFAULT_LANGUAGE", to: "LanguageMarker::DEFAULT_LANGUAGE", tests: "FE" },
  { name: "page without access: error page is checked too", file: PAGE_PERMISSIONS, from: "$request->getAttribute('frontend.errorPage.subRequest') !== true\n            && ", to: "", tests: "FE" },
  { name: "page without access: backend user stays in the context", file: PAGE_PERMISSIONS, from: "$this->context->setAspect('backend.user', new UserAspect());", to: "", tests: "FE" },
  { name: "page without access: workspace stays in the context", file: PAGE_PERMISSIONS, from: "$this->context->setAspect('workspace', new WorkspaceAspect());", to: "", tests: "FE" },
  // What a visitor sees, for the need of a token and for pages without access
  { name: "visitor: page itself", file: VISITOR_ACCESS, from: "!$this->recordAccessVoter->accessGranted('pages', reset($rootLine), $visitorContext)", to: "false", tests: "BE FE" },
  { name: "visitor: pages above", file: VISITOR_ACCESS, from: "!$this->recordAccessVoter->accessGrantedForPageInRootLine($page, $visitorContext)", to: "false", tests: "BE FE" },
  { name: "visitor: backend user section", file: VISITOR_ACCESS, from: "(int)$page['doktype'] === PageRepository::DOKTYPE_BE_USER_SECTION", to: "false", tests: "BE FE" },
  { name: "visitor: disabled language", file: VISITOR_ACCESS, from: "!$this->siteFinder->getSiteByPageId($pageId, $rootLine)->getLanguageById($languageId)->enabled()", to: "false", tests: "BE FE" },
  { name: "visitor: hidden translation", file: VISITOR_ACCESS, from: "!GeneralUtility::makeInstance(PageRepository::class, $visitorContext)->checkIfPageIsHidden($pageId, new LanguageAspect($languageId))", to: "true", tests: "BE FE" },
  { name: "visitor: hidden or scheduled record", file: VISITOR_ACCESS, from: "return $this->recordAccessVoter->accessGranted($table, $record, $this->createVisitorContext());", to: "return true;", tests: "BE" },
  { name: "visitor: record for a frontend user group gets a token", file: VISITOR_ACCESS, from: "unset($record[$schema->getCapability(TcaSchemaCapability::RestrictionUserGroup)->getFieldName()]);", to: "", tests: "BE" },
  // Read-only
  { name: "DataHandler: records", file: EXT_LOCALCONF, from: "$GLOBALS['TYPO3_CONF_VARS']['SC_OPTIONS']['t3lib/class.t3lib_tcemain.php']['processDatamapClass']['typo3-frontend/preview-token-user'] = PreviewTokenUserDataHandlerGuard::class;", to: "", tests: "FE" },
  { name: "DataHandler: commands", file: EXT_LOCALCONF, from: "$GLOBALS['TYPO3_CONF_VARS']['SC_OPTIONS']['t3lib/class.t3lib_tcemain.php']['processCmdmapClass']['typo3-frontend/preview-token-user'] = PreviewTokenUserDataHandlerGuard::class;", to: "", tests: "FE" },
  { name: "workspace change", file: TOKEN_USER, from: "return (int)$workspaceId === $this->lockedWorkspace && parent", to: "return parent", tests: "FE" },
  { name: "workspace without access", file: TOKEN_USER, from: "throw new PreviewTokenDeniedException(PreviewDenialReason::NotAvailable, 'Backend user of the preview token cannot enter", to: "parent::setWorkspace($workspaceId); return; throw new PreviewTokenDeniedException(PreviewDenialReason::NotAvailable, 'Backend user of the preview token cannot enter", tests: "FE" },
  { name: "user settings", file: TOKEN_USER, from: "// The user is read-only", to: "parent::writeUC();", tests: "FE" },
  { name: "session data", file: TOKEN_USER, from: "$this->setSessionData($key, $data);", to: "parent::setAndSaveSessionData($key, $data);", tests: "FE" },
  { name: "check() tables_modify", file: TOKEN_USER, from: "$type !== 'tables_modify' && ", to: "", tests: "FE" },
  { name: "page permission clause", file: TOKEN_USER, from: "((int)$perms & ~Permission::PAGE_SHOW) !== 0", to: "false", tests: "FE" },
  { name: "calcPerms", file: TOKEN_USER, from: " & Permission::PAGE_SHOW;", to: ";", tests: "FE" },
  { name: "checkRecordEditAccess", file: TOKEN_USER, from: "return new AccessCheckResult(false, 'A read-only backend user cannot change records');", to: "return parent::checkRecordEditAccess($table, $row, $newRecord, $checkFullLanguageAccess);", tests: "FE" },
  { name: "backend session cookie wins over the token", file: BACKEND_USER_AUTHENTICATOR, from: "$request->getAttribute(PreviewToken::REQUEST_ATTRIBUTE) !== null", to: "false", tests: "FE" },
  { name: "workspace preview link changes the token user", file: WORKSPACE_PREVIEW, from: "$request->getAttribute(PreviewToken::REQUEST_ATTRIBUTE) !== null", to: "false", tests: "FE" },
  // Security voters, for code that does not ask the backend user itself
  { name: "voter: denies nothing", file: VOTER, from: "return self::ACCESS_DENIED;", to: "return self::ACCESS_ABSTAIN;", tests: "FE" },
  { name: "voter: denies reading", file: VOTER, from: "[Scope::READ, Scope::ACCESS]", to: "[Scope::ACCESS]", tests: "FE" },
  {
    name: "voter: denies the language of the page",
    file: VOTER,
    from: /return is_a\(\$subjectType, TcaSchema::class, true\)[\s\S]*?READ_ONLY_SCOPES\) === \[\]\n        \) \{/,
    to: "return true;\n    }\n\n    public function vote(TokenInterface $token, mixed $subject, array $attributes, ?Vote $vote = null): int\n    {\n        if (array_diff($attributes, self::READ_ONLY_SCOPES) === []) {",
    tests: "FE",
  },
  { name: "voter: leaves out tables", file: VOTER, from: "is_a($subjectType, TcaSchema::class, true)\n            || ", to: "", tests: "FE" },
  { name: "voter: leaves out fields", file: VOTER, from: "\n            || is_a($subjectType, SchemaField::class, true)", to: "", tests: "FE" },
  { name: "voter: leaves out records", file: VOTER, from: "\n            || is_a($subjectType, RecordInterface::class, true)", to: "", tests: "FE" },
  // Answer
  { name: "page cache", file: AUTHENTICATOR, from: "$cacheInstruction->disableCache('EXT:frontend: Preview token bypasses the page cache.');", to: "", tests: "FE" },
  { name: "Cache-Control", file: AUTHENTICATOR, from: "            ->withHeader('Cache-Control', 'private, no-store')\n", to: "", tests: "FE" },
  { name: "noindex", file: AUTHENTICATOR, from: "            ->withHeader('X-Robots-Tag', 'noindex');", to: ";", tests: "FE" },
  { name: "Referrer-Policy of the window redirect", file: AUTHENTICATOR, from: ", 'Referrer-Policy' => 'no-referrer'", to: "", tests: "FE" },
  { name: "frame-ancestors instead of X-Frame-Options", file: AUTHENTICATOR, from: "return $response->withAddedHeader('Content-Security-Policy', \"frame-ancestors 'self' \" . $token->backendOrigin);", to: "return $response;", tests: "FE" },
  { name: "preview without frame-ancestors where the site sends no header", file: AUTHENTICATOR, from: "$response = $response->withoutHeader('X-Frame-Options');", to: "if (!$response->hasHeader('X-Frame-Options')) { return $response; } $response = $response->withoutHeader('X-Frame-Options');", tests: "FE" },
  { name: "frame-ancestors in the policy of the site", file: AUTHENTICATOR, from: "new UriValue($token->backendOrigin))", to: "new UriValue('*'))", tests: "FE" },
  { name: "redirect to a foreign host gets a token", file: AUTHENTICATOR, from: "!$hosts->allowsUri($location)", to: "false", tests: "FE" },
  { name: "answer without redirect status gets a token", file: AUTHENTICATOR, from: "$status < 300 || $status > 399 || ", to: "", tests: "FE" },
  { name: "redirect is sent as the browser may misread it", file: AUTHENTICATOR, from: "!$response->hasHeader('Location')", to: "true", tests: "FE" },
  { name: "script without preview", file: NAVIGATION_SCRIPT, from: "!$token instanceof PreviewToken", to: "false", tests: "FE" },
  { name: "navigation script in a fetched page", file: NAVIGATION_SCRIPT, from: "!in_array(PreviewRequestKind::fromRequest($request), [PreviewRequestKind::Frame, PreviewRequestKind::Unknown], true)", to: "false", tests: "FE" },
  { name: "cache hash covers the token", file: CACHE_HASH, from: " || $key === PreviewTokenService::PARAMETER", to: "", tests: "UN FE" },
  // Backend
  { name: "issue: workspace without access", file: ISSUER, from: "$backendUser->checkWorkspace($backendUser->workspace) === false", to: "false", tests: "BE" },
  { name: "issue: page without access", file: ISSUER, from: " || $backendUser->isInWebMount($pageId) === null", to: "", tests: "BE" },
  { name: "issue: page 0", file: ISSUER, from: "$pageId < 1 || ", to: "", tests: "BE" },
  { name: "issue: no site", file: ISSUER, from: "$hosts->isEmpty()", to: "false", tests: "BE" },
  { name: "issue: foreign host", file: ISSUER, from: "!$hosts->allowsUri($frontendUri)", to: "false", tests: "BE" },
  { name: "ajax: page on a foreign origin", file: TOKEN_CONTROLLER, from: "!$this->hostsResolver->resolve($backendUser, $request->getUri())->allowsUri($origin->withPath('/'))", to: "false", tests: "BE" },
  { name: "ajax: address on the backend host", file: TOKEN_CONTROLLER, from: "if ($this->isOnHostOfBackend($request, $address))", to: "if (false)", tests: "BE" },
  { name: "ajax: simulation chosen by the page", file: TOKEN_CONTROLLER, from: "(string)($simulation[$name] ?? '');", to: "(string)($simulation[$name] ?? GeneralUtility::explodeUrl2Array($address->getQuery())[$name] ?? '');", tests: "BE" },
  { name: "ajax: workspace without the groups of the live page", file: TOKEN_CONTROLLER, from: "($live['ADMCMD_simUser'] ?? '') . ',' . ", to: "", tests: "BE" },
  { name: "ajax: simulation of the live workspace also in a workspace", file: TOKEN_CONTROLLER, from: "$workspaceId > 0 ? $this->getSimulationInWorkspace($pageId, $workspaceId) : ", to: "", tests: "BE" },
  { name: "page: foreign host", file: PAGE_CONTROLLER, from: "!$hosts->allowsUri(UriResolver::resolve($request->getUri(), $frontendUri))", to: "false", tests: "BE" },
  { name: "requirement: foreign host goes to the preview page", file: REQUIREMENT, from: "!$this->getHostsOfAllSites($request->getUri())->allowsUri(UriResolver::resolve($request->getUri(), $uri))", to: "false", tests: "BE" },
  { name: "requirement: path of the cookie counts as a path without it", file: REQUIREMENT, from: "$cookieScope->matches($uri)", to: "$cookieScope->matches($uri->withPath($cookieScope->path))", tests: "BE" },
  { name: "ajax: path of the cookie hides the host of the backend", file: TOKEN_CONTROLLER, from: "$address->withPath($cookieScope->path)", to: "$address", tests: "BE" },
  { name: "page: Cache-Control", file: PAGE_CONTROLLER, from: "->withHeader('Cache-Control', 'private, no-store')", to: "", tests: "BE" },
  { name: "page: frame without sandbox", file: PAGE_TEMPLATE, from: / sandbox="[^"]*"/, to: "", tests: "BE" },
  { name: "page: frame may navigate the window", file: PAGE_TEMPLATE, from: "allow-scripts\"", to: "allow-scripts allow-top-navigation\"", tests: "BE" },
  { name: "ajax: token requests keep the session alive", file: AJAX_ROUTES, from: "keep the session alive\n        'parameters' => [\n            'skipSessionUpdate' => 1,", to: "keep the session alive\n        'parameters' => [\n            'skipSessionUpdate' => 0,", tests: "BE" },
  { name: "ajax: preview address built outside the web mounts", file: TOKEN_CONTROLLER, from: "$pageId < 1 || $backendUser->isInWebMount($pageId) === null", to: "false", tests: "BE" },
  { name: "cookie scope: host that ends like the domain", file: COOKIE_SCOPE, from: "str_ends_with($host, '.' . $domain)", to: "str_ends_with($host, $domain)", tests: "UN" },
  { name: "cookie scope: subdomain of a host-only cookie", file: COOKIE_SCOPE, from: "if ($this->hostOnly)", to: "if (false)", tests: "UN" },
  { name: "cookie scope: path that starts alike", file: COOKIE_SCOPE, from: "return $path[strlen($this->path)] === '/';", to: "return true;", tests: "UN" },
  // Denials: 403 with the message of the reason
  { name: "denial: site answers 200", file: DENIAL_PAGE, from: "new HtmlResponse($html, 403)", to: "new HtmlResponse($html)", tests: "FE" },
  { name: "denial: site shows one message for both reasons", file: DENIAL_PAGE, from: "$reason->getLabel()", to: "'core.preview:denied.notAvailable'", tests: "FE" },
  { name: "denial: page out of scope asks for a new token", file: DENIAL_PAGE, from: "$reason !== PreviewDenialReason::NotAvailable", to: "false", tests: "FE" },
  { name: "denial: preview page shows one message for both reasons", file: PAGE_CONTROLLER, from: "$reason->getLabel()", to: "'core.preview:denied.notAvailable'", tests: "BE" },
  { name: "denial: page without access is not named as out of scope", file: ISSUER, from: "PreviewDenialReason::OutOfScope, 'The backend user may not preview", to: "PreviewDenialReason::NotAvailable, 'The backend user may not preview", tests: "BE" },
  { name: "denial: preview module answers 200", file: VIEW_MODULE, from: "->withStatus(403)", to: "", tests: "BE" },
  { name: "denial: workspace preview answers 200", file: WORKSPACE_PREVIEW_PAGE, from: "$workspaceFrame['denialLabel'] === null ? 200 : 403", to: "200", tests: "BE" },
  // Files
  ...FILE_EVENTS.map((event) => ({
    name: `files: ${event}`,
    file: FILE_GUARD,
    from: new RegExp(`    #\\[AsEventListener\\('typo3-frontend/preview-token-user/${event}'[^\\n]*\\n`, 'g'),
    to: '',
    tests: 'FE',
  })),
  { name: 'files: processing folder stays writable', file: FILE_GUARD, from: '$storage->isWithinProcessingFolder($identifier)', to: 'false', tests: 'FE' },
];
