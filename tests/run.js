'use strict';
/**
 * Full test of Rhino Manager against the pretend EarthRanger.
 *
 * Starts the pretend EarthRanger and Rhino Manager in a temporary folder, optionally loads a
 * seed, and checks rights, changes, the ER dropdown, sightings, the gateway token route,
 * the change log, encryption, backup and restore. Nothing outside the temporary folder is
 * touched, and the folder is removed at the end.
 *
 * Usage: node tests/run.js [seed file]
 *
 * @module run
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const notchPatterns = require('../app/notch.js');
const newChecks = require('./new-checks.js');

const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rhino-manager-test-'));
const DATA = path.join(TMP, 'data');
const BACKUPS = path.join(TMP, 'backup');
const ER_PORT = 9911;
const RM_PORT = 8799;
const SETUP_PORT = 8797;
const UPDATE_PORT = 8796;
/** A notch number used by the tests; the seed's rhinos never have it. */
const TEST_NOTCH = '9901';
const ER_URL = 'http://127.0.0.1:' + ER_PORT;
const RM_URL = 'http://127.0.0.1:' + RM_PORT;
const START_WAIT_MS = 900;
/** Bad-report tests are dated two days back, clear of the other tests' sightings. */
const INTAKE_BASE = Date.now() - 2 * 24 * 60 * 60 * 1000;
const ENV = Object.assign({}, process.env, {
    RHINO_DATA: DATA,
    RHINO_ALLOW_HTTP: '1',
    RHINO_TEST_META_URL: 'http://127.0.0.1:' + 9911,
    RHINO_TEST_GRAPH_URL: 'http://127.0.0.1:' + 9911,
    RHINO_TEST_LOGIN_URL: 'http://127.0.0.1:' + 9911,
    RHINO_TEST_TELEGRAM_URL: 'http://127.0.0.1:' + 9911,
    RHINO_TAILSCALE_BIN: path.join(__dirname, 'fake-tailscale.js'),
    FAKE_TS_STATE: path.join(DATA, '..', 'fake-tailscale.json')
});
const SETTINGS = {
    PORT: RM_PORT,
    ER_BASE_URL: ER_URL,
    RESERVE_NAME: 'Test Reserve',
    RESERVE_BOUNDS: [-22.7, -22.2, 28.2, 28.8],
    RHINO_BACKUP_FOLDER: BACKUPS,
    RHINO_SYNC_MINUTES: 999,
    UPDATE_URL: ''
};

const results = { pass: 0, fail: 0 };

/**
 * Record one check.
 *
 * @param {string} name What is checked.
 * @param {boolean} ok True when it passed.
 * @param {*} [detail] Shown when it failed.
 * @returns {void}
 */
function check(name, ok, detail) {
    if (ok) {
        results.pass += 1;
        process.stdout.write('  ok    ' + name + '\n');
        return;
    }
    results.fail += 1;
    const extra = detail === undefined ? '' : '  ' + JSON.stringify(detail).slice(0, 300);
    process.stdout.write('  FAIL  ' + name + extra + '\n');
}

/**
 * Wait.
 *
 * @param {number} ms Milliseconds.
 * @returns {Promise<void>} Resolves after the wait.
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * POST to Rhino Manager.
 *
 * @param {string} route Path.
 * @param {Object} [body] JSON.
 * @param {Object} [headers] Extra headers.
 * @returns {Promise<{status: number, j: Object}>} Status and parsed answer.
 */
async function post(route, body, headers) {
    const res = await fetch(RM_URL + route, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
        body: JSON.stringify(body || {})
    });
    return { status: res.status, j: await res.json() };
}

/**
 * Sign in and get a function that calls actions as that person.
 *
 * @param {string} user Username at the pretend EarthRanger.
 * @returns {Promise<function(string, Object): Promise<Object>>} The caller.
 */
async function signInAs(user) {
    const signin = await post('/api/signin', { username: user, password: 'pw' });
    const sid = signin.j.session;
    return (action, body) => post('/api/' + action, body, { 'X-Session': sid });
}

/**
 * Read the pretend EarthRanger's record of calls and its dropdown.
 *
 * @returns {Promise<{log: string[], choices: Object[]}>} The record.
 */
async function erRecord() {
    return (await fetch(ER_URL + '/test/log')).json();
}

/**
 * Add a report to the pretend EarthRanger.
 *
 * @param {Object} event The report.
 * @returns {Promise<void>} Done.
 */
async function addEvent(event) {
    await fetch(ER_URL + '/test/add_event', { method: 'POST', body: JSON.stringify(event) });
}

/**
 * A test file as the pages upload it: its name and its contents in base64.
 *
 * @param {string} name File name in tests/fixtures.
 * @returns {{name: string, data: string}} The upload.
 */
function fixture(name) {
    return {
        name,
        data: fs.readFileSync(path.join(__dirname, 'fixtures', name)).toString('base64')
    };
}

/**
 * Checks of the reserve boundary: reading the three kinds of file, saving it, and sightings
 * outside it (here: inside the hole of the test shape) going to review.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testBoundary(people) {
    const names = ['test-reserve-utm35s.zip', 'test-reserve.kmz', 'test-reserve.kml'];
    for (const name of names) {
        const read = await people.jan('boundary', { files: [fixture(name)] });
        const ok = read.j.ok && read.j.data.points === 11 && read.j.data.bbox[1] === -22.7;
        check('boundary read from ' + name, ok, read.j);
    }
    const utm = (await people.jan('boundary', { files: [fixture('test-reserve-utm35s.zip')] })).j
        .data;
    const kml = (await people.jan('boundary', { files: [fixture('test-reserve.kml')] })).j.data;
    const sameCorner = Math.abs(utm.rings[0][2][0] - kml.rings[0][2][0]) < 1e-6;
    check('UTM 35S shapefile converts to the same place as the KML', sameCorner, [
        utm.rings[0][2],
        kml.rings[0][2]
    ]);
    const viewer = await people.sam('boundary', {
        files: [fixture('test-reserve.kml')],
        save: true
    });
    check('viewer may not set the boundary', viewer.status === 403);
    const bad = await people.jan('boundary', { files: [{ name: 'x.txt', data: 'aGVsbG8=' }] });
    check(
        'a file that is not a boundary is refused with a reason',
        !bad.j.ok && bad.j.error.length > 10
    );
    const saved = await people.jan('boundary', {
        files: [fixture('test-reserve.kmz')],
        save: true
    });
    check('boundary saved', saved.j.ok && fs.existsSync(path.join(DATA, 'boundary.json')));
    await addEvent({
        id: 'ev-3',
        serial_number: 999003,
        time: new Date().toISOString(),
        event_type: 'rhino_sighting',
        location: { latitude: -22.35, longitude: 28.35 },
        event_details: { Rhino_Details: [{ Line_2_Ear_Notch_Number: TEST_NOTCH }] },
        reported_by: { name: 'Tester' }
    });
    await people.jan('sync');
    const review = (await people.jan('review')).j.data;
    check(
        'sighting inside the hole of the boundary goes to review',
        review.some(x => x.er_serial === 999003)
    );
}

/**
 * Checks of the search that need no particular reserve's data: a rhino added in the tests
 * (Testcalf) found by name, misspelt, and by its calf code written differently.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSearch(people) {
    const find = async (q, who) => (await (who || people.jan)('search', { q })).j.data;
    const names = r => r.rhinos.map(x => x.name);
    const calf = (await find('testcalf')).rhinos[0];
    check('search by name', calf && calf.name === 'Testcalf');
    check('search forgives a misspelt name', names(await find('Testcolf'))[0] === 'Testcalf');
    const calfCode = (await people.jan('codes')).j.data.find(c => c.name === 'Testcalf').code;
    const byCode = await find(calfCode.replace(/-/g, ''));
    check(
        'search by an old code written differently',
        names(byCode)[0] === 'Testcalf' && byCode.rhinos[0].why === 'oldCode'
    );
    check('search understands "dead"', names(await find('dead')).indexOf('Testcalf') >= 0);
    check('search of the change log for superusers', (await find('testing')).log.length > 0);
    check(
        "no change log in a viewer's search",
        (await find('testing', people.sam)).log.length === 0
    );
}

/**
 * Run a command of app/cli.js.
 *
 * @param {string[]} args Arguments.
 * @returns {string} What it printed.
 */
function cli(args) {
    return execFileSync(process.execPath, [path.join(ROOT, 'app', 'cli.js')].concat(args), {
        env: ENV
    }).toString();
}

/**
 * Checks of the pages, sign-in and rights.
 *
 * @param {Object} people Callers: jan (superuser) and sam (viewer).
 * @param {boolean} seeded True when a reserve's own seed was loaded.
 * @returns {Promise<void>} Done.
 */
async function testRights(people, seeded) {
    let res = await fetch(RM_URL + '/');
    check(
        'page served with a content security policy',
        res.status === 200 && Boolean(res.headers.get('content-security-policy'))
    );
    res = await fetch(RM_URL + '/../data/rhino.key');
    check('no escape from the public folder', res.status === 404);
    const words = await (await fetch(RM_URL + '/api/text')).json();
    check(
        'page words served from the language file',
        words.ok && words.text['nav.overview'] === 'Overview'
    );
    check(
        'wrong password refused',
        (await post('/api/signin', { username: 'jan', password: 'x' })).status === 401
    );
    check('no session refused', (await post('/api/summary')).status === 401);
    const joe = await post('/api/signin', { username: 'joe', password: 'pw' });
    check('account without rhino rights refused at sign-in', joe.status === 403, joe);
    const summary = await people.jan('summary');
    check('superuser reads the summary', summary.j.ok, summary.j);
    if (seeded) {
        check(
            '35 alive after the seed',
            summary.j.data.population === 35,
            summary.j.data.population
        );
    }
    check('viewer reads the list', (await people.sam('list')).j.ok);
    check('viewer may not add', (await people.sam('add', { name: 'X' })).status === 403);
    check('viewer may not read the change log', (await people.sam('audit')).status === 403);
}

