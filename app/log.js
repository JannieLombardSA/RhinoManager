'use strict';
/**
 * Rhino Manager: the log.
 *
 * One file per day in data/logs, plus the console window. Three levels, as the JavaScript
 * guide asks: info (normal events), warn (something to look at), error (something failed).
 * Details are passed as a separate argument, never glued into the message, so objects are
 * written out in full rather than as "[object Object]".
 *
 * @module log
 */
const fs = require('fs');
const path = require('path');

const LEVELS = { INFO: 'INFO', WARN: 'WARN', ERROR: 'ERROR' };

/**
 * Make a logger that writes to a folder.
 *
 * @param {string|null} folder Folder for the daily files; null writes to the console only.
 * @returns {{info: Function, warn: Function, error: Function}} The logger.
 */
function createLogger(folder) {
    if (folder) {
        fs.mkdirSync(folder, { recursive: true });
    }

    /**
     * Write one line.
     *
     * @param {string} level One of LEVELS.
     * @param {string} message What happened.
     * @param {*} [details] Anything that helps: an object, an error or a value.
     * @returns {void}
     */
    function write(level, message, details) {
        const now = new Date();
        const stamp = now.toISOString().replace('T', ' ').slice(0, 19);
        let line = stamp + '  ' + level.padEnd(5) + '  ' + message;
        if (details !== undefined) {
            line += '  ' + describe(details);
        }
        if (level === LEVELS.ERROR) {
            console.error(line);
        } else if (level === LEVELS.WARN) {
            console.warn(line);
        } else {
            console.log(line);
        }
        if (!folder) {
            return;
        }
        const file = path.join(folder, 'rhino-' + now.toISOString().slice(0, 10) + '.log');
        try {
            fs.appendFileSync(file, line + '\n');
        } catch (err) {
            console.error(stamp + '  ERROR  could not write the log file', err.message);
        }
    }

    return {
        info: (message, details) => write(LEVELS.INFO, message, details),
        warn: (message, details) => write(LEVELS.WARN, message, details),
        error: (message, details) => write(LEVELS.ERROR, message, details)
    };
}

/**
 * Turn details into readable text.
 *
 * @param {*} details Error, object or plain value.
 * @returns {string} Text for the log line.
 */
function describe(details) {
    if (details instanceof Error) {
        return details.stack || details.message;
    }
    if (typeof details === 'object' && details !== null) {
        try {
            return JSON.stringify(details);
        } catch {
            return String(details);
        }
    }
    return String(details);
}

/** A logger that writes nothing, for tools and tests that do not want output. */
const SILENT = { info: () => {}, warn: () => {}, error: () => {} };

module.exports = { createLogger, SILENT, LEVELS };
