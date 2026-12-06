// Flat config for the extension sources. The one rule that matters here is no-undef: a
// reference that does not exist is valid syntax, so nothing else catches a helper dropped
// during a refactor until it throws at runtime inside a catch.
export default [
  {
    files: ["panel.js", "background.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        chrome: "readonly", console: "readonly", fetch: "readonly", document: "readonly",
        window: "readonly", location: "readonly", performance: "readonly", navigator: "readonly",
        setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly",
        URL: "readonly", crypto: "readonly", Blob: "readonly", Image: "readonly", DOMParser: "readonly", AbortController: "readonly",
        RegExp: "readonly", Set: "readonly", Map: "readonly", Promise: "readonly",
      },
    },
    rules: { "no-undef": "error" },
  },
];
