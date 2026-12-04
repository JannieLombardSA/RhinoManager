'use strict';
/**
 * Rhino Manager: the launcher behind the shortcuts.
 *
 *   node app/launch.js          start Rhino Manager if it is not running, then open it in the
 *                               browser
 *   node app/launch.js quiet    start it if it is not running, without opening the browser
 *                               (for the Windows Startup folder)
 *   node app/launch.js stop     stop it
 *   node app/launch.js check    say whether this PC's Node.js is new enough (exit code 1 if not)
 *   node app/launch.js window   run it in this window with its messages on screen
 *
 * Rhino Manager runs in the background with no window. Its messages go to data/logs.
 *
 * @module launch
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { nodeIsRecentEnough } = require('./db.js');
const text = require('./text.js');
const { applyStaged, rollBack } = require('./apply-update.js');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.RHINO_DATA || path.join(ROOT, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const STOP_TOKEN_FILE = path.join(DATA_DIR, 'stop.token');
const DEFAULT_PORT = 8790;
const WAIT_STEP_MS = 300;
const WAIT_LIMIT_MS = 15000;
const ASK_TIMEOUT_MS = 2000;

/**
 * The port Rhino Manager listens on.
 *
 * @returns {number} The port.
 */
function port() {
    try {
        return Number(JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).PORT) || DEFAULT_PORT;
    } catch {
        return DEFAULT_PORT;
    }
}

/**
 * The address of the pages.
 *
 * @returns {string} e.g. http://127.0.0.1:8790/
 */
function address() {
    return 'http://127.0.0.1:' + port() + '/';
}

/**
 * True when Rhino Manager answers.
 *
 * @returns {Promise<boolean>} Running or not.
 */
async function isRunning() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ASK_TIMEOUT_MS);
    try {
        const res = await fetch(address() + 'api/health', { signal: controller.signal });
        return res.ok;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Wait until Rhino Manager answers, or give up.
 *
 * @returns {Promise<boolean>} True when it answers.
 */
async function waitUntilRunning() {
    const until = Date.now() + WAIT_LIMIT_MS;
    while (Date.now() < until) {
        if (await isRunning()) {
            return true;
        }
        await new Promise(resolve => setTimeout(resolve, WAIT_STEP_MS));
    }
    return false;
}

/**
 * Node.js options for the server. --use-system-ca makes Node trust the same certificates as
 * Windows and the browser, so EarthRanger can be reached on PCs where antivirus or a company
 * network checks secure connections. Older Node.js versions do not have it.
 *
 * @returns {string[]} Options.
 */
function nodeFlags() {
    return process.allowedNodeEnvironmentFlags.has('--use-system-ca') ? ['--use-system-ca'] : [];
}

/**
 * Run the server in this window, with its messages on screen (for finding problems).
 *
 * @returns {void}
 */
function runInWindow() {
    const child = spawn(process.execPath, nodeFlags().concat([path.join(__dirname, 'server.js')]), {
        cwd: os.tmpdir(),
        stdio: 'inherit',
        env: process.env
    });
    child.on('exit', code => {
        process.exitCode = code || 0;
    });
}

/**
 * Start the server in the background, with no window. The server finds its own files from
 * where server.js is, so it does not need to run from its folder.
 *
 * @returns {void}
 */
function startServer() {
    const child = spawn(process.execPath, nodeFlags().concat([path.join(__dirname, 'server.js')]), {
        // run from the temporary folder, not from the Rhino Manager folder, so Windows never
        // stops anyone deleting or replacing that folder while Rhino Manager runs
        cwd: os.tmpdir(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env
    });
    child.unref();
}

/**
 * Open an address in the PC's own browser.
 *
 * @param {string} url The address.
 * @returns {void}
 */
function openBrowser(url) {
    let command = 'xdg-open';
    let args = [url];
    if (process.platform === 'win32') {
        // "start" belongs to cmd; the empty "" is the window title it expects first
        command = 'cmd';
        args = ['/c', 'start', '""', url];
    } else if (process.platform === 'darwin') {
        command = 'open';
    }
    spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/**
 * Ask the running server to stop.
 *
 * @returns {Promise<void>} Done.
 */
async function stop() {
    if (!(await isRunning()) || !fs.existsSync(STOP_TOKEN_FILE)) {
        return;
    }
    const token = fs.readFileSync(STOP_TOKEN_FILE, 'utf8').trim();
    try {
        await fetch(address() + 'api/stop', { method: 'POST', headers: { 'X-Stop-Token': token } });
    } catch {
        // the server closes the connection as it stops; that is the expected answer
    }
}

/**
 * Wait until Rhino Manager no longer answers, or give up.
 *
 * @returns {Promise<void>} Done.
 */
async function waitUntilStopped() {
    const until = Date.now() + WAIT_LIMIT_MS;
    while (Date.now() < until && (await isRunning())) {
        await new Promise(resolve => setTimeout(resolve, WAIT_STEP_MS));
    }
}

/**
 * Start Rhino Manager, first putting a downloaded update in place. If the new version does
 * not start, the earlier one is put back and started instead.
 *
 * @returns {Promise<void>} Done.
 */
async function startWithUpdate() {
    const updated = applyStaged(DATA_DIR);
    startServer();
    if ((await waitUntilRunning()) || !updated) {
        return;
    }
    if (rollBack(DATA_DIR)) {
        startServer();
        await waitUntilRunning();
    }
}

/**
 * Do what the command line asks.
 *
 * @param {string|undefined} command undefined, "quiet", "stop", "restart", "check" or
 *     "window".
 * @returns {Promise<void>} Done.
 */
async function main(command) {
    if (command === 'check') {
        if (!nodeIsRecentEnough()) {
            process.stdout.write(text.t('err.nodeTooOld', { version: process.version }) + '\n');
            process.exitCode = 1;
        }
        return;
    }
    if (command === 'stop') {
        await stop();
        return;
    }
    if (command === 'window') {
        runInWindow();
        return;
    }
    if (command === 'restart') {
        await stop();
        await waitUntilStopped();
    }
    if (!(await isRunning())) {
        await startWithUpdate();
    }
    if (command !== 'quiet' && command !== 'restart') {
        openBrowser(address());
    }
}

main(process.argv[2]).catch(err => {
    process.stderr.write(err.message + '\n');
    process.exitCode = 1;
});
