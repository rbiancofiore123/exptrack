const js = require("@eslint/js");
const globals = require("globals");

/* money.js is loaded before app.js as a plain script, so its functions are globals there */
const money = Object.fromEntries(
  ["convert", "fxOf", "localDay", "validDay", "rateRange", "lastTable", "fxFromTable", "parse", "allot", "balances", "simplify"].map((n) => [n, "readonly"]),
);

module.exports = [
  { ignores: ["node_modules/**"] },
  js.configs.recommended,
  { files: ["app.js"], languageOptions: { sourceType: "script", ecmaVersion: 2022, globals: { ...globals.browser, ...money } } },
  { files: ["money.js"], languageOptions: { sourceType: "script", ecmaVersion: 2022, globals: { module: "writable" } } },
  { files: ["eslint.config.js", "test/**/*.js", "e2e/**/*.js"], languageOptions: { sourceType: "commonjs", ecmaVersion: 2022, globals: { ...globals.node, ...globals.browser } } },
  {
    rules: {
      "no-unused-vars": ["warn", { args: "none" }],
      eqeqeq: ["warn", "always"],
      "no-shadow": "warn",
      "prefer-const": "warn",
      "no-var": "warn",
      "no-empty": ["warn", { allowEmptyCatch: true }],
    },
  },
];
