// ESLint flat config that only looks for names used but never defined in the worker files (the mistake `node --check`
// cannot see, which failed the first Ghostlight kit). The page scripts inside template strings are not parsed as code.
// Browser names that appear inside page.evaluate callbacks are declared so they do not show up as errors.
// Run from the repository root: ESLINT_USE_FLAT_CONFIG=true npx eslint@8 -c film-infra/worker/lint-worker.config.mjs film-infra/worker/*.mjs
const names = ['process', 'console', 'Buffer', 'fetch', 'AbortSignal', 'URL', 'URLSearchParams', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'structuredClone', 'performance', 'TextDecoder', 'TextEncoder', 'Uint8Array', 'Uint8ClampedArray', 'globalThis', 'Headers', 'Response', 'Request', 'FormData', 'Blob', 'queueMicrotask', 'atob', 'btoa', 'window', 'document', 'Image', 'getComputedStyle', 'scrollX', 'scrollY', 'matchMedia', 'DOMParser', 'XMLSerializer', 'SnowFilm', 'SnowModels', 'unescape'];
export default [
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: Object.fromEntries(names.map((k) => [k, 'readonly'])) },
    rules: { 'no-undef': 'error', 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-const-assign': 'error' },
  },
];
