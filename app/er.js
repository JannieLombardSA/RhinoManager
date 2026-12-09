'use strict';
/**
 * Rhino Manager: talking to EarthRanger.
 *
 * Every call is made with the signed-in person's own EarthRanger token, so EarthRanger decides
 * what each person may read and change. Reads are tried three times; changes are tried once,
 * so a change can never be made twice by accident.
 *
 * @module er
 */
const { t } = require('./text.js');

/** What ER accepts as the value of a dropdown choice. */
const ER_VALUE_PATTERN = /^[0-9A-Za-z_]+$/;

const TIMEOUT_MS = 60000;
const SIGNIN_TIMEOUT_MS = 30000;
/** HTTP answers that mean EarthRanger turned the username and password down. */
const SIGNIN_REFUSED = [400, 401, 403];
const READ_TRIES = 3;
const RETRY_WAIT_MS = 1500;
const MAX_REASON_CHARS = 300;
const HTTP = { UNAUTHORISED: 401, FORBIDDEN: 403, REDIRECT: 300 };
const HTTP_BAD_REQUEST = 400;
/** 200 pages of 100: up to 20,000 reports per form in one fetch. */
const MAX_EVENT_PAGES = 200;
/** The ER report category of rhino reports; a person's rights to it decide what they may do. */
const RHINO_CATEGORY = 'rhino_monitoring';

/** A refusal or failure from EarthRanger. `status` is the HTTP status, 0 when unreachable. */
class ERError extends Error {
    /**
     * @param {string} message Text for the person.
     * @param {number} [status] HTTP status.
     */
    constructor(message, status) {
        super(message);
        this.status = status || 0;
    }
}

/**
 * A person's first and last name as one name.
 *
 * @param {Object} person An ER user.
 * @returns {string} The name; empty when ER has none.
 */
