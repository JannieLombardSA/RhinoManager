'use strict';
/**
 * Rhino Manager: ear photos and ear drawings.
 *
 * Photos of a rhino's ears are uploaded, or taken over from reports in EarthRanger. Before a
 * photo is kept its hidden information is removed (the camera's position, the phone, the
 * time it was taken, comments), so a photo passed on can never give a rhino's place away;
 * the picture itself is not changed. Each photo is kept as its own file in the photos
 * folder beside the register, encrypted with the register key, with a SHA-256 checksum in
 * the register that is checked every time the photo is read. Photos are never removed:
 * a photo taken by mistake is hidden, with a reason, and stays in the backup.
 *
 * The ear drawing shows the notches, holes and tears of both ears as seen from behind the
 * rhino. A first drawing is made from the notch number and the reserve's notch pattern;
 * whoever reviews a new photo corrects it beside the photo and saves a new version. Older
 * versions are never changed. When the notches drawn no longer add up to the notch number,
 * or a photo is newer than the drawing, the rhino is listed for a look.
 *
 * @module ears
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cfg, db, erFor } = require('./context.js');
const { Refuse, need, str, oneOf, plain, isDate } = require('./check.js');
const { nowText } = require('./db.js');
const { t } = require('./text.js');
const notch = require('./notch.js');
const jobs = require('./jobs.js');

const MAGIC = Buffer.from('RHINOPHO01');
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** The largest photo taken, before its hidden information is removed. */
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** What a photo shows: an ear, both, not said, or the whole rhino (for the family tree). */
const SIDES = ['left', 'right', 'both', 'unknown', 'portrait'];
const MARK_KINDS = ['notch', 'hole', 'tear', 'free'];
/** Marks that only show the ear's shape and add nothing to the notch number. */
const SHAPE_KINDS = ['tear', 'free'];
/** Points kept for one freehand line, and how far outside the ear a line may go. */
const MAX_FREE_POINTS = 300;
const FREE_MARGIN = 30;
const EARS = ['L', 'R'];
const MAX_MARKS = 40;
const MAX_NOTE = 300;
/** Values from this up are cut as holes in the middle of the ear, the others on its edge. */
const HOLE_FROM = 100;
/** How many recent reports of a rhino are looked at for pictures in EarthRanger. */
const ER_REPORTS_LOOKED_AT = 60;
const PERCENT = 100;
/** The far end of an ear's edge: past the tip, along the top edge. */
const RIM_END = 160;
const JPEG = { SOI: 0xd8, EOI: 0xd9, SOS: 0xda, APP0: 0xe0, APP1: 0xe1, APP15: 0xef, COM: 0xfe };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** PNG chunks that carry text, times or camera data, which are left out. */
const PNG_DROPPED = ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'];
const WEBP_DROPPED = ['EXIF', 'XMP '];
const WEBP_FLAG_EXIF = 0x08;
const WEBP_FLAG_XMP = 0x04;
const EXIF_ORIENTATION = 0x0112;

/* ---------- the photo files ---------- */

/**
 * The folder the photos are kept in, made when missing.
 *
 * @returns {string} The folder.
 */
function photoFolder() {
    const folder = path.join(db().dir, 'photos');
    fs.mkdirSync(folder, { recursive: true });
    return folder;
}

/**
 * Encrypt a photo with the register key.
 *
 * @param {Buffer} bytes The picture.
 * @returns {Buffer} The file contents.
 */
function sealPhoto(bytes) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', db().key, iv);
    const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/**
 * Decrypt a photo file.
 *
 * @param {Buffer} buf The file contents.
 * @returns {Buffer} The picture.
 */
function openPhoto(buf) {
    const ivStart = MAGIC.length;
    const tagStart = ivStart + IV_BYTES;
    const bodyStart = tagStart + TAG_BYTES;
    need(buf.length > bodyStart && buf.subarray(0, MAGIC.length).equals(MAGIC), 'err.photoDamaged');
    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        db().key,
        buf.subarray(ivStart, tagStart)
    );
    decipher.setAuthTag(buf.subarray(tagStart, bodyStart));
    try {
        return Buffer.concat([decipher.update(buf.subarray(bodyStart)), decipher.final()]);
    } catch {
        throw new Refuse(t('err.photoDamaged'));
    }
}

/* ---------- removing hidden information ---------- */

/**
 * The kind of picture, from its first bytes.
 *
 * @param {Buffer} bytes The picture.
 * @returns {string|null} image/jpeg, image/png or image/webp; null for anything else.
 */
function pictureType(bytes) {
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === JPEG.SOI && bytes[2] === 0xff) {
        return 'image/jpeg';
    }
    if (bytes.length > 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
        return 'image/png';
    }
    if (
        bytes.length > 12 &&
        bytes.toString('latin1', 0, 4) === 'RIFF' &&
        bytes.toString('latin1', 8, 12) === 'WEBP'
    ) {
        return 'image/webp';
    }
    return null;
}

/**
 * The camera's turn of a photo, from its EXIF block.
 *
 * @param {Buffer} block The APP1 block, from "Exif".
 * @returns {number|null} 1 to 8, or null when it is not given.
 */
