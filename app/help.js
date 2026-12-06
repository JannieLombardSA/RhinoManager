'use strict';
/**
 * Rhino Manager: the release notes and the manuals, for the Help page.
 *
 * Both are read from the files that ship with the program (CHANGELOG.md and docs/), so what
 * the Help page shows always belongs to the version that is running.
 *
 * @module help
 */
const fs = require('fs');
const path = require('path');
const { need, oneOf } = require('./check.js');

const ROOT = path.join(__dirname, '..');
const MANUALS = { user: 'USER-MANUAL.md', programmer: 'PROGRAMMER-MANUAL.md' };
const MAX_RELEASES = 30;

/**
 * The release notes, newest first, from CHANGELOG.md in the Keep a Changelog layout:
 * "## [1.4.6] - 2026-12-06", then "### Added", "### Changed", "### Fixed" and so on.
 *
 * @returns {Array<{version: string, date: string, sections: Array<{title: string,
 *     lines: string[]}>, lines: string[]}>} One entry per release.
 */
function releaseNotes() {
    const file = path.join(ROOT, 'CHANGELOG.md');
    if (!fs.existsSync(file)) {
        return [];
    }
    const releases = [];
    fs.readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .forEach(line => {
            const heading = /^## +\[?([^\]\s]+)\]?(?:\s+-\s+(\S+))?/.exec(line);
            const part = /^### +(.+)$/.exec(line);
            const release = releases[releases.length - 1];
            if (heading) {
                releases.push({
                    version: heading[1],
                    date: heading[2] || '',
                    sections: [],
                    lines: []
                });
            } else if (release && part) {
                release.sections.push({ title: part[1].trim(), lines: [] });
            } else if (release && line.trim()) {
                const text = line.replace(/^- +/, '').trim();
                if (release.sections.length === 0) {
                    release.sections.push({ title: '', lines: [] });
                }
                release.sections[release.sections.length - 1].lines.push(text);
                release.lines.push(text);
            }
        });
    return releases.slice(0, MAX_RELEASES);
}

/**
 * A manual as Markdown text.
 *
 * @param {string} name "user" or "programmer".
 * @returns {{name: string, markdown: string}} The manual.
 */
function manual(name) {
    const which = oneOf(name || 'user', Object.keys(MANUALS), 'err.noManual');
    const file = path.join(ROOT, 'docs', MANUALS[which]);
    need(fs.existsSync(file), 'err.noManual');
    return { name: which, markdown: fs.readFileSync(file, 'utf8') };
}

module.exports = { releaseNotes, manual };
