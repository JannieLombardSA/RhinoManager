'use strict';
/**
 * Rhino Manager: Help > Support. The person points at the part of the program a report is
 * about, describes it, reads the whole message and sends it to the maker, copies it or opens
 * it in their own email program.
 */
window.RhinoSupport = function supportUi(deps) {
    const { api, T, esc, $, banner, form, version, lastError } = deps;
    let picking = null;

    /** Elements that count as one part of the program, from the most specific. */
    const PARTS =
        '[data-part], button, a, label, select, input, textarea, th, tr, .tab, .card, .panel, ' +
        'section, nav, header, .modal-card, svg, table, #main';

    /**
     * A name for a part, built from the page, the nearest heading and the part itself.
     *
     * @param {Element} el The part.
     * @returns {string} For example "To review › Faults › Set aside".
     */
    function describe(el) {
        const words = [];
        const title = $('#main h1');
        if (title) {
            words.push(title.textContent.trim());
        }
        const box = el.closest('.card, .panel, section, .modal-card, nav, header');
        const heading = box ? box.querySelector('h1, h2, h3, legend') : null;
        if (heading && heading.textContent.trim() !== words[0]) {
            words.push(heading.textContent.trim());
        }
        const own =
            el.dataset.part ||
            el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            (['BUTTON', 'A', 'LABEL', 'TH', 'LEGEND'].indexOf(el.tagName) >= 0
                ? el.textContent
                : '') ||
            el.id ||
            '';
        const clean = String(own).replace(/\s+/g, ' ').trim().slice(0, 60);
        if (clean && words.indexOf(clean) < 0) {
            words.push(clean);
        }
        return words.join(' › ') || T('support.wholePage');
    }

    /**
     * The part under a point on the screen, leaving out the picking layer itself.
     *
     * @param {number} x Left.
     * @param {number} y Top.
     * @returns {Element|null} The part.
     */
    function partAt(x, y) {
        const hit = document
            .elementsFromPoint(x, y)
            .find(el => !el.closest('#support-pick') && el !== document.documentElement);
        return hit ? hit.closest(PARTS) : null;
    }

    /**
     * Draw the ring around a part.
     *
     * @param {Element|null} el The part.
     * @returns {void}
     */
    function ring(el) {
        const box = $('#support-ring');
        const name = $('#support-name');
        if (!el) {
            box.classList.add('hidden');
            return;
        }
        const r = el.getBoundingClientRect();
        Object.assign(box.style, {
            left: r.left - 4 + 'px',
            top: r.top - 4 + 'px',
            width: r.width + 8 + 'px',
            height: r.height + 8 + 'px'
        });
        box.classList.remove('hidden');
        name.textContent = describe(el);
    }

    /**
     * Stop pointing.
     *
     * @returns {void}
     */
    function stopPicking() {
        if (!picking) {
            return;
        }
        document.removeEventListener('mousemove', picking.move, true);
        document.removeEventListener('click', picking.click, true);
        document.removeEventListener('keydown', picking.key, true);
        $('#support-pick').remove();
        picking = null;
    }

    /**
     * Let the person point at the part a report is about, then open the form.
     *
     * @returns {void}
     */
    function start() {
        stopPicking();
        const layer = document.createElement('div');
        layer.id = 'support-pick';
        layer.innerHTML =
            '<div id="support-bar"><span>' +
            esc(T('support.pointHelp')) +
            '</span><b id="support-name"></b><button type="button" id="support-whole">' +
            esc(T('support.wholePage')) +
            '</button><button type="button" id="support-cancel">' +
            esc(T('form.cancel')) +
            '</button></div><div id="support-ring" class="hidden"></div>';
        document.body.appendChild(layer);
        picking = {
            move: event => ring(partAt(event.clientX, event.clientY)),
            click: event => {
                if (event.target.closest('#support-bar')) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                const el = partAt(event.clientX, event.clientY);
                const page = el ? el.closest('#nav a') : null;
                if (page) {
                    // the menu still works, so the person can open the page the report is about
                    window.location.hash = page.getAttribute('href');
                    return;
                }
                stopPicking();
                openForm(el ? describe(el) : T('support.wholePage'));
            },
            key: event => {
                if (event.key === 'Escape') {
                    stopPicking();
                }
            }
        };
        document.addEventListener('mousemove', picking.move, true);
        document.addEventListener('click', picking.click, true);
        document.addEventListener('keydown', picking.key, true);
        $('#support-cancel').addEventListener('click', stopPicking);
        $('#support-whole').addEventListener('click', () => {
            stopPicking();
            openForm(T('support.wholePage'));
        });
    }

    /**
     * The report form.
     *
     * @param {string} part The part pointed at.
     * @returns {void}
     */
    function openForm(part) {
        const page = ($('#main h1') && $('#main h1').textContent.trim()) || location.hash;
        form(
            {
                title: T('support.title'),
                ok: 'support.next',
                fields: [
                    { t: 'note', text: T('support.about', { part }) },
                    {
                        k: 'kind',
                        l: 'support.field.kind',
                        t: 'select',
                        o: ['problem', 'concern', 'idea'].map(k => [k, T('support.kind.' + k)])
                    },
                    { k: 'text', l: 'support.field.text', t: 'textarea', req: true },
                    { k: 'expected', l: 'support.field.expected', t: 'textarea' },
                    {
                        k: 'reply',
                        l: 'support.field.reply',
                        t: 'email',
                        help: 'support.field.replyHelp'
                    },
                    { t: 'note', text: T('support.privacy') }
                ],
                values: { kind: 'problem' }
            },
            async v => {
                const report = Object.assign(v, {
                    part,
                    page,
                    version: version(),
                    browser: window.navigator.userAgent,
                    error: lastError()
                });
                const shown = (await api('support_preview', report)).data;
                window.setTimeout(() => previewForm(report, shown), 0);
            }
        );
    }

    /**
     * Show the whole message, then send it, copy it or open it in an email program.
     *
     * @param {Object} report The report.
     * @param {Object} shown to, subject, text, can_send.
     * @returns {void}
     */
    function previewForm(report, shown) {
        const mailto =
            'mailto:' +
            shown.to +
            '?subject=' +
            encodeURIComponent(shown.subject) +
            '&body=' +
            encodeURIComponent(shown.text);
        form(
            {
                title: T('support.check'),
                ok: shown.can_send ? 'support.send' : 'support.copy',
                fields: [
                    { t: 'note', text: T('support.to', { to: shown.to }) },
                    { t: 'pre', text: shown.subject + '\n\n' + shown.text },
                    { t: 'link', href: mailto, text: T('support.openMail') },
                    {
                        t: 'note',
                        text: T(shown.can_send ? 'support.sendNote' : 'support.noEmailNote')
                    }
                ],
                values: {}
            },
            async () => {
                if (shown.can_send) {
                    await api('support_send', report);
                    banner(T('support.sent', { to: shown.to }), false);
                    return;
                }
                try {
                    await window.navigator.clipboard.writeText(
                        shown.to + '\n' + shown.subject + '\n\n' + shown.text
                    );
                    banner(T('support.copied', { to: shown.to }), false);
                } catch {
                    banner(T('support.copyFailed'), true);
                }
            }
        );
    }

    return { start };
};
