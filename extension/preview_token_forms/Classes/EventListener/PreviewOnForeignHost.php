<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\EventListener;

use Bk2k\PreviewTokenForms\Command\BuildMiniSiteCommand as Mini;
use TYPO3\CMS\Backend\Routing\Event\AfterPagePreviewUriGeneratedEvent;
use TYPO3\CMS\Core\Attribute\AsEventListener;
use TYPO3\CMS\Core\Http\Uri;

/**
 * Sends the preview of one page to a host that is no site of the installation, as for a decoupled frontend
 */
final class PreviewOnForeignHost
{
    public const ADDRESS = 'https://decoupled.example/preview-of-the-page';

    #[AsEventListener('preview-token-forms/preview-on-foreign-host')]
    public function __invoke(AfterPagePreviewUriGeneratedEvent $event): void
    {
        if ($event->getPageId() === Mini::TOKEN + Mini::PAGE_FOREIGN_HOST) {
            $event->setPreviewUri(new Uri(self::ADDRESS));
        }
    }
}
