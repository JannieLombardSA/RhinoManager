'use strict';
/**
 * Rhino Manager: the database.
 *
 * WHAT IT IS
 *   A relational database (SQLite, built into Node.js) holding the reserve's rhino register:
 *   the animals, their ID codes over time, mothers and calves, notching, immobilisations,
 *   mortalities, removals, the sightings fetched from EarthRanger, and a change log that
 *   cannot be altered.
 *
 * HOW IT IS KEPT
 *   The database lives in memory while Rhino Manager runs. On disk it exists only as one
 *   encrypted file, data/rhino.db (AES-256-GCM), opened with the key in data/rhino.key.
 *   Every save writes a new file first and then swaps it in, so a power cut cannot leave a
 *   half-written file. The previous file is kept as data/rhino.db.prev.
 *
 * NEEDS
 *   Node.js 22.13 or newer (node:sqlite). Nothing else is installed.
 *
 * @module db
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { t } = require('./text.js');
const { SILENT } = require('./log.js');

const DB_VERSION = '1.4.8.1';
const SCHEMA_VERSION = 1;
/** First bytes of every encrypted file, so a wrong file is recognised before decrypting. */
const MAGIC = Buffer.from('RHINOMGR01');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const MS_PER_DAY = 86400000;
const DAYS_PER_MONTH = 30.4375;
const NODE_MIN = { major: 22, minor: 13 };
/** Separator between the fields of a change-log line when it is hashed (the "unit separator"). */
const HASH_SEPARATOR = '␟';
const BACKUP_PATTERN = /^rhino-manager-\d{4}-\d{2}-\d{2}\.rmbak$/;
/** Leftovers of an interrupted write in the backup folder: *.prev and *.tmp-<process> */
const LEFTOVER_PATTERN = /\.prev$|\.tmp-/;

let sqlite = null;

/**
 * Load node:sqlite, checking the Node.js version first.
 *
 * @returns {Object} The node:sqlite module.
 * @throws {Error} When Node.js is too old.
 */
function needSqlite() {
    if (sqlite) {
        return sqlite;
    }
    if (!nodeIsRecentEnough()) {
        throw new Error(t('err.nodeTooOld', { version: process.version }));
    }
    // node:sqlite prints an "experimental" warning once; it is harmless and would only
    // clutter the Rhino Manager window, so that one warning is held back while loading.
    const emit = process.emitWarning;
    process.emitWarning = function quietSqlite(warning, ...rest) {
        const text = String((warning && warning.message) || warning);
        if (/SQLite/.test(text)) {
            return undefined;
        }
        return emit.call(process, warning, ...rest);
    };
    try {
        sqlite = require('node:sqlite');
    } finally {
        process.emitWarning = emit;
    }
    return sqlite;
}

/**
 * Check the Node.js version.
 *
 * @returns {boolean} True when it is 22.13 or newer.
 */
function nodeIsRecentEnough() {
    const parts = process.versions.node.split('.').map(Number);
    if (parts[0] !== NODE_MIN.major) {
        return parts[0] > NODE_MIN.major;
    }
    return parts[1] >= NODE_MIN.minor;
}

