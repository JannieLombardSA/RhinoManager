'use strict';
/**
 * Rhino Manager: the reserve boundary.
 *
 * Reads the reserve's boundary from the files GIS programs make: a shapefile (zipped, or the
 * .shp with its .prj) or a Google Earth KMZ or KML. Shapefiles in UTM or another Transverse
 * Mercator projection on WGS 84 (such as the South African Lo system) are converted to
 * latitude and longitude. Sightings are then checked against the real shape, not a box.
 *
 * No GIS library is needed: the zip, shapefile and KML formats are read here directly.
 *
 * @module boundary
 */
const zlib = require('zlib');
const { t } = require('./text.js');

/** Zip: signatures of a central directory entry and of the end record. */
const ZIP_CENTRAL = 0x02014b50;
const ZIP_END = 0x06054b50;
const ZIP_STORED = 0;
const ZIP_DEFLATED = 8;
const ZIP_END_MIN_BYTES = 22;
const ZIP_COMMENT_MAX = 0xffff;
/** Shapefile shape types that hold polygons (plain, with Z, with M). */
const SHP_POLYGON_TYPES = [5, 15, 25];
const SHP_HEADER_BYTES = 100;
const SHP_RECORD_HEADER_BYTES = 8;
/** The WGS 84 ellipsoid. */
const WGS84 = { a: 6378137, invF: 298.257223563 };
/** Datums that are WGS 84, or close enough to it (under a metre) for a boundary check. */
const WGS84_DATUMS = /WGS[_ ]?(19)?84|WGS_1984|Hartebeesthoek|ITRF|ETRS|NAD_?1983|GDA/i;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const SQ_METRES_PER_HECTARE = 10000;
const DEG = Math.PI / 180;

/** A boundary file that cannot be used; the message is for the person. */
class BoundaryError extends Error {}

/**
 * Refuse with a message from the language file.
 *
 * @param {string} key Language key.
 * @param {Object} [vars] Values for the message.
 * @returns {never} Always throws.
 */
function fail(key, vars) {
    throw new BoundaryError(t(key, vars));
}

/* ---------- zip ---------- */

/**
 * The files inside a zip (or KMZ).
 *
 * @param {Buffer} buf The zip file.
 * @returns {Object<string, Buffer>} File contents by name.
 */
function readZip(buf) {
    const end = findZipEnd(buf);
    const count = buf.readUInt16LE(end + 10);
    let pos = buf.readUInt32LE(end + 16);
    const files = {};
    for (let i = 0; i < count; i += 1) {
        if (buf.readUInt32LE(pos) !== ZIP_CENTRAL) {
            fail('boundary.err.badZip');
        }
        const entry = {
            method: buf.readUInt16LE(pos + 10),
            compressedSize: buf.readUInt32LE(pos + 20),
            size: buf.readUInt32LE(pos + 24),
            nameLength: buf.readUInt16LE(pos + 28),
            extraLength: buf.readUInt16LE(pos + 30),
            commentLength: buf.readUInt16LE(pos + 32),
            offset: buf.readUInt32LE(pos + 42)
        };
        const name = buf.toString('utf8', pos + 46, pos + 46 + entry.nameLength);
        if (!name.endsWith('/')) {
            files[name] = readZipEntry(buf, entry);
        }
        pos += 46 + entry.nameLength + entry.extraLength + entry.commentLength;
    }
    return files;
}

/**
 * Find the end record of a zip, which sits in the last 64 KB.
 *
 * @param {Buffer} buf The zip file.
 * @returns {number} Its position.
 */
function findZipEnd(buf) {
    const stop = Math.max(0, buf.length - ZIP_END_MIN_BYTES - ZIP_COMMENT_MAX);
    for (let pos = buf.length - ZIP_END_MIN_BYTES; pos >= stop; pos -= 1) {
        if (buf.readUInt32LE(pos) === ZIP_END) {
            return pos;
        }
    }
    return fail('boundary.err.badZip');
}

/**
 * Unpack one file of a zip.
 *
 * @param {Buffer} buf The zip file.
 * @param {Object} entry Its central directory entry.
 * @returns {Buffer} The file.
 */
function readZipEntry(buf, entry) {
    const local = entry.offset;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + entry.compressedSize);
    if (entry.method === ZIP_STORED) {
        return data.subarray(0, entry.size);
    }
    if (entry.method === ZIP_DEFLATED) {
        return zlib.inflateRawSync(data);
    }
    return fail('boundary.err.zipMethod');
}

/* ---------- KML ---------- */

/**
 * The polygon rings in a KML file. Coordinates in KML are always longitude, latitude.
 *
 * @param {string} kml The KML text.
 * @returns {Array<Array<number[]>>} Rings of [lon, lat].
 */
