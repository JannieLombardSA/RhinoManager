'use strict';
/**
 * A pretend EarthRanger for testing Rhino Manager without touching the real one.
 *
 * Users (password "pw" for all): jan is a superuser, sam may view rhino reports, joe has no
 * rhino rights, and ops is an account several people share: it may add and change rhino
 * reports, has a PIN of its own and one PIN profile (Thabo Tau). Test-only addresses:
 * /test/log shows every call and the dropdown; /test/add_event adds a report.
 *
 * Usage: PORT=9911 node tests/fake-er.js
 *
 * @module fake-er
 */
const http = require('http');

const PASSWORD = 'pw';
const USERS = {
    jan: {
        username: 'jan',
        first_name: 'Jan',
        last_name: 'Tester',
        is_superuser: true,
        permissions: {}
    },
    sam: {
        username: 'sam',
        first_name: 'Sam',
        last_name: 'Viewer',
        is_superuser: false,
        permissions: { rhino_monitoring: ['view'] }
    },
    ops: {
        username: 'ops',
        first_name: 'Operations Room',
        last_name: '',
        is_superuser: false,
        pin: '1111',
        permissions: { rhino_monitoring: ['view', 'add', 'change'] }
    },
    joe: {
        username: 'joe',
        first_name: 'Joe',
        last_name: 'Nobody',
        is_superuser: false,
        permissions: {}
    }
};
/** The PIN profiles of the shared account. A profile has no permissions of its own. */
const PROFILES = {
    ops: [
        {
            id: 'p-thabo',
            username: 'ThaboT',
            first_name: 'Thabo',
            last_name: 'Tau',
            pin: '2468',
            is_superuser: false,
            permissions: {}
        }
    ]
};
const TYPES = [
    { id: 'et-new', value: 'rhino_sighting' },
    { id: 'et-old', value: 'rep_whiterhinorecord' }
];
const tokens = {};
/** The new rhino dropdown does not exist yet, as on the live EarthRanger before setup. */
const choices = [];
const events = [];
const calls = [];
/** Files whose usual address answers with a description, not the picture. */
const described = new Set();
/** Pictures attached to reports, by file id, as EarthRanger's file store would keep them. */
const pictures = {};
/** Messages sent through the pretend WhatsApp and Microsoft 365 (same server, for tests). */
const outbox = [];
/** The only bot token the pretend Telegram accepts. */
const TELEGRAM_TOKEN = '123456789:AAtestTOKENtestTOKENtestTOKEN';
let counter = 0;

/**
 * Send a JSON answer.
 *
 * @param {http.ServerResponse} res The response.
 * @param {number} status HTTP status.
 * @param {Object} obj The answer.
 * @returns {void}
 */
function send(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
}

/**
 * Give a token for a username and password.
 *
 * @param {http.ServerResponse} res The response.
 * @param {string} body The form body.
 * @returns {void}
 */
function signIn(res, body) {
    const form = new URLSearchParams(body);
    const user = form.get('username');
    if (!USERS[user] || form.get('password') !== PASSWORD) {
        send(res, 400, { error: 'invalid_grant' });
        return;
    }
    counter += 1;
    const token = 'tok' + counter + user;
    tokens[token] = user;
    send(res, 200, { access_token: token });
}

/**
 * Answer a call to the dropdown (choices) addresses.
 *
 * @param {Object} call The call: req, res, url, body, me.
 * @returns {void}
 */
function choicesCall(call) {
    const { req, res, url, body, me } = call;
    if (req.method === 'GET') {
        const field = url.searchParams.get('field');
        const found = choices.filter(c => c.field === field);
        if (found.length === 0) {
            // like the live EarthRanger: a dropdown with no values is "not a valid choice"
            send(res, 400, {
                field: ['Select a valid choice. ' + field + ' is not one of the available choices.']
            });
            return;
        }
        send(res, 200, { data: { results: found, next: null } });
        return;
    }
    if (!me.is_superuser) {
        send(res, 403, {});
        return;
    }
    if (req.method === 'POST') {
        counter += 1;
        const choice = Object.assign(JSON.parse(body), { id: 'c' + counter });
        if (!/^[0-9A-Za-z_]+$/.test(String(choice.value))) {
            send(res, 400, {
                value: ['Value must contain only letters, numbers, and underscores (no spaces).']
            });
            return;
        }
        choices.push(choice);
        send(res, 201, { data: choice });
        return;
    }
    const choice = choices.find(c => c.id === url.pathname.split('/')[4]);
    Object.assign(choice, JSON.parse(body));
    send(res, 200, { data: choice });
}

