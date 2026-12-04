'use strict';
/**
 * Rhino Manager: commands for the PC it runs on. Stop Rhino Manager before using them.
 *
 *   node app/cli.js status            what is in the register, and whether the change log
 *                                     checks out
 *   node app/cli.js import <file>     load the first register (only into an empty register)
 *   node app/cli.js export-key        show the key, to keep on paper or a USB stick in the safe
 *   node app/cli.js restore <file>    put a backup back (the register before is kept as
 *                                     rhino.db.before-restore)
 *
 * The data folder is ./data, or the folder in the RHINO_DATA environment variable.
 *
 * @module cli
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { RhinoDB, readFile, setOffset } = require('./db.js');
const { state, cfg, db } = require('./context.js');
const { takeLock, releaseLock } = require('./core.js');
const register = require('./register.js');
const { importSeed, readSeed } = require('./seed.js');
const { createLogger } = require('./log.js');
const text = require('./text.js');

const DATA_DIR = process.env.RHINO_DATA || path.join(__dirname, '..', 'data');
const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Print a line for the person at the keyboard.
 *
 * @param {string} line The text.
 * @returns {void}
 */
function say(line) {
    process.stdout.write(line + '\n');
}

/**
 * Read data/settings.json, or nothing when there is none yet.
 *
 * @returns {Object} Settings.
 */
function readSettings() {
    const file = path.join(DATA_DIR, 'settings.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

/**
 * Show the key.
 *
 * @returns {void}
 */
function exportKey() {
    const key = fs.readFileSync(path.join(DATA_DIR, 'rhino.key'), 'utf8').trim();
    say(text.t('cli.keyIntro') + '\n\n  ' + key + '\n');
}

/**
 * Put a backup back as the register.
 *
 * @param {string} file The backup.
 * @returns {void}
 */
function restore(file) {
    if (!file || !fs.existsSync(file)) {
        throw new Error(text.t('cli.needBackupFile'));
    }
    const snap = readFile(file, path.join(DATA_DIR, 'rhino.key'));
    if (!snap.tables || !snap.tables.rhino) {
        throw new Error(text.t('cli.noRegisterInFile'));
    }
    const lock = takeLock(DATA_DIR);
    try {
        const current = path.join(DATA_DIR, 'rhino.db');
        if (fs.existsSync(current)) {
            fs.copyFileSync(current, current + '.before-restore');
        }
        fs.copyFileSync(file, current);
    } finally {
        releaseLock(lock);
    }
    say(text.t('cli.restored', { file: path.basename(file), saved: snap.saved }));
}

/**
 * Open the register, optionally import a seed, and show what is in it.
 *
 * @param {string|null} seedFile A seed to import first, or null.
 * @returns {void}
 */
function statusOrImport(seedFile) {
    const lock = takeLock(DATA_DIR);
    try {
        state.db = new RhinoDB({ dataDir: DATA_DIR, log: createLogger(null) }).open();
        if (seedFile) {
            const who = { user: os.userInfo().username, name: text.t('cli.commandLine') };
            const counts = importSeed(readSeed(seedFile), who, seedFile);
            say(text.t('cli.imported', counts));
        }
        printStatus();
    } finally {
        if (db()) {
            db().close();
            state.db = null;
        }
        releaseLock(lock);
    }
}

/**
 * Print the register's contents and the state of the change log.
 *
 * @returns {void}
 */
function printStatus() {
    const summary = register.summary();
    const chain = db().verifyChain();
    say(
        text.t('cli.status', {
            alive: summary.population,
            sightings: db().get('SELECT COUNT(*) AS n FROM sighting').n,
            review: summary.review_open
        })
    );
    const classes = AGE_CLASSES.map(c => c + ' ' + summary.by_class[c].total).join(', ');
    say(text.t('cli.classes', { classes, unknown: summary.by_class['?'].total }));
    const key = chain.ok ? 'cli.logOk' : 'cli.logBad';
    say(text.t(key, { lines: chain.checked, at: chain.at }));
}

/**
 * Run the command given on the command line.
 *
 * @param {string[]} args The arguments after the script name.
 * @returns {void}
 */
function main(args) {
    state.settings = readSettings();
    text.load(cfg('LANGUAGE'));
    setOffset(cfg('TZ_OFFSET_HOURS'));
    const command = args[0];
    try {
        if (command === 'export-key') {
            exportKey();
        } else if (command === 'restore') {
            restore(args[1]);
        } else if (command === 'import') {
            if (!args[1]) {
                throw new Error(text.t('cli.needSeedFile'));
            }
            statusOrImport(args[1]);
        } else if (command === 'status') {
            statusOrImport(null);
        } else {
            say(text.t('cli.usage'));
        }
    } catch (err) {
        process.stderr.write(err.message + '\n');
        process.exitCode = 1;
    }
}

main(process.argv.slice(2));
