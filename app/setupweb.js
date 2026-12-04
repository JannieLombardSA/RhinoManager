'use strict';
/**
 * Rhino Manager: first-time setup in the browser.
 *
 * While there is no data/settings.json, the server answers only the setup page. That page
 * asks for the EarthRanger address and has an EarthRanger superuser sign in, which proves the
 * address works and that the person may set Rhino Manager up. It then asks a few plain
 * questions, writes the settings, makes the register and its key, loads a first register if
 * one is given, makes the shortcuts, and shows the key once.
 *
 * Setup is only answered from the PC itself, and only while Rhino Manager has no settings.
 *
 * @module setupweb
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ER, signIn } = require('./er.js');
const { makeShortcuts } = require('./shortcuts.js');
const { importSeed } = require('./seed.js');
const { readBoundary, BoundaryError } = require('./boundary.js');
const { saveBoundary } = require('./context.js');
const text = require('./text.js');
const { checkConnection } = require('./ercheck.js');

const LANG_DIR = path.join(__dirname, 'lang');
const MAX_FOLDER_SUGGESTIONS = 12;
const HOURS = { min: -12, max: 14 };

/**
 * Refuse with a message from the language file.
 *
 * @param {string} key Language key.
 * @param {Object} [vars] Values for the message.
 * @returns {{ok: false, error: string}} The answer.
 */
function refuse(key, vars) {
    return { ok: false, error: text.t(key, vars) };
}

/**
 * The languages Rhino Manager has words for.
 *
 * @returns {string[]} Language codes, e.g. ["en-GB"].
 */
function languages() {
    return fs
        .readdirSync(LANG_DIR)
        .filter(f => f.endsWith('.json'))
        .map(f => f.slice(0, -'.json'.length))
        .sort();
}

/**
 * Folders that are likely places for the nightly copy: OneDrive folders (personal, work and
 * shared libraries) and their first level of subfolders.
 *
 * @returns {string[]} Existing folders.
 */
function suggestFolders() {
    const roots = new Set();
    ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer'].forEach(name => {
        if (process.env[name]) {
            roots.add(process.env[name]);
        }
    });
    const home = os.homedir();
    listDirs(home)
        .filter(name => /^OneDrive/i.test(name))
        .forEach(name => roots.add(path.join(home, name)));
    const out = [];
    roots.forEach(root => {
        out.push(root);
        listDirs(root).forEach(name => out.push(path.join(root, name)));
    });
    return Array.from(new Set(out)).slice(0, MAX_FOLDER_SUGGESTIONS);
}

/**
 * The folders inside a folder, or none when it cannot be read.
 *
 * @param {string} folder The folder.
 * @returns {string[]} Folder names.
 */
function listDirs(folder) {
    try {
        return fs
            .readdirSync(folder, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && entry.name.charAt(0) !== '.')
            .map(entry => entry.name);
    } catch {
        return [];
    }
}

/**
 * What the setup page needs to start: languages, the time zone of this PC and folder
 * suggestions.
 *
 * @returns {Object} The answer.
 */
function status() {
    return {
        ok: true,
        setup: true,
        languages: languages(),
        offset_hours: -new Date().getTimezoneOffset() / 60,
        folders: suggestFolders(),
        windows: process.platform === 'win32'
    };
}

/**
 * Check that a folder exists, or can be made, and can be written to.
 *
 * @param {string} folder The folder.
 * @returns {{ok: boolean, error: (string|undefined)}} The answer.
 */
function checkFolder(folder) {
    const wanted = String(folder || '').trim();
    if (!wanted || !path.isAbsolute(wanted)) {
        return refuse('setup.err.folderNotFull');
    }
    try {
        fs.mkdirSync(wanted, { recursive: true });
        const probe = path.join(wanted, '.rhino-manager-check');
        fs.writeFileSync(probe, 'check');
        fs.unlinkSync(probe);
        return { ok: true };
    } catch (err) {
        return refuse('setup.err.folderNotWritable', { reason: err.message });
    }
}

/**
 * Sign in to EarthRanger and check the person is a superuser.
 *
 * @param {Object} body { address, username, password }.
 * @param {Object} env { clientId, allowHttp }.
 * @returns {Promise<Object>} { ok, name } or a refusal.
 */
async function checkEr(body, env) {
    const base = String(body.address || '')
        .trim()
        .replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+/.test(base) && !(env.allowHttp && /^http:\/\//.test(base))) {
        return refuse('setup.err.address');
    }
    const outcome = await signIn({
        base,
        clientId: env.clientId,
        username: String(body.username || '').trim(),
        password: String(body.password || ''),
        allowHttp: env.allowHttp
    });
    if (outcome.refused) {
        return refuse('err.wrongPassword');
    }
    if (outcome.down) {
        return refuse('setup.err.noEr', { reason: outcome.reason });
    }
    let me;
    try {
        me = await new ER({ base, token: outcome.token, allowHttp: env.allowHttp }).me();
    } catch (err) {
        return refuse('setup.err.noEr', { reason: err.message });
    }
    if (!me.superuser) {
        return refuse('setup.err.notSuperuser', { name: me.name || me.username });
    }
    // try every kind of call Rhino Manager will make, so a problem shows now and not later
    const test = await checkConnection(
        new ER({ base, token: outcome.token, allowHttp: env.allowHttp })
    );
    return {
        ok: true,
        name: me.name || me.username,
        username: me.username,
        address: base,
        checks: test.checks,
        all_ok: test.ok
    };
}