function exifOrientation(block) {
    if (block.length < 14 || block.toString('latin1', 0, 6) !== 'Exif\u0000\u0000') {
        return null;
    }
    const tiff = block.subarray(6);
    const little = tiff.toString('latin1', 0, 2) === 'II';
    const u16 = at => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const u32 = at => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
    try {
        const ifd = u32(4);
        const count = u16(ifd);
        for (let i = 0; i < count; i += 1) {
            const entry = ifd + 2 + i * 12;
            if (u16(entry) === EXIF_ORIENTATION) {
                const value = u16(entry + 8);
                return value >= 1 && value <= 8 ? value : null;
            }
        }
    } catch {
        return null;
    }
    return null;
}

/**
 * A JPEG without its hidden information: every APP1 to APP15 block (EXIF with the
 * position, XMP, maker notes) and every comment is left out. The picture data is kept
 * byte for byte.
 *
 * @param {Buffer} bytes The JPEG.
 * @returns {{bytes: Buffer, orientation: (number|null), width: (number|null),
 *     height: (number|null)}} The cleaned picture.
 */
function cleanJpeg(bytes) {
    const parts = [bytes.subarray(0, 2)];
    let at = 2;
    let orientation = null;
    let width = null;
    let height = null;
    while (at + 4 <= bytes.length) {
        need(bytes[at] === 0xff, 'err.photoNotReadable');
        const marker = bytes[at + 1];
        if (marker === 0xff) {
            at += 1;
            continue;
        }
        if (marker === JPEG.SOS || marker === JPEG.EOI) {
            parts.push(bytes.subarray(at));
            break;
        }
        const length = bytes.readUInt16BE(at + 2);
        const block = bytes.subarray(at, at + 2 + length);
        const isSof = marker >= 0xc0 && marker <= 0xcf && [0xc4, 0xc8, 0xcc].indexOf(marker) < 0;
        if (isSof && length >= 7) {
            height = bytes.readUInt16BE(at + 5);
            width = bytes.readUInt16BE(at + 7);
        }
        if (marker === JPEG.APP1 && orientation === null) {
            orientation = exifOrientation(bytes.subarray(at + 4, at + 2 + length));
        }
        const dropped = (marker >= JPEG.APP1 && marker <= JPEG.APP15) || marker === JPEG.COM;
        if (!dropped) {
            parts.push(block);
        }
        at += 2 + length;
    }
    return { bytes: Buffer.concat(parts), orientation, width, height };
}

/**
 * A PNG without its text, time and camera chunks.
 *
 * @param {Buffer} bytes The PNG.
 * @returns {Object} The cleaned picture, as cleanJpeg.
 */
function cleanPng(bytes) {
    const parts = [bytes.subarray(0, 8)];
    let at = 8;
    let width = null;
    let height = null;
    while (at + 12 <= bytes.length) {
        const length = bytes.readUInt32BE(at);
        const type = bytes.toString('latin1', at + 4, at + 8);
        const end = at + 12 + length;
        need(end <= bytes.length, 'err.photoNotReadable');
        if (type === 'IHDR') {
            width = bytes.readUInt32BE(at + 8);
            height = bytes.readUInt32BE(at + 12);
        }
        if (PNG_DROPPED.indexOf(type) < 0) {
            parts.push(bytes.subarray(at, end));
        }
        at = end;
        if (type === 'IEND') {
            break;
        }
    }
    return { bytes: Buffer.concat(parts), orientation: null, width, height };
}

/**
 * A WebP without its EXIF and XMP chunks.
 *
 * @param {Buffer} bytes The WebP.
 * @returns {Object} The cleaned picture, as cleanJpeg.
 */
function cleanWebp(bytes) {
    const parts = [];
    let at = 12;
    let width = null;
    let height = null;
    while (at + 8 <= bytes.length) {
        const type = bytes.toString('latin1', at, at + 4);
        const length = bytes.readUInt32LE(at + 4);
        const end = at + 8 + length + (length % 2);
        need(at + 8 + length <= bytes.length, 'err.photoNotReadable');
        let chunk = bytes.subarray(at, Math.min(end, bytes.length));
        if (type === 'VP8X') {
            chunk = Buffer.from(chunk);
            chunk[8] &= ~(WEBP_FLAG_EXIF | WEBP_FLAG_XMP);
            width = chunk.readUIntLE(12, 3) + 1;
            height = chunk.readUIntLE(15, 3) + 1;
        }
        if (WEBP_DROPPED.indexOf(type) < 0) {
            parts.push(chunk);
        }
        at = end;
    }
    const body = Buffer.concat(parts);
    const head = Buffer.alloc(12);
    head.write('RIFF', 0, 'latin1');
    head.writeUInt32LE(body.length + 4, 4);
    head.write('WEBP', 8, 'latin1');
    return { bytes: Buffer.concat([head, body]), orientation: null, width, height };
}

/**
 * A picture as it is kept: checked, with its hidden information removed.
 *
 * @param {Buffer} bytes The picture as given.
 * @returns {{bytes: Buffer, type: string, orientation: (number|null), width: (number|null),
 *     height: (number|null)}} The picture to keep.
 */
