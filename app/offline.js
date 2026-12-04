'use strict';
/**
 * Rhino Manager: working when EarthRanger cannot be reached.
 *
 * The register is on this PC, so viewing, searching, maps, statistics and reports need no
 * connection. Signing in does: EarthRanger checks the password and says what a person may do.
 * To let people in while EarthRanger is unreachable, each successful sign-in leaves a record
 * in the encrypted register: the person's name, whether they are a superuser, and a salted
 * scrypt hash of the password (a one-way check; the password itself is never kept).
 *
 * While EarthRanger is unreachable:
 *   - a person who signed in through EarthRanger within OFFLINE_DAYS may sign in with the
 *     same password, to view only;
 *   - nothing can be changed, because EarthRanger cannot confirm who is a superuser and
 *     changes that belong in EarthRanger could not be made there;
 *   - no new sightings arrive.
 *
 * @module offline
 */
const crypto = require('crypto');
const { db, cfg } = require('./context.js');

const KEY_BYTES = 32;
const SALT_BYTES = 16;
const DAY_MS = 86400000;

/**
 * The one-way check value of a password.
 *
 * @param {string} password The password.
 * @param {string} salt The salt, base64.
 * @returns {string} The verifier, base64.
 */
function verifierOf(password, salt) {
    return crypto.scryptSync(password, Buffer.from(salt, 'base64'), KEY_BYTES).toString('base64');
}

/**
 * Keep what is needed to let a person view the register offline later.
 *
 * @param {string} username The person's EarthRanger user name.
 * @param {string} password The password EarthRanger has just accepted.
 * @param {{name: string, superuser: boolean}} me The person, from EarthRanger.
 * @returns {void}
 */
function remember(username, password, me) {
    const salt = crypto.randomBytes(SALT_BYTES).toString('base64');
    db().tx(() => {
        db().run(
            'INSERT INTO known_user (username, name, superuser, salt, verifier, last_online) ' +
                'VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET ' +
                'name = excluded.name, superuser = excluded.superuser, salt = excluded.salt, ' +
                'verifier = excluded.verifier, last_online = excluded.last_online',
            username,
            me.name || username,
            me.superuser ? 1 : 0,
            salt,
            verifierOf(password, salt),
            new Date().toISOString()
        );
    });
}

/**
 * Check an offline sign-in.
 *
 * @param {string} username The user name.
 * @param {string} password The password given.
 * @returns {{name: string}|null} The person when the password fits a recent enough sign-in.
 */
function check(username, password) {
    const known = db() && db().get('SELECT * FROM known_user WHERE username = ?', username);
    if (!known) {
        return null;
    }
    const given = Buffer.from(verifierOf(password, known.salt), 'base64');
    const kept = Buffer.from(known.verifier, 'base64');
    const age = Date.now() - Date.parse(known.last_online);
    const recent = age < cfg('OFFLINE_DAYS') * DAY_MS;
    return crypto.timingSafeEqual(given, kept) && recent ? { name: known.name } : null;
}

/**
 * Forget a person, so they can no longer sign in offline (EarthRanger refused them).
 *
 * @param {string} username The user name.
 * @returns {void}
 */
function forgetUser(username) {
    if (db() && db().get('SELECT 1 FROM known_user WHERE username = ?', username)) {
        db().tx(() => db().run('DELETE FROM known_user WHERE username = ?', username));
    }
}

module.exports = { remember, check, forgetUser };