/**
 * Read a boundary from uploaded files and show it, so the person can check it before setup
 * finishes.
 *
 * @param {Object} body { files }.
 * @returns {Object} { ok, boundary } or a refusal.
 */
function checkBoundary(body) {
    try {
        return { ok: true, boundary: readBoundary(body.files) };
    } catch (err) {
        if (err instanceof BoundaryError) {
            return { ok: false, error: err.message };
        }
        throw err;
    }
}

/**
 * A number in a range, or null.
 *
 * @param {*} value What was sent.
 * @param {{min: number, max: number}} range Allowed range.
 * @returns {number|null} The number.
 */
function inRange(value, range) {
    const n = Number(value);
    return value !== '' && value !== null && isFinite(n) && n >= range.min && n <= range.max
        ? n
        : null;
}

/**
 * Turn the answers on the setup page into settings, or refuse.
 *
 * @param {Object} body The answers.
 * @returns {{settings: Object}|{error: string}} The settings.
 */
function settingsFrom(body) {
    const settings = {
        ER_BASE_URL: String(body.address || '')
            .trim()
            .replace(/\/+$/, ''),
        RESERVE_NAME: String(body.reserve || '')
            .trim()
            .slice(0, 80),
        LANGUAGE: languages().indexOf(body.language) >= 0 ? body.language : text.DEFAULT_LANGUAGE,
        TZ_OFFSET_HOURS: inRange(body.offset_hours, HOURS),
        RHINO_BACKUP_FOLDER: body.backup ? String(body.backup_folder || '').trim() : ''
    };
    if (!settings.RESERVE_NAME) {
        return { error: text.t('setup.err.reserve') };
    }
    if (settings.TZ_OFFSET_HOURS === null) {
        return { error: text.t('setup.err.offset') };
    }
    return { settings };
}

/**
 * Finish setup: check the answers again, write the settings, open the register, load the
 * first register if given, and make the shortcuts.
 *
 * @param {Object} body The answers, the superuser's password and an optional seed.
 * @param {Object} env { dataDir, clientId, allowHttp, open(settings) }; open() starts the
 *     register with the new settings and returns { ok, error }.
 * @returns {Promise<Object>} { ok, key, imported, warnings } or a refusal.
 */
async function finish(body, env) {
    const who = await checkEr(body, env);
    if (!who.ok) {
        return who;
    }
    const made = settingsFrom(body);
    if (made.error) {
        return { ok: false, error: made.error };
    }
    const boundary = body.boundary_files ? checkBoundary({ files: body.boundary_files }) : null;
    if (boundary && !boundary.ok) {
        return boundary;
    }
    if (made.settings.RHINO_BACKUP_FOLDER) {
        const folder = checkFolder(made.settings.RHINO_BACKUP_FOLDER);
        if (!folder.ok) {
            return folder;
        }
    }
    fs.mkdirSync(env.dataDir, { recursive: true });
    fs.writeFileSync(
        path.join(env.dataDir, 'settings.json'),
        JSON.stringify(made.settings, null, 4)
    );
    if (boundary) {
        saveBoundary(env.dataDir, boundary.boundary);
    }
    const opened = env.open(made.settings);
    if (!opened.ok) {
        return { ok: false, error: opened.error };
    }
    const warnings = [];
    let imported = null;
    if (body.seed) {
        try {
            imported = importSeed(
                body.seed,
                { user: who.username, name: who.name },
                body.seed_name || 'seed'
            );
        } catch (err) {
            warnings.push(text.t('setup.warn.seed', { reason: err.message }));
        }
    }
    const shortcutProblems = await makeShortcuts(
        { desktop: Boolean(body.desktop), startup: Boolean(body.startup) },
        {
            startName: text.t('setup.shortcut.startName'),
            startTip: text.t('setup.shortcut.startTip'),
            stopName: text.t('setup.shortcut.stopName'),
            stopTip: text.t('setup.shortcut.stopTip')
        }
    );
    if (shortcutProblems.length > 0) {
        warnings.push(text.t('setup.warn.shortcuts', { reason: shortcutProblems.join('; ') }));
    }
    const key = fs.readFileSync(path.join(env.dataDir, 'rhino.key'), 'utf8').trim();
    return { ok: true, key, imported, warnings };
}

module.exports = { status, checkFolder, checkEr, checkBoundary, finish };