function cleanPicture(bytes) {
    need(bytes.length > 0 && bytes.length <= MAX_PHOTO_BYTES, 'err.photoSize');
    const type = pictureType(bytes);
    need(type, 'err.photoType');
    const cleaners = { 'image/jpeg': cleanJpeg, 'image/png': cleanPng, 'image/webp': cleanWebp };
    return Object.assign({ type }, cleaners[type](bytes));
}

/* ---------- photos ---------- */

/**
 * Keep a photo: clean it, encrypt it into its own file and note it in the register.
 *
 * @param {Object} who The superuser.
 * @param {Object} photo rhino_id, bytes, taken_on, side, note, source, er_serial, er_file_id.
 * @returns {Object} The photo's row.
 */
function keepPhoto(who, photo) {
    const rhino = db().get('SELECT id, name FROM rhino WHERE id = ?', Number(photo.rhino_id));
    need(rhino, 'err.noRhino');
    const clean = cleanPicture(photo.bytes);
    const sha256 = crypto.createHash('sha256').update(clean.bytes).digest('hex');
    const file = crypto.randomBytes(16).toString('hex') + '.rmp';
    const takenOn = photo.taken_on ? String(photo.taken_on).slice(0, 10) : null;
    need(!takenOn || isDate(takenOn), 'err.badDate', { what: t('field.takenOn') });
    const target = path.join(photoFolder(), file);
    fs.writeFileSync(target, sealPhoto(clean.bytes), { mode: 0o600 });
    try {
        return db().tx(() => {
            const id = Number(
                db().run(
                    'INSERT INTO ear_photo (rhino_id, file, sha256, type, bytes, width, height, ' +
                        'orientation, taken_on, side, source, er_serial, er_file_id, note, ' +
                        'added_by, added_at) ' +
                        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    rhino.id,
                    file,
                    sha256,
                    clean.type,
                    clean.bytes.length,
                    clean.width,
                    clean.height,
                    clean.orientation,
                    takenOn,
                    oneOf(photo.side || 'unknown', SIDES, 'err.badSide'),
                    photo.source,
                    photo.er_serial || null,
                    photo.er_file_id || null,
                    str(photo.note, MAX_NOTE),
                    who.name || who.user,
                    nowText()
                ).lastInsertRowid
            );
            db().audit({
                who,
                action: 'ear photo added',
                entity: 'rhino',
                entityId: rhino.id,
                after: {
                    photo: id,
                    source: photo.source,
                    taken_on: takenOn,
                    side: photo.side || 'unknown',
                    er_serial: photo.er_serial || undefined,
                    sha256
                }
            });
            return plain(db().get('SELECT * FROM ear_photo WHERE id = ?', id));
        });
    } catch (err) {
        // the register did not take it: the file is not left behind without a record
        fs.rmSync(target, { force: true });
        throw err;
    }
}

/**
 * Add a photo uploaded from the page.
 *
 * @param {Object} who The superuser.
 * @param {Object} body rhino_id, data (base64, optionally as a data: address), taken_on,
 *     side, note.
 * @returns {{data: Object}} The photo.
 */
function addPhoto(who, body) {
    const text = String(body.data || '').replace(/^data:[^,]*,/, '');
    need(text.length > 0, 'err.photoType');
    const bytes = Buffer.from(text, 'base64');
    return { data: keepPhoto(who, Object.assign({}, body, { bytes, source: 'upload' })) };
}

/**
 * A photo's picture, checked against its checksum.
 *
 * @param {{id: number}} body The photo.
 * @returns {{data: {type: string, data: string, orientation: (number|null)}}} The picture
 *     as base64.
 */
function photoData(body) {
    const row = db().get('SELECT * FROM ear_photo WHERE id = ?', Number(body.id));
    need(row, 'err.noPhoto');
    const file = path.join(photoFolder(), path.basename(row.file));
    need(fs.existsSync(file), 'err.photoMissing');
    const bytes = openPhoto(fs.readFileSync(file));
    const sum = crypto.createHash('sha256').update(bytes).digest('hex');
    need(sum === row.sha256, 'err.photoDamaged');
    return {
        data: { type: row.type, data: bytes.toString('base64'), orientation: row.orientation }
    };
}

/**
 * Hide a photo taken by mistake. It is never removed: it stays in the folder and the
 * backup, and the change log says who hid it and why.
 *
 * @param {Object} who The superuser.
 * @param {{id: number, reason: string, hidden: (boolean|undefined)}} body The photo; hidden
 *     false shows it again.
 * @returns {{data: Object}} The photo.
 */
function hidePhoto(who, body) {
    const row = db().get('SELECT * FROM ear_photo WHERE id = ?', Number(body.id));
    need(row, 'err.noPhoto');
    const hide = body.hidden !== false;
    const reason = str(body.reason, MAX_NOTE);
    need(!hide || reason, 'err.reasonNeeded');
    return db().tx(() => {
        db().run(
            'UPDATE ear_photo SET hidden = ?, hidden_by = ?, hidden_at = ?, hidden_reason = ? ' +
                'WHERE id = ?',
            hide ? 1 : 0,
            hide ? who.name || who.user : null,
            hide ? nowText() : null,
            hide ? reason : null,
            row.id
        );
        db().audit({
            who,
            action: hide ? 'ear photo hidden' : 'ear photo shown again',
            entity: 'rhino',
            entityId: row.rhino_id,
            after: { photo: row.id },
            reason: reason || null
        });
        return { data: plain(db().get('SELECT * FROM ear_photo WHERE id = ?', row.id)) };
    });
}