/**
 * Checks of changes to the register and the ER dropdown.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testChanges(people) {
    const jan = people.jan;
    // a cow of the tests' own, so they do not depend on any reserve's data
    const cow = await jan('add', {
        name: 'Testcow',
        sex: 'F',
        dob: '2010-01-01',
        notch: TEST_NOTCH,
        origin: 'introduced'
    });
    check('superuser adds an adult with a notch', cow.j.ok, cow.j);
    const mother = cow.j.data;
    const added = await jan('add', {
        name: 'Testcalf',
        sex: 'F',
        dob: '2026-11-20',
        mother_id: mother.id,
        origin: 'born'
    });
    check('superuser adds a calf', added.j.ok, added.j);
    const calfId = added.j.data.id;
    const second = await jan('add', {
        name: 'Clashcalf',
        sex: 'U',
        dob: '2026-10-01',
        mother_id: mother.id
    });
    check(
        'second calf the same year refused with a clear reason',
        !second.j.ok && /already belongs to/.test(second.j.error),
        second.j
    );
    const calf = (await jan('rhino', { id: calfId })).j.data;
    check('calf code made from the mother', calf.code === mother.code + 'C2026', calf.code);
    check('duplicate name refused', !(await jan('add', { name: 'testcalf', sex: 'M' })).j.ok);
    check(
        'update with a reason',
        (await jan('update', { id: calfId, fields: { notes: 'test note' }, reason: 'testing' })).j
            .ok
    );
    const early = await jan('notch', { rhino_id: calfId, date: '2026-12-01', notch: '999X' });
    check('notching a class A calf without a reason refused', !early.j.ok);
    await testErList(jan, mother);
    const died = await jan('mortality', {
        rhino_id: calfId,
        date_of_death: '2026-12-02',
        cause_category: 'natural'
    });
    check('mortality recorded', died.j.ok, died.j);
    const active = (await erRecord()).choices.filter(c => c.is_active).map(c => c.value);
    check(
        'dead calf switched off in ER',
        active.indexOf(mother.code + 'C2026') < 0,
        died.j.warnings
    );
    const wrong = await jan('delete', {
        entity: 'rhino',
        id: calfId,
        reason: 'x',
        confirm: 'wrong'
    });
    check('delete needs the record number to confirm', !wrong.j.ok);
    return calfId;
}

/**
 * Checks of the ER dropdown plan.
 *
 * @param {Function} jan The superuser caller.
 * @param {Object} mother The calf's mother.
 * @returns {Promise<void>} Done.
 */
async function testErList(jan, mother) {
    const plan = await jan('er_list', {});
    check('ER list plan made', plan.j.ok && plan.j.data.changes.length > 0, plan.j);
    const writes = (await erRecord()).log.filter(line =>
        /^(POST|PATCH) \/api\/v1.0\/choices/.test(line)
    );
    check('nothing written to ER by the plan', writes.length === 0);
    check('wrong confirmation refused', !(await jan('er_list', { confirm: 'nope' })).j.ok);
    const applied = await jan('er_list', { confirm: plan.j.data.confirm });
    check('ER list applied', applied.j.ok && applied.j.data.failed.length === 0, applied.j);
    const active = (await erRecord()).choices.filter(c => c.is_active).map(c => c.value);
    check('ER list set up although the dropdown did not exist in ER yet', active.length > 0);
    check('new calf code in ER without its hyphens', active.indexOf(mother.code + 'C2026') >= 0);
    check(
        'every value sent to ER holds letters, digits and underscores only',
        active.every(value => /^[0-9A-Za-z_]+$/.test(value)),
        active
    );
    const codes = require('../app/codes.js');
    check('a calf code as ER takes it', codes.erValue('133-C-2026') === '133C2026');
    check('a notch number is unchanged for ER', codes.erValue('237') === '237');
    check('a value with a hyphen is not an ER value', !codes.isErValue('133-C-2026'));
    check(
        'no dead rhino code in ER',
        active.indexOf('178') < 0 && active.indexOf('373') < 0,
        active
    );
    check('plan empty afterwards', (await jan('er_list', {})).j.data.changes.length === 0);
}

/**
 * Checks of fetching sightings and the gateway token route.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSightings(people) {
    const now = new Date().toISOString();
    await addEvent({
        id: 'ev-1',
        serial_number: 999001,
        time: now,
        event_type: 'rhino_sighting',
        location: { latitude: -22.43, longitude: 28.47 },
        event_details: {
            Rhino_Details: [{ Line_2_Ear_Notch_Number: TEST_NOTCH, Line_3_Condition: 'four' }]
        },
        reported_by: { name: 'Tester' }
    });
    await addEvent({
        id: 'ev-2',
        serial_number: 999002,
        time: now,
        event_type: 'rhino_sighting',
        location: { latitude: -25.0, longitude: 28.47 },
        event_details: { Rhino_Details: [{ Line_2_Ear_Notch_Number: 'NOPE' }] },
        reported_by: { name: 'Tester' }
    });
    const synced = await people.sam('sync');
    check('viewer may fetch sightings', synced.j.ok && synced.j.data.events === 2, synced.j);
    const latest = (await people.jan('sightings', { limit: 5 })).j.data;
    check(
        'new sighting stored',
        latest.some(s => s.er_serial === 999001)
    );
    const review = (await people.jan('review')).j.data;
    check(
        'bad sighting goes to review',
        review.some(x => x.er_serial === 999002)
    );
    await people.jan('sync');
    const all = (await people.jan('sightings', { limit: 5000 })).j.data;
    check('fetching twice does not double', all.filter(s => s.er_serial === 999001).length === 1);

    const token = await (
        await fetch(ER_URL + '/oauth2/token/', { method: 'POST', body: 'username=sam&password=pw' })
    ).json();
    let res = await post('/api/summary', {}, { Authorization: 'Bearer ' + token.access_token });
    check('gateway token reads', res.j.ok, res.j);
    res = await post('/api/add', { name: 'Y' }, { Authorization: 'Bearer ' + token.access_token });
    check('gateway token of a viewer may not change', res.status === 403);
    res = await post('/api/summary', {}, { Authorization: 'Bearer junk' });
    check('bad gateway token refused', res.status === 401);
}

/**
 * A sighting report of the test rhino for the pretend EarthRanger.
 *
 * @param {number} serial ER number.
 * @param {Object} how { minutes (after the base time), lat, lon, code }.
 * @returns {Object} The report.
 */
function sightingReport(serial, how) {
    const MS_PER_MINUTE = 60000;
    const code = how.code === undefined ? TEST_NOTCH : how.code;
    return {
        id: 'ev-' + serial,
        serial_number: serial,
        time: new Date(INTAKE_BASE + how.minutes * MS_PER_MINUTE).toISOString(),
        event_type: 'rhino_sighting',
        location: how.lat ? { latitude: how.lat, longitude: how.lon } : null,
        event_details: {
            Rhino_Details: code ? [{ Line_2_Ear_Notch_Number: code }] : []
        },
        reported_by: { name: 'Tester' },
        updates: [
            {
                type: 'add_event',
                time: new Date(INTAKE_BASE + how.minutes * MS_PER_MINUTE).toISOString(),
                user: { username: 'kim', first_name: 'Kim', last_name: 'Capturer' }
            }
        ].concat(how.updates || [])
    };
}

