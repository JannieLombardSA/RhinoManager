'use strict';
/**
 * Rhino Manager: the door between the web server and the register.
 *
 * server.js passes each request here as an action name, a body and the signed-in person.
 * This file asks EarthRanger what that person may do, refuses what they may not, runs the
 * action and answers { status, body }. It also opens and closes the register and makes the
 * nightly backup.
 *
 * WHO MAY DO WHAT (decided by EarthRanger, never by this file)
 *   View the register and sightings: the person's ER account may view rhino reports
 *       (rhino_monitoring), or is a superuser.
 *   Review reports (fetch everything again, link, accept or set aside held reports): the
 *       person's ER account may also add and change reports of that category.
 *   Change the register: the person's ER account is a superuser.
 *   Every change in ER is made with the person's own token, so ER can still refuse it.
 *
 * @module core
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { RhinoDB, nowText, today, setOffset } = require('./db.js');
const { ERError } = require('./er.js');
const {
    DEFAULTS,
    state,
    cfg,
    erFor,
    db,
    log,
    loadBoundary,
    saveBoundary
} = require('./context.js');
const { readBoundary, BoundaryError } = require('./boundary.js');
const { Refuse, need } = require('./check.js');
const register = require('./register.js');
const fieldwork = require('./fieldwork.js');
const { search } = require('./search.js');
const { checkConnection } = require('./ercheck.js');
const spatial = require('./spatial.js');
const { registerChecks } = require('./integrity.js');
const settingsStore = require('./settings.js');
const sightings = require('./sightings.js');
const erlist = require('./erlist.js');
const text = require('./text.js');
const help = require('./help.js');
const stats = require('./stats.js');
const printouts = require('./printouts.js');
const places = require('./places.js');
const erplaces = require('./erplaces.js');
const importer = require('./import.js');
const erform = require('./erform.js');
const quality = require('./quality.js');
const codes = require('./codes.js');
const update = require('./update.js');
const jobs = require('./jobs.js');
const alerts = require('./alerts.js');
const ears = require('./ears.js');
const signins = require('./signins.js');
/** Sign-ins kept over a restart, encrypted beside the register. */
const SESSIONS_FILE = 'sessions.rmk';
const layout = require('./layout.js');
const reach = require('./reach.js');
const support = require('./support.js');

const MANAGER_VERSION = '1.4.8.2';
const HTTP = {
    OK: 200,
    UNAUTHORISED: 401,
    FORBIDDEN: 403,
    BAD_GATEWAY: 502,
    ERROR: 500,
    UNAVAILABLE: 503
};
/** While EarthRanger is unreachable, how often a signed-in person's rights are tried again. */
const OFFLINE_RETRY_MS = 30000;
const NIGHTLY_CHECK_MS = 10 * 60000;
const FIRST_CHECK_MS = 60000;
const MAX_LOG_LINES = 5000;
const DEFAULT_LOG_LINES = 200;
const MAX_REVIEW_LINES = 2000;
/** Alerts are checked this often, besides after every fetch and change. */
const ALERT_CHECK_MS = 10 * 60000;
/** Set once every report has been read for its pictures (again in 1.4.8.1, when the pictures
 * of reports on the review list were first kept). */
const PICTURES_KEY = 'pictures_noted_2';

/** EarthRanger's answer about each person's rights, kept for RHINO_RIGHTS_MINUTES. */
const rightsCache = new Map();
let timers = [];
let lockFile = null;

/**
 * What a person may do, from EarthRanger (kept a few minutes).
 *
 * @param {string} cacheKey Session or token key.
 * @param {Object} who The person.
 * @param {boolean} fresh True to ask EarthRanger again.
 * @returns {Promise<Object>} The person's rights (see ER.me()).
 */