/**
 * Say which ear a photo shows (or that it shows the whole rhino), for example for a photo
 * taken in from EarthRanger, where the reporter did not say.
 *
 * @param {Object} who The superuser.
 * @param {{id: number, side: string}} body The photo and what it shows.
 * @returns {{data: Object}} The photo.
 */
function setPhotoSide(who, body) {
    const row = db().get('SELECT * FROM ear_photo WHERE id = ?', Number(body.id));
    need(row, 'err.noPhoto');
    const side = oneOf(body.side, SIDES, 'err.badSide');
    if (side === row.side) {
        return { data: plain(row) };
    }
    return db().tx(() => {
        db().run('UPDATE ear_photo SET side = ? WHERE id = ?', side, row.id);
        db().audit({
            who,
            action: 'ear photo side set',
            entity: 'rhino',
            entityId: row.rhino_id,
            before: { photo: row.id, side: row.side },
            after: { photo: row.id, side }
        });
        return { data: plain(db().get('SELECT * FROM ear_photo WHERE id = ?', row.id)) };
    });
}

/* ---------- pictures in EarthRanger ---------- */

/**
 * The pictures attached to a rhino's recent reports in EarthRanger, from what the fetch of
 * sightings noted. Nothing is downloaded here.
 *
 * @param {{rhino_id: number}} body The rhino.
 * @returns {{data: Object[]}} Per picture: the sighting, its time and place, the file and
 *     whether it is already kept.
 */
function erPictures(body) {
    const kept = new Set(
        db()
            .all('SELECT er_file_id FROM ear_photo WHERE er_file_id IS NOT NULL')
            .map(row => row.er_file_id)
    );
    const rows = db().all(
        'SELECT s.id, s.er_id, s.er_serial, s.time, s.location, s.reported_by, s.files ' +
            'FROM sighting_rhino sr JOIN sighting s ON s.id = sr.sighting_id ' +
            'WHERE sr.rhino_id = ? ORDER BY s.time DESC LIMIT ' +
            ER_REPORTS_LOOKED_AT,
        Number(body.rhino_id)
    );
    const out = [];
    rows.forEach(row => {
        let files = [];
        try {
            files = JSON.parse(row.files || '[]');
        } catch {
            files = [];
        }
        files.forEach(file => {
            out.push({
                sighting_id: row.id,
                er_serial: row.er_serial,
                time: row.time,
                location: row.location,
                reported_by: row.reported_by,
                file_id: file.id,
                name: file.name,
                kept: kept.has(file.id)
            });
        });
    });
    return { data: out };
}

/**
 * Download a picture from EarthRanger for a person to look at. It is not kept.
 *
 * @param {Object} who The person (their EarthRanger sign-in is used).
 * @param {{sighting_id: number, file_id: string}} body The picture.
 * @returns {Promise<{data: {type: string, data: string}}>} The picture as base64.
 */
async function erPicture(who, body) {
    const found = await fetchErPicture(who, body);
    return { data: { type: found.clean.type, data: found.clean.bytes.toString('base64') } };
}

/**
 * Fetch a picture of a sighting from EarthRanger and clean it.
 *
 * @param {Object} who The person.
 * @param {{sighting_id: number, file_id: string}} body The picture.
 * @returns {Promise<{sighting: Object, clean: Object}>} The sighting and the picture.
 */
async function fetchErPicture(who, body) {
    const sighting = db().get('SELECT * FROM sighting WHERE id = ?', Number(body.sighting_id));
    need(sighting && sighting.er_id, 'err.noSighting');
    const files = JSON.parse(sighting.files || '[]');
    const file = files.find(f => f.id === String(body.file_id));
    need(file, 'err.noPhoto');
    const got = await erFor(who).picture(sighting.er_id, file, MAX_PHOTO_BYTES);
    return { sighting, file, clean: cleanPicture(got.bytes) };
}

/**
 * Take a picture from a report in EarthRanger over as an ear photo of a rhino.
 *
 * @param {Object} who The superuser.
 * @param {Object} body rhino_id, sighting_id, file_id, side, note.
 * @returns {Promise<{data: Object}>} The photo.
 */
async function photoFromEr(who, body) {
    const found = await fetchErPicture(who, body);
    need(!db().get('SELECT 1 FROM ear_photo WHERE er_file_id = ?', found.file.id), 'err.photoKept');
    const photo = keepPhoto(who, {
        rhino_id: body.rhino_id,
        bytes: found.clean.bytes,
        taken_on: found.sighting.time.slice(0, 10),
        side: body.side,
        note: body.note,
        source: 'er',
        er_serial: found.sighting.er_serial,
        er_file_id: found.file.id
    });
    return { data: photo };
}

