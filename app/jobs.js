'use strict';
/**
 * Rhino Manager: work that runs in the background.
 *
 * Long work (fetching sightings, looking for ear photos in EarthRanger, sending alerts) is
 * started here and runs on in the program whatever the pages do: a page may close its
 * progress window, move to another page or be reloaded, and asks for the state of the work
 * with the "jobs" action. Finished work is kept for a while so a page can still show how
 * it ended.
 *
 * @module jobs
 */

/** How long finished work stays in the list. */
const KEEP_FINISHED_MS = 15 * 60000;
/** At most this many finished jobs are kept. */
const KEEP_FINISHED = 20;

const timers = require('timers');

const jobs = new Map();
let lastId = 0;

/**
 * Start a piece of background work. A second start of the same kind while one runs gives
 * the job that already runs.
 *
 * @param {Object} opts What to start.
 * @param {string} opts.kind What sort of work, e.g. "sync"; one runs per kind at a time.
 * @param {string} opts.label What the person is shown, e.g. "Fetching new sightings".
 * @param {string} [opts.by] Who started it.
 * @param {function(function(number, string): void): Promise<*>} opts.work The work. It is
 *     given a function to report progress (percent, step) and gives back its outcome.
 * @returns {{job: Object, done: Promise<*>}} The job and the promise of its outcome.
 */
function start(opts) {
    const running = Array.from(jobs.values()).find(job => job.kind === opts.kind && job.running);
    if (running) {
        return { job: running, done: running.done };
    }
    sweep();
    lastId += 1;
    const job = {
        id: lastId,
        kind: opts.kind,
        label: opts.label,
        by: opts.by || null,
        started: Date.now(),
        finished: null,
        running: true,
        percent: 0,
        step: '',
        error: null,
        result: null
    };
    const report = (percent, step) => {
        job.percent = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
        if (step) {
            job.step = step;
        }
    };
    job.done = Promise.resolve()
        .then(() => opts.work(report))
        .then(
            result => {
                job.result = result === undefined ? null : result;
                job.percent = 100;
                return result;
            },
            err => {
                job.error = err.message;
                throw err;
            }
        )
        .finally(() => {
            job.running = false;
            job.finished = Date.now();
        });
    // a job nobody waits for must not end the program when it fails
    job.done.catch(() => {});
    jobs.set(job.id, job);
    return { job, done: job.done };
}

/**
 * Forget finished work that is old, and keep the list short.
 *
 * @returns {void}
 */
function sweep() {
    const now = Date.now();
    const finished = Array.from(jobs.values())
        .filter(job => !job.running)
        .sort((a, b) => b.finished - a.finished);
    finished.forEach((job, index) => {
        if (index >= KEEP_FINISHED || now - job.finished > KEEP_FINISHED_MS) {
            jobs.delete(job.id);
        }
    });
}

/**
 * The work that runs and the work that finished lately, newest first, as a page sees it.
 *
 * @returns {Object[]} Jobs without their promise.
 */
function list() {
    sweep();
    return Array.from(jobs.values())
        .sort((a, b) => b.id - a.id)
        .map(job => ({
            id: job.id,
            kind: job.kind,
            label: job.label,
            by: job.by,
            started: new Date(job.started).toISOString(),
            finished: job.finished ? new Date(job.finished).toISOString() : null,
            running: job.running,
            percent: job.percent,
            step: job.step,
            error: job.error,
            result: job.result
        }));
}

/**
 * The job of one kind that runs now, if any.
 *
 * @param {string} kind The kind.
 * @returns {Object|null} The job.
 */
function runningOf(kind) {
    return Array.from(jobs.values()).find(job => job.kind === kind && job.running) || null;
}

/**
 * Let other work run for a moment, so that a long piece of work does not hold up the
 * pages: requests that came in meanwhile are answered first.
 *
 * @returns {Promise<void>} Done.
 */
function breathe() {
    return new Promise(resolve => timers.setImmediate(resolve));
}

module.exports = { start, list, runningOf, breathe };
