<?php

/*
 * Writes build/composer.json: a TYPO3 instance whose system extensions come from the linked core checkout
 * (path repositories, symlinked, nothing is written there) and whose other packages have the versions of
 * the composer.lock of that checkout. make setup runs it in the DDEV container: php lib/composer.php
 *
 * Composer blocks versions with a security advisory when it resolves packages; installing from a lock
 * file, as the core does, does not. The instance takes the versions that the core is tested with, also
 * such ones, so the block is off. The instance is a local test instance and must not be reachable from
 * outside.
 */

declare(strict_types=1);

function readJson(string $path): array
{
    return json_decode((string)file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
}

$kit = dirname(__DIR__);
$core = $kit . '/core';
$version = readJson($core . '/composer.json')['extra']['branch-alias']['dev-main'];

$systemExtensions = [];
foreach (glob($core . '/typo3/sysext/*/composer.json') as $file) {
    $systemExtensions[] = readJson($file)['name'];
}
sort($systemExtensions);
$systemExtensionVersions = array_fill_keys($systemExtensions, $version);

$pins = [];
foreach (readJson($core . '/composer.lock')['packages'] as $package) {
    if (!in_array($package['name'], $systemExtensions, true) && !str_starts_with($package['version'], 'dev-')) {
        $pins[$package['name']] = $package['version'];
    }
}

$extension = readJson($kit . '/extension/preview_token_forms/composer.json');

$composer = [
    'name' => 'local/preview-token-testkit-instance',
    'description' => 'Written by make setup, do not change',
    'type' => 'project',
    'license' => 'GPL-2.0-or-later',
    'repositories' => [
        ['type' => 'path', 'url' => '../core/typo3/sysext/*', 'options' => ['symlink' => true, 'versions' => $systemExtensionVersions]],
        ['type' => 'path', 'url' => '../extension/preview_token_forms', 'options' => ['symlink' => true]],
    ],
    'require' => $systemExtensionVersions + [$extension['name'] => $extension['version']] + $pins,
    'minimum-stability' => 'dev',
    'prefer-stable' => true,
    'config' => [
        'allow-plugins' => ['typo3/class-alias-loader' => true, 'typo3/cms-composer-installers' => true],
        'sort-packages' => true,
        'policy' => ['advisories' => ['block' => false]],
    ],
    'extra' => ['typo3/cms' => ['web-dir' => 'public']],
];

@mkdir($kit . '/build');
file_put_contents($kit . '/build/composer.json', json_encode($composer, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n");
printf("%d system extensions %s, %d packages of composer.lock\n", count($systemExtensions), $version, count($pins));
