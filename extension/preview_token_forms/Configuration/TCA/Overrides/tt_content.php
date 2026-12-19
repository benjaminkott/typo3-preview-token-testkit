<?php
defined('TYPO3') or die();

\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Forms', 'Preview token: Fluid forms (POST)');
\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Search', 'Preview token: Fluid form (GET)');
\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Navigation', 'Preview token: navigation');
\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Guards', 'Preview token: attempts to write');
\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Targets', 'Preview token: ways to pages with a simulation');
\TYPO3\CMS\Extbase\Utility\ExtensionUtility::registerPlugin('PreviewTokenForms', 'Session', 'Preview token: form with the session of the frontend user');
