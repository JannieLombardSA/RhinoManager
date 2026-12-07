'use strict';
/**
 * Rhino Manager: the pages.
 *
 * Plain JavaScript, no libraries. Every request goes to the Rhino Manager program on the PC,
 * which signs people in with EarthRanger and asks EarthRanger what they may see and change.
 * The browser keeps no rhino data and no passwords: only the session number for this tab
 * (sessionStorage, gone when the tab is closed) and a note that the tutorial and the latest
 * release notes were shown (see help-page.js).
 *
 * Every visible word comes from the language file (GET /api/text), through T().
 */
(function rhinoManagerPages() {
    const MAX_SIGHTINGS = 1000;
    const NOT_SEEN_ROWS = 15;
    const MS_PER_DAY = 86400000;
    const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];
    const UNKNOWN_CLASS = '?';
    const STATUS_ALIVE = 'alive';
    const STATUS_PRESUMED_DEAD = 'presumed_dead';
    const PRECISIONS = ['day', 'month', 'year', 'estimate'];
    const CAUSES = [
        'pending',
        'natural',
        'poaching',
        'fighting',
        'disease',
        'accident',
        'management',
        'unknown'
    ];
    const REMOVAL_KINDS = ['translocation', 'sale', 'return', 'other'];
    const DNA_KINDS = ['blood', 'tissue', 'hair', 'horn', 'dung', 'other'];
    const HTTP_UNAUTHORISED = 401;
    const SESSION_KEY = 'rm_sid';
    const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

    const state = {
        sid: sessionStorage.getItem(SESSION_KEY) || '',
        me: null,
        rhinos: [],
        cfg: {},
        text: {}
    };
    let onSave = null;

    /* ---------- small helpers ---------- */

    /**
     * The first element matching a selector.
     *
     * @param {string} selector CSS selector.
     * @param {Element} [root] Where to look (the whole page when left out).
     * @returns {Element|null} The element.
     */
    function $(selector, root) {
        return (root || document).querySelector(selector);
    }

    /**
     * Every element matching a selector.
     *
     * @param {string} selector CSS selector.
     * @param {Element} [root] Where to look.
     * @returns {Element[]} The elements.
     */
    function $all(selector, root) {
        return Array.from((root || document).querySelectorAll(selector));
    }

    /**
     * Text from the language file, with {name} placeholders filled in.
     *
     * @param {string} key Key without the "ui." prefix.
     * @param {Object} [vars] Values for the placeholders.
     * @returns {string} The text, or the key when it is missing.
     */
    function T(key, vars) {
        const raw = Object.prototype.hasOwnProperty.call(state.text, key) ? state.text[key] : key;
        if (!vars) {
            return raw;
        }
        return raw.replace(/\{(\w+)\}/g, (whole, name) => {
            return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole;
        });
    }

    /**
     * Make text safe to put into HTML.
     *
     * @param {*} value Anything.
     * @returns {string} Escaped text ('' for null and undefined).
     */
    function esc(value) {
        if (value === null || value === undefined) {
            return '';
        }
        return String(value).replace(/[&<>"']/g, c => HTML_ESCAPES[c]);
    }

    /**
     * True for null and undefined.
     *
     * @param {*} value Anything.
     * @returns {boolean} True when there is no value.
     */
    function isMissing(value) {
        return value === null || value === undefined;
    }

    /**
     * A date as "3 Dec 2026".
     *
     * @param {string|null} day "yyyy-mm-dd..." or null.
     * @returns {string} The date, or ''.
     */
    function fmtDate(day) {
        if (!day) {
            return '';
        }
        const ms = Date.parse(day.slice(0, 10) + 'T00:00:00Z');
        if (isNaN(ms)) {
            return esc(day);
        }
        const opts = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
        return new Date(ms).toLocaleDateString(document.documentElement.lang || 'en-GB', opts);
    }

    /**
     * A time as "3 Dec 2026 08:00".
     *
     * @param {string|null} time "yyyy-mm-dd hh:mm" or null.
     * @returns {string} The time, or ''.
     */
    function fmtTime(time) {
        if (!time) {
            return '';
        }
        return fmtDate(time) + (time.length > 10 ? ' ' + time.slice(11, 16) : '');
    }

    /**
     * A UTC moment from the server at the reserve's own time, as "3 Dec 2026 10:00".
     *
     * @param {string} iso ISO time.
     * @returns {string} The time.
     */
    function fmtUtc(iso) {
        const HOUR_MS = 3600000;
        const moment = Date.parse(iso);
        if (isNaN(moment)) {
            return fmtTime(String(iso).replace('T', ' '));
        }
        const hours = state.me && state.me.tz_hours ? state.me.tz_hours : 0;
        return fmtTime(new Date(moment + hours * HOUR_MS).toISOString().replace('T', ' '));
    }

    /* ---------- long tables in pages ---------- */

    /**
     * Show a long table one page at a time. Rows hidden by a filter are left out; the table
     * gets a repage() that the filter and the sorting call after they changed the rows.
     *
     * @param {Element} tableEl The table.
     * @returns {void}
     */
    function pageTable(tableEl) {
        const SIZES = [25, 50, 100, 200];
        const view = { size: PAGE_ROWS, at: 0 };
        const bar = document.createElement('div');
        bar.className = 'pager';
        tableEl.closest('.tablewrap').after(bar);
        const rows = () =>
            Array.from(tableEl.querySelectorAll('tr')).filter(row => row.querySelector('td'));
        const draw = () => {
            const wanted = rows().filter(row => !row.classList.contains('hidden'));
            const pages = Math.max(1, Math.ceil(wanted.length / view.size));
            view.at = Math.min(view.at, pages - 1);
            const first = view.at * view.size;
            rows().forEach(row => row.classList.add('paged-out'));
            wanted.slice(first, first + view.size).forEach(row => {
                row.classList.remove('paged-out');
            });
            const shown = {
                from: wanted.length ? first + 1 : 0,
                to: Math.min(first + view.size, wanted.length),
                of: wanted.length
            };
            bar.innerHTML =
                '<button type="button" data-go="-1"' +
                (view.at === 0 ? ' disabled' : '') +
                '>' +
                esc(T('pager.previous')) +
                '</button><span>' +
                esc(T('pager.showing', shown)) +
                '</span><button type="button" data-go="1"' +
                (view.at >= pages - 1 ? ' disabled' : '') +
                '>' +
                esc(T('pager.next')) +
                '</button><label>' +
                esc(T('pager.perPage')) +
                ' <select>' +
                SIZES.map(size => {
                    const chosen = size === view.size ? ' selected' : '';
                    return '<option' + chosen + '>' + size + '</option>';
                }).join('') +
                '</select></label>';
        };
        bar.addEventListener('click', event => {
            const go = Number(event.target.dataset.go);
            if (go) {
                view.at += go;
                draw();
                tableEl.closest('.tablewrap').scrollIntoView({ block: 'nearest' });
            }
        });
        bar.addEventListener('change', event => {
            view.size = Number(event.target.value);
            view.at = 0;
            draw();
        });
        tableEl.repage = () => {
            view.at = 0;
            draw();
        };
        draw();
    }

    /**
     * Put every long table under an element into pages, once.
     *
     * @param {Element} root Where to look.
     * @returns {void}
     */
    function pageLongTables(root) {
        $all('.tablewrap > table', root).forEach(tableEl => {
            labelCells(tableEl);
            const count = tableEl.querySelectorAll('tr').length - 1;
            if (!tableEl.dataset.paged && count > PAGE_ROWS) {
                tableEl.dataset.paged = '1';
                pageTable(tableEl);
            }
            if (!tableEl.dataset.csv && tableEl.querySelector('td:not([colspan])')) {
                tableEl.dataset.csv = '1';
                csvLink(tableEl);
            }
        });
    }

    /**
     * Give every cell of a table the name of its column, which a phone shows beside the
     * value when the table is laid out as a list of cards.
     *
     * @param {Element} tableEl The table.
     * @returns {void}
     */
    function labelCells(tableEl) {
        const heads = $all('tr:first-child th', tableEl).map(th => th.textContent.trim());
        if (heads.length === 0) {
            return;
        }
        $all('tr', tableEl).forEach(row => {
            Array.from(row.children).forEach((cell, i) => {
                if (cell.tagName === 'TD' && !cell.hasAttribute('data-label')) {
                    cell.setAttribute('data-label', heads[i] || '');
                }
            });
        });
    }

    /**
     * One value for a CSV file.
     *
     * @param {string} text The value.
     * @returns {string} The value, quoted; a leading =, +, - or @ is made harmless so that a
     *     spreadsheet does not run it as a formula.
     */
    function csvCell(text) {
        const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
        return '"' + safe.replace(/"/g, '""') + '"';
    }

    /**
     * Put "Download this list (CSV)" under a table, for superusers. Every row is written,
     * also those on other pages of the table; buttons and boxes are left out. Each download
     * is written to the change log.
     *
     * @param {Element} tableEl The table.
     * @returns {void}
     */
    function csvLink(tableEl) {
        if (!state.me || !state.me.can_change) {
            return;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'csv-link';
        button.textContent = T('button.csv');
        button.addEventListener('click', () => {
            const lines = Array.from(tableEl.querySelectorAll('tr')).map(row =>
                Array.from(row.children)
                    .map(cell => {
                        const copy = cell.cloneNode(true);
                        copy.querySelectorAll('button, input, select, details').forEach(n =>
                            n.remove()
                        );
                        return csvCell(copy.textContent.replace(/\s+/g, ' ').trim());
                    })
                    .join(',')
            );
            const heading = document.querySelector('#main h1');
            const title = heading ? heading.textContent.trim() : 'list';
            const blob = new Blob(['\ufeff' + lines.join('\r\n')], {
                type: 'text/csv;charset=utf-8'
            });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download =
                title.toLowerCase().replace(/[^a-z0-9]+/g, '-') +
                '-' +
                new Date().toISOString().slice(0, 10) +
                '.csv';
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(link.href);
            api('export_note', { title, rows: lines.length - 1 }).catch(err =>
                console.warn('export not logged', err)
            );
        });
        tableEl.closest('.tablewrap').after(button);
    }

    /**
     * Whole days since a day.
     *
     * @param {string|null} day "yyyy-mm-dd..." or null.
     * @returns {number|null} Days.
     */
    function daysSince(day) {
        if (!day) {
            return null;
        }
        return Math.floor((Date.now() - Date.parse(day.slice(0, 10) + 'T00:00:00Z')) / MS_PER_DAY);
    }

    /**
     * Today as yyyy-mm-dd.
     *
     * @returns {string} The date.
     */
    function today() {
        return new Date().toISOString().slice(0, 10);
    }

    /**
     * An age-class badge.
     *
     * @param {string|null} ageClass The class letter.
     * @returns {string} HTML.
     */
    function classTag(ageClass) {
        return ageClass ? '<span class="tag cls">' + esc(ageClass) + '</span>' : '';
    }

    /**
     * A status badge for rhinos that are not alive.
     *
     * @param {string} status The status.
     * @returns {string} HTML.
     */
    function statusTag(status) {
        return status === STATUS_ALIVE
            ? ''
            : '<span class="tag dead">' + esc(T('status.' + status)) + '</span>';
    }

    /**
     * A link to a rhino's page.
     *
     * @param {number} id The rhino.
     * @param {string} name Its name.
     * @returns {string} HTML.
     */
    function rhinoLink(id, name) {
        return '<a href="#/rhino/' + Number(id) + '">' + esc(name) + '</a>';
    }

    /* ---------- talking to the program ---------- */

    /**
     * Send a request to the program.
     *
     * @param {string} action The action's name.
     * @param {Object} [body] What to send.
     * @returns {Promise<Object>} The answer.
     */
    async function api(action, body) {
        const effect = erEffect(action);
        if (effect && !(await confirmEr(effect))) {
            throw new Error(T('er.cancelled'));
        }
        let res;
        try {
            res = await fetch('api/' + action, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Session': state.sid },
                body: JSON.stringify(body || {})
            });
        } catch {
            throw Object.assign(new Error(T('msg.notRunning')), { cut: true });
        }
        let answer = {};
        try {
            answer = await res.json();
        } catch {
            answer = {};
        }
        if (res.status === HTTP_UNAUTHORISED && answer.signin) {
            signedOut(answer.error);
            throw new Error(answer.error || T('msg.signInAgain'));
        }
        if (answer.offline) {
            setLink(false);
        }
        if (!answer.ok) {
            // no answer of the program's own: something between here and it gave up, for
            // example a gateway that waited too long. The program may still be at work.
            const cut = answer.ok === undefined;
            throw Object.assign(
                new Error(answer.error || T('msg.answered', { status: res.status })),
                { cut }
            );
        }
        if (answer.warnings && answer.warnings.length > 0) {
            banner(answer.warnings.join(' '), false);
        }
        return answer;
    }

    /**
     * Show or hide the message band under the header.
     *
     * @param {string} message Text; '' hides the band.
     * @param {boolean} [bad] True for a problem.
     * @returns {void}
     */
    function banner(message, bad) {
        const band = $('#banner');
        if (!message) {
            band.classList.add('hidden');
            return;
        }
        band.textContent = message;
        band.className = 'banner' + (bad ? ' bad' : '');
        if (bad) {
            // the last error shown goes with a support report
            state.lastError = String(message).slice(0, 600);
        }
    }

    /* ---------- starting and signing in ---------- */

    /**
     * Load the words and settings, then show the sign-in page or the register.
     *
     * @returns {Promise<void>} Done.
     */
    /**
     * On phones and other devices: keep the page that says the PC cannot be reached, so it
     * shows instead of a browser error. Nothing else is kept on the device.
     *
     * @returns {void}
     */
    function keepOfflinePage() {
        if ('serviceWorker' in window.navigator && window.isSecureContext) {
            window.navigator.serviceWorker.register('sw.js').catch(err => {
                console.warn('no offline page', err);
            });
        }
    }

    /**
     * Start the page: words, the signed-in person, then the first page.
     *
     * @returns {Promise<void>}
     */
    async function boot() {
        try {
            const words = await (await fetch('api/text')).json();
            state.text = words.text || {};
            document.documentElement.lang = words.language || 'en-GB';
            state.cfg = await (await fetch('api/config')).json();
        } catch {
            document.body.textContent = 'Rhino Manager is not answering.';
            return;
        }
        fillWords(document);
        keepOfflinePage();
        document.title = state.cfg.title || 'Rhino Manager';
        $('#app-reserve').textContent = state.cfg.reserve || '';
        $('#top-reserve').textContent = state.cfg.reserve || '';
        $('#foot-version').textContent = 'Rhino Manager ' + (state.cfg.version || '');
        if (!state.sid) {
            showSignin('');
            return;
        }
        try {
            state.me = (await api('me')).data;
            enter();
        } catch {
            showSignin('');
        }
    }

    /**
     * Put the words into every element marked data-t or data-t-placeholder.
     *
     * @param {Element|Document} root Where to look.
     * @returns {void}
     */
    function fillWords(root) {
        $all('[data-t]', root).forEach(el => {
            el.textContent = T(el.getAttribute('data-t'));
        });
        $all('[data-t-placeholder]', root).forEach(el => {
            el.setAttribute('placeholder', T(el.getAttribute('data-t-placeholder')));
        });
        $all('[data-t-title]', root).forEach(el => {
            el.setAttribute('title', T(el.getAttribute('data-t-title')));
            el.setAttribute('aria-label', T(el.getAttribute('data-t-title')));
        });
    }

    /**
     * Show the sign-in page.
     *
     * @param {string} message A message, or ''.
     * @returns {void}
     */
    function showSignin(message) {
        $('#app').classList.add('hidden');
        document.body.classList.remove('in-app');
        $('#signin').classList.remove('hidden');
        $('#signin-form').classList.remove('hidden');
        $('#pin-form').classList.add('hidden');
        $('#signin-error').textContent = message || '';
        state.pending = '';
    }

    /**
     * The password of an account several people share was right: ask who it is, and their PIN.
     *
     * @param {{pending: string, account: string, profiles: Object[]}} answer The people to
     *     choose from.
     * @returns {void}
     */
    function showPinStep(answer) {
        const pinForm = $('#pin-form');
        state.pending = answer.pending;
        pinForm.profile.innerHTML =
            '<option value="" disabled selected>' +
            esc(T('signin.choose')) +
            '</option>' +
            answer.profiles
                .map(p => '<option value="' + esc(p.id || '-') + '">' + esc(p.name) + '</option>')
                .join('');
        pinForm.pin.value = '';
        $('#pin-intro').textContent = T('signin.whoIntro', { account: answer.account });
        $('#pin-error').textContent = '';
        $('#signin-form').classList.add('hidden');
        pinForm.classList.remove('hidden');
        pinForm.profile.focus();
    }

    /**
     * Sign in with a profile and its PIN.
     *
     * @param {Event} event The submit event.
     * @returns {Promise<void>} Done.
     */
    async function onPin(event) {
        event.preventDefault();
        const pinForm = event.target;
        const button = $('#pin-btn');
        button.disabled = true;
        $('#pin-error').textContent = '';
        try {
            const chosen = pinForm.profile.value;
            const res = await fetch('api/signin_pin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    pending: state.pending,
                    profile: chosen === '-' ? '' : chosen,
                    pin: pinForm.pin.value
                })
            });
            const answer = await res.json();
            if (!answer.ok) {
                throw new Error(answer.error);
            }
            state.sid = answer.session;
            sessionStorage.setItem(SESSION_KEY, state.sid);
            state.me = answer.me;
            pinForm.pin.value = '';
            enter();
        } catch (err) {
            pinForm.pin.value = '';
            $('#pin-error').textContent = err.message || T('msg.signinFailed');
        } finally {
            button.disabled = false;
        }
    }

    /**
     * Forget the session and show the sign-in page.
     *
     * @param {string} message Why.
     * @returns {void}
     */
    function signedOut(message) {
        state.sid = '';
        sessionStorage.removeItem(SESSION_KEY);
        showSignin(message);
    }

    /**
     * Sign in with the form.
     *
     * @param {Event} event The submit event.
     * @returns {Promise<void>} Done.
     */
    async function onSignin(event) {
        event.preventDefault();
        const signinForm = event.target;
        const button = $('#signin-btn');
        button.disabled = true;
        $('#signin-error').textContent = '';
        try {
            const res = await fetch('api/signin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: signinForm.username.value,
                    password: signinForm.password.value
                })
            });
            const answer = await res.json();
            if (!answer.ok) {
                throw new Error(answer.error);
            }
            signinForm.password.value = '';
            if (answer.choose) {
                showPinStep(answer);
                return;
            }
            state.sid = answer.session;
            sessionStorage.setItem(SESSION_KEY, state.sid);
            state.me = answer.me;
            enter();
        } catch (err) {
            $('#signin-error').textContent = err.message || T('msg.signinFailed');
        } finally {
            button.disabled = false;
        }
    }

    /**
     * Sign out.
     *
     * @returns {Promise<void>} Done.
     */
    async function onSignout() {
        try {
            await api('signout');
        } catch (err) {
            console.warn('sign-out request failed', err);
        }
        signedOut(T('msg.signedOut'));
    }

    /**
     * Show the register after signing in.
     *
     * @returns {void}
     */
    function enter() {
        $('#signin').classList.add('hidden');
        $('#app').classList.remove('hidden');
        document.body.classList.add('in-app');
        let role = T('role.viewOnly');
        if (state.me.superuser) {
            role = T('role.superuser');
        } else if (state.me.can_review) {
            role = T('role.reviewer');
        }
        const name = state.me.name || state.me.user;
        $('#who').textContent = name;
        $('#role').textContent = role;
        $('#who-full').textContent = name;
        $('#who-user').textContent = state.me.account ? state.me.account : state.me.user;
        $('#role-full').textContent = role;
        $('#avatar').textContent = initials(name);
        shellUi.loadSide(state.me.user);
        shellUi.setLink(state.me.online !== false);
        refreshStatus();
        $all('.su').forEach(link => link.classList.toggle('hidden', !state.me.superuser));
        const asked = location.hash.replace(/^#\/?/, '').split('/')[0];
        const link = $('#nav a[data-page="' + (asked === 'erform' ? 'er' : asked) + '"]');
        if (link && link.classList.contains('su') && !state.me.superuser) {
            // the page left open by the last person is not one this person may see
            location.hash = '#/overview';
        }
        afterSignin()
            .then(route)
            .then(checkErAfterSignin)
            .then(helpPages.afterSignin)
            .then(lookForUpdate);
    }

    /**
     * Up to two initials of a name, for the round badge in the header.
     *
     * @param {string} name The name.
     * @returns {string} e.g. "JL".
     */
    function initials(name) {
        return String(name || '')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(part => part.charAt(0).toUpperCase())
            .join('');
    }

    /* ---------- pages ---------- */

    /**
     * Show the page in the address (#/page/argument).
     *
     * @returns {Promise<void>} Done.
     */
    async function route() {
        if (!state.me) {
            return;
        }
        const parts = (location.hash.replace(/^#\/?/, '') || 'overview').split('/');
        const page = Object.prototype.hasOwnProperty.call(PAGES, parts[0]) ? parts[0] : 'overview';
        const navPage = page === 'rhino' || page === 'ears' ? 'animals' : page;
        $all('#nav a').forEach(link => link.classList.toggle('on', link.dataset.page === navPage));
        shellUi.afterRoute();
        banner('');
        const main = $('#main');
        main.innerHTML = '<p class="muted">' + esc(T('msg.loading')) + '</p>';
        try {
            await PAGES[page](main, parts[1]);
        } catch (err) {
            main.innerHTML =
                '<div class="card"><p class="error">' + esc(err.message) + '</p></div>';
        }
    }

    /* ---------- the link to EarthRanger ---------- */

    /**
     * Show whether EarthRanger can be reached: the green or red light next to the name.
     *
     * @param {boolean} online True when EarthRanger answers.
     * @returns {void}
     */
    function setLink(online) {
        const changed = state.online !== online;
        state.online = online;
        ['#link', '#link-dot'].forEach(id => {
            const light = $(id);
            light.classList.toggle('off', !online);
            light.title = T(online ? 'link.on' : 'link.off');
        });
        $('#link-text').textContent = T(online ? 'link.onShort' : 'link.offShort');
        shellUi.setLink(online);
        if (changed && !online) {
            banner(T('link.offline'), true);
        }
        if (changed && online && state.me) {
            // back in touch: rights and buttons may differ from the view-only state
            api('me').then(answer => {
                state.me = answer.data;
                $all('.su').forEach(el => el.classList.toggle('hidden', !state.me.superuser));
                banner(T('link.back'), false);
            });
        }
    }

    /**
     * Ask now and then whether EarthRanger can be reached.
     *
     * @returns {void}
     */
    function watchLink() {
        setInterval(async () => {
            if (!state.me) {
                return;
            }
            try {
                setLink((await api('me')).data.online !== false);
                await refreshStatus();
            } catch (err) {
                console.warn('link check failed', err);
            }
        }, LINK_CHECK_MS);
    }

    /**
     * The last fetch and the last backup, in the status bar.
     *
     * @returns {Promise<void>} Done.
     */
    async function refreshStatus() {
        try {
            shellUi.setFigures((await api('summary')).data, fmtUtc);
        } catch (err) {
            console.warn('no status', err);
        }
    }

    /**
     * What an action is about to change in EarthRanger, if anything.
     *
     * @param {string} action The action.
     * @returns {string[]|null} Lines for the person, or null when EarthRanger is not touched.
     */
    function erEffect(action) {
        const writes = state.erWrites;
        if (!writes) {
            return null;
        }
        const lines = [];
        if (writes.list_ready && ER_LIST_ACTIONS.indexOf(action) >= 0) {
            lines.push(T('er.effect.list.' + action, { field: writes.field }));
        }
        if (writes.mortality_form && action === 'mortality') {
            lines.push(T('er.effect.mortality', { form: writes.mortality_form }));
        }
        return lines.length > 0 ? lines : null;
    }

    /**
     * Say what is about to change in EarthRanger and wait for Continue or Cancel.
     *
     * @param {string[]} lines What will change.
     * @returns {Promise<boolean>} True to continue.
     */
    function confirmEr(lines) {
        $('#confirm-body').innerHTML =
            '<ul>' +
            lines.map(line => '<li>' + esc(line) + '</li>').join('') +
            '</ul><p>' +
            esc(T('er.effect.note')) +
            '</p>';
        $('#confirm').classList.remove('hidden');
        return new Promise(resolve => {
            const done = go => {
                $('#confirm').classList.add('hidden');
                $('#confirm-yes').onclick = null;
                $('#confirm-no').onclick = null;
                resolve(go);
            };
            $('#confirm-yes').onclick = () => done(true);
            $('#confirm-no').onclick = () => done(false);
        });
    }

    /**
     * Sort a table by the column whose heading was clicked: numbers as numbers, dates as
     * dates, the rest as words; a second click turns the order round.
     *
     * @param {Element} heading The heading cell.
     * @returns {void}
     */
    function sortTable(heading) {
        const tableEl = heading.closest('table');
        const column = Array.from(heading.parentNode.children).indexOf(heading);
        const rows = Array.from(tableEl.querySelectorAll('tr')).filter(row =>
            row.querySelector('td')
        );
        const down = heading.classList.contains('sorted-up');
        const value = row => {
            const cell = row.children[column];
            const words = cell ? cell.textContent.trim() : '';
            const number = Number(words.replace(/[%\s,]/g, ''));
            if (words !== '' && !isNaN(number)) {
                return number;
            }
            const date = /\d{4}/.test(words) ? Date.parse(words) : NaN;
            return isNaN(date) ? words.toLowerCase() : date;
        };
        const compare = (a, b) => {
            const left = value(a);
            const right = value(b);
            if (typeof left === 'number' && typeof right === 'number') {
                return left - right;
            }
            return String(left).localeCompare(String(right), undefined, { numeric: true });
        };
        rows.sort((a, b) => (down ? compare(b, a) : compare(a, b)));
        rows.forEach(row => row.parentNode.appendChild(row));
        if (tableEl.repage) {
            tableEl.repage();
        }
        $all('th', tableEl).forEach(th => th.classList.remove('sorted-up', 'sorted-down'));
        heading.classList.add(down ? 'sorted-down' : 'sorted-up');
    }

    /**
     * Load every rhino (for lists and dropdowns).
     *
     * @returns {Promise<Object[]>} The rhinos.
     */
    async function loadRhinos() {
        state.rhinos = (await api('list', { all: true })).data;
        return state.rhinos;
    }

    /**
     * Open a rhino's page when a row marked data-id is clicked.
     *
     * @param {Element} root Where the rows are.
     * @param {string} selector The clickable elements.
     * @returns {void}
     */
    function linkRows(root, selector) {
        $all(selector, root).forEach(row => {
            row.addEventListener('click', () => {
                location.hash = '#/rhino/' + row.dataset.id;
            });
            // for the right-click menu: which rhino the row is
            const nameCell = row.querySelector('td b') || row.querySelector('td');
            const codeCell = row.querySelector('td.code');
            row.dataset.rhino = row.dataset.id;
            row.dataset.name = nameCell ? nameCell.textContent.trim() : '';
            row.dataset.code = codeCell ? codeCell.textContent.trim() : '';
        });
    }

    const periods = window.RhinoPeriod({
        T,
        esc,
        tzHours: () => (state.me ? state.me.tz_hours : 0)
    });
    const alertsUi = window.RhinoAlerts({
        api,
        T,
        esc,
        $,
        $all,
        banner,
        form,
        table,
        fmtUtc,
        period: periods,
        rhinos: () => state.rhinos,
        signedIn: () => Boolean(state.me),
        superuser: () => Boolean(state.me && state.me.superuser)
    });
    const signinsUi = window.RhinoSignins({
        api,
        T,
        esc,
        $,
        $all,
        banner,
        form,
        table,
        fmtUtc,
        period: periods
    });
    const databaseUi = window.RhinoDatabase({ api, T, esc, $, $all });
    const reachUi = window.RhinoReach({ api, T, esc, $, banner });
    const earsUi = window.RhinoEars({
        api,
        T,
        esc,
        $,
        $all,
        banner,
        form,
        table,
        fmtUtc,
        fmtDate,
        superuser: () => Boolean(state.me && state.me.superuser),
        refreshJobs: () => pollJobs(),
        waitForJob
    });
    const extraPages = window.RhinoExtraPages({
        period: periods,
        api,
        T,
        esc,
        $,
        $all,
        banner,
        recheck: () => syncNow(true)
    });
    const formPages = window.RhinoFormPage({ api, T, esc, $, $all, banner, confirm: confirmEr });
    const fieldPages = window.RhinoFieldwork({
        api,
        T,
        esc,
        $,
        table,
        stat,
        form,
        fmtDate,
        classTag,
        rhinoLink,
        rhinoOptions,
        loadRhinos,
        superuser: () => Boolean(state.me && state.me.superuser)
    });
    const placesPages = window.RhinoPlaces({
        api,
        T,
        esc,
        $,
        $all,
        banner,
        confirm: confirmEr,
        superuser: () => Boolean(state.me && state.me.superuser),
        recheck: () => syncNow(true),
        form: (spec, save) => form(spec, save)
    });
    const printPages = window.RhinoPrintouts({
        api,
        T,
        esc,
        $,
        $all,
        fmtDate,
        earsSvg: (marks, opts) => earsUi.earsSvg(marks, opts),
        loadRhinos
    });
    const qualityPages = window.RhinoQuality({
        period: periods,
        api,
        T,
        esc,
        $,
        $all,
        table,
        stat,
        form,
        fmtTime,
        banner
    });
    const familyUi = window.RhinoFamily({
        api,
        T,
        esc,
        $,
        $all,
        fmtDate,
        earsSvg: (marks, opts) => earsUi.earsSvg(marks, opts)
    });
    const shellUi = window.RhinoShell({
        T,
        esc,
        $,
        $all,
        banner,
        notes: (title, html) => {
            $('#notes-title').textContent = title;
            $('#notes-body').innerHTML = html;
            $('#notes').classList.remove('hidden');
        }
    });
    const supportUi = window.RhinoSupport({
        api,
        T,
        esc,
        $,
        banner,
        form,
        version: () => (state.cfg ? state.cfg.version : ''),
        lastError: () => state.lastError || ''
    });
    const helpPages = window.RhinoHelp({
        api,
        T,
        esc,
        $,
        superuser: () => Boolean(state.me && state.me.superuser),
        support: () => supportUi.start()
    });
    const PAGES = {
        overview: pageOverview,
        animals: pageAnimals,
        rhino: pageRhino,
        family: (main, id) => familyUi.page(main, id),
        sightings: pageSightings,
        review: pageReview,
        log: pageLog,
        er: pageErList,
        settings: pageSettings,
        map: window.RhinoMapPage({
            api,
            T,
            esc,
            $,
            $all,
            banner,
            rhinos: loadRhinos,
            period: periods
        }),
        help: main => helpPages.page(main),
        stats: main => extraPages.statsPage(main),
        import: main => extraPages.importPage(main),
        blackrhino: pageBlackRhino,
        erform: async main => {
            main.innerHTML = erHead('erform') + '<div id="er-part"></div>';
            $all('#nav a').forEach(link => link.classList.toggle('on', link.dataset.page === 'er'));
            await formPages.page($('#er-part'));
        },
        fieldwork: main => fieldPages.page(main),
        printouts: main => printPages.page(main),
        places: main => placesPages.page(main),
        quality: main => qualityPages.page(main),
        search: pageSearch,
        alerts: async (main, tab) => {
            if (state.rhinos.length === 0) {
                await loadRhinos();
            }
            await alertsUi.page(main, tab);
        },
        ears: (main, id) => earsUi.page(main, id),
        signins: (main, tab) => signinsUi.page(main, tab),
        database: (main, name) => databaseUi.page(main, name)
    };

    /**
     * The overview: population, age classes and rhinos not seen.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageOverview(main) {
        const s = (await api('summary')).data;
        const count = $('#review-count');
        count.textContent = s.review_open;
        count.classList.toggle('hidden', !s.review_open);
        const tiles = [
            [s.by_sex.M, 'overview.males'],
            [s.by_sex.F, 'overview.females'],
            [s.by_sex.U, 'overview.sexUnknown'],
            [s.orphans_in_care, 'overview.orphans', 'overview.tip.orphans'],
            [s.deaths_this_year, 'overview.deaths', 'overview.tip.deaths'],
            [s.review_open, 'overview.toReview', 'overview.tip.review'],
            [s.not_seen.length, 'overview.notSeen', 'overview.tip.notSeen']
        ];
        const heading =
            '<div class="head"><div><h1>' +
            esc(T('overview.title')) +
            '</h1><div class="muted">' +
            fmtDate(s.date) +
            (state.cfg.reserve ? ' \u00b7 ' + esc(state.cfg.reserve) : '') +
            '</div></div>' +
            '<div class="row"><button id="sync">' +
            esc(T('button.fetch')) +
            '</button>' +
            '<button id="print">' +
            esc(T('button.print')) +
            '</button></div></div>';
        const warning = s.log_checks_out
            ? ''
            : '<div class="banner bad">' + esc(T('overview.logBad')) + '</div>';
        const figures =
            '<div class="grid figures">' +
            stat(s.population, T('overview.alive'), {
                variant: 'hero',
                explain: T('overview.tip.alive')
            }) +
            tiles
                .map(tile => stat(tile[0], T(tile[1]), { explain: tile[2] ? T(tile[2]) : '' }))
                .join('') +
            '</div>';
        const classes =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('overview.classes')) +
            '</h3>' +
            classBars(s) +
            '<details style="margin-top:12px"><summary class="small muted">' +
            esc(T('overview.table')) +
            '</summary>' +
            classTable(s) +
            '</details></div>';
        const notSeen =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('overview.longest')) +
            '</h3>' +
            notSeenTable(s.not_seen) +
            '</div>';
        main.innerHTML =
            heading +
            warning +
            figures +
            '<div class="grid g2" style="margin-top:16px">' +
            classes +
            notSeen +
            '</div>' +
            '<p class="small" style="margin-top:14px;color:rgba(255,255,255,.8)">' +
            esc(overviewFootnote(s)) +
            '</p>';
        linkRows(main, 'tr.click');
        $('#sync').addEventListener('click', () => syncNow());
        $('#print').addEventListener('click', () => window.print());
    }

    /**
     * The age classes as bars split by sex, longest bar the largest class.
     *
     * @param {Object} s The summary.
     * @returns {string} HTML.
     */
    function classBars(s) {
        const biggest = Math.max(1, ...AGE_CLASSES.map(c => s.by_class[c].total));
        const segment = (n, cls) => {
            return n > 0
                ? '<span class="' +
                      cls +
                      '" style="width:' +
                      ((n / biggest) * 100).toFixed(1) +
                      '%"></span>'
                : '';
        };
        const rows = AGE_CLASSES.map(c => {
            const x = s.by_class[c];
            return (
                '<div class="bar-row"><span>' +
                classTag(c) +
                ' ' +
                esc(T('class.' + c)) +
                '</span>' +
                '<div class="bar">' +
                segment(x.M, 'm') +
                segment(x.F, 'f') +
                segment(x.U, 'u') +
                '</div>' +
                '<b class="num">' +
                esc(x.total) +
                '</b></div>'
            );
        });
        const legend =
            '<div class="legend"><span><i class="m" style="background:var(--male)"></i>' +
            esc(T('sex.M')) +
            '</span><span><i style="background:var(--female)"></i>' +
            esc(T('sex.F')) +
            '</span><span><i style="background:#9b968d"></i>' +
            esc(T('sex.U')) +
            '</span></div>';
        return '<div class="bars">' + rows.join('') + '</div>' + legend;
    }

    /**
     * The age class by sex table.
     *
     * @param {Object} s The summary.
     * @returns {string} HTML.
     */
    function classTable(s) {
        const cell = n => '<td class="num">' + esc(n) + '</td>';
        const rows = AGE_CLASSES.map(c => {
            const x = s.by_class[c];
            return (
                '<tr><td>' +
                classTag(c) +
                ' ' +
                esc(T('class.' + c)) +
                '</td>' +
                cell(x.M) +
                cell(x.F) +
                cell(x.U) +
                '<td class="num"><b>' +
                esc(x.total) +
                '</b></td></tr>'
            );
        });
        const unknown = s.by_class[UNKNOWN_CLASS];
        if (unknown.total > 0) {
            rows.push(
                '<tr><td>' +
                    esc(T('class.unknown')) +
                    '</td>' +
                    cell(unknown.M) +
                    cell(unknown.F) +
                    cell(unknown.U) +
                    '<td class="num"><b>' +
                    esc(unknown.total) +
                    '</b></td></tr>'
            );
        }
        const bold = n => '<td class="num"><b>' + esc(n) + '</b></td>';
        rows.push(
            '<tr><td><b>' +
                esc(T('table.total')) +
                '</b></td>' +
                bold(s.by_sex.M) +
                bold(s.by_sex.F) +
                bold(s.by_sex.U) +
                bold(s.population) +
                '</tr>'
        );
        const head = ['table.class', 'table.male', 'table.female', 'table.unknown', 'table.total'];
        return (
            '<div class="tablewrap"><table><tr>' +
            head
                .map((h, i) => {
                    return '<th' + (i > 0 ? ' class="num"' : '') + '>' + esc(T(h)) + '</th>';
                })
                .join('') +
            '</tr>' +
            rows.join('') +
            '</table></div>'
        );
    }

    /**
     * The rhinos not seen longest.
     *
     * @param {Object[]} notSeen From the summary.
     * @returns {string} HTML.
     */
    function notSeenTable(notSeen) {
        const rows = notSeen.slice(0, NOT_SEEN_ROWS).map(r => {
            return (
                '<tr class="click" data-id="' +
                Number(r.id) +
                '"><td>' +
                esc(r.name) +
                '</td>' +
                '<td class="code">' +
                esc(r.code || '') +
                '</td>' +
                '<td>' +
                (r.last_seen ? fmtTime(r.last_seen) : esc(T('word.never'))) +
                '</td>' +
                '<td class="num">' +
                (isMissing(r.days) ? '' : esc(r.days)) +
                '</td></tr>'
            );
        });
        const empty =
            '<tr><td colspan="4" class="muted">' + esc(T('overview.allSeen')) + '</td></tr>';
        return (
            '<div class="tablewrap"><table><tr><th>' +
            esc(T('table.rhino')) +
            '</th><th>' +
            esc(T('table.code')) +
            '</th><th>' +
            esc(T('table.lastSeen')) +
            '</th><th class="num">' +
            esc(T('table.days')) +
            '</th></tr>' +
            (rows.join('') || empty) +
            '</table></div>'
        );
    }

    /**
     * The line under the overview: last fetch, last backup and ER list state.
     *
     * @param {Object} s The summary.
     * @returns {string} Text.
     */
    function overviewFootnote(s) {
        const fetched = s.last_sync ? fmtUtc(s.last_sync) : T('word.notYet');
        const backup = s.last_backup ? s.last_backup.slice(0, 10) : T('word.noneYet');
        let line = T('overview.footnote', { fetched, backup });
        if (!s.er_list_ready) {
            line += ' ' + T('overview.erNotReady');
        }
        return line;
    }

    /**
     * The list of animals, searchable.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageAnimals(main) {
        await loadRhinos();
        main.innerHTML =
            '<div class="head"><h1>' +
            esc(T('animals.title')) +
            '</h1><div class="row">' +
            '<input id="q" style="width:300px" placeholder="' +
            esc(T('animals.search')) +
            '">' +
            '<select id="st" style="width:auto"><option value="alive">' +
            esc(T('animals.alive')) +
            '</option>' +
            '<option value="all">' +
            esc(T('animals.all')) +
            '</option></select>' +
            (state.me.superuser
                ? '<a class="button" href="#/import">' +
                  esc(T('import.button')) +
                  '</a> <button class="primary" id="add">' +
                  esc(T('button.addRhino')) +
                  '</button>'
                : '') +
            '</div></div><div class="tablewrap" id="tbl"></div>';
        const draw = () =>
            drawAnimals($('#q').value.trim().toLowerCase(), $('#st').value === 'all');
        $('#q').addEventListener('input', draw);
        $('#st').addEventListener('change', draw);
        draw();
        if ($('#add')) {
            $('#add').addEventListener('click', () => formRhino(null));
        }
    }

    /**
     * Draw the animals table.
     *
     * @param {string} query Search text, lower case.
     * @param {boolean} all True to include rhinos no longer here.
     * @returns {void}
     */
    function drawAnimals(query, all) {
        const matches = r =>
            [r.name, r.code, r.mother_name, r.mother_external].some(v => {
                return v && String(v).toLowerCase().indexOf(query) >= 0;
            });
        const rows = state.rhinos.filter(
            r => (all || r.status === STATUS_ALIVE) && (!query || matches(r))
        );
        const head = [
            'table.name',
            'table.code',
            'table.sex',
            'table.class',
            'table.age',
            'table.born',
            'table.mother',
            'table.lastSeen',
            'table.sightings'
        ];
        const narrow = ['table.born', 'table.mother', 'table.sightings'];
        const numeric = ['table.age', 'table.sightings'];
        const th = h => {
            const cls =
                (numeric.indexOf(h) >= 0 ? 'num ' : '') + (narrow.indexOf(h) >= 0 ? 'hide-sm' : '');
            return '<th class="' + cls.trim() + '">' + esc(T(h)) + '</th>';
        };
        $('#tbl').innerHTML =
            '<table><tr>' +
            head.map(th).join('') +
            '</tr>' +
            rows.map(animalRow).join('') +
            '</table>';
        linkRows($('#tbl'), 'tr.click');
    }

    /**
     * One row of the animals table.
     *
     * @param {Object} r A rhino.
     * @returns {string} HTML.
     */
    function animalRow(r) {
        const care = r.in_care
            ? ' <span class="tag warn">' + esc(T('word.inCare')) + '</span>'
            : '';
        const seen = r.last_seen
            ? fmtDate(r.last_seen) +
              ' <span class="muted small">(' +
              esc(T('word.daysShort', { n: daysSince(r.last_seen) })) +
              ')</span>'
            : '<span class="muted">' + esc(T('word.never')) + '</span>';
        return (
            '<tr class="click" data-id="' +
            Number(r.id) +
            '"><td><b>' +
            esc(r.name) +
            '</b> ' +
            statusTag(r.status) +
            care +
            '</td>' +
            '<td class="code">' +
            esc(r.code || '') +
            '</td><td class="sex-' +
            esc(r.sex) +
            '">' +
            esc(T('sex.' + r.sex)) +
            '</td>' +
            '<td>' +
            classTag(r.age_class) +
            '</td><td class="num">' +
            (isMissing(r.age_years) ? '' : esc(r.age_years)) +
            '</td>' +
            '<td class="hide-sm">' +
            fmtDate(r.dob) +
            '</td><td class="hide-sm">' +
            esc(r.mother_name || r.mother_external || '') +
            '</td>' +
            '<td>' +
            seen +
            '</td><td class="num hide-sm">' +
            esc(r.sightings) +
            '</td></tr>'
        );
    }

    /**
     * The tile at the top of a rhino's page: its notch number, or for a calf ID the
     * mother's number with the rest of the ID beneath it, or else the first letter of its
     * name.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function badgeHtml(r) {
        const code = r.code ? r.code.split('-')[0] : '';
        const parts = /^(\d+)(\D.*)$/.exec(code);
        let inside = '<b>' + esc(code || r.name.charAt(0)) + '</b>';
        if (parts) {
            inside = '<b>' + esc(parts[1]) + '</b><small>' + esc(parts[2]) + '</small>';
        }
        const size = (parts ? parts[1] : code).length > 3 ? ' long' : '';
        return (
            '<span class="big-badge' +
            size +
            '" title="' +
            esc(r.code || '') +
            '">' +
            inside +
            '</span>'
        );
    }

    /**
     * One rhino's page.
     *
     * @param {Element} main Where to draw.
     * @param {string} id The rhino's number.
     * @returns {Promise<void>} Done.
     */
    async function pageRhino(main, id) {
        const r = (await api('rhino', { id: Number(id) })).data;
        if (state.rhinos.length === 0) {
            await loadRhinos();
        }
        const alive = r.status === STATUS_ALIVE;
        const subtitle = [
            '<span class="code">' + esc(r.code || T('word.noCode')) + '</span>',
            '<span class="sex-' + esc(r.sex) + '">' + esc(T('sex.' + r.sex)) + '</span>'
        ];
        if (r.age_class) {
            subtitle.push(esc(T('rhino.class', { cls: r.age_class })));
        }
        if (alive && !isMissing(r.age_years)) {
            subtitle.push(esc(T('rhino.years', { n: r.age_years })));
        }
        main.innerHTML =
            '<div class="head"><div class="profile">' +
            badgeHtml(r) +
            '<div>' +
            '<a href="#/animals" class="back">\u2190 ' +
            esc(T('nav.animals')) +
            '</a>' +
            '<h1>' +
            esc(r.name) +
            ' ' +
            statusTag(r.status) +
            '</h1><div class="muted">' +
            subtitle.join(' \u00b7 ') +
            '</div></div></div></div>' +
            (state.me.superuser ? actionButtons(r) : '') +
            '<div class="grid g2"><div class="stack">' +
            detailsCard(r) +
            '<div class="card" id="ears-card"></div></div>' +
            codesCard(r) +
            '</div>' +
            mortalityCard(r) +
            historyTables(r) +
            '<h3>' +
            esc(T('rhino.latest')) +
            '</h3>' +
            sightTable(r.recent_sightings) +
            '<p class="small on-skin"><a href="#/sightings/' +
            Number(r.id) +
            '">' +
            esc(T('rhino.allSightings', { name: r.name })) +
            '</a></p>';
        $all('.actions button', main).forEach(button => {
            button.addEventListener('click', () => ACTIONS[button.dataset.a](r));
        });
        earsCard(r).catch(err => {
            $('#ears-card').innerHTML = '<p class="error">' + esc(err.message) + '</p>';
        });
    }

    /**
     * The ears card on a rhino's page: the latest ear drawing, whether it still fits, and
     * the way to the Ears page.
     *
     * @param {Object} r The rhino.
     * @returns {Promise<void>} Done.
     */
    async function earsCard(r) {
        const ears = (await api('ears', { rhino_id: r.id })).data;
        const box = $('#ears-card');
        if (!box) {
            return;
        }
        const latest = ears.sketches[0];
        const marks = latest ? latest.marks : ears.from_number || [];
        const status = ears.status;
        box.innerHTML =
            '<div class="row between"><h3>' +
            esc(T('ears.cardTitle')) +
            '</h3><span class="tag ' +
            (status === 'fits' ? 'ok' : 'bad') +
            '">' +
            esc(T('ears.status.' + status)) +
            '</span></div>' +
            (marks.length > 0
                ? earsUi.earsSvg(marks, { small: true })
                : '<p class="muted small">' + esc(T('ears.nothingYet')) + '</p>') +
            '<div class="row between"><span class="small muted">' +
            esc(
                T('ears.cardCounts', { photos: ears.photos.length, versions: ears.sketches.length })
            ) +
            '</span><a class="button-like" href="#/ears/' +
            Number(r.id) +
            '">' +
            esc(T('ears.open')) +
            '</a></div>';
    }

    /**
     * The superuser buttons on a rhino's page.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function actionButtons(r) {
        const alive = r.status === STATUS_ALIVE;
        const presumed = r.status === STATUS_PRESUMED_DEAD;
        const list = [['edit', 'action.edit']];
        if (alive) {
            list.push(['notch', 'action.notch']);
        }
        list.push(['immo', 'action.immobilisation']);
        list.push(['intro', 'action.introduction']);
        list.push(['dna', 'action.dnaSample']);
        if (alive) {
            list.push(['code', 'action.changeCode']);
        }
        if (alive || presumed) {
            list.push(['mort', presumed ? 'action.confirmDeath' : 'action.mortality']);
        }
        if (alive) {
            list.push(['removal', 'action.removal']);
        } else {
            list.push(['reinstate', 'action.reinstate']);
        }
        list.push(['del', 'action.delete']);
        return (
            '<div class="actions">' +
            list
                .map(a => {
                    return (
                        '<button data-a="' +
                        a[0] +
                        '"' +
                        (a[0] === 'del' ? ' class="danger"' : '') +
                        '>' +
                        esc(T(a[1])) +
                        '</button>'
                    );
                })
                .join('') +
            '</div>'
        );
    }

    /**
     * One line of a facts list, or nothing when empty.
     *
     * @param {string} key Label key.
     * @param {string} html The value as HTML.
     * @returns {string} HTML.
     */
    function fact(key, html) {
        if (html === '' || isMissing(html)) {
            return '';
        }
        return '<dt>' + esc(T(key)) + '</dt><dd>' + html + '</dd>';
    }

    /**
     * The details card of a rhino.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function detailsCard(r) {
        const mother = r.mother_id
            ? rhinoLink(r.mother_id, r.mother_name)
            : esc(r.mother_external || '');
        const recorded = r.dob_text
            ? ' <span class="muted small">(' +
              esc(T('rhino.recorded', { text: r.dob_text })) +
              ')</span>'
            : '';
        const origin =
            esc(T('origin.' + r.origin)) + (r.origin_text ? ': ' + esc(r.origin_text) : '');
        let orphan = '';
        if (r.orphan) {
            orphan = esc(r.in_care ? T('rhino.orphanInCare') : T('word.yes'));
        }
        const seen = r.last_seen
            ? esc(
                  fmtTime(r.last_seen) +
                      ' (' +
                      T('rhino.daysAgo', { n: daysSince(r.last_seen) }) +
                      ')'
              )
            : esc(T('word.never'));
        return (
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('rhino.details')) +
            '</h3><dl class="facts">' +
            fact('rhino.born', r.dob ? fmtDate(r.dob) + recorded : '') +
            fact('rhino.mother', mother) +
            fact('rhino.father', r.sire_id ? rhinoLink(r.sire_id, r.sire_name || '') : '') +
            fact('rhino.origin', origin) +
            fact('rhino.orphan', orphan) +
            fact('rhino.lastSeen', seen) +
            fact('rhino.sightings', esc(r.sightings)) +
            fact('rhino.notes', esc(r.notes || '')) +
            '</dl></div>'
        );
    }

    /**
     * The codes and calves card of a rhino.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function codesCard(r) {
        const inUse = '<span class="tag ok">' + esc(T('word.inUse')) + '</span>';
        const codeRows = r.codes.map(c => {
            let until = c.valid_to ? fmtDate(c.valid_to) : inUse;
            if (!c.valid_to && c.kind === 'legacy') {
                until = '';
            }
            return [
                '<span class="code">' + esc(c.code) + '</span>',
                esc(T('codeKind.' + c.kind)),
                fmtDate(c.valid_from),
                until
            ];
        });
        let html =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('rhino.codes')) +
            '</h3>' +
            table(['table.code', 'table.kind', 'table.from', 'table.to'], codeRows);
        if (r.calves.length > 0) {
            const calfRows = r.calves.map(c => [
                rhinoLink(c.id, c.name),
                esc(T('sex.' + c.sex)),
                fmtDate(c.dob),
                esc(T('status.' + c.status))
            ]);
            html +=
                '<h3>' +
                esc(T('rhino.calves')) +
                '</h3>' +
                table(['table.name', 'table.sex', 'table.born', 'table.status'], calfRows);
        }
        return html + '</div>';
    }

    /**
     * The mortality card, when there is one.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function mortalityCard(r) {
        const m = r.mortality;
        if (!m) {
            return '';
        }
        let horns = '';
        if (!isMissing(m.horns_recovered)) {
            horns = esc(T(m.horns_recovered ? 'word.yes' : 'word.no'));
        }
        const pm = m.pm_conducted ? esc(T('word.yes')) + (m.pm_by ? ', ' + esc(m.pm_by) : '') : '';
        const place =
            esc(m.area || '') +
            (isMissing(m.lat) ? '' : ' (' + esc(m.lat) + ', ' + esc(m.lon) + ')');
        const cause =
            esc(m.cause || '') +
            (m.cause_category
                ? ' <span class="tag">' + esc(T('cause.' + m.cause_category)) + '</span>'
                : '');
        return (
            '<div class="card" style="margin-top:14px"><h3 style="margin-top:0">' +
            esc(T(m.presumed ? 'rhino.presumedDeath' : 'rhino.mortality')) +
            '</h3><dl class="facts">' +
            fact(
                'mort.dateOfDeath',
                fmtDate(m.date_of_death) +
                    ' <span class="muted small">(' +
                    esc(T('precision.' + m.date_precision)) +
                    ')</span>'
            ) +
            fact('mort.found', fmtDate(m.date_found)) +
            fact('mort.cause', cause) +
            fact('mort.pm', pm) +
            fact('mort.place', place) +
            fact('mort.horns', horns) +
            fact('mort.hornDetails', esc(m.horn_details || '')) +
            fact('mort.caseNumber', esc(m.case_number || '')) +
            fact('mort.erReport', m.er_serial ? '#' + esc(m.er_serial) : '') +
            fact('rhino.notes', esc(m.notes || '')) +
            '</dl></div>'
        );
    }

    /**
     * Notching, immobilisation and removal tables, where there are any.
     *
     * @param {Object} r The rhino.
     * @returns {string} HTML.
     */
    function historyTables(r) {
        let html = '';
        if (r.notching.length > 0) {
            html +=
                '<h3>' +
                esc(T('rhino.notching')) +
                '</h3>' +
                table(
                    [
                        'table.date',
                        'table.notch',
                        'table.leftEar',
                        'table.rightEar',
                        'table.vet',
                        'table.class',
                        'table.notes'
                    ],
                    r.notching.map(n => [
                        fmtDate(n.date),
                        '<span class="code">' + esc(n.notch) + '</span>',
                        esc(n.left_ear),
                        esc(n.right_ear),
                        esc(n.vet),
                        esc(n.age_class),
                        esc(n.notes || n.override_reason || '')
                    ])
                );
        }
        if (r.immobilisations.length > 0) {
            html +=
                '<h3>' +
                esc(T('rhino.immobilisations')) +
                '</h3>' +
                table(
                    [
                        'table.date',
                        'table.reason',
                        'table.vet',
                        'table.drugs',
                        'table.outcome',
                        'table.notes'
                    ],
                    r.immobilisations.map(i => [
                        fmtDate(i.date),
                        esc(i.reason),
                        esc(i.vet),
                        esc(i.drugs),
                        esc(i.outcome),
                        esc(i.notes)
                    ])
                );
        }
        if (r.removals.length > 0) {
            html +=
                '<h3>' +
                esc(T('rhino.removals')) +
                '</h3>' +
                table(
                    [
                        'table.date',
                        'table.kind',
                        'table.destination',
                        'table.permit',
                        'table.notes'
                    ],
                    r.removals.map(x => [
                        fmtDate(x.date),
                        esc(T('removal.' + x.kind)),
                        esc(x.destination),
                        esc(x.permit),
                        esc(x.notes)
                    ])
                );
        }
        if (r.introductions.length > 0) {
            html +=
                '<h3>' +
                esc(T('rhino.introductions')) +
                '</h3>' +
                table(
                    [
                        'table.date',
                        'table.from',
                        'table.idThere',
                        'table.permit',
                        'table.movedBy',
                        'table.notes'
                    ],
                    r.introductions.map(x => [
                        fmtDate(x.date),
                        esc(x.source),
                        esc(x.source_id),
                        esc(x.permit),
                        esc(x.moved_by),
                        esc(x.notes)
                    ])
                );
        }
        if (r.dna_samples.length > 0) {
            html +=
                '<h3>' +
                esc(T('rhino.dnaSamples')) +
                '</h3>' +
                table(
                    [
                        'table.date',
                        'table.sampleKind',
                        'table.sampleNumber',
                        'table.lab',
                        'table.sentOn',
                        'table.result',
                        'table.notes'
                    ],
                    r.dna_samples.map(x => [
                        fmtDate(x.date),
                        esc(T('dnaKind.' + x.kind)),
                        '<span class="code">' + esc(x.sample_number || '') + '</span>',
                        esc(x.lab),
                        fmtDate(x.sent_on),
                        esc(x.result),
                        esc(x.notes)
                    ])
                );
        }
        return html;
    }

    /**
     * The sightings list, with filters.
     *
     * @param {Element} main Where to draw.
     * @param {string} [rhinoId] Show this rhino only.
     * @returns {Promise<void>} Done.
     */
    async function pageSightings(main, rhinoId) {
        if (state.rhinos.length === 0) {
            await loadRhinos();
        }
        const options = state.rhinos.map(r => {
            const selected = String(r.id) === String(rhinoId) ? ' selected' : '';
            return (
                '<option value="' +
                Number(r.id) +
                '"' +
                selected +
                '>' +
                esc(r.name + (r.code ? ' (' + r.code + ')' : '')) +
                '</option>'
            );
        });
        const choice = periods.load('sightings', 'd90');
        main.innerHTML =
            '<div class="head"><h1>' +
            esc(T('sightings.title')) +
            '</h1><div class="row">' +
            '<select id="rh" class="fit"><option value="">' +
            esc(T('sightings.allRhinos')) +
            '</option>' +
            options.join('') +
            '</select><button id="sync">' +
            esc(T('button.fetch')) +
            '</button></div>' +
            periods.html('sight-period', choice) +
            '</div>' +
            '<div id="res"></div>';
        periods.bind(main, { id: 'sight-period', page: 'sightings', onChange: showSightings });
        $('#rh').addEventListener('change', showSightings);
        $('#sync').addEventListener('click', () => {
            const here = location.hash;
            syncNow().then(() => {
                if (location.hash === here && $('#res')) {
                    showSightings();
                }
            });
        });
        showSightings();
    }

    /**
     * Load and draw sightings for the filters chosen.
     *
     * @returns {Promise<void>} Done.
     */
    async function showSightings() {
        const out = $('#res');
        out.innerHTML = '<p class="muted">' + esc(T('msg.loading')) + '</p>';
        try {
            const days = periods.range(periods.load('sightings', 'd90'));
            const query = {
                rhino_id: $('#rh').value || undefined,
                from: days.from || undefined,
                to: days.to || undefined,
                limit: MAX_SIGHTINGS
            };
            const found = (await api('sightings', query)).data;
            const key =
                found.length === MAX_SIGHTINGS ? 'sightings.countCapped' : 'sightings.count';
            out.innerHTML =
                '<p class="muted small">' +
                esc(T(key, { n: found.length })) +
                '</p>' +
                sightTable(found);
        } catch (err) {
            out.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
        }
    }

    /**
     * Sightings to review, with link and set-aside buttons for superusers.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageReview(main) {
        const lines = (await api('review')).data;
        if (state.rhinos.length === 0) {
            await loadRhinos();
        }
        const su = state.me.superuser || state.me.can_review === true;
        const intro = T('review.intro') + (su ? ' ' + T('review.introSu') : '');
        const head = [
            'table.when',
            'table.erNo',
            'table.codeRecorded',
            'table.why',
            'table.place',
            'table.reportedBy',
            'table.createdBy'
        ];
        const rows = lines.map(x => {
            const pick = '<input type="checkbox" class="pick" value="' + Number(x.id) + '">';
            const cells = (su ? [pick] : []).concat([
                fmtTime(x.time),
                '<span data-kinds="' +
                    esc(x.kinds || 'other') +
                    '">' +
                    esc(x.er_serial) +
                    '</span>',
                '<span class="code">' + esc(x.code_seen || '') + '</span>',
                esc(x.reason),
                esc(x.location || ''),
                esc(x.reported_by || ''),
                createdByCell(x)
            ]);
            if (su) {
                cells.push(
                    '<span style="white-space:nowrap"><button data-link="' +
                        Number(x.id) +
                        '">' +
                        esc(T('button.link')) +
                        '</button> <button data-acc="' +
                        Number(x.id) +
                        '">' +
                        esc(T('button.accept')) +
                        '</button> <button data-ign="' +
                        Number(x.id) +
                        '">' +
                        esc(T('button.setAside')) +
                        '</button></span>'
                );
            }
            return cells;
        });
        const reports = new Set(lines.map(x => x.er_serial)).size;
        const pill = $('#review-count');
        pill.textContent = reports;
        pill.classList.toggle('hidden', reports === 0);
        const body =
            lines.length > 0
                ? reviewCounts(lines, reports) +
                  reviewBar(su) +
                  table(su ? ['table.blank'].concat(head, ['table.blank']) : head, rows)
                : '<div class="card muted">' + esc(T('review.none')) + '</div>';
        const findings = (await api('integrity')).data;
        const findingRows = findings.map(f => [
            '<a href="#/rhino/' + Number(f.rhino_id) + '">' + esc(f.name) + '</a>',
            '<span class="tag ' +
                (f.level === 'error' ? 'bad' : 'warn') +
                '">' +
                esc(T('integrity.level.' + f.level)) +
                '</span>',
            esc(f.text)
        ]);
        const register =
            '<h2 style="margin-top:28px">' +
            esc(T('integrity.title')) +
            '</h2>' +
            '<div class="muted" style="margin-bottom:10px">' +
            esc(T('integrity.intro')) +
            '</div>' +
            (findings.length > 0
                ? table(['table.rhino', 'integrity.levelHead', 'integrity.finding'], findingRows)
                : '<div class="card muted">' + esc(T('integrity.none')) + '</div>');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('review.title')) +
            '</h1><div class="muted">' +
            esc(intro) +
            '</div></div>' +
            (su && lines.length > 0
                ? '<div class="row"><button type="button" class="primary" id="recheck">' +
                  esc(T('button.recheck')) +
                  '</button></div>'
                : '') +
            '</div>' +
            body +
            register;
        if ($('#recheck')) {
            $('#recheck').addEventListener('click', () => refreshWhenDone(syncNow(true)));
        }
        if (su && state.online !== false) {
            oldIdCard(main).catch(err => console.warn('old IDs not looked up', err));
        }
        $all('[data-link]', main).forEach(button => {
            button.addEventListener('click', () =>
                linkForm(lines.find(x => String(x.id) === button.dataset.link))
            );
        });
        $all('[data-acc]', main).forEach(button => {
            button.addEventListener('click', () =>
                acceptForm(lines.find(x => String(x.id) === button.dataset.acc))
            );
        });
        $all('[data-ign]', main).forEach(button => {
            button.addEventListener('click', () => setAsideForm(Number(button.dataset.ign)));
        });
        if (lines.length > 0) {
            wireReviewBar(main, su);
        }
    }

    /**
     * Old IDs that held reports record and EarthRanger's rhino ID list still names: shown as
     * suggestions above the list, to be kept as old IDs of their rhinos in one go.
     *
     * @param {Element} main The To review page.
     * @returns {Promise<void>} Done.
     */
    async function oldIdCard(main) {
        const found = (await api('review_old_ids')).data;
        const head = $('.head', main);
        if (found.length === 0 || !head || location.hash.indexOf('review') < 0) {
            return;
        }
        const rows = found.map(x => [
            '<label class="check"><input type="checkbox" class="old-id" checked value="' +
                esc(x.code) +
                '" data-rhino="' +
                Number(x.rhino_id) +
                '"> <span class="code">' +
                esc(x.code) +
                '</span></label>',
            esc(x.label),
            '<b>' + esc(x.name) + '</b>',
            x.lines
        ]);
        const card = document.createElement('div');
        card.className = 'card';
        card.style.marginBottom = '16px';
        card.innerHTML =
            '<h3 style="margin-top:0">' +
            esc(T('review.oldIds.title', { n: found.length })) +
            '</h3><p class="muted">' +
            esc(T('review.oldIds.help')) +
            '</p>' +
            table(
                ['review.oldIds.id', 'review.oldIds.label', 'table.rhino', 'review.oldIds.lines'],
                rows
            ) +
            '<div class="row end"><button type="button" class="primary" id="old-ids-keep">' +
            esc(T('review.oldIds.keep')) +
            '</button></div>';
        head.after(card);
        $('#old-ids-keep').addEventListener('click', async () => {
            const items = $all('.old-id:checked', card).map(box => ({
                code: box.value,
                rhino_id: Number(box.dataset.rhino)
            }));
            try {
                const kept = (await api('review_keep_ids', { items })).data.kept;
                banner(T('review.oldIds.kept', { n: kept }));
                refreshWhenDone(syncNow(true));
            } catch (err) {
                banner(err.message, true);
            }
        });
    }

    /**
     * Who created a held report in EarthRanger, marked when it is someone other than the
     * person named as having reported it.
     *
     * @param {Object} x The review line.
     * @returns {string} HTML.
     */
    function createdByCell(x) {
        if (!x.created_by) {
            return '<span class="muted">' + esc(T('word.notKnown')) + '</span>';
        }
        const same =
            String(x.created_by).trim().toLowerCase() ===
            String(x.reported_by || '')
                .trim()
                .toLowerCase();
        return same ? esc(x.created_by) : '<b>' + esc(x.created_by) + '</b>';
    }

    /**
     * How much there is to review, and why: the number of reports, and a button per reason
     * that shows only the lines held for it.
     *
     * @param {Object[]} lines The open review lines.
     * @param {number} reports How many reports they belong to.
     * @returns {string} HTML.
     */
    function reviewCounts(lines, reports) {
        const byKind = new Map();
        lines.forEach(x => {
            String(x.kinds || 'other')
                .split(',')
                .filter(Boolean)
                .forEach(kind => byKind.set(kind, (byKind.get(kind) || 0) + 1));
        });
        const chips = Array.from(byKind.entries())
            .sort((a, b) => b[1] - a[1])
            .map(entry => {
                return (
                    '<button type="button" class="chip" data-kind="' +
                    esc(entry[0]) +
                    '">' +
                    esc(T('stats.kind.' + entry[0])) +
                    ' <span class="pill">' +
                    entry[1] +
                    '</span></button>'
                );
            })
            .join('');
        return (
            '<div class="card review-counts"><p style="margin-top:0"><b>' +
            esc(T('review.count', { reports, lines: lines.length })) +
            '</b> ' +
            esc(T('review.countHelp')) +
            '</p><div class="chips">' +
            chips +
            '</div></div>'
        );
    }

    /**
     * The bar above the review list: a filter, and for superusers the buttons that decide
     * every ticked line at once.
     *
     * @param {boolean} su True for a superuser.
     * @returns {string} HTML.
     */
    function reviewBar(su) {
        const bulk =
            '<label class="check"><input type="checkbox" id="pick-all"> ' +
            esc(T('review.pickAll')) +
            '</label><span class="muted small" id="pick-count"></span>' +
            '<button type="button" id="bulk-aside" disabled>' +
            esc(T('review.bulkAside')) +
            '</button><button type="button" id="bulk-link" disabled>' +
            esc(T('review.bulkLink')) +
            '</button><button type="button" id="bulk-accept" disabled>' +
            esc(T('review.bulkAccept')) +
            '</button>';
        return (
            '<div class="bulk-bar" id="review-bulk"><input type="search" id="review-filter" ' +
            'placeholder="' +
            esc(T('review.filter')) +
            '">' +
            (su ? bulk : '') +
            '</div>'
        );
    }

    /**
     * Wire the filter and the bulk buttons of the review list.
     *
     * @param {Element} main The page.
     * @param {boolean} su True for a superuser.
     * @returns {void}
     */
    function wireReviewBar(main, su) {
        // only the list of held reports: the register checks below it have a table of their own
        const list = main.querySelector('table');
        const rows = $all('tr', list).filter(row => row.querySelector('td'));
        const shown = () => rows.filter(row => !row.classList.contains('hidden'));
        const ticked = () =>
            shown()
                .map(row => row.querySelector('.pick'))
                .filter(box => box && box.checked)
                .map(box => Number(box.value));
        const count = () => {
            if (!su) {
                return;
            }
            const n = ticked().length;
            $('#pick-count').textContent = T('review.picked', { n, of: shown().length });
            $('#bulk-aside').disabled = n === 0;
            $('#bulk-link').disabled = n === 0;
            $('#bulk-accept').disabled = n === 0;
        };
        let kind = '';
        const narrow = () => {
            const words = $('#review-filter').value.toLowerCase();
            rows.forEach(row => {
                const kinds = row.querySelector('[data-kinds]').dataset.kinds.split(',');
                const fits =
                    row.textContent.toLowerCase().indexOf(words) >= 0 &&
                    (!kind || kinds.indexOf(kind) >= 0);
                row.classList.toggle('hidden', !fits);
            });
            if (list.repage) {
                list.repage();
            }
            count();
        };
        $('#review-filter').addEventListener('input', narrow);
        $all('.review-counts .chip', main).forEach(chip => {
            chip.addEventListener('click', () => {
                kind = kind === chip.dataset.kind ? '' : chip.dataset.kind;
                $all('.review-counts .chip', main).forEach(other => {
                    other.classList.toggle('on', other.dataset.kind === kind);
                });
                narrow();
            });
        });
        if (!su) {
            return;
        }
        $('#pick-all').addEventListener('change', event => {
            shown().forEach(row => {
                const box = row.querySelector('.pick');
                if (box) {
                    box.checked = event.target.checked;
                }
            });
            count();
        });
        $all('.pick', main).forEach(box => box.addEventListener('change', count));
        $('#bulk-aside').addEventListener('click', () => bulkForm('ignore', ticked()));
        $('#bulk-link').addEventListener('click', () => bulkForm('link', ticked()));
        $('#bulk-accept').addEventListener('click', () => bulkForm('accept', ticked()));
        count();
    }

    /**
     * The form that decides many review lines at once, with one reason.
     *
     * @param {string} decision "ignore" (set aside) or "link".
     * @param {number[]} ids The review lines.
     * @returns {void}
     */
    function bulkForm(decision, ids) {
        const fields = [{ k: 'note', l: 'field.whyAll', req: true }];
        if (decision === 'link') {
            fields.unshift({
                k: 'rhino_id',
                l: 'field.rhino',
                t: 'select',
                o: rhinoOptions(true),
                req: true
            });
            fields.push({ k: 'remember', l: 'field.rememberId', t: 'check' });
        }
        if (decision === 'accept') {
            fields.unshift({ t: 'note', text: T('review.acceptNote') });
        }
        const titles = {
            link: 'review.bulkLinkTitle',
            accept: 'review.bulkAcceptTitle',
            ignore: 'review.bulkAsideTitle'
        };
        const title = T(titles[decision], { n: ids.length });
        form({ title, fields, values: {} }, async values => {
            const done = (
                await api('review_resolve_many', Object.assign({ ids, decision }, values))
            ).data;
            if (values.remember) {
                // other held reports that record the same ID can go in now; the fetch runs
                // on in the background and the page is drawn again when it ends
                refreshWhenDone(syncNow(true));
            }
            await route();
            banner(
                T('review.bulkDone', done) +
                    (done.unknown ? ' ' + T('review.bulkUnknown', done) : ''),
                false
            );
        });
    }

    /**
     * The form that takes a held report into the register as it was recorded.
     *
     * @param {Object} line The review line.
     * @returns {void}
     */
    function acceptForm(line) {
        const fields = [
            { t: 'note', text: T('review.acceptNote') },
            { k: 'note', l: 'field.whyAccept', req: true }
        ];
        const title = T('review.acceptTitle', { serial: line.er_serial, ids: line.code_seen });
        form({ title, fields, values: {} }, async values => {
            await api('review_resolve', { id: line.id, decision: 'accept', note: values.note });
            route();
        });
    }

    /**
     * The form that links a review line to a rhino.
     *
     * @param {Object} line The review line.
     * @returns {void}
     */
    function linkForm(line) {
        const fields = [
            { k: 'rhino_id', l: 'field.rhino', t: 'select', o: rhinoOptions(true), req: true },
            { k: 'condition', l: 'field.condition', t: 'number', step: 0.5 },
            { k: 'note', l: 'field.note' },
            { k: 'remember', l: 'field.rememberId', t: 'check' }
        ];
        form(
            { title: T('review.linkTitle', { serial: line.er_serial }), fields, values: {} },
            async values => {
                await api(
                    'review_resolve',
                    Object.assign({ id: line.id, decision: 'link' }, values)
                );
                if (values.remember) {
                    refreshWhenDone(syncNow(true));
                }
                route();
            }
        );
    }

    /**
     * The form that sets a review line aside.
     *
     * @param {number} id The review line.
     * @returns {void}
     */
    function setAsideForm(id) {
        const fields = [{ k: 'note', l: 'field.whyAside', req: true }];
        form({ title: T('review.asideTitle'), fields, values: {} }, async values => {
            await api('review_resolve', { id, decision: 'ignore', note: values.note });
            route();
        });
    }

    /**
     * The change log and the record of ER changes.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageLog(main) {
        const audit = (await api('audit', { limit: 3000 })).data;
        const changes = (await api('er_changes', { limit: 200 })).data;
        const check = audit.checks_out;
        const badge = check.ok
            ? '<span class="tag ok">' + esc(T('log.checksOut', { n: check.checked })) + '</span>'
            : '<span class="tag bad">' +
              esc(T('log.doesNotCheckOut', { at: check.at })) +
              '</span>';
        const logRows = audit.lines.map(l => [
            fmtUtc(l.at),
            esc(l.user_display || l.user_name),
            esc(l.action),
            esc((l.entity || '') + (l.entity_id ? ' #' + l.entity_id : '')),
            esc(l.reason || ''),
            diffHtml(l)
        ]);
        const erRows = changes.map(x => [
            fmtUtc(x.at),
            esc(x.user_name),
            esc(x.action),
            '<span class="code">' + esc(x.target || '') + '</span>',
            x.ok
                ? '<span class="tag ok">' + esc(T('log.done')) + '</span>'
                : '<span class="tag bad">' +
                  esc(T('log.refused')) +
                  '</span> ' +
                  esc(x.detail || '')
        ]);
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('log.title')) +
            '</h1><div class="muted">' +
            esc(T('log.intro')) +
            '</div></div>' +
            badge +
            '</div>' +
            '<div class="card toolbar">' +
            periods.html('log-period', periods.load('log', 'all')) +
            '<input id="log-find" type="search" class="find" placeholder="' +
            esc(T('log.find')) +
            '"></div><div id="log-lines">' +
            table(
                [
                    'table.when',
                    'table.who',
                    'table.what',
                    'table.record',
                    'table.reason',
                    'table.changed'
                ],
                logRows
            ) +
            '</div>' +
            '<h3>' +
            esc(T('log.erTitle')) +
            '</h3>' +
            table(['table.when', 'table.who', 'table.what', 'table.code', 'table.result'], erRows);
        const LOG_HEAD = [
            'table.when',
            'table.who',
            'table.what',
            'table.record',
            'table.reason',
            'table.changed'
        ];
        const narrow = () => {
            const words = $('#log-find').value.trim().toLowerCase();
            const { from, to } = periods.range(periods.load('log', 'all'));
            const kept = logRows.filter((cells, i) => {
                const line = audit.lines[i];
                const day = String(line.at).slice(0, 10);
                const text = [line.user_display, line.user_name, line.action, line.entity]
                    .concat([line.reason, line.before_json, line.after_json])
                    .join(' ')
                    .toLowerCase();
                return (
                    (!words || text.indexOf(words) >= 0) &&
                    (!from || day >= from) &&
                    (!to || day <= to)
                );
            });
            $('#log-lines').innerHTML = table(LOG_HEAD, kept);
        };
        $('#log-find').addEventListener('input', narrow);
        periods.bind(main, { id: 'log-period', page: 'log', onChange: narrow });
        narrow();
    }

    /**
     * What a change log line changed: each field with its value before and after.
     *
     * @param {Object} line The log line, with before_json and after_json.
     * @returns {string} HTML; empty when the line holds no values.
     */
    function diffHtml(line) {
        const read = text => {
            try {
                const value = JSON.parse(text || 'null');
                return value && typeof value === 'object' ? value : {};
            } catch (err) {
                console.warn('log line holds no readable values', err);
                return {};
            }
        };
        const before = read(line.before_json);
        const after = read(line.after_json);
        const show = value =>
            value === null || value === undefined || value === ''
                ? T('word.nothing')
                : String(typeof value === 'object' ? JSON.stringify(value) : value);
        const items = Object.keys(Object.assign({}, before, after))
            .filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
            .map(key => {
                const was = key in before ? esc(show(before[key])) + ' \u2192 ' : '';
                return '<li><b>' + esc(key) + '</b>: ' + was + esc(show(after[key])) + '</li>';
            });
        if (items.length === 0) {
            return '';
        }
        return (
            '<details class="diff"><summary>' +
            esc(T(items.length === 1 ? 'log.field' : 'log.fields', { n: items.length })) +
            '</summary><ul>' +
            items.join('') +
            '</ul></details>'
        );
    }

    /**
     * The top of the EarthRanger page: what Rhino Manager does with EarthRanger, in plain
     * words, and the two parts of the page.
     *
     * @param {string} active The part shown: "er" (the rhino ID list) or "erform".
     * @returns {string} HTML.
     */
    function erHead(active) {
        const tab = (name, key) =>
            '<a href="#/' +
            name +
            '" class="tab' +
            (active === name ? ' on' : '') +
            '">' +
            esc(T(key)) +
            '</a>';
        const points = ['reads', 'list', 'form', 'asks', 'never']
            .map(key => '<li>' + esc(T('er.what.' + key)) + '</li>')
            .join('');
        return (
            '<div class="head"><div><h1>' +
            esc(T('er.title')) +
            '</h1><div class="muted">' +
            esc(T('er.lead')) +
            '</div></div></div><div class="card"><h3 style="margin-top:0">' +
            esc(T('er.whatTitle')) +
            '</h3><ul class="plain">' +
            points +
            '</ul></div><div class="tabs">' +
            tab('er', 'er.tab.list') +
            tab('erform', 'er.tab.form') +
            '</div>'
        );
    }

    /**
     * The mark on a button that changes EarthRanger.
     *
     * @returns {string} HTML.
     */
    function erMark() {
        return '<span class="er-mark">' + esc(T('er.mark')) + '</span>';
    }

    /**
     * What pressing the button on the rhino ID list will change in EarthRanger, value by value.
     *
     * @param {Object} plan The plan: field and changes.
     * @returns {string[]} One line per kind of change, naming every value.
     */
    function listEffects(plan) {
        const MAX_NAMED = 40;
        return ['add', 'set', 'off']
            .map(op => {
                const values = plan.changes.filter(c => c.op === op).map(c => c.display || c.value);
                if (values.length === 0) {
                    return '';
                }
                const named = values.slice(0, MAX_NAMED).join(', ');
                const more =
                    values.length > MAX_NAMED
                        ? ' ' + T('er.andMore', { n: values.length - MAX_NAMED })
                        : '';
                return T('er.will.' + op, {
                    field: plan.field,
                    n: values.length,
                    list: named + more
                });
            })
            .filter(Boolean);
    }

    /**
     * The EarthRanger page, part one: the list of rhino IDs field staff pick from in
     * EarthRanger, compared with the register, and the button that brings it in step.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageErList(main) {
        const plan = (await api('er_list', {})).data;
        const rows = plan.changes.map(c => [
            '<b>' + esc(T('plan.' + c.op)) + '</b>',
            '<span class="code">' + esc(c.value) + '</span>',
            esc(c.display),
            esc(T('er.why.' + c.op))
        ]);
        const inStep = state.erWrites && state.erWrites.list_ready;
        const body =
            plan.changes.length > 0
                ? '<p><b>' +
                  esc(T('er.list.differs', { n: plan.changes.length })) +
                  '</b></p>' +
                  table(['table.change', 'table.value', 'table.shownAs', 'table.why'], rows) +
                  '<div class="row end">' +
                  erMark() +
                  '<button class="primary" id="apply">' +
                  esc(T('er.apply', { n: plan.changes.length })) +
                  '</button></div>'
                : '<p class="tag ok">' + esc(T('er.matches')) + '</p>';
        main.innerHTML =
            erHead('er') +
            '<div class="card"><h2 style="margin-top:0">' +
            esc(T('er.list.title')) +
            '</h2><p>' +
            esc(T('er.list.what', { field: plan.field })) +
            '</p><p>' +
            esc(T('er.list.holds')) +
            '</p><p class="muted">' +
            esc(T(inStep ? 'er.list.auto' : 'er.list.byHand')) +
            '</p>' +
            body +
            '</div>';
        if ($('#apply')) {
            $('#apply').addEventListener('click', async () => {
                if (await confirmEr(listEffects(plan))) {
                    applyPlan(plan.confirm);
                } else {
                    banner(T('er.cancelled'));
                }
            });
        }
    }

    /**
     * Carry out the ER list plan.
     *
     * @param {string} token The plan's confirmation token.
     * @returns {Promise<void>} Done.
     */
    async function applyPlan(token) {
        const button = $('#apply');
        button.disabled = true;
        try {
            const done = (await api('er_list', { confirm: token })).data;
            const failed =
                done.failed.length > 0
                    ? ' ' + T('er.refused', { list: done.failed.join('; ') })
                    : '';
            banner(T('er.done', { n: done.done.length }) + failed, done.failed.length > 0);
            route();
        } catch (err) {
            banner(err.message, true);
            button.disabled = false;
        }
    }

    /** The settings shown on the Settings page, in groups. `t` is the kind of field. */
    const SETTING_GROUPS = [
        { title: 'settings.g.reserve', keys: ['RESERVE_NAME', 'TZ_OFFSET_HOURS', 'LANGUAGE'] },
        {
            title: 'settings.g.er',
            keys: [
                'RHINO_SIGHTING_TYPES',
                'RHINO_MORTALITY_EVENT_TYPE',
                'RHINO_ER_CHOICE_FIELD',
                'ER_LIST_WITH_CHANGES',
                'RHINO_SYNC_MINUTES'
            ]
        },
        {
            title: 'settings.g.checks',
            keys: [
                'RHINO_MAX_KMH',
                'NOTCH_PATTERN',
                'NOTCH_FROM_CLASS',
                'CALF_CODE_PATTERN',
                'DEHORN_FROM_CLASS',
                'DEHORN_INTERVAL_MONTHS'
            ]
        },
        {
            title: 'settings.g.backup',
            keys: ['RHINO_BACKUP_FOLDER', 'RHINO_BACKUP_HOUR', 'RHINO_BACKUP_KEEP']
        },
        { title: 'settings.g.signin', keys: ['SESSION_IDLE_MINUTES', 'OFFLINE_DAYS'] },
        { title: 'settings.g.observers', keys: ['RHINO_ONBEHALF_ACCOUNTS', 'RHINO_PRESENT_LABEL'] },
        { title: 'settings.g.ears', keys: ['EAR_SIDES'] },
        { title: 'settings.g.plugins', keys: ['RHINO_PLUGIN_BREPP'] },
        { title: 'settings.g.dashboard', keys: ['EMBED_ORIGINS'] },
        { title: 'settings.g.updates', keys: ['UPDATE_URL'] }
    ];
    /** Rows of a long table shown at a time. */
    const PAGE_ROWS = 50;
    /** How often the page asks whether EarthRanger can be reached. */
    const LINK_CHECK_MS = 60000;
    /** Actions that also change the rhino ID list in EarthRanger, once that list is in use. */
    const ER_LIST_ACTIONS = [
        'add',
        'notch',
        'change_code',
        'mortality',
        'removal',
        'reinstate',
        'delete'
    ];
    const LIST_SETTINGS = ['RHINO_ONBEHALF_ACCOUNTS', 'EMBED_ORIGINS'];
    const BOOL_SETTINGS = ['RHINO_PLUGIN_BREPP', 'ER_LIST_WITH_CHANGES'];
    /** How long the page waits for Rhino Manager to come back after a restart. */
    const RESTART_WAIT_MS = 12000;
    const NUMBER_SETTINGS = [
        'TZ_OFFSET_HOURS',
        'RHINO_SYNC_MINUTES',
        'RHINO_MAX_KMH',
        'RHINO_BACKUP_HOUR',
        'RHINO_BACKUP_KEEP',
        'SESSION_IDLE_MINUTES',
        'OFFLINE_DAYS',
        'DEHORN_INTERVAL_MONTHS'
    ];

    /**
     * One setting as a form field.
     *
     * @param {string} key The setting.
     * @param {Object} data Settings from the program (values, languages, age_classes).
     * @param {Object[]} forms EarthRanger's forms.
     * @returns {string} HTML.
     */
    function settingField(key, data, forms) {
        const value = data.values[key];
        const label =
            '<span class="label-line">' +
            esc(T('settings.f.' + key)) +
            shellUi.tip(T('settings.h.' + key)) +
            '</span>';
        const option = (v, text, chosen) => {
            return (
                '<option value="' +
                esc(v) +
                '"' +
                (chosen ? ' selected' : '') +
                '>' +
                esc(text) +
                '</option>'
            );
        };
        const formName = f =>
            (f.display || f.value) +
            ' (' +
            f.value +
            ')' +
            (f.active ? '' : ' – ' + T('settings.inactive'));
        let input;
        if (key === 'RHINO_SIGHTING_TYPES') {
            input =
                '<select name="' +
                key +
                '" multiple size="6">' +
                forms.map(f => option(f.value, formName(f), value.indexOf(f.value) >= 0)).join('') +
                '</select>';
        } else if (key === 'RHINO_MORTALITY_EVENT_TYPE') {
            input =
                '<select name="' +
                key +
                '">' +
                option('', T('settings.noForm'), !value) +
                forms.map(f => option(f.value, formName(f), value === f.value)).join('') +
                '</select>';
        } else if (key === 'LANGUAGE') {
            input =
                '<select name="' +
                key +
                '">' +
                data.languages.map(l => option(l, l, l === value)).join('') +
                '</select>';
        } else if (key === 'NOTCH_FROM_CLASS' || key === 'DEHORN_FROM_CLASS') {
            input =
                '<select name="' +
                key +
                '">' +
                data.age_classes.map(c => option(c, c, c === value)).join('') +
                '</select>';
        } else if (key === 'NOTCH_PATTERN') {
            input =
                '<select name="' +
                key +
                '">' +
                option('', T('notchPattern.none'), !value) +
                data.notch_patterns
                    .map(p => option(p, T('notchPattern.' + p), p === value))
                    .join('') +
                '</select>';
        } else if (key === 'EAR_SIDES') {
            input =
                '<select name="' +
                key +
                '">' +
                ['rhino', 'viewer']
                    .map(v => option(v, T('settings.earSides.' + v), v === value))
                    .join('') +
                '</select>';
        } else if (LIST_SETTINGS.indexOf(key) >= 0) {
            input =
                '<textarea name="' + key + '" rows="3">' + esc(value.join('\n')) + '</textarea>';
        } else if (BOOL_SETTINGS.indexOf(key) >= 0) {
            return (
                '<label class="check"><input type="checkbox" name="' +
                key +
                '"' +
                (value ? ' checked' : '') +
                '> ' +
                esc(T('settings.f.' + key)) +
                shellUi.tip(T('settings.h.' + key)) +
                '</label>'
            );
        } else {
            const type = NUMBER_SETTINGS.indexOf(key) >= 0 ? 'number' : 'text';
            input = '<input name="' + key + '" type="' + type + '" value="' + esc(value) + '">';
        }
        return '<label>' + label + input + '</label>';
    }

    /**
     * Read the settings form.
     *
     * @param {HTMLFormElement} formEl The form.
     * @returns {Object} Values by setting.
     */
    function readSettings(formEl) {
        const values = {};
        SETTING_GROUPS.forEach(group => {
            group.keys.forEach(key => {
                const el = formEl.elements[key];
                if (BOOL_SETTINGS.indexOf(key) >= 0) {
                    values[key] = el.checked;
                } else if (LIST_SETTINGS.indexOf(key) >= 0) {
                    values[key] = el.value.split('\n');
                } else if (el.multiple) {
                    values[key] = Array.from(el.selectedOptions).map(o => o.value);
                } else {
                    values[key] = NUMBER_SETTINGS.indexOf(key) >= 0 ? Number(el.value) : el.value;
                }
            });
        });
        return values;
    }

    /**
     * The result of a connection test, as a list.
     *
     * @param {Object} test { ok, checks }.
     * @returns {string} HTML.
     */
    function checksHtml(test) {
        return (
            '<ul class="checks">' +
            test.checks
                .map(c => {
                    return (
                        '<li class="' +
                        (c.ok ? 'ok' : 'bad') +
                        '"><b>' +
                        esc(c.name) +
                        '</b><br><span class="small">' +
                        esc(c.detail) +
                        '</span></li>'
                    );
                })
                .join('') +
            '</ul>'
        );
    }

    /**
     * Settings (superusers): how Rhino Manager behaves, the connection test, the backup and
     * the reserve boundary.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function pageSettings(main) {
        const data = (await api('settings_get')).data;
        let forms = [];
        let formsError = '';
        try {
            forms = (await api('er_forms')).data;
        } catch (err) {
            formsError = err.message;
        }
        const current = (await api('boundary_get')).data;
        const groups = SETTING_GROUPS.map(group => {
            return (
                '<div class="card"><h3 style="margin-top:0">' +
                esc(T(group.title)) +
                '</h3>' +
                group.keys.map(key => settingField(key, data, forms)).join('') +
                '</div>'
            );
        }).join('');
        const fixed =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('settings.g.connection')) +
            '</h3>' +
            '<dl class="facts"><dt>' +
            esc(T('settings.erAddress')) +
            '</dt><dd>' +
            esc(data.fixed.er_address) +
            '</dd>' +
            '<dt>' +
            esc(T('settings.dataFolder')) +
            '</dt><dd class="code">' +
            esc(data.fixed.data_folder) +
            '</dd>' +
            '<dt>' +
            esc(T('settings.lastBackup')) +
            '</dt><dd>' +
            esc(data.fixed.last_backup || T('word.noneYet')) +
            '</dd></dl>' +
            '<div class="row" style="margin-top:12px"><button type="button" id="test-er">' +
            esc(T('settings.testEr')) +
            '</button>' +
            '<button type="button" id="backup-now">' +
            esc(T('settings.backupNow')) +
            '</button></div>' +
            '<div id="er-test">' +
            (formsError ? '<p class="error">' + esc(formsError) + '</p>' : '') +
            '</div></div>';
        const boundary =
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('boundary.current')) +
            '</h3>' +
            (current
                ? '<p>' + boundaryFacts(current) + '</p>'
                : '<p class="muted">' + esc(T('boundary.none')) + '</p>') +
            '<p class="muted small">' +
            esc(T('boundary.help')) +
            '</p>' +
            '<div class="drop-zone" id="drop">' +
            '<input type="file" multiple accept=".zip,.kmz,.kml,.shp,.shx,.dbf,.prj,.cpg">' +
            '<b>' +
            esc(T('boundary.drop')) +
            '</b><span class="small muted">' +
            esc(T('boundary.dropHint')) +
            '</span></div>' +
            '<div id="preview" class="hidden" style="margin-top:14px">' +
            '<svg class="map" id="map-new"></svg><div id="new-facts"></div>' +
            '<div class="row end"><button type="button" class="primary" id="save-boundary">' +
            esc(T('boundary.save')) +
            '</button></div></div>' +
            '<p class="error" id="boundary-error"></p></div>';
        main.innerHTML =
            '<form id="settings-form"><div class="head"><div><h1>' +
            esc(T('settings.title')) +
            '</h1>' +
            '<div class="muted">' +
            esc(T('settings.intro')) +
            '</div></div>' +
            '<button type="submit" class="primary">' +
            esc(T('settings.save')) +
            '</button></div>' +
            '<div class="grid g2">' +
            groups +
            fixed +
            reachUi.card() +
            updatesCard() +
            boundary +
            '</div></form>';
        $('#settings-form').addEventListener('submit', async event => {
            event.preventDefault();
            try {
                await api('settings_set', { values: readSettings(event.target) });
                await afterSignin();
                await pageSettings(main);
                banner(T('settings.saved'), false);
            } catch (err) {
                banner(err.message, true);
            }
        });
        $('#test-er').addEventListener('click', async () => {
            $('#er-test').innerHTML = '<p class="muted">' + esc(T('setup.er.checking')) + '</p>';
            try {
                $('#er-test').innerHTML = checksHtml((await api('er_test')).data);
            } catch (err) {
                $('#er-test').innerHTML = '<p class="error">' + esc(err.message) + '</p>';
            }
        });
        $('#backup-now').addEventListener('click', async () => {
            try {
                banner(T('settings.backedUp', { file: (await api('backup')).data.file }), false);
            } catch (err) {
                banner(err.message, true);
            }
        });
        wireBoundaryUpload(main);
        wireUpdates();
        reachUi.wire(state.me.this_pc === true);
    }

    /**
     * The black rhino part, which the BREPP plug-in switches on. It is not built yet; the
     * page says what is coming.
     *
     * @param {Element} main Where to draw.
     * @returns {void}
     */
    function pageBlackRhino(main) {
        const parts = ['one', 'two', 'three', 'four'].map(
            n => '<p>' + esc(T('brepp.story.' + n)) + '</p>'
        );
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('brepp.title')) +
            '</h1><div class="muted">' +
            esc(T('brepp.sub')) +
            '</div></div><span class="tag warn">' +
            esc(T('brepp.tag')) +
            '</span></div><div class="card story">' +
            parts.join('') +
            '<p class="muted small">' +
            esc(T('brepp.switch')) +
            '</p></div>';
    }

    /**
     * After signing in: learn what Rhino Manager may change in EarthRanger and which
     * plug-ins are on, and show the link light.
     *
     * @returns {Promise<void>} Done.
     */
    async function afterSignin() {
        setLink(state.me.online !== false);
        state.erWrites = (await api('er_writes')).data;
        $all('.plugin-brepp').forEach(el => {
            el.classList.toggle('hidden', !state.erWrites.plugins.brepp);
        });
        pollJobs();
        alertsUi.start();
    }

    /**
     * The card on the Settings page for looking for and installing a new release.
     *
     * @returns {string} HTML.
     */
    function updatesCard() {
        return (
            '<div class="card"><h3 style="margin-top:0">' +
            esc(T('update.title')) +
            '</h3><p class="muted small">' +
            esc(T('update.help')) +
            '</p><div class="row"><button type="button" id="update-check">' +
            esc(T('update.check')) +
            '</button><button type="button" id="open-help">' +
            esc(T('nav.help')) +
            '</button></div><div id="update-result" style="margin-top:12px"></div></div>'
        );
    }

    /**
     * Run one step of an update, showing that it is busy and any refusal.
     *
     * @param {string} action The action to ask for.
     * @param {function(): Promise<void>} after What to do when it worked.
     * @returns {Promise<void>} Done.
     */
    async function updateStep(action, after) {
        const box = $('#update-result');
        box.innerHTML = '<p class="muted">' + esc(T('update.working')) + '</p>';
        try {
            const answer = (await api(action)).data;
            await after(answer);
        } catch (err) {
            box.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
        }
    }

    /**
     * Show what a check for updates found, with the button for the next step.
     *
     * @param {Object} found From update_check or update_status.
     * @returns {void}
     */
    function showUpdate(found) {
        const box = $('#update-result');
        const notes = (found.notes || []).map(n => '<li>' + esc(n) + '</li>').join('');
        const button = (id, key) => {
            return (
                '<button type="button" class="primary" id="' + id + '">' + esc(T(key)) + '</button>'
            );
        };
        let html = '<p>' + esc(T('update.current', { version: found.current })) + '</p>';
        if (found.failed) {
            html += '<p class="error">' + esc(T('update.failed', found.failed)) + '</p>';
        }
        if (found.staged) {
            html +=
                '<p>' +
                esc(T('update.staged', found.staged)) +
                '</p>' +
                button('update-restart', 'update.restart');
        } else if (found.newer) {
            html +=
                '<p><b>' +
                esc(T('update.newer', { version: found.latest })) +
                '</b></p><ul>' +
                notes +
                '</ul>' +
                button('update-install', 'update.install');
        } else if (found.latest) {
            html += '<p class="muted">' + esc(T('update.upToDate')) + '</p>';
        }
        box.innerHTML = html;
        if ($('#update-install')) {
            $('#update-install').addEventListener('click', () => {
                updateStep('update_install', async () =>
                    showUpdate((await api('update_status')).data)
                );
            });
        }
        if ($('#update-restart')) {
            $('#update-restart').addEventListener('click', () => {
                updateStep('update_restart', async () => {
                    box.innerHTML = '<p>' + esc(T('update.restarting')) + '</p>';
                    setTimeout(() => location.reload(), RESTART_WAIT_MS);
                });
            });
        }
    }

    /**
     * Wire the updates card on the Settings page.
     *
     * @returns {Promise<void>} Done.
     */
    async function wireUpdates() {
        $('#open-help').addEventListener('click', () => {
            location.hash = '#/help';
        });
        $('#update-check').addEventListener('click', () => updateStep('update_check', showUpdate));
        showUpdate((await api('update_status')).data);
    }

    /**
     * After a superuser signs in: say so when a newer release is out. Says nothing when
     * updates are not set up or the release page cannot be reached.
     *
     * @returns {Promise<void>} Done.
     */
    async function lookForUpdate() {
        if (!state.me || !state.me.superuser) {
            return;
        }
        try {
            const status = (await api('update_status')).data;
            if (status.url && status.has_key) {
                const found = (await api('update_check')).data;
                if (found.newer) {
                    banner(T('update.banner', { version: found.latest }), false);
                }
            }
        } catch (err) {
            console.warn('no update check', err);
        }
    }

    /**
     * Wire the boundary drop zone on the Settings page.
     *
     * @param {Element} main The page.
     * @returns {void}
     */
    function wireBoundaryUpload(main) {
        let files = null;
        window.RhinoBoundaryView.dropZone($('#drop'), async chosen => {
            $('#boundary-error').textContent = '';
            try {
                files = await window.RhinoBoundaryView.readFiles(chosen);
                const read = (await api('boundary', { files })).data;
                $('#preview').classList.remove('hidden');
                window.RhinoBoundaryView.draw($('#map-new'), read, await recentPoints());
                $('#new-facts').innerHTML = boundaryFacts(read);
            } catch (err) {
                $('#preview').classList.add('hidden');
                $('#boundary-error').textContent = err.message;
            }
        });
        $('#save-boundary').addEventListener('click', async () => {
            await api('boundary', { files, save: true });
            await pageSettings(main);
            banner(T('boundary.saved'), false);
        });
    }

    /**
     * Positions of the last year's sightings, to show on the boundary map.
     *
     * @returns {Promise<Array<number[]>>} Points [lon, lat].
     */
    async function recentPoints() {
        const from = new Date(Date.now() - 365 * MS_PER_DAY).toISOString().slice(0, 10);
        const list = (await api('sightings', { from, limit: 2000 })).data;
        return list.filter(x => !isMissing(x.lat) && !isMissing(x.lon)).map(x => [x.lon, x.lat]);
    }

    /**
     * The facts under a boundary map.
     *
     * @param {Object} b The boundary.
     * @returns {string} HTML.
     */
    function boundaryFacts(b) {
        const fmt = n => Number(n).toLocaleString(document.documentElement.lang || 'en-GB');
        return (
            '<div class="map-facts"><span>' +
            esc(T('boundary.area')) +
            ' <b>' +
            esc(fmt(b.hectares)) +
            ' ha</b></span>' +
            '<span>' +
            esc(T('boundary.points')) +
            ' <b>' +
            esc(fmt(b.points)) +
            '</b></span>' +
            '<span>' +
            esc(T('boundary.source')) +
            ' <b>' +
            esc(b.source) +
            '</b></span></div>'
        );
    }

    /* ---------- search ---------- */

    const SEARCH_DELAY_MS = 180;
    const QUICK = { rhinos: 6, sightings: 4, mortalities: 3, review: 3, log: 3 };
    const searchState = { timer: null, last: '', active: -1 };

    /**
     * Mark the searched words in a text.
     *
     * @param {string} text The text.
     * @param {string[]} words The words searched for.
     * @returns {string} HTML with <mark> around the words.
     */
    function highlight(text, words) {
        let html = esc(text || '');
        (words || [])
            .filter(w => w.length >= 2)
            .forEach(word => {
                const safe = esc(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                html = html.replace(new RegExp('(' + safe + ')', 'gi'), '<mark>$1</mark>');
            });
        return html;
    }

    /**
     * One search result line.
     *
     * @param {Object} hit { href, badge, title, sub }.
     * @param {string[]} words The words searched for.
     * @returns {string} HTML.
     */
    function hitHtml(hit, words) {
        return (
            '<a class="hit" href="' +
            hit.href +
            '"><span class="badge">' +
            esc(hit.badge) +
            '</span>' +
            '<span class="main"><span class="title">' +
            highlight(hit.title, words) +
            '</span>' +
            '<span class="sub">' +
            highlight(hit.sub, words) +
            '</span></span></a>'
        );
    }

    /**
     * Turn search results into lines, by kind.
     *
     * @param {Object} r The results.
     * @returns {Object<string, Object[]>} Lines by kind.
     */
    function searchLines(r) {
        return {
            rhinos: r.rhinos.map(x => ({
                href: '#/rhino/' + Number(x.id),
                badge: x.age_class || '–',
                title: x.name + (x.code ? ' · ' + x.code : ''),
                sub: [
                    T('sex.' + x.sex),
                    x.status === STATUS_ALIVE ? '' : T('status.' + x.status),
                    whyText(x),
                    x.last_seen ? T('search.lastSeen', { when: fmtDate(x.last_seen) }) : ''
                ]
                    .filter(Boolean)
                    .join(' · ')
            })),
            sightings: r.sightings.map(x => ({
                href: '#/rhino/' + (x.rhinos[0] ? Number(x.rhinos[0].rhino_id) : ''),
                badge: '◉',
                title: x.rhinos.map(y => y.name).join(', ') + ' · ' + fmtTime(x.time),
                sub: [x.location, x.reported_by, x.er_serial ? 'ER ' + x.er_serial : '']
                    .filter(Boolean)
                    .join(' · ')
            })),
            mortalities: r.mortalities.map(x => ({
                href: '#/rhino/' + Number(x.rhino_id),
                badge: '†',
                title: x.name + ' · ' + fmtDate(x.date_of_death),
                sub: [
                    x.cause,
                    x.cause_category ? T('cause.' + x.cause_category) : '',
                    x.case_number
                ]
                    .filter(Boolean)
                    .join(' · ')
            })),
            review: r.review.map(x => ({
                href: '#/review',
                badge: '?',
                title: 'ER ' + x.er_serial + (x.code_seen ? ' · ' + x.code_seen : ''),
                sub: [x.reason, x.location, fmtTime(x.time)].filter(Boolean).join(' · ')
            })),
            log: r.log.map(x => ({
                href: '#/log',
                badge: '≡',
                title: x.action,
                sub: [x.user_display || x.user_name, fmtUtc(x.at), x.reason]
                    .filter(Boolean)
                    .join(' · ')
            }))
        };
    }

    /**
     * Why a rhino matched, in words.
     *
     * @param {Object} x A rhino result.
     * @returns {string} e.g. "old ER value 237B".
     */
    function whyText(x) {
        if (x.why === 'oldCode' || x.why === 'nameClose' || x.why === 'mother') {
            return T('search.why.' + x.why, { detail: x.detail });
        }
        return '';
    }

    /**
     * Run a quick search while typing and show the top results under the box.
     *
     * @param {string} query What was typed.
     * @returns {Promise<void>} Done.
     */
    async function quickSearch(query) {
        const drop = $('#search-drop');
        if (query.trim().length < 2) {
            drop.classList.add('hidden');
            return;
        }
        searchState.last = query;
        const r = (await api('search', { q: query })).data;
        if (searchState.last !== query) {
            return;
        }
        const lines = searchLines(r);
        let html = '';
        Object.keys(QUICK).forEach(kind => {
            if (lines[kind].length > 0) {
                html +=
                    '<div class="group">' +
                    esc(T('search.group.' + kind)) +
                    '</div>' +
                    lines[kind]
                        .slice(0, QUICK[kind])
                        .map(hit => hitHtml(hit, r.words))
                        .join('');
            }
        });
        html = html || '<p class="muted" style="padding:10px">' + esc(T('search.none')) + '</p>';
        html +=
            '<a class="search-more" href="#/search/' +
            encodeURIComponent(query) +
            '">' +
            esc(T('search.all')) +
            '</a>';
        drop.innerHTML = html;
        drop.classList.remove('hidden');
        searchState.active = -1;
    }

    /**
     * The full search results page.
     *
     * @param {Element} main Where to draw.
     * @param {string} encoded The search, as in the address.
     * @returns {Promise<void>} Done.
     */
    async function pageSearch(main, encoded) {
        const query = decodeURIComponent(encoded || '');
        $('#search-input').value = query;
        const r = (await api('search', { q: query })).data;
        const lines = searchLines(r);
        let body = '';
        Object.keys(QUICK).forEach(kind => {
            if (lines[kind].length > 0) {
                body +=
                    '<h3>' +
                    esc(T('search.group.' + kind)) +
                    ' <span class="pill">' +
                    lines[kind].length +
                    '</span></h3>' +
                    '<div class="card" style="padding:8px">' +
                    lines[kind].map(hit => hitHtml(hit, r.words)).join('') +
                    '</div>';
            }
        });
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('search.title', { query })) +
            '</h1>' +
            understoodHtml(r) +
            '</div></div>' +
            (body || '<div class="card muted">' + esc(T('search.none')) + '</div>') +
            '<p class="small">' +
            esc(T('search.tips')) +
            '</p>';
    }

    /**
     * How the search was understood, as chips.
     *
     * @param {Object} r The results.
     * @returns {string} HTML.
     */
    function understoodHtml(r) {
        const u = r.understood || {};
        const chips = [];
        if (u.sex) {
            chips.push(T('sex.' + u.sex));
        }
        if (u.classes) {
            chips.push(T('search.f.classes', { list: u.classes.join(', ') }));
        }
        if (u.statuses) {
            chips.push(u.statuses.map(x => T('status.' + x)).join(' / '));
        }
        if (u.orphan) {
            chips.push(T('search.f.orphan'));
        }
        if (u.year) {
            chips.push(T('search.f.year', { year: u.year }));
        }
        if (u.notSeenDays) {
            chips.push(T('search.f.notSeen', { n: u.notSeenDays }));
        }
        Object.keys(u.fields || {}).forEach(k => chips.push(k + ': ' + u.fields[k]));
        const words = (r.words || []).map(w => '<span class="chip word">' + esc(w) + '</span>');
        if (chips.length === 0 && words.length === 0) {
            return '';
        }
        return (
            '<div class="understood"><span class="small muted">' +
            esc(T('search.understood')) +
            '</span>' +
            chips.map(c => '<span class="chip">' + esc(c) + '</span>').join('') +
            words.join('') +
            '</div>'
        );
    }

    /**
     * Keyboard use of the search box: arrows move through results, Enter opens one (or the
     * full results), Escape closes.
     *
     * @param {KeyboardEvent} event The key.
     * @returns {void}
     */
    function onSearchKey(event) {
        const hits = $all('#search-drop .hit');
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            searchState.active = Math.max(-1, Math.min(hits.length - 1, searchState.active + step));
            hits.forEach((h, i) => h.classList.toggle('active', i === searchState.active));
        } else if (event.key === 'Enter') {
            event.preventDefault();
            clearTimeout(searchState.timer);
            searchState.last = null;
            const chosen = hits[searchState.active];
            location.hash = chosen
                ? chosen.getAttribute('href')
                : '#/search/' + encodeURIComponent(event.target.value);
            closeSearch();
        } else if (event.key === 'Escape') {
            closeSearch();
            event.target.blur();
        }
    }

    /**
     * Close the quick results.
     *
     * @returns {void}
     */
    function closeSearch() {
        $('#search-drop').classList.add('hidden');
    }

    /**
     * Wire up the search box: typing, keys, Ctrl+K and "/" to jump to it.
     *
     * @returns {void}
     */
    function wireSearch() {
        const input = $('#search-input');
        input.addEventListener('input', () => {
            clearTimeout(searchState.timer);
            searchState.timer = setTimeout(() => {
                quickSearch(input.value).catch(err => banner(err.message, true));
            }, SEARCH_DELAY_MS);
        });
        input.addEventListener('keydown', onSearchKey);
        input.addEventListener('focus', () => {
            if (input.value.trim().length >= 2) {
                quickSearch(input.value).catch(err => banner(err.message, true));
            }
        });
        $('#search-drop').addEventListener('click', closeSearch);
        document.addEventListener('click', event => {
            if (!$('#search').contains(event.target)) {
                closeSearch();
            }
        });
        document.addEventListener('keydown', event => {
            const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
            const ctrlK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
            if (ctrlK || (event.key === '/' && !typing)) {
                event.preventDefault();
                input.focus();
                input.select();
            }
        });
    }

    /* ---------- pieces ---------- */

    /**
     * A figure tile.
     *
     * @param {*} n The figure.
     * @param {string} label What it counts.
     * @param {string|{variant: string, explain: string}} [how] "hero" for the main figure,
     *     and what the figure counts, shown behind an (i).
     * @returns {string} HTML.
     */
    function stat(n, label, how) {
        const o = typeof how === 'object' && how ? how : { variant: how };
        const variant = o.variant;
        const explain = o.explain;
        return (
            '<div class="stat fade-in' +
            (variant ? ' ' + variant : '') +
            '"><div class="n">' +
            esc(isMissing(n) ? 0 : n) +
            '</div><div class="l">' +
            esc(label) +
            (explain ? shellUi.tip(explain) : '') +
            '</div></div>'
        );
    }

    /**
     * A table. Headers are language keys; cells are HTML already escaped.
     *
     * @param {string[]} head Header keys.
     * @param {Array<string[]>} rows Cells.
     * @param {string} [emptyText] What to say when there are no rows ("none" when left out).
     * @returns {string} HTML.
     */
    function table(head, rows, emptyText) {
        const headHtml = head
            .map(h => '<th>' + (h === 'table.blank' ? '' : esc(T(h))) + '</th>')
            .join('');
        const empty =
            '<tr><td colspan="' +
            head.length +
            '" class="muted">' +
            esc(emptyText || T('word.none')) +
            '</td></tr>';
        const body = rows
            .map(
                r =>
                    '<tr>' +
                    r.map(c => '<td>' + (isMissing(c) ? '' : c) + '</td>').join('') +
                    '</tr>'
            )
            .join('');
        return (
            '<div class="tablewrap"><table><tr>' +
            headHtml +
            '</tr>' +
            (body || empty) +
            '</table></div>'
        );
    }

    /**
     * A sightings table.
     *
     * @param {Object[]} list Sightings.
     * @returns {string} HTML.
     */
    function sightTable(list) {
        const rows = list.map(s => [
            fmtTime(s.time),
            s.rhinos.map(x => rhinoLink(x.rhino_id, x.name)).join(', '),
            esc(
                s.rhinos
                    .map(x => x.condition)
                    .filter(c => !isMissing(c))
                    .join(', ')
            ),
            esc(s.location || ''),
            esc(s.activity || ''),
            esc(s.reported_by || ''),
            esc(s.er_serial || '')
        ]);
        return table(
            [
                'table.when',
                'table.rhinos',
                'table.condition',
                'table.place',
                'table.activity',
                'table.reportedBy',
                'table.erNo'
            ],
            rows
        );
    }

    /**
     * Rhinos as dropdown options.
     *
     * @param {boolean} onlyAlive Leave out rhinos no longer here.
     * @param {string} [sex] Only this sex.
     * @returns {Array<Array>} [value, label] pairs, starting with an empty choice.
     */
    function rhinoOptions(onlyAlive, sex) {
        const chosen = state.rhinos.filter(
            r => (!onlyAlive || r.status === STATUS_ALIVE) && (!sex || r.sex === sex)
        );
        return [['', '']].concat(
            chosen.map(r => [r.id, r.name + (r.code ? ' (' + r.code + ')' : '')])
        );
    }

    /**
     * Options from a list of values, labelled from the language file.
     *
     * @param {string[]} values The values.
     * @param {string} prefix Language key prefix, e.g. "cause.".
     * @returns {Array<Array>} [value, label] pairs.
     */
    function optionsFrom(values, prefix) {
        return values.map(v => [v, T(prefix + v)]);
    }

    /* ---------- background work and the progress window ---------- */

    /** How often the state of background work is asked for while some runs. */
    const JOB_POLL_BUSY_MS = 1200;
    /** How often it is asked for otherwise (work another person or the program started). */
    const JOB_POLL_IDLE_MS = 20000;
    /** How long a finished job stays in the bar. */
    const JOB_DONE_SHOWN_MS = 12000;
    /** How long the progress window stays open after the work finished well. */
    const PROGRESS_CLOSE_AFTER_MS = 1800;
    const jobsState = {
        list: [],
        shownKind: null,
        timer: null,
        waiting: new Map(),
        known: new Map(),
        reported: new Set()
    };

    /**
     * Words for a finished job, for the banner and the bar.
     *
     * @param {Object} job The job.
     * @returns {string} What came of it.
     */
    function jobOutcome(job) {
        if (job.error) {
            return T('jobs.failed', { label: job.label, error: job.error });
        }
        if (job.kind === 'sync' && job.result) {
            return T('msg.fetched', job.result);
        }
        return T('jobs.done', { label: job.label });
    }

    /**
     * Ask the program what work runs, update the bar and the progress window, and tell
     * those waiting for work that finished.
     *
     * @returns {Promise<void>} Done.
     */
    async function pollJobs() {
        clearTimeout(jobsState.timer);
        if (!state.me) {
            return;
        }
        try {
            jobsState.list = (await api('jobs')).data;
        } catch (err) {
            console.warn('background work could not be read', err);
        }
        jobsState.list.forEach(job => {
            const before = jobsState.known.get(job.id);
            jobsState.known.set(job.id, job.running);
            if (before === true && !job.running) {
                jobFinished(job);
            }
        });
        // work that started and ended between two looks: still told to those who wait
        jobsState.waiting.forEach((wait, kind) => {
            const done = jobsState.list.find(
                job =>
                    job.kind === kind &&
                    !job.running &&
                    Date.parse(job.finished) >= wait.since - JOB_POLL_BUSY_MS
            );
            if (done) {
                jobFinished(done);
            }
        });
        drawJobs();
        const busy = jobsState.list.some(job => job.running) || jobsState.waiting.size > 0;
        jobsState.timer = setTimeout(pollJobs, busy ? JOB_POLL_BUSY_MS : JOB_POLL_IDLE_MS);
    }

    /**
     * Work finished: tell the person and those waiting for it.
     *
     * @param {Object} job The job.
     * @returns {void}
     */
    function jobFinished(job) {
        if (job.id && jobsState.reported.has(job.id)) {
            return;
        }
        if (job.id) {
            jobsState.reported.add(job.id);
        }
        const words = jobOutcome(job);
        banner(words, Boolean(job.error));
        const waiting = jobsState.waiting.get(job.kind);
        if (waiting) {
            jobsState.waiting.delete(job.kind);
            waiting.resolvers.forEach(done => done(job));
        }
        if (jobsState.shownKind === job.kind && !$('#progress').classList.contains('hidden')) {
            if (job.error) {
                failProgress(words);
            } else {
                updateProgress(100, words);
                setTimeout(hideProgress, PROGRESS_CLOSE_AFTER_MS);
            }
        }
    }

    /**
     * The small bar in the header: what runs in the background, or what just finished.
     * Clicking it opens the progress window again.
     *
     * @returns {void}
     */
    function drawJobs() {
        const chip = $('#jobs-chip');
        const running = jobsState.list.find(job => job.running);
        const recent = jobsState.list.find(
            job => !job.running && Date.now() - Date.parse(job.finished) < JOB_DONE_SHOWN_MS
        );
        const job = running || recent;
        chip.classList.toggle('hidden', !job);
        if (!job) {
            return;
        }
        chip.classList.toggle('busy', Boolean(running));
        chip.classList.toggle('failed', !running && Boolean(job.error));
        chip.dataset.kind = job.kind;
        $('#jobs-text').textContent = running
            ? T('jobs.running', { label: job.label, percent: job.percent })
            : jobOutcome(job);
        chip.title = running ? job.step || job.label : jobOutcome(job);
        if (running && jobsState.shownKind === job.kind) {
            updateProgress(job.percent, job.step || job.label);
        }
    }

    /**
     * Wait for the work of one kind to end.
     *
     * @param {string} kind The kind of work.
     * @returns {Promise<Object>} The finished job.
     */
    function waitForJob(kind) {
        return new Promise(resolve => {
            const wait = jobsState.waiting.get(kind) || { since: Date.now(), resolvers: [] };
            wait.resolvers.push(resolve);
            jobsState.waiting.set(kind, wait);
        });
    }

    /**
     * Start a fetch of new sightings (or, when full, of every report again). The fetch runs
     * in the program; the progress window may be closed and the person can go on working.
     *
     * @param {boolean} [full] Read every report again.
     * @returns {Promise<Object|null>} The counts when it worked, null when it failed.
     */
    async function syncNow(full) {
        showProgress(T(full === true ? 'msg.rechecking' : 'msg.fetching'), 'sync');
        const finished = waitForJob('sync');
        api('sync', { full: full === true })
            .then(answer => {
                // the answer may come before the next look at the work: count it as the end
                const job = jobsState.list.find(x => x.kind === 'sync' && x.running);
                if (job) {
                    jobsState.known.set(job.id, false);
                }
                jobFinished(
                    Object.assign({ kind: 'sync', label: T('msg.fetching') }, job || {}, {
                        running: false,
                        error: null,
                        result: answer.data
                    })
                );
            })
            .catch(err => {
                if (!err.cut) {
                    // refused before it started (rights, no connection): nothing runs
                    jobFinished({ kind: 'sync', label: T('msg.fetching'), error: err.message });
                }
            });
        setTimeout(pollJobs, JOB_POLL_BUSY_MS / 2);
        const job = await finished;
        return job.error ? null : job.result;
    }

    /**
     * Draw the page again after background work, but only when the person is still on the
     * page that started it and has no form open, so their work is never swept away.
     *
     * @param {Promise<*>} work The work.
     * @returns {void}
     */
    function refreshWhenDone(work) {
        const here = location.hash;
        work.then(() => {
            if (location.hash === here && $('#modal').classList.contains('hidden')) {
                route();
            }
        });
    }

    /**
     * Show the progress window at nought.
     *
     * @param {string} step What is starting.
     * @param {string} [kind] The kind of background work the window follows.
     * @returns {void}
     */
    function showProgress(step, kind) {
        jobsState.shownKind = kind || null;
        $('#progress').classList.remove('hidden', 'failed');
        updateProgress(0, step);
    }

    /**
     * Open the progress window again for the work in the bar.
     *
     * @returns {void}
     */
    function reopenProgress() {
        const kind = $('#jobs-chip').dataset.kind;
        const job = jobsState.list.find(x => x.kind === kind);
        if (!job) {
            return;
        }
        showProgress(job.step || job.label, kind);
        if (job.running) {
            updateProgress(job.percent, job.step || job.label);
        } else if (job.error) {
            failProgress(jobOutcome(job));
        } else {
            updateProgress(100, jobOutcome(job));
        }
    }

    /**
     * Move the progress window on.
     *
     * @param {number} percent 0 to 100.
     * @param {string} step What is happening now.
     * @returns {void}
     */
    function updateProgress(percent, step) {
        const shown = Math.max(0, Math.min(100, Math.round(percent)));
        $('#progress-step').textContent = step;
        $('#progress-percent').textContent = shown + '%';
        $('#progress-bar').style.width = shown + '%';
        // the coloured logo is uncovered from the bottom up as the work goes on
        $('#progress-logo').style.clipPath = 'inset(' + (100 - shown) + '% 0 0 0)';
    }

    /**
     * Show a failure in the progress window; it stays until closed.
     *
     * @param {string} message What went wrong.
     * @returns {void}
     */
    function failProgress(message) {
        $('#progress').classList.add('failed');
        $('#progress-step').textContent = message;
    }

    /**
     * Close the progress window. The work carries on; the bar in the header shows it.
     *
     * @returns {void}
     */
    function hideProgress() {
        $('#progress').classList.add('hidden');
        drawJobs();
    }

    /**
     * Test the EarthRanger connection after signing in, and say so at once if part of it
     * does not work.
     *
     * @returns {Promise<void>} Done.
     */
    async function checkErAfterSignin() {
        try {
            const test = (await api('er_test')).data;
            const failed = test.checks.filter(c => !c.ok);
            if (failed.length > 0) {
                banner(
                    T('msg.erProblem', {
                        list: failed.map(c => c.name + ': ' + c.detail).join(' | ')
                    }),
                    true
                );
            }
        } catch (err) {
            banner(T('msg.erProblem', { list: err.message }), true);
        }
    }

    /* ---------- forms ---------- */

    /**
     * Draw one field of a form.
     *
     * @param {Object} f The field: k (name), l (label key), t (type), o (options), req, help, step.
     * @param {Object} values Current values.
     * @returns {string} HTML.
     */
    function fieldHtml(f, values) {
        if (f.t === 'note') {
            return '<div class="note">' + esc(f.text) + '</div>';
        }
        if (f.t === 'pre') {
            return '<pre class="preview">' + esc(f.text) + '</pre>';
        }
        if (f.t === 'link') {
            return '<a class="button-link" href="' + esc(f.href) + '">' + esc(f.text) + '</a>';
        }
        const value = isMissing(values[f.k]) ? '' : values[f.k];
        const label = esc(T(f.l, f.vars));
        if (f.t === 'checks') {
            const chosen = (Array.isArray(value) ? value : []).map(String);
            return (
                '<fieldset class="checks"><legend>' +
                label +
                (f.help ? shellUi.tip(T(f.help)) : '') +
                '</legend>' +
                '<div class="checks-list' +
                (f.o.length > 8 ? ' long' : '') +
                '">' +
                f.o
                    .map(
                        o =>
                            '<label class="check"><input type="checkbox" name="' +
                            f.k +
                            '" value="' +
                            esc(o[0]) +
                            '"' +
                            (chosen.indexOf(String(o[0])) >= 0 ? ' checked' : '') +
                            (o[2] ? ' disabled' : '') +
                            '> ' +
                            esc(o[1]) +
                            '</label>'
                    )
                    .join('') +
                '</div></fieldset>'
            );
        }
        if (f.t === 'check') {
            return (
                '<label class="check"><input type="checkbox" name="' +
                f.k +
                '"' +
                (value ? ' checked' : '') +
                '> ' +
                label +
                '</label>'
            );
        }
        const required = f.req ? ' required' : '';
        let input;
        if (f.t === 'select') {
            input =
                '<select name="' +
                f.k +
                '"' +
                required +
                '>' +
                f.o
                    .map(o => {
                        const selected = String(o[0]) === String(value) ? ' selected' : '';
                        return (
                            '<option value="' +
                            esc(o[0]) +
                            '"' +
                            selected +
                            '>' +
                            esc(o[1]) +
                            '</option>'
                        );
                    })
                    .join('') +
                '</select>';
        } else if (f.t === 'textarea') {
            input = '<textarea name="' + f.k + '">' + esc(value) + '</textarea>';
        } else {
            const step = f.step ? ' step="' + f.step + '"' : '';
            input =
                '<input name="' +
                f.k +
                '" type="' +
                (f.t || 'text') +
                '"' +
                step +
                ' value="' +
                esc(value) +
                '"' +
                required +
                '>';
        }
        // the explanation sits behind an (i) next to the field's name
        const help = f.help ? shellUi.tip(T(f.help)) : '';
        return (
            '<label><span class="label-line">' +
            label +
            (f.req ? ' *' : '') +
            help +
            '</span>' +
            input +
            '</label>'
        );
    }

    /**
     * Read the values of a form.
     *
     * @param {Object[]} fields The fields.
     * @returns {Object} Values by field name.
     */
    function readForm(fields) {
        const elements = $('#modal-form').elements;
        const out = {};
        fields
            .filter(f => f.k)
            .forEach(f => {
                const el = elements[f.k];
                if (f.t === 'checks') {
                    out[f.k] = $all('input[name="' + f.k + '"]:checked', $('#modal-form')).map(
                        box => box.value
                    );
                    return;
                }
                if (f.t === 'check') {
                    out[f.k] = el.checked;
                } else if (el.value === '') {
                    out[f.k] = null;
                } else {
                    out[f.k] = f.t === 'number' ? Number(el.value) : el.value;
                }
            });
        return out;
    }

    /**
     * Open a form in the pop-up.
     *
     * @param {Object} spec The form.
     * @param {string} spec.title Title.
     * @param {Object[]} spec.fields Fields (see fieldHtml).
     * @param {Object} spec.values Current values.
     * @param {string} [spec.ok] Label key of the button ("form.save" when left out).
     * @param {function(Object): Promise<void>} save Called with the values.
     * @returns {void}
     */
    function form(spec, save) {
        $('#modal-title').textContent = spec.title;
        $('#modal-error').textContent = '';
        $('#modal-ok').textContent = T(spec.ok || 'form.save');
        $('#modal-body').innerHTML = spec.fields.map(f => fieldHtml(f, spec.values)).join('');
        onSave = () => save(readForm(spec.fields));
        $('#modal').classList.remove('hidden');
        const first = $('#modal-body input, #modal-body select, #modal-body textarea');
        if (first) {
            first.focus();
        }
    }

    /**
     * Close the pop-up.
     *
     * @returns {void}
     */
    function closeForm() {
        $('#modal').classList.add('hidden');
    }

    /**
     * Save the pop-up form.
     *
     * @param {Event} event The submit event.
     * @returns {Promise<void>} Done.
     */
    async function onFormSubmit(event) {
        event.preventDefault();
        const ok = $('#modal-ok');
        ok.disabled = true;
        $('#modal-error').textContent = '';
        try {
            await onSave();
            closeForm();
        } catch (err) {
            $('#modal-error').textContent = err.message;
        } finally {
            ok.disabled = false;
        }
    }

    /**
     * The fields of a rhino's details.
     *
     * @param {boolean} isNew True when adding.
     * @returns {Object[]} Fields.
     */
    function rhinoFields(isNew) {
        const fields = [
            { k: 'name', l: 'field.name', req: true },
            { k: 'sex', l: 'field.sex', t: 'select', o: optionsFrom(['U', 'F', 'M'], 'sex.') },
            { k: 'dob', l: 'field.dob', t: 'date', help: 'help.dob' },
            {
                k: 'dob_precision',
                l: 'field.precision',
                t: 'select',
                o: optionsFrom(PRECISIONS, 'precision.')
            },
            { k: 'dob_text', l: 'field.dobText' },
            { k: 'mother_id', l: 'field.mother', t: 'select', o: rhinoOptions(false, 'F') },
            { k: 'mother_external', l: 'field.motherExternal' },
            { k: 'sire_id', l: 'field.father', t: 'select', o: rhinoOptions(false, 'M') },
            {
                k: 'origin',
                l: 'field.origin',
                t: 'select',
                o: optionsFrom(['born', 'introduced', 'unknown'], 'origin.')
            },
            { k: 'origin_text', l: 'field.originText' }
        ];
        if (isNew) {
            fields.push({ k: 'notch', l: 'field.notchNew' });
        }
        fields.push(
            { k: 'orphan', l: 'field.orphan', t: 'check' },
            { k: 'in_care', l: 'field.inCare', t: 'check' },
            { k: 'notes', l: 'field.notes', t: 'textarea' }
        );
        if (!isNew) {
            fields.push({ k: 'reason', l: 'field.changeReason' });
        }
        return fields;
    }

    /**
     * Open the add or edit form for a rhino.
     *
     * @param {Object|null} r The rhino, or null to add one.
     * @returns {void}
     */
    function formRhino(r) {
        if (!r) {
            const values = { sex: 'U', dob_precision: 'day', origin: 'born' };
            form({ title: T('form.addRhino'), fields: rhinoFields(true), values }, async v => {
                const made = await api('add', v);
                location.hash = '#/rhino/' + made.data.id;
            });
            return;
        }
        form(
            { title: T('form.editRhino', { name: r.name }), fields: rhinoFields(false), values: r },
            async v => {
                const changed = changedFields(v, r);
                if (Object.keys(changed).length === 0) {
                    throw new Error(T('msg.nothingChanged'));
                }
                await api('update', { id: r.id, fields: changed, reason: v.reason });
                route();
            }
        );
    }

    /**
     * The fields whose values differ from the rhino's.
     *
     * @param {Object} values The form's values.
     * @param {Object} r The rhino.
     * @returns {Object} Changed fields only.
     */
    function changedFields(values, r) {
        const out = {};
        Object.keys(values)
            .filter(k => k !== 'reason')
            .forEach(k => {
                const now = isMissing(values[k]) ? '' : String(values[k]);
                let before = isMissing(r[k]) ? '' : r[k];
                if (typeof values[k] === 'boolean') {
                    before = Boolean(r[k]);
                }
                if (now !== String(before)) {
                    out[k] = values[k];
                }
            });
        return out;
    }

    /**
     * Save a form's values for one rhino, then redraw.
     *
     * @param {string} action The action's name.
     * @param {Object} r The rhino.
     * @returns {function(Object): Promise<void>} The save function.
     */
    function saveFor(action, r) {
        return async values => {
            await api(action, Object.assign({ rhino_id: r.id }, values));
            route();
        };
    }

    const ACTIONS = {
        edit: r => formRhino(r),
        notch: r =>
            form(
                {
                    title: T('form.notch', { name: r.name }),
                    fields: [
                        { t: 'note', text: T('note.notch', { name: r.name, code: r.code || '' }) },
                        { k: 'date', l: 'field.date', t: 'date', req: true },
                        { k: 'notch', l: 'field.notch', req: true },
                        { k: 'left_ear', l: 'field.leftEar' },
                        { k: 'right_ear', l: 'field.rightEar' },
                        { k: 'vet', l: 'field.vet' },
                        { k: 'notes', l: 'field.notes', t: 'textarea' },
                        { k: 'override_reason', l: 'field.override' },
                        { k: 'outside_pattern', l: 'field.outsidePattern', t: 'check' }
                    ],
                    values: { date: today() }
                },
                async values => {
                    await api(
                        'notch',
                        Object.assign(
                            {
                                rhino_id: r.id,
                                immobilisation: { reason: 'notching', vet: values.vet }
                            },
                            values
                        )
                    );
                    route();
                }
            ),
        immo: r =>
            form(
                {
                    title: T('form.immobilisation', { name: r.name }),
                    fields: [
                        { k: 'date', l: 'field.date', t: 'date', req: true },
                        { k: 'reason', l: 'field.immoReason', req: true },
                        { k: 'vet', l: 'field.vet' },
                        { k: 'drugs', l: 'field.drugs' },
                        { k: 'outcome', l: 'field.outcome' },
                        { k: 'lat', l: 'field.lat', t: 'number', step: 'any' },
                        { k: 'lon', l: 'field.lon', t: 'number', step: 'any' },
                        { k: 'notes', l: 'field.notes', t: 'textarea' }
                    ],
                    values: { date: today() }
                },
                saveFor('immobilisation', r)
            ),
        intro: r =>
            form(
                {
                    title: T('form.introduction', { name: r.name }),
                    fields: [
                        { t: 'note', text: T('note.introduction') },
                        { k: 'date', l: 'field.arrived', t: 'date', req: true },
                        { k: 'source', l: 'field.source', req: true },
                        { k: 'source_id', l: 'field.idThere' },
                        { k: 'permit', l: 'field.permit' },
                        { k: 'moved_by', l: 'field.movedBy' },
                        { k: 'notes', l: 'field.notes', t: 'textarea' }
                    ],
                    values: { date: today() },
                    ok: 'form.record'
                },
                saveFor('introduction', r)
            ),
        dna: r =>
            form(
                {
                    title: T('form.dnaSample', { name: r.name }),
                    fields: [
                        { k: 'date', l: 'field.sampled', t: 'date', req: true },
                        {
                            k: 'kind',
                            l: 'field.sampleKind',
                            t: 'select',
                            o: optionsFrom(DNA_KINDS, 'dnaKind.')
                        },
                        { k: 'sample_number', l: 'field.sampleNumber' },
                        { k: 'lab', l: 'field.lab' },
                        { k: 'sent_on', l: 'field.sentOn', t: 'date' },
                        { k: 'result', l: 'field.result' },
                        { k: 'notes', l: 'field.notes', t: 'textarea' }
                    ],
                    values: { date: today(), kind: 'blood' },
                    ok: 'form.record'
                },
                saveFor('dna_sample', r)
            ),
        code: r =>
            form(
                {
                    title: T('form.changeCode', { name: r.name }),
                    fields: [
                        { t: 'note', text: T('note.changeCode') },
                        { k: 'code', l: 'field.newCode', req: true },
                        {
                            k: 'kind',
                            l: 'field.kind',
                            t: 'select',
                            o: optionsFrom(['calf', 'notch'], 'codeKind.')
                        },
                        { k: 'reason', l: 'field.reason', req: true }
                    ],
                    values: {
                        kind: r.codes.some(c => c.kind === 'notch' && !c.valid_to)
                            ? 'notch'
                            : 'calf'
                    }
                },
                saveFor('change_code', r)
            ),
        mort: r =>
            form(
                {
                    title: T(
                        r.status === STATUS_PRESUMED_DEAD ? 'form.confirmDeath' : 'form.mortality',
                        { name: r.name }
                    ),
                    fields: mortalityFields(r),
                    values: r.mortality
                        ? Object.assign({}, r.mortality, { presumed: false })
                        : { date_precision: 'day', cause_category: 'pending' },
                    ok: 'form.record'
                },
                saveFor('mortality', r)
            ),
        removal: r =>
            form(
                {
                    title: T('form.removal', { name: r.name }),
                    fields: [
                        { k: 'date', l: 'field.date', t: 'date', req: true },
                        {
                            k: 'kind',
                            l: 'field.kind',
                            t: 'select',
                            o: optionsFrom(REMOVAL_KINDS, 'removal.')
                        },
                        { k: 'destination', l: 'field.destination' },
                        { k: 'permit', l: 'field.permit' },
                        { k: 'notes', l: 'field.notes', t: 'textarea' }
                    ],
                    values: { date: today() },
                    ok: 'form.record'
                },
                saveFor('removal', r)
            ),
        reinstate: r =>
            form(
                {
                    title: T('form.reinstate', { name: r.name }),
                    fields: [
                        { t: 'note', text: T('note.reinstate') },
                        { k: 'reason', l: 'field.reinstateReason', req: true }
                    ],
                    values: {},
                    ok: 'form.reinstateButton'
                },
                saveFor('reinstate', r)
            ),
        del: r =>
            form(
                {
                    title: T('form.delete', { name: r.name }),
                    fields: [
                        { t: 'note', text: T('note.delete') },
                        { k: 'reason', l: 'field.reason', req: true },
                        { k: 'confirm', l: 'field.confirmNumber', vars: { id: r.id }, req: true }
                    ],
                    values: {},
                    ok: 'form.deleteButton'
                },
                async values => {
                    await api('delete', {
                        entity: 'rhino',
                        id: r.id,
                        confirm: values.confirm,
                        reason: values.reason
                    });
                    location.hash = '#/animals';
                }
            )
    };

    /**
     * The fields of a mortality.
     *
     * @param {Object} r The rhino.
     * @returns {Object[]} Fields.
     */
    function mortalityFields(r) {
        return [
            { t: 'note', text: T('note.mortality', { name: r.name }) },
            { k: 'presumed', l: 'field.presumed', t: 'check' },
            { k: 'date_of_death', l: 'field.dateOfDeathOrLast', t: 'date', req: true },
            {
                k: 'date_precision',
                l: 'field.precision',
                t: 'select',
                o: optionsFrom(PRECISIONS, 'precision.')
            },
            { k: 'date_found', l: 'field.dateFound', t: 'date' },
            {
                k: 'cause_category',
                l: 'field.cause',
                t: 'select',
                o: optionsFrom(CAUSES, 'cause.')
            },
            { k: 'cause', l: 'field.causeWords' },
            { k: 'pm_conducted', l: 'field.pmDone', t: 'check' },
            { k: 'pm_by', l: 'field.pmBy' },
            { k: 'area', l: 'field.place' },
            { k: 'lat', l: 'field.lat', t: 'number', step: 'any' },
            { k: 'lon', l: 'field.lon', t: 'number', step: 'any' },
            {
                k: 'horns_recovered',
                l: 'field.horns',
                t: 'select',
                o: [
                    ['', T('word.notKnown')],
                    ['1', T('word.yes')],
                    ['0', T('word.no')]
                ]
            },
            { k: 'horn_details', l: 'field.hornDetails', t: 'textarea' },
            { k: 'case_number', l: 'field.caseNumber' },
            { k: 'notes', l: 'field.notes', t: 'textarea' }
        ];
    }

    /* ---------- wiring ---------- */

    $('#signin-form').addEventListener('submit', onSignin);
    $('#pin-form').addEventListener('submit', onPin);
    $('#pin-back').addEventListener('click', event => {
        event.preventDefault();
        showSignin('');
    });
    $('#signout').addEventListener('click', onSignout);
    $('#modal-cancel').addEventListener('click', closeForm);
    $('#progress-close').addEventListener('click', hideProgress);
    $('#progress-hide').addEventListener('click', hideProgress);
    $('#jobs-chip').addEventListener('click', reopenProgress);
    document.addEventListener('click', event => {
        const heading = event.target.closest ? event.target.closest('#main th') : null;
        if (heading && !heading.querySelector('input') && heading.textContent.trim()) {
            sortTable(heading);
        }
    });
    watchLink();
    $('#modal-form').addEventListener('submit', onFormSubmit);
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closeForm();
        }
    });
    window.addEventListener('hashchange', route);
    // whatever page draws a long table, it is shown in pages
    new window.MutationObserver(() => pageLongTables($('#main'))).observe($('#main'), {
        childList: true,
        subtree: true
    });
    wireSearch();
    shellUi.wire();
    if (window.self !== window.top) {
        // shown inside a dashboard: leave the room to the dashboard's own heading
        document.body.classList.add('embedded');
        window.addEventListener('message', event => {
            // the dashboard signs its people out when they are idle; follow it
            const fromDashboard = event.source === window.parent;
            if (fromDashboard && event.data === 'rhino-manager:sign-out' && state.me) {
                $('#signout').click();
            }
        });
    }
    boot();
})();