function ringsFromKml(kml) {
    const rings = [];
    // every <coordinates> inside a <Polygon> ... </Polygon>, outer and inner rings alike
    const polygons = kml.match(/<(?:\w+:)?Polygon[\s\S]*?<\/(?:\w+:)?Polygon>/g) || [];
    polygons.forEach(polygon => {
        const lists =
            polygon.match(/<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/g) || [];
        lists.forEach(list => {
            const inner = list.replace(/<[^>]+>/g, ' ').trim();
            const ring = inner
                .split(/\s+/)
                .map(triple => triple.split(',').map(Number))
                .filter(p => p.length >= 2 && isFinite(p[0]) && isFinite(p[1]))
                .map(p => [p[0], p[1]]);
            if (ring.length >= 3) {
                rings.push(ring);
            }
        });
    });
    return rings;
}

/* ---------- shapefile ---------- */

/**
 * The polygon rings in a .shp file, in the file's own coordinates.
 *
 * @param {Buffer} shp The .shp file.
 * @returns {Array<Array<number[]>>} Rings of [x, y].
 */
function ringsFromShp(shp) {
    if (shp.length < SHP_HEADER_BYTES || shp.readInt32BE(0) !== 9994) {
        fail('boundary.err.badShp');
    }
    const fileType = shp.readInt32LE(32);
    if (SHP_POLYGON_TYPES.indexOf(fileType) < 0) {
        fail('boundary.err.notPolygon');
    }
    const rings = [];
    let pos = SHP_HEADER_BYTES;
    while (pos + SHP_RECORD_HEADER_BYTES <= shp.length) {
        const contentBytes = shp.readInt32BE(pos + 4) * 2;
        const record = pos + SHP_RECORD_HEADER_BYTES;
        if (SHP_POLYGON_TYPES.indexOf(shp.readInt32LE(record)) >= 0) {
            readShpPolygon(shp, record).forEach(ring => rings.push(ring));
        }
        pos = record + contentBytes;
    }
    return rings;
}

/**
 * The rings of one polygon record.
 *
 * @param {Buffer} shp The .shp file.
 * @param {number} record Where the record's content starts.
 * @returns {Array<Array<number[]>>} Rings of [x, y].
 */
function readShpPolygon(shp, record) {
    const numParts = shp.readInt32LE(record + 36);
    const numPoints = shp.readInt32LE(record + 40);
    const partsAt = record + 44;
    const pointsAt = partsAt + numParts * 4;
    const rings = [];
    for (let part = 0; part < numParts; part += 1) {
        const first = shp.readInt32LE(partsAt + part * 4);
        const last = part + 1 < numParts ? shp.readInt32LE(partsAt + (part + 1) * 4) : numPoints;
        const ring = [];
        for (let i = first; i < last; i += 1) {
            ring.push([
                shp.readDoubleLE(pointsAt + i * 16),
                shp.readDoubleLE(pointsAt + i * 16 + 8)
            ]);
        }
        if (ring.length >= 3) {
            rings.push(ring);
        }
    }
    return rings;
}

/* ---------- projections ---------- */

/**
 * A numeric PARAMETER of a .prj file.
 *
 * @param {string} prj The .prj text.
 * @param {string} name e.g. "central_meridian".
 * @param {number} fallback Value when the parameter is missing.
 * @returns {number} The value.
 */
function prjParameter(prj, name, fallback) {
    const match = new RegExp('PARAMETER\\["' + name + '",\\s*(-?[\\d.eE+-]+)\\]', 'i').exec(prj);
    return match ? Number(match[1]) : fallback;
}

/**
 * Work out from a .prj file how to turn the shapefile's coordinates into degrees.
 *
 * @param {string|null} prj The .prj text, or null when there is none.
 * @param {Array<Array<number[]>>} rings The rings, to tell degrees from metres without a .prj.
 * @returns {function(number[]): number[]} Converts [x, y] to [lon, lat].
 */