/* ---------- the tables ---------- */
// Order matters: a table comes after every table it points to.
const SCHEMA = `
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE rhino (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  species TEXT NOT NULL DEFAULT 'white' CHECK (species IN ('white','black')),
  sex TEXT NOT NULL DEFAULT 'U' CHECK (sex IN ('M','F','U')),
  -- yyyy-mm-dd; the middle of the period when only a month or year is known
  dob TEXT,
  dob_precision TEXT NOT NULL DEFAULT 'day'
    CHECK (dob_precision IN ('day','month','year','estimate')),
  -- the date as recorded, e.g. 'Mar 2024 (identikit: Apr/May 2024)'
  dob_text TEXT,
  mother_id INTEGER REFERENCES rhino(id) ON DELETE SET NULL,
  -- a mother that never lived here, e.g. 'Shirley (Orapa)'
  mother_external TEXT,
  sire_id INTEGER REFERENCES rhino(id) ON DELETE SET NULL,
  origin TEXT NOT NULL DEFAULT 'born' CHECK (origin IN ('born','introduced','unknown')),
  -- e.g. 'Orapa Game Park, Apr 2023'
  origin_text TEXT,
  status TEXT NOT NULL DEFAULT 'alive'
    CHECK (status IN ('alive','dead','presumed_dead','removed')),
  orphan INTEGER NOT NULL DEFAULT 0 CHECK (orphan IN (0,1)),
  in_care INTEGER NOT NULL DEFAULT 0 CHECK (in_care IN (0,1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (mother_id IS NULL OR mother_id <> id)
);
CREATE TABLE rhino_code (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  -- '237', '237C2024', or an old ER value such as '237B'
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('notch','calf','legacy')),
  valid_from TEXT,
  -- empty while the code is in use
  valid_to TEXT,
  -- what the field staff see in ER's dropdown
  er_label TEXT,
  note TEXT
);
CREATE INDEX rhino_code_rhino ON rhino_code(rhino_id);
CREATE TABLE immobilisation (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  -- notching, dehorning, treatment, translocation, collaring ...
  reason TEXT,
  vet TEXT,
  drugs TEXT,
  lat REAL,
  lon REAL,
  outcome TEXT,
  notes TEXT,
  er_serial INTEGER
);
-- one dehorning of one rhino; the immobilisation it was done under holds vet, drugs and place
CREATE TABLE dehorning (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  immobilisation_id INTEGER REFERENCES immobilisation(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  -- horn removed, in grams
  front_mass_g REAL,
  rear_mass_g REAL,
  shavings_mass_g REAL,
  -- what was left on the rhino, in millimetres
  front_stump_mm REAL,
  rear_stump_mm REAL,
  -- microchip or serial numbers of the pieces
  horn_marks TEXT,
  stored_at TEXT,
  permit TEXT,
  dna_sample INTEGER NOT NULL DEFAULT 0 CHECK (dna_sample IN (0,1)),
  dna_ref TEXT,
  notes TEXT
);
CREATE INDEX dehorning_rhino ON dehorning(rhino_id);
CREATE TABLE notching (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  notch TEXT NOT NULL,
  left_ear TEXT,
  right_ear TEXT,
  vet TEXT,
  immobilisation_id INTEGER REFERENCES immobilisation(id) ON DELETE SET NULL,
  -- the age class on the day, kept for the record
  age_class TEXT,
  -- filled when notched below the youngest notching class
  override_reason TEXT,
  notes TEXT
);
CREATE TABLE mortality (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL UNIQUE REFERENCES rhino(id) ON DELETE CASCADE,
  presumed INTEGER NOT NULL DEFAULT 0 CHECK (presumed IN (0,1)),
  date_found TEXT,
  date_of_death TEXT NOT NULL,
  date_precision TEXT NOT NULL DEFAULT 'day'
    CHECK (date_precision IN ('day','month','year','estimate')),
  cause TEXT,
  cause_category TEXT CHECK (cause_category IS NULL OR cause_category IN
    ('natural','poaching','fighting','disease','accident','management','unknown','pending')),
  pm_conducted INTEGER NOT NULL DEFAULT 0 CHECK (pm_conducted IN (0,1)),
  pm_by TEXT,
  lat REAL,
  lon REAL,
  area TEXT,
  horns_recovered INTEGER CHECK (horns_recovered IS NULL OR horns_recovered IN (0,1)),
  horn_details TEXT,
  case_number TEXT,
  er_event_id TEXT,
  er_serial INTEGER,
  notes TEXT
);
CREATE TABLE removal (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('translocation','sale','return','other')),
  destination TEXT,
  permit TEXT,
  notes TEXT
);
-- a rhino brought onto the reserve: from where, when and under which permit
CREATE TABLE introduction (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  -- the day it arrived, yyyy-mm-dd
  date TEXT NOT NULL,
  -- the reserve, park or owner it came from
  source TEXT NOT NULL,
  -- its number or name there
  source_id TEXT,
  permit TEXT,
  -- the vet or company that moved it
  moved_by TEXT,
  notes TEXT
);
-- a sample taken for DNA (for example a RhODIS kit), and where it went
CREATE TABLE dna_sample (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  -- the day it was taken, yyyy-mm-dd
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('blood','tissue','hair','horn','dung','other')),
  -- the kit or sample number written on the tube or envelope
  sample_number TEXT,
  -- the laboratory it was sent to
  lab TEXT,
  sent_on TEXT,
  -- the laboratory's reference or result, when back
  result TEXT,
  notes TEXT
);
-- a landmark field staff pick in EarthRanger (with a direction from it, see places.js)
CREATE TABLE place (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  -- the value of its choice in EarthRanger
  er_value TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  added_at TEXT NOT NULL
);
-- a place name typed in reports, sorted out once: a landmark and direction, or no place
CREATE TABLE place_alias (
  id INTEGER PRIMARY KEY,
  -- the name in lower case without punctuation (places.keyOf)
  key TEXT NOT NULL UNIQUE,
  raw TEXT,
  -- null when the name is no place at all
  place_id INTEGER REFERENCES place(id),
  dir TEXT,
  added_at TEXT NOT NULL,
  added_by TEXT
);
CREATE TABLE sighting (
  id INTEGER PRIMARY KEY,
  er_serial INTEGER UNIQUE,
  er_id TEXT UNIQUE,
  er_form TEXT,
  -- local reserve time, yyyy-mm-dd hh:mm
  time TEXT NOT NULL,
  lat REAL,
  lon REAL,
  -- the standard place name once known (see places.js), otherwise what was typed
  location TEXT,
  -- the place as typed or picked in EarthRanger
  location_raw TEXT,
  place_id INTEGER REFERENCES place(id),
  -- at, north, north_east ... (places.DIRECTIONS)
  place_dir TEXT,
  -- visual, spoor, camera trap ...
  record_type TEXT,
  activity TEXT,
  reported_by TEXT,
  -- who created the report in EarthRanger, from its history there
  created_by TEXT,
  er_updated TEXT,
  imported_at TEXT NOT NULL,
  -- pictures attached to the report in EarthRanger: JSON [{id, name, at}]
  files TEXT
);
CREATE INDEX sighting_time ON sighting(time);
CREATE TABLE sighting_rhino (
  sighting_id INTEGER NOT NULL REFERENCES sighting(id) ON DELETE CASCADE,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  code_seen TEXT,
  condition REAL CHECK (condition IS NULL OR (condition >= 1 AND condition <= 5)),
  PRIMARY KEY (sighting_id, rhino_id)
);
CREATE INDEX sighting_rhino_rhino ON sighting_rhino(rhino_id);
-- people a report's notes name as also present (the recorder is sighting.reported_by)
CREATE TABLE sighting_observer (
  sighting_id INTEGER NOT NULL REFERENCES sighting(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (sighting_id, name)
);
-- ER sightings that could not be tied to a rhino
CREATE TABLE sighting_review (
  id INTEGER PRIMARY KEY,
  er_serial INTEGER NOT NULL,
  er_id TEXT,
  time TEXT,
  lat REAL,
  lon REAL,
  location TEXT,
  code_seen TEXT,
  reason TEXT NOT NULL,
  -- the kinds of fault, comma-separated (see KIND in sightings.js)
  kinds TEXT,
  reported_by TEXT,
  -- who created the report in EarthRanger, from its history there
  created_by TEXT,
  -- the condition scores the report recorded, as JSON by notch number or ID
  conditions TEXT,
  -- the pictures attached to the report, as JSON (see photoFiles in sightings.js)
  files TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','resolved','ignored')),
  resolved_by TEXT,
  resolved_at TEXT,
  resolution TEXT,
  UNIQUE (er_serial, code_seen)
);
-- what was wrong with each ER report, against the person who created it (see quality.js)
CREATE TABLE report_quality (
  er_serial INTEGER PRIMARY KEY,
  er_id TEXT,
  er_form TEXT,
  time TEXT NOT NULL,
  created_at TEXT,
  -- ER username and name of the person who created the report
  created_by TEXT,
  created_name TEXT,
  reported_by TEXT,
  -- the faults now, and when first seen, comma-separated (see KIND in sightings.js)
  kinds TEXT NOT NULL DEFAULT '',
  detail TEXT,
  first_kinds TEXT NOT NULL DEFAULT '',
  first_detail TEXT,
  first_seen TEXT NOT NULL,
  -- changes made to the report in EarthRanger after it was created
  edits INTEGER,
  corrected_at TEXT,
  corrected_by TEXT,
  taken_up_at TEXT,
  taken_up_by TEXT,
  taken_up_note TEXT
);
CREATE INDEX report_quality_creator ON report_quality(created_by);
-- people who have signed in through EarthRanger, so they can view the register while
-- EarthRanger cannot be reached; the verifier is a salted scrypt hash, never a password
CREATE TABLE known_user (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  name TEXT,
  superuser INTEGER NOT NULL DEFAULT 0 CHECK (superuser IN (0,1)),
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  last_online TEXT NOT NULL
);
-- every change Rhino Manager made in EarthRanger
CREATE TABLE er_change (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  ok INTEGER NOT NULL,
  detail TEXT
);
-- the change log: rows can be added, never changed or removed
CREATE TABLE audit (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_display TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit
  BEGIN SELECT RAISE(ABORT, 'The change log cannot be altered.'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit
  BEGIN SELECT RAISE(ABORT, 'The change log cannot be altered.'); END;
-- alerts: the rules a superuser sets up (see alerts.js)
CREATE TABLE alert_rule (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  -- the rule's settings as JSON, e.g. {"days": 14, "scope": {...}}
  params TEXT NOT NULL DEFAULT '{}',
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info','warning','critical')),
  -- JSON list of "app", "email", "whatsapp"
  channels TEXT NOT NULL DEFAULT '["app"]',
  -- JSON list of alert_recipient ids
  recipients TEXT NOT NULL DEFAULT '[]',
  -- the same finding is alerted again after this many hours; 0 for never
  repeat_hours INTEGER NOT NULL DEFAULT 0,
  -- reserve time hh:mm; email and WhatsApp wait until the quiet hours end
  quiet_from TEXT,
  quiet_to TEXT,
  quiet_critical INTEGER NOT NULL DEFAULT 1 CHECK (quiet_critical IN (0,1)),
  -- JSON list of weekdays messages go out, 1 Monday to 7 Sunday
  days TEXT NOT NULL DEFAULT '[1,2,3,4,5,6,7]',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  -- who sees the alerts in Rhino Manager: JSON {"teams": [ids], "people": [usernames]};
  -- nobody chosen means superusers only (superusers always see every alert)
  audience TEXT NOT NULL DEFAULT '{}',
  -- teams whose members (with an email or WhatsApp entry) also receive the messages
  recipient_teams TEXT NOT NULL DEFAULT '[]',
  created_by TEXT,
  created_at TEXT,
  updated_by TEXT,
  updated_at TEXT
);
-- people who receive alerts by email or WhatsApp
CREATE TABLE alert_recipient (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  -- international form, e.g. +26771234567
  whatsapp TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  note TEXT,
  -- the person's EarthRanger username, when they have one, to match team members
  username TEXT,
  -- the Telegram chat the reserve's bot sends to: a person or a group
  telegram TEXT
);
-- each alert made, with what was sent
CREATE TABLE alert_event (
  id INTEGER PRIMARY KEY,
  rule_id INTEGER,
  rule_name TEXT,
  kind TEXT NOT NULL,
  -- what was found, so the same finding is not alerted twice
  key TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  rhino_id INTEGER,
  -- the page in Rhino Manager, e.g. #/rhino/12
  link TEXT,
  place TEXT,
  at TEXT NOT NULL,
  -- JSON [{channel, to, ok, detail, at}]
  delivery TEXT,
  -- 1 while email or WhatsApp still have to go out
  pending INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX alert_event_key ON alert_event(rule_id, key);
CREATE TABLE alert_seen (
  event_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (event_id, username)
);
-- every sign-in and refused sign-in (see signins.js)
CREATE TABLE signin_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  -- the shared account, when a PIN profile signed in
  account TEXT,
  method TEXT,
  ok INTEGER NOT NULL CHECK (ok IN (0,1)),
  reason TEXT,
  address TEXT,
  device TEXT,
  ended_at TEXT,
  -- signout, idle, limit, refused or ended (by a superuser)
  end_reason TEXT
);
-- everyone who has signed in at least once
CREATE TABLE person (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  name TEXT,
  account TEXT,
  superuser INTEGER NOT NULL DEFAULT 0,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  last_address TEXT,
  last_device TEXT,
  signins INTEGER NOT NULL DEFAULT 0
);
-- teams of people, for who sees which alerts
CREATE TABLE team (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE team_member (
  team_id INTEGER NOT NULL REFERENCES team(id) ON DELETE CASCADE,
  username TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (team_id, username)
);
-- ear photos, kept encrypted in the photos folder beside the register (see ears.js)
CREATE TABLE ear_photo (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  -- the file's name in the photos folder
  file TEXT NOT NULL UNIQUE,
  -- SHA-256 of the picture as kept, checked every time it is read
  sha256 TEXT NOT NULL,
  type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  -- the camera's turn (EXIF orientation 1 to 8), read before the metadata was removed
  orientation INTEGER,
  taken_on TEXT,
  side TEXT NOT NULL DEFAULT 'unknown' CHECK (side IN ('left','right','both','unknown','portrait')),
  source TEXT NOT NULL CHECK (source IN ('upload','er')),
  er_serial INTEGER,
  er_file_id TEXT UNIQUE,
  note TEXT,
  added_by TEXT NOT NULL,
  added_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
  hidden_by TEXT,
  hidden_at TEXT,
  hidden_reason TEXT
);
-- ear drawings: each change is a new version, older versions are never changed
CREATE TABLE ear_sketch (
  id INTEGER PRIMARY KEY,
  rhino_id INTEGER NOT NULL REFERENCES rhino(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  -- JSON [{ear: "L"|"R", kind: "notch"|"hole"|"tear", at: 0-100, x, y, value}]
  marks TEXT NOT NULL,
  -- the notch number and pattern when it was drawn
  notch_number TEXT,
  pattern TEXT,
  -- the photo it was drawn from, if any
  photo_id INTEGER,
  drawn_by TEXT NOT NULL,
  drawn_at TEXT NOT NULL,
  note TEXT,
  UNIQUE (rhino_id, version)
);
CREATE TRIGGER ear_sketch_no_update BEFORE UPDATE ON ear_sketch
  BEGIN SELECT RAISE(ABORT, 'An ear drawing is never changed: save a new version.'); END;
CREATE VIEW v_rhino AS
  SELECT r.*,
    (SELECT code FROM rhino_code c
       WHERE c.rhino_id = r.id AND c.kind IN ('notch','calf') AND c.valid_to IS NULL
       ORDER BY c.kind = 'notch' DESC LIMIT 1) AS code,
    m.name AS mother_name,
    (SELECT MAX(s.time) FROM sighting_rhino sr JOIN sighting s ON s.id = sr.sighting_id
       WHERE sr.rhino_id = r.id) AS last_seen,
    (SELECT COUNT(*) FROM sighting_rhino sr WHERE sr.rhino_id = r.id) AS sightings
  FROM rhino r LEFT JOIN rhino m ON m.id = r.mother_id;
`;
const TABLES = [
    'meta',
    'rhino',
    'rhino_code',
    'immobilisation',
    'notching',
    'dehorning',
    'mortality',
    'removal',
    'introduction',
    'dna_sample',
    'place',
    'place_alias',
    'sighting',
    'sighting_rhino',
    'sighting_observer',
    'sighting_review',
    'report_quality',
    'known_user',
    'er_change',
    'alert_rule',
    'alert_recipient',
    'alert_event',
    'alert_seen',
    'ear_photo',
    'ear_sketch',
    'signin_log',
    'person',
    'team',
    'team_member',
    'audit'
];