function fullName(person) {
    return [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
}

/** One person's connection to EarthRanger. */
class ER {
    /**
     * @param {Object} opts Options.
     * @param {string} opts.base EarthRanger address, e.g. https://reserve.pamdas.org.
     * @param {string} opts.token The person's access token.
     * @param {string} [opts.profile] EarthRanger profile id, when the person uses one.
     * @param {string} [opts.profileHeader] Header that carries the profile id.
     * @param {boolean} [opts.allowHttp] Allow plain http (tests only).
     * @param {Function} [opts.fetchImpl] Replacement for fetch (tests only).
     */
    constructor(opts) {
        const base = String(opts.base || '').replace(/\/+$/, '');
        if (!/^https:\/\//.test(base) && !(opts.allowHttp && /^http:\/\//.test(base))) {
            throw new ERError(t('err.erAddress'));
        }
        this.base = base;
        this.token = opts.token;
        this.profile = opts.profile || null;
        this.profileHeader = opts.profileHeader || 'USER-PROFILE';
        this.fetch = opts.fetchImpl || fetch;
    }

    /**
     * The headers for one call.
     *
     * @param {boolean} hasBody True when JSON is sent.
     * @returns {Object<string, string>} Headers.
     */
    headers(hasBody) {
        const out = { Authorization: 'Bearer ' + this.token, Accept: 'application/json' };
        if (hasBody) {
            out['Content-Type'] = 'application/json';
        }
        if (this.profile) {
            out[this.profileHeader] = this.profile;
        }
        return out;
    }

    /**
     * One call to EarthRanger.
     *
     * @param {string} method GET, POST or PATCH.
     * @param {string} apiPath Path starting with /api/.
     * @param {Object} [body] JSON to send.
     * @returns {Promise<*>} The answer, with ER's { data: ... } wrapper removed.
     */
    async call(method, apiPath, body) {
        const tries = method === 'GET' ? READ_TRIES : 1;
        const request = { method, headers: this.headers(body !== undefined) };
        if (body !== undefined) {
            request.body = JSON.stringify(body);
        }
        const res = await this.send(this.address(apiPath), request, tries);
        const text = await res.text();
        const json = parseJson(text);
        checkStatus(res.status, json);
        return json && json.data !== undefined ? json.data : json;
    }

    /**
     * Send a request, trying again after a pause when EarthRanger cannot be reached.
     *
     * @param {string} url Full address.
     * @param {Object} request fetch options.
     * @param {number} tries How many times to try.
     * @returns {Promise<Response>} The response.
     */
    async send(url, request, tries) {
        let lastError = null;
        for (let i = 0; i < tries; i += 1) {
            const res = await this.sendOnce(url, request);
            if (res.response) {
                return res.response;
            }
            lastError = res.error;
            if (i < tries - 1) {
                await pause(RETRY_WAIT_MS * (i + 1));
            }
        }
        throw lastError;
    }

    /**
     * Send a request once, with a time limit.
     *
     * @param {string} url Full address.
     * @param {Object} request fetch options.
     * @returns {Promise<{response: Response}|{error: ERError}>} The response or the failure.
     */
    async sendOnce(url, request) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const response = await this.fetch(
                url,
                Object.assign({ signal: controller.signal }, request)
            );
            return { response };
        } catch (err) {
            return { error: new ERError(networkReason(err)) };
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * The full address of a call. ER's lists give the next page as a full address
     * ("https://reserve.pamdas.org/api/...?page=2"); that is used as it is, but only when it
     * points at the same EarthRanger, so the person's token can never be sent anywhere else.
     *
     * @param {string} apiPath A path starting with /api/, or a full address from ER.
     * @returns {string} The full address.
     * @throws {ERError} When a full address points somewhere else.
     */
    address(apiPath) {
        if (!/^https?:\/\//i.test(apiPath)) {
            return this.base + apiPath;
        }
        const wanted = new URL(this.base);
        const given = new URL(apiPath);
        if (given.host !== wanted.host) {
            throw new ERError(t('err.erForeignLink', { host: given.host }));
        }
        // ER may give the next page as http:// behind its own https proxy: keep the scheme we use
        given.protocol = wanted.protocol;
        return given.toString();
    }

    /**
     * Read from EarthRanger.
     *
     * @param {string} apiPath Path.
     * @returns {Promise<*>} The answer.
     */
    get(apiPath) {
        return this.call('GET', apiPath);
    }

    /**
     * Create something in EarthRanger.
     *
     * @param {string} apiPath Path.
     * @param {Object} [body] JSON.
     * @returns {Promise<*>} The answer.
     */
    post(apiPath, body) {
        return this.call('POST', apiPath, body || {});
    }

    /**
     * Change something in EarthRanger.
     *
     * @param {string} apiPath Path.
     * @param {Object} [body] JSON.
     * @returns {Promise<*>} The answer.
     */
    patch(apiPath, body) {
        return this.call('PATCH', apiPath, body || {});
    }

    /**
     * Every page of a list answer.
     *
     * @param {string} apiPath Path of the first page.
     * @param {number} [maxPages] Stop after this many pages (50 when left out).
     * @param {function({fetched: number, total: number}): void} [onPage] Called after each
     *     page, for showing progress.
     * @returns {Promise<Object[]>} All items.
     */
    async pages(apiPath, maxPages, onPage) {
        let out = [];
        let next = apiPath;
        let count = 0;
        while (next && count < (maxPages || 50)) {
            const answer = await this.get(next);
            count += 1;
            const items = Array.isArray(answer) ? answer : (answer && answer.results) || [];
            out = out.concat(items);
            next = answer && !Array.isArray(answer) ? answer.next : null;
            if (onPage) {
                onPage({ fetched: out.length, total: (answer && answer.count) || out.length });
            }
        }
        return out;
    }

    /**
     * Who is signed in, and what EarthRanger lets them do.
     *
     * Three levels: view the register (may view the rhino report category), review reports
     * (may also add and change reports of that category) and superuser. A person on a PIN
     * profile is named as the profile; when EarthRanger lists no permissions for the profile
     * itself, those of the account it belongs to count, as in EarthRanger.
     *
     * @returns {Promise<{username: string, name: string, superuser: boolean,
     *     viewRhino: boolean, reviewRhino: boolean, perms: Object}>} The person's rights.
     */
    async me() {
        const user = (await this.get('/api/v1.0/user/me')) || {};
        let holder = user;
        if (this.profile && Object.keys(user.permissions || {}).length === 0) {
            holder = (await this.account().get('/api/v1.0/user/me')) || {};
        }
        const perms = holder.permissions || {};
        const superuser = holder.is_superuser === true;
        const rhinoPerms = Array.isArray(perms[RHINO_CATEGORY]) ? perms[RHINO_CATEGORY] : [];
        const may = right => rhinoPerms.indexOf(right) >= 0;
        return {
            username: user.username || '',
            name: fullName(user),
            superuser,
            viewRhino: superuser || may('view'),
            reviewRhino: superuser || (may('view') && may('add') && may('change')),
            perms
        };
    }

    /**
     * The same connection without the PIN profile: the account itself.
     *
     * @returns {ER} The connection of the account.
     */
    account() {
        return new ER({
            base: this.base,
            token: this.token,
            allowHttp: true,
            fetchImpl: this.fetch
        });
    }

    /**
     * The PIN profiles of the account signed in, and the account's own PIN. Accounts that
     * several people share (an operations room, a gate) have profiles; most have none.
     *
     * @returns {Promise<{pin: (string|null), profiles: Object[]}>} Each profile with id,
     *     username, name and pin (null when it has none; undefined when ER does not say).
     */
    async pinProfiles() {
        const own = (await this.get('/api/v1.0/user/me')) || {};
        let list = [];
        try {
            const answer = await this.get('/api/v1.0/user/me/profiles');
            list = Array.isArray(answer) ? answer : (answer && answer.results) || [];
        } catch (err) {
            if (!(err instanceof ERError) || err.status === 0) {
                throw err;
            }
        }
        const pinOf = person =>
            person.pin === null || person.pin === '' ? null : person.pin && String(person.pin);
        return {
            pin: pinOf(own) || null,
            profiles: list
                .map(p => ({
                    id: String(p.id),
                    username: p.username || '',
                    name: fullName(p) || p.username,
                    pin: 'pin' in p ? pinOf(p) : undefined
                }))
                .sort((a, b) => a.name.localeCompare(b.name))
        };
    }

    /**
     * The values of an ER dropdown (choice list).
     *
     * @param {string} field The dropdown's field name.
     * @returns {Promise<Object[]>} Choices with id, value, display and is_active.
     */
    async choices(field) {
        try {
            return await this.pages(
                '/api/v1.0/choices/?field=' + encodeURIComponent(field) + '&page_size=200',
                20
            );
        } catch (err) {
            // ER answers 400 ("not one of the available choices") for a dropdown that has no
            // values yet, such as a new list before it is first filled: that is an empty list
            if (err instanceof ERError && err.status === HTTP_BAD_REQUEST) {
                return [];
            }
            throw err;
        }
    }

    /**
     * Add a value to an ER dropdown. ER refuses a value that holds anything but letters,
     * digits and underscores, so such a value is stopped here with a clear message.
     *
     * @param {{field: string, value: string, display: string}} choice The new value.
     * @returns {Promise<Object>} The new choice.
     */
    addChoice(choice) {
        if (!ER_VALUE_PATTERN.test(String(choice.value))) {
            return Promise.reject(new Error(t('err.erValue', { value: choice.value })));
        }
        return this.post('/api/v1.0/choices/', {
            model: 'activity.event',
            field: choice.field,
            value: choice.value,
            display: choice.display,
            is_active: true
        });
    }

    /**
     * Change a value of an ER dropdown.
     *
     * @param {string} id The choice's id.
     * @param {Object} change Fields to change, e.g. { is_active: false }.
     * @returns {Promise<Object>} The changed choice.
     */
    setChoice(id, change) {
        return this.patch('/api/v1.0/choices/' + encodeURIComponent(id) + '/', change);
    }

    /**
     * Every event type (form), including switched-off ones.
     *
     * @returns {Promise<Object[]>} Event types.
     */
    eventTypes() {
        return this.pages('/api/v2.0/activity/eventtypes/?include_inactive=true&page_size=500', 5);
    }

    /**
     * The categories forms are grouped under.
     *
     * @returns {Promise<Object[]>} Categories with value and display.
     */
    categories() {
        return this.pages('/api/v1.0/activity/events/categories/?page_size=200', 5);
    }

    /**
     * Create a form (event type). Only ever adds; an existing form is not touched.
     *
     * @param {Object} form value, display, category, schema (text), is_active and the rest.
     * @returns {Promise<Object>} The new form.
     */
    createEventType(form) {
        return this.post('/api/v2.0/activity/eventtypes/', form);
    }

    /**
     * One form (event type) with its definition, and whether reports were made on it.
     *
     * @param {string} value The form's value.
     * @returns {Promise<Object>} The form.
     */
    eventType(value) {
        return this.get('/api/v2.0/activity/eventtypes/' + encodeURIComponent(value));
    }

    /**
     * Change a form's definition. Rhino Manager calls this only for its own form, only while
     * no report has been made on it, and only after a superuser confirmed the change.
     *
     * @param {string} value The form's value.
     * @param {Object} change The fields to change, e.g. { schema }.
     * @returns {Promise<Object>} The form.
     */
    updateEventType(value, change) {
        return this.patch('/api/v2.0/activity/eventtypes/' + encodeURIComponent(value), change);
    }

    /**
     * Events of one type, optionally only those changed since a moment.
     *
     * @param {string} typeId The event type's id.
     * @param {string|null} updatedSince ISO time, or null for all.
     * @param {Function} [onPage] Called after each page (see pages()).
     * @returns {Promise<Object[]>} Events with their details.
     */
    events(typeId, updatedSince, onPage) {
        let apiPath =
            '/api/v1.0/activity/events/?event_type=' +
            encodeURIComponent(typeId) +
            '&page_size=100&include_details=true&include_notes=true&include_updates=true' +
            '&include_related_events=false';
        if (updatedSince) {
            apiPath += '&updated_since=' + encodeURIComponent(updatedSince);
        }
        return this.pages(apiPath, MAX_EVENT_PAGES, onPage);
    }

    /**
     * Download a picture attached to a report. The address EarthRanger gave with the report is
     * tried first, then the file's usual address. EarthRanger may answer with the picture,
     * send the browser on to where it is stored, or describe the file; the token is never
     * passed on to another address.
     *
     * @param {string} eventId The report's id.
     * @param {{id: string, src: (string|null|undefined)}} file The file's id, and the
     *     address EarthRanger gave for its picture.
     * @param {number} maxBytes The largest picture taken.
     * @returns {Promise<{bytes: Buffer, type: string}>} The picture.
     */
    async picture(eventId, file, maxBytes) {
        const given = file.src;
        const usual = this.address(
            '/api/v1.0/activity/event/' +
                encodeURIComponent(eventId) +
                '/file/' +
                encodeURIComponent(file.id) +
                '/'
        );
        const tries = [given ? new URL(given, this.base).toString() : null, usual].filter(
            (a, i, all) => a && all.indexOf(a) === i
        );
        let last = null;
        for (const address of tries) {
            try {
                const got = await this.pictureAt(address, maxBytes, true);
                if (got) {
                    return got;
                }
            } catch (err) {
                last = err;
            }
        }
        throw last || new ERError(t('err.pictureNotFound'));
    }

    /**
     * Read one address for a picture.
     *
     * @param {string} address The address.
     * @param {number} maxBytes The largest picture taken.
     * @param {boolean} mayFollow True when a description of the file may be followed once.
     * @returns {Promise<({bytes: Buffer, type: string}|null)>} The picture, or null when the
     *     address gave something else.
     */
    async pictureAt(address, maxBytes, mayFollow) {
        const ours = new URL(address).host === new URL(this.base).host;
        const headers = ours ? this.headers(false) : {};
        headers.Accept = 'image/*, application/json;q=0.5';
        const ask = { method: 'GET', headers, redirect: 'manual' };
        let res = await this.send(address, ask, READ_TRIES);
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            // stored elsewhere (a signed address): fetched without the EarthRanger token
            const onward = new URL(res.headers.get('location'), address).toString();
            const sameHost = new URL(onward).host === new URL(this.base).host;
            res = await this.send(
                onward,
                { method: 'GET', headers: sameHost ? headers : { Accept: 'image/*' } },
                READ_TRIES
            );
        }
        if (res.status !== 200) {
            checkStatus(res.status, parseJson(await res.text()));
        }
        const type = (res.headers.get('content-type') || '').split(';')[0].trim();
        if (type === 'application/json') {
            // a description of the file: its picture is at the address it names
            const body = parseJson(await res.text());
            const file = body && body.data ? body.data : body;
            const images = (file && file.images) || {};
            const next = [images.original, images.xlarge, images.large, file && file.url].find(
                a => typeof a === 'string' && a && new URL(a, address).toString() !== address
            );
            return mayFollow && next
                ? this.pictureAt(new URL(next, address).toString(), maxBytes, false)
                : null;
        }
        const length = Number(res.headers.get('content-length') || 0);
        if (length > maxBytes) {
            throw new ERError(t('err.pictureTooBig'));
        }
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > maxBytes) {
            throw new ERError(t('err.pictureTooBig'));
        }
        return { bytes, type };
    }

    /**
     * Create an event (report).
     *
     * @param {Object} event The event.
     * @returns {Promise<Object>} The new event, with id and serial_number.
     */
    createEvent(event) {
        return this.post('/api/v1.0/activity/events/', event);
    }
}

