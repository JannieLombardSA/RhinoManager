'use strict';
/**
 * Rhino Manager: the Help page, the tutorial and the "what is new" notes.
 *
 * The tutorial walks through the real pages, pointing at one part at a time. The manuals and
 * release notes come from the files that ship with the program, so they always belong to the
 * version that is running. The browser remembers only two things, neither about rhinos or
 * people: that the tutorial was shown, and the last version whose notes were shown.
 */
window.RhinoHelp = function help(deps) {
    const { api, T, esc, $ } = deps;
    const SEEN_KEY = 'rhino-manager.seen';
    const RING_PAD = 6;
    const CARD_GAP = 14;
    const CARD_WIDTH = 340;
    const SETTLE_MS = 450;
    /**
     * The tutorial: the page to open, the part to point at and whether only superusers see it.
     * The words are in the language file under tour.<name>.title and tour.<name>.text.
     */
    const STEPS = [
        { name: 'welcome', page: 'overview', at: '#main .head' },
        { name: 'sidebar', page: 'overview', at: '#side' },
        { name: 'figures', page: 'overview', at: '#main .stats, #main .grid' },
        { name: 'search', page: 'overview', at: '#search' },
        { name: 'animals', page: 'animals', at: '#main' },
        { name: 'import', page: 'import', at: '#import-drop', su: true },
        { name: 'family', page: 'family', at: '#main' },
        { name: 'printouts', page: 'printouts', at: '.po-controls' },
        { name: 'places', page: 'places', at: '#main' },
        { name: 'fieldwork', page: 'fieldwork', at: '#main .head' },
        { name: 'ears', page: 'fieldwork', at: '#main .head' },
        { name: 'sightings', page: 'sightings', at: '#sync' },
        { name: 'map', page: 'map', at: '#map-form' },
        { name: 'stats', page: 'stats', at: '#main .stats' },
        { name: 'light', page: 'stats', at: '#account' },
        { name: 'bell', page: 'stats', at: '#bell' },
        { name: 'jobs', page: 'stats', at: '.top' },
        { name: 'status', page: 'stats', at: '#statusbar' },
        { name: 'review', page: 'review', at: '#main' },
        { name: 'bulk', page: 'review', at: '#review-bulk', su: true },
        { name: 'quality', page: 'quality', at: '#main .head', su: true },
        { name: 'log', page: 'log', at: '#main .head', su: true },
        { name: 'erlist', page: 'er', at: '#main .head', su: true },
        { name: 'alerts', page: 'alerts', at: '#main .head', su: true },
        { name: 'settings', page: 'settings', at: '#main .head', su: true },
        { name: 'phones', page: 'settings', at: '.card.reach', su: true },
        { name: 'support', page: 'help', at: '#help-support' },
        { name: 'help', page: 'help', at: '#main .head' }
    ];
    let tour = null;

    /* ---------- what the browser remembers ---------- */

    /**
     * What this browser has shown before.
     *
     * @returns {{tour: boolean, version: string}} The record (empty when none or unreadable).
     */
    function seen() {
        try {
            return JSON.parse(window.localStorage.getItem(SEEN_KEY)) || {};
        } catch {
            return {};
        }
    }

    /**
     * Remember something this browser has shown.
     *
     * @param {Object} change Fields to set.
     * @returns {void}
     */
    function remember(change) {
        try {
            window.localStorage.setItem(SEEN_KEY, JSON.stringify(Object.assign(seen(), change)));
        } catch {
            // a browser that refuses storage shows the tutorial again next time; no harm
        }
    }

    /* ---------- Markdown ---------- */

    /**
     * The inline parts of a line of Markdown: bold, code and links to pages of the program.
     *
     * @param {string} line The line.
     * @returns {string} HTML.
     */
    function inline(line) {
        return esc(line)
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
            .replace(/\*([^*]+)\*/g, '<i>$1</i>');
    }

    /**
     * A Markdown table as HTML.
     *
     * @param {string[]} rows The table's lines.
     * @returns {string} HTML.
     */
    function tableOf(rows) {
        const cells = row =>
            row
                .replace(/^\||\|$/g, '')
                .split('|')
                .map(c => c.trim());
        const body = rows.filter(row => !/^\|[\s:|-]+\|$/.test(row));
        return (
            '<div class="tablewrap"><table><tr>' +
            cells(body[0])
                .map(c => '<th>' + inline(c) + '</th>')
                .join('') +
            '</tr>' +
            body
                .slice(1)
                .map(row => {
                    return (
                        '<tr>' +
                        cells(row)
                            .map(c => '<td>' + inline(c) + '</td>')
                            .join('') +
                        '</tr>'
                    );
                })
                .join('') +
            '</table></div>'
        );
    }

    /**
     * Turn the plain Markdown the manuals use into HTML: headings, paragraphs, lists, tables
     * and code blocks.
     *
     * @param {string} markdown The text.
     * @returns {string} HTML.
     */
    function render(markdown) {
        const kinds = [
            { is: l => /^```/.test(l), tag: 'pre' },
            { is: l => /^\|/.test(l), tag: 'table' },
            { is: l => /^\s*[-*] /.test(l), tag: 'ul' },
            { is: l => /^\s*\d+\. /.test(l), tag: 'ol' },
            { is: l => /^#{1,4} /.test(l), tag: 'h' },
            { is: l => l.trim() === '', tag: 'gap' }
        ];
        const kindOf = line => (kinds.find(k => k.is(line)) || { tag: 'p' }).tag;
        const blocks = [];
        let inCode = false;
        markdown.split(/\r?\n/).forEach(line => {
            const kind = inCode ? 'code' : kindOf(line);
            if (kind === 'pre') {
                inCode = true;
                blocks.push({ tag: 'pre', lines: [] });
            } else if (inCode && /^```/.test(line)) {
                inCode = false;
            } else if (inCode) {
                blocks[blocks.length - 1].lines.push(line);
            } else if (
                blocks.length > 0 &&
                blocks[blocks.length - 1].tag === kind &&
                kind !== 'h'
            ) {
                blocks[blocks.length - 1].lines.push(line);
            } else {
                blocks.push({ tag: kind, lines: [line] });
            }
        });
        const item = line => '<li>' + inline(line.replace(/^\s*([-*]|\d+\.) /, '')) + '</li>';
        const makers = {
            pre: b => '<pre>' + esc(b.lines.join('\n')) + '</pre>',
            table: b => tableOf(b.lines),
            ul: b => '<ul>' + b.lines.map(item).join('') + '</ul>',
            ol: b => '<ol>' + b.lines.map(item).join('') + '</ol>',
            h: b => {
                const level = Math.min(4, /^#+/.exec(b.lines[0])[0].length);
                return (
                    '<h' +
                    level +
                    '>' +
                    inline(b.lines[0].replace(/^#+ /, '')) +
                    '</h' +
                    level +
                    '>'
                );
            },
            gap: () => '',
            p: b => '<p>' + inline(b.lines.join(' ')) + '</p>'
        };
        return blocks.map(b => makers[b.tag](b)).join('');
    }

    /* ---------- release notes ---------- */

    /**
     * One release's notes as HTML.
     *
     * @param {{version: string, date: string, sections: Object[], lines: string[]}} release The
     *     release.
     * @returns {string} HTML.
     */
    function releaseHtml(release) {
        const sections = release.sections || [{ title: '', lines: release.lines }];
        return (
            '<h3>' +
            esc(release.version) +
            (release.date ? ' <span class="muted small">' + esc(release.date) + '</span>' : '') +
            '</h3>' +
            sections
                .map(
                    part =>
                        (part.title ? '<h4>' + esc(part.title) + '</h4>' : '') +
                        '<ul>' +
                        part.lines.map(line => '<li>' + inline(line) + '</li>').join('') +
                        '</ul>'
                )
                .join('')
        );
    }

    /**
     * After an update, show once what is new in the version now running.
     *
     * @returns {Promise<boolean>} True when the notes were shown.
     */
    async function showWhatsNew() {
        const notes = (await api('release_notes')).data;
        const before = seen().version;
        remember({ version: notes.version });
        const latest = notes.releases[0];
        if (!before || before === notes.version || !latest) {
            return false;
        }
        $('#notes-title').textContent = T('help.whatsNew', { version: notes.version });
        $('#notes-body').innerHTML = releaseHtml(latest);
        $('#notes').classList.remove('hidden');
        return true;
    }

    /* ---------- the tutorial ---------- */

    /**
     * Start the tutorial from its first step.
     *
     * @param {boolean} superuser True to include the steps for superusers.
     * @returns {void}
     */
    function startTour(superuser) {
        tour = { steps: STEPS.filter(s => superuser || !s.su), at: 0 };
        remember({ tour: true });
        $('#tour').classList.remove('hidden');
        showStep();
    }

    /**
     * Close the tutorial.
     *
     * @returns {void}
     */
    function endTour() {
        tour = null;
        $('#tour').classList.add('hidden');
    }

    /**
     * Open the current step's page, then point at its part.
     *
     * @returns {void}
     */
    function showStep() {
        const step = tour.steps[tour.at];
        const wanted = '#/' + step.page;
        if (window.location.hash !== wanted) {
            window.location.hash = wanted;
        }
        $('#tour-title').textContent = T('tour.' + step.name + '.title');
        $('#tour-text').textContent = T('tour.' + step.name + '.text');
        $('#tour-count').textContent = T('tour.count', { n: tour.at + 1, of: tour.steps.length });
        $('#tour-back').disabled = tour.at === 0;
        $('#tour-next').textContent = T(
            tour.at === tour.steps.length - 1 ? 'tour.finish' : 'tour.next'
        );
        // the page is drawn after its data arrives; point once it has settled
        setTimeout(() => pointAt(step), SETTLE_MS);
    }

    /**
     * Put the ring round a step's part and the card next to it.
     *
     * @param {Object} step The step.
     * @returns {void}
     */
    function pointAt(step) {
        if (!tour || tour.steps[tour.at] !== step) {
            return;
        }
        const target = document.querySelector(step.at);
        const ring = $('#tour-ring');
        const card = $('#tour-card');
        if (!target) {
            ring.style.display = 'none';
            card.style.top = '30%';
            card.style.left = 'calc(50% - ' + CARD_WIDTH / 2 + 'px)';
            return;
        }
        target.scrollIntoView({ block: 'nearest' });
        const box = target.getBoundingClientRect();
        const height = Math.min(box.height, window.innerHeight - box.top - RING_PAD);
        ring.style.display = 'block';
        ring.style.top = box.top - RING_PAD + 'px';
        ring.style.left = box.left - RING_PAD + 'px';
        ring.style.width = box.width + 2 * RING_PAD + 'px';
        ring.style.height = height + 2 * RING_PAD + 'px';
        const below = box.top + height + CARD_GAP;
        const fitsBelow = below + card.offsetHeight < window.innerHeight;
        const top = fitsBelow
            ? below
            : Math.max(CARD_GAP, window.innerHeight - card.offsetHeight - CARD_GAP);
        const left = Math.min(
            Math.max(CARD_GAP, box.left),
            window.innerWidth - CARD_WIDTH - CARD_GAP
        );
        card.style.top = top + 'px';
        card.style.left = Math.max(CARD_GAP, left) + 'px';
    }

    /**
     * Move the tutorial on or back.
     *
     * @param {number} by 1 or -1.
     * @returns {void}
     */
    function move(by) {
        if (!tour) {
            return;
        }
        tour.at += by;
        if (tour.at >= tour.steps.length) {
            endTour();
        } else {
            showStep();
        }
    }

    /* ---------- questions people ask ---------- */

    /**
     * The questions and answers, from the language file (faq.q.1 with faq.a.1, and so on).
     *
     * @returns {Array<{q: string, a: string}>} The list.
     */
    function faqList() {
        const out = [];
        for (let i = 1; i < 100 && T('faq.q.' + i) !== 'faq.q.' + i; i++) {
            out.push({ q: T('faq.q.' + i), a: T('faq.a.' + i) });
        }
        return out;
    }

    /**
     * Show the questions, with a search over questions and answers.
     *
     * @returns {void}
     */
    function showFaq() {
        const list = faqList();
        $('#help-body').innerHTML =
            '<h2>' +
            esc(T('help.faq')) +
            '</h2><input type="search" id="faq-find" placeholder="' +
            esc(T('help.faqFind')) +
            '"><div id="faq-list">' +
            list
                .map(
                    (x, i) =>
                        '<details class="faq" data-i="' +
                        i +
                        '"><summary>' +
                        esc(x.q) +
                        '</summary><p>' +
                        esc(x.a) +
                        '</p></details>'
                )
                .join('') +
            '</div><p class="muted small" id="faq-none" hidden>' +
            esc(T('help.faqNone')) +
            '</p>';
        $('#faq-find').addEventListener('input', event => {
            const words = event.target.value.toLowerCase().split(/\s+/).filter(Boolean);
            let shown = 0;
            list.forEach((x, i) => {
                const hay = (x.q + ' ' + x.a).toLowerCase();
                const hit = words.every(w => hay.indexOf(w) >= 0);
                document.querySelector('.faq[data-i="' + i + '"]').hidden = !hit;
                shown += hit ? 1 : 0;
            });
            $('#faq-none').hidden = shown > 0;
        });
    }

    /* ---------- the page ---------- */

    /**
     * The Help page: the tutorial, the manuals and the release notes.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        const notes = (await api('release_notes')).data;
        const button = (id, key, primary) => {
            return (
                '<button type="button" id="' +
                id +
                '"' +
                (primary ? ' class="primary"' : '') +
                '>' +
                esc(T(key)) +
                '</button>'
            );
        };
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('help.title')) +
            '</h1><div class="muted">' +
            esc(T('help.intro', { version: notes.version })) +
            '</div></div><div class="row">' +
            button('help-tour', 'help.startTour', true) +
            button('help-support', 'help.support') +
            button('help-faq', 'help.faq') +
            button('help-user', 'help.userManual') +
            button('help-programmer', 'help.programmerManual') +
            button('help-notes', 'help.releaseNotes') +
            button('help-print', 'button.print') +
            '</div></div><div class="card manual" id="help-body"></div>';
        const show = async name => {
            $('#help-body').innerHTML = render((await api('manual', { name })).data.markdown);
        };
        $('#help-tour').addEventListener('click', () => startTour(deps.superuser()));
        $('#help-support').addEventListener('click', () => deps.support());
        $('#help-faq').addEventListener('click', () => showFaq());
        $('#help-user').addEventListener('click', () => show('user'));
        $('#help-programmer').addEventListener('click', () => show('programmer'));
        $('#help-notes').addEventListener('click', () => {
            $('#help-body').innerHTML = notes.releases.map(releaseHtml).join('');
        });
        $('#help-print').addEventListener('click', () => window.print());
        await show('user');
    }

    /**
     * After signing in: show what is new after an update, or the tutorial on first use.
     *
     * @returns {Promise<void>} Done.
     */
    async function afterSignin() {
        const first = !seen().tour;
        const shown = await showWhatsNew();
        if (first && !shown) {
            startTour(deps.superuser());
        }
    }

    $('#tour-next').addEventListener('click', () => move(1));
    $('#tour-back').addEventListener('click', () => move(-1));
    $('#tour-close').addEventListener('click', endTour);
    $('#notes-close').addEventListener('click', () => $('#notes').classList.add('hidden'));
    window.addEventListener('resize', () => {
        if (tour) {
            pointAt(tour.steps[tour.at]);
        }
    });

    return { page, afterSignin, startTour, render, showFaq };
};
