# Rhino Manager coding standard

Rhino Manager follows the two guides kept in the LL Earth Ranger project:

- **JavaScript Best Practices Guide** (IBM, version 2013.11.19), for all JavaScript.
- **Good Coding Practices** (Daniel Perrefort, University of Pittsburgh, 2020), for the Python tools and for how the project is organised and documented.

Three checks enforce the standard, and all three must pass before a release:

```
npm run check     # eslint, then tools/check-docs.js, then tools/check-text.js
npm test          # node tests/run.js
```

## JavaScript: how each point of the guide is met

| Guide | How Rhino Manager meets it | Checked by |
|---|---|---|
| Avoid global variables | Every file is a module (`'use strict'`, `require`). The page script is wrapped in one function. | eslint `no-undef`, `no-implicit-globals` |
| Define all local vars at the top of each function | The guide was written for `var`, which leaks out of `{ }` blocks. Rhino Manager uses `const` and `let` only, which are block-scoped, so the problem the rule guards against cannot happen. Variables are declared where they are first needed. | eslint `no-var`, `prefer-const` |
| Use explicit comparators (`===`) | Always. "No value" is tested with `isMissing()` (`=== null \|\| === undefined`), never with `== null`. | eslint `eqeqeq` |
| Shortcuts for default values | `value \|\| default` where 0 and '' are not valid values. | review |
| Braces on the right of block definitions | Always, and every `if`, `for` and `while` has braces. | eslint `brace-style`, `curly` |
| Semicolons at the end of a line | Always. | eslint `semi` |
| No dangling commas | None, in code or JSON. | eslint `comma-dangle`, Prettier |
| Never use `eval()` | Not used, nor `new Function` or string timers. | eslint `no-eval`, `no-implied-eval`, `no-new-func` |
| No `debugger` statements | None. | eslint `no-debugger` |
| Naming conventions | camelCase for variables and functions, PascalCase for classes, UPPER_CASE for constants. Field names that come from EarthRanger or the database (`serial_number`, `rhino_id`) keep their own names. | eslint `camelcase` |
| No hyphens in variable names | None. | JavaScript does not allow them |
| Never test variables against text strings for events | Buttons are identified by `id` and `data-` attributes, never by their label. Choices are compared against constants (`STATUS.ALIVE`, `OP.ADD`). | review |
| Never hard-code strings | Every message a person can see is in `app/lang/en-GB.json` and reached by its key. A reserve can translate Rhino Manager by adding a file such as `app/lang/tn-BW.json` and setting `LANGUAGE`. The exceptions are the one line shown if the language file itself cannot be loaded, and the two messages in `Rhino Manager.cmd` about installing Node.js, which appear before any of Rhino Manager can run. | `tools/check-text.js` (no missing or unused keys) |
| Double quotes for translated strings | The language file is JSON, so its strings are double-quoted; translators never edit code. | JSON |
| No usernames or passwords in client code | None. Test accounts exist only in the pretend EarthRanger used by the tests. | review |
| Never persist passwords locally | The password goes straight to EarthRanger and is never stored. The browser keeps only a session number, for one tab. | review |
| Standard logging with useful details; proper levels; multiple arguments | `app/log.js` has `info`, `warn` and `error`, one file a day. The message and the details are separate arguments, so objects are written in full. | review |
| Comment complex logic; JSDoc for all public functions | Every file starts with a comment saying what it is; every function, class and method has a JSDoc comment; regular expressions have a comment saying what they match. | `tools/check-docs.js` |
| Be suspicious of logic inside loops | Database statements used in loops are prepared once outside the loop; whole batches run in one transaction. | review |
| Keep the DOM small; minimise DOM access | Each page is built as one string and inserted once; elements used repeatedly are looked up once. | review |
| Third-party libraries optimised | There are none: Rhino Manager needs only Node.js. | `package.json` |
| App startup | The page loads one CSS file and one script, then the words and settings, then the sign-in page. | review |
| Linting | ESLint with the rules in `eslint.config.js`, including the guide's recommended limits: nesting depth 3 and at most 3 parameters per function (longer argument lists are passed as one object). Lines are at most 100 characters. Prettier formats the code. | `npm run lint` |

## Python (the seed tools)

PEP 8 and PEP 257 as the second guide sets out: 4-space indents, lines of at most 79 characters, two blank lines before functions, one import per line, snake_case names, UPPER_CASE constants, and a docstring for the module and every function, written as a command ("Return ...") and listing arguments and returns.

## Project organisation

| Folder or file | What it holds |
|---|---|
| `app/` | The program (server, register logic, database, EarthRanger client) |
| `app/public/` | The pages |
| `app/lang/` | The words, one file per language |
| `tests/` | The test suite and a pretend EarthRanger |
| `tools/` | Checks for the standard, and each reserve's seed builder |
| `docs/` | This standard |
| `README.md` | What Rhino Manager is, how to set it up and use it |
| `CHANGELOG.md` | What changed in each release |
| `package.json` | The Node.js version needed and the commands to check and test |

Version control: every change is committed with a message saying what changed and why.

## Writing for people

All text is in British (South African) English: "organise", "colour", "licence" (noun), and dates written as 3 Dec 2026.