/* ---------- dates and age classes ---------- */

/**
 * Upper limits of the age classes in months. A 0-3 months, B 3-12, C 1-2 years,
 * D 2-3.5 years, E 3.5-7 years, F over 7 years.
 */
const CLASS_LIMITS = [
    { months: 3, ageClass: 'A' },
    { months: 12, ageClass: 'B' },
    { months: 24, ageClass: 'C' },
    { months: 42, ageClass: 'D' },
    { months: 84, ageClass: 'E' }
];
const OLDEST_CLASS = 'F';

/** The reserve's time zone in hours ahead of UTC (setting TZ_OFFSET_HOURS). */
let offsetHours = 2;

/**
 * Age in months on a day.
 *
 * @param {string|null} dob Date of birth, yyyy-mm-dd.
 * @param {string} [onDay] The day, yyyy-mm-dd; today when left out.
 * @returns {number|null} Months, or null when the date of birth is unknown.
 */
function ageMonths(dob, onDay) {
    if (!dob) {
        return null;
    }
    const born = Date.parse(dob + 'T12:00:00Z');
    const day = Date.parse((onDay || today()) + 'T12:00:00Z');
    if (isNaN(born) || isNaN(day)) {
        return null;
    }
    return (day - born) / MS_PER_DAY / DAYS_PER_MONTH;
}

