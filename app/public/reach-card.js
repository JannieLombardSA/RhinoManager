'use strict';
/**
 * Rhino Manager: the "Phones and other computers" card on the Settings page.
 *
 * Walks a superuser through letting phones in with Tailscale, step by step, and shows how
 * things stand. Switching phone access on or off is only possible on the PC that runs Rhino
 * Manager.
 */
window.RhinoReach = function reachCard(deps) {
    const { api, T, esc, $, banner } = deps;

    /**
     * One step of the walk-through, done or not.
     *
     * @param {boolean} done Whether the step is done.
     * @param {string} html The step.
     * @returns {string} HTML.
     */
    function step(done, html) {
        return '<li class="step' + (done ? ' done' : '') + '">' + html + '</li>';
    }

    /**
     * The card's inside for a state.
     *
     * @param {Object} s From reach_status.
     * @param {boolean} here Whether this page is open on the PC itself.
     * @returns {string} HTML.
     */
    function body(s, here) {
        const on = s.mode === 'tailscale' && s.serving;
        let html =
            '<p class="state ' +
            (on ? 'ok' : '') +
            '">' +
            esc(on ? T('reach.on') : T('reach.off')) +
            '</p>';
        if (on && s.address) {
            html +=
                '<div class="copy-row"><code id="reach-address">' +
                esc(s.address) +
                '</code><button type="button" id="reach-copy">' +
                esc(T('reach.copy')) +
                '</button></div>';
        }
        const link = (href, key) =>
            '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(T(key)) + '</a>';
        const steps = [
            step(
                s.installed && s.signed_in,
                esc(T('reach.step.install')) +
                    ' ' +
                    link(s.download, 'reach.download') +
                    (s.signed_in
                        ? '<div class="small muted">' +
                          esc(T('reach.signedInAs', { device: s.device, account: s.account })) +
                          '</div>'
                        : '')
            ),
            step(
                s.https_ready,
                esc(T('reach.step.https')) + (s.link ? ' ' + link(s.link, 'reach.switchHttps') : '')
            ),
            step(on, esc(T('reach.step.open'))),
            step(false, esc(T('reach.step.phone')))
        ];
        html += '<ol class="steps">' + steps.join('') + '</ol>';
        if (s.problem) {
            html += '<p class="error small">' + esc(s.problem) + '</p>';
        }
        if (s.said) {
            html += '<p class="small muted">' + esc(s.said) + '</p>';
        }
        html += '<p class="small muted">' + esc(T('reach.cost')) + '</p>';
        if (!here) {
            html += '<p class="small muted">' + esc(T('reach.onlyHere')) + '</p>';
        }
        html +=
            '<div class="row"><button type="button" id="reach-check">' +
            esc(T('reach.check')) +
            '</button>' +
            (here && !on && s.installed
                ? '<button type="button" class="primary" id="reach-start">' +
                  esc(T('reach.start')) +
                  '</button>'
                : '') +
            (here && on
                ? '<button type="button" id="reach-stop">' + esc(T('reach.stop')) + '</button>'
                : '') +
            '</div>';
        return html;
    }

    /**
     * The empty card, filled by wire().
     *
     * @returns {string} HTML.
     */
    function card() {
        return (
            '<div class="card reach"><h3 style="margin-top:0">' +
            esc(T('reach.title')) +
            '</h3><p class="muted small">' +
            esc(T('reach.help')) +
            '</p><div id="reach-body"><p class="muted">' +
            esc(T('reach.checking')) +
            '</p></div></div>'
        );
    }

    /**
     * Fill the card and wire its buttons.
     *
     * @param {boolean} here Whether this page is open on the PC itself.
     * @param {Object} [known] A state already fetched.
     * @returns {Promise<void>} Done.
     */
    async function wire(here, known) {
        const box = $('#reach-body');
        if (!box) {
            return;
        }
        let s = known;
        try {
            s = s || (await api('reach_status')).data;
        } catch (err) {
            box.innerHTML = '<p class="error">' + esc(err.message) + '</p>';
            return;
        }
        box.innerHTML = body(s, here);
        $('#reach-check').addEventListener('click', () => wire(here));
        const act = async action => {
            box.querySelectorAll('button').forEach(b => {
                b.disabled = true;
            });
            try {
                const next = (await api(action)).data;
                await wire(here, next);
                if (next.serving) {
                    banner(T('reach.started', { address: next.address }), false);
                }
            } catch (err) {
                banner(err.message, true);
                await wire(here);
            }
        };
        if ($('#reach-start')) {
            $('#reach-start').addEventListener('click', () => act('reach_start'));
        }
        if ($('#reach-stop')) {
            $('#reach-stop').addEventListener('click', () => act('reach_stop'));
        }
        if ($('#reach-copy')) {
            $('#reach-copy').addEventListener('click', async () => {
                try {
                    await window.navigator.clipboard.writeText(s.address);
                    banner(T('reach.copied'), false);
                } catch {
                    banner(s.address, false);
                }
            });
        }
    }

    return { card, wire };
};
