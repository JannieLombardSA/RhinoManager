'use strict';
/**
 * Rhino Manager: reaching Rhino Manager from phones and other computers through Tailscale.
 *
 * Rhino Manager only ever listens on this PC (127.0.0.1). To let phones in, it asks the
 * Tailscale program on this PC to pass requests on ("tailscale serve"): Tailscale gives the PC
 * a private https address such as https://ops-pc.tail1234.ts.net that only devices signed in
 * to the same Tailscale account can open, with a proper certificate. Nothing is opened to the
 * internet and the register never leaves this PC: a phone shows the pages, it keeps no copy.
 *
 * Every request Tailscale passes on carries the Tailscale-User-Login header; server.js treats
 * such requests as coming from another device, never from this PC.
 *
 * Only the Tailscale command line is used, with fixed arguments; nothing a person types is
 * passed to it.
 *
 * @module reach
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { cfg, db } = require('./context.js');
const { Refuse } = require('./check.js');
const { t } = require('./text.js');

const RUN_TIMEOUT_MS = 20000;
const MAX_OUTPUT = 200000;
/** Where the Tailscale command line is usually installed. */
const KNOWN_PLACES = [
    'C:\\Program Files\\Tailscale\\tailscale.exe',
    'C:\\Program Files (x86)\\Tailscale\\tailscale.exe',
    '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
    '/usr/bin/tailscale',
    '/usr/local/bin/tailscale',
    '/opt/homebrew/bin/tailscale'
];
const DOWNLOAD = 'https://tailscale.com/download';

/**
 * The Tailscale command line on this PC, or null.
 *
 * @returns {string|null} Its path.
 */
function findTailscale() {
    if (process.env.RHINO_TAILSCALE_BIN) {
        return process.env.RHINO_TAILSCALE_BIN;
    }
    const dirs = String(process.env.PATH || '').split(path.delimiter);
    const names = process.platform === 'win32' ? ['tailscale.exe'] : ['tailscale'];
    for (const dir of dirs) {
        for (const name of names) {
            const file = path.join(dir, name);
            if (dir && fs.existsSync(file)) {
                return file;
            }
        }
    }
    return KNOWN_PLACES.find(file => fs.existsSync(file)) || null;
}

/**
 * Run the Tailscale command line.
 *
 * @param {string[]} args Fixed arguments.
 * @returns {Promise<{code: number, out: string, err: string}>} What it said.
 */
function run(args) {
    const bin = findTailscale();
    if (!bin) {
        return Promise.resolve({ code: -1, out: '', err: 'not installed' });
    }
    // a .js file stands in for Tailscale in the tests
    const [file, list] = /\.js$/.test(bin) ? [process.execPath, [bin].concat(args)] : [bin, args];
    return new Promise(resolve => {
        execFile(
            file,
            list,
            { timeout: RUN_TIMEOUT_MS, maxBuffer: MAX_OUTPUT, windowsHide: true },
            (error, out, err) => {
                let code = 0;
                if (error) {
                    code = typeof error.code === 'number' ? error.code : 1;
                }
                resolve({ code, out: String(out || ''), err: String(err || '') });
            }
        );
    });
}

/**
 * A web address in Tailscale's answer (to switch on HTTPS, for example).
 *
 * @param {string} said What Tailscale wrote.
 * @returns {string} The first https address on login.tailscale.com, or ''.
 */
