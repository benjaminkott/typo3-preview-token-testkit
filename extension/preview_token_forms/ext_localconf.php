<?php
defined('TYPO3') or die();

use Bk2k\PreviewTokenForms\Controller\FormController;
use Bk2k\PreviewTokenForms\Controller\GuardsController;
use Bk2k\PreviewTokenForms\Controller\NavigationController;
use Bk2k\PreviewTokenForms\Controller\SearchController;
use TYPO3\CMS\Extbase\Utility\ExtensionUtility;

ExtensionUtility::configurePlugin('PreviewTokenForms', 'Forms', [FormController::class => 'show, result, save, saved'], [FormController::class => 'show, result, save, saved']);
ExtensionUtility::configurePlugin('PreviewTokenForms', 'Search', [SearchController::class => 'show'], [SearchController::class => 'show']);
ExtensionUtility::configurePlugin('PreviewTokenForms', 'Navigation', [NavigationController::class => 'show'], [NavigationController::class => 'show']);
ExtensionUtility::configurePlugin('PreviewTokenForms', 'Guards', [GuardsController::class => 'show'], [GuardsController::class => 'show']);

// The browser adds the fields of a GET form to the address, so this address has no cHash
$GLOBALS['TYPO3_CONF_VARS']['FE']['cacheHash']['excludedParameters'][] = '^tx_previewtokenforms_search[';
