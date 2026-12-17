"""Writes build/composer.json: a TYPO3 instance whose system extensions come from the linked core checkout
(path repositories, symlinked, nothing is written there) and whose other packages have the versions of the
composer.lock of that checkout. Usage: python3 -I lib/composer.py <kit folder>

Composer blocks versions with a security advisory when it resolves packages; installing from a lock file,
as the core does, does not. The instance takes the versions that the core is tested with, also such ones,
so the block is off. The instance is a local test instance and must not be reachable from outside."""
import glob, json, os, sys

kit = sys.argv[1]
core = os.path.join(kit, 'core')
root = json.load(open(os.path.join(core, 'composer.json')))
version = root['extra']['branch-alias']['dev-main']
sysexts = sorted(json.load(open(f))['name'] for f in glob.glob(os.path.join(core, 'typo3/sysext/*/composer.json')))
pins = {}
for package in json.load(open(os.path.join(core, 'composer.lock')))['packages']:
    if package['name'] not in sysexts and not package['version'].startswith('dev-'):
        pins[package['name']] = package['version']
extension = json.load(open(os.path.join(kit, 'extension/preview_token_forms/composer.json')))
composer = {
    'name': 'local/preview-token-testkit-instance',
    'description': 'Written by setup.sh, do not change',
    'type': 'project',
    'license': 'GPL-2.0-or-later',
    'repositories': [
        {'type': 'path', 'url': '../core/typo3/sysext/*', 'options': {'symlink': True, 'versions': {name: version for name in sysexts}}},
        {'type': 'path', 'url': '../extension/preview_token_forms', 'options': {'symlink': True}},
    ],
    'require': {**{name: version for name in sysexts}, extension['name']: extension['version'], **pins},
    'minimum-stability': 'dev',
    'prefer-stable': True,
    'config': {
        'allow-plugins': {'typo3/class-alias-loader': True, 'typo3/cms-composer-installers': True},
        'sort-packages': True,
        'policy': {'advisories': {'block': False}},
    },
    'extra': {'typo3/cms': {'web-dir': 'public'}},
}
os.makedirs(os.path.join(kit, 'build'), exist_ok=True)
with open(os.path.join(kit, 'build/composer.json'), 'w') as file:
    json.dump(composer, file, indent=4)
    file.write('\n')
print(f'{len(sysexts)} system extensions {version}, {len(pins)} packages of composer.lock')