function linkIn(said) {
    const found = String(said).match(/https:\/\/login\.tailscale\.com\/[^\s"']+/);
    return found ? found[0] : '';
}

/**
 * How things stand: Tailscale installed and signed in, this PC's private address, and
 * whether Rhino Manager is being passed on.
 *
 * @returns {Promise<Object>} The state, in words the Settings page can show.
 */
async function status() {
    const port = Number(process.env.RHINO_PORT) || Number(cfg('PORT')) || 8790;
    const mode = cfg('REACH') === 'tailscale' ? 'tailscale' : 'pc';
    const out = { mode, port, installed: Boolean(findTailscale()), download: DOWNLOAD };
    if (!out.installed) {
        return out;
    }
    const st = await run(['status', '--json']);
    let json = null;
    try {
        json = JSON.parse(st.out);
    } catch {
        json = null;
    }
    out.running = Boolean(json);
    if (!json) {
        out.problem = (st.err || st.out).trim().slice(0, 300);
        return out;
    }
    const self = json.Self || {};
    out.signed_in = json.BackendState === 'Running';
    out.state = json.BackendState || '';
    out.login_link = json.AuthURL || '';
    out.device = String(self.HostName || '');
    out.name = String(self.DNSName || '').replace(/\.$/, '');
    out.account =
        json.User && self.UserID && json.User[self.UserID] ? json.User[self.UserID].LoginName : '';
    out.https_ready = Array.isArray(json.CertDomains) && json.CertDomains.length > 0;
    out.address = out.name ? 'https://' + out.name : '';
    const served = await run(['serve', 'status', '--json']);
    let serve = null;
    try {
        serve = JSON.parse(served.out || '{}');
    } catch {
        serve = null;
    }
    out.serving = Boolean(serve && servesPort(serve, port));
    return out;
}

/**
 * Whether Tailscale's serve settings pass requests on to this port.
 *
 * @param {Object} serve The answer of "tailscale serve status --json".
 * @param {number} port Rhino Manager's port.
 * @returns {boolean} True when they do.
 */
function servesPort(serve, port) {
    const web = serve.Web || {};
    return Object.keys(web).some(host =>
        Object.keys((web[host] && web[host].Handlers) || {}).some(at => {
            const proxy = String(web[host].Handlers[at].Proxy || '');
            return new RegExp('^https?://(127\\.0\\.0\\.1|localhost):' + port + '/?$').test(proxy);
        })
    );
}

/**
 * Remember the way Rhino Manager is reached, and log the change.
 *
 * @param {Object} who The person.
 * @param {string} mode 'pc' or 'tailscale'.
 * @param {string} address The phone address, if any.
 * @returns {void}
 */
function remember(who, mode, address) {
    const settings = require('./settings.js');
    settings.save(who, { values: { REACH: mode, PHONE_ADDRESS: address || '' } });
}

/**
 * Let phones in: ask Tailscale to pass https requests to its private address on to Rhino
 * Manager on this PC. Only from this PC itself.
 *
 * @param {Object} who The person (must be on this PC).
 * @returns {Promise<{data: Object}>} The new state, or what Tailscale needs first.
 */
async function start(who) {
    if (!who.local) {
        throw new Refuse(t('reach.onlyHere'), 403);
    }
    const before = await status();
    if (!before.installed) {
        throw new Refuse(t('reach.notInstalled'));
    }
    if (!before.signed_in) {
        throw new Refuse(t('reach.notSignedIn'));
    }
    const done = await run(['serve', '--bg', '--https=443', 'http://127.0.0.1:' + before.port]);
    const said = (done.out + '\n' + done.err).trim();
    if (done.code !== 0) {
        const link = linkIn(said);
        return {
            data: Object.assign(before, {
                needs: link ? 'https' : 'other',
                link,
                said: said.slice(0, 600)
            })
        };
    }
    remember(who, 'tailscale', before.address);
    const after = await status();
    db().tx(() =>
        db().audit({
            who,
            action: 'phone access switched on',
            entity: 'settings',
            after: { address: after.address }
        })
    );
    return { data: after };
}

/**
 * Close the door to phones again. Only from this PC itself.
 *
 * @param {Object} who The person (must be on this PC).
 * @returns {Promise<{data: Object}>} The new state.
 */
async function stop(who) {
    if (!who.local) {
        throw new Refuse(t('reach.onlyHere'), 403);
    }
    const before = await status();
    if (before.installed && before.serving) {
        await run(['serve', '--https=443', 'off']);
    }
    remember(who, 'pc', '');
    db().tx(() =>
        db().audit({ who, action: 'phone access switched off', entity: 'settings', after: {} })
    );
    return { data: await status() };
}

module.exports = { status, start, stop, findTailscale, servesPort, linkIn };