function projectionFrom(prj, rings) {
    if (!prj) {
        const allDegrees = rings.every(ring =>
            ring.every(p => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
        );
        return allDegrees ? p => p : fail('boundary.err.noPrj');
    }
    const datum = (/DATUM\["([^"]+)"/i.exec(prj) || [])[1] || '';
    if (!WGS84_DATUMS.test(datum)) {
        fail('boundary.err.datum', { datum });
    }
    if (!/^\s*PROJCS/i.test(prj)) {
        return p => p;
    }
    const projection = (/PROJECTION\["([^"]+)"/i.exec(prj) || [])[1] || '';
    if (!/Transverse_Mercator/i.test(projection)) {
        fail('boundary.err.projection', { projection });
    }
    const spheroid = /SPHEROID\["[^"]*",\s*([\d.]+),\s*([\d.]+)/i.exec(prj);
    const tm = {
        a: spheroid ? Number(spheroid[1]) : WGS84.a,
        invF: spheroid ? Number(spheroid[2]) : WGS84.invF,
        lon0: prjParameter(prj, 'central_meridian', 0),
        lat0: prjParameter(prj, 'latitude_of_origin', 0),
        k0: prjParameter(prj, 'scale_factor', 1),
        falseEasting: prjParameter(prj, 'false_easting', 0),
        falseNorthing: prjParameter(prj, 'false_northing', 0),
        unit: unitOf(prj),
        // the South African Lo system counts west and south as positive
        southOriented: /South_Orientated|South_Oriented/i.test(projection)
    };
    return p => inverseTransverseMercator(p, tm);
}

/**
 * The length of the .prj's linear unit in metres (the last UNIT in the file).
 *
 * @param {string} prj The .prj text.
 * @returns {number} Metres per unit.
 */
function unitOf(prj) {
    const units = prj.match(/UNIT\["[^"]*",\s*([\d.eE+-]+)\]/gi) || [];
    const last = units.length > 0 ? /,\s*([\d.eE+-]+)\]/.exec(units[units.length - 1]) : null;
    return last ? Number(last[1]) : 1;
}

/**
 * Meridian arc length from the equator to a latitude.
 *
 * @param {number} phi Latitude in radians.
 * @param {number} a Semi-major axis.
 * @param {number} e2 Eccentricity squared.
 * @returns {number} Metres.
 */
function meridianArc(phi, a, e2) {
    const e4 = e2 * e2;
    const e6 = e4 * e2;
    return (
        a *
        ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
            ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
            ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
            ((35 * e6) / 3072) * Math.sin(6 * phi))
    );
}

/**
 * Transverse Mercator (UTM and similar) to latitude and longitude, by the standard series
 * (Snyder, Map Projections: A Working Manual, 1987, formulas 8-12 to 8-25). Accurate to well
 * under a metre within a zone.
 *
 * @param {number[]} point [easting, northing] in the file's unit.
 * @param {Object} tm The projection's parameters.
 * @returns {number[]} [longitude, latitude] in degrees.
 */
function inverseTransverseMercator(point, tm) {
    const sign = tm.southOriented ? -1 : 1;
    const x = sign * point[0] * tm.unit - tm.falseEasting;
    const y = sign * point[1] * tm.unit - tm.falseNorthing;
    const f = 1 / tm.invF;
    const e2 = f * (2 - f);
    const ep2 = e2 / (1 - e2);
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const m = meridianArc(tm.lat0 * DEG, tm.a, e2) + y / tm.k0;
    const mu = m / (tm.a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));
    const phi1 =
        mu +
        ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
        ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
        ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
        ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
    const sin1 = Math.sin(phi1);
    const cos1 = Math.cos(phi1);
    const c1 = ep2 * cos1 * cos1;
    const t1 = Math.tan(phi1) ** 2;
    const n1 = tm.a / Math.sqrt(1 - e2 * sin1 * sin1);
    const r1 = (tm.a * (1 - e2)) / Math.pow(1 - e2 * sin1 * sin1, 1.5);
    const d = x / (n1 * tm.k0);
    const lat =
        phi1 -
        ((n1 * Math.tan(phi1)) / r1) *
            ((d * d) / 2 -
                ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24 +
                ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) /
                    720);
    const lon =
        (d -
            ((1 + 2 * t1 + c1) * d ** 3) / 6 +
            ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5) / 120) /
        cos1;
    return [tm.lon0 + lon / DEG, lat / DEG];
}

/* ---------- reading the upload ---------- */

/**
 * Turn uploaded files into one list of files by lower-case extension, unpacking zips.
 *
 * @param {Array<{name: string, data: string}>} uploads Files with base64 contents.
 * @returns {Object<string, {name: string, buf: Buffer}>} Files by extension (".shp", ".kml").
 */
function collect(uploads) {
    const byExt = {};
    const add = (name, buf, shownAs) => {
        const ext = (/\.[^.\\/]+$/.exec(name.toLowerCase()) || [''])[0];
        if (!byExt[ext]) {
            byExt[ext] = { name: shownAs || name, buf };
        }
    };
    (uploads || []).forEach(upload => {
        const buf = Buffer.from(String(upload.data || ''), 'base64');
        if (buf.length > MAX_FILE_BYTES) {
            fail('boundary.err.tooLarge');
        }
        const lower = String(upload.name || '').toLowerCase();
        if (lower.endsWith('.zip') || lower.endsWith('.kmz')) {
            // name the boundary after the file the person chose, not the file inside the zip
            const inside = readZip(buf);
            Object.keys(inside).forEach(name => add(name, inside[name], upload.name));
        } else {
            add(String(upload.name || ''), buf);
        }
    });
    return byExt;
}

