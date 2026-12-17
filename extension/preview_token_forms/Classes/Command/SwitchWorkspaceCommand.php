<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Command;

use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use TYPO3\CMS\Core\Database\ConnectionPool;

/**
 * Puts a user of the mini site into the live workspace (0) or the workspace of the mini site, so that the
 * next preview of this user uses it. Building the mini site again puts both users back into the live workspace.
 */
#[AsCommand('preview:minisite:workspace', 'Puts a user of the mini site into a workspace')]
final class SwitchWorkspaceCommand extends Command
{
    public function __construct(private readonly ConnectionPool $connectionPool)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('user', InputArgument::REQUIRED, 'mini-admin or mini-editor');
        $this->addArgument('workspace', InputArgument::REQUIRED, '0 or ' . BuildMiniSiteCommand::WORKSPACE);
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $user = (string)$input->getArgument('user');
        $workspace = (int)$input->getArgument('workspace');
        if (!in_array($user, ['mini-admin', 'mini-editor'], true) || !in_array($workspace, [0, BuildMiniSiteCommand::WORKSPACE], true)) {
            $output->writeln('<error>Use mini-admin or mini-editor and the workspace 0 or ' . BuildMiniSiteCommand::WORKSPACE . '</error>');
            return Command::INVALID;
        }
        $this->connectionPool->getConnectionForTable('be_users')->update('be_users', ['workspace_id' => $workspace], ['username' => $user, 'deleted' => 0]);
        $output->writeln($user . ' is in the workspace ' . $workspace);
        return Command::SUCCESS;
    }
}
