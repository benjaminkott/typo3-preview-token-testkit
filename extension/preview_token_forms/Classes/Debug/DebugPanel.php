<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Debug;

use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Core\Attribute\AsAllowedCallable;
use TYPO3\CMS\Core\Context\Context;
use TYPO3\CMS\Core\Core\Environment;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Frontend\ContentObject\ContentObjectRenderer;

/**
 * Shows everything that decides what a preview contains, as a table and as JSON in <script id="debug">.
 * It names cookies and tokens, but never their values.
 */
final class DebugPanel
{
    private ContentObjectRenderer $cObj;

    public function __construct(private readonly Context $context, private readonly ConnectionPool $connectionPool) {}

    public function setContentObjectRenderer(ContentObjectRenderer $cObj): void
    {
        $this->cObj = $cObj;
    }

    #[AsAllowedCallable]
    public function render(string $content, array $conf, ServerRequestInterface $request): string
    {
        $data = $this->collect($request);
        $html = '<details id="debug-panel" open><summary>Debug</summary><div class="debug-groups">';
        foreach ($data as $group => $values) {
            $html .= '<table><caption>' . htmlspecialchars($group) . '</caption>';
            foreach ($values as $name => $value) {
                $text = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
                $html .= '<tr><th>' . htmlspecialchars($name) . '</th><td>' . htmlspecialchars($text) . '</td></tr>';
            }
            $html .= '</table>';
        }
        return $html . '</div></details><script type="application/json" id="debug">' . json_encode($data, JSON_HEX_TAG | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . '</script>';
    }

    private function collect(ServerRequestInterface $request): array
    {
        $backendUser = $GLOBALS['BE_USER'] ?? null;
        $frontendUser = $request->getAttribute('frontend.user');
        $page = $request->getAttribute('frontend.page.information')?->getPageRecord() ?? [];
        $cache = $request->getAttribute('frontend.cache.instruction');
        $token = $request->getAttribute('frontend.preview.token');
        $query = $request->getQueryParams();
        $groupIds = $this->context->getPropertyFromAspect('frontend.user', 'groupIds');
        $workspace = $this->context->getPropertyFromAspect('workspace', 'id');
        $language = $this->context->getAspect('language');
        return [
            'preview' => [
                'authenticated by' => $token !== null ? 'token' : ($backendUser !== null ? 'cookie' : 'nobody (visitor)'),
                'backend window' => $token?->backendOrigin ?? '-',
                'token is for' => isset($token->address) ? preg_replace('/__t3ct=[^&]*/', '', $token->address) : '-',
                'simulated date (ADMCMD_simTime)' => $query['ADMCMD_simTime'] ?? '-',
                'simulated group (ADMCMD_simUser)' => $query['ADMCMD_simUser'] ?? '-',
                'workspace keyword (ADMCMD_prev)' => isset($query['ADMCMD_prev']) ? ($query['ADMCMD_prev'] === 'LIVE' ? 'LIVE' : 'yes') : '-',
            ],
            'backend user' => [
                'uid' => $backendUser?->user['uid'] ?? 0,
                'name' => $backendUser?->user['username'] ?? '-',
                'administrator' => $backendUser?->isAdmin() ?? false,
                'groups' => $this->titles('be_groups', $backendUser?->userGroupsUID ?? []),
                'class' => $backendUser !== null ? substr(strrchr('\\' . $backendUser::class, '\\'), 1) : '-',
                'may edit this page' => $backendUser !== null && $page !== [] && $backendUser->doesUserHaveAccess($page, 2),
            ],
            'frontend user' => [
                'uid' => $this->context->getPropertyFromAspect('frontend.user', 'id'),
                'name' => $frontendUser?->user['username'] ?? '-',
                'logged in' => $this->context->getPropertyFromAspect('frontend.user', 'isLoggedIn'),
                'group ids' => $groupIds,
                'groups' => $this->titles('fe_groups', $groupIds),
            ],
            'what is visible' => [
                'workspace' => $workspace . ' ' . ($this->titles('sys_workspace', [$workspace])[0] ?? 'Live'),
                'hidden pages' => $this->context->getPropertyFromAspect('visibility', 'includeHiddenPages'),
                'hidden content' => $this->context->getPropertyFromAspect('visibility', 'includeHiddenContent'),
                'scheduled records' => $this->context->getPropertyFromAspect('visibility', 'includeScheduledRecords'),
                'date' => $this->context->getPropertyFromAspect('date', 'iso'),
                'date is simulated' => abs($this->context->getPropertyFromAspect('date', 'timestamp') - time()) > 120,
                'preview mode' => $this->context->hasAspect('frontend.preview') && $this->context->getPropertyFromAspect('frontend.preview', 'isPreview'),
            ],
            'page' => [
                'site' => $request->getAttribute('site')?->getIdentifier() ?? '-',
                'uid' => $page['uid'] ?? 0,
                'uid of the version' => $page['_ORIG_uid'] ?? 0,
                'version state' => $page['t3ver_state'] ?? 0,
                'uid of the translation' => $page['_LOCALIZED_UID'] ?? 0,
                'language' => $language->getId(),
                'language of the content' => $language->getContentId(),
                'hidden' => (bool)($page['hidden'] ?? false),
                'starttime' => $this->date($page['starttime'] ?? 0),
                'endtime' => $this->date($page['endtime'] ?? 0),
                'fe_group' => (string)($page['fe_group'] ?? ''),
            ],
            'request' => [
                'method' => $request->getMethod(),
                'address' => preg_replace('/(__t3ct=)[^&]*/', '$1…', (string)$request->getUri()),
                'Sec-Fetch-Dest' => $request->getHeaderLine('Sec-Fetch-Dest') ?: '-',
                'Sec-Fetch-Site' => $request->getHeaderLine('Sec-Fetch-Site') ?: '-',
                'Sec-Fetch-Mode' => $request->getHeaderLine('Sec-Fetch-Mode') ?: '-',
                'Referer' => preg_replace('/(__t3ct=|token=)[^&]*/', '$1…', $request->getHeaderLine('Referer')) ?: '-',
                'cookies' => array_keys($request->getCookieParams()),
            ],
            'cache and version' => [
                'page cache allowed' => $cache?->isCachingAllowed(),
                'why not' => $cache?->getDisabledCacheReasons() ?? [],
                'TYPO3' => (new Typo3Version())->getVersion(),
                'PHP' => PHP_VERSION,
                'checkout' => basename(Environment::getPublicPath()),
            ],
        ];
    }

    /**
     * @param array<int|string> $uids
     * @return list<string>
     */
    private function titles(string $table, array $uids): array
    {
        $titles = [];
        foreach ($uids as $uid) {
            $title = match ((int)$uid) {
                0 => '',
                -1 => 'hide at login',
                -2 => 'any login',
                default => $this->connectionPool->getConnectionForTable($table)->executeQuery('SELECT title FROM ' . $table . ' WHERE uid = ?', [(int)$uid])->fetchOne(),
            };
            if ($title !== '' && $title !== false) {
                $titles[] = (string)$title;
            }
        }
        return $titles;
    }

    private function date(int|string $timestamp): string
    {
        return (int)$timestamp === 0 ? '-' : date('Y-m-d', (int)$timestamp);
    }
}