/**
 * Checks of the report quality record: every report's faults are kept against the person
 * who created it in EarthRanger, also after the report is corrected.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testQuality(people) {
    const { jan, sam } = people;
    check('viewer may not read report quality', (await sam('quality')).status === 403);
    let kim = (await jan('quality')).j.data.people.find(p => p.created_by === 'kim');
    check('reports counted against their creator', kim && kim.reports === 6, kim);
    check('two reports with a fault of capture', kim && kim.faulty === 2 && kim.open === 2, kim);
    check('score is the share without a fault', kim && kim.score === 67, kim);
    check('unknown notch number listed, not counted', kim && kim.kinds.code === 1, kim);
    const fixed = {
        type: 'update_event',
        time: new Date().toISOString(),
        user: { username: 'jan', first_name: 'Jan', last_name: 'Tester' }
    };
    await addEvent(
        Object.assign(
            sightingReport(999105, { minutes: 700, lat: -22.47, lon: 28.5, updates: [fixed] }),
            { updated_at: 'later' }
        )
    );
    await jan('sync');
    kim = (await jan('quality')).j.data.people.find(p => p.created_by === 'kim');
    check('a corrected report stays on record', kim.faulty === 2 && kim.corrected === 1, kim);
    const issues = (await jan('quality_issues', { created_by: 'kim' })).j.data;
    const line = issues.find(x => x.er_serial === 999105);
    check('who corrected it is kept', line && line.corrected_by === 'Jan Tester', line);
    const review = (await jan('review')).j.data.find(x => x.er_serial === 999104);
    check('held report shows who created it', review && review.created_by === 'Kim Capturer');
    const noted = await jan('quality_take_up', { er_serial: 999104, note: 'Spoken to Kim' });
    check('fault noted as taken up', noted.j.ok && noted.j.data.taken_up_by, noted.j);
    await addEvent(sightingReport(999120, { minutes: 900, lat: 0, lon: 0 }));
    await jan('sync');
    const zero = (await jan('review')).j.data.find(x => x.er_serial === 999120);
    check('a position of 0, 0 is held as no GPS fix', zero && /position/.test(zero.kinds), zero);
    check(
        'viewer may not note an export',
        (await sam('export_note', { title: 'x' })).status === 403
    );
    await jan('export_note', { title: 'Animals', rows: 12 });
    const log = (await jan('audit', { limit: 5 })).j.data.lines;
    check(
        'a downloaded list is written to the change log',
        log.some(x => x.action === 'list exported' && /Animals/.test(x.after_json || '')),
        log.map(x => x.action)
    );
}

/**
 * Checks of an account several people share: the person's own PIN is asked for, the session
 * stands in that person's name, and the right to review reports comes from EarthRanger.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSharedAccount(people) {
    const first = await post('/api/signin', { username: 'ops', password: 'pw' });
    check(
        'shared account gets no session before the PIN',
        first.j.ok && first.j.choose === true && !first.j.session,
        first.j
    );
    const names = (first.j.profiles || []).map(p => p.name);
    check('the profiles are offered by name, never with a PIN', names.indexOf('Thabo Tau') >= 0);
    check('no PIN leaves the program', JSON.stringify(first.j).indexOf('2468') < 0);
    const pending = first.j.pending;
    const wrong = await post('/api/signin_pin', { pending, profile: 'p-thabo', pin: '0000' });
    check('wrong PIN refused', wrong.status === 401 && !wrong.j.session, wrong.j);
    const right = await post('/api/signin_pin', { pending, profile: 'p-thabo', pin: '2468' });
    check('right PIN signs in', right.j.ok && Boolean(right.j.session), right.j);
    const me = right.j.me || {};
    check('the session stands in the name of the person', me.user === 'ThaboT', me);
    check('the account is kept with it', me.account === 'ops', me);
    check('may review, is no superuser', me.can_review === true && me.superuser === false, me);
    const again = await post('/api/signin_pin', { pending, profile: 'p-thabo', pin: '2468' });
    check('a PIN step cannot be used twice', again.status === 401);
    const thabo = (action, body) => post('/api/' + action, body, { 'X-Session': right.j.session });
    const held = (await thabo('review')).j.data.find(x => x.er_serial === 999104);
    const aside = await thabo('review_resolve', {
        id: held && held.id,
        decision: 'ignore',
        reason: 'testing'
    });
    check('a person who may change rhino reports may review', aside.j.ok, aside.j);
    check('but may not change the register', (await thabo('add', { name: 'X' })).status === 403);
    check('and may check all again', (await thabo('sync', { full: true })).j.ok);
    const viewer = await people.sam('review_resolve', { id: 1, decision: 'ignore' });
    check('viewer may not review', viewer.status === 403, viewer.j);
    const log = (await people.jan('audit', { limit: 20 })).j.data.lines;
    check(
        'the change log names the person, not the account',
        log.some(x => x.user_name === 'ThaboT'),
        log.map(x => x.user_name)
    );
}

/**
 * Checks that bad reports are held back from the register, with the reason, and that a
 * report corrected in EarthRanger clears itself.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testIntake(people) {
    const held = async () => (await people.jan('review')).j.data;
    const stored = async () => (await people.jan('sightings', { limit: 5000 })).j.data;
    await addEvent(sightingReport(999101, { minutes: 0, lat: -22.45, lon: 28.5 }));
    await addEvent(sightingReport(999102, { minutes: 2, lat: -22.45, lon: 28.5 }));
    await addEvent(sightingReport(999103, { minutes: 30, lat: -22.3, lon: 28.75 }));
    await addEvent(sightingReport(999104, { minutes: 600, lat: -22.44, lon: 28.5, code: '' }));
    await addEvent(sightingReport(999105, { minutes: 700, code: TEST_NOTCH }));
    await addEvent(sightingReport(999106, { minutes: 800, lat: -22.46, lon: 28.5, code: 'XX1' }));
    const synced = await people.jan('sync');
    check('fetch with bad reports works', synced.j.ok, synced.j);
    const status = (await people.jan('sync_status')).j.data;
    check('progress ends at 100%', status.running === false && status.percent === 100, status);
    let review = await held();
    let sightings = await stored();
    const why = serial =>
        review
            .filter(x => x.er_serial === serial)
            .map(x => x.reason)
            .join(' ');
    const inRegister = serial => sightings.some(x => x.er_serial === serial);
    check('good report stored', inRegister(999101));
    check('same rhino, same place, two minutes on: held', !inRegister(999102) && why(999102));
    check('faster than a rhino can move: held', !inRegister(999103) && why(999103), why(999103));
    check('report without a rhino: held', !inRegister(999104) && why(999104));
    check('report without a position: held', !inRegister(999105) && why(999105));
    check('unknown code: held', !inRegister(999106) && why(999106));

    await addEvent(sightingReport(999106, { minutes: 800, lat: -22.46, lon: 28.5 }));
    await people.jan('sync');
    review = await held();
    sightings = await stored();
    check('corrected report leaves the review list', !why(999106), why(999106));
    check('corrected report is stored', inRegister(999106));
}

/**
 * Checks of the connection test, the settings and the register checks.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSettingsAndChecks(people) {
    let res = await people.sam('er_test');
    check(
        'connection test passes',
        res.j.ok && res.j.data.ok && res.j.data.checks.length >= 3,
        res.j
    );
    res = await people.sam('settings_get');
    check('viewer may not read the settings', res.status === 403);
    res = await people.jan('settings_get');
    check('superuser reads the settings', res.j.ok && res.j.data.values.RESERVE_NAME, res.j);
    res = await people.jan('er_forms');
    check(
        'forms listed for the settings page',
        res.j.ok && res.j.data.some(f => f.value === 'rhino_sighting'),
        res.j
    );
    res = await people.jan('settings_set', { values: { RHINO_MAX_KMH: 500 } });
    check('impossible setting refused', !res.j.ok, res.j);
    res = await people.jan('settings_set', { values: { RHINO_MAX_KMH: 10 } });
    const onDisk = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8'));
    check('setting saved', res.j.ok && onDisk.RHINO_MAX_KMH === 10, res.j);
    res = await people.sam('integrity');
    check('register checks answer', res.j.ok && Array.isArray(res.j.data), res.j);
}

/**
 * Checks of the spatial analyses: the arithmetic on shapes with known answers, and each
 * analysis through the program.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSpatial(people) {
    const spatial = require(path.join(ROOT, 'app', 'spatial.js'));
    const SIDE = 1000;
    const square = [
        { x: 0, y: 0 },
        { x: SIDE, y: 0 },
        { x: SIDE, y: SIDE },
        { x: 0, y: SIDE },
        { x: SIDE / 2, y: SIDE / 2 }
    ];
    const hull = spatial.convexHull(square);
    check('convex hull leaves out the inner point', hull.length === 4, hull);
    check('area of a 1 km square is 100 ha', spatial.polygonArea(hull) === SIDE * SIDE);
    // sigma^2 = (var x + var y) / 2; for these five points var x = var y = 250000 (n - 1)
    const h = spatial.referenceBandwidth(square);
    const expected = Math.sqrt(250000) * Math.pow(5, -1 / 6);
    check('reference bandwidth follows Worton (1989)', Math.abs(h - expected) < 1e-6, h);
    const grid = spatial.gridAround(square, 3 * h);
    const ud = spatial.kernelDensity(square, h, grid);
    const total = ud.reduce((sum, v) => sum + v, 0);
    check('utilisation distribution sums to 1', Math.abs(total - 1) < 1e-9, total);
    const core = spatial.isopleth(ud, 0.5);
    const range = spatial.isopleth(ud, 0.95);
    check('the 50% core is smaller than the 95% range', core.cells < range.cells);

    for (const mode of ['points', 'heat', 'range', 'association', 'use']) {
        const res = await people.sam('spatial', { mode });
        check('map analysis "' + mode + '" answers', res.j.ok && res.j.data.mode === mode, res.j);
    }
    const res = await people.sam('spatial', { mode: 'range', from: 'yesterday' });
    check('map analysis refuses a bad date', !res.j.ok);
}

/**
 * Checks of deciding many review lines at once, and of the Help page's contents.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testBulkAndHelp(people) {
    const open = async () => (await people.jan('review')).j.data;
    const before = await open();
    const ids = before.slice(0, 3).map(x => x.id);
    check('there are held reports to decide', ids.length === 3, before.length);
    let res = await people.sam('review_resolve_many', { ids, decision: 'ignore', note: 'x' });
    check('viewer may not decide in bulk', res.status === 403);
    res = await people.jan('review_resolve_many', { ids, decision: 'ignore' });
    check('bulk decision needs a reason', !res.j.ok, res.j);
    res = await people.jan('review_resolve_many', { ids, decision: 'ignore', note: 'test data' });
    check('bulk decision made', res.j.ok && res.j.data.done === 3, res.j);
    const after = await open();
    check(
        'decided lines leave the list',
        after.length === before.length - 3 && !after.some(x => ids.indexOf(x.id) >= 0)
    );
    res = await people.jan('review_resolve_many', { ids, decision: 'ignore', note: 'again' });
    check('lines already decided are skipped', res.j.ok && res.j.data.skipped === 3, res.j);
    const audit = (await people.jan('audit', { limit: 10 })).j.data;
    check(
        'each bulk decision is in the change log',
        JSON.stringify(audit).split('review sighting: ignore').length > 3
    );

    res = await people.sam('release_notes');
    const notes = res.j.data;
    check(
        'release notes start with the running version',
        res.j.ok && notes.releases[0].version === notes.version && notes.releases[0].lines.length,
        notes && notes.version
    );
    res = await people.sam('manual', { name: 'user' });
    check('user manual served', res.j.ok && /^# Rhino Manager/.test(res.j.data.markdown));
    res = await people.sam('manual', { name: 'programmer' });
    check('programmer manual served', res.j.ok && /release key/.test(res.j.data.markdown));
    res = await people.sam('manual', { name: '../package.json' });
    check('no other file served as a manual', !res.j.ok);
    res = await people.sam('update_check');
    check('viewer may not look for updates', res.status === 403);
    res = await people.jan('update_check');
    check('no update check without an address', !res.j.ok, res.j);
}

/**
 * Serve a folder over HTTP for a test.
 *
 * @param {string} folder The folder.
 * @param {number} port The port.
 * @returns {Promise<http.Server>} The running server.
 */
