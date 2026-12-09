'use strict';
/**
 * Build a release: the zip of the program and its signed release.json.
 *
 * Only the files listed in INCLUDE go in. The data folder, registers, seed files of a real
 * reserve, the private key and reserve-specific tests never do.
 *
 * Usage: node tools/make-release.js <private-key-file> [output-folder] [--node <node-zip>]
 * Then upload both files in the output folder to the release page.
 *
 * With --node and the official Node.js zip for Windows (node-vX.Y.Z-win-x64.zip from
 * nodejs.org), a second package is made for first installs: the same files with node.exe and
 * Node's licence in a runtime folder, so that a PC without Node.js needs nothing else. It is
 * not used for updates: an update never replaces the runtime folder.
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
    const made = {
        version,
        zip: path.join(job.out, file),
        manifest: path.join(job.out, 'release.json'),
        files: names.length
    };
    if (job.nodeZip) {
        made.full = buildWithNode({ root, out: job.out, version, names, nodeZip: job.nodeZip });
    }
    return made;
}

/**
 * The package for first installs: the program and the Node.js it runs on.
 *
 * @param {Object} job root, out, version, names (the program's files) and nodeZip (the
 *     official Node.js zip for Windows).
 * @returns {{zip: string, node: string, sha256: string}} The package, the Node.js version
 *     and the package's SHA-256.
 */
function buildWithNode(job) {
    const { writeZip } = require(path.join(job.root, 'app', 'zip.js'));
    const { readZip } = require(path.join(job.root, 'app', 'boundary.js'));
    const nodeFiles = readZip(fs.readFileSync(job.nodeZip));
    const pick = end =>
        Object.keys(nodeFiles).find(
            name => /^node-v[^/]+-win-x64\//.test(name) && name.endsWith(end)
        );
    const exe = pick('/node.exe');
    const licence = pick('/LICENSE');
    if (!exe || !licence) {
        throw new Error('Not the Node.js zip for Windows (no node.exe and LICENSE in it).');
    }
    const node = exe
        .split('/')[0]
        .replace(/^node-/, '')
        .replace(/-win-x64$/, '');
    const files = job.names
        .map(name => ({
            name: TOP_FOLDER + '/' + name,
            data: fs.readFileSync(path.join(job.root, name))
        }))
        .concat([
            { name: TOP_FOLDER + '/runtime/node.exe', data: nodeFiles[exe] },
            { name: TOP_FOLDER + '/runtime/LICENSE', data: nodeFiles[licence] },
            {
                name: TOP_FOLDER + '/runtime/README.txt',
                data: Buffer.from(
                    'Node.js ' +
                        node +
                        ' for Windows (64-bit), from nodejs.org, unchanged. Rhino Manager runs ' +
                        'on it.\r\nNode.js is free software under the licence in LICENSE.\r\n'
                )
            }
        ]);
    const zip = writeZip(files);
    const file = path.join(job.out, 'RhinoManager-' + job.version + '-with-Node.zip');
    fs.writeFileSync(file, zip);
    return { zip: file, node, sha256: crypto.createHash('sha256').update(zip).digest('hex') };
}

if (require.main === module) {
    if (!process.argv[2]) {
        process.stderr.write('Usage: node tools/make-release.js <private-key-file> [output]\n');
        process.exitCode = 1;
    } else {
        const args = process.argv.slice(2);
        const at = args.indexOf('--node');
        const nodeZip = at >= 0 ? args[at + 1] : null;
        if (at >= 0) {
            args.splice(at, 2);
        }
        const made = build({
            keyFile: args[0],
            out: args[1] || path.join(ROOT, 'release'),
            nodeZip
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
                '\nUpload both files to the release page.\n' +
                (made.full
                    ? 'First-install package with Node.js ' +
                      made.full.node +
                      ':\n  ' +
                      made.full.zip +
                      '\n  sha256 ' +
                      made.full.sha256 +
                      '\n'
                    : '')
        );
    }
}

module.exports = { build };
