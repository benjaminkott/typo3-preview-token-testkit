// The guards of the chain in TypeScript. Each mutation replaces `from` by `to` in `file`, which removes the
// guard. The JavaScript tests load the compiled files, so each mutation is built before the tests run.

const FRAME = 'Build/Sources/TypeScript/backend/preview/preview-frame.ts';
const NAVIGATION = 'Build/Sources/TypeScript/frontend/preview-navigation.ts';

export const MUTATIONS = [
  { name: "backend: message of another window", file: FRAME, from: "this.frame.contentWindow === null || event.source !== this.frame.contentWindow", to: "this.frame.contentWindow === null" },
  { name: "backend: page without an origin (sandbox)", file: FRAME, from: "event.origin === 'null'", to: "event.origin === 'never'" },
  { name: "backend: page reports an address of another origin", file: FRAME, from: "address.origin !== origin", to: "address.origin === 'never'" },
  { name: "backend: token for another origin goes to the page", file: FRAME, from: "address !== null && new URL(address).origin !== origin", to: "address === 'never'" },
  { name: "backend: denied page loads again and again", file: FRAME, from: "this.recoveries.has(address.href)", to: "this.recoveries.has('never')" },
  { name: "backend: answer readable for any page", file: FRAME, from: "address, opened: false }, origin)", to: "address, opened: false }, '*')" },
  { name: "backend: no limit on token requests", file: FRAME, from: "this.answeredRequests.length >= tokenRequestLimit", to: "this.answeredRequests.length >= tokenRequestLimit * 1000" },
  { name: "backend: several token requests at once", file: FRAME, from: "this.requestPending = true;", to: "this.requestPending = false;" },
  { name: "backend: address with token handed on", file: FRAME, from: "address = withoutToken(new URL(value))", to: "address = new URL(value)" },
  { name: "page: answer of another window", file: NAVIGATION, from: "event.source !== window.parent", to: "event.source === undefined" },
  { name: "page: answer of another origin", file: NAVIGATION, from: "event.origin !== this.backendOrigin", to: "event.origin === 'never'" },
  { name: "page: request readable for any window", file: NAVIGATION, from: "address: address.href }, this.backendOrigin)", to: "address: address.href }, '*')" },
  { name: "page: address readable for any window", file: NAVIGATION, from: "address: window.location.href }, this.backendOrigin)", to: "address: window.location.href }, '*')" },
  { name: "page: form for another origin asks for a token", file: NAVIGATION, from: "action.origin === window.location.origin ?", to: "action.origin !== 'never' ?" },
];
