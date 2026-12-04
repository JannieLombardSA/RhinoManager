'use strict';
/**
 * Rhino Manager: reading a spreadsheet (.xlsx) or a text table (.csv) into rows.
 *
 * An .xlsx file is a zip of XML files; its visible sheets and the shared text table are all
 * that is needed, so they are read here without an outside package. Dates in Excel are
 * day numbers; they are turned into yyyy-mm-dd where the cell is formatted as a date.
 *
 * @module sheet
 */
const { readZip } = require('./boundary.js');
const { need } = require('./check.js');

const MAX_ROWS = 5000;
const MAX_COLS = 60;
/** How far down a sheet its row of headings may be. */
const MAX_HEADING_ROWS = 15;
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
 * The sheets of a workbook that a person can see, in their order, each with its file.
 *
 * @param {Function} xml Gives a file of the workbook as text ('' when it is not there).
 * @param {string[]} names The names of the workbook's files.
 * @returns {{name: string, file: string}[]} Sheet name and the file that holds it.
 */
function sheetList(xml, names) {
    const attr = (tag, name) => (new RegExp(name + '="([^"]*)"').exec(tag) || [])[1];
    const targets = {};
    Array.from(xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship [^>]*>/g)).forEach(m => {
        targets[attr(m[0], 'Id')] = String(attr(m[0], 'Target') || '').replace(
            /^\/?(xl\/)?/,
            'xl/'
        );
    });
    const listed = Array.from(xml('xl/workbook.xml').matchAll(/<sheet [^>]*>/g))
        .filter(m => !/state="(hidden|veryHidden)"/.test(m[0]))
        .map(m => ({
            name: unescapeXml(attr(m[0], 'name') || ''),
            file: targets[attr(m[0], 'r:id')]
        }))
        .filter(sheet => sheet.file && names.indexOf(sheet.file) >= 0);
    if (listed.length) {
        return listed;
    }
    // a workbook without its list of sheets: every sheet file, in number order
    return names
        .filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
        .sort((a, b) => a.length - b.length || a.localeCompare(b))
        .map((file, i) => ({ name: 'Sheet ' + (i + 1), file }));
}

/**
 * The visible sheets of an .xlsx workbook, each as rows of cells.
 *
 * @param {Buffer} file The workbook.
 * @returns {{name: string, rows: string[][]}[]} Per sheet its name and its rows of cells,
 *     as text; a row the sheet skips is an empty row, so row numbers stay those of Excel.
 */
function readXlsx(file) {
    const files = readZip(file);
    const xml = name => (files[name] ? files[name].toString('utf8') : '');
    const sheets = sheetList(xml, Object.keys(files));
    need(sheets.length > 0, 'import.err.noSheet');
    const shared = Array.from(xml('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g), m => {
        return unescapeXml(
            Array.from(m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g), t => t[1]).join('')
        );
    });
    const isDate = dateStyles(xml('xl/styles.xml'));
    const cellText = c => {
        const attr = name => (new RegExp('\\b' + name + '="([^"]*)"').exec(c[1]) || [])[1];
        const value = (/<v>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1];
        const inline = (/<t[^>]*>([\s\S]*?)<\/t>/.exec(c[2] || '') || [])[1];
        if (attr('t') === 's') {
            return shared[Number(value)] || '';
        }
        if (value !== undefined && isDate[Number(attr('s'))] && !isNaN(Number(value))) {
            return new Date(EXCEL_EPOCH_MS + Math.round(Number(value)) * DAY_MS)
                .toISOString()
                .slice(0, 10);
        }
        return unescapeXml(value === undefined ? inline || '' : value);
    };
    const rowsOf = sheetXml => {
        const rows = [];
        Array.from(sheetXml.matchAll(/<row([^>]*)>([\s\S]*?)<\/row>/g)).forEach(rowMatch => {
            const row = [];
            const at = Number((/\br="(\d+)"/.exec(rowMatch[1]) || [])[1]) || rows.length + 1;
            Array.from(rowMatch[2].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)).forEach(c => {
                const ref = (/\br="([A-Z]+\d+)"/.exec(c[1]) || [])[1] || 'A1';
                row[columnOf(ref)] = cellText(c);
            });
            while (rows.length < at - 1 && rows.length < MAX_ROWS + MAX_HEADING_ROWS) {
                rows.push([]);
            }
            rows.push(Array.from(row, cell => cell || ''));
        });
        return rows;
    };
    return sheets.map(sheet => ({ name: sheet.name, rows: rowsOf(xml(sheet.file)) }));
}

/**
 * Read an uploaded file into its sheets. A CSV file is one sheet without a name.
 *
 * @param {{name: string, data: string}} upload File name and contents in base64.
 * @returns {{name: string, rows: string[][]}[]} Per sheet its name and its rows of cells,
 *     trimmed, empty rows included so that a row's place is its row number less one.
 */
function readSheets(upload) {
    need(upload && upload.name && upload.data, 'import.err.noFile');
    const file = Buffer.from(String(upload.data), 'base64');
    const isXlsx = /\.xlsx$/i.test(upload.name);
    need(isXlsx || /\.(csv|txt)$/i.test(upload.name), 'import.err.kind');
    let sheets;
    try {
        sheets = isXlsx ? readXlsx(file) : [{ name: '', rows: readCsv(file.toString('utf8')) }];
    } catch (err) {
        need(false, 'import.err.unreadable', { reason: err.message });
    }
    return sheets.map(sheet => ({
        name: sheet.name,
        rows: sheet.rows.map(row => row.slice(0, MAX_COLS).map(cell => String(cell).trim()))
    }));
}

module.exports = { readSheets, readCsv, readXlsx, MAX_ROWS, MAX_HEADING_ROWS };
