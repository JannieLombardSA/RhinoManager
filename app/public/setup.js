'use strict';
/**
 * Rhino Manager: the first-time setup page.
 *
 * Asks the questions in plain words, checks the EarthRanger address and superuser account and
 * the backup folder as they are filled in, then sends everything to the program, which writes
 * the settings and makes the register. The register key is shown once at the end, with Copy
 * and Save buttons; the page will not move on until the person ticks that it is kept safe.
 *
 * The password is sent only to the program on this PC, which passes it to EarthRanger.
 */
(function rhinoManagerSetup() {
    const ZONES = [0, 1, 2, 3, 4];
    const KEY_FILE_NAME = 'rhino-manager-key.txt';
    const state = { text: {}, erOk: false, seed: null, seedName: '', key: '', boundaryFiles: null };

    /**
     * The first element matching a selector.
     *
     * @param {string} selector CSS selector.
     * @returns {Element|null} The element.
     */
    function $(selector) {
        return document.querySelector(selector);
    }

    /**
     * Text from the language file, with {name} placeholders filled in.
     *
     * @param {string} key Key without the "ui." prefix.
     * @param {Object} [vars] Values for the placeholders.
     * @returns {string} The text.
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
     * Send a request to the program's setup.
     *
     * @param {string} step "status", "er", "folder" or "finish".
     * @param {Object} [body] What to send.
     * @returns {Promise<Object>} The answer.
     */
    async function ask(step, body) {
        const res = await fetch('api/setup/' + step, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {})
        });
        return res.json();
    }

    /**
     * Show a result next to a button.
     *
     * @param {string} selector The result element.
     * @param {string} message Text.
     * @param {boolean} ok True for good news.
     * @returns {void}
     */
    function result(selector, message, ok) {
        const el = $(selector);
        el.textContent = message;
        el.className = 'result ' + (ok ? 'ok' : 'bad');
    }

    /**
     * Put the words into every element marked data-t or data-t-placeholder.
     *
     * @returns {void}
     */
    function fillWords() {
        document.querySelectorAll('[data-t]').forEach(el => {
            el.textContent = T(el.getAttribute('data-t'));
        });
        document.querySelectorAll('[data-t-placeholder]').forEach(el => {
            el.setAttribute('placeholder', T(el.getAttribute('data-t-placeholder')));
        });
        document.title = T('setup.title');
    }

    /**
     * Fill a dropdown.
     *
     * @param {string} selector The select element.
     * @param {Array<Array>} options [value, label] pairs.
     * @param {*} chosen The value to select.
     * @returns {void}
     */
    function fillSelect(selector, options, chosen) {
        $(selector).innerHTML = '';
        options.forEach(option => {
            const el = document.createElement('option');
            el.value = String(option[0]);
            el.textContent = option[1];
            el.selected = String(option[0]) === String(chosen);
            $(selector).appendChild(el);
        });
    }

    /**
     * A time-zone label, e.g. "UTC+2 (Botswana, South Africa)".
     *
     * @param {number} hours Hours ahead of UTC.
     * @returns {string} The label.
     */
    function zoneLabel(hours) {
        const sign = hours >= 0 ? '+' : '-';
        const name = T('setup.zone.' + String(hours));
        return (
            'UTC' +
            sign +
            Math.abs(hours) +
            (name.indexOf('setup.zone.') === 0 ? '' : ' (' + name + ')')
        );
    }

    /**
     * Load the words and the program's suggestions, then show the form.
     *
     * @returns {Promise<void>} Done.
     */
    async function boot() {
        const words = await (await fetch('api/text')).json();
        state.text = words.text || {};
        fillWords();
        const status = await ask('status');
        if (!status.ok) {
            $('#setup-form').classList.add('hidden');
            $('#setup-error').textContent = status.error;
            return;
        }
        const zones =
            ZONES.indexOf(status.offset_hours) >= 0 ? ZONES : ZONES.concat([status.offset_hours]);
        fillSelect(
            '#zone',
            zones.map(h => [h, zoneLabel(h)]),
            status.offset_hours
        );
        fillSelect(
            '#language',
            status.languages.map(code => [code, T('setup.language.' + code)]),
            'en-GB'
        );
        status.folders.forEach(folder => {
            const option = document.createElement('option');
            option.value = folder;
            $('#folder-list').appendChild(option);
        });
        $('#shortcut-step').classList.toggle('hidden', !status.windows);
    }

    /**
     * The form's values.
     *
     * @returns {Object} Values by field name.
     */
    function values() {
        const form = $('#setup-form');
        const out = {};
        Array.from(form.elements)
            .filter(el => el.name)
            .forEach(el => {
                out[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
            });
        out.password = form.elements.password.value;
        return out;
    }

    /**
     * Check the EarthRanger address and account.
     *
     * @returns {Promise<boolean>} True when they work.
     */
    async function checkEr() {
        const v = values();
        result('#er-result', T('setup.er.checking'), true);
        const answer = await ask('er', {
            address: v.address,
            username: v.username,
            password: v.password
        });
        state.erOk = answer.ok;
        result(
            '#er-result',
            answer.ok ? T('setup.er.ok', { name: answer.name }) : answer.error,
            answer.ok
        );
        showChecks(answer);
        return answer.ok;
    }

    /**
     * List every part of the EarthRanger connection that was tested, so a fault shows here
     * and not later in the middle of work.
     *
     * @param {Object} answer The program's answer (checks, all_ok).
     * @returns {void}
     */
    function showChecks(answer) {
        const list = $('#er-checks');
        list.textContent = '';
        (answer.checks || []).forEach(check => {
            const item = document.createElement('li');
            item.className = check.ok ? 'ok' : 'bad';
            const name = document.createElement('b');
            name.textContent = check.name;
            const detail = document.createElement('span');
            detail.className = 'small';
            detail.textContent = check.detail;
            item.append(name, document.createElement('br'), detail);
            list.appendChild(item);
        });
        const note = $('#er-checks-note');
        note.textContent = answer.ok && !answer.all_ok ? T('setup.er.partly') : '';
    }

    /**
     * Check the backup folder.
     *
     * @returns {Promise<boolean>} True when it can be written to.
     */
    async function checkFolder() {
        const answer = await ask('folder', { folder: $('#backup-folder').value.trim() });
        result('#folder-result', answer.ok ? T('setup.backup.ok') : answer.error, answer.ok);
        return answer.ok;
    }

    /**
     * Read the chosen seed file in the browser.
     *
     * @returns {Promise<void>} Done.
     */
    async function readSeed() {
        const file = $('#seed').files[0];
        state.seed = null;
        state.seedName = '';
        if (!file) {
            $('#seed-result').textContent = '';
            return;
        }
        try {
            const seed = JSON.parse(await file.text());
            if (!Array.isArray(seed.rhinos)) {
                throw new Error(T('setup.seed.notSeed'));
            }
            state.seed = seed;
            state.seedName = file.name;
            const events = Array.isArray(seed.events) ? seed.events.length : 0;
            $('#seed-result').textContent = T('setup.seed.ready', {
                rhinos: seed.rhinos.length,
                events
            });
        } catch (err) {
            $('#seed-result').textContent = T('setup.seed.bad', { reason: err.message });
        }
    }

    /**
     * Read the boundary files chosen, and show the outline so it can be checked.
     *
     * @param {FileList} files The files.
     * @returns {Promise<void>} Done.
     */
    async function readBoundary(files) {
        $('#boundary-error').textContent = '';
        const uploads = await window.RhinoBoundaryView.readFiles(files);
        const answer = await ask('boundary', { files: uploads });
        if (!answer.ok) {
            state.boundaryFiles = null;
            $('#boundary-preview').classList.add('hidden');
            $('#boundary-error').textContent = answer.error;
            return;
        }
        state.boundaryFiles = uploads;
        $('#boundary-preview').classList.remove('hidden');
        window.RhinoBoundaryView.draw($('#boundary-map'), answer.boundary);
        const b = answer.boundary;
        $('#boundary-facts').textContent = T('setup.boundary.facts', {
            hectares: Number(b.hectares).toLocaleString('en-GB'),
            points: b.points,
            source: b.source
        });
    }

    /**
     * Finish setup.
     *
     * @param {Event} event The submit event.
     * @returns {Promise<void>} Done.
     */
    async function onFinish(event) {
        event.preventDefault();
        const button = $('#finish');
        $('#setup-error').textContent = '';
        button.disabled = true;
        button.textContent = T('setup.finishing');
        try {
            if (!state.erOk && !(await checkEr())) {
                throw new Error(T('setup.err.checkErFirst'));
            }
            if ($('#backup').checked && !(await checkFolder())) {
                throw new Error(T('setup.err.checkFolderFirst'));
            }
            const body = Object.assign(values(), {
                seed: state.seed,
                seed_name: state.seedName,
                boundary_files: state.boundaryFiles
            });
            const answer = await ask('finish', body);
            if (!answer.ok) {
                throw new Error(answer.error);
            }
            showDone(answer);
        } catch (err) {
            $('#setup-error').textContent = err.message;
            button.disabled = false;
            button.textContent = T('setup.finish');
        }
    }

    /**
     * Show the key and what happened.
     *
     * @param {Object} answer The program's answer.
     * @returns {void}
     */
    function showDone(answer) {
        state.key = answer.key;
        $('#setup-form').classList.add('hidden');
        $('#done').classList.remove('hidden');
        $('#key').textContent = answer.key;
        const notes = [];
        if (answer.imported) {
            notes.push(T('setup.done.imported', answer.imported));
            notes.push(T('setup.done.deleteSeed'));
        }
        (answer.warnings || []).forEach(w => notes.push(w));
        $('#done-notes').innerHTML = '';
        notes.forEach(note => {
            const li = document.createElement('li');
            li.textContent = note;
            $('#done-notes').appendChild(li);
        });
        window.scrollTo(0, 0);
    }

    /**
     * Copy the key to the clipboard.
     *
     * @returns {Promise<void>} Done.
     */
    async function copyKey() {
        try {
            await navigator.clipboard.writeText(state.key);
            result('#key-result', T('setup.done.copied'), true);
        } catch {
            result('#key-result', T('setup.done.copyFailed'), false);
        }
    }

    /**
     * Save the key as a text file (for a USB stick).
     *
     * @returns {void}
     */
    function saveKey() {
        const content = T('setup.done.keyFileHeading') + '\r\n\r\n' + state.key + '\r\n';
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
        link.download = KEY_FILE_NAME;
        document.body.appendChild(link);
        link.click();
        link.remove();
        result('#key-result', T('setup.done.saved'), true);
    }

    $('#check-er').addEventListener('click', checkEr);
    $('#check-folder').addEventListener('click', checkFolder);
    $('#seed').addEventListener('change', readSeed);
    $('#backup').addEventListener('change', event => {
        $('#backup-fields').classList.toggle('hidden', !event.target.checked);
    });
    window.RhinoBoundaryView.dropZone($('#boundary-drop'), readBoundary);
    $('#boundary-clear').addEventListener('click', () => {
        state.boundaryFiles = null;
        $('#boundary-preview').classList.add('hidden');
    });
    ['address', 'username', 'password'].forEach(name => {
        $('#setup-form').elements[name].addEventListener('input', () => {
            state.erOk = false;
        });
    });
    $('#setup-form').addEventListener('submit', onFinish);
    $('#copy-key').addEventListener('click', copyKey);
    $('#save-key').addEventListener('click', saveKey);
    $('#key-kept').addEventListener('change', event => {
        $('#open').disabled = !event.target.checked;
    });
    $('#open').addEventListener('click', () => {
        location.href = '/';
    });
    boot().catch(err => {
        $('#setup-error').textContent = err.message;
    });
})();