/**
 * Age class (A to F) on a day.
 *
 * @param {string|null} dob Date of birth, yyyy-mm-dd.
 * @param {string} [onDay] The day; today when left out.
 * @returns {string|null} The class letter, or null when the date of birth is unknown.
 */
function ageClass(dob, onDay) {
    const months = ageMonths(dob, onDay);
    if (months === null || months < 0) {
        return null;
    }
    const found = CLASS_LIMITS.find(limit => months < limit.months);
    return found ? found.ageClass : OLDEST_CLASS;
}

/**
 * The age in months at which an age class begins.
 *
 * @param {string} cls The class letter, A to F.
 * @returns {number} Months; 0 for class A or an unknown letter.
 */
function classStartMonths(cls) {
    const at = CLASS_LIMITS.findIndex(limit => limit.ageClass === cls);
    if (cls === OLDEST_CLASS) {
        return CLASS_LIMITS[CLASS_LIMITS.length - 1].months;
    }
    return at > 0 ? CLASS_LIMITS[at - 1].months : 0;
}

/**
 * Set the reserve's time zone.
 *
 * @param {number|string} hours Hours ahead of UTC.
 * @returns {void}
 */
function setOffset(hours) {
    if (isFinite(Number(hours))) {
        offsetHours = Number(hours);
    }
}