function serveFolder(folder, port) {
    const http = require('http');
    const server = http.createServer((req, res) => {
        const file = path.join(folder, path.basename(req.url));
        if (fs.existsSync(file)) {
            res.end(fs.readFileSync(file));
        } else {
            res.statusCode = 404;
            res.end();
        }
    });
    return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/**
 * Checks of releases and updates: a release is built and signed, an installed copy accepts
 * it, refuses a tampered or wrongly signed one, puts it in place and can go back.
 *
 * @returns {Promise<void>} Done.
 */
async function testUpdates() {
    const work = path.join(TMP, 'update');
    const out = path.join(work, 'release');
    const keyFile = path.join(work, 'release.key');
    const pubFile = path.join(work, 'release.pub');
    fs.mkdirSync(work, { recursive: true });
    const pair = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(keyFile, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    fs.writeFileSync(pubFile, pair.publicKey.export({ type: 'spki', format: 'pem' }));
    // a stand-in for the official Node.js zip for Windows
    const { writeZip } = require(path.join(ROOT, 'app', 'zip.js'));
    const nodeZip = path.join(work, 'node-v26.0.0-win-x64.zip');
    fs.writeFileSync(
        nodeZip,
        writeZip([
            { name: 'node-v26.0.0-win-x64/node.exe', data: Buffer.from('MZ stand-in') },
            { name: 'node-v26.0.0-win-x64/LICENSE', data: Buffer.from('Node.js licence') },
            { name: 'node-v26.0.0-win-x64/npm', data: Buffer.from('not wanted') }
        ])
    );
    const made = require(path.join(ROOT, 'tools', 'make-release.js')).build({
        keyFile,
        out,
        nodeZip
    });
    const { readZip } = require(path.join(ROOT, 'app', 'boundary.js'));
    const full = readZip(fs.readFileSync(made.full.zip));
    check(
        'the package with Node.js holds the program, node.exe and its licence, nothing else',
        made.full.node === 'v26.0.0' &&
            full['RhinoManager/runtime/node.exe'].toString() === 'MZ stand-in' &&
            Boolean(full['RhinoManager/runtime/LICENSE']) &&
            Boolean(full['RhinoManager/app/server.js']) &&
            !Object.keys(full).some(n => n.endsWith('/npm')),
        Object.keys(full).filter(n => n.indexOf('runtime') >= 0)
    );
    const inZip = Object.keys(readZip(fs.readFileSync(made.zip)));
    check('release holds the program', inZip.indexOf('RhinoManager/app/server.js') >= 0);
    check(
        'release holds no data, seed, key or reserve checks',
        !inZip.some(n => /\/data\/|seed-|\.key$|reserve-checks|build_seed/.test(n)),
        inZip.filter(n => /\/data\/|seed-|\.key$|reserve-checks|build_seed/.test(n))
    );

    const { state } = require(path.join(ROOT, 'app', 'context.js'));
    const update = require(path.join(ROOT, 'app', 'update.js'));
    const applier = require(path.join(ROOT, 'app', 'apply-update.js'));
    const server = await serveFolder(out, UPDATE_PORT);
    const dataDir = path.join(work, 'data');
    fs.mkdirSync(dataDir);
    Object.assign(state, { dataDir, allowHttp: true, releaseKeyFile: pubFile });
    state.settings = { UPDATE_URL: 'http://127.0.0.1:' + UPDATE_PORT + '/release.json' };
    const refused = async job => {
        try {
            await job();
            return '';
        } catch (err) {
            return err.message;
        }
    };
    try {
        const OLD = '0.9.0';
        const found = await update.check(OLD);
        check('newer release found', found.newer && found.latest === made.version, found);
        check('same version is not newer', !(await update.check(made.version)).newer);
        check(
            'versions compare by number, not as text',
            update.compareVersions('1.10.0', '1.9.11') > 0 &&
                update.compareVersions('1.4.7.1', '1.4.7') > 0 &&
                update.compareVersions('1.4.8', '1.4.7.1') > 0
        );
        const staged = await update.stage(OLD, { user: 'jan' });
        const filesDir = applier.places(dataDir).files;
        check(
            'release downloaded, checked and unpacked',
            staged.version === made.version &&
                fs.existsSync(path.join(filesDir, 'app', 'server.js'))
        );

        const program = path.join(work, 'program');
        fs.mkdirSync(path.join(program, 'app'), { recursive: true });
        fs.mkdirSync(path.join(program, 'data'));
        fs.writeFileSync(path.join(program, 'app', 'old-file.js'), 'old');
        fs.writeFileSync(path.join(program, 'data', 'rhino.db'), 'register');
        fs.mkdirSync(path.join(program, 'runtime'));
        fs.writeFileSync(path.join(program, 'runtime', 'node.exe'), 'node in use');
        const applied = applier.applyStaged(dataDir, program);
        check(
            'update put in place',
            applied === made.version &&
                fs.existsSync(path.join(program, 'app', 'server.js')) &&
                !fs.existsSync(path.join(program, 'app', 'old-file.js'))
        );
        check(
            'update leaves the data folder alone',
            fs.readFileSync(path.join(program, 'data', 'rhino.db'), 'utf8') === 'register'
        );
        check(
            'update leaves the Node.js in the runtime folder alone',
            fs.readFileSync(path.join(program, 'runtime', 'node.exe'), 'utf8') === 'node in use'
        );
        check('nothing more to apply', applier.applyStaged(dataDir, program) === null);
        check(
            'earlier version put back',
            applier.rollBack(dataDir, program) &&
                fs.existsSync(path.join(program, 'app', 'old-file.js')) &&
                !fs.existsSync(path.join(program, 'app', 'server.js'))
        );

        const zip = fs.readFileSync(made.zip);
        zip[zip.length - 40] ^= 1;
        fs.writeFileSync(made.zip, zip);
        let why = await refused(() => update.stage(OLD, { user: 'jan' }));
        check('tampered download refused', /does not match/.test(why), why);
        const manifest = JSON.parse(fs.readFileSync(made.manifest, 'utf8'));
        manifest.version = '99.0.0';
        fs.writeFileSync(made.manifest, JSON.stringify(manifest));
        why = await refused(() => update.check(OLD));
        check('altered release description refused', /not signed/.test(why), why);
        const other = crypto.generateKeyPairSync('ed25519');
        fs.writeFileSync(pubFile, other.publicKey.export({ type: 'spki', format: 'pem' }));
        require(path.join(ROOT, 'tools', 'make-release.js')).build({ keyFile, out });
        why = await refused(() => update.check(OLD));
        check('release signed with another key refused', /not signed/.test(why), why);
    } finally {
        server.close();
        state.releaseKeyFile = null;
    }
}

/**
 * Checks of the invented demo data: it is made, and nothing in it is left unlinked that
 * should link.
 *
 * @returns {void}
 */
function testDemoData() {
    const folder = path.join(TMP, 'demo');
    const made = require(path.join(ROOT, 'tools', 'make-demo-data.js')).main('2026-06-01', folder);
    const seed = JSON.parse(fs.readFileSync(path.join(folder, 'demo-register.json'), 'utf8'));
    const codes = new Set(seed.codes.map(c => c.code));
    const sound = seed.events.filter(e => {
        const details = e.event_details.Rhino_Details;
        return details.length > 0 && details.every(d => codes.has(d.Line_2_Ear_Notch_Number));
    });
    check('demo data made', made.rhinos > 20 && made.reports > 1000, made);
    check(
        'most demo reports use codes of the demo register',
        sound.length > seed.events.length * 0.9
    );
    check('demo data has faulty reports to review', sound.length < seed.events.length);
    check('demo boundary made', fs.existsSync(path.join(folder, 'demo-boundary.kml')));
}

/**
 * Checks that a second fetch adds nothing, that observers are checked, that the notes
 * standard is read, and of the statistics.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testObserversAndStats(people) {
    let res = await people.jan('sync', { full: true });
    check(
        'a second fetch adds nothing and says so',
        res.j.ok && res.j.data.fresh === 0 && res.j.data.already > 0,
        res.j.data
    );
    const base = { minutes: -3000, lat: -22.47, lon: 28.52 };
    const nobody = sightingReport(999201, base);
    nobody.reported_by = null;
    const shared = sightingReport(999202, Object.assign({}, base, { minutes: -4500 }));
    shared.reported_by = { name: 'Shared Device' };
    const team = sightingReport(999203, Object.assign({}, base, { minutes: -6000 }));
    team.notes = [{ text: 'Cow resting.\nPresent: A. One; B. Two' }];
    await people.jan('settings_set', { values: { RHINO_ONBEHALF_ACCOUNTS: ['Shared Device'] } });
    await addEvent(nobody);
    await addEvent(shared);
    await addEvent(team);
    res = await people.jan('sync');
    check('new reports counted as new', res.j.ok && res.j.data.fresh === 1, res.j.data);
    const review = (await people.jan('review')).j.data;
    const why = serial =>
        review
            .filter(x => x.er_serial === serial)
            .map(x => x.reason)
            .join(' ');
    check('report with no observer held', /nobody is recorded/.test(why(999201)), why(999201));
    check('report in a shared name held', /captures for others/.test(why(999202)), why(999202));
    team.event_details.Rhino_Details[0].Line_3_Condition = 'three';
    await addEvent(team);
    res = await people.jan('sync');
    check('report corrected in EarthRanger is replaced', res.j.data.updated === 1, res.j.data);
    res = await people.sam('stats', {});
    const stats = res.j.data;
    const one = stats.observers.find(o => o.name === 'A. One');
    const tester = stats.observers.find(o => o.name === 'Tester');
    check('people named in the notes are counted as present', one && one.present === 1, one);
    check('observer statistics count accepted and held', tester && tester.reports > 0, tester);
    check(
        'held reports are counted by kind of fault',
        stats.held.some(h => h.kind === 'observer' && h.reports >= 2),
        stats.held
    );
    res = await people.sam('stats', { from: 'last week' });
    check('statistics refuse a bad date', !res.j.ok);
    res = await people.jan('me');
    check('light is green while EarthRanger answers', res.j.data.online === true, res.j.data);
    res = await people.sam('er_writes');
    check('the page can tell what would change in EarthRanger', res.j.ok && res.j.data.field);
}

/**
 * Checks of the standard sighting form: its definition, creating it beside the existing
 * forms without touching them, and reading reports captured on it.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testSightingForm(people) {
    let res = await people.sam('erform_plan', {});
    check('viewer may not plan the sighting form', res.status === 403);
    res = await people.jan('erform_plan', { category: 'monitoring', activity: false });
    const plan = res.j.data;
    const json = plan.definition.json;
    check('form plan answers', res.j.ok && plan.value === 'rm_rhino_sighting', res.j);
    check(
        'the rhino block repeats and picks the ID from the register list',
        json.properties.rhinos.type === 'array' &&
            /choices\.json\?field=ll_rhino_id$/.test(
                json.properties.rhinos.items.properties.rhino_id.anyOf[0].$ref
            )
    );
    check('a field left off is not in the definition', !json.properties.activity);
    check(
        'every field in the layout exists in the definition',
        Object.keys(plan.definition.ui.fields).every(name => {
            const parts = name.split('.');
            const top = json.properties[parts[0]];
            return parts.length === 1 ? Boolean(top) : Boolean(top.items.properties[parts[1]]);
        })
    );
    res = await people.jan('erform_create', { category: 'monitoring' });
    check('the form is not created without confirming', !res.j.ok, res.j);
    const before = (await erRecord()).log.length;
    res = await people.jan('erform_create', { category: 'nonsense', confirm: true });
    check('the form is not created without a category', !res.j.ok, res.j);
    res = await people.jan('erform_create', { category: 'monitoring', confirm: true });
    const record = await erRecord();
    const writes = record.log.slice(before).filter(line => /^(POST|PATCH|PUT|DELETE)/.test(line));
    check('form created', res.j.ok && res.j.data.choices_added === 29, res.j);
    check(
        'creating only adds: choices and one form, nothing changed or deleted',
        writes.every(line =>
            /^POST \/api\/(v1\.0\/choices|v2\.0\/activity\/eventtypes)\/$/.test(line)
        ),
        writes
    );
    res = await people.jan('erform_create', { category: 'monitoring', confirm: true });
    check('an existing form is never overwritten', !res.j.ok && /already exists/.test(res.j.error));
    res = await people.jan('erform_update_plan', { category: 'monitoring' });
    check(
        'the form may be updated while no report was made on it, and matches already',
        res.j.ok && res.j.data.blocks.length === 0 && res.j.data.same,
        res.j.data
    );
    const settings = (await people.jan('settings_get')).j.data.values;
    check(
        'the new form is read from now on',
        settings.RHINO_SIGHTING_TYPES.indexOf('rm_rhino_sighting') >= 0
    );
    await addEvent({
        id: 'ev-999301',
        serial_number: 999301,
        time: new Date(INTAKE_BASE - 9000 * 60000).toISOString(),
        event_type: 'rm_rhino_sighting',
        location: { latitude: -22.44, longitude: 28.51 },
        event_details: {
            sighting_type: 'visual',
            place: 'Test pan',
            rhinos: [{ rhino_id: TEST_NOTCH, body_condition: 'fourpointfive' }]
        },
        reported_by: { name: 'Tester' }
    });
    await people.jan('sync');
    const stored = (await people.jan('sightings', { limit: 5000 })).j.data;
    const mine = stored.find(x => x.er_serial === 999301);
    check(
        'a report on the new form is read into the register',
        mine && mine.location === 'Test pan',
        mine
    );
}

/**
 * Checks of showing Rhino Manager inside a dashboard: off unless a superuser lists the
 * dashboard's address, and then only for that address.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testEmbedding(people) {
    const policy = async () => (await fetch(RM_URL + '/')).headers.get('content-security-policy');
    check('no other site may frame the pages', /frame-ancestors 'self'$/.test(await policy()));
    let res = await people.jan('settings_set', {
        values: { EMBED_ORIGINS: ['javascript:alert(1)'] }
    });
    check('a made-up dashboard address is refused', !res.j.ok, res.j);
    res = await people.jan('settings_set', {
        values: { EMBED_ORIGINS: ['https://ops.example.net/dashboard/index.html'] }
    });
    check('dashboard address saved as its origin', res.j.ok, res.j);
    check(
        'only the listed dashboard may frame the pages',
        /frame-ancestors 'self' https:\/\/ops\.example\.net$/.test(await policy()),
        await policy()
    );
    const page = await (await fetch(RM_URL + '/app.js')).text();
    check('pages ask for their data by a relative address', page.indexOf("fetch('/api") < 0);
}

/**
 * A minimal .xlsx workbook with one sheet, or two, for the import test.
 *
 * @param {string[][]} rows Rows of cells; a cell starting with "=date:" holds an Excel date
 *     number shown as a date.
 * @param {string[][]} [register] Rows of a second sheet named Register; the first is then
 *     named Summary.
 * @returns {string} The workbook in base64.
 */
function workbook(rows, register) {
    const { writeZip } = require(path.join(ROOT, 'app', 'zip.js'));
    const strings = [];
    const cellXml = (value, r, c) => {
        const ref = String.fromCharCode(65 + c) + (r + 1);
        if (value.indexOf('=date:') === 0) {
            return '<c r="' + ref + '" s="1"><v>' + value.slice(6) + '</v></c>';
        }
        strings.push(value);
        return '<c r="' + ref + '" t="s"><v>' + (strings.length - 1) + '</v></c>';
    };
    const sheetXml = sheetRows =>
        '<worksheet><sheetData>' +
        sheetRows
            .map(
                (row, r) =>
                    '<row r="' +
                    (r + 1) +
                    '">' +
                    row.map((v, c) => cellXml(v, r, c)).join('') +
                    '</row>'
            )
            .join('') +
        '</sheetData></worksheet>';
    const sheet = sheetXml(rows);
    const second = register ? sheetXml(register) : null;
    const items = strings.map(v => '<si><t>' + v + '</t></si>').join('');
    const shared = '<sst>' + items + '</sst>';
    const styles =
        '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs>' +
        '</styleSheet>';
    const files = [
        { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet) },
        { name: 'xl/sharedStrings.xml', data: Buffer.from(shared) },
        { name: 'xl/styles.xml', data: Buffer.from(styles) }
    ];
    if (second) {
        const rel = n => '<Relationship Id="rId' + n + '" Target="worksheets/sheet' + n + '.xml"/>';
        const book =
            '<workbook><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/>' +
            '<sheet name="Register" sheetId="2" r:id="rId2"/></sheets></workbook>';
        files.push({ name: 'xl/worksheets/sheet2.xml', data: Buffer.from(second) });
        files.push({ name: 'xl/workbook.xml', data: Buffer.from(book) });
        files.push({
            name: 'xl/_rels/workbook.xml.rels',
            data: Buffer.from('<Relationships>' + rel(1) + rel(2) + '</Relationships>')
        });
    }
    return writeZip(files).toString('base64');
}

/**
 * Checks of loading rhinos from a spreadsheet: columns matched by heading, every row
 * checked, nothing loaded until clean, mothers and calf codes worked out.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testImport(people) {
    const csv = rows => ({
        name: 'rhinos.csv',
        data: Buffer.from(rows.join('\n')).toString('base64')
    });
    const head = 'Rhino Name;Gender;Date of Birth;Dam;Ear notch;Status;Date of death';
    let res = await people.sam('import_preview', { file: csv([head, 'Imp One;F;2010;;8801;;']) });
    check('viewer may not import', res.status === 403);
    const faulty = csv([
        head,
        'Imp One;Female;2010;;8801;Alive;',
        'Imp Two;X;31/02/2020;Imp Two;8801;;',
        'Testcow;F;2015;;8803;;'
    ]);
    res = await people.jan('import_preview', { file: faulty });
    const found = res.j.data;
    const texts = found.problems.map(p => p.row + ':' + p.text).join(' | ');
    check(
        'columns matched by their headings',
        found.mapping.name === 0 && found.mapping.mother === 3,
        found.mapping
    );
    check('an impossible date is caught', /3:the date of birth/.test(texts), texts);
    check('a notch used twice is caught', /3:the same notch/.test(texts), texts);
    check('a name already in the register is caught', /4:a rhino of this name/.test(texts), texts);
    res = await people.jan('import_load', { file: faulty });
    check('a file with problems is not loaded', !res.j.ok, res.j);
    const before = (await people.jan('list', { all: true })).j.data.length;

    const clean = {
        name: 'rhinos.xlsx',
        data: workbook([
            ['Name', 'Sex', 'Born', 'Mother', 'Notch', 'Status', 'Died', 'Notes'],
            ['Imp Cow', 'Female', '2010', '', '8811', 'Alive', '', 'Founder'],
            ['Imp Calf', 'M', '=date:46000', 'Imp Cow', '', 'Alive', '', ''],
            ['Imp Old', 'Bull', 'March 2001', '', '8812', 'Dead', '07.08.2025', '']
        ])
    };
    res = await people.jan('import_preview', { file: clean });
    check('a clean workbook has no problems', res.j.ok && res.j.data.problem_count === 0, res.j);
    res = await people.jan('import_load', { file: clean });
    check('workbook loaded', res.j.ok && res.j.data.rhinos === 3 && res.j.data.deaths === 1, res.j);
    const all = (await people.jan('list', { all: true })).j.data;
    const calf = all.find(r => r.name === 'Imp Calf');
    const record = (await people.jan('rhino', { id: calf.id })).j.data;
    check('nothing else was added', all.length === before + 3);
    check('Excel date read as a date', calf.dob === '2025-12-09', calf.dob);
    check(
        'calf linked to its mother and given its calf code',
        /8811C2025/.test(JSON.stringify(record)),
        calf
    );
    res = await people.jan('import_load', { file: clean });
    check('the same file cannot be loaded twice', !res.j.ok);
    await testImportAnalysis(people);
}

/**
 * Checks of the ear-notch patterns and the blends of two countries' patterns.
 *
 * @returns {void}
 */
function testNotchPatterns() {
    check('Botswana cuts 278, with the 1 notched twice', notchPatterns.fits('botswana', '278'));
    check('Botswana cannot cut a 9', !notchPatterns.fits('botswana', '9'));
    check('the 2007 Botswana sample cuts 399', notchPatterns.fits('botswana_2007', '399'));
    check(
        'the 2007 Botswana sample cannot cut a 2 or a 7',
        !notchPatterns.fits('botswana_2007', '237')
    );
    check(
        'Eastern Cape cuts a 9; Botswana alone does not',
        notchPatterns.fits('eastern_cape', '9')
    );
    check(
        'the blend accepts a number of either country',
        notchPatterns.fits('botswana_south_africa', '9')
    );
    check(
        'the blend still refuses what neither can cut',
        !notchPatterns.fits('kruger_botswana', '9')
    );
    check(
        'new numbers of a blend come from the reserve own pattern',
        notchPatterns.homeOf('botswana_south_africa') === 'botswana' &&
            notchPatterns.homeOf('kruger_botswana') === 'kruger'
    );
    check(
        'a blend is a choice for the setting',
        notchPatterns.CHOICES.indexOf('kruger_botswana') >= 0
    );
}

/**
 * Checks of the list of rhinos to notch and of the dehorning records.
 *
 * @param {Object} people Callers.
 * @param {Object[]} all Every rhino in the register.
 * @returns {Promise<void>} Done.
 */
async function testFieldwork(people, all) {
    testNotchPatterns();
    let res = await people.sam('to_notch');
    const list = res.j.data || { rhinos: [] };
    const calf = list.rhinos.find(r => r.name === 'Ana Calf');
    check('a viewer sees the rhinos to notch', res.j.ok && Boolean(calf), res.j);
    check(
        'a calf below the notching class is not yet due; notched rhinos are left out',
        calf && calf.due !== 'now' && !list.rhinos.some(r => r.name === 'Ana Cow'),
        calf
    );
    const cow = all.find(r => r.name === 'Ana Cow');
    res = await people.jan('dehorning');
    check('no rhino is due while no interval is set', res.j.ok && res.j.data.due.length === 0);
    await people.jan('settings_set', { values: { DEHORN_INTERVAL_MONTHS: 18 } });
    res = await people.jan('dehorning');
    const before = res.j.data;
    check(
        'an adult never dehorned is due',
        res.j.ok && before.due.some(r => r.name === 'Ana Cow' && r.months_overdue === null),
        before.due
    );
    const dehorned = { rhino_id: cow.id, date: '2026-11-01', front_mass_g: 900, rear_mass_g: 350 };
    res = await people.sam('dehorning_add', dehorned);
    check('a viewer may not record a dehorning', res.status === 403);
    res = await people.jan('dehorning_add', Object.assign({ front_stump_mm: -5 }, dehorned));
    check('a measurement below nought is refused', !res.j.ok, res.j);
    res = await people.jan(
        'dehorning_add',
        Object.assign({ vet: 'Dr Test', dna_sample: true, horn_marks: 'A1; A2' }, dehorned)
    );
    const after = res.j.data || { records: [], due: [] };
    check(
        'dehorning recorded with its horn and its immobilisation',
        res.j.ok && after.records[0].total_g === 1250 && after.records[0].vet === 'Dr Test',
        res.j
    );
    check('a rhino just dehorned is no longer due', !after.due.some(r => r.name === 'Ana Cow'));
    const record = JSON.stringify((await people.jan('rhino', { id: cow.id })).j.data);
    check('the dehorning shows as an immobilisation on the rhino', /dehorning/.test(record));
}

/**
 * Checks of the analysis before loading: yes/no status columns, a column saying how sure
 * the date of birth is, deaths told only in the notes, IDs that are not notch numbers, and
 * columns recognised by their cells when the headings say nothing.
 *
 * @param {Object} people Callers.
 * @returns {Promise<void>} Done.
 */
async function testImportAnalysis(people) {
    const head = [
        'RhinoName',
        'RhinoType',
        'Sex',
        'DateOfBirth',
        'DOB accuracy',
        'NotchNumber',
        'MothersName',
        'InPopulation',
        'PresumedDead',
        'Origin',
        'Notes'
    ];
    const own = {
        name: 'own-layout.xlsx',
        data: workbook([
            head,
            ['Ana Cow', 'White', 'F', '2012-05-15', 'Month', '348', '', 'Yes', 'No', 'Orapa', ''],
            [
                'Ana Calf',
                'White',
                'Unknown',
                '2026-01-15',
                'Month',
                '348-A',
                'Ana Cow',
                'Yes',
                'No',
                'Born here',
                ''
            ],
            [
                'Ana Gone',
                'White',
                'M',
                '2011-07-01',
                'Year / estimate',
                '342',
                '',
                'No',
                'Yes',
                'Orapa',
                'Died 23/24 Jul 2026; cause pending'
            ],
            [
                'Ana Lost',
                'White',
                'M',
                '2024-02-29',
                'Exact day',
                '',
                'Ana Cow',
                'No',
                'Yes',
                'Born here',
                'Mother died 2030. Presumed died 2025, to confirm'
            ],
            ['Ana Moved', 'White', 'F', '2015', '', '341', '', 'No', 'No', 'Orapa', 'Sold']
        ])
    };
    let res = await people.jan('import_preview', { file: own });
    const found = res.j.data;
    const map = found.mapping;
    const worked = found.notes
        .map(group => group.items.map(n => n.row + ':' + n.text).join(' | '))
        .join(' | ');
    check(
        'yes/no status columns and the accuracy column are recognised',
        map.in_population === 7 && map.presumed === 8 && map.dob_accuracy === 4,
        map
    );
    check('the analysed file is clean', res.j.ok && found.problem_count === 0, found.problems);
    check(
        'status worked out from the columns and the notes',
        found.summary.status.alive === 2 &&
            found.summary.status.dead === 1 &&
            found.summary.status.presumed_dead === 1 &&
            found.summary.status.removed === 1,
        found.summary.status
    );
    check('a death told in the notes is read', /4:recorded as dead on 2026-07-23/.test(worked));
    check(
        'another animal’s death is not taken',
        /5:recorded as presumed dead on 2025/.test(worked)
    );
    check('an ID that is no notch number is pointed out', /3:"348-A" is not a notch/.test(worked));
    check(
        'the notch patterns that fit are named',
        found.summary.notch_fits.indexOf('botswana') >= 0 &&
            found.summary.notch_fits.indexOf('kruger') < 0,
        found.summary.notch_fits
    );
    check(
        'each column says how its values were read',
        found.columns[4].values.some(v => v.value === 'Year / estimate' && v.n === 1),
        found.columns[4]
    );
    res = await people.jan('import_load', { file: own });
    check('analysed file loaded', res.j.ok && res.j.data.rhinos === 5 && res.j.data.deaths === 2);
    const all = (await people.jan('list', { all: true })).j.data;
    const record = async name => {
        const row = all.find(r => r.name === name);
        return JSON.stringify((await people.jan('rhino', { id: row.id })).j.data);
    };
    const calf = await record('Ana Calf');
    check(
        'calf gets its calf ID, keeps the old one and is month-precise',
        /348C2026/.test(calf) && /348A/.test(calf) && /"dob_precision":"month"/.test(calf),
        calf
    );
    const gone = await record('Ana Gone');
    check('date of death taken from the notes', /2026-07-23/.test(gone) && /pending/.test(gone));
    check('status of the others', all.find(r => r.name === 'Ana Moved').status === 'removed');
    const bare = {
        name: 'bare.csv',
        data: Buffer.from('A;B;C\nZed One;F;2010\nZed Two;M;2011').toString('base64')
    };
    res = await people.jan('import_preview', { file: bare });
    check(
        'columns recognised by their cells when the headings say nothing',
        res.j.ok && res.j.data.mapping.name === 0 && res.j.data.mapping.sex === 1,
        res.j
    );
    const orphan = {
        name: 'orphan.csv',
        data: Buffer.from('Name;Sex;Notes\nOrph One;F;Hand-reared orphan').toString('base64')
    };
    res = await people.jan('import_preview', { file: orphan });
    check('orphan read from the notes', res.j.ok && res.j.data.summary.orphans === 1, res.j);
    const titled = {
        name: 'titled.csv',
        data: Buffer.from('My rhinos;;\n;;\nName;Sex;Born\nZed Three;F;2012').toString('base64')
    };
    res = await people.jan('import_preview', { file: titled });
    check(
        'headings found below a title row, with the spreadsheet’s row numbers',
        res.j.ok && res.j.data.heading_row === 3 && res.j.data.rows === 1,
        res.j
    );
    const totals = {
        name: 'totals.csv',
        data: Buffer.from('Class;Age;Total\nA;0-3 months;3\nB;3-12 months;4').toString('base64')
    };
    res = await people.jan('import_preview', { file: totals });
    check('a table that is no list of rhinos is refused', !res.j.ok, res.j);
    const book = {
        name: 'book.xlsx',
        data: workbook(
            [
                ['As at', '2026-12-04'],
                ['Class', 'Age', 'Unknown sex', 'Total'],
                ['A', '0-3 months', '1', '1'],
                ['Total', '', '1', '1']
            ],
            [
                ['Name', 'Notch', 'Sex', 'Born', 'Born (as recorded)', 'Status', 'Notes'],
                ['Bok Cow', '347', 'F', '2007-01-01', '2006/07', 'Alive', ''],
                ['Bok Calf', '—', 'M', 'M', 'Dec 2025', 'Orphan (in care)', ''],
                ['Bok Gone', '—', 'M', '2024-02-29', '', 'Died', 'presumed died 2025']
            ]
        )
    };
    res = await people.jan('import_preview', { file: book });
    const second = res.j.data || {};
    check(
        'the sheet that holds the list is found in a workbook with several sheets',
        res.j.ok && second.sheet === 'Register' && second.rows === 3 && !second.sheets[0].list,
        res.j
    );
    check(
        'dates as written down give the precision and stand in for a broken date',
        res.j.ok &&
            second.summary.precision.estimate === 1 &&
            second.summary.precision.month === 1 &&
            second.problem_count === 0,
        second.summary
    );
    check(
        'died with "presumed" in the notes is presumed dead; an orphan status is alive',
        res.j.ok && second.summary.status.presumed_dead === 1 && second.summary.orphans === 1,
        second.summary
    );
    await addEvent(
        sightingReport(999301, { minutes: -9000, lat: -22.46, lon: 28.51, code: '348' })
    );
    await addEvent(
        sightingReport(999302, { minutes: -9100, lat: -22.46, lon: 28.51, code: '7777' })
    );
    await people.jan('sync');
    const heldBefore = (await people.jan('review')).j.data.filter(x => x.er_serial >= 999301);
    res = await people.jan('sync', { full: true });
    const heldAfter = (await people.jan('review')).j.data.filter(x => x.er_serial >= 999301);
    check(
        'a report of an imported rhino is not held',
        heldBefore.length === 1 && heldBefore[0].er_serial === 999302,
        heldBefore
    );
    check('checking again keeps a report whose rhino is still unknown', heldAfter.length === 1);
    await people.jan('add', { name: 'Late Rhino', sex: 'F', notch: '7777', reason: 'test' });
    res = await people.jan('sync', { full: true });
    const heldLast = (await people.jan('review')).j.data.filter(x => x.er_serial >= 999301);
    check(
        'a held report goes in once its rhino is in the register and all is checked again',
        res.j.ok && res.j.data.released >= 1 && heldLast.length === 0,
        { counts: res.j.data, held: heldLast }
    );
    await addEvent(
        sightingReport(999303, { minutes: -9200, lat: -22.46, lon: 28.51, code: '348B' })
    );
    await addEvent(
        sightingReport(999304, { minutes: -9300, lat: -22.46, lon: 28.51, code: '348B' })
    );
    await people.jan('sync');
    const oldId = (await people.jan('review')).j.data.filter(x => x.code_seen === '348B');
    const calfRow = all.find(r => r.name === 'Ana Calf');
    res = await people.jan('review_resolve', {
        id: oldId[0].id,
        decision: 'link',
        rhino_id: calfRow.id,
        remember: true
    });
    check('a held report is linked and its ID remembered', res.j.ok && oldId.length === 2, res.j);
    res = await people.jan('sync', { full: true });
    const left = (await people.jan('review')).j.data.filter(x => x.code_seen === '348B');
    check(
        'other reports with the remembered ID go in by themselves',
        res.j.ok && res.j.data.released >= 1 && left.length === 0,
        { counts: res.j.data, left }
    );
    const pair = sightingReport(999305, { minutes: -9400, code: '348' });
    pair.event_details.Rhino_Details.push({ Line_2_Ear_Notch_Number: '341' });
    const stranger = sightingReport(999306, { minutes: -9500, code: '348' });
    stranger.event_details.Rhino_Details.push({ Line_2_Ear_Notch_Number: '9998' });
    await addEvent(pair);
    await addEvent(stranger);
    await people.jan('sync');
    const noGps = (await people.jan('review')).j.data.filter(x => x.er_serial >= 999305);
    res = await people.jan('review_resolve_many', {
        ids: noGps.map(x => x.id),
        decision: 'accept',
        note: 'test'
    });
    const cowRecord = JSON.stringify(
        (await people.jan('rhino', { id: all.find(r => r.name === 'Ana Cow').id })).j.data
    );
    check(
        'a held report with several rhinos is accepted with all of them',
        res.j.ok && res.j.data.done >= 1 && /999305/.test(cowRecord),
        res.j
    );
    check(
        'a report naming an unknown ID is not accepted',
        res.j.ok && res.j.data.unknown >= 1 && !/999306/.test(cowRecord),
        res.j.data
    );
    await testFieldwork(people, all);
    const notch = require('../app/notch.js');
    check('365 can be cut under the Botswana pattern', notch.fits('botswana', '365'));
    check('399 cannot', !notch.fits('botswana', '399') && notch.fits('', '399'));
}

/**
 * Checks of working without EarthRanger: people already known may view, nobody may change.
 *
 * @param {Object} people Callers (signed in while EarthRanger answered).
 * @returns {Promise<void>} Done.
 */
async function testOffline(people) {
    let res = await people.jan('summary');
    check('a signed-in person can still view when EarthRanger is gone', res.j.ok, res.j);
    res = await people.jan('me');
    check('light turns red', res.j.ok && res.j.data.online === false, res.j.data);
    res = await people.jan('add', { name: 'Offline Rhino', sex: 'F' });
    check('nothing can be changed offline', res.status === 503, res.j);
    res = await people.jan('stats', {});
    check('statistics work offline', res.j.ok);
    res = await people.jan('sync');
    check('fetching says it cannot work offline', res.status === 503, res.j);
    res = await post('/api/signin', { username: 'jan', password: 'pw' });
    check('a known person can sign in offline', res.j.ok && res.j.me.online === false, res.j);
    check('offline sign-in is view only', res.j.ok && res.j.me.superuser === false);
    res = await post('/api/signin', { username: 'jan', password: 'wrong' });
    check('offline sign-in needs the right password', !res.j.ok);
    res = await post('/api/signin', { username: 'stranger', password: 'pw' });
    check('a person never seen before cannot sign in offline', !res.j.ok);
}

/**
 * Checks of the change log, backup and encryption while running.
 *
 * @param {Function} jan The superuser caller.
 * @returns {Promise<string>} The backup file name.
 */
async function testLogAndBackup(jan) {
    const audit = (await jan('audit', { limit: 200 })).j.data;
    check('change log checks out', audit.checks_out.ok, audit.checks_out);
    check(
        'change log has the update reason',
        audit.lines.some(l => l.reason === 'testing')
    );
    const backup = await jan('backup');
    check(
        'backup written',
        backup.j.ok && fs.existsSync(path.join(BACKUPS, backup.j.data.file)),
        backup.j
    );
    const register = fs.readFileSync(path.join(DATA, 'rhino.db'));
    const copy = fs.readFileSync(path.join(BACKUPS, backup.j.data.file));
    const readable = buf => buf.includes('Testcalf');
    check(
        'register file is encrypted',
        register.slice(0, 10).toString() === 'RHINOMGR01' && !readable(register)
    );
    check('backup is encrypted', !readable(copy));
    return backup.j.data.file;
}

/**
 * Checks with Rhino Manager stopped: reopening, the command line, tampering, restore and
 * a wrong key.
 *
 * @param {string} backupFile The backup's file name.
 * @returns {void}
 */
function testStopped(backupFile) {
    const { RhinoDB, readFile } = require(path.join(ROOT, 'app', 'db.js'));
    const snap = readFile(path.join(DATA, 'rhino.db'), path.join(DATA, 'rhino.key'));
    check(
        'register reopens after a restart',
        snap.tables.rhino.rows.some(row => row.indexOf('Testcalf') >= 0)
    );
    const status = cli(['status']);
    check('status command works', /checks out/.test(status), status);
    const db = new RhinoDB({ dataDir: DATA }).open();
    try {
        db.run("UPDATE audit SET reason = 'changed' WHERE reason = 'testing'");
        check('a change-log line cannot be changed', false);
    } catch (err) {
        check(
            'a change-log line cannot be changed',
            /cannot be altered/i.test(err.message),
            err.message
        );
    } finally {
        db.close();
    }
    const restored = cli(['restore', path.join(BACKUPS, backupFile)]);
    const kept = fs.existsSync(path.join(DATA, 'rhino.db.before-restore'));
    check('restore from a backup', /Put back/.test(restored) && kept, restored);
    const wrongKey = path.join(TMP, 'wrong.key');
    fs.writeFileSync(wrongKey, crypto.randomBytes(32).toString('base64'));
    let opened = true;
    try {
        readFile(path.join(DATA, 'rhino.db'), wrongKey);
    } catch {
        opened = false;
    }
    check('a wrong key cannot open the register', !opened);
}

/**
 * Checks of the setup page: a second Rhino Manager with an empty data folder.
 *
 * @param {string|undefined} seedFile A seed to load during setup, if any.
 * @returns {Promise<void>} Done.
 */
async function testSetup(seedFile) {
    const dir = path.join(TMP, 'setup-data');
    const url = 'http://127.0.0.1:' + SETUP_PORT;
    const env = Object.assign({}, ENV, { RHINO_DATA: dir });
    const setupPost = async (step, body) => {
        const res = await fetch(url + '/api/setup/' + step, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {})
        });
        return res.json();
    };
    fs.mkdirSync(dir);
    const manager = startProgram(
        path.join(ROOT, 'app', 'server.js'),
        Object.assign(env, { RHINO_PORT: String(SETUP_PORT) })
    );
    try {
        await sleep(START_WAIT_MS);
        const page = await (await fetch(url + '/')).text();
        check('setup page served before setup', /setup\.js/.test(page));
        const status = await setupPost('status');
        check('setup status answers', status.ok && status.languages.indexOf('en-GB') >= 0, status);
        const notSu = await setupPost('er', { address: ER_URL, username: 'sam', password: 'pw' });
        check('setup refuses a non-superuser', !notSu.ok && /superuser/.test(notSu.error), notSu);
        const su = await setupPost('er', { address: ER_URL, username: 'jan', password: 'pw' });
        check('setup accepts a superuser', su.ok, su);
        const bad = await setupPost('finish', {
            address: ER_URL,
            username: 'jan',
            password: 'pw',
            reserve: '',
            offset_hours: 2
        });
        check('setup refuses without a reserve name', !bad.ok);
        const seed = seedFile ? JSON.parse(fs.readFileSync(seedFile, 'utf8')) : null;
        const done = await setupPost('finish', {
            address: ER_URL,
            username: 'jan',
            password: 'pw',
            reserve: 'Setup Test',
            offset_hours: 2,
            language: 'en-GB',
            backup: true,
            backup_folder: path.join(TMP, 'setup-backup'),
            boundary_files: [fixture('test-reserve.kmz')],
            seed,
            seed_name: 'first-register.json'
        });
        check(
            'setup finishes and shows the key',
            done.ok && done.key && done.key.length === 44,
            done
        );
        if (seedFile) {
            check(
                'setup loads the first register',
                done.imported && done.imported.rhinos === 39,
                done.imported
            );
        }
        const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
        check(
            'setup writes the settings',
            settings.RESERVE_NAME === 'Setup Test' && fs.existsSync(path.join(dir, 'boundary.json'))
        );
        const health = await (await fetch(url + '/api/health')).json();
        check('register open after setup, without a restart', health.open && !health.setup, health);
        check('setup cannot run twice', !(await setupPost('status')).ok);
        const signin = await fetch(url + '/api/signin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'jan', password: 'pw' })
        });
        check('sign-in works after setup', (await signin.json()).ok);
        const token = fs.readFileSync(path.join(dir, 'stop.token'), 'utf8').trim();
        const wrongStop = await fetch(url + '/api/stop', {
            method: 'POST',
            headers: { 'X-Stop-Token': 'x' }
        });
        check('stop refused without the token', wrongStop.status === 403);
        await fetch(url + '/api/stop', { method: 'POST', headers: { 'X-Stop-Token': token } });
        await sleep(START_WAIT_MS);
        check('stop with the token stops it', manager.child.exitCode === 0, manager.output());
    } finally {
        if (manager.child.exitCode === null) {
            manager.child.kill();
        }
    }
}

