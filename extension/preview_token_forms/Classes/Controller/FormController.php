<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Bk2k\PreviewTokenForms\Command\BuildMiniSiteCommand as Mini;
use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Extbase\Attribute\Validate;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

final class FormController extends ActionController
{
    public function __construct(private readonly SiteFinder $siteFinder) {}

    public function showAction(): ResponseInterface
    {
        $root = $this->request->getAttribute('site')->getRootPageId();
        $other = $this->siteFinder->getSiteByRootPageId($root === Mini::TOKEN ? Mini::COOKIE : Mini::TOKEN);
        $this->view->assign('otherHost', rtrim((string)$other->getBase(), '/') . '/pages/hidden');
        return $this->htmlResponse();
    }

    public function resultAction(
        #[Validate(validator: 'NotEmpty')]
        string $name,
        string $topic,
        string $message,
    ): ResponseInterface {
        $this->view->assignMultiple(['name' => $name, 'topic' => $topic, 'message' => $message]);
        return $this->htmlResponse();
    }

    public function saveAction(string $name, string $topic, string $message): ResponseInterface
    {
        return $this->redirect('saved', null, null, ['name' => $name, 'topic' => $topic, 'message' => $message]);
    }

    public function savedAction(string $name, string $topic, string $message): ResponseInterface
    {
        $this->view->assignMultiple(['name' => $name, 'topic' => $topic, 'message' => $message]);
        return $this->htmlResponse();
    }
}
