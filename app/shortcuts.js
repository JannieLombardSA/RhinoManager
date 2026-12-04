'use strict';
/**
 * Rhino Manager: Windows shortcuts.
 *
 * Makes the "Rhino Manager" and "Stop Rhino Manager" shortcuts on the desktop, and optionally
 * one in the Windows Startup folder so Rhino Manager starts when the PC starts. The shortcuts
 * run Node.js minimised on app/launch.js, so no black window stays open.
 *
 * Shortcuts are made by PowerShell through the Windows Script Host. Every path is passed as an
 * environment variable, never pasted into the command, so a folder name cannot change what
 * PowerShell runs.
 *
 * @module shortcuts
 */
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ICON = path.join(__dirname, 'public', 'icon.ico');
const LAUNCHER = path.join(__dirname, 'launch.js');
/** Window style 7: start minimised. */
const MINIMISED = 7;
const TIMEOUT_MS = 20000;
/** Windows' own names for the two folders. */
const FOLDER = { DESKTOP: 'Desktop', STARTUP: 'Startup' };
const SCRIPT = [
    '$folder = [Environment]::GetFolderPath($env:RM_FOLDER)',
    '$file = Join-Path $folder $env:RM_NAME',
    '$link = (New-Object -ComObject WScript.Shell).CreateShortcut($file)',
    '$link.TargetPath = $env:RM_TARGET',
    '$link.Arguments = $env:RM_ARGS',
    '$link.WorkingDirectory = $env:RM_DIR',
    '$link.IconLocation = $env:RM_ICON',
    '$link.WindowStyle = [int]$env:RM_STYLE',
    '$link.Description = $env:RM_DESCRIPTION',
    '$link.Save()'
].join('; ');

/**
 * Make one shortcut.
 *
 * @param {Object} link The shortcut.
 * @param {string} link.folder FOLDER.DESKTOP or FOLDER.STARTUP.
 * @param {string} link.name File name, ending in .lnk.
 * @param {string} link.args Arguments for launch.js ('' to start, 'stop' to stop).
 * @param {string} link.description Tooltip.
 * @returns {Promise<void>} Done.
 */
function makeShortcut(link) {
    const env = Object.assign({}, process.env, {
        RM_FOLDER: link.folder,
        RM_NAME: link.name,
        RM_TARGET: process.execPath,
        RM_ARGS: '"' + LAUNCHER + '"' + (link.args ? ' ' + link.args : ''),
        RM_DIR: ROOT,
        RM_ICON: ICON,
        RM_STYLE: String(MINIMISED),
        RM_DESCRIPTION: link.description
    });
    const args = [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        SCRIPT
    ];
    return new Promise((resolve, reject) => {
        execFile('powershell.exe', args, { env, timeout: TIMEOUT_MS, windowsHide: true }, err => {
            if (err) {
                reject(err);
            } else {
                resolve();
            }
        });
    });
}

/**
 * Make the shortcuts chosen during setup. Only on Windows; elsewhere nothing is made.
 *
 * @param {{desktop: boolean, startup: boolean}} wanted What to make.
 * @param {Object} words Shortcut names and tooltips from the language file.
 * @returns {Promise<string[]>} Problems, one line each (empty when all went well).
 */
async function makeShortcuts(wanted, words) {
    if (process.platform !== 'win32') {
        return [];
    }
    const jobs = [];
    if (wanted.desktop) {
        jobs.push({
            folder: FOLDER.DESKTOP,
            name: words.startName,
            args: '',
            description: words.startTip
        });
        jobs.push({
            folder: FOLDER.DESKTOP,
            name: words.stopName,
            args: 'stop',
            description: words.stopTip
        });
    }
    if (wanted.startup) {
        jobs.push({
            folder: FOLDER.STARTUP,
            name: words.startName,
            args: 'quiet',
            description: words.startTip
        });
    }
    const problems = [];
    for (const job of jobs) {
        try {
            await makeShortcut(job);
        } catch (err) {
            problems.push(job.folder + ' ' + job.name + ': ' + err.message);
        }
    }
    return problems;
}

module.exports = { makeShortcuts };
