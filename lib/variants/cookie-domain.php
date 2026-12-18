<?php

// The cookie of the backend reaches the token site too, so no preview needs a token

declare(strict_types=1);

$GLOBALS['TYPO3_CONF_VARS']['BE']['cookieDomain'] = '@BACKEND_HOST@';
