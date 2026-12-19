<?php

// Settings for single requests. A test sends the cookie kit_settings with the names below, separated by dots, see
// requestSettings() in browser/support/instance.js. So a test can lock the backend or take away a table while other
// tests run, and there is nothing to restore. build/config/system/additional.php loads this file.

declare(strict_types=1);

foreach (explode('.', is_string($_COOKIE['kit_settings'] ?? null) ? $_COOKIE['kit_settings'] : '') as $setting) {
    switch ($setting) {
        case 'admin-only':
            $GLOBALS['TYPO3_CONF_VARS']['BE']['adminOnly'] = 1;
            break;
        case 'nobody':
            $GLOBALS['TYPO3_CONF_VARS']['BE']['adminOnly'] = -1;
            break;
        case 'other-ip':
            // An address for documentation (RFC 5737), so no request comes from it
            $GLOBALS['TYPO3_CONF_VARS']['BE']['IPmaskList'] = '192.0.2.1';
            break;
        case 'csp':
            // The policy is in Configuration/ContentSecurityPolicies.php of the extension
            $GLOBALS['TYPO3_CONF_VARS']['SYS']['features']['security.frontend.enforceContentSecurityPolicy'] = true;
            break;
        case 'no-token-table':
            // A database of the same server without any table, made by deploy() in lib/common.sh
            $GLOBALS['TYPO3_CONF_VARS']['DB']['Connections']['KitEmpty'] = ['dbname' => 'kit_empty'] + $GLOBALS['TYPO3_CONF_VARS']['DB']['Connections']['Default'];
            $GLOBALS['TYPO3_CONF_VARS']['DB']['TableMapping']['sys_preview_token'] = 'KitEmpty';
            break;
    }
}
