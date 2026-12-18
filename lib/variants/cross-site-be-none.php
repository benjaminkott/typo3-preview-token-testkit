<?php

// The browser sends the cookie of the backend with each request of a foreign website

declare(strict_types=1);

$GLOBALS['TYPO3_CONF_VARS']['BE']['cookieSameSite'] = 'none';