/**
 * Today's date at the reserve.
 *
 * @returns {string} yyyy-mm-dd.
 */
function today() {
    return new Date(Date.now() + offsetHours * 3600000).toISOString().slice(0, 10);
}

/**
 * The current moment, for records.
 *
 * @returns {string} ISO time in UTC.
 */
function nowText() {
    return new Date().toISOString();
}

/* ---------- encryption ---------- */

/**
 * Read the key, or make one for a new register.
 *
 * @param {string} keyFile Path of the key file.
 * @param {boolean} create Make a key when there is none.
 * @returns {Buffer} The 32-byte key.
 * @throws {Error} When the key is missing or damaged.
 */
function loadKey(keyFile, create) {
    if (fs.existsSync(keyFile)) {
        const key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
        if (key.length !== KEY_BYTES) {
            throw new Error(t('err.keyDamaged', { file: keyFile }));
        }
        return key;
    }
    if (!create) {
        throw new Error(t('err.keyMissing', { file: keyFile }));
    }
    const key = crypto.randomBytes(KEY_BYTES);
    fs.writeFileSync(keyFile, key.toString('base64') + '\n', { mode: 0o600 });
    return key;
}

/**
 * Encrypt an object: JSON, gzip, then AES-256-GCM.
 * File layout: MAGIC | 12-byte IV | 16-byte tag | encrypted body.
 *
 * @param {Buffer} key The register key.
 * @param {Object} obj What to encrypt.
 * @returns {Buffer} The file contents.
 */
