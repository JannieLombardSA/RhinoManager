'use strict';
/**
 * Rhino Manager: looking for, checking and downloading a new release.
 *
 * A release is a zip of the program and a small file, release.json, that names the version,
 * the zip and the zip's SHA-256, signed with the publisher's private key. The matching
 * public key ships with the program (app/release-key.pub). Rhino Manager installs nothing
 * whose signature does not fit that key, so a release page that falls into the wrong hands
 * cannot push a program onto anyone's rhino register.
 *
 * Nothing here replaces the running program: stage() unpacks the release into
 * data/update/files and the launcher puts it in place at the next start (apply-update.js).
 *
 * The address of release.json is the setting UPDATE_URL; with it empty, or with no public
 * key, Rhino Manager never looks.
 *
 * @module update
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { state, cfg } = require('./context.js');
const { need, Refuse } = require('./check.js');
const { readZip } = require('./boundary.js');
const { places } = require('./apply-update.js');
const text = require('./text.js');

const PRODUCT = 'rhino-manager';
const KEY_FILE = path.join(__dirname, 'release-key.pub');
const TIMEOUT_MS = 20000;
const MAX_MANIFEST_BYTES = 100000;
const MAX_ZIP_BYTES = 60 * 1024 * 1024;
/** Versions are major.minor.patch: 1.4.2 is the second fix of the fourth feature release. */
/** major.minor.fix, with a fourth number for a patch to a release (1.4.7.1). */
const VERSION_FORM = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/;
const FILE_FORM = /^[A-Za-z0-9._-]+\.zip$/;

/**
 * The text a release's signature covers.
 *
 * @param {string} version The version.
 * @param {string} sha256 The zip's SHA-256, in hex.
 * @returns {Buffer} The signed text.
 */
function signedText(version, sha256) {
    return Buffer.from([PRODUCT, version, sha256].join('\n'), 'utf8');
}

/**
 * Compare two versions of the form major.minor.fix, with an optional fourth number for a
 * patch (1.4.7.1 is newer than 1.4.7).
 *
 * @param {string} a One version.
 * @param {string} b The other.
 * @returns {number} Above 0 when a is newer, below 0 when older, 0 when the same.
 */
function compareVersions(a, b) {
    const parts = v => String(v).split(/[.-]/).map(Number);
    const left = parts(a);
    const right = parts(b);
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const difference = (left[i] || 0) - (right[i] || 0);
        if (difference !== 0) {
            return difference;
        }
    }
    return 0;
}

/**
 * The publisher's public key, if this copy has one.
 *
 * @param {string} [keyFile] Another key file (tests only).
 * @returns {crypto.KeyObject|null} The key.
 */
function publicKey(keyFile) {
    const file = keyFile || state.releaseKeyFile || KEY_FILE;
    return fs.existsSync(file) ? crypto.createPublicKey(fs.readFileSync(file, 'utf8')) : null;
}

/**
 * Fetch an address, with a time limit and a size limit.
 *
 * @param {string} url The address.
 * @param {number} maxBytes The most to accept.
 * @returns {Promise<Buffer>} The contents.
 */
