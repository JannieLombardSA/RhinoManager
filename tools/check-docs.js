'use strict';
/**
 * Check that every function, class and method has a JSDoc comment directly above it, as the
 * JavaScript guide asks ("Use JSDoc syntax for all public module, function, and variables").
 * Also checks that every file starts with a comment saying what it is.
 *
 * Usage: node tools/check-docs.js
 *
 * @module check-docs
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FOLDERS = ['app', 'app/public', 'tests', 'tools'];
/** A function declaration, a class, or a method inside a class body. */
const NEEDS_DOC = [
    /^\s*(async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(/,
    /^\s*class\s+[A-Za-z_$][\w$]*/,
    /^ {4}(async\s+)?(?!if\b|for\b|while\b|switch\b|catch\b|return\b)[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{\s*$/
];

/**
 * The JavaScript files to check.
 *
 * @returns {string[]} Paths.
 */
function files() {
    const out = [];
    FOLDERS.forEach(folder => {
        const dir = path.join(ROOT, folder);
        fs.readdirSync(dir)
            .filter(f => f.endsWith('.js'))
            .forEach(f => out.push(path.join(dir, f)));
    });
    return out;
}

/**
 * Problems in one file.
 *
 * @param {string} file Path.
 * @returns {string[]} Problems.
 */
function check(file) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const name = path.relative(ROOT, file);
    const problems = [];
    const opening = lines.slice(0, 4).join('\n');
    if (opening.indexOf('/**') < 0) {
        problems.push(name + ': no comment at the top saying what the file is');
    }
    lines.forEach((line, i) => {
        if (!NEEDS_DOC.some(pattern => pattern.test(line))) {
            return;
        }
        const above = i > 0 ? lines[i - 1].trim() : '';
        if (!above.endsWith('*/')) {
            problems.push(name + ':' + (i + 1) + ': no JSDoc comment above: ' + line.trim());
        }
    });
    return problems;
}

/**
 * Run the check.
 *
 * @returns {number} 0 when every function is documented, 1 otherwise.
 */
function main() {
    const problems = files().reduce((all, file) => all.concat(check(file)), []);
    problems.forEach(p => process.stdout.write(p + '\n'));
    process.stdout.write(problems.length + ' undocumented\n');
    return problems.length === 0 ? 0 : 1;
}

process.exitCode = main();