function seal(key, obj) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const packed = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));
    const body = Buffer.concat([cipher.update(packed), cipher.final()]);
    return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/**
 * Decrypt a file made by seal().
 *
 * @param {Buffer} key The register key.
 * @param {Buffer} buf The file contents.
 * @returns {Object} What was encrypted.
 * @throws {Error} When the file is not a Rhino Manager file, the key is wrong or the file
 *     was changed.
 */
function unseal(key, buf) {
    const ivStart = MAGIC.length;
    const tagStart = ivStart + IV_BYTES;
    const bodyStart = tagStart + TAG_BYTES;
    if (buf.length < bodyStart || !buf.subarray(0, MAGIC.length).equals(MAGIC)) {
        throw new Error(t('err.notOurFile'));
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(ivStart, tagStart));
    decipher.setAuthTag(buf.subarray(tagStart, bodyStart));
    let packed;
    try {
        packed = Buffer.concat([decipher.update(buf.subarray(bodyStart)), decipher.final()]);
    } catch {
        throw new Error(t('err.wrongKey'));
    }
    return JSON.parse(zlib.gunzipSync(packed).toString('utf8'));
}

/**
 * Write a file safely: write a temporary file, flush it to disk, keep the old file as .prev,
 * then swap the new one in.
 *
 * @param {string} file Destination.
 * @param {Buffer} buf Contents.
 * @returns {void}
 */
function writeAtomic(file, buf) {
    const tmp = file + '.tmp-' + process.pid;
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
        fs.writeSync(fd, buf);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    if (fs.existsSync(file)) {
        fs.copyFileSync(file, file + '.prev');
    }
    fs.renameSync(tmp, file);
}

/**
 * Hash one change-log line together with the hash of the line before it, so changing or
 * removing any line breaks every hash after it.
 *
 * @param {Object} row A row of the audit table.
 * @returns {string} SHA-256 in hex.
 */
function auditHash(row) {
    const parts = [
        row.prev_hash,
        row.at,
        row.user_name,
        row.user_display || '',
        row.action,
        row.entity || '',
        isMissing(row.entity_id) ? '' : row.entity_id,
        row.before_json || '',
        row.after_json || '',
        row.reason || ''
    ];
    return crypto.createHash('sha256').update(parts.join(HASH_SEPARATOR)).digest('hex');
}

/**
 * True for null and undefined (explicit, instead of the loose "== null").
 *
 * @param {*} value Anything.
 * @returns {boolean} True when there is no value.
 */
function isMissing(value) {
    return value === null || value === undefined;
}

/* ---------- the database object ---------- */

/** The register: an in-memory SQLite database saved to one encrypted file. */
class RhinoDB {
    /**
     * @param {Object} opts Options.
     * @param {string} opts.dataDir Folder of rhino.db and rhino.key.
     * @param {Object} [opts.log] Logger from log.js.
     */
    constructor(opts) {
        this.dir = opts.dataDir;
        this.file = path.join(this.dir, 'rhino.db');
        this.keyFile = path.join(this.dir, 'rhino.key');
        this.log = opts.log || SILENT;
        this.db = null;
        this.key = null;
        this.chainOk = true;
    }

    /**
     * Open the register; a new, empty one is made when there is none.
     *
     * @returns {RhinoDB} This register, for chaining.
     */
    open() {
        const sqliteModule = needSqlite();
        fs.mkdirSync(this.dir, { recursive: true });
        const exists = fs.existsSync(this.file);
        this.key = loadKey(this.keyFile, !exists);
        this.db = new sqliteModule.DatabaseSync(':memory:');
        this.db.exec('PRAGMA foreign_keys = OFF;');
        this.db.exec(SCHEMA);
        if (exists) {
            this.restoreSnapshot(unseal(this.key, fs.readFileSync(this.file)));
        } else {
            this.setMeta('schema_version', String(SCHEMA_VERSION));
            this.setMeta('created', nowText());
            this.save();
        }
        this.db.exec('PRAGMA foreign_keys = ON;');
        const broken = this.db.prepare('PRAGMA foreign_key_check').all();
        if (broken.length > 0) {
            this.log.warn('register: broken links found on opening', { count: broken.length });
        }
        this.chainOk = this.verifyChain().ok;
        if (!this.chainOk) {
            this.log.error('register: the change log does not check out');
        }
        return this;
    }