async function rights(cacheKey, who, fresh) {
    const hit = rightsCache.get(cacheKey);
    const maxAge = cfg('RHINO_RIGHTS_MINUTES') * 60000;
    if (who.offline) {
        return viewOnly({ username: who.user, name: who.name });
    }
    if (!fresh && hit && !hit.offline && Date.now() - hit.at < maxAge) {
        return hit.me;
    }
    if (!fresh && hit && hit.offline && Date.now() - hit.tried < OFFLINE_RETRY_MS) {
        return viewOnly(hit.me);
    }
    try {
        const me = await erFor(who).me();
        rightsCache.set(cacheKey, { at: Date.now(), me });
        return me;
    } catch (err) {
        // EarthRanger unreachable (not a refusal): a person already signed in may go on viewing
        if (hit && err instanceof ERError && err.status === 0) {
            rightsCache.set(cacheKey, { at: hit.at, me: hit.me, offline: true, tried: Date.now() });
            return viewOnly(hit.me);
        }
        throw err;
    }
}

/**
 * Who is asking, for a support report: the signed-in person plus whether they are a superuser.
 *
 * @param {Object} c The call context.
 * @returns {Object} The person, with superuser set.
 */
function supportWho(c) {
    return Object.assign({ superuser: c.me.superuser }, c.who);
}

/**
 * The rights of a person while EarthRanger cannot be reached: to view, never to change.
 *
 * @param {{username: string, name: string}} person The person.
 * @returns {Object} Rights in the shape of ER.me().
 */
function viewOnly(person) {
    return {
        username: person.username,
        name: person.name,
        superuser: false,
        viewRhino: true,
        reviewRhino: false,
        offline: true
    };
}

/**
 * Start the launcher's "restart" in the background: it stops this program, puts a staged
 * update in place and starts the program again.
 *
 * @returns {void}
 */