/**
 * Start a program and collect what it prints.
 *
 * @param {string} script Path of the script.
 * @param {Object} env Environment.
 * @returns {{child: ChildProcess, output: function(): string}} The program.
 */
function startProgram(script, env) {
    const child = spawn(process.execPath, [script], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => {
        output += chunk;
    });
    child.stderr.on('data', chunk => {
        output += chunk;
    });
    return { child, output: () => output };
}

/**
 * Start the pretend EarthRanger.
 *
 * @returns {{child: Object, output: Function}} The running program.
 */
function startFakeEr() {
    return startProgram(
        path.join(__dirname, 'fake-er.js'),
        Object.assign({}, process.env, { PORT: String(ER_PORT) })
    );
}

/**
 * Run every check.
 *
 * @param {string|undefined} seedFile The seed to load, if any.
 * @returns {Promise<void>} Done.
 */
async function main(seedFile) {
    fs.mkdirSync(DATA);
    fs.mkdirSync(BACKUPS);
    fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify(SETTINGS));
    let er = startFakeEr();
    let manager = null;
    try {
        await sleep(400);
        if (seedFile) {
            const out = cli(['import', seedFile]);
            check('seed import', /Imported \d+ rhinos/.test(out), out);
            process.stdout.write(out.trim().replace(/^/gm, '        ') + '\n');
        }
        manager = startProgram(path.join(ROOT, 'app', 'server.js'), ENV);
        await sleep(START_WAIT_MS);
        check('server started', /listening/.test(manager.output()), manager.output());
        check(
            'key file made',
            fs.readFileSync(path.join(DATA, 'rhino.key'), 'utf8').trim().length === 44
        );
        const people = { jan: await signInAs('jan'), sam: await signInAs('sam') };
        await testRights(people, Boolean(seedFile));
        await testChanges(people);
        await testSightings(people);
        await testIntake(people);
        await testQuality(people);
        await testSharedAccount(people);
        await testSettingsAndChecks(people);
        await testSpatial(people);
        await testBulkAndHelp(people);
        await testObserversAndStats(people);
        await testImport(people);
        await testSightingForm(people);
        await testEmbedding(people);
        await testUpdates();
        testDemoData();
        await testBoundary(people);
        await testSearch(people);
        await newChecks.testJobs(people, check);
        await newChecks.testAlerts(people, check, { erUrl: ER_URL, signInAs, post });
        await newChecks.testTelegram(people, check, { erUrl: ER_URL });
        await newChecks.testSupport(people, check);
        await newChecks.testReach(people, check, { post });
        people.sam = await signInAs('sam');
        await newChecks.testEars(people, check, { dataDir: DATA, addEvent });
        await newChecks.testPrintouts(people, check);
        await newChecks.testPlaces(people, check, { addEvent });
        const reserveChecks = path.join(__dirname, 'reserve-checks.js');
        if (seedFile && fs.existsSync(reserveChecks)) {
            await require(reserveChecks)(people, check);
        }
        er.child.kill();
        await sleep(300);
        await testOffline(people);
        er = startFakeEr();
        await sleep(400);
        people.jan = await signInAs('jan');
        const backupFile = await testLogAndBackup(people.jan);
        manager.child.kill('SIGTERM');
        await sleep(START_WAIT_MS);
        manager = null;
        testStopped(backupFile);
        await testSetup(seedFile);
    } catch (err) {
        check('no crash', false, err.stack || String(err));
    } finally {
        if (manager) {
            manager.child.kill();
        }
        er.child.kill();
        fs.rmSync(TMP, { recursive: true, force: true });
    }
    process.stdout.write('\n' + results.pass + ' passed, ' + results.fail + ' failed\n');
    process.exitCode = results.fail === 0 ? 0 : 1;
}

main(process.argv[2]);
