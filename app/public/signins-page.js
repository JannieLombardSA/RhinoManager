'use strict';
/**
 * Rhino Manager: the Sign-ins page (superusers).
 *
 * Who is online now, the log of every sign-in and refused sign-in, and everyone who has
 * signed in, with their teams. A superuser can end another person's session.
 */
window.RhinoSignins = function signinsPage(deps) {
    const { api, T, esc, $, $all, banner, form, table, fmtUtc, period } = deps;
    const TABS = ['online', 'log', 'people'];
    const REFRESH_MS = 15000;
    let timer = null;

    /**
     * A person's name with the shared account they signed in through.
     *
     * @param {Object} x A session, log line or person.
     * @returns {string} HTML.
     */
    function who(x) {
        return (
            '<strong>' +
            esc(x.name || x.username) +
            '</strong><div class="small muted">' +
            esc(x.username) +
            (x.account && x.account !== x.username
                ? ' · ' + esc(T('signins.via', { account: x.account }))
                : '') +
            '</div>'
        );
    }

    /**
     * The Sign-ins page.
     *
     * @param {Element} main Where to draw.
     * @param {string} [tab] The part to show.
     * @returns {Promise<void>} Done.
     */
    async function page(main, tab) {
        window.clearInterval(timer);
        const shown = TABS.indexOf(tab) >= 0 ? tab : 'online';
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('signins.title')) +
            '</h1><div class="muted">' +
            esc(T('signins.intro')) +
            '</div></div></div><nav class="tabs">' +
            TABS.map(
                key =>
                    '<a class="tab' +
                    (key === shown ? ' on' : '') +
                    '" href="#/signins/' +
                    key +
                    '">' +
                    esc(T('signins.tab.' + key)) +
                    '</a>'
            ).join('') +
            '</nav><div id="signins-part"></div>';
        const out = $('#signins-part');
        if (shown === 'online') {
            await drawOnline(out);
            const here = location.hash;
            timer = window.setInterval(() => {
                if (location.hash !== here || !$('#signins-part')) {
                    window.clearInterval(timer);
                    return;
                }
                drawOnline($('#signins-part')).catch(err => console.warn(err));
            }, REFRESH_MS);
        } else if (shown === 'log') {
            await drawLog(out);
        } else {
            await drawPeople(out);
        }
    }

    /**
     * Who is online now.
     *
     * @param {Element} out Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function drawOnline(out) {
        const list = (await api('signins_online')).data;
        const rows = list.map(s => [
            who(s),
            esc(T(s.superuser ? 'role.superuser' : 'signins.notSuperuser')),
            esc(s.address),
            esc(s.device),
            esc(fmtUtc(s.since)),
            '<span class="tag ' +
                (s.active ? 'ok' : '') +
                '">' +
                esc(T(s.active ? 'signins.active' : 'signins.idle')) +
                '</span><div class="small muted">' +
                esc(fmtUtc(s.last)) +
                '</div>',
            '<button type="button" class="danger" data-end="' +
                esc(s.ref) +
                '" data-name="' +
                esc(s.name) +
                '">' +
                esc(T('signins.end')) +
                '</button>'
        ]);
        out.innerHTML =
            '<p class="small on-skin">' +
            esc(T('signins.onlineCount', { n: list.length })) +
            '</p>' +
            table(
                [
                    'signins.col.who',
                    'signins.col.rights',
                    'signins.col.from',
                    'signins.col.device',
                    'signins.col.since',
                    'signins.col.last',
                    'table.blank'
                ],
                rows,
                T('signins.nobody')
            );
        $all('[data-end]', out).forEach(button => {
            button.addEventListener('click', () => {
                form(
                    {
                        title: T('signins.endTitle', { name: button.dataset.name }),
                        ok: 'signins.end',
                        fields: [{ t: 'note', text: T('signins.endNote') }],
                        values: {}
                    },
                    async () => {
                        await api('signins_end', { ref: button.dataset.end });
                        banner(T('signins.ended', { name: button.dataset.name }), false);
                        await drawOnline(out);
                    }
                );
            });
        });
    }

    /**
     * When and why a session ended.
     *
     * @param {Object} l A line of the sign-in log.
     * @returns {string} HTML.
     */
    function endedHtml(l) {
        if (l.ended_at) {
            return (
                esc(fmtUtc(l.ended_at)) +
                '<div class="small muted">' +
                esc(T('signins.endReason.' + (l.end_reason || 'refused'))) +
                '</div>'
            );
        }
        return l.ok ? '<span class="muted small">' + esc(T('signins.stillOn')) + '</span>' : '';
    }

    /**
     * The sign-in log.
     *
     * @param {Element} out Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function drawLog(out) {
        out.innerHTML =
            '<div class="card toolbar">' +
            period.html('signin-period', period.load('signins', 'd30')) +
            '<input id="signin-find" type="search" class="find" placeholder="' +
            esc(T('signins.find')) +
            '"><label class="check"><input type="checkbox" id="signin-refused"> ' +
            esc(T('signins.onlyRefused')) +
            '</label></div><div id="signin-lines"><p class="muted">' +
            esc(T('msg.loading')) +
            '</p></div>';
        let lines = [];
        const draw = () => {
            const words = $('#signin-find').value.trim().toLowerCase();
            const kept = lines.filter(
                l =>
                    !words ||
                    [l.username, l.name, l.account, l.address, l.device, l.reason]
                        .join(' ')
                        .toLowerCase()
                        .indexOf(words) >= 0
            );
            const rows = kept.map(l => [
                esc(fmtUtc(l.at)),
                who(l),
                esc(T('signins.method.' + (l.method || 'password'))),
                l.ok
                    ? '<span class="tag ok">' + esc(T('signins.ok')) + '</span>'
                    : '<span class="tag bad">' +
                      esc(T('signins.refused')) +
                      '</span><div class="small">' +
                      esc(l.reason || '') +
                      '</div>',
                esc(l.address || ''),
                esc(l.device || ''),
                endedHtml(l)
            ]);
            $('#signin-lines').innerHTML =
                '<p class="small on-skin">' +
                esc(T('signins.logCount', { n: kept.length })) +
                '</p>' +
                table(
                    [
                        'table.when',
                        'signins.col.who',
                        'signins.col.how',
                        'signins.col.result',
                        'signins.col.from',
                        'signins.col.device',
                        'signins.col.ended'
                    ],
                    rows,
                    T('word.none')
                );
        };
        const load = async () => {
            const days = period.range(period.load('signins', 'd30'));
            lines = (
                await api(
                    'signins_log',
                    Object.assign({ refused: $('#signin-refused').checked }, days)
                )
            ).data;
            draw();
        };
        period.bind(out, { id: 'signin-period', page: 'signins', onChange: load });
        $('#signin-find').addEventListener('input', draw);
        $('#signin-refused').addEventListener('change', load);
        await load();
    }

    /**
     * Everyone who has signed in.
     *
     * @param {Element} out Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function drawPeople(out) {
        const list = (await api('signins_people')).data;
        const rows = list.map(p => [
            who(p),
            p.online
                ? '<span class="tag ok">' + esc(T('signins.online')) + '</span>'
                : '<span class="muted small">' + esc(T('signins.offline')) + '</span>',
            esc(p.teams.map(team => team.name).join(', ')),
            esc(T(p.superuser ? 'role.superuser' : 'signins.notSuperuser')),
            esc(fmtUtc(p.last_at)) +
                '<div class="small muted">' +
                esc([p.last_address, p.last_device].filter(Boolean).join(' · ')) +
                '</div>',
            esc(fmtUtc(p.first_at)),
            String(Number(p.signins) || 0)
        ]);
        out.innerHTML =
            '<div class="card toolbar"><p class="small muted grow">' +
            esc(T('signins.peopleHelp')) +
            '</p><a class="button-like" href="#/alerts/teams">' +
            esc(T('signins.toTeams')) +
            '</a></div>' +
            table(
                [
                    'signins.col.who',
                    'signins.col.now',
                    'signins.col.teams',
                    'signins.col.rights',
                    'signins.col.lastSignin',
                    'signins.col.first',
                    'signins.col.count'
                ],
                rows,
                T('signins.nobodyYet')
            );
    }

    return { page };
};