/** At most this many pictures are taken over from EarthRanger in one fetch. */
const AUTO_PICTURES = 40;
/** Pictures EarthRanger would not give, not asked for again (kept to this many). */
const TRIED_KEY = 'pictures_tried';
const MAX_TRIED = 1000;

/**
 * After a fetch, take over the new pictures on reports that name a single rhino, so that
 * they are in the register without anyone asking. A picture on a report that names several
 * rhinos cannot be put with the right one without a person: it stays listed on each rhino's
 * ear page. A picture EarthRanger would not give is not asked for again.
 *
 * @param {Object} who The person who fetched (their EarthRanger sign-in is used).
 * @returns {Promise<{kept: number, failed: number}>} What was taken over.
 */
async function takeNewPictures(who) {
    const kept = new Set(
        db()
            .all('SELECT er_file_id FROM ear_photo WHERE er_file_id IS NOT NULL')
            .map(row => row.er_file_id)
    );
    let tried = [];
    try {
        tried = JSON.parse(db().meta(TRIED_KEY) || '[]');
    } catch {
        tried = [];
    }
    const rows = db().all(
        'SELECT s.id, s.er_id, s.er_serial, s.time, s.files, MIN(sr.rhino_id) AS rhino_id ' +
            'FROM sighting s JOIN sighting_rhino sr ON sr.sighting_id = s.id ' +
            "WHERE s.files IS NOT NULL AND s.files <> '[]' AND s.er_id IS NOT NULL " +
            'GROUP BY s.id HAVING COUNT(DISTINCT sr.rhino_id) = 1 ORDER BY s.time DESC'
    );
    const wanted = [];
    rows.forEach(row => {
        let files = [];
        try {
            files = JSON.parse(row.files);
        } catch {
            files = [];
        }
        files
            .filter(file => !kept.has(file.id) && tried.indexOf(file.id) < 0)
            .forEach(file => wanted.push({ row, file }));
    });
    const out = { kept: 0, failed: 0 };
    const er = erFor(who);
    for (const { row, file } of wanted.slice(0, AUTO_PICTURES)) {
        try {
            const got = await er.picture(row.er_id, file, MAX_PHOTO_BYTES);
            keepPhoto(who, {
                rhino_id: row.rhino_id,
                bytes: got.bytes,
                taken_on: row.time.slice(0, 10),
                side: 'unknown',
                note: t('job.fromErNote', { serial: row.er_serial }),
                source: 'er',
                er_serial: row.er_serial,
                er_file_id: file.id
            });
            out.kept += 1;
        } catch {
            tried.push(file.id);
            out.failed += 1;
        }
    }
    if (out.failed > 0) {
        db().setMeta(TRIED_KEY, JSON.stringify(tried.slice(-MAX_TRIED)));
    }
    return out;
}

/* ---------- drawings ---------- */

/**
 * The pattern a rhino's notch number was cut under: the reserve's own when it fits,
 * otherwise the first pattern of the reserve's blend that fits.
 *
 * @param {string|null} number The notch number.
 * @returns {string|null} A pattern key, or null when no pattern is set.
 */
function patternFor(number) {
    const choice = cfg('NOTCH_PATTERN');
    const all = notch.patternsOf(choice);
    if (all.length === 0) {
        return null;
    }
    const home = notch.homeOf(choice);
    if (!number || !notch.isNumber(number)) {
        return home;
    }
    return all.find(p => notch.fits(p, number)) || home;
}

/**
 * The positions of a pattern: which ear, edge or hole, and the value.
 *
 * @param {string} pattern A pattern key.
 * @returns {Array<{ear: string, kind: string, value: number, at: number}>} The positions,
 *     each edge position placed along the ear's edge in the pattern's order.
 */
function positions(pattern) {
    const values = notch.PATTERNS[pattern] || [];
    const half = Math.ceil(values.length / 2);
    const out = [];
    [values.slice(0, half), values.slice(half)].forEach((list, side) => {
        const ear = EARS[side];
        const edge = list.filter(v => v < HOLE_FROM);
        const places = (notch.PLACES[pattern] || []).slice(side * half, (side + 1) * half);
        let edgeIndex = 0;
        let holeIndex = 0;
        list.forEach((value, i) => {
            if (value >= HOLE_FROM) {
                holeIndex += 1;
                const place = places[i] && typeof places[i] === 'object' ? places[i] : null;
                out.push({
                    ear,
                    kind: 'hole',
                    value,
                    at: null,
                    x: place ? place.x : 50,
                    y: place ? place.y : 25 + holeIndex * 20
                });
            } else {
                edgeIndex += 1;
                out.push({
                    ear,
                    kind: 'notch',
                    value,
                    at:
                        typeof places[i] === 'number'
                            ? places[i]
                            : Math.round((edgeIndex * PERCENT) / (edge.length + 1)),
                    x: null,
                    y: null
                });
            }
        });
    });
    return out;
}

/**
 * A first drawing from a notch number: the fewest positions of the pattern whose values
 * add up to it.
 *
 * @param {string|null} number The notch number.
 * @param {string|null} pattern The pattern.
 * @returns {Object[]|null} The marks, or null when the number cannot be cut under it.
 */
