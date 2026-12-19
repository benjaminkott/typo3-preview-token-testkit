<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Command;

use Bk2k\PreviewTokenForms\Controller\TargetsController;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use TYPO3\CMS\Core\Context\Context;
use TYPO3\CMS\Core\Context\WorkspaceAspect;
use TYPO3\CMS\Core\Core\Bootstrap;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\Resource\Enum\DuplicationBehavior;
use TYPO3\CMS\Core\Resource\StorageRepository;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Core\Utility\GeneralUtility;

/**
 * Builds the same small website twice: once on its own host, where a preview needs a token, and once on
 * the host of the backend, where the cookie of the backend session is enough. Both have to look the same.
 *
 * The command removes its records first and creates everything it needs with fixed uids, also the users, the
 * groups, the workspace and the image. So each run gives the same result, in each TYPO3 instance.
 */
#[AsCommand('preview:minisite', 'Builds the mini site for tests of the preview again')]
final class BuildMiniSiteCommand extends Command
{
    public const TOKEN = 9200;
    public const COOKIE = 9300;
    // A website that only the administrator may see
    public const OTHER = 9400;
    public const PAGE_PAGES = 10;
    public const PAGE_HIDDEN = 12;
    public const PAGE_SHORTCUT = 19;
    public const PAGE_FOREIGN_HOST = 22;
    public const PAGE_NAVIGATION_VISIBLE = 51;
    public const PAGE_NAVIGATION_HIDDEN = 52;
    public const PAGE_GUARD_TARGET = 91;
    public const PAGE_STORAGE = 90;
    public const WORKSPACE = 9200;
    public const GUARD_FILE = 'preview-guard.txt';
    public const GUARD_FILE_CONTENT = 'The preview must not change this file';
    private const GROUP = 9200;
    // Same rights as GROUP, but only the page "Pages" and the pages below it in the page tree
    private const MOUNT_GROUP = 9201;
    // Same rights as GROUP, but only for English
    private const ENGLISH_GROUP = 9202;
    // Same rights as GROUP, but neither the live workspace nor the workspace of the mini site
    private const NO_WORKSPACE_GROUP = 9203;
    private const PASSWORD = '#Password1';
    // The workspace is stored with the user, so the tests in the workspace get an editor of their own and can run
    // at the same time as the tests in live. A test changes the record of locked-editor, so nobody else uses it.
    private const USERS = ['admin', 'editor', 'workspace-editor', 'mount-editor', 'english-editor', 'locked-editor', 'no-workspace-editor'];
    private const FRONTEND_USER = 'member';
    private const IMAGE = 'preview-mini-site.png';

    private int $image = 0;
    private int $nextContent = 0;

