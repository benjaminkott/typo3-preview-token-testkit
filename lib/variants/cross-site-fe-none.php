<?php

// The browser sends the cookie of the frontend user in a cross-site frame too

declare(strict_types=1);

$GLOBALS['TYPO3_CONF_VARS']['FE']['cookieSameSite'] = 'none';
