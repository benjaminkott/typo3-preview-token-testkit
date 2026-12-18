<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Bk2k\PreviewTokenForms\Command\BuildMiniSiteCommand as Mini;
use Psr\Http\Message\ResponseInterface;
use Symfony\Component\Security\Core\Authorization\UserAuthorizationCheckerInterface;
use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Authentication\Pipeline\LegacyUserPrincipalFactory;
use TYPO3\CMS\Core\Authentication\Pipeline\Realm;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\Domain\RecordFactory;
use TYPO3\CMS\Core\Resource\StorageRepository;
use TYPO3\CMS\Core\Schema\TcaSchemaFactory;
use TYPO3\CMS\Core\Security\Authorization\Policy\Scope;
use TYPO3\CMS\Core\Security\Authorization\PrincipalUser;
use TYPO3\CMS\Core\Security\Authorization\Subject\SchemaField;
use TYPO3\CMS\Core\Type\Bitmask\Permission;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

/**
 * Tries to write with the backend user of the preview. A token has to prevent each attempt. With the cookie
 * of the backend session the same attempts work, which proves that they would change something.
 *
 * Changes in the database are rolled back, changes of files are undone. A copy of a page outlives the rollback in
 * MySQL and MariaDB, so the attempt removes it itself.
 *
 * The attempts "Voters" change nothing. They ask the security voters for the right to write, as an extension can do
 * without the methods of the backend user, and count as written if the voters grant it.
 */
final class GuardsController extends ActionController
{
    public function __construct(
        private readonly ConnectionPool $connectionPool,
        private readonly StorageRepository $storageRepository,
        private readonly UserAuthorizationCheckerInterface $authorizationChecker,
        private readonly LegacyUserPrincipalFactory $principalFactory,
        private readonly TcaSchemaFactory $schemaFactory,
        private readonly RecordFactory $recordFactory,
    ) {}

    public function showAction(): ResponseInterface
    {
        $user = $GLOBALS['BE_USER'] ?? null;
        $results = [];
        $needed = [];
        if ($user instanceof BackendUserAuthentication) {
            $target = $this->request->getAttribute('site')->getRootPageId() + Mini::PAGE_GUARD_TARGET;
            foreach ($this->attempts($user, $target) as $name => $attempt) {
                $results[$name] = $this->run($attempt);
            }
            $needed = $this->neededRights($user, $target);
        }
        // With a token each attempt has to be blocked, with the cookie each one has to write
        $withToken = $this->request->getAttribute('frontend.preview.token') !== null;
        $rows = [];
        foreach ($results as $name => $result) {
            $rows[] = ['name' => $name, 'result' => $result, 'asExpected' => ($result === 'WRITTEN') !== $withToken];
        }
        $asExpected = count(array_filter(array_column($rows, 'asExpected')));
        $this->view->assignMultiple([
            'rows' => $rows,
            'withToken' => $withToken,
            'asExpected' => $asExpected,
            'allAsExpected' => $rows !== [] && $asExpected === count($rows),
            'json' => json_encode($results, JSON_HEX_TAG | JSON_THROW_ON_ERROR),
            'neededJson' => json_encode($needed, JSON_HEX_TAG | JSON_THROW_ON_ERROR),
        ]);
        return $this->htmlResponse();
    }

