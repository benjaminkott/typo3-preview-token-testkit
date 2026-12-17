base: 'https://@HOST@/mini/'
rootPageId: @ROOT@
websiteTitle: '@NAME@'
dependencies:
  - bk2k/preview-mini-site
languages:
  -
    title: English
    enabled: true
    languageId: 0
    base: /
    locale: en_US.UTF-8
    navigationTitle: English
    flag: us
  -
    title: German
    enabled: true
    languageId: 1
    base: /de/
    locale: de_DE.UTF-8
    navigationTitle: Deutsch
    flag: de
    fallbackType: strict
    fallbacks: ''