function marksFromNumber(number, pattern) {
    if (!pattern || !notch.isNumber(number)) {
        return null;
    }
    const target = Number(number);
    const slots = positions(pattern);
    let best = null;
    const total = 1 << slots.length;
    for (let mask = 1; mask < total; mask += 1) {
        let sum = 0;
        let count = 0;
        for (let i = 0; i < slots.length; i += 1) {
            if (mask & (1 << i)) {
                sum += slots[i].value;
                count += 1;
            }
        }
        if (sum === target && (!best || count < best.count)) {
            best = { mask, count };
        }
    }
    if (!best) {
        return null;
    }
    return slots.filter((slot, i) => best.mask & (1 << i));
}

/**
 * The marks of a drawing, checked.
 *
 * @param {*} marks What was sent.
 * @returns {Object[]} The marks.
 */
function checkedMarks(marks) {
    need(Array.isArray(marks) && marks.length <= MAX_MARKS, 'err.earMarks');
    return marks.map(mark => {
        const kind = oneOf(mark.kind, MARK_KINDS, 'err.earMarks');
        const out = { ear: oneOf(mark.ear, EARS, 'err.earMarks'), kind, value: null };
        const value = Number(mark.value);
        if (kind === 'free') {
            need(
                Array.isArray(mark.points) &&
                    mark.points.length >= 2 &&
                    mark.points.length <= MAX_FREE_POINTS,
                'err.earMarks'
            );
            out.points = mark.points.map(p => {
                need(Array.isArray(p) && p.length === 2, 'err.earMarks');
                return [freeCoordinate(p[0]), freeCoordinate(p[1])];
            });
            return out;
        }
        if (
            SHAPE_KINDS.indexOf(kind) < 0 &&
            mark.value !== null &&
            mark.value !== '' &&
            isFinite(value)
        ) {
            need(value > 0 && value <= 10000, 'err.earMarks');
            out.value = value;
        }
        if (kind === 'hole') {
            out.x = clampPercent(mark.x);
            out.y = clampPercent(mark.y);
        } else {
            out.at = clampRim(mark.at);
        }
        return out;
    });
}

/**
 * One coordinate of a freehand line, in hundredths of the ear's box; a line may run a
 * little outside the ear, as a torn piece does.
 *
 * @param {*} value What was sent.
 * @returns {number} The coordinate.
 */
function freeCoordinate(value) {
    const n = Number(value);
    need(isFinite(n), 'err.earMarks');
    return Math.max(-FREE_MARGIN, Math.min(PERCENT + FREE_MARGIN, Math.round(n * 10) / 10));
}

/**
 * A place along an ear's edge, from 0 (the base) to RIM_END (the top edge past the tip).
 *
 * @param {*} value What was sent.
 * @returns {number} The place.
 */
function clampRim(value) {
    const n = Number(value);
    return isFinite(n) ? Math.max(0, Math.min(RIM_END, Math.round(n * 10) / 10)) : 50;
}

/**
 * A number between 0 and 100.
 *
 * @param {*} value What was sent.
 * @returns {number} The number.
 */
function clampPercent(value) {
    const n = Number(value);
    return isFinite(n) ? Math.max(0, Math.min(PERCENT, Math.round(n * 10) / 10)) : 50;
}

/**
 * The sum of the values of a drawing's notches and holes (tears count nothing).
 *
 * @param {Object[]} marks The marks.
 * @returns {number} The sum.
 */
function sumOf(marks) {
    return marks.reduce(
        (sum, mark) => sum + (SHAPE_KINDS.indexOf(mark.kind) >= 0 ? 0 : Number(mark.value) || 0),
        0
    );
}

/**
 * Whether two lists of marks are the same drawing.
 *
 * @param {Object[]} a Marks.
 * @param {Object[]} b Marks.
 * @returns {boolean} True when the same.
 */
function sameMarks(a, b) {
    const key = list =>
        list
            .map(m =>
                JSON.stringify([m.ear, m.kind, Number(m.value) || 0, m.at, m.x, m.y, m.points])
            )
            .sort()
            .join('|');
    return key(a) === key(b);
}

/**
 * Save a new version of a rhino's ear drawing.
 *
 * @param {Object} who The superuser.
 * @param {Object} body rhino_id, marks, photo_id, note.
 * @returns {{data: Object}} The new version.
 */
