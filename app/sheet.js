'use strict';
/**
 * Rhino Manager: reading a spreadsheet (.xlsx) or a text table (.csv) into rows.
 *
 * An .xlsx file is a zip of XML files; the first sheet and the shared text table are all
 * that is needed, so they are read here without an outside package. Dates in Excel are
 * day numbers; they are turned into yyyy-mm-dd where the cell is formatted as a date.
 *
 * @module sheet
 */
const { readZip } = require('./boundary.js');
const { need } = require('./check.js');

const MAX_ROWS = 5000;
const MAX_COLS = 60;
/** Excel's day 0 is 30 December 1899 (its own leap-year quirk included). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const DAY_MS = 86400000;
/** Built-in Excel number formats that show a date. */
const DATE_FORMATS = [14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57];

/**
 * Undo XML's escapes in a text.
 *
 * @param {string} value Text from XML.
 * @returns {string} Plain text.
 */
function unescapeXml(value) {
    return value
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (all, code) => String.fromCodePoint(Number(code)))
        .replace(/&amp;/g, '&');
}

/**
 * Split CSV text into rows of cells. Commas or semicolons separate cells (whichever the
 * first line uses more); quoted cells may hold separators, line breaks and doubled quotes.
 *
 * @param {string} text The file's text.
 * @returns {string[][]} Rows of cells.
 */
function readCsv(text) {
    const clean = text.replace(/^﻿/, '');
    const first = clean.split(/\r?\n/, 1)[0];
    const separator = first.split(';').length > first.split(',').length ? ';' : ',';
    const rows = [[]];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < clean.length; i += 1) {
        const ch = clean[i];
        if (quoted && ch === '"' && clean[i + 1] === '"') {
            cell += '"';
            i += 1;
        } else if (ch === '"') {
            quoted = !quoted;
        } else if (!quoted && (ch === separator || ch === '\n')) {
            rows[rows.length - 1].push(cell.replace(/\r$/, ''));
            cell = '';
            if (ch === '\n') {
                rows.push([]);
            }
        } else {
            cell += ch;
        }
    }
    rows[rows.length - 1].push(cell.replace(/\r$/, ''));
    return rows;
}

/**
 * The column number of a cell reference such as "C7" (A is 0).
 *
 * @param {string} ref The reference.
 * @returns {number} The column.
 */
function columnOf(ref) {
    return (
        ref
            .replace(/\d+/g, '')
            .split('')
            .reduce((n, letter) => n * 26 + (letter.charCodeAt(0) - 64), 0) - 1
    );
}

/**
 * Which cell styles of a workbook show a date.
 *
 * @param {string} stylesXml xl/styles.xml, or ''.
 * @returns {boolean[]} True per style number when it is a date format.
 */
function dateStyles(stylesXml) {
    const custom = new Set();
    Array.from(stylesXml.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g))
        .filter(m => /[dy]/i.test(m[2].replace(/\[[^\]]*\]|"[^"]*"/g, '')))
        .forEach(m => custom.add(Number(m[1])));
    const block = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
    return Array.from((block ? block[1] : '').matchAll(/<xf [^>]*numFmtId="(\d+)"/g), m => {
        const format = Number(m[1]);
        return DATE_FORMATS.indexOf(format) >= 0 || custom.has(format);
    });
}

/**
 * The first sheet of an .xlsx workbook as rows of cells.
 *
 * @param {Buffer} file The workbook.
 * @returns {string[][]} Rows of cells, as text.
 */
function readXlsx(file) {
    const files = readZip(file);
    const xml = name => (files[name] ? files[name].toString('utf8') : '');
    const sheetName = Object.keys(files)
        .filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
        .sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
    need(sheetName, 'import.err.noSheet');
    const shared = Array.from(xml('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g), m => {
        return unescapeXml(
            Array.from(m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g), t => t[1]).join('')
        );
    });
    const isDate = dateStyles(xml('xl/styles.xml'));
    const rows = [];
    Array.from(xml(sheetName).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)).forEach(rowMatch => {
        const row = [];
        Array.from(rowMatch[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)).forEach(c => {
            const attr = name => (new RegExp(name + '="([^"]*)"').exec(c[1]) || [])[1];
            const value = (/<v>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1];
            const inline = (/<t[^>]*>([\s\S]*?)<\/t>/.exec(c[2] || '') || [])[1];
            let textValue = unescapeXml(value === undefined ? inline || '' : value);
            if (attr('t') === 's') {
                textValue = shared[Number(value)] || '';
            } else if (value !== undefined && isDate[Number(attr('s'))] && !isNaN(Number(value))) {
                textValue = new Date(EXCEL_EPOCH_MS + Math.round(Number(value)) * DAY_MS)
                    .toISOString()
                    .slice(0, 10);
            }
            row[columnOf(attr('r') || 'A1')] = textValue;
        });
        rows.push(Array.from(row, cell => cell || ''));
    });
    return rows;
}

/**
 * Read an uploaded table: the first row holds the column headings.
 *
 * @param {{name: string, data: string}} upload File name and contents in base64.
 * @returns {{headings: string[], rows: string[][]}} Headings and the rows under them, with
 *     empty rows left out.
 */
function readTable(upload) {
    need(upload && upload.name && upload.data, 'import.err.noFile');
    const file = Buffer.from(String(upload.data), 'base64');
    const isXlsx = /\.xlsx$/i.test(upload.name);
    need(isXlsx || /\.(csv|txt)$/i.test(upload.name), 'import.err.kind');
    let rows;
    try {
        rows = isXlsx ? readXlsx(file) : readCsv(file.toString('utf8'));
    } catch (err) {
        need(false, 'import.err.unreadable', { reason: err.message });
    }
    const filled = rows
        .map(row => row.slice(0, MAX_COLS).map(cell => String(cell).trim()))
        .filter(row => row.some(Boolean));
    need(filled.length >= 2, 'import.err.empty');
    need(filled.length - 1 <= MAX_ROWS, 'import.err.tooMany', { max: MAX_ROWS });
    return { headings: filled[0], rows: filled.slice(1) };
}

module.exports = { readTable, readCsv, readXlsx };
