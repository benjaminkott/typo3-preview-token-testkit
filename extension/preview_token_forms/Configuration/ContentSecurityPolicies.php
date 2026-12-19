<?php

// A strict policy for the websites: a script or style element needs a nonce, and neither 'unsafe-inline' nor a host
// allows one. Only used in requests with the setting "csp", see lib/request-settings.php.

declare(strict_types=1);

use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Directive;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Mutation;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\MutationCollection;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\MutationMode;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Scope;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\SourceKeyword;
use TYPO3\CMS\Core\Type\Map;

return Map::fromEntries([
    Scope::frontend(),
    new MutationCollection(
        new Mutation(MutationMode::Set, Directive::ScriptSrc, SourceKeyword::nonceProxy),
        new Mutation(MutationMode::Set, Directive::StyleSrc, SourceKeyword::self, SourceKeyword::nonceProxy),
        new Mutation(MutationMode::Set, Directive::StyleSrcAttr, SourceKeyword::none),
    ),
]);
