<?php

declare(strict_types=1);

namespace Bk2k\PreviewTokenForms\Controller;

use Psr\Http\Message\ResponseInterface;
use TYPO3\CMS\Extbase\Mvc\Controller\ActionController;

/**
 * Links and forms to pages that need a simulated date or frontend user group, in plain HTML: the site itself would
 * create no link to a page that the preview does not show. The template has no inline script and no inline style, so
 * the page works with a strict Content Security Policy.
 */
final class TargetsController extends ActionController
{
    public const PATHS = [
        'hidden' => 'pages/hidden',
        'group-one' => 'simulation/group-page-one',
        'group-two' => 'simulation/group-page-two',
        'scheduled-one' => 'simulation/scheduled-page-one',
        'scheduled-two' => 'simulation/scheduled-page-two',
    ];

    public function showAction(): ResponseInterface
    {
        $base = rtrim((string)$this->request->getAttribute('site')->getBase(), '/') . '/';
        $targets = [];
        foreach (self::PATHS as $name => $path) {
            $targets[] = ['name' => $name, 'address' => $base . $path, 'redirect' => $base . 'redirect-to-' . $name];
        }
        $this->view->assignMultiple([
            'targets' => $targets,
            'ownGroup' => $base . self::PATHS['group-two'] . '?ADMCMD_simUser=9200',
            'ownDate' => $base . self::PATHS['scheduled-two'] . '?ADMCMD_simTime=' . strtotime('2031-06-01'),
        ]);
        return $this->htmlResponse();
    }
}