function saveSketch(who, body) {
    const rhino = db().get('SELECT * FROM v_rhino WHERE id = ?', Number(body.rhino_id));
    need(rhino, 'err.noRhino');
    const marks = checkedMarks(body.marks);
    const photoId = Number(body.photo_id) || null;
    need(
        !photoId ||
            db().get('SELECT 1 FROM ear_photo WHERE id = ? AND rhino_id = ?', photoId, rhino.id),
        'err.noPhoto'
    );
    const number = currentNotch(rhino.id);
    return db().tx(() => {
        const last = db().get(
            'SELECT MAX(version) AS v FROM ear_sketch WHERE rhino_id = ?',
            rhino.id
        ).v;
        let version = (last || 0) + 1;
        const original = last ? null : marksFromNumber(number, patternFor(number));
        if (original && original.length > 0 && !sameMarks(original, marks)) {
            // the first change to a drawing made from the notch number: the original is kept
            // as the first version, so that what changed can always be seen
            db().run(
                'INSERT INTO ear_sketch (rhino_id, version, marks, notch_number, pattern, ' +
                    'drawn_by, drawn_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                rhino.id,
                version,
                JSON.stringify(original),
                number,
                patternFor(number),
                who.name || who.user,
                nowText(),
                t('job.originalKept', { number })
            );
            version += 1;
        }
        const id = Number(
            db().run(
                'INSERT INTO ear_sketch (rhino_id, version, marks, notch_number, pattern, ' +
                    'photo_id, drawn_by, drawn_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                rhino.id,
                version,
                JSON.stringify(marks),
                number,
                patternFor(number),
                photoId,
                who.name || who.user,
                nowText(),
                str(body.note, MAX_NOTE)
            ).lastInsertRowid
        );
        db().audit({
            who,
            action: 'ear drawing saved',
            entity: 'rhino',
            entityId: rhino.id,
            after: { version, marks: marks.length, sum: sumOf(marks), photo: photoId },
            reason: str(body.note, MAX_NOTE)
        });
        return { data: sketchOut(db().get('SELECT * FROM ear_sketch WHERE id = ?', id)) };
    });
}

/**
 * A rhino's notch number now, if it has one.
 *
 * @param {number} rhinoId The rhino.
 * @returns {string|null} The notch number.
 */
function currentNotch(rhinoId) {
    const row = db().get(
        "SELECT code FROM rhino_code WHERE rhino_id = ? AND kind = 'notch' AND valid_to IS NULL",
        rhinoId
    );
    return row ? row.code : null;
}

/**
 * A drawing as the pages see it.
 *
 * @param {Object} row From ear_sketch.
 * @returns {Object} The drawing with its marks read.
 */
function sketchOut(row) {
    const out = plain(row);
    out.marks = JSON.parse(row.marks || '[]');
    out.sum = sumOf(out.marks);
    return out;
}

/**
 * Whether a rhino's latest drawing needs a look.
 *
 * @param {Object|null} sketch The latest drawing.
 * @param {string|null} number The notch number now.
 * @param {Object|null} photo The latest photo that is shown.
 * @returns {string} "fits", "none", "differs" or "photo".
 */
function statusOf(sketch, number, photo) {
    if (!sketch) {
        return 'none';
    }
    if (photo && photo.added_at > sketch.drawn_at) {
        return 'photo';
    }
    if (number && notch.isNumber(number) && sketch.sum !== Number(number)) {
        return 'differs';
    }
    return 'fits';
}

/**
 * Why a notch number cannot be drawn, if it cannot.
 *
 * @param {string|null} number The notch number.
 * @param {string|null} pattern The pattern.
 * @returns {string|null} none (no notch number), pattern (no pattern chosen), number (not a
 *     plain number), cut (no positions of the pattern add up to it), or null when it can.
 */
function misfitOf(number, pattern) {
    if (!number) {
        return 'none';
    }
    if (!pattern) {
        return 'pattern';
    }
    if (!notch.isNumber(number)) {
        return 'number';
    }
    return marksFromNumber(number, pattern) ? null : 'cut';
}

/**
 * Everything about one rhino's ears: the photos (without the pictures), every version of
 * the drawing, the notch number and pattern, and a first drawing from the notch number.
 *
 * @param {{rhino_id: number}} body The rhino.
 * @returns {{data: Object}} The ears.
 */
function ears(body) {
    const rhino = db().get('SELECT * FROM v_rhino WHERE id = ?', Number(body.rhino_id));
    need(rhino, 'err.noRhino');
    const number = currentNotch(rhino.id);
    const pattern = patternFor(number);
    const photos = db()
        .all(
            'SELECT * FROM ear_photo WHERE rhino_id = ? ' +
                'ORDER BY COALESCE(taken_on, added_at) DESC, id DESC',
            rhino.id
        )
        .map(plain);
    const sketches = db()
        .all('SELECT * FROM ear_sketch WHERE rhino_id = ? ORDER BY version DESC', rhino.id)
        .map(sketchOut);
    const latestPhoto = photos.find(p => !p.hidden && p.side !== 'portrait') || null;
    return {
        data: {
            rhino: { id: rhino.id, name: rhino.name, code: rhino.code, sex: rhino.sex },
            notch_number: number,
            pattern,
            pattern_values: pattern ? notch.PATTERNS[pattern] : [],
            positions: pattern ? positions(pattern) : [],
            from_number: marksFromNumber(number, pattern),
            misfit: misfitOf(number, pattern),
            sides: cfg('EAR_SIDES') === 'viewer' ? 'viewer' : 'rhino',
            photos,
            sketches,
            status: statusOf(sketches[0] || null, number, latestPhoto)
        }
    };
}

/**
 * The marks to show for a rhino on a printout: its latest drawing, else a drawing made from
 * its notch number.
 *
 * @param {number} rhinoId The rhino.
 * @returns {{marks: Object[], source: string, number: (string|null), sum: number}} The
 *     marks and where they came from: "drawing", "number" or "none".
 */