/**
 * Ask EarthRanger for a token with a username and password. The password is passed on and
 * never kept.
 *
 * @param {Object} login The sign-in.
 * @param {string} login.base EarthRanger address.
 * @param {string} login.clientId OAuth client id (das_web_client for EarthRanger's own app).
 * @param {string} login.username Username.
 * @param {string} login.password Password.
 * @param {boolean} [login.allowHttp] Allow plain http (tests only).
 * @returns {Promise<{token: string}|{refused: true}|{down: true, reason: string}>} The outcome.
 */
async function signIn(login) {
    const base = String(login.base || '').replace(/\/+$/, '');
    if (!/^https:\/\//.test(base) && !(login.allowHttp && /^http:\/\//.test(base))) {
        return { down: true, reason: t('err.erAddress') };
    }
    const body = new URLSearchParams({
        grant_type: 'password',
        username: login.username,
        password: login.password,
        client_id: login.clientId
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SIGNIN_TIMEOUT_MS);
    try {
        const res = await fetch(base + '/oauth2/token/', {
            method: 'POST',
            body,
            signal: controller.signal,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        if (SIGNIN_REFUSED.indexOf(res.status) >= 0) {
            return { refused: true };
        }
        const json = res.ok ? parseJson(await res.text()) : null;
        if (json && json.access_token) {
            return { token: json.access_token };
        }
        return { down: true, reason: t('err.erRefused', { status: res.status }) };
    } catch (err) {
        return { down: true, reason: networkReason(err) };
    } finally {
        clearTimeout(timer);
    }
}

/** Network error codes and the message that explains each in plain words. */
const NETWORK_REASONS = {
    ENOTFOUND: 'err.net.notFound',
    EAI_AGAIN: 'err.net.notFound',
    ECONNREFUSED: 'err.net.refused',
    ECONNRESET: 'err.net.reset',
    ETIMEDOUT: 'err.erSlow',
    UND_ERR_CONNECT_TIMEOUT: 'err.erSlow',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'err.net.certificate',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'err.net.certificate',
    SELF_SIGNED_CERT_IN_CHAIN: 'err.net.certificate',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'err.net.certificate',
    CERT_HAS_EXPIRED: 'err.net.certificate'
};

/**
 * Explain why EarthRanger could not be reached, in plain words, with the technical code at
 * the end for whoever has to look into it.
 *
 * @param {Error} err The error from fetch.
 * @returns {string} The explanation.
 */
function networkReason(err) {
    if (err.name === 'AbortError') {
        return t('err.erSlow');
    }
    const code = (err.cause && (err.cause.code || err.cause.name)) || err.code || '';
    const key = Object.prototype.hasOwnProperty.call(NETWORK_REASONS, code)
        ? NETWORK_REASONS[code]
        : 'err.erUnreachable';
    return t(key) + (code ? ' (' + code + ')' : '');
}

/**
 * Parse JSON without throwing.
 *
 * @param {string} text Response text.
 * @returns {*} The parsed value, or null.
 */
function parseJson(text) {
    if (!text) {
        return null;
    }
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/**
 * Turn an HTTP refusal into an ERError with ER's own reason where it gives one.
 *
 * @param {number} status HTTP status.
 * @param {*} json Parsed answer.
 * @returns {void}
 * @throws {ERError} For any status of 300 or more.
 */
function checkStatus(status, json) {
    if (status === HTTP.UNAUTHORISED) {
        throw new ERError(t('err.erSignInExpired'), status);
    }
    if (status === HTTP.FORBIDDEN) {
        throw new ERError(t('err.erForbidden'), status);
    }
    if (status < HTTP.REDIRECT) {
        return;
    }
    const reason = refusalReason(json);
    const key = reason ? 'err.erRefusedWhy' : 'err.erRefused';
    throw new ERError(t(key, { status, reason }), status);
}

/**
 * Find ER's explanation in a refusal.
 *
 * @param {*} json Parsed answer.
 * @returns {string} The reason, or an empty string.
 */
function refusalReason(json) {
    if (!json) {
        return '';
    }
    const detail = (json.status && json.status.detail) || json.detail || json.data;
    if (typeof detail === 'string') {
        return detail;
    }
    if (detail) {
        return JSON.stringify(detail).slice(0, MAX_REASON_CHARS);
    }
    // field errors, e.g. {"field": ["Select a valid choice..."], "status": {...}}
    const fields = Object.keys(json).filter(k => k !== 'status');
    return fields
        .map(k => k + ': ' + [].concat(json[k]).join(' '))
        .join('; ')
        .slice(0, MAX_REASON_CHARS);
}

/**
 * Wait.
 *
 * @param {number} ms Milliseconds.
 * @returns {Promise<void>} Resolves after the wait.
 */
function pause(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { ER, ERError, signIn, networkReason };