/**
 * Read a boundary from uploaded files.
 *
 * @param {Array<{name: string, data: string}>} uploads A zipped shapefile, the .shp and .prj
 *     files, a KMZ or a KML; contents in base64.
 * @returns {Object} The boundary: rings of [lon, lat], its box, area and source.
 */
function readBoundary(uploads) {
    const files = collect(uploads);
    let rings;
    let source;
    if (files['.kml']) {
        rings = ringsFromKml(files['.kml'].buf.toString('utf8'));
        source = files['.kml'].name;
    } else if (files['.shp']) {
        const raw = ringsFromShp(files['.shp'].buf);
        const prj = files['.prj'] ? files['.prj'].buf.toString('utf8') : null;
        const toDegrees = projectionFrom(prj, raw);
        rings = raw.map(ring => ring.map(toDegrees));
        source = files['.shp'].name;
    } else {
        return fail('boundary.err.noFile');
    }
    if (rings.length === 0) {
        fail('boundary.err.noPolygon');
    }
    return describe(rings, source);
}

/**
 * Add the box, area and point count to a set of rings, and check they are plausible.
 *
 * @param {Array<Array<number[]>>} rings Rings of [lon, lat].
 * @param {string} source The file it came from.
 * @returns {Object} The boundary.
 */
function describe(rings, source) {
    const all = rings.reduce((list, ring) => list.concat(ring), []);
    const lons = all.map(p => p[0]);
    const lats = all.map(p => p[1]);
    const bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    const inRange = bbox[0] >= -180 && bbox[2] <= 180 && bbox[1] >= -90 && bbox[3] <= 90;
    if (!inRange) {
        fail('boundary.err.outOfRange');
    }
    const hectares = netArea(rings) / SQ_METRES_PER_HECTARE;
    return {
        source: String(source).split(/[\\/]/).pop(),
        rings: rings.map(ring => ring.map(p => [round(p[0]), round(p[1])])),
        bbox: bbox.map(round),
        points: all.length,
        hectares: Math.round(hectares)
    };
}

/**
 * A coordinate to 7 decimals (about 1 cm).
 *
 * @param {number} n Degrees.
 * @returns {number} Rounded degrees.
 */
function round(n) {
    return Math.round(n * 1e7) / 1e7;
}

/**
 * The area of all rings together. Rings turning the same way as the largest are added and
 * rings turning the other way (holes) are taken off, whichever way the file draws them.
 *
 * @param {Array<Array<number[]>>} rings Rings of [lon, lat].
 * @returns {number} Square metres.
 */
function netArea(rings) {
    const areas = rings.map(ringArea);
    const largest = areas.reduce((big, a) => (Math.abs(a) > Math.abs(big) ? a : big), 0);
    return areas.reduce(
        (sum, a) => sum + (Math.sign(a) === Math.sign(largest) ? Math.abs(a) : -Math.abs(a)),
        0
    );
}

/**
 * The signed area of a ring in square metres (outer rings and holes have opposite signs in a
 * shapefile, so holes are taken off). Uses a local flat projection, fine at reserve scale.
 *
 * @param {number[][]} ring Points [lon, lat].
 * @returns {number} Square metres.
 */
function ringArea(ring) {
    const lat0 = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    const mPerDegLat = 111320;
    const mPerDegLon = 111320 * Math.cos(lat0 * DEG);
    let twice = 0;
    for (let i = 0; i < ring.length; i += 1) {
        const p = ring[i];
        const q = ring[(i + 1) % ring.length];
        twice += p[0] * mPerDegLon * q[1] * mPerDegLat - q[0] * mPerDegLon * p[1] * mPerDegLat;
    }
    return -twice / 2;
}

/**
 * True when a point is inside the boundary. Rings are combined by the even-odd rule, so holes
 * in the shape are outside.
 *
 * @param {Object} boundary From readBoundary.
 * @param {number} lat Latitude.
 * @param {number} lon Longitude.
 * @returns {boolean} True when inside.
 */
function contains(boundary, lat, lon) {
    const box = boundary.bbox;
    if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) {
        return false;
    }
    let inside = false;
    boundary.rings.forEach(ring => {
        ring.forEach((p, i) => {
            const q = ring[(i + ring.length - 1) % ring.length];
            // a ray from the point to the east crosses this edge: flip inside and outside
            const spans = p[1] > lat !== q[1] > lat;
            if (spans && lon < ((q[0] - p[0]) * (lat - p[1])) / (q[1] - p[1]) + p[0]) {
                inside = !inside;
            }
        });
    });
    return inside;
}

module.exports = { readBoundary, contains, BoundaryError, inverseTransverseMercator, readZip };
