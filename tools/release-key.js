'use strict';
/**
 * Make the key pair that releases are signed with. Run once, by the publisher.
 *
 * The private key is written OUTSIDE the program folder, so it can never end up in a
 * release or in the repository. Keep it safe and keep a copy: whoever holds it can publish
 * updates that every installed Rhino Manager accepts, and without it no further update can
 * be published to the copies already installed.
 *
 * The public key is written to app/release-key.pub and ships with the program.
 *
 * Usage: node tools/release-key.js [private-key-file]
 *
 * @module release-key
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC_FILE = path.join(ROOT, 'app', 'release-key.pub');
const DEFAULT_PRIVATE = path.join(ROOT, '..', 'rhino-manager-release.key');

/**
 * Make the keys.
 *
 * @param {string} [privateFile] Where to write the private key.
 * @returns {number} 0 when made, 1 when refused.
 */
function main(privateFile) {
    const target = path.resolve(privateFile || DEFAULT_PRIVATE);
    if (fs.existsSync(target) || fs.existsSync(PUBLIC_FILE)) {
        process.stderr.write(
            'A release key exists already (' +
                (fs.existsSync(target) ? target : PUBLIC_FILE) +
                '). Nothing was changed.\n'
        );
        return 1;
    }
    if (!path.relative(ROOT, target).startsWith('..')) {
        process.stderr.write('The private key must be kept outside the program folder.\n');
        return 1;
    }
    const pair = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(target, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), {
        mode: 0o600
    });
    fs.writeFileSync(PUBLIC_FILE, pair.publicKey.export({ type: 'spki', format: 'pem' }));
    process.stdout.write(
        'Private key: ' +
            target +
            '\n  Keep it safe, keep a copy, never share or publish it.\n' +
            'Public key:  ' +
            PUBLIC_FILE +
            '\n  This ships with the program.\n'
    );
    return 0;
}

process.exitCode = main(process.argv[2]);
