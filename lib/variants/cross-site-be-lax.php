<?php

// The browser sends the cookie of the backend when a foreign website opens the backend in a window

declare(strict_types=1);

$GLOBALS['TYPO3_CONF_VARS']['BE']['cookieSameSite'] = 'lax';