    public function __construct(private readonly ConnectionPool $connectionPool, private readonly Context $context, private readonly StorageRepository $storageRepository, private readonly SiteFinder $siteFinder)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('checksum-data', null, InputOption::VALUE_REQUIRED, 'File for the data that the checksum covers, to compare two instances');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        Bootstrap::initializeBackendAuthentication();
        $titles = [self::TOKEN => 'Mini site (own host, token)', self::COOKIE => 'Mini site (backend host, cookie)'];
        foreach ([...array_keys($titles), self::OTHER] as $root) {
            $this->remove($root);
        }
        $this->resetAutoIncrement();
        $this->checkUserNames();
        $this->buildAccess();
        foreach ($titles as $root => $title) {
            $this->nextContent = $root * 100;
            $this->useWorkspace(0);
            $this->buildLive($root, $title);
            $this->startVersionsAt($root * 100 + 5000);
            $this->useWorkspace(self::WORKSPACE);
            $this->changeInWorkspace($root);
            $this->useWorkspace(0);
        }
        $this->buildOtherSite();
        $output->writeln('Users: ' . implode(', ', self::USERS) . ', password ' . self::PASSWORD . ', workspace "Mini site" (' . self::WORKSPACE . ')');
        $output->writeln('Checksum: ' . $this->checksum($input->getOption('checksum-data')));
        if ($this->hasWebhookForRedirects()) {
            $output->writeln('<comment>Warning: a webhook for typo3/redirect-was-hit is active. It is sent during the request, so each redirect waits for it, and the redirects of the mini site may be too slow for the probes.</comment>');
        }
        return Command::SUCCESS;
    }

    /**
     * The users of the mini site have common names. Another user with such a name would get a changed name
     * from the DataHandler, and the probes would log in as somebody else.
     */
    private function checkUserNames(): void
    {
        $taken = $this->connectionPool->getConnectionForTable('be_users')
            ->executeQuery('SELECT uid, username FROM be_users WHERE username IN (' . implode(', ', array_fill(0, count(self::USERS), '?')) . ') AND deleted = 0', self::USERS)->fetchAllKeyValue();
        if ($taken !== []) {
            throw new \RuntimeException('Other backend users have the names of the users of the mini site: ' . implode(', ', array_map(static fn(int $uid, string $name): string => $name . ' (uid ' . $uid . ')', array_keys($taken), $taken)), 1797498206);
        }
    }

    private function buildAccess(): void
    {
        $storage = $this->storageRepository->getDefaultStorage();
        $file = $storage->addFile(
            GeneralUtility::getFileAbsFileName('EXT:preview_token_forms/Resources/Private/Files/mini-site.png'),
            $storage->getRootLevelFolder(false),
            self::IMAGE,
            DuplicationBehavior::REPLACE,
            false
        );
        $this->image = $file->getUid();
        ($storage->hasFile('/' . self::GUARD_FILE) ? $storage->getFile('/' . self::GUARD_FILE) : $storage->createFile(self::GUARD_FILE, $storage->getRootLevelFolder(false)))->setContents(self::GUARD_FILE_CONTENT);
        $groups = [
            self::GROUP => ['title' => 'Mini site editors', 'db_mountpoints' => self::TOKEN . ',' . self::COOKIE],
            self::MOUNT_GROUP => ['title' => 'Mini site editors of the pages', 'db_mountpoints' => (string)(self::TOKEN + self::PAGE_PAGES)],
            self::ENGLISH_GROUP => ['title' => 'Mini site editors of the English pages', 'db_mountpoints' => self::TOKEN . ',' . self::COOKIE, 'allowed_languages' => '0'],
            self::NO_WORKSPACE_GROUP => ['title' => 'Mini site editors without a workspace', 'db_mountpoints' => self::TOKEN . ',' . self::COOKIE, 'workspace_perms' => 0],
        ];
        foreach ($groups as $uid => $fields) {
            $this->data('be_groups', $uid, $fields + ['pid' => 0,
                'groupMods' => 'web_layout,records,page_preview,workspaces_admin', 'tables_select' => 'pages,tt_content', 'tables_modify' => 'pages,tt_content',
                'allowed_languages' => '0,1', 'explicit_allowdeny' => 'tt_content:CType:text', 'workspace_perms' => 1, 'pagetypes_select' => '1,4']);
        }
        $this->data('be_users', self::GROUP, ['pid' => 0, 'username' => self::USERS[0], 'password' => self::PASSWORD, 'disable' => 0, 'admin' => 1]);
        foreach ([1 => self::GROUP, 2 => self::GROUP, 3 => self::MOUNT_GROUP, 4 => self::ENGLISH_GROUP, 5 => self::GROUP, 6 => self::NO_WORKSPACE_GROUP] as $index => $group) {
            $this->data('be_users', self::GROUP + $index, ['pid' => 0, 'username' => self::USERS[$index], 'password' => self::PASSWORD, 'disable' => 0, 'admin' => 0, 'usergroup' => (string)$group, 'options' => 3, 'workspace_perms' => $group === self::NO_WORKSPACE_GROUP ? 0 : 1]);
        }
        $this->data('sys_workspace', self::WORKSPACE, ['pid' => 0, 'title' => 'Mini site', 'adminusers' => 'be_users_' . self::GROUP, 'members' => 'be_groups_' . self::GROUP . ',be_groups_' . self::MOUNT_GROUP]);
    }

    private function buildLive(int $root, string $title): void
    {
        $future = strtotime('2031-01-01');
        $past = strtotime('2020-01-01');
        // uid offset => [parent offset, fields]
        $pages = [
            0 => [null, ['title' => $title, 'is_siteroot' => 1, 'slug' => '/']],
            10 => [0, ['title' => 'Pages']],
            11 => [10, ['title' => 'Visible']],
            12 => [10, ['title' => 'Hidden', 'hidden' => 1]],
            13 => [10, ['title' => 'Hidden with subpages', 'hidden' => 1, 'extendToSubpages' => 1]],
            14 => [13, ['title' => 'Below a hidden page']],
            15 => [10, ['title' => 'Scheduled', 'starttime' => $future]],
            16 => [10, ['title' => 'Expired', 'endtime' => $past]],
            17 => [10, ['title' => 'Not in menu', 'nav_hide' => 1]],
            18 => [10, ['title' => 'Frontend group only', 'fe_group' => (string)self::GROUP]],
            19 => [10, ['title' => 'Shortcut to Hidden', 'doktype' => 4, 'shortcut' => $root + 12, 'hidden' => 1]],
            20 => [10, ['title' => 'Hide at login', 'fe_group' => '-1']],
            // "View" in the edit form saves the page first, so no other test may use it
            21 => [10, ['title' => 'Hidden for the edit form', 'hidden' => 1]],
            // PreviewOnForeignHost sends the preview of this page to another host
            22 => [10, ['title' => 'Preview on a foreign host', 'hidden' => 1, 'nav_hide' => 1]],
            30 => [0, ['title' => 'Workspace']],
            31 => [30, ['title' => 'Unchanged']],
            32 => [30, ['title' => 'Renamed']],
            33 => [30, ['title' => 'Hidden in workspace']],
            34 => [30, ['title' => 'Shown in workspace', 'hidden' => 1]],
            35 => [30, ['title' => 'Deleted in workspace']],
            36 => [30, ['title' => 'Moved in workspace']],
            // Tests discard and publish the changes of this page, so it is in no menu and no other test uses it
            37 => [30, ['title' => 'Workspace actions', 'nav_hide' => 1]],
            40 => [0, ['title' => 'Content']],
            41 => [40, ['title' => 'Content visible page']],
            42 => [40, ['title' => 'Content hidden page', 'hidden' => 1]],
            43 => [40, ['title' => 'Content workspace changes']],
            44 => [40, ['title' => 'Content workspace changes on a hidden page', 'hidden' => 1]],
            50 => [0, ['title' => 'Interaction']],
            51 => [50, ['title' => 'Navigation visible page']],
            52 => [50, ['title' => 'Navigation hidden page', 'hidden' => 1]],
            53 => [50, ['title' => 'Forms visible page']],
            54 => [50, ['title' => 'Forms hidden page', 'hidden' => 1]],
            55 => [50, ['title' => 'Guards visible page']],
            56 => [50, ['title' => 'Guards hidden page', 'hidden' => 1]],
            57 => [50, ['title' => 'Hidden without access for editor', 'hidden' => 1, 'perms_everybody' => 0]],
            58 => [50, ['title' => 'Public without access for editor', 'perms_everybody' => 0]],
            60 => [0, ['title' => 'Languages']],
            61 => [60, ['title' => 'Translated']],
            62 => [60, ['title' => 'Hidden translation']],
            63 => [60, ['title' => 'Hidden page with translation', 'hidden' => 1]],
            70 => [0, ['title' => 'Extensions']],
            71 => [70, ['title' => 'Login hidden page', 'hidden' => 1]],
            72 => [70, ['title' => 'Search visible page']],
            73 => [70, ['title' => 'Search hidden page', 'hidden' => 1]],
            74 => [70, ['title' => 'Session hidden page', 'hidden' => 1]],
            80 => [0, ['title' => 'Simulation']],
            81 => [80, ['title' => 'Group page one', 'fe_group' => (string)self::GROUP]],
            82 => [80, ['title' => 'Group page two', 'fe_group' => (string)self::GROUP]],
            83 => [80, ['title' => 'Scheduled page one', 'starttime' => $future]],
            84 => [80, ['title' => 'Scheduled page two', 'starttime' => $future]],
            85 => [80, ['title' => 'Targets hidden page', 'hidden' => 1]],
            90 => [0, ['title' => 'Storage', 'doktype' => 254]],
            91 => [90, ['title' => 'Target of the attempts to write', 'doktype' => 254]],
        ];
        foreach ($pages as $offset => [$parent, $fields]) {
            $uid = $root + $offset;
            $siblings = array_filter(array_keys($pages), static fn(int $other): bool => $other < $offset && $pages[$other][0] === $parent);
            $pid = $parent === null ? 0 : ($siblings === [] ? $root + $parent : -($root + max($siblings)));
            $this->data('pages', $uid, $fields + ['pid' => $pid, 'doktype' => 1, 'hidden' => 0, 'perms_everybody' => 31]);
        }
        if ($root === self::TOKEN) {
            $this->data('fe_groups', self::GROUP, ['pid' => self::TOKEN + self::PAGE_STORAGE, 'title' => 'Mini site visitors']);
        }
        $this->data('fe_users', $root, ['pid' => $root + self::PAGE_STORAGE, 'username' => self::FRONTEND_USER, 'password' => self::PASSWORD, 'usergroup' => (string)self::GROUP, 'disable' => 0]);
        foreach ([11, 12, 14, 15, 16, 17, 18, 20, 21, 31, 32, 33, 34, 35, 36, 57, 61, 62, 63] as $offset) {
            $this->text($root + $offset, 'Text of ' . $pages[$offset][1]['title'], 'Live text');
        }
        foreach ([41, 42] as $offset) {
            $page = $root + $offset;
            $this->text($page, 'Element visible');
            $this->text($page, 'Element hidden', fields: ['hidden' => 1]);
            $this->text($page, 'Element scheduled', fields: ['starttime' => $future]);
            $this->text($page, 'Element expired', fields: ['endtime' => $past]);
            $this->text($page, 'Element for a frontend group', fields: ['fe_group' => (string)self::GROUP]);
            $image = $this->text($page, 'Element with a cropped image', fields: ['CType' => 'image']);
            $this->data('sys_file_reference', null, ['pid' => $page, 'uid_local' => $this->image, 'uid_foreign' => $image, 'tablenames' => 'tt_content', 'fieldname' => 'image',
                'crop' => '{"default":{"cropArea":{"x":0.1,"y":0.1,"width":0.5,"height":0.5},"selectedRatio":"NaN","focusArea":null}}']);
            $this->connectionPool->getConnectionForTable('tt_content')->update('tt_content', ['image' => 1, 'imagewidth' => 200], ['uid' => $image]);
        }
        foreach ([43, 44] as $offset) {
            foreach (['unchanged', 'changed', 'to hide', 'to show', 'to delete', 'to move to the top', 'to move to another page'] as $name) {
                $this->text($root + $offset, 'Element ' . $name, 'Live text', ['hidden' => $name === 'to show' ? 1 : 0]);
            }
        }
        foreach ([51 => ['navigation'], 52 => ['navigation'], 53 => ['forms', 'search'], 54 => ['forms', 'search'], 55 => ['guards'], 56 => ['guards'], 74 => ['session'], 81 => ['targets'], 82 => ['targets'], 83 => ['targets'], 84 => ['targets'], 85 => ['targets']] as $offset => $plugins) {
            foreach ($plugins as $plugin) {
                $this->text($root + $offset, 'Plugin ' . $plugin, fields: ['CType' => 'previewtokenforms_' . $plugin]);
            }
        }
        foreach ([53, 54] as $offset) {
            $this->text($root + $offset, 'Form framework', fields: ['CType' => 'form_formframework', 'pi_flexform' => $this->flexForm(['settings.persistenceIdentifier' => 'EXT:preview_token_forms/Resources/Private/Forms/TwoSteps.form.yaml', 'settings.overrideFinishers' => 0])]);
        }
        $this->text($root + 71, 'Login', fields: ['CType' => 'felogin_login', 'pi_flexform' => $this->flexForm(['settings.pages' => $root + self::PAGE_STORAGE])]);
        $this->text($root + 72, 'Words of a visible page', 'aquamarine');
        $this->text($root + 73, 'Words of a hidden page', 'tangerine');
        $this->text($root + 73, 'Search', fields: ['CType' => 'indexedsearch_pi2']);
        foreach ([0 => 0, 10 => 0, 60 => 0, 61 => 0, 62 => 1, 63 => 0] as $offset => $hidden) {
            $fields = $pages[$offset][1];
            $this->data('pages', $root * 100 + $offset, [
                'pid' => $offset === 0 ? 0 : $root + $pages[$offset][0],
                'title' => $fields['title'] . ' DE',
                'doktype' => 1,
                'hidden' => $hidden,
                'sys_language_uid' => 1,
                'l10n_parent' => $root + $offset,
            ]);
        }
        foreach ([61, 62, 63] as $offset) {
            $title = $pages[$offset][1]['title'];
            $this->text($root + $offset, 'Text DE of ' . $title, 'Live text', ['sys_language_uid' => 1, 'l18n_parent' => $this->element($root + $offset, 'Text of ' . $title)]);
        }
        $site = $this->siteFinder->getSiteByRootPageId($root);
        // The core finds no address for t3://page and a hidden page, neither with a token nor with the cookie
        $redirects = ['redirect-to-visible' => 't3://page?uid=' . ($root + 11), 'redirect-to-other-site' => $this->siteFinder->getSiteByRootPageId(self::OTHER)->getBase() . 'hidden-page-of-the-other-site'];
        foreach (TargetsController::PATHS as $name => $path) {
            $redirects['redirect-to-' . $name] = $site->getBase() . $path;
        }
        foreach ($redirects as $source => $target) {
            $this->data('sys_redirect', null, ['pid' => 0, 'source_host' => $site->getBase()->getHost(), 'source_path' => '/mini/' . $source, 'target' => $target, 'target_statuscode' => 307]);
        }
        foreach ([58, 37, 81, 82, 83, 84] as $offset) {
            $this->text($root + $offset, 'Text of ' . $pages[$offset][1]['title'], 'Live text');
        }
    }

    private function buildOtherSite(): void
    {
        $this->nextContent = self::OTHER * 100;
        $this->useWorkspace(0);
        foreach ([['title' => 'Other site', 'is_siteroot' => 1, 'slug' => '/'], ['title' => 'Visible page of the other site'], ['title' => 'Hidden page of the other site', 'hidden' => 1]] as $offset => $fields) {
            $this->data('pages', self::OTHER + $offset, $fields + ['pid' => $offset === 0 ? 0 : ($offset === 1 ? self::OTHER : -(self::OTHER + 1)), 'doktype' => 1, 'hidden' => 0, 'perms_everybody' => 31]);
            $this->text(self::OTHER + $offset, 'Text of ' . $fields['title'], 'Live text');
        }
    }

    private function changeInWorkspace(int $root): void
    {
        $this->update('pages', $root + 32, ['title' => 'Renamed (new title)']);
        $this->update('tt_content', $this->element($root + 32, 'Text of Renamed'), ['bodytext' => 'Workspace text']);
        $this->update('pages', $root + 33, ['hidden' => 1]);
        $this->update('pages', $root + 34, ['hidden' => 0]);
        $this->command('pages', $root + 35, ['delete' => 1]);
        $this->command('pages', $root + 36, ['move' => $root + 31]);
        $this->data('pages', null, ['pid' => -($root + 34), 'title' => 'New in workspace', 'doktype' => 1, 'hidden' => 0, 'perms_everybody' => 31]);
        foreach ([43, 44] as $offset) {
            $page = $root + $offset;
            $this->update('tt_content', $this->element($page, 'Element changed'), ['bodytext' => 'Workspace text']);
            $this->update('tt_content', $this->element($page, 'Element to hide'), ['hidden' => 1]);
            $this->update('tt_content', $this->element($page, 'Element to show'), ['hidden' => 0]);
            $this->command('tt_content', $this->element($page, 'Element to delete'), ['delete' => 1]);
            $this->command('tt_content', $this->element($page, 'Element to move to the top'), ['move' => $page]);
            $this->command('tt_content', $this->element($page, 'Element to move to another page'), ['move' => $root + 31]);
            $this->text($page, 'Element new in workspace', 'Workspace text', after: $this->element($page, 'Element unchanged'));
        }
        $this->update('pages', $root + 58, ['title' => 'Public without access for editor (draft)']);
        $this->update('tt_content', $this->element($root + 58, 'Text of Public without access for editor'), ['bodytext' => 'Workspace text']);
    }

    /**
     * Adds an element after the given one, or after the last one of the page
     */
    private function text(int $page, string $header, string $bodytext = '', array $fields = [], ?int $after = null): int
    {
        $after ??= (int)$this->connectionPool->getConnectionForTable('tt_content')
            ->executeQuery('SELECT uid FROM tt_content WHERE pid = ? AND t3ver_wsid = 0 AND sys_language_uid = 0 ORDER BY sorting DESC', [$page])->fetchOne();
        return $this->data('tt_content', $this->nextContent++, $fields + ['pid' => $after === 0 ? $page : -$after, 'CType' => 'text', 'colPos' => 0, 'header' => $header, 'bodytext' => $bodytext, 'hidden' => 0]);
    }

    /**
     * @param array<string, string|int> $settings Fields of the first sheet
     */
    private function flexForm(array $settings): string
    {
        $fields = '';
        foreach ($settings as $name => $value) {
            $fields .= '<field index="' . $name . '"><value index="vDEF">' . htmlspecialchars((string)$value) . '</value></field>';
        }
        return '<?xml version="1.0" encoding="utf-8" standalone="yes" ?><T3FlexForms><data><sheet index="sDEF"><language index="lDEF">' . $fields . '</language></sheet></data></T3FlexForms>';
    }

    /**
     * Finds an element of the live workspace, also a hidden one
     */
    private function element(int $page, string $header): int
    {
        $uid = $this->connectionPool->getConnectionForTable('tt_content')
            ->executeQuery('SELECT uid FROM tt_content WHERE pid = ? AND header = ? AND t3ver_wsid = 0 AND sys_language_uid = 0', [$page, $header])->fetchOne();
        return $uid === false ? throw new \RuntimeException('No element "' . $header . '" on page ' . $page, 1797465002) : (int)$uid;
    }

    private function data(string $table, ?int $uid, array $fields): int
    {
        $handler = $this->handler();
        if ($uid !== null) {
            $fields['uid'] = $uid;
            $handler->suggestedInsertUids[$table . ':' . $uid] = true;
        }
        $handler->start([$table => ['NEW1' => $fields]], []);
        $handler->process_datamap();
        $this->check($handler);
        return (int)$handler->substNEWwithIDs['NEW1'];
    }

    private function update(string $table, int $uid, array $fields): void
    {
        $handler = $this->handler();
        $handler->start([$table => [$uid => $fields]], []);
        $handler->process_datamap();
        $this->check($handler);
    }

    private function command(string $table, int $uid, array $command): void
    {
        $handler = $this->handler();
        $handler->start([], [$table => [$uid => $command]]);
        $handler->process_cmdmap();
        $this->check($handler);
    }

    private function handler(): DataHandler
    {
        return GeneralUtility::makeInstance(DataHandler::class);
    }

    private function check(DataHandler $handler): void
    {
        if ($handler->errorLog !== []) {
            throw new \RuntimeException(implode(LF, $handler->errorLog), 1797465001);
        }
    }

    private function useWorkspace(int $workspace): void
    {
        $GLOBALS['BE_USER']->setTemporaryWorkspace($workspace);
        $this->context->setAspect('workspace', new WorkspaceAspect($workspace));
    }

    private function remove(int $root): void
    {
        $connection = $this->connectionPool->getConnectionForTable('pages');
        $range = ' BETWEEN ' . $root . ' AND ' . ($root + 99);
        $contentRange = ' BETWEEN ' . ($root * 100) . ' AND ' . ($root * 100 + 9999);
        $pages = $connection->executeQuery('SELECT uid FROM pages WHERE uid' . $range . ' OR uid' . $contentRange . ' OR pid' . $range . ' OR t3ver_oid' . $range . ' OR l10n_parent' . $range)->fetchFirstColumn();
        $list = implode(',', [0, ...array_map(intval(...), $pages)]);
        $list = substr($list, 2) ?: '-1';
        $connection->executeStatement('DELETE FROM sys_file_reference WHERE pid IN (' . $list . ')');
        $connection->executeStatement('DELETE FROM tt_content WHERE pid IN (' . $list . ') OR uid' . $contentRange . ' OR t3ver_oid' . $contentRange);
        $connection->executeStatement('DELETE FROM pages WHERE uid IN (' . $list . ')');
        $connection->executeStatement('DELETE FROM fe_users WHERE uid = ' . $root);
        $this->removeFromSearchIndex($list);
        $connection->executeStatement('DELETE FROM sys_redirect WHERE source_path LIKE ' . $connection->quote('/mini/redirect-to-%'));
        if ($root === self::TOKEN) {
            foreach (['fe_groups', 'sys_workspace'] as $table) {
                $connection->executeStatement('DELETE FROM ' . $table . ' WHERE uid = ' . $root);
            }
            $connection->executeStatement('DELETE FROM be_groups WHERE uid IN (' . implode(', ', [self::GROUP, self::MOUNT_GROUP, self::ENGLISH_GROUP, self::NO_WORKSPACE_GROUP]) . ')');
            $connection->executeStatement('DELETE FROM be_users WHERE uid BETWEEN ' . $root . ' AND ' . ($root + 6));
        }
    }

    /**
     * Pages of an earlier build may be in the search index. A test needs to know what a preview adds there.
     */
    private function removeFromSearchIndex(string $pages): void
    {
        $connection = $this->connectionPool->getConnectionForTable('index_section');
        $hashes = $connection->executeQuery('SELECT DISTINCT phash FROM index_section WHERE page_id IN (' . $pages . ')')->fetchFirstColumn();
        if ($hashes === []) {
            return;
        }
        $list = implode(',', array_map($connection->quote(...), $hashes));
        foreach (['index_phash', 'index_section', 'index_rel', 'index_grlist', 'index_fulltext'] as $table) {
            $connection->executeStatement('DELETE FROM ' . $table . ' WHERE phash IN (' . $list . ')');
        }
    }

    /**
     * The versions in the workspace get the next free uid. MySQL and MariaDB use a lower one again after this.
     */
    private function resetAutoIncrement(): void
    {
        $connection = $this->connectionPool->getConnectionForTable('pages');
        if (!$connection->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\AbstractMySQLPlatform) {
            return;
        }
        foreach (['pages', 'tt_content', 'sys_file_reference', 'sys_redirect'] as $table) {
            $connection->executeStatement('ALTER TABLE ' . $table . ' AUTO_INCREMENT = 1');
        }
    }

    /**
     * Versions in the workspace get the next free uid. In an empty database, that is the next fixed uid
     * of the mini site. MySQL and MariaDB start higher if the table has higher uids already.
     */
    private function startVersionsAt(int $uid): void
    {
        $connection = $this->connectionPool->getConnectionForTable('pages');
        if (!$connection->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\AbstractMySQLPlatform) {
            return;
        }
        foreach (['pages', 'tt_content', 'sys_file_reference'] as $table) {
            $connection->executeStatement('ALTER TABLE ' . $table . ' AUTO_INCREMENT = ' . $uid);
        }
    }

    private function hasWebhookForRedirects(): bool
    {
        $connection = $this->connectionPool->getConnectionForTable('sys_webhook');
        if (!$connection->createSchemaManager()->tablesExist(['sys_webhook'])) {
            return false;
        }
        return $connection->count('*', 'sys_webhook', ['webhook_type' => 'typo3/redirect-was-hit', 'disabled' => 0, 'deleted' => 0]) > 0;
    }

    /**
     * Covers what the mini site defines: its pages, elements, file references and redirects with the fields
     * it sets, and the versions in the workspace. Fields that other extensions add, the times, the file, the
     * host names, the position of the root pages and the uids of the versions belong to the instance, so the
     * records are compared in the order of their content. Two instances that print the same checksum have the
     * same mini site.
     */
    private function checksum(?string $file): string
    {
        $connection = $this->connectionPool->getConnectionForTable('pages');
        $fields = [
            'pages' => 'uid, pid, sorting, title, slug, doktype, hidden, starttime, endtime, fe_group, extendToSubpages, nav_hide, shortcut, is_siteroot, perms_everybody, sys_language_uid, l10n_parent, deleted, t3ver_oid, t3ver_wsid, t3ver_state, t3ver_stage',
            'tt_content' => 'uid, pid, sorting, CType, colPos, header, bodytext, pi_flexform, hidden, starttime, endtime, fe_group, image, imagewidth, sys_language_uid, l18n_parent, deleted, t3ver_oid, t3ver_wsid, t3ver_state, t3ver_stage',
            'sys_file_reference' => 'pid, uid_foreign, tablenames, fieldname, crop, deleted, t3ver_oid, t3ver_wsid, t3ver_state',
        ];
        $between = ' BETWEEN ' . self::TOKEN . ' AND ' . (self::OTHER + 99);
        $pages = $connection->executeQuery('SELECT ' . $fields['pages'] . ' FROM pages WHERE uid' . $between . ' OR pid' . $between . ' OR l10n_parent' . $between . ' OR t3ver_oid' . $between . ' ORDER BY uid')->fetchAllAssociative();
        $list = implode(',', array_column($pages, 'uid'));
        $rows = [];
        foreach (['tt_content', 'sys_file_reference'] as $table) {
            array_push($rows, ...$connection->executeQuery('SELECT ' . $fields[$table] . ' FROM ' . $table . ' WHERE pid IN (' . $list . ') ORDER BY uid')->fetchAllAssociative());
        }
        array_push($rows, ...$pages);
        foreach ($rows as &$row) {
            if ((int)$row['pid'] === 0) {
                unset($row['sorting']);
            }
            if ((int)$row['t3ver_wsid'] !== 0) {
                unset($row['uid']);
            }
        }
        unset($row);
        array_push($rows, ...$connection->executeQuery('SELECT source_host, source_path, target, target_statuscode FROM sys_redirect WHERE source_path LIKE ' . $connection->quote('/mini/%') . ' ORDER BY uid')->fetchAllAssociative());
        $hosts = [];
        foreach ([self::TOKEN => '@TOKEN_HOST@', self::COOKIE => '@BACKEND_HOST@', self::OTHER => '@OTHER_HOST@'] as $root => $placeholder) {
            $hosts[$this->siteFinder->getSiteByRootPageId($root)->getBase()->getHost()] = $placeholder;
        }
        $lines = array_map(static fn(array $row): string => strtr(json_encode($row, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), $hosts), $rows);
        sort($lines);
        $json = implode(LF, $lines) . LF;
        if ($file !== null) {
            file_put_contents($file, $json);
        }
        return substr(hash('sha256', $json), 0, 16) . ' (' . count($rows) . ' records)';
    }
}