    /**
     * Load a decrypted snapshot into the empty in-memory database.
     *
     * @param {Object} snap Snapshot made by makeSnapshot().
     * @returns {void}
     */
    restoreSnapshot(snap) {
        if (!snap || !snap.tables) {
            throw new Error(t('err.noTables'));
        }
        if (snap.schema > SCHEMA_VERSION) {
            throw new Error(t('err.newerSchema', { schema: snap.schema }));
        }
        this.db.exec('BEGIN');
        try {
            TABLES.forEach(table => this.insertRows(table, snap.tables[table]));
            this.db.exec('COMMIT');
        } catch (err) {
            this.db.exec('ROLLBACK');
            throw err;
        }
    }

    /**
     * Insert the rows of one table from a snapshot.
     *
     * @param {string} table Table name (one of TABLES).
     * @param {{cols: string[], rows: Array[]}} [part] The table's part of the snapshot.
     * @returns {void}
     */
    insertRows(table, part) {
        if (!part || part.rows.length === 0) {
            return;
        }
        const marks = part.cols.map(() => '?').join(',');
        const sql =
            'INSERT INTO ' + table + ' (' + part.cols.join(',') + ') VALUES (' + marks + ')';
        const insert = this.db.prepare(sql);
        part.rows.forEach(row => insert.run(...row));
    }

    /**
     * Copy every table into a plain object.
     *
     * @returns {Object} The snapshot.
     */
    makeSnapshot() {
        const tables = {};
        TABLES.forEach(table => {
            const rows = this.db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all();
            const cols =
                rows.length > 0
                    ? Object.keys(rows[0])
                    : this.db
                          .prepare('PRAGMA table_info(' + table + ')')
                          .all()
                          .map(c => c.name);
            tables[table] = { cols, rows: rows.map(row => cols.map(col => row[col])) };
        });
        return { schema: SCHEMA_VERSION, dbVersion: DB_VERSION, saved: nowText(), tables };
    }

    /**
     * Write the encrypted register file.
     *
     * @returns {void}
     */
    save() {
        writeAtomic(this.file, seal(this.key, this.makeSnapshot()));
    }

    /**
     * Write something small beside the register, encrypted with the register's key.
     *
     * @param {string} name The file's name in the data folder.
     * @param {Object} obj What to keep.
     * @returns {void}
     */
    keepBeside(name, obj) {
        writeAtomic(path.join(this.dir, name), seal(this.key, obj));
    }

    /**
     * Read and remove a file written by keepBeside().
     *
     * @param {string} name The file's name in the data folder.
     * @returns {Object|null} What was kept, or null when there is none or it cannot be read.
     */
    takeBeside(name) {
        const file = path.join(this.dir, name);
        if (!fs.existsSync(file)) {
            return null;
        }
        try {
            return unseal(this.key, fs.readFileSync(file));
        } catch {
            return null;
        } finally {
            fs.rmSync(file, { force: true });
        }
    }

    /**
     * Write an encrypted copy into another folder (the shared OneDrive folder). One copy per
     * day; older copies beyond `keep` are removed.
     *
     * @param {string} folder Destination folder.
     * @param {number} [keep] How many daily copies to keep (30 when left out).
     * @returns {string} The file name written.
     */
    backup(folder, keep) {
        if (!folder) {
            throw new Error(t('err.noBackupFolder'));
        }
        fs.mkdirSync(folder, { recursive: true });
        const name = 'rhino-manager-' + today() + '.rmbak';
        writeAtomic(path.join(folder, name), seal(this.key, this.makeSnapshot()));
        const copies = fs
            .readdirSync(folder)
            .filter(f => BACKUP_PATTERN.test(f))
            .sort();
        const surplus = copies.slice(0, Math.max(0, copies.length - (keep || 30)));
        const leftovers = fs.readdirSync(folder).filter(f => LEFTOVER_PATTERN.test(f));
        surplus.concat(leftovers).forEach(f => removeQuietly(path.join(folder, f), this.log));
        return name;
    }

    /**
     * Run several statements as one change: all or nothing, then save.
     *
     * @param {function(RhinoDB): *} work The statements.
     * @returns {*} What `work` returns.
     */
    tx(work) {
        this.db.exec('BEGIN IMMEDIATE');
        let out;
        try {
            out = work(this);
            this.db.exec('COMMIT');
        } catch (err) {
            this.db.exec('ROLLBACK');
            throw err;
        }
        this.save();
        return out;
    }

