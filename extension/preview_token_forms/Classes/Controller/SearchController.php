<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

final class SearchController extends ActionController
{
    public function showAction(string $name = '', string $topic = '', string $message = ''): ResponseInterface
    {
        $this->view->assignMultiple(['name' => $name, 'topic' => $topic, 'message' => $message]);
        return $this->htmlResponse();
    }
}