function restartSoon() {
    const child = spawn(process.execPath, [path.join(__dirname, 'launch.js'), 'restart'], {
        cwd: os.tmpdir(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env
    });
    child.unref();
}

/** Read actions that cannot work while EarthRanger is unreachable. */
const NEEDS_ER = ['sync', 'er_test', 'ear_er_picture'];

/** Actions anyone allowed to view rhino records may use. */
const READ = {
    me: c => ({
        data: {
            user: c.who.user,
            name: c.me.name || c.who.name,
            account: c.who.account || null,
            superuser: c.me.superuser,
            can_view: true,
            can_review: c.me.reviewRhino === true,
            can_change: c.me.superuser,
            online: !c.me.offline,
            manager: MANAGER_VERSION,
            this_pc: c.who.local === true,
            tz_hours: Number(cfg('TZ_OFFSET_HOURS')) || 0
        }
    }),
    summary: () => ({ data: register.summary() }),
    list: (c, body) => ({ data: register.list(body) }),
    rhino: (c, body) => ({ data: register.oneRhino(Number(body.id)) }),
    sightings: (c, body) => ({ data: sightings.listSightings(body) }),
    family: () => ({ data: register.family() }),
    to_notch: () => ({ data: fieldwork.toNotch() }),
    dehorning: () => ({ data: fieldwork.dehornings() }),
    integrity: () => ({ data: registerChecks() }),
    stats: (c, body) => ({ data: stats.summary(body) }),
    places: () => places.overview(),
    printout: (c, body) => printouts.printout(body),
    er_writes: () => ({
        data: {
            list_ready: erlist.isReady() && cfg('ER_LIST_WITH_CHANGES') !== false,
            field: cfg('RHINO_ER_CHOICE_FIELD'),
            mortality_form: cfg('RHINO_MORTALITY_EVENT_TYPE') || '',
            plugins: { brepp: cfg('RHINO_PLUGIN_BREPP') === true }
        }
    }),
    release_notes: () => ({ data: { version: MANAGER_VERSION, releases: help.releaseNotes() } }),
    manual: (c, body) => ({ data: help.manual(body.name) }),
    sync_status: () => ({ data: sightings.syncStatus() }),
    jobs: () => ({ data: jobs.list() }),
    db_layout: () => layout.layout(),
    alerts_inbox: c => alerts.inbox(c),
    support_preview: (c, body) => support.preview(supportWho(c), body),
    support_send: (c, body) => support.send(supportWho(c), body),
    alerts_seen: (c, body) => alerts.markSeen(c, body),
    alerts_history: (c, body) => alerts.history(c, body),
    ears: (c, body) => ears.ears(body),
    ear_photo: (c, body) => ears.photoData(body),
    ear_er_pictures: (c, body) => ears.erPictures(body),
    ear_er_picture: (c, body) => ears.erPicture(c.who, body),
    ears_to_check: () => ({ data: ears.needingLook() }),
    er_test: async c => ({ data: await checkConnection(erFor(c.who)) }),
    spatial: (c, body) => ({ data: spatial.analyse(body) }),
    boundary_get: () => ({ data: state.boundary }),
    search: (c, body) => ({ data: search(body.q, c.me) }),
    review: (c, body) => ({
        data: db().all(
            'SELECT * FROM sighting_review WHERE state = ? ORDER BY time DESC LIMIT ' +
                MAX_REVIEW_LINES,
            body.state || sightings.REVIEW_STATE.OPEN
        )
    }),
    codes: () => ({
        data: db().all(
            'SELECT c.*, r.name FROM rhino_code c JOIN rhino r ON r.id = c.rhino_id ' +
                'ORDER BY r.name, c.kind, c.code'
        )
    }),
    sync: async (c, body) => ({
        data: await sightings.syncSightings(c.who, body.full === true && c.me.reviewRhino === true)
    })
};

/**
 * Actions for people who may add and change rhino reports in EarthRanger: deciding on the
 * reports held for review.
 */
const REVIEW = {
    review_resolve: (c, body) => sightings.resolveReview(c.who, body),
    review_resolve_many: (c, body) => sightings.resolveMany(c.who, body),
    review_old_ids: c => sightings.oldIdSuggestions(c.who),
    review_keep_ids: (c, body) => sightings.keepOldIds(c.who, body)
};

/** Actions only EarthRanger superusers may use. */
const WRITE = {
    add: (c, body) => register.addRhino(c.who, body),
    update: (c, body) => register.updateRhino(c.who, body),
    notch: (c, body) => register.notchRhino(c.who, body),
    immobilisation: (c, body) => register.addImmobilisation(c.who, body),
    introduction: (c, body) => register.addIntroduction(c.who, body),
    dna_sample: (c, body) => register.addDnaSample(c.who, body),
    dehorning_add: (c, body) => fieldwork.addDehorning(c.who, body),
    mortality: (c, body) => register.recordMortality(c.who, body),
    removal: (c, body) => register.recordRemoval(c.who, body),
    reinstate: (c, body) => register.reinstate(c.who, body),
    change_code: (c, body) => register.changeCode(c.who, body),
    delete: (c, body) => register.deleteRecord(c.who, body),
    export_note: (c, body) => {
        db().audit({
            who: c.who,
            action: 'list exported',
            entity: 'export',
            after: { list: String(body.title || '').slice(0, 80), rows: Number(body.rows) || 0 }
        });
        return { data: { noted: true } };
    },
    quality: (c, body) => ({ data: quality.scores(body) }),
    quality_issues: (c, body) => ({ data: quality.issues(body) }),
    quality_take_up: (c, body) => quality.takeUp(c.who, body),
    erform_plan: async (c, body) => ({ data: await erform.plan(c.who, body) }),
    erform_update_plan: async (c, body) => ({ data: await erform.updatePlan(c.who, body) }),
    erform_update: (c, body) => erform.update(c.who, body),
    places_add: (c, body) => ({
        data: { id: db().tx(() => places.addLandmark(c.who, body.name)) }
    }),
    places_sort: (c, body) => places.sortNames(c.who, body),
    places_change: (c, body) => places.changeLandmark(c.who, body),
    places_merge: (c, body) => places.mergeLandmark(c.who, body),
    places_er: (c, body) => erplaces.syncPlaces(c.who, body),
    erform_create: async (c, body) => {
        const made = await erform.create(c.who, body);
        const forms = cfg('RHINO_SIGHTING_TYPES');
        if (forms.indexOf(made.data.value) < 0) {
            // so that reports on the new form are fetched as soon as it is switched on
            settingsStore.save(c.who, {
                values: { RHINO_SIGHTING_TYPES: forms.concat([made.data.value]) }
            });
        }
        return made;
    },
    import_preview: (c, body) => {
        const found = importer.preview(body);
        delete found.read;
        return { data: found };
    },
    import_load: (c, body) => importer.load(c.who, body),
    update_status: () => ({ data: update.status(MANAGER_VERSION) }),
    update_check: async () => {
        const found = await update.check(MANAGER_VERSION);
        delete found.manifest;
        return { data: found };
    },
    update_install: async c => {
        const staged = await update.stage(MANAGER_VERSION, c.who);
        if (cfg('RHINO_BACKUP_FOLDER')) {
            staged.backup = backupNow(c.who);
        }
        db().tx(() =>
            db().audit({ who: c.who, action: 'download update', entity: 'program', after: staged })
        );
        return { data: staged };
    },
    update_restart: c => {
        log().info('restart asked, to finish an update', { by: c.who.user });
        restartSoon();
        return { data: { restarting: true } };
    },
    er_list: (c, body) => erlist.syncList(c.who, body),
    audit: (c, body) => ({
        data: {
            checks_out: db().verifyChain(),
            lines: db().all(
                'SELECT id, at, user_name, user_display, action, entity, entity_id, ' +
                    'before_json, after_json, reason ' +
                    'FROM audit ORDER BY id DESC LIMIT ?',
                lineLimit(body.limit)
            )
        }
    }),
    er_changes: (c, body) => ({
        data: db().all('SELECT * FROM er_change ORDER BY id DESC LIMIT ?', lineLimit(body.limit))
    }),
    backup: c => ({ data: { file: backupNow(c.who) } }),
    settings_get: () => ({ data: settingsStore.read() }),
    reach_status: async () => ({ data: await reach.status() }),
    reach_start: c => reach.start(c.who),
    reach_stop: c => reach.stop(c.who),
    settings_set: (c, body) => settingsStore.save(c.who, body),
    er_forms: async c => ({ data: await settingsStore.erForms(erFor(c.who)) }),
    boundary: (c, body) => setBoundary(c.who, body),
    alerts_config: () => ({ data: alerts.config() }),
    alert_rule_save: (c, body) => alerts.saveRule(c.who, body),
    alert_rule_remove: (c, body) => alerts.removeRule(c.who, body),
    alert_recipient_save: (c, body) => alerts.saveRecipient(c.who, body),
    alert_recipient_remove: (c, body) => alerts.removeRecipient(c.who, body),
    alert_delivery_save: (c, body) => alerts.saveDelivery(c.who, body),
    alert_test: (c, body) => alerts.sendTest(c.who, body),
    alert_telegram: (c, body) => alerts.telegramLook(body),
    alert_check: c => alerts.checkNow(c.who),
    ear_photo_add: (c, body) => ears.addPhoto(c.who, body),
    ear_photo_hide: (c, body) => ears.hidePhoto(c.who, body),
    ear_photo_side: (c, body) => ears.setPhotoSide(c.who, body),
    ear_photo_from_er: (c, body) => ears.photoFromEr(c.who, body),
    ear_er_look: (c, body) => ears.lookInEr(c.who, body),
    ear_sketch_save: (c, body) => ears.saveSketch(c.who, body),
    signins_online: () => signins.whoIsOnline(),
    signins_log: (c, body) => signins.history(body),
    signins_people: () => ({ data: signins.people() }),
    signins_end: (c, body) => signins.endOne(c.who, body),
    team_save: (c, body) => signins.saveTeam(c.who, body),
    team_remove: (c, body) => signins.removeTeam(c.who, body)
};

/**
 * A safe number of log lines to return.
 *
 * @param {*} asked What was asked for.
 * @returns {number} Between 1 and 5,000.
 */
function lineLimit(asked) {
    return Math.min(Math.max(Number(asked) || DEFAULT_LOG_LINES, 1), MAX_LOG_LINES);
}

/**
 * Carry out one request from a signed-in person.
 *
 * @param {string} action The action's name.
 * @param {Object} body What was sent.
 * @param {{user: string, name: string, tok: string, prof: (string|null), sid: string}} auth
 *     The person as server.js knows them.
 * @returns {Promise<{status: number, body: Object}>} The answer.
 */
async function api(action, body, auth) {
    if (!db()) {
        return answer(HTTP.UNAVAILABLE, {
            error: text.t('err.notOpen', { reason: state.startError || '' })
        });
    }
    const isRead = Object.prototype.hasOwnProperty.call(READ, action);
    const isWrite = Object.prototype.hasOwnProperty.call(WRITE, action);
    const isReview = Object.prototype.hasOwnProperty.call(REVIEW, action);
    if (!isRead && !isWrite && !isReview) {
        return answer(400, { error: text.t('err.unknownAction') });
    }
    const who = {
        user: auth.user,
        name: auth.name,
        tok: auth.tok,
        prof: auth.prof || null,
        account: auth.account || null,
        offline: auth.offline === true,
        local: auth.local === true
    };
    try {
        const me = await rights(auth.sid || auth.tok, who, action === 'me');
        if (!me.superuser && !me.viewRhino) {
            return answer(HTTP.FORBIDDEN, { error: text.t('err.mayNotView') });
        }
        if (me.offline && (isWrite || isReview || NEEDS_ER.indexOf(action) >= 0)) {
            return answer(HTTP.UNAVAILABLE, { error: text.t('err.offline'), offline: true });
        }
        if (isWrite && !me.superuser) {
            return answer(HTTP.FORBIDDEN, { error: text.t('err.superusersOnly') });
        }
        if (isReview && !me.reviewRhino) {
            return answer(HTTP.FORBIDDEN, { error: text.t('err.reviewersOnly') });
        }
        who.user = me.username || who.user;
        who.name = me.name || who.name;
        const handler = READ[action] || REVIEW[action] || WRITE[action];
        const out = await handler({ who, me }, body || {});
        if (isRead && action !== 'sync' && !me.offline) {
            sightings.maybeSync(who);
        }
        if (isWrite || isReview) {
            alerts.soon();
        }
        const warnings = (out.warnings || []).filter(Boolean);
        return answer(
            HTTP.OK,
            Object.assign({ ok: true, action, version: MANAGER_VERSION }, out, { warnings })
        );
    } catch (err) {
        return failure(action, err);
    }
}

/**
 * Build an answer.
 *
 * @param {number} status HTTP status.
 * @param {Object} body Answer body; `ok` is false unless given.
 * @returns {{status: number, body: Object}} The answer.
 */
function answer(status, body) {
    return { status, body: Object.assign({ ok: false }, body) };
}

/**
 * Turn an error into an answer. Refusals and ER errors are shown as they are; anything else
 * is logged and the person sees a general message.
 *
 * @param {string} action The action's name.
 * @param {Error} err What went wrong.
 * @returns {{status: number, body: Object}} The answer.
 */
function failure(action, err) {
    if (err instanceof Refuse) {
        return answer(err.status, { action, error: err.message });
    }
    if (err instanceof ERError) {
        const signin = err.status === HTTP.UNAUTHORISED;
        const status =
            [HTTP.UNAUTHORISED, HTTP.FORBIDDEN].indexOf(err.status) >= 0
                ? err.status
                : HTTP.BAD_GATEWAY;
        return answer(status, { action, error: err.message, signin: signin || undefined });
    }
    log().error('error in ' + action, err);
    return answer(HTTP.ERROR, { action, error: text.t('err.general') });
}

/**
 * Forget a signed-out session's rights.
 *
 * @param {string} sid The session.
 * @returns {void}
 */
function forget(sid) {
    rightsCache.delete(sid);
}

/* ---------- the reserve boundary ---------- */

/**
 * Read a new boundary from uploaded files. Without `save`, only shows what was read; with
 * `save`, keeps it, uses it for every sighting fetched from then on, and logs the change.
 *
 * @param {Object} who The signed-in person.
 * @param {{files: Array<{name: string, data: string}>, save: (boolean|undefined)}} body Files.
 * @returns {{data: Object}} The boundary read.
 */
function setBoundary(who, body) {
    let boundary;
    try {
        boundary = readBoundary(body.files);
    } catch (err) {
        if (err instanceof BoundaryError) {
            throw new Refuse(err.message);
        }
        throw err;
    }
    if (body.save === true) {
        const before = state.boundary
            ? { source: state.boundary.source, hectares: state.boundary.hectares }
            : null;
        saveBoundary(state.dataDir, boundary);
        db().tx(() => {
            db().audit({
                who,
                action: 'set reserve boundary',
                before,
                after: { source: boundary.source, hectares: boundary.hectares }
            });
        });
    }
    return { data: boundary };
}

/* ---------- backups ---------- */

/**
 * Write an encrypted copy to the backup folder now.
 *
 * @param {Object|null} who The person who asked, or null for the nightly copy.
 * @returns {string} The file name.
 */
function backupNow(who) {
    const folder = cfg('RHINO_BACKUP_FOLDER');
    need(folder, 'err.noBackupFolderSet');
    const name = db().backup(folder, cfg('RHINO_BACKUP_KEEP'));
    // the ear photos go beside the copy; each photo file is written once and never changed
    const photos = ears.backupPhotos(folder);
    db().tx(() => {
        db().setMeta('last_backup', nowText() + ' ' + name);
        if (who) {
            db().audit({ who, action: 'backup', after: { file: name, photos } });
        }
    });
    return name;
}

/**
 * Make the nightly copy once a day, after RHINO_BACKUP_HOUR at the reserve.
 *
 * @returns {void}
 */
function nightly() {
    if (!db() || !cfg('RHINO_BACKUP_FOLDER')) {
        return;
    }
    const offsetMs = Number(cfg('TZ_OFFSET_HOURS')) * 3600000;
    const hour = new Date(Date.now() + offsetMs).getUTCHours();
    const last = (db().meta('last_backup') || '').slice(0, 24);
    const lastDay = last ? new Date(Date.parse(last) + offsetMs).toISOString().slice(0, 10) : '';
    if (hour < Number(cfg('RHINO_BACKUP_HOUR')) || lastDay === today()) {
        return;
    }
    try {
        log().info('nightly copy written', backupNow(null));
    } catch (err) {
        log().error('nightly copy failed', err.message);
    }
}

/* ---------- opening and closing ---------- */

/**
 * Make sure only one program has the register open.
 *
 * @param {string} dir The data folder.
 * @returns {string} The lock file.
 * @throws {Error} When another running program holds the lock.
 */
function takeLock(dir) {
    const file = path.join(dir, 'rhino.lock');
    try {
        const fd = fs.openSync(file, 'wx');
        fs.writeSync(fd, String(process.pid));
        fs.closeSync(fd);
        return file;
    } catch {
        const pid = Number(fs.readFileSync(file, 'utf8'));
        if (pid !== process.pid && processIsRunning(pid)) {
            throw new Error(text.t('err.alreadyOpen', { pid }));
        }
        // the lock was left by a program that has stopped: take it over
        fs.writeFileSync(file, String(process.pid));
        return file;
    }
}

/**
 * True when a process is running.
 *
 * @param {number} pid Process number.
 * @returns {boolean} True when running.
 */
function processIsRunning(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/**
 * Release the lock.
 *
 * @param {string|null} file The lock file.
 * @returns {void}
 */
function releaseLock(file) {
    if (file && fs.existsSync(file)) {
        fs.unlinkSync(file);
    }
}

/**
 * Open the register and start the nightly timer.
 *
 * @param {Object} ctx Start options.
 * @param {string} ctx.dataDir The data folder.
 * @param {Object} ctx.settings Settings from data/settings.json.
 * @param {Object} ctx.log Logger.
 * @param {boolean} [ctx.allowHttp] Allow plain http to ER (tests only).
 * @returns {{ok: boolean, error: (string|null)}} Whether the register opened.
 */
function start(ctx) {
    state.dataDir = ctx.dataDir;
    state.settings = ctx.settings || {};
    state.log = ctx.log;
    state.allowHttp = ctx.allowHttp === true;
    state.fetchImpl = ctx.fetchImpl || null;
    state.startError = null;
    text.load(cfg('LANGUAGE'));
    setOffset(cfg('TZ_OFFSET_HOURS'));
    try {
        lockFile = takeLock(ctx.dataDir);
        state.db = new RhinoDB({ dataDir: ctx.dataDir, log: ctx.log }).open();
        loadBoundary();
        const reformed = codes.toErForm();
        if (reformed.changed > 0 || reformed.left.length > 0) {
            log().info('IDs brought to the form EarthRanger takes', reformed);
        }
        if (db().meta(PICTURES_KEY) !== '1') {
            // reports fetched before pictures were noted are read once more, for their pictures
            db().tx(() => {
                db().setMeta(codes.RECHECK_KEY, '1');
                db().setMeta(PICTURES_KEY, '1');
            });
        }
        sightings.onSynced(() => alerts.soon());
        places.prepare();
        // sign-ins kept by the last stop carry on (read once, then the file is gone)
        const kept = db().takeBeside(SESSIONS_FILE);
        state.keptSessions = kept && Array.isArray(kept.sessions) ? kept.sessions : [];
        signins.closeLeftOpen(
            state.keptSessions.map(k => (k.online ? k.online.logId : null)).filter(Boolean)
        );
        timers.push(setInterval(nightly, NIGHTLY_CHECK_MS));
        timers.push(setTimeout(nightly, FIRST_CHECK_MS));
        timers.push(setInterval(alerts.soon, ALERT_CHECK_MS));
        timers.push(setTimeout(alerts.soon, FIRST_CHECK_MS));
        timers.forEach(timer => timer.unref());
        const alive = db().get("SELECT COUNT(*) AS n FROM rhino WHERE status = 'alive'").n;
        log().info('register open', {
            alive,
            version: MANAGER_VERSION,
            logChecksOut: db().chainOk
        });
    } catch (err) {
        state.startError = err.message;
        state.db = null;
        releaseLock(lockFile);
        lockFile = null;
        log().error('could not open the register', err.message);
    }
    return { ok: state.db !== null, error: state.startError };
}

/**
 * Save and close the register.
 *
 * @param {Array<{sid: string, session: Object}>} [sessions] Sign-ins to keep for the next
 *     start, encrypted beside the register.
 * @returns {void}
 */
function stop(sessions) {
    timers.forEach(timer => clearInterval(timer));
    timers = [];
    if (db()) {
        try {
            if (sessions && sessions.length) {
                db().keepBeside(SESSIONS_FILE, {
                    sessions: sessions.map(k =>
                        Object.assign({ online: signins.onlineEntry(k.sid) }, k)
                    )
                });
            }
        } catch (err) {
            log().warn('sign-ins not kept for the next start', err.message);
        }
        try {
            db().save();
        } catch (err) {
            log().error('saving on stop failed', err.message);
        }
        db().close();
        state.db = null;
    }
    releaseLock(lockFile);
    lockFile = null;
}

/**
 * The sign-ins kept by the last stop, once: the server takes them back at start.
 *
 * @returns {Array<{sid: string, session: Object, online: (Object|null)}>} The sign-ins.
 */
function keptSessions() {
    const kept = state.keptSessions || [];
    state.keptSessions = [];
    kept.forEach(k => {
        if (k.online) {
            signins.resumed(k.online);
        }
    });
    return kept;
}

module.exports = {
    start,
    stop,
    keptSessions,
    api,
    forget,
    takeLock,
    releaseLock,
    MANAGER_VERSION,
    DEFAULTS
};
