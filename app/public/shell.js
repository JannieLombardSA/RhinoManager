'use strict';
/**
 * Rhino Manager: the frame around every page.
 *
 * The sidebar can be pinned open or folded to a row of icons, and each person's choice is
 * kept in the browser. The status bar shows the link to EarthRanger, the last fetch and the
 * last backup. Explanations sit behind an (i) beside a word instead of under it. A right click
 * on a rhino offers what can be done with it, and a few keys move between pages.
 */
window.RhinoShell = function shell(deps) {
    const { T, esc, $, $all } = deps;
    const WIDE_MIN = 1100;
    const PHONE_MAX = 760;
    const KEY_WAIT_MS = 1200;
    const TIP_GAP = 8;
    /** "g" then a letter opens a page. */
    const GO_KEYS = {
        o: 'overview',
        a: 'animals',
        f: 'family',
        s: 'sightings',
        r: 'review',
        n: 'fieldwork',
        p: 'printouts',
        m: 'map',
        t: 'stats',
        l: 'log',
        h: 'help'
    };
    const side = { pinned: true, open: false, user: '' };
    let goPending = 0;
    let tipFor = null;

    /* ---------- the sidebar ---------- */

    /**
     * Where this person's sidebar choice is kept.
     *
     * @returns {string} The storage key.
     */
    function storeKey() {
        return 'rhino-manager.sidebar.' + (side.user || 'anyone');
    }

    /**
     * Read the person's sidebar choice. Browser storage may be switched off; then the
     * sidebar is pinned on wide screens.
     *
     * @param {string} user The signed-in person.
     * @returns {void}
     */
    function loadSide(user) {
        side.user = user;
        side.pinned = window.innerWidth >= WIDE_MIN;
        try {
            const kept = window.localStorage.getItem(storeKey());
            if (kept === 'pinned' || kept === 'folded') {
                side.pinned = kept === 'pinned';
            }
        } catch {
            // no storage: keep the default
        }
        side.open = false;
        showSide();
    }

    /**
     * Keep the person's sidebar choice.
     *
     * @returns {void}
     */
    function saveSide() {
        try {
            window.localStorage.setItem(storeKey(), side.pinned ? 'pinned' : 'folded');
        } catch {
            // no storage: the choice lasts until the page is closed
        }
    }

    /**
     * Show the sidebar as chosen: pinned open, folded to icons, or opened over the page.
     *
     * @returns {void}
     */
    function showSide() {
        const app = $('#app');
        const phone = window.innerWidth <= PHONE_MAX;
        app.classList.toggle('side-pinned', side.pinned && !phone);
        app.classList.toggle('side-folded', !side.pinned && !phone);
        app.classList.toggle('side-open', side.open);
        $('#side-pin').setAttribute('aria-pressed', String(side.pinned));
        $('#side-pin').title = T(side.pinned ? 'shell.unpin' : 'shell.pin');
        // folded, each icon says its name when pointed at
        $all('#nav a').forEach(a => {
            const label = a.querySelector('.label');
            const named = !side.pinned || phone;
            a.title = named && label ? label.textContent : '';
        });
    }

    /**
     * Open or close the sidebar. Pinned on a wide screen, the menu button folds it.
     *
     * @returns {void}
     */
    function toggleSide() {
        if (side.pinned && window.innerWidth > PHONE_MAX) {
            side.pinned = false;
            side.open = false;
            saveSide();
        } else {
            side.open = !side.open;
        }
        showSide();
    }

    /**
     * Pin the sidebar open, or let it fold.
     *
     * @returns {void}
     */
    function togglePin() {
        side.pinned = !side.pinned;
        side.open = false;
        saveSide();
        showSide();
    }

    /**
     * After moving to another page: an unpinned sidebar closes again.
     *
     * @returns {void}
     */
    function afterRoute() {
        if (side.open) {
            side.open = false;
            showSide();
        }
        hideMenu();
        hideTip();
    }

    /* ---------- the status bar ---------- */

    /**
     * Show whether EarthRanger can be reached.
     *
     * @param {boolean} online True when it answers.
     * @returns {void}
     */
    function setLink(online) {
        $('#status-dot').classList.toggle('off', !online);
        $('#status-link').textContent = T(online ? 'link.onShort' : 'link.offShort');
    }

    /**
     * Show the last fetch and the last backup.
     *
     * @param {{last_sync: string, last_backup: string}} s The summary.
     * @param {function(string): string} fmt Formats a time.
     * @returns {void}
     */
    function setFigures(s, fmt) {
        $('#status-fetch').textContent = T('shell.lastFetch', {
            at: s.last_sync ? fmt(s.last_sync) : T('word.notYet')
        });
        $('#status-backup').textContent = T('shell.lastBackup', {
            at: s.last_backup ? fmt(s.last_backup) : T('word.noneYet')
        });
    }

    /* ---------- explanations behind (i) ---------- */

    /**
     * The (i) button that shows an explanation when pointed at, focused or tapped.
     *
     * @param {string} text The explanation.
     * @returns {string} HTML.
     */
    function tip(text) {
        if (!text) {
            return '';
        }
        return (
            '<button type="button" class="tip-i" data-tip="' +
            esc(text) +
            '" aria-label="' +
            esc(text) +
            '">i</button>'
        );
    }

    /**
     * Show an explanation next to its (i).
     *
     * @param {Element} el The (i) or any element with data-tip.
     * @returns {void}
     */
    function showTip(el) {
        const bubble = $('#tip');
        bubble.textContent = el.dataset.tip;
        bubble.classList.remove('hidden');
        const r = el.getBoundingClientRect();
        const b = bubble.getBoundingClientRect();
        let left = r.right + TIP_GAP;
        let top = r.top + r.height / 2 - b.height / 2;
        if (left + b.width > window.innerWidth - TIP_GAP) {
            left = Math.max(TIP_GAP, r.left + r.width / 2 - b.width / 2);
            top = r.bottom + TIP_GAP;
        }
        if (top + b.height > window.innerHeight - TIP_GAP) {
            top = r.top - b.height - TIP_GAP;
        }
        bubble.style.left = Math.max(TIP_GAP, left) + 'px';
        bubble.style.top = Math.max(TIP_GAP, top) + 'px';
        tipFor = el;
    }

    /**
     * Hide the explanation.
     *
     * @returns {void}
     */
    function hideTip() {
        $('#tip').classList.add('hidden');
        tipFor = null;
    }

    /**
     * Make every (i) on every page work, now and later.
     *
     * @returns {void}
     */
    function wireTips() {
        const near = event => (event.target.closest ? event.target.closest('[data-tip]') : null);
        document.addEventListener('mouseover', event => {
            const el = near(event);
            if (el && el !== tipFor) {
                showTip(el);
            } else if (!el && tipFor && !tipFor.matches(':focus')) {
                hideTip();
            }
        });
        document.addEventListener('focusin', event => {
            const el = near(event);
            if (el) {
                showTip(el);
            }
        });
        document.addEventListener('focusout', () => hideTip());
        document.addEventListener('click', event => {
            const el = near(event);
            if (el && el.classList.contains('tip-i')) {
                // a tap on a phone shows it, a second tap hides it
                event.preventDefault();
                if (tipFor === el) {
                    hideTip();
                } else {
                    showTip(el);
                }
            }
        });
        window.addEventListener('scroll', hideTip, true);
    }

    /* ---------- right-click menus ---------- */

    /**
     * Hide the right-click menu.
     *
     * @returns {void}
     */
    function hideMenu() {
        $('#ctx-menu').classList.add('hidden');
    }

    /**
     * The rhino a right click was on, if any: a link to its page, or a row that names it.
     *
     * @param {Element} target What was clicked.
     * @returns {{id: string, name: string, code: string}|null} The rhino.
     */
    function rhinoAt(target) {
        const row = target.closest('[data-rhino]');
        if (row) {
            return {
                id: row.dataset.rhino,
                name: row.dataset.name || '',
                code: row.dataset.code || ''
            };
        }
        const link = target.closest('a[href^="#/rhino/"]');
        if (link) {
            const tr = link.closest('tr');
            const code = tr ? tr.querySelector('.code') : null;
            return {
                id: link.getAttribute('href').split('/')[2],
                name: link.textContent.trim(),
                code: code ? code.textContent.trim() : ''
            };
        }
        return null;
    }

    /**
     * Copy words to the clipboard.
     *
     * @param {string} text The words.
     * @returns {void}
     */
    function copy(text) {
        if (window.navigator.clipboard) {
            window.navigator.clipboard
                .writeText(text)
                .then(() => deps.banner(T('shell.copied', { text }), false))
                .catch(() => deps.banner(T('shell.notCopied'), true));
        }
    }

    /**
     * Show the menu for a rhino where it was right-clicked.
     *
     * @param {MouseEvent} event The right click.
     * @returns {void}
     */
    function onContextMenu(event) {
        const rhino = event.target.closest ? rhinoAt(event.target) : null;
        if (!rhino || !/^\d+$/.test(rhino.id)) {
            return;
        }
        event.preventDefault();
        const items = [
            ['#/rhino/' + rhino.id, T('shell.ctx.open', { name: rhino.name }), 'Enter'],
            ['#/ears/' + rhino.id, T('shell.ctx.ears'), ''],
            ['#/family/' + rhino.id, T('shell.ctx.family'), ''],
            ['#/sightings/' + rhino.id, T('shell.ctx.sightings'), '']
        ];
        const menu = $('#ctx-menu');
        menu.innerHTML =
            items
                .map(
                    i =>
                        '<a role="menuitem" href="' +
                        i[0] +
                        '"><span>' +
                        esc(i[1]) +
                        '</span><kbd>' +
                        esc(i[2]) +
                        '</kbd></a>'
                )
                .join('') +
            '<hr><button type="button" role="menuitem" data-copy="' +
            esc(rhino.name) +
            '">' +
            esc(T('shell.ctx.copyName')) +
            '</button>' +
            (rhino.code
                ? '<button type="button" role="menuitem" data-copy="' +
                  esc(rhino.code) +
                  '">' +
                  esc(T('shell.ctx.copyNotch')) +
                  '</button>'
                : '');
        menu.classList.remove('hidden');
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        menu.style.left = Math.min(event.clientX, window.innerWidth - w - 8) + 'px';
        menu.style.top = Math.min(event.clientY, window.innerHeight - h - 8) + 'px';
        const first = menu.querySelector('a');
        if (first) {
            first.focus();
        }
    }

    /**
     * Make right-click menus work.
     *
     * @returns {void}
     */
    function wireMenus() {
        $('#main').addEventListener('contextmenu', onContextMenu);
        $('#ctx-menu').addEventListener('click', event => {
            const button = event.target.closest('[data-copy]');
            if (button) {
                copy(button.dataset.copy);
            }
            hideMenu();
        });
        document.addEventListener('click', event => {
            if (!$('#ctx-menu').contains(event.target)) {
                hideMenu();
            }
        });
    }

    /* ---------- keys ---------- */

    /**
     * The list of keys, in the notes window.
     *
     * @returns {void}
     */
    function showKeys() {
        const rows = [
            ['Ctrl K, /', T('shell.key.search')],
            ['[', T('shell.key.sidebar')],
            ['?', T('shell.key.list')],
            ['Esc', T('shell.key.close')]
        ]
            .concat(
                Object.keys(GO_KEYS).map(k => [
                    'g ' + k,
                    T('shell.key.go', { page: T('nav.' + GO_KEYS[k]) })
                ])
            )
            .map(r => '<tr><td><kbd>' + esc(r[0]) + '</kbd></td><td>' + esc(r[1]) + '</td></tr>')
            .join('');
        deps.notes(T('shell.keys'), '<table class="keys">' + rows + '</table>');
    }

    /**
     * Keys anywhere on the page, except while typing.
     *
     * @param {KeyboardEvent} event The key.
     * @returns {void}
     */
    function onKey(event) {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        if (event.key === 'Escape') {
            hideMenu();
            hideTip();
            if (side.open) {
                side.open = false;
                showSide();
            }
            return;
        }
        if (typing || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        if (goPending && Date.now() - goPending < KEY_WAIT_MS) {
            goPending = 0;
            const page = GO_KEYS[event.key.toLowerCase()];
            if (page) {
                event.preventDefault();
                window.location.hash = '#/' + page;
            }
            return;
        }
        if (event.key === 'g') {
            goPending = Date.now();
        } else if (event.key === '[') {
            event.preventDefault();
            toggleSide();
        } else if (event.key === '?') {
            event.preventDefault();
            showKeys();
        }
    }

    /**
     * Wire the frame once, at start.
     *
     * @returns {void}
     */
    function wire() {
        $('#side-toggle').addEventListener('click', toggleSide);
        $('#side-open').addEventListener('click', () => {
            side.open = true;
            showSide();
        });
        $('#side-pin').addEventListener('click', togglePin);
        $('#side-shade').addEventListener('click', () => {
            side.open = false;
            showSide();
        });
        $('#shortcuts-open').addEventListener('click', () => {
            $('#account').open = false;
            showKeys();
        });
        window.addEventListener('resize', showSide);
        document.addEventListener('keydown', onKey);
        wireTips();
        wireMenus();
    }

    return { wire, loadSide, afterRoute, setLink, setFigures, tip, showKeys };
};
