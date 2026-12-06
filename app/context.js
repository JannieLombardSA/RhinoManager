'use strict';
/**
 * Rhino Manager: what every part of the program shares.
 *
 * Holds the open register, the settings and the logger, and makes EarthRanger connections for
 * a signed-in person. Set once by core.start(); read everywhere else.
 *
 * @module context
 */
const { ER } = require('./er.js');
const fs = require('fs');
const path = require('path');
const { SILENT } = require('./log.js');

const BOUNDARY_FILE = 'boundary.json';

/** Settings and their values when data/settings.json leaves them out. */
/** Where the publisher's releases are found: the release folder of the public repository. */
const RELEASES_URL =
    'https://raw.githubusercontent.com/JannieLombardSA/RhinoManager/main/release/release.json';

const DEFAULTS = {
    /** The reserve's time zone, hours ahead of UTC (Botswana and South Africa: 2). */
    TZ_OFFSET_HOURS: 2,
    /** [south, north, west, east] in degrees; a sighting outside goes to review. null: no check. */
    RESERVE_BOUNDS: null,
    /** Code of a calf too small to notch: {mother} is the mother's notch, {year} the birth year. */
    CALF_CODE_PATTERN: '{mother}C{year}',
    /**
     * The reserve's ear-notch pattern (a key of notch.js PATTERNS, e.g. 'botswana'); a notch
     * number that cannot be cut under it is pointed out. Empty: no check.
     */
    NOTCH_PATTERN: '',
    /** Months between dehornings of one rhino; 0: the reserve does not dehorn. */
    DEHORN_INTERVAL_MONTHS: 0,
    /** The youngest age class that is dehorned. */
    DEHORN_FROM_CLASS: 'D',
    /** The youngest age class that may be notched without giving a reason. */
    NOTCH_FROM_CLASS: 'D',
    /** Folder for the nightly encrypted copy (the shared OneDrive folder); empty: no copy. */
    RHINO_BACKUP_FOLDER: '',
    /** The hour (reserve time) after which the nightly copy is made. */
    RHINO_BACKUP_HOUR: 2,
    /** How many nightly copies are kept. */
    RHINO_BACKUP_KEEP: 30,
    /** The ER dropdown the field staff pick the rhino from. */
    RHINO_ER_CHOICE_FIELD: 'll_rhino_id',
    /** ER forms that hold rhino sightings. */
    RHINO_SIGHTING_TYPES: ['rhino_sighting', 'rep_whiterhinorecord'],
    /** ER form for a rhino mortality report; empty: no ER report is made. */
    RHINO_MORTALITY_EVENT_TYPE: '',
    /** Fetch new sightings at most this often while someone allowed is using Rhino Manager. */
    RHINO_SYNC_MINUTES: 10,
    /** How long EarthRanger's answer about a person's rights is trusted. */
    RHINO_RIGHTS_MINUTES: 5,
    /** A rhino sighted further apart than this speed allows goes to review (0: no check). */
    RHINO_MAX_KMH: 12,
    /** Header that carries an EarthRanger profile id. */
    PROFILE_HEADER: 'USER-PROFILE',
    /** Language of the pages and messages (a file in app/lang). */
    /** Accounts that capture reports for other people; their own name is not an observer. */
    RHINO_ONBEHALF_ACCOUNTS: [],
    /** The word that starts the line in a report's notes naming who else was present. */
    RHINO_PRESENT_LABEL: 'Present',
    /** Plug-ins switched on. BREPP: the black rhino part, for Black Rhino Range Expansion sites. */
    RHINO_PLUGIN_BREPP: false,
    ER_LIST_WITH_CHANGES: true,
    /** Addresses (origins) of dashboards that may show Rhino Manager inside a frame. */
    EMBED_ORIGINS: [],
    /** Days after a sign-in through EarthRanger that a person may still sign in offline. */
    OFFLINE_DAYS: 14,
    /** Address of the publisher's release.json; empty: never look for updates. */
    UPDATE_URL: RELEASES_URL,
    LANGUAGE: 'en-GB',
    /** How phones reach Rhino Manager: pc (this PC only) or tailscale. Set by the phones card. */
    REACH: 'pc',
    /** The address phones open, kept from the last time phone access was switched on. */
    PHONE_ADDRESS: '',
    /** Ear drawings: label the rhino's own left and right (rhino) or the viewer's (viewer). */
    EAR_SIDES: 'rhino'
};

/** The shared state. Only core.start() and the tests change it. */
const state = {
    db: null,
    settings: {},
    log: SILENT,
    dataDir: null,
    allowHttp: false,
    fetchImpl: null,
    /** Another public release key file (tests only). */
    releaseKeyFile: null,
    startError: null,
    /** The reserve boundary (from data/boundary.json), or null. */
    boundary: null
};

/**
 * Read a setting, falling back to its default.
 *
 * @param {string} key Setting name, e.g. "RHINO_SYNC_MINUTES".
 * @returns {*} The value.
 */
function cfg(key) {
    const value = state.settings[key];
    return value === undefined ? DEFAULTS[key] : value;
}

/**
 * An EarthRanger connection for one signed-in person.
 *
 * @param {{tok: string, prof: (string|null)}} who The person.
 * @returns {ER} The connection.
 */
function erFor(who) {
    return new ER({
        base: cfg('ER_BASE_URL'),
        token: who.tok,
        profile: who.prof || null,
        profileHeader: cfg('PROFILE_HEADER'),
        allowHttp: state.allowHttp,
        fetchImpl: state.fetchImpl
    });
}

/**
 * The open register.
 *
 * @returns {import('./db.js').RhinoDB} The register.
 */
function db() {
    return state.db;
}

/**
 * The logger.
 *
 * @returns {{info: Function, warn: Function, error: Function}} The logger.
 */
function log() {
    return state.log;
}

/**
 * Load the reserve boundary from the data folder, if there is one.
 *
 * @returns {Object|null} The boundary.
 */
function loadBoundary() {
    const file = path.join(state.dataDir, BOUNDARY_FILE);
    state.boundary = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    return state.boundary;
}

/**
 * Keep a new reserve boundary in the data folder and start using it.
 *
 * @param {string} dataDir The data folder.
 * @param {Object} boundary From boundary.readBoundary.
 * @returns {void}
 */
function saveBoundary(dataDir, boundary) {
    fs.writeFileSync(path.join(dataDir, BOUNDARY_FILE), JSON.stringify(boundary));
    state.boundary = boundary;
}

module.exports = { DEFAULTS, state, cfg, erFor, db, log, loadBoundary, saveBoundary };