async function download(url, maxBytes) {
    need(/^https:\/\//.test(url) || state.allowHttp, 'update.err.https');
    const fetcher = state.fetchImpl || fetch;
    let res;
    try {
        res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
    } catch (err) {
        throw new Refuse(text.t('update.err.unreachable', { reason: err.message }));
    }
    need(res.ok, 'update.err.unreachable', { reason: 'HTTP ' + res.status });
    const data = Buffer.from(await res.arrayBuffer());
    need(data.length <= maxBytes, 'update.err.tooBig');
    return data;
}

/**
 * Read and check a release.json: the right product, sensible fields and a signature that
 * fits the public key.
 *
 * @param {Buffer} raw The file.
 * @returns {Object} The manifest.
 */
function readManifest(raw) {
    const key = publicKey();
    need(key, 'update.err.noKey');
    let manifest;
    try {
        manifest = JSON.parse(raw.toString('utf8'));
    } catch {
        throw new Refuse(text.t('update.err.badManifest'));
    }
    const sound =
        manifest.product === PRODUCT &&
        VERSION_FORM.test(manifest.version) &&
        FILE_FORM.test(manifest.file) &&
        /^[0-9a-f]{64}$/.test(manifest.sha256) &&
        typeof manifest.signature === 'string';
    need(sound, 'update.err.badManifest');
    const signed = crypto.verify(
        null,
        signedText(manifest.version, manifest.sha256),
        key,
        Buffer.from(manifest.signature, 'base64')
    );
    need(signed, 'update.err.badSignature');
    return manifest;
}

/**
 * What is known without asking the release page: the running version, whether updates are
 * set up, and an update waiting for a restart or one that failed.
 *
 * @param {string} current The running version.
 * @returns {Object} The state of updates.
 */
function status(current) {
    const at = places(state.dataDir);
    const read = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
    return {
        current,
        url: cfg('UPDATE_URL') || '',
        has_key: Boolean(publicKey()),
        staged: read(at.ready),
        failed: read(path.join(at.dir, 'failed.json'))
    };
}

/**
 * Ask the release page whether there is a newer release.
 *
 * @param {string} current The running version.
 * @returns {Promise<Object>} status() plus the latest version, whether it is newer and its notes.
 */
async function check(current) {
    need(cfg('UPDATE_URL'), 'update.err.noUrl');
    const manifest = readManifest(await download(cfg('UPDATE_URL'), MAX_MANIFEST_BYTES));
    return Object.assign(status(current), {
        latest: manifest.version,
        newer: compareVersions(manifest.version, current) > 0,
        notes: Array.isArray(manifest.notes) ? manifest.notes.map(String) : [],
        manifest
    });
}

/**
 * Where one file of a release goes under data/update/files. Releases hold one folder at the
 * top; that folder's name is dropped.
 *
 * @param {string} name The name inside the zip.
 * @param {string} filesDir data/update/files.
 * @returns {string|null} The path, or null for an entry to leave out.
 */
function placeFor(name, filesDir) {
    const parts = name.split('/').slice(1);
    const safe =
        parts.length > 0 && parts.every(p => p && p !== '.' && p !== '..' && !/[\\:]/.test(p));
    need(safe, 'update.err.badZip');
    return parts[0] === 'data' ? null : path.join(filesDir, ...parts);
}

/**
 * Download the newest release, check it against its signed SHA-256 and unpack it, ready
 * for the launcher to put in place at the next start.
 *
 * @param {string} current The running version.
 * @param {{user: string}} who Who asked.
 * @returns {Promise<{version: string, from: string, files: number}>} What was staged.
 */
async function stage(current, who) {
    const found = await check(current);
    need(found.newer, 'update.err.upToDate', { version: current });
    const manifest = found.manifest;
    const zip = await download(new URL(manifest.file, cfg('UPDATE_URL')).href, MAX_ZIP_BYTES);
    const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
    need(sha256 === manifest.sha256, 'update.err.badDownload');
    let files;
    try {
        files = readZip(zip);
    } catch {
        throw new Refuse(text.t('update.err.badZip'));
    }
    const names = Object.keys(files);
    need(
        names.some(n => /^[^/]+\/app\/server\.js$/.test(n)),
        'update.err.badZip'
    );
    const at = places(state.dataDir);
    fs.rmSync(at.files, { recursive: true, force: true });
    names.forEach(name => {
        const target = placeFor(name, at.files);
        if (target) {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, files[name]);
        }
    });
    const ready = { version: manifest.version, from: current, by: who.user, at: Date.now() };
    fs.writeFileSync(at.ready, JSON.stringify(ready));
    fs.rmSync(path.join(at.dir, 'failed.json'), { force: true });
    return { version: manifest.version, from: current, files: names.length };
}

module.exports = { status, check, stage, compareVersions, signedText, readManifest, PRODUCT };
