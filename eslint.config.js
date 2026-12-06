'use strict';
/**
 * Lint rules for Rhino Manager.
 *
 * Taken from the two guides in the LL Earth Ranger project:
 *   "JavaScript Best Practices Guide" (IBM, 2013) and "Good Coding Practices" (Perrefort, 2020).
 * Where the 2013 guide predates modern JavaScript (it was written for `var`), the rule that keeps
 * its intent is used instead; see docs/CODING-STANDARD.md.
 */
const SERVICE_WORKER_GLOBALS = {
    self: 'readonly',
    caches: 'readonly',
    fetch: 'readonly',
    Response: 'readonly'
};
const NODE_GLOBALS = {
    require: 'readonly',
    module: 'writable',
    process: 'readonly',
    __dirname: 'readonly',
    console: 'readonly',
    Buffer: 'readonly',
    setTimeout: 'readonly',
    clearTimeout: 'readonly',
    setInterval: 'readonly',
    clearInterval: 'readonly',
    URL: 'readonly',
    URLSearchParams: 'readonly',
    fetch: 'readonly',
    AbortController: 'readonly',
    AbortSignal: 'readonly'
};
const BROWSER_GLOBALS = {
    window: 'readonly',
    document: 'readonly',
    location: 'readonly',
    sessionStorage: 'readonly',
    fetch: 'readonly',
    console: 'readonly',
    print: 'readonly',
    Date: 'readonly',
    navigator: 'readonly',
    Blob: 'readonly',
    URL: 'readonly',
    Uint8Array: 'readonly',
    setTimeout: 'readonly',
    clearTimeout: 'readonly',
    setInterval: 'readonly',
    String: 'readonly'
};
const RULES = {
    // General recommendations
    'no-undef': 'error', // avoid global variables
    'no-implicit-globals': 'error',
    'no-var': 'error', // block-scoped const/let instead of var
    'prefer-const': 'error',
    'vars-on-top': 'off', // only applies to var; see the standard
    eqeqeq: ['error', 'always'], // explicit comparators
    'brace-style': ['error', '1tbs'], // braces on the right
    curly: ['error', 'all'], // always braces
    semi: ['error', 'always'], // always semicolons
    'comma-dangle': ['error', 'never'], // no dangling commas
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-new-func': 'error',
    'no-debugger': 'error',
    'no-alert': 'error',
    // naming conventions; ER's field names are not ours, so properties are left alone
    camelcase: ['error', { properties: 'never' }],
    'no-shadow': 'error',
    'no-unused-vars': ['error', { args: 'after-used' }],
    'no-empty': ['error', { allowEmptyCatch: false }],
    'max-depth': ['error', 3],
    'max-params': ['error', 3],
    'max-len': ['error', { code: 100, ignoreUrls: true, ignoreRegExpLiterals: true }],
    'max-statements-per-line': ['error', { max: 1 }],
    'one-var': ['error', 'never'],
    'no-multi-assign': 'error',
    'no-nested-ternary': 'error',
    quotes: ['error', 'single', { avoidEscape: true }],
    'no-param-reassign': 'error',
    'no-loop-func': 'error'
};
module.exports = [
    { ignores: ['node_modules/**', 'data/**'] },
    {
        files: ['app/*.js', 'tests/*.js', 'tools/*.js', 'eslint.config.js'],
        languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: NODE_GLOBALS },
        rules: RULES
    },
    {
        files: ['app/public/*.js'],
        ignores: ['app/public/sw.js'],
        languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: BROWSER_GLOBALS },
        rules: RULES
    },
    {
        // the service worker runs apart from the page, with its own globals
        files: ['app/public/sw.js'],
        languageOptions: {
            ecmaVersion: 2023,
            sourceType: 'script',
            globals: SERVICE_WORKER_GLOBALS
        },
        rules: RULES
    }
];
