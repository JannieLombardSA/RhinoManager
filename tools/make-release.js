'use strict';
/**
 * Build a release: the zip of the program and its signed release.json.
 *
 * Only the files listed in INCLUDE go in. The data folder, registers, seed files of a real
 * reserve, the private key and reserve-specific tests never do.
 *
 * Usage: node tools/make-release.js <private-key-file> [output-folder]
 * Then upload both files in the output folder to the release page.
 *
 * @module make-release
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INCLUDE = [
    'app',
    'demo',
    'docs',
    'tests',
    'tools',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'package.json',
    'eslint.config.js',
    '.editorconfig',
    '.prettierrc.json',
    '.gitignore',
    'Rhino Manager.cmd',
    'Stop Rhino Manager.cmd'
];
/** Left out wherever they are: a reserve's own data and checks. */
const EXCLUDE = [/(^|\/)data\//, /seed-[^/]*\.json$/, /reserve-checks\.js$/, /build_seed_[^/]*$/];
const TOP_FOLDER = 'RhinoManager';

/**
 * Every file under a path, as names relative to the root with forward slashes.
 *
 * @param {string} root The program folder.
 * @param {string} name A file or folder in it.
 * @returns {string[]} File names.
 */
function filesUnder(root, name) {
    const full = path.join(root, name);
    if (!fs.existsSync(full)) {
        return [];
    }
    if (!fs.statSync(full).isDirectory()) {
        return [name];
    }
    return fs
        .readdirSync(full)
        .sort()
        .flatMap(child => filesUnder(root, name + '/' + child));
}

/**
 * The notes of the newest release in CHANGELOG.md.
 *
 * @param {string} root The program folder.
 * @returns {string[]} One line per note.
 */
function latestNotes(root) {
    const { releaseNotes } = require(path.join(root, 'app', 'help.js'));
    const all = releaseNotes();
    return all.length > 0 ? all[0].lines : [];
}

/**
 * Build the release.
 *
 * @param {Object} job root (program folder), out (output folder), keyFile (private key).
 * @returns {{version: string, zip: string, manifest: string, files: number}} What was made.
 */
function build(job) {
    const root = job.root || ROOT;
    const { writeZip } = require(path.join(root, 'app', 'zip.js'));
    const update = require(path.join(root, 'app', 'update.js'));
    const version = require(path.join(root, 'app', 'core.js')).MANAGER_VERSION;
    const names = INCLUDE.flatMap(name => filesUnder(root, name)).filter(
        name => !EXCLUDE.some(pattern => pattern.test(name))
    );
    const zip = writeZip(
        names.map(name => ({
            name: TOP_FOLDER + '/' + name,
            data: fs.readFileSync(path.join(root, name))
        }))
    );
    const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
    const key = crypto.createPrivateKey(fs.readFileSync(job.keyFile, 'utf8'));
    const file = 'RhinoManager-' + version + '.zip';
    const manifest = {
        product: update.PRODUCT,
        version,
        file,
        size: zip.length,
        sha256,
        notes: latestNotes(root),
        signature: crypto.sign(null, update.signedText(version, sha256), key).toString('base64')
    };
    fs.mkdirSync(job.out, { recursive: true });
    fs.writeFileSync(path.join(job.out, file), zip);
    fs.writeFileSync(path.join(job.out, 'release.json'), JSON.stringify(manifest, null, 4));
    return {
        version,
        zip: path.join(job.out, file),
        manifest: path.join(job.out, 'release.json'),
        files: names.length
    };
}

if (require.main === module) {
    if (!process.argv[2]) {
        process.stderr.write('Usage: node tools/make-release.js <private-key-file> [output]\n');
        process.exitCode = 1;
    } else {
        const made = build({
            keyFile: process.argv[2],
            out: process.argv[3] || path.join(ROOT, 'release')
        });
        process.stdout.write(
            'Release ' +
                made.version +
                ': ' +
                made.files +
                ' files\n  ' +
                made.zip +
                '\n  ' +
                made.manifest +
                '\nUpload both files to the release page.\n'
        );
    }
}

module.exports = { build };