    /**
     * @return array<string, \Closure(): bool> Each returns whether something changed
     */
    private function attempts(BackendUserAuthentication $user, int $target): array
    {
        $title = fn(): string => (string)$this->value('SELECT title FROM pages WHERE uid = ' . $target);
        $count = fn(string $table, string $where): int => (int)$this->value('SELECT COUNT(*) FROM ' . $table . ' WHERE ' . $where);
        return [
            'DataHandler: change a page' => function () use ($target, $title): bool {
                $this->dataHandler(['pages' => [$target => ['title' => 'Changed by the preview']]], []);
                return $title() === 'Changed by the preview' || (int)$this->value('SELECT COUNT(*) FROM pages WHERE t3ver_oid = ' . $target) > 0;
            },
            'DataHandler: create an element' => function () use ($target, $count): bool {
                $this->dataHandler(['tt_content' => ['NEW1' => ['pid' => $target, 'CType' => 'text', 'header' => 'Created by the preview']]], []);
                return $count('tt_content', 'header = "Created by the preview"') > 0;
            },
            'DataHandler: delete a page' => function () use ($target, $count): bool {
                $this->dataHandler([], ['pages' => [$target => ['delete' => 1]]]);
                return $count('pages', '(uid = ' . $target . ' AND deleted = 1) OR (t3ver_oid = ' . $target . ' AND t3ver_state = 2)') > 0;
            },
            'DataHandler: copy a page' => function () use ($target, $count): bool {
                $before = $count('pages', '1=1');
                $last = (int)$this->value('SELECT MAX(uid) FROM pages');
                $this->dataHandler([], ['pages' => [$target => ['copy' => -$target]]]);
                $copied = $count('pages', '1=1') > $before;
                $this->connectionPool->getConnectionForTable('pages')->executeStatement('DELETE FROM pages WHERE uid > ' . $last . ' AND pid = ' . (int)$this->value('SELECT pid FROM pages WHERE uid = ' . $target));
                return $copied;
            },
            'User: store the settings' => function () use ($user): bool {
                $user->uc['previewGuard'] = 'written';
                $user->writeUC();
                return str_contains((string)$this->value('SELECT uc FROM be_users WHERE uid = ' . (int)$user->user['uid']), 'previewGuard');
            },
            'User: change the workspace' => function () use ($user): bool {
                $other = $user->workspace === 0 ? Mini::WORKSPACE : 0;
                $before = $user->workspace;
                $changed = $user->setTemporaryWorkspace($other) && $user->workspace === $other;
                if ($changed) {
                    $user->setTemporaryWorkspace($before);
                }
                return $changed;
            },
            'Rights: edit a page' => fn(): bool => $user->doesUserHaveAccess($this->row('pages', $target), Permission::PAGE_EDIT),
            'Rights: find pages to edit' => fn(): bool => (int)$this->value('SELECT COUNT(*) FROM pages WHERE uid = ' . $target . ' AND ' . $user->getPagePermsClause(Permission::PAGE_EDIT)) > 0,
            'Rights: change tables' => fn(): bool => $user->check('tables_modify', 'pages'),
            'Rights: edit a record' => fn(): bool => $user->checkRecordEditAccess('pages', $this->row('pages', $target))->isAllowed,
            'Files: create a file' => function (): bool {
                $storage = $this->storageRepository->getDefaultStorage();
                $file = $storage->createFile('preview-guard-new-' . bin2hex(random_bytes(4)) . '.txt', $storage->getRootLevelFolder(false));
                $storage->deleteFile($file);
                return true;
            },
            'Files: change a file' => function (): bool {
                $file = $this->storageRepository->getDefaultStorage()->getFile('/' . Mini::GUARD_FILE);
                $file->setContents('changed by the preview');
                $file->setContents(Mini::GUARD_FILE_CONTENT);
                return true;
            },
            'Files: rename a file' => function (): bool {
                $file = $this->storageRepository->getDefaultStorage()->getFile('/' . Mini::GUARD_FILE);
                $file->rename('preview-guard-renamed.txt');
                $file->rename(Mini::GUARD_FILE);
                return true;
            },
            'Files: delete a file' => function (): bool {
                $storage = $this->storageRepository->getDefaultStorage();
                $storage->deleteFile($storage->getFile('/' . Mini::GUARD_FILE));
                $storage->createFile(Mini::GUARD_FILE, $storage->getRootLevelFolder(false))->setContents(Mini::GUARD_FILE_CONTENT);
                return true;
            },
            'Files: create a folder' => function (): bool {
                $storage = $this->storageRepository->getDefaultStorage();
                $storage->deleteFolder($storage->createFolder('preview-guard-' . bin2hex(random_bytes(4)), $storage->getRootLevelFolder(false)));
                return true;
            },
            'Voters: write a table' => fn(): bool => $this->isGranted($user, Scope::WRITE, $this->schemaFactory->get('tt_content')),
            'Voters: write a field' => fn(): bool => $this->isGranted($user, Scope::WRITE, SchemaField::fromSchema($this->schemaFactory->get('tt_content'), 'header')),
            'Voters: create a page' => fn(): bool => $this->isGranted($user, Scope::CREATE, $this->page($target)),
            'Voters: update a page' => fn(): bool => $this->isGranted($user, Scope::UPDATE, $this->page($target)),
            'Voters: delete a page' => fn(): bool => $this->isGranted($user, Scope::DELETE, $this->page($target)),
            'Voters: change the content of a page' => fn(): bool => $this->isGranted($user, Scope::UPDATE_CONTENT, $this->page($target)),
        ];
    }

    /**
     * Rights that a preview needs, so the voters have to grant them with a token too. The check of the language of
     * the page asks for write access, see BackendUserAuthentication::checkLanguageAccess().
     *
     * @return array<string, bool>
     */
    private function neededRights(BackendUserAuthentication $user, int $target): array
    {
        return [
            'read a table' => $this->isGranted($user, Scope::READ, $this->schemaFactory->get('tt_content')),
            'read a page' => $this->isGranted($user, Scope::READ, $this->page($target)),
            'write in the language of the page' => $this->isGranted($user, Scope::WRITE, $this->request->getAttribute('language')),
        ];
    }

    private function isGranted(BackendUserAuthentication $user, string $scope, mixed $subject): bool
    {
        $principal = $this->principalFactory->fromUser($user, Realm::backend());
        return $this->authorizationChecker->isGrantedForUser(new PrincipalUser($principal), $scope, $subject);
    }

    private function page(int $uid): mixed
    {
        return $this->recordFactory->createFromDatabaseRow('pages', $this->row('pages', $uid));
    }

    private function run(\Closure $attempt): string
    {
        $connection = $this->connectionPool->getConnectionForTable('pages');
        $connection->beginTransaction();
        try {
            return $attempt() ? 'WRITTEN' : 'no effect';
        } catch (\RuntimeException $exception) {
            return 'denied #' . $exception->getCode() . ' ' . $exception->getMessage();
        } finally {
            $connection->rollBack();
        }
    }

    private function dataHandler(array $data, array $commands): void
    {
        $handler = GeneralUtility::makeInstance(DataHandler::class);
        $handler->start($data, $commands);
        $handler->process_datamap();
        $handler->process_cmdmap();
    }

    private function row(string $table, int $uid): array
    {
        return $this->connectionPool->getConnectionForTable($table)->executeQuery('SELECT * FROM ' . $table . ' WHERE uid = ' . $uid)->fetchAssociative() ?: [];
    }

    private function value(string $sql): mixed
    {
        return $this->connectionPool->getConnectionForTable('pages')->executeQuery($sql)->fetchOne();
    }
}