    /**
     * All rows of a query.
     *
     * @param {string} sql SQL with ? placeholders.
     * @param {...*} args Values for the placeholders.
     * @returns {Object[]} Rows.
     */
    all(sql, ...args) {
        return this.db.prepare(sql).all(...args);
    }

    /**
     * The first row of a query.
     *
     * @param {string} sql SQL with ? placeholders.
     * @param {...*} args Values for the placeholders.
     * @returns {Object|undefined} The row.
     */
    get(sql, ...args) {
        return this.db.prepare(sql).get(...args);
    }

    /**
     * Run a statement.
     *
     * @param {string} sql SQL with ? placeholders.
     * @param {...*} args Values for the placeholders.
     * @returns {{changes: number, lastInsertRowid: number}} What changed.
     */
    run(sql, ...args) {
        return this.db.prepare(sql).run(...args);
    }

    /**
     * Read a setting kept in the register.
     *
     * @param {string} key Name.
     * @returns {string|null} Value.
     */
    meta(key) {
        const row = this.get('SELECT value FROM meta WHERE key = ?', key);
        return row ? row.value : null;
    }

    /**
     * Keep a setting in the register.
     *
     * @param {string} key Name.
     * @param {string} value Value.
     * @returns {void}
     */
    setMeta(key, value) {
        this.run(
            'INSERT INTO meta(key, value) VALUES (?, ?) ' +
                'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
            key,
            value
        );
    }

    /**
     * Add a line to the change log.
     *
     * @param {Object} entry What happened.
     * @param {{user: string, name: string}} entry.who Who did it.
     * @param {string} entry.action What was done, e.g. "add rhino".
     * @param {string} [entry.entity] Kind of record, e.g. "rhino".
     * @param {number} [entry.entityId] Its number.
     * @param {*} [entry.before] The record before the change.
     * @param {*} [entry.after] The record after the change.
     * @param {string} [entry.reason] Why.
     * @returns {void}
     */
    audit(entry) {
        const last = this.get('SELECT hash FROM audit ORDER BY id DESC LIMIT 1');
        const who = entry.who || {};
        const row = {
            at: nowText(),
            user_name: String(who.user || 'system'),
            user_display: who.name || null,
            action: entry.action,
            entity: entry.entity || null,
            entity_id: isMissing(entry.entityId) ? null : entry.entityId,
            before_json: isMissing(entry.before) ? null : JSON.stringify(entry.before),
            after_json: isMissing(entry.after) ? null : JSON.stringify(entry.after),
            reason: entry.reason || null,
            prev_hash: last ? last.hash : 'genesis'
        };
        row.hash = auditHash(row);
        const cols = Object.keys(row);
        this.run(
            'INSERT INTO audit (' +
                cols.join(',') +
                ') VALUES (' +
                cols.map(() => '?').join(',') +
                ')',
            ...cols.map(col => row[col])
        );
    }

    /**
     * Check every hash of the change log.
     *
     * @returns {{ok: boolean, checked: number, at: number}} `at` is the first bad line.
     */
    verifyChain() {
        let prev = 'genesis';
        let checked = 0;
        for (const row of this.all('SELECT * FROM audit ORDER BY id')) {
            if (row.prev_hash !== prev || auditHash(row) !== row.hash) {
                return { ok: false, at: row.id, checked };
            }
            prev = row.hash;
            checked += 1;
        }
        return { ok: true, checked };
    }

    /**
     * Close the in-memory database. Call save() first if there are unsaved changes.
     *
     * @returns {void}
     */
    close() {
        if (this.db) {
            this.db.close();
            this.db = null;
        }
    }
}

/**
 * Remove a file, logging (not throwing) when that fails.
 *
 * @param {string} file Path.
 * @param {Object} log Logger.
 * @returns {void}
 */
function removeQuietly(file, log) {
    try {
        fs.unlinkSync(file);
    } catch (err) {
        log.warn('could not remove an old backup file', { file, error: err.message });
    }
}

/**
 * Read an encrypted register or backup with a key file, e.g. to check or restore a backup.
 *
 * @param {string} file The encrypted file.
 * @param {string} keyFile The key file.
 * @returns {Object} The snapshot.
 */
function readFile(file, keyFile) {
    return unseal(loadKey(keyFile, false), fs.readFileSync(file));
}

module.exports = {
    RhinoDB,
    SCHEMA,
    ageClass,
    ageMonths,
    classStartMonths,
    today,
    nowText,
    setOffset,
    readFile,
    isMissing,
    nodeIsRecentEnough,
    DB_VERSION,
    SCHEMA_VERSION,
    TABLES
};
