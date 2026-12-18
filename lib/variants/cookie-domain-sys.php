<?php

// Like cookie-domain, but set for all cookies

declare(strict_types=1);

$GLOBALS['TYPO3_CONF_VARS']['SYS']['cookieDomain'] = '@BACKEND_HOST@';
