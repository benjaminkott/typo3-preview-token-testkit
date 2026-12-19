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
  { name: "backend: used token stays in the history of the frame", file: FRAME, from: "this.frame.contentWindow?.location.replace(address);", to: "this.frame.src = address;" },
  { name: "backend: answer readable for any page", file: FRAME, from: "address, opened: false }, origin)", to: "address, opened: false }, '*')" },
  { name: "backend: no limit on token requests", file: FRAME, from: "this.tokenRequests.length >= tokenRequestLimit", to: "this.tokenRequests.length >= tokenRequestLimit * 1000" },
  { name: "backend: address with token handed on", file: FRAME, from: "return withoutToken(address);", to: "return address;" },
  { name: "backend: page opens the live page without a token", file: FRAME, from: "address: withEmptyToken(requestedAddress).href, opened: false", to: "address: withoutToken(requestedAddress).href, opened: false" },
  { name: "backend: reload opens the live page without a token", file: FRAME, from: "address = withEmptyToken(this.address).href", to: "address = this.address.href" },
  { name: "backend: unreadable answer counts as outside the preview", file: FRAME, from: "result.address !== null && typeof result.address !== 'string'", to: "result.address === 'never'" },
  { name: "page: answer of another window", file: NAVIGATION, from: "event.source !== window.parent", to: "event.source === undefined" },
  { name: "page: answer of another origin", file: NAVIGATION, from: "event.origin !== this.backendOrigin", to: "event.origin === 'never'" },
  { name: "page: request readable for any window", file: NAVIGATION, from: "address: address.href }, this.backendOrigin)", to: "address: address.href }, '*')" },
  { name: "page: address readable for any window", file: NAVIGATION, from: "address: window.location.href }, this.backendOrigin)", to: "address: window.location.href }, '*')" },
  { name: "page: opens the live page if the backend does not answer", file: NAVIGATION, from: "return result.href;", to: "return address.href;" },
  { name: "page: form for another origin asks for a token", file: NAVIGATION, from: "action.origin === window.location.origin ?", to: "action.origin !== 'never' ?" },
  { name: "page: a replaced navigation opens as well", file: NAVIGATION, from: "if (navigation === this.latestNavigation) {", to: "if (navigation > 0) {" },
  { name: "page: fields of the last submit stay in the form", file: NAVIGATION, from: "form.childElementCount > fieldsOfPage)", to: "form.childElementCount > fieldsOfPage + 1000)" },
];
