// The ways through the backend that the tests take to a preview, in the order of the comparison page. Each
// test names one with about() or checks() of fixtures.js; a test overrides the way of its describe block.
export const WAYS = {
  'preview-module': {
    title: 'Preview module',
    entry: 'Web › Preview, /typo3/module/page-preview',
    how: 'The page is shown in the frame of the module. The backend puts the first token into the address of the frame. For each next page the frame asks the backend window for a token with postMessage, and the backend issues it through the AJAX route preview_token. Links, forms, reloads and logins happen inside this frame.',
  },
  'view-button': {
    title: '"View" button of the preview module',
    entry: '/typo3/preview?url=…&page=…&hmac=…',
    how: 'A backend page in a new window that shows the page in a frame with a token.',
  },
  'page-module': {
    title: 'Page module: "View webpage"',
    entry: 'Web › Page, button in the doc header',
    how: 'Opens a new window: live /typo3/preview, in a workspace /typo3/workspace/preview-control.',
  },
  'list-module': {
    title: 'List module: "View webpage" and "View"',
    entry: 'Web › List, doc header and the actions of a record',
    how: 'Opens a new window like the page module, for a page or the page of a content element.',
  },
  'context-menu': {
    title: 'Context menu "Show"',
    entry: 'Page tree and records in the list module',
    how: 'Opens a new window like the page module.',
  },
  'edit-form': {
    title: 'Edit form: "View"',
    entry: 'FormEngine, "View" in the doc header',
    how: 'Saves the record, then opens a new window like the page module.',
  },
  'all-ways': {
    title: 'All ways compared',
    entry: 'The ways above, for the same page',
    how: 'Compares what the preview module, its "View" button, the page module, the list module and the context menu showed for the same page.',
  },
  'token-route': {
    title: 'Token route, called directly',
    entry: 'AJAX route preview_token (POST)',
    how: 'No click in the backend: the test asks for a token as the preview module does, often with changed fields, and a visitor then requests the address. This is what an attacker can do with a session of the backend.',
  },
  visitor: {
    title: 'Visitor without a backend',
    entry: 'The site, without login',
    how: 'Requests without a valid token, and what a visitor sees after the previews (page cache).',
  },
};