/**
 * Answer a list one page at a time, giving the next page as a full address, as ER does.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {http.ServerResponse} res The response.
 * @param {Object[]} all Everything in the list.
 * @returns {void}
 */
function sendPage(req, res, all) {
    const url = new URL(req.url, 'http://' + req.headers.host);
    const size = 2;
    const page = Number(url.searchParams.get('page') || 1);
    let next = null;
    if (page * size < all.length) {
        url.searchParams.set('page', String(page + 1));
        next = url.toString();
    }
    const results = all.slice((page - 1) * size, page * size);
    send(res, 200, { data: { count: all.length, results, next } });
}

/**
 * Add a report, or replace the report with the same id (a report corrected in EarthRanger).
 *
 * @param {Object} event The report.
 * @returns {void}
 */
function addEvent(event) {
    // like EarthRanger: every report carries the time it was last changed
    event.updated_at = new Date().toISOString();
    (event.files || []).forEach(file => {
        if (file.test_bytes) {
            pictures[file.id] = Buffer.from(file.test_bytes, 'base64');
            delete file.test_bytes;
        }
        if (file.test_described) {
            // like some EarthRanger sites: the file's address describes it, and names where
            // the picture itself is
            described.add(file.id);
            delete file.test_described;
        }
    });
    const at = events.findIndex(e => e.id === event.id);
    if (at >= 0) {
        events[at] = event;
    } else {
        events.push(event);
    }
}

/**
 * The pretend WhatsApp Cloud API, Microsoft 365 and Telegram Bot API, for the alert tests.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {http.ServerResponse} res The response.
 * @param {{route: string, body: string}} asked The path and the body.
 * @returns {boolean} True when answered here.
 */
