<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

/**
 * A form that keeps its value in the session of the frontend user, as a shopping cart does
 */
final class SessionController extends ActionController
{
    private const KEY = 'preview_token_forms_note';

    public function showAction(): ResponseInterface
    {
        $this->view->assign('note', (string)$this->request->getAttribute('frontend.user')->getKey('ses', self::KEY));
        return $this->htmlResponse();
    }

    public function rememberAction(string $note): ResponseInterface
    {
        $user = $this->request->getAttribute('frontend.user');
        $user->setKey('ses', self::KEY, $note);
        $user->storeSessionData();
        return $this->redirect('show');
    }
}