function marksToPrint(rhinoId) {
    const number = currentNotch(rhinoId);
    const row = db().get(
        'SELECT * FROM ear_sketch WHERE rhino_id = ? ORDER BY version DESC LIMIT 1',
        rhinoId
    );
    if (row) {
        const sketch = sketchOut(row);
        return { marks: sketch.marks, source: 'drawing', number, sum: sketch.sum };
    }
    const made = marksFromNumber(number, patternFor(number));
    if (made) {
        return { marks: made, source: 'number', number, sum: sumOf(made) };
    }
    return { marks: [], source: 'none', number, sum: 0 };
}

/**
 * The rhinos whose ear drawing needs a look, for the Notching page and for alerts.
 *
 * @returns {Array<{rhino_id: number, name: string, code: (string|null), reason: string,
 *     version: number}>} The rhinos and why.
 */
function needingLook() {
    return db()
        .all(
            "SELECT DISTINCT r.id, r.name, r.code FROM v_rhino r WHERE r.status = 'alive' AND " +
                '(EXISTS (SELECT 1 FROM ear_sketch k WHERE k.rhino_id = r.id) OR ' +
                'EXISTS (SELECT 1 FROM ear_photo p WHERE p.rhino_id = r.id AND p.hidden = 0 ' +
                "AND p.side <> 'portrait'))"
        )
        .map(r => {
            const sketchRow = db().get(
                'SELECT * FROM ear_sketch WHERE rhino_id = ? ORDER BY version DESC LIMIT 1',
                r.id
            );
            const photo = db().get(
                'SELECT * FROM ear_photo WHERE rhino_id = ? AND hidden = 0 ' +
                    "AND side <> 'portrait' ORDER BY added_at DESC LIMIT 1",
                r.id
            );
            const sketch = sketchRow ? sketchOut(sketchRow) : null;
            const status = statusOf(sketch, currentNotch(r.id), photo);
            return {
                rhino_id: r.id,
                name: r.name,
                code: r.code,
                reason: status === 'none' ? 'undrawn' : status,
                version: sketch ? sketch.version : 0
            };
        })
        .filter(x => x.reason !== 'fits');
}

/**
 * Look in EarthRanger for pictures of a rhino's reports that the register does not know
 * about yet (reports fetched before Rhino Manager noted pictures), as background work.
 *
 * @param {Object} who The person.
 * @param {{rhino_id: number}} body The rhino.
 * @returns {{data: {job: number}}} The job.
 */
function lookInEr(who, body) {
    const rhinoId = Number(body.rhino_id);
    need(db().get('SELECT 1 FROM rhino WHERE id = ?', rhinoId), 'err.noRhino');
    const started = jobs.start({
        kind: 'ear-photos',
        label: t('job.earPhotos'),
        by: who.name || who.user,
        work: async report => {
            const rows = db().all(
                'SELECT s.id, s.er_id FROM sighting_rhino sr ' +
                    'JOIN sighting s ON s.id = sr.sighting_id ' +
                    'WHERE sr.rhino_id = ? AND s.er_id IS NOT NULL AND s.files IS NULL ' +
                    'ORDER BY s.time DESC LIMIT ' +
                    ER_REPORTS_LOOKED_AT,
                rhinoId
            );
            const er = erFor(who);
            let found = 0;
            for (let i = 0; i < rows.length; i += 1) {
                report(
                    (i / Math.max(rows.length, 1)) * PERCENT,
                    t('job.earPhotosStep', { n: i + 1, total: rows.length })
                );
                const event = await er.get(
                    '/api/v1.0/activity/event/' + encodeURIComponent(rows[i].er_id) + '/'
                );
                const files = require('./sightings.js').photoFiles(event || {});
                db().tx(() =>
                    db().run(
                        'UPDATE sighting SET files = ? WHERE id = ?',
                        files || '[]',
                        rows[i].id
                    )
                );
                found += files ? JSON.parse(files).length : 0;
            }
            return { reports: rows.length, pictures: found };
        }
    });
    return { data: { job: started.job.id } };
}

/**
 * Copy the photo files into the backup folder: each file once, as photos are never changed.
 *
 * @param {string} folder The backup folder.
 * @returns {number} Files copied.
 */
function backupPhotos(folder) {
    const from = photoFolder();
    const to = path.join(folder, 'photos');
    fs.mkdirSync(to, { recursive: true });
    let copied = 0;
    fs.readdirSync(from)
        .filter(name => /^[0-9a-f]{32}\.rmp$/.test(name))
        .forEach(name => {
            if (!fs.existsSync(path.join(to, name))) {
                fs.copyFileSync(path.join(from, name), path.join(to, name));
                copied += 1;
            }
        });
    return copied;
}

module.exports = {
    MAX_PHOTO_BYTES,
    addPhoto,
    photoData,
    hidePhoto,
    erPictures,
    erPicture,
    photoFromEr,
    takeNewPictures,
    setPhotoSide,
    saveSketch,
    ears,
    needingLook,
    lookInEr,
    backupPhotos,
    cleanPicture,
    marksFromNumber,
    positions,
    marksToPrint,
    sumOf
};
