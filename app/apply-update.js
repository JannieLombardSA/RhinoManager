'use strict';
/**
 * Rhino Manager: putting a downloaded update in place.
 *
 * The running program never overwrites itself. An update is first checked and unpacked
 * into data/update/files (see update.js); the launcher calls applyStaged() here before it
 * starts the program, and rollBack() if the new version does not start. The data folder is
 * never touched.
 *
 * This file uses only Node's own modules, so it still works when the rest of the program is
 * half replaced.
 *
 * @module apply-update
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
/** Never replaced or removed by an update, whatever a release holds. */
/** Never replaced by an update: the data, and the Node.js the program runs on (it is in use
 * while the update is put in place, and comes only with the package "with Node.js"). */
const KEEP = ['data', '.git', 'node_modules', 'release', 'runtime'];

/**
 * The folders an update uses inside the data folder.
 *
 * @param {string} dataDir The data folder.
 * @returns {{dir: string, files: string, previous: string, ready: string, applied: string}}
 *     Paths.
 */
function places(dataDir) {
    const dir = path.join(dataDir, 'update');
    return {
        dir,
        files: path.join(dir, 'files'),
        previous: path.join(dir, 'previous'),
        ready: path.join(dir, 'ready.json'),
        applied: path.join(dir, 'applied.json')
    };
}

/**
 * Replace the top-level entries of one folder with those of another.
 *
 * @param {string} from Folder to copy from.
 * @param {string} to Folder to copy into.
 * @returns {string[]} The entries copied.
 */
function replaceEntries(from, to) {
    const names = fs.readdirSync(from).filter(name => KEEP.indexOf(name) < 0);
    names.forEach(name => {
        fs.rmSync(path.join(to, name), { recursive: true, force: true });
        fs.cpSync(path.join(from, name), path.join(to, name), { recursive: true });
    });
    return names;
}

/**
 * Put a staged update in place, keeping the replaced files for rollBack().
 *
 * @param {string} dataDir The data folder.
 * @param {string} [root] The program folder (tests pass their own).
 * @returns {string|null} The version put in place, or null when nothing was staged.
 */
function applyStaged(dataDir, root) {
    const at = places(dataDir);
    if (!fs.existsSync(at.ready) || !fs.existsSync(at.files)) {
        return null;
    }
    const programDir = root || ROOT;
    const ready = JSON.parse(fs.readFileSync(at.ready, 'utf8'));
    fs.rmSync(at.previous, { recursive: true, force: true });
    fs.mkdirSync(at.previous, { recursive: true });
    fs.readdirSync(at.files)
        .filter(name => KEEP.indexOf(name) < 0 && fs.existsSync(path.join(programDir, name)))
        .forEach(name => {
            fs.cpSync(path.join(programDir, name), path.join(at.previous, name), {
                recursive: true
            });
        });
    const names = replaceEntries(at.files, programDir);
    fs.writeFileSync(
        at.applied,
        JSON.stringify({ version: ready.version, from: ready.from, names, at: Date.now() })
    );
    fs.rmSync(at.ready, { force: true });
    fs.rmSync(at.files, { recursive: true, force: true });
    return ready.version;
}

/**
 * Put back the files an update replaced, after the new version failed to start.
 *
 * @param {string} dataDir The data folder.
 * @param {string} [root] The program folder (tests pass their own).
 * @returns {boolean} True when the earlier version was put back.
 */
function rollBack(dataDir, root) {
    const at = places(dataDir);
    if (!fs.existsSync(at.applied) || !fs.existsSync(at.previous)) {
        return false;
    }
    const applied = JSON.parse(fs.readFileSync(at.applied, 'utf8'));
    const programDir = root || ROOT;
    // what the update added and the earlier version did not have goes away again
    applied.names.forEach(name => {
        fs.rmSync(path.join(programDir, name), { recursive: true, force: true });
    });
    replaceEntries(at.previous, programDir);
    fs.writeFileSync(
        path.join(at.dir, 'failed.json'),
        JSON.stringify({ version: applied.version, at: Date.now() })
    );
    fs.rmSync(at.applied, { force: true });
    return true;
}

module.exports = { applyStaged, rollBack, places };
