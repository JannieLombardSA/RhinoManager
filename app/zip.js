'use strict';
/**
 * Rhino Manager: writing a zip file, for building a release.
 *
 * Reading zips is in boundary.js (readZip). Node has no zip writer of its own, and Rhino
 * Manager uses no outside packages, so the few lines the format needs are here.
 *
 * @module zip
 */
const zlib = require('zlib');

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_RECORD = 0x06054b50;
const VERSION = 20;
const DEFLATE = 8;
const UTF8_NAMES = 0x0800;
/** 1 January 1980, the earliest date the format holds; releases need no file dates. */
const DOS_DATE = 0x0021;

/**
 * Make a zip from files.
 *
 * @param {Array<{name: string, data: Buffer}>} files Names (with forward slashes) and contents.
 * @returns {Buffer} The zip file.
 */
function writeZip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    files.forEach(file => {
        const name = Buffer.from(file.name, 'utf8');
        const packed = zlib.deflateRawSync(file.data, { level: 9 });
        const common = Buffer.alloc(26);
        common.writeUInt16LE(VERSION, 0);
        common.writeUInt16LE(UTF8_NAMES, 2);
        common.writeUInt16LE(DEFLATE, 4);
        common.writeUInt16LE(0, 6);
        common.writeUInt16LE(DOS_DATE, 8);
        common.writeUInt32LE(zlib.crc32(file.data), 10);
        common.writeUInt32LE(packed.length, 14);
        common.writeUInt32LE(file.data.length, 18);
        common.writeUInt16LE(name.length, 22);
        common.writeUInt16LE(0, 24);
        const local = Buffer.alloc(4);
        local.writeUInt32LE(LOCAL_HEADER, 0);
        parts.push(local, common, name, packed);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(CENTRAL_HEADER, 0);
        entry.writeUInt16LE(VERSION, 4);
        common.copy(entry, 6);
        entry.writeUInt32LE(offset, 42);
        central.push(entry, name);
        offset += 4 + common.length + name.length + packed.length;
    });
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_RECORD, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat(parts.concat([directory, end]));
}

module.exports = { writeZip };