function otherServices(req, res, asked) {
    const { route, body } = asked;
    if (/^\/v\d+\.\d+\/\d+\/messages$/.test(route) && req.method === 'POST') {
        if (req.headers.authorization !== 'Bearer wa-token') {
            send(res, 401, { error: { message: 'Invalid OAuth access token.' } });
            return true;
        }
        outbox.push({ channel: 'whatsapp', body: JSON.parse(body) });
        send(res, 200, { messages: [{ id: 'wamid.' + outbox.length }] });
        return true;
    }
    const bot = /^\/bot(\d+:[A-Za-z0-9_-]+)\/(sendMessage|getMe|getUpdates)$/.exec(route);
    if (bot) {
        if (bot[1] !== TELEGRAM_TOKEN) {
            send(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' });
        } else if (bot[2] === 'getMe') {
            send(res, 200, {
                ok: true,
                result: { first_name: 'Reserve alerts', username: 'res_bot' }
            });
        } else if (bot[2] === 'getUpdates') {
            send(res, 200, {
                ok: true,
                result: [
                    { message: { chat: { id: 555123, type: 'private', first_name: 'Kabo' } } },
                    { message: { chat: { id: -100777, type: 'group', title: 'Ops room' } } },
                    { message: { chat: { id: 555123, type: 'private', first_name: 'Kabo' } } }
                ]
            });
        } else {
            outbox.push({ channel: 'telegram', body: JSON.parse(body) });
            send(res, 200, { ok: true, result: { message_id: outbox.length } });
        }
        return true;
    }
    if (/^\/[^/]+\/oauth2\/v2\.0\/token$/.test(route)) {
        const form = new URLSearchParams(body);
        if (form.get('client_secret') !== 'graph-secret') {
            send(res, 401, { error: 'invalid_client', error_description: 'bad secret' });
            return true;
        }
        send(res, 200, { access_token: 'g-token', expires_in: 3600 });
        return true;
    }
    if (/^\/v1\.0\/users\/[^/]+\/sendMail$/.test(route)) {
        outbox.push({ channel: 'graph', body: JSON.parse(body) });
        res.writeHead(202);
        res.end();
        return true;
    }
    return false;
}

/**
 * Answer one request.
 *
 * @param {http.IncomingMessage} req The request.
 * @param {http.ServerResponse} res The response.
 * @param {string} body The request body.
 * @returns {void}
 */
function answer(req, res, body) {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname;
    calls.push(req.method + ' ' + route);
    if (route === '/oauth2/token/') {
        signIn(res, body);
        return;
    }
    if (route === '/test/log') {
        send(res, 200, { log: calls, choices });
        return;
    }
    if (route === '/test/outbox') {
        send(res, 200, { outbox });
        return;
    }
    if (route.indexOf('/test/stored/') === 0) {
        // where EarthRanger keeps pictures: reached without the EarthRanger token
        const picture = pictures[route.split('/')[3]];
        if (!picture || req.headers.authorization) {
            send(res, picture ? 400 : 404, { detail: 'no picture' });
            return;
        }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': picture.length });
        res.end(picture);
        return;
    }
    if (otherServices(req, res, { route, body })) {
        return;
    }
    if (route === '/test/add_event') {
        addEvent(JSON.parse(body));
        send(res, 200, { ok: true });
        return;
    }
    const user = tokens[(req.headers.authorization || '').replace('Bearer ', '')];
    if (!user) {
        send(res, 401, { detail: 'not signed in' });
        return;
    }
    const me = USERS[user];
    if (route === '/api/v1.0/user/me/') {
        // like the live EarthRanger: "me" without the closing slash, as a gateway calls it
        send(res, 400, { status: { code: 400, detail: 'Bad request' } });
    } else if (route === '/api/v1.0/user/me') {
        const profile = (PROFILES[user] || []).find(p => p.id === req.headers['user-profile']);
        send(res, 200, { data: profile || me });
    } else if (route === '/api/v1.0/user/me/profiles') {
        send(res, 200, { data: PROFILES[user] || [] });
    } else if (route.indexOf('/api/v1.0/choices/') === 0) {
        choicesCall({ req, res, url, body, me });
    } else if (route === '/api/v2.0/activity/eventtypes/' && req.method === 'POST') {
        const form = JSON.parse(body);
        if (!me.is_superuser || TYPES.some(type => type.value === form.value)) {
            send(res, 400, { value: ['event type with this value already exists.'] });
            return;
        }
        TYPES.push(Object.assign(form, { id: 'et-' + TYPES.length }));
        send(res, 201, { data: form });
    } else if (route === '/api/v1.0/activity/events/categories/') {
        send(res, 200, { data: [{ value: 'monitoring', display: 'Monitoring' }] });
    } else if (route === '/api/v2.0/activity/eventtypes/') {
        send(res, 200, { data: TYPES });
    } else if (route.indexOf('/api/v2.0/activity/eventtypes/') === 0) {
        const value = decodeURIComponent(route.split('/')[5]);
        const type = TYPES.find(x => x.value === value);
        if (!type) {
            send(res, 404, { detail: 'not found' });
        } else if (req.method === 'PATCH') {
            if (!me.is_superuser) {
                send(res, 403, { detail: 'not allowed' });
                return;
            }
            Object.assign(type, JSON.parse(body));
            send(res, 200, { data: type });
        } else {
            const used = events.some(e => e.event_type === value);
            send(res, 200, { data: Object.assign({ has_events_assigned: used }, type) });
        }
    } else if (/^\/api\/v1\.0\/activity\/event\/[^/]+\/file\/[^/]+\/$/.test(route)) {
        const parts = route.split('/');
        // pictures are kept on another host, as EarthRanger keeps them in cloud storage
        const port = String(req.headers.host).split(':')[1];
        if (described.has(parts[7])) {
            send(res, 200, {
                data: {
                    id: parts[7],
                    file_type: 'image',
                    images: { original: 'http://localhost:' + port + '/test/stored/' + parts[7] }
                }
            });
            return;
        }
        res.writeHead(302, { Location: 'http://localhost:' + port + '/test/stored/' + parts[7] });
        res.end();
    } else if (/^\/api\/v1\.0\/activity\/event\/[^/]+\/$/.test(route)) {
        const found = events.find(e => e.id === route.split('/')[5]);
        send(res, found ? 200 : 404, found ? { data: found } : { detail: 'not found' });
    } else if (route === '/api/v1.0/activity/events/') {
        const type = TYPES.find(x => x.id === url.searchParams.get('event_type'));
        sendPage(
            req,
            res,
            events.filter(e => e.event_type === type.value)
        );
    } else {
        send(res, 404, { detail: 'not here' });
    }
}

const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => {
        body += chunk;
    });
    // FAKE_ER_DELAY_MS slows every answer, to try out long fetches by hand
    const delay = Number(process.env.FAKE_ER_DELAY_MS || 0);
    req.on('end', () => setTimeout(() => answer(req, res, body), delay));
});
server.listen(Number(process.env.PORT || 9911), '127.0.0.1', () => {
    process.stdout.write('pretend EarthRanger on port ' + server.address().port + '\n');
});
