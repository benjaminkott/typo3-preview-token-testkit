<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Bk2k\PreviewTokenForms\Command\BuildMiniSiteCommand as Mini;
use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

final class NavigationController extends ActionController
{
    public function __construct(private readonly SiteFinder $siteFinder) {}

    public function showAction(): ResponseInterface
    {
        $site = $this->request->getAttribute('site');
        $root = $site->getRootPageId();
        $page = $this->request->getAttribute('frontend.page.information')->getId();
        $other = $this->siteFinder->getSiteByRootPageId($root === Mini::TOKEN ? Mini::COOKIE : Mini::TOKEN);
        $this->view->assignMultiple([
            'hidden' => $root + Mini::PAGE_HIDDEN,
            'shortcut' => $root + Mini::PAGE_SHORTCUT,
            'redirect' => rtrim((string)$site->getBase(), '/') . '/redirect-to-hidden',
            'redirectVisible' => rtrim((string)$site->getBase(), '/') . '/redirect-to-visible',
            'otherNavigation' => $page === $root + Mini::PAGE_NAVIGATION_HIDDEN ? $root + Mini::PAGE_NAVIGATION_VISIBLE : $root + Mini::PAGE_NAVIGATION_HIDDEN,
            'otherHost' => rtrim((string)$other->getBase(), '/') . '/pages/hidden',
        ]);
        return $this->htmlResponse();
    }
}
