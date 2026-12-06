'use strict';
/**
 * Rhino Manager: the alert bell and the Alerts page.
 *
 * The bell in the header shows the latest alerts and how many this person has not seen.
 * The Alerts page lists every alert with what was sent, and lets superusers set up the
 * rules, the people who receive alerts and how email and WhatsApp are sent.
 */
window.RhinoAlerts = function alertsPage(deps) {
    const { api, T, esc, $, $all, banner, form, table, fmtUtc, period } = deps;
    const POLL_MS = 60000;
    const SEVERITIES = ['info', 'warning', 'critical'];
    const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
    const AGE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F'];
    const SEXES = ['M', 'F', 'U'];
    const TABS = ['history', 'rules', 'teams', 'people', 'delivery'];
    const CHAT_COLUMNS = ['alerts.col.chat', 'alerts.col.chatKind', 'alerts.col.chatNumber'];
    const view = { tab: 'history', severity: '' };
    let pollTimer = null;
    let lastUnseen = 0;
    let config = null;

    /* ---------- the bell ---------- */

    /**
     * Ask for the bell's alerts now and then.
     *
     * @returns {void}
     */
    function start() {
        window.clearInterval(pollTimer);
        refresh();
        pollTimer = setInterval(refresh, POLL_MS);
    }

    /**
     * Read the bell's alerts and draw the count.
     *
     * @returns {Promise<Object|null>} The inbox.
     */
    async function refresh() {
        if (!deps.signedIn()) {
            return null;
        }
        let box = null;
        try {
            box = (await api('alerts_inbox')).data;
        } catch (err) {
            console.warn('alerts could not be read', err);
            return null;
        }
        const count = $('#bell-count');
        count.textContent = box.unseen > 99 ? '99+' : String(box.unseen);
        count.classList.toggle('hidden', box.unseen === 0);
        const critical = box.alerts.some(a => !a.seen_at && a.severity === 'critical');
        count.classList.toggle('critical', critical);
        $('#bell').classList.toggle('ringing', box.unseen > lastUnseen && lastUnseen >= 0);
        lastUnseen = box.unseen;
        if (!$('#bell-panel').classList.contains('hidden')) {
            drawPanel(box);
        }
        return box;
    }

    /**
     * A severity as a small coloured tag.
     *
     * @param {string} severity info, warning or critical.
     * @returns {string} HTML.
     */
    function severityTag(severity) {
        return (
            '<span class="sev sev-' +
            esc(severity) +
            '">' +
            esc(T('alerts.severity.' + severity)) +
            '</span>'
        );
    }

    /**
     * Draw the list under the bell.
     *
     * @param {Object} box The inbox.
     * @returns {void}
     */
    function drawPanel(box) {
        const panel = $('#bell-panel');
        const items = box.alerts
            .map(
                a =>
                    '<li class="' +
                    (a.seen_at ? 'seen' : 'unseen') +
                    '"><a href="' +
                    esc(a.link || '#/alerts') +
                    '" data-alert="' +
                    Number(a.id) +
                    '">' +
                    severityTag(a.severity) +
                    '<span class="bell-title">' +
                    esc(a.title) +
                    '</span><span class="small muted">' +
                    esc(fmtUtc(a.at)) +
                    ' · ' +
                    esc(a.rule_name || '') +
                    '</span></a></li>'
            )
            .join('');
        panel.innerHTML =
            '<div class="row between"><h3>' +
            esc(T('alerts.bell')) +
            '</h3><button type="button" class="link small" id="bell-all-seen">' +
            esc(T('alerts.allSeen')) +
            '</button></div>' +
            (items
                ? '<ul class="bell-list">' + items + '</ul>'
                : '<p class="muted">' + esc(T('alerts.none')) + '</p>') +
            '<div class="row end"><a href="#/alerts" class="small" id="bell-page">' +
            esc(T('alerts.open')) +
            '</a></div>';
        $all('[data-alert]', panel).forEach(link => {
            link.addEventListener('click', () => {
                api('alerts_seen', { ids: [Number(link.dataset.alert)] }).then(refresh);
                closePanel();
            });
        });
        $('#bell-all-seen').addEventListener('click', async () => {
            await api('alerts_seen', { all: true });
            refresh();
        });
        $('#bell-page').addEventListener('click', closePanel);
    }

    /**
     * Open or close the list under the bell.
     *
     * @returns {Promise<void>} Done.
     */
    async function togglePanel() {
        const panel = $('#bell-panel');
        if (!panel.classList.contains('hidden')) {
            closePanel();
            return;
        }
        panel.classList.remove('hidden');
        $('#bell').classList.remove('ringing');
        panel.innerHTML = '<p class="muted">' + esc(T('msg.loading')) + '</p>';
        const box = await refresh();
        if (box) {
            drawPanel(box);
        }
    }

    /**
     * Close the list under the bell.
     *
     * @returns {void}
     */
    function closePanel() {
        $('#bell-panel').classList.add('hidden');
    }

    $('#bell').addEventListener('click', event => {
        event.stopPropagation();
        togglePanel();
    });
    document.addEventListener('click', event => {
        if (!event.target.closest('.bell-wrap')) {
            closePanel();
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            closePanel();
        }
    });

    /* ---------- the page ---------- */

    /**
     * The Alerts page.
     *
     * @param {Element} main Where to draw.
     * @param {string} [tab] The part to show.
     * @returns {Promise<void>} Done.
     */
    async function page(main, tab) {
        const su = deps.superuser();
        view.tab = TABS.indexOf(tab) >= 0 && (tab === 'history' || su) ? tab : 'history';
        const tabs = (su ? TABS : ['history'])
            .map(
                key =>
                    '<a class="tab' +
                    (view.tab === key ? ' on' : '') +
                    '" href="#/alerts/' +
                    key +
                    '">' +
                    esc(T('alerts.tab.' + key)) +
                    '</a>'
            )
            .join('');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('alerts.title')) +
            '</h1><div class="muted">' +
            esc(T(su ? 'alerts.intro' : 'alerts.introView')) +
            '</div></div>' +
            (su
                ? '<div class="row"><button type="button" id="alert-check">' +
                  esc(T('alerts.checkNow')) +
                  '</button></div>'
                : '') +
            '</div><nav class="tabs">' +
            tabs +
            '</nav><div id="alerts-part"></div>';
        if ($('#alert-check')) {
            $('#alert-check').addEventListener('click', checkNow);
        }
        if (su && view.tab !== 'history') {
            config = (await api('alerts_config')).data;
        }
        const parts = {
            history: drawHistory,
            rules: drawRules,
            teams: drawTeams,
            people: drawPeople,
            delivery: drawDelivery
        };
        await parts[view.tab]($('#alerts-part'));
    }

    /**
     * Check the rules now.
     *
     * @returns {Promise<void>} Done.
     */
    async function checkNow() {
        const button = $('#alert-check');
        button.disabled = true;
        try {
            const done = (await api('alert_check')).data;
            banner(T('alerts.checked', done), false);
            refresh();
            if (view.tab === 'history') {
                drawHistory($('#alerts-part'));
            }
        } catch (err) {
            banner(err.message, true);
        } finally {
            button.disabled = false;
        }
    }

    /* ---------- history ---------- */

    /**
     * What was sent for one alert.
     *
     * @param {Object} a The alert.
     * @returns {string} HTML.
     */
    function sentHtml(a) {
        if (a.pending) {
            return '<span class="tag">' + esc(T('alerts.waiting')) + '</span>';
        }
        if (!a.delivery || a.delivery.length === 0) {
            return '<span class="muted small">' + esc(T('alerts.onlyHere')) + '</span>';
        }
        return a.delivery
            .map(
                d =>
                    '<span class="tag ' +
                    (d.ok ? 'ok' : 'bad') +
                    '" title="' +
                    esc(d.detail || '') +
                    '">' +
                    esc(T('alerts.channel.' + d.channel)) +
                    ': ' +
                    esc(d.to) +
                    '</span>'
            )
            .join(' ');
    }

    /**
     * The list of alerts.
     *
     * @param {Element} out Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function drawHistory(out) {
        const choice = period.load('alerts', 'd30');
        const options = ['']
            .concat(SEVERITIES)
            .map(
                s =>
                    '<option value="' +
                    s +
                    '"' +
                    (view.severity === s ? ' selected' : '') +
                    '>' +
                    esc(s ? T('alerts.severity.' + s) : T('alerts.allSeverities')) +
                    '</option>'
            );
        out.innerHTML =
            '<div class="card toolbar">' +
            period.html('alerts-period', choice) +
            '<select id="alerts-severity" class="fit">' +
            options.join('') +
            '</select></div><div id="alerts-list"><p class="muted">' +
            esc(T('msg.loading')) +
            '</p></div>';
        const draw = async () => {
            const days = period.range(period.load('alerts', 'd30'));
            const list = (
                await api('alerts_history', Object.assign({ severity: view.severity }, days))
            ).data;
            const rows = list.map(a => [
                esc(fmtUtc(a.at)),
                severityTag(a.severity),
                esc(a.rule_name || ''),
                (a.link ? '<a href="' + esc(a.link) + '">' + esc(a.title) + '</a>' : esc(a.title)) +
                    (a.body ? '<div class="small muted">' + esc(a.body) + '</div>' : ''),
                sentHtml(a)
            ]);
            $('#alerts-list').innerHTML =
                '<p class="small on-skin">' +
                esc(T('alerts.count', { n: list.length })) +
                '</p>' +
                table(
                    [
                        'table.when',
                        'alerts.col.severity',
                        'alerts.col.rule',
                        'alerts.col.what',
                        'alerts.col.sent'
                    ],
                    rows,
                    T('alerts.none')
                );
        };
        period.bind(out, { id: 'alerts-period', page: 'alerts', onChange: draw });
        $('#alerts-severity').addEventListener('change', event => {
            view.severity = event.target.value;
            draw();
        });
        await draw();
    }

    /* ---------- rules ---------- */

    /**
     * A rule's settings in words.
     *
     * @param {Object} rule The rule.
     * @returns {string} e.g. "14 days; Female; class E, F".
     */
    function ruleSummary(rule) {
        const p = rule.params || {};
        const parts = Object.keys(p)
            .filter(key => key !== 'scope' && key !== 'kinds')
            .map(key => T('alerts.param.' + key) + ': ' + p[key]);
        if (p.kinds && p.kinds.length > 0) {
            parts.push(p.kinds.map(k => T('stats.kind.' + k)).join(', '));
        }
        const scope = p.scope;
        if (scope) {
            const names = (scope.rhinos || []).map(id => {
                const found = deps.rhinos().find(r => r.id === id);
                return found ? found.name : '#' + id;
            });
            const words = names
                .concat((scope.sexes || []).map(x => T('sex.' + x)))
                .concat((scope.classes || []).map(x => T('alerts.class', { cls: x })));
            parts.push(words.length > 0 ? words.join(', ') : T('alerts.allRhinos'));
        }
        return parts.join('; ');
    }

    /**
     * How a rule sends.
     *
     * @param {Object} rule The rule.
     * @returns {string} HTML.
     */
    function sendsHtml(rule) {
        const people = (rule.recipients || [])
            .map(id => config.recipients.find(r => r.id === id))
            .filter(Boolean)
            .map(r => r.name)
            .concat(teamNames(rule.recipient_teams));
        const channels = (rule.channels || ['app']).map(c => T('alerts.channel.' + c)).join(', ');
        const quiet =
            rule.quiet_from && rule.quiet_to
                ? '<div class="small muted">' +
                  esc(T('alerts.quietShort', { from: rule.quiet_from, to: rule.quiet_to })) +
                  '</div>'
                : '';
        return (
            esc(channels) +
            (people.length ? '<div class="small">' + esc(people.join(', ')) + '</div>' : '') +
            quiet
        );
    }

    /**
     * The names of teams.
     *
     * @param {number[]} ids Team ids.
     * @returns {string[]} Names.
     */
    function teamNames(ids) {
        return (ids || [])
            .map(id => config.teams.find(team => team.id === id))
            .filter(Boolean)
            .map(team => team.name);
    }

    /**
     * Who sees a rule's alerts, in words.
     *
     * @param {Object} rule The rule.
     * @returns {string} HTML.
     */
    function shownHtml(rule) {
        const audience = rule.audience || {};
        const names = teamNames(audience.teams).concat(
            (audience.people || []).map(user => {
                const person = config.people.find(p => p.username === user);
                return person ? person.name : user;
            })
        );
        return names.length > 0
            ? esc(names.join(', '))
            : '<span class="muted">' + esc(T('alerts.superusersOnly')) + '</span>';
    }

    /**
     * The rules.
     *
     * @param {Element} out Where to draw.
     * @returns {void}
     */
    function drawRules(out) {
        const rows = config.rules.map(rule => [
            '<strong>' +
                esc(rule.name) +
                '</strong>' +
                (rule.active ? '' : ' <span class="tag">' + esc(T('alerts.off')) + '</span>') +
                '<div class="small muted">' +
                esc(T('alerts.kind.' + rule.kind)) +
                '</div>',
            esc(ruleSummary(rule)),
            severityTag(rule.severity),
            shownHtml(rule),
            sendsHtml(rule),
            '<div class="row nowrap"><button type="button" data-edit="' +
                rule.id +
                '">' +
                esc(T('button.edit')) +
                '</button><button type="button" class="danger" data-remove="' +
                rule.id +
                '">' +
                esc(T('button.remove')) +
                '</button></div>'
        ]);
        out.innerHTML =
            '<div class="card toolbar"><p class="small muted grow">' +
            esc(T('alerts.rulesHelp')) +
            '</p><button type="button" class="primary" id="rule-add">' +
            esc(T('alerts.addRule')) +
            '</button></div>' +
            table(
                [
                    'alerts.col.rule',
                    'alerts.col.settings',
                    'alerts.col.severity',
                    'alerts.col.shownTo',
                    'alerts.col.sends',
                    'table.blank'
                ],
                rows,
                T('alerts.noRules')
            ) +
            (config.rules.length === 0 ? suggestionsHtml() : '');
        $('#rule-add').addEventListener('click', () => kindPicker(out));
        $all('[data-edit]', out).forEach(button => {
            button.addEventListener('click', () => {
                const rule = config.rules.find(r => String(r.id) === button.dataset.edit);
                ruleForm(rule.kind, rule, out);
            });
        });
        $all('[data-remove]', out).forEach(button => {
            button.addEventListener('click', () => removeRule(button.dataset.remove, out));
        });
        $all('[data-suggest]', out).forEach(button => {
            button.addEventListener('click', () => ruleForm(button.dataset.suggest, null, out));
        });
    }

    /**
     * Rules most reserves start with, offered while there are none.
     *
     * @returns {string} HTML.
     */
    function suggestionsHtml() {
        return (
            '<div class="card" style="margin-top:16px"><h3>' +
            esc(T('alerts.suggestTitle')) +
            '</h3><div class="chips">' +
            ['not_seen', 'mortality', 'condition', 'review_backlog', 'sync_stale', 'backup_old']
                .map(
                    kind =>
                        '<button type="button" class="chip" data-suggest="' +
                        kind +
                        '">' +
                        esc(T('alerts.kind.' + kind)) +
                        '</button>'
                )
                .join('') +
            '</div></div>'
        );
    }

    /**
     * Choose what a new rule watches.
     *
     * @param {Element} out The rules part, drawn again after saving.
     * @returns {void}
     */
    function kindPicker(out) {
        form(
            {
                title: T('alerts.addRule'),
                ok: 'button.next',
                fields: [
                    {
                        k: 'kind',
                        l: 'alerts.field.kind',
                        t: 'select',
                        req: true,
                        o: config.kinds.map(k => [k.kind, T('alerts.kind.' + k.kind)])
                    },
                    { t: 'note', text: T('alerts.kindsHelp') }
                ],
                values: { kind: 'not_seen' }
            },
            async values => {
                // the picker closes when this returns; the rule form opens just after
                setTimeout(() => ruleForm(values.kind, null, out), 0);
            }
        );
    }

    /**
     * The form for a rule.
     *
     * @param {string} kind What it watches.
     * @param {Object|null} rule The rule to change, or null for a new one.
     * @param {Element} out The rules part.
     * @returns {void}
     */
    function ruleForm(kind, rule, out) {
        const spec = config.kinds.find(k => k.kind === kind);
        const p = (rule && rule.params) || {};
        const scope = p.scope || {};
        const fields = [
            { t: 'note', text: T('alerts.kindHelp.' + kind) },
            { k: 'name', l: 'alerts.field.name', req: true }
        ];
        const values = {
            name: rule ? rule.name : T('alerts.kind.' + kind),
            severity: rule ? rule.severity : defaultSeverity(kind),
            channels: rule ? rule.channels : ['app'],
            recipients: rule ? (rule.recipients || []).map(String) : [],
            recipient_teams: rule ? (rule.recipient_teams || []).map(String) : [],
            shown_teams: rule && rule.audience ? (rule.audience.teams || []).map(String) : [],
            shown_people: rule && rule.audience ? rule.audience.people || [] : [],
            repeat_hours: rule ? rule.repeat_hours : 0,
            quiet_from: rule ? rule.quiet_from : '',
            quiet_to: rule ? rule.quiet_to : '',
            quiet_critical: rule ? rule.quiet_critical : true,
            days: (rule ? rule.days : WEEKDAYS).map(String),
            active: rule ? rule.active : true,
            rhinos: (scope.rhinos || []).map(String),
            sexes: scope.sexes || [],
            classes: scope.classes || []
        };
        Object.keys(spec.params).forEach(key => {
            const param = spec.params[key];
            values['p_' + key] = p[key] === undefined ? param.def : p[key];
            if (param.many) {
                fields.push({
                    k: 'p_' + key,
                    l: 'alerts.param.' + key,
                    t: 'checks',
                    help: 'alerts.paramHelp.' + key,
                    o: param.many.map(v => [v, T('stats.kind.' + v)])
                });
            } else {
                fields.push({
                    k: 'p_' + key,
                    l: 'alerts.param.' + key,
                    t: 'number',
                    step: param.step || 1,
                    req: true,
                    help: 'alerts.paramHelp.' + key
                });
            }
        });
        if (spec.rhino_scope) {
            fields.push(
                {
                    k: 'rhinos',
                    l: 'alerts.field.rhinos',
                    t: 'checks',
                    help: 'alerts.field.rhinosHelp',
                    o: deps
                        .rhinos()
                        .filter(r => r.status === 'alive')
                        .map(r => [r.id, r.name + (r.code ? ' (' + r.code + ')' : '')])
                },
                {
                    k: 'sexes',
                    l: 'alerts.field.sexes',
                    t: 'checks',
                    o: SEXES.map(x => [x, T('sex.' + x)])
                },
                {
                    k: 'classes',
                    l: 'alerts.field.classes',
                    t: 'checks',
                    o: AGE_CLASSES.map(x => [x, T('alerts.class', { cls: x })])
                }
            );
        }
        fields.push(
            {
                k: 'severity',
                l: 'alerts.field.severity',
                t: 'select',
                o: SEVERITIES.map(s => [s, T('alerts.severity.' + s)])
            },
            {
                k: 'shown_teams',
                l: 'alerts.field.shownTeams',
                t: 'checks',
                help: config.teams.length ? 'alerts.field.shownHelp' : 'alerts.field.noTeams',
                o: config.teams.map(team => [team.id, team.name])
            },
            {
                k: 'shown_people',
                l: 'alerts.field.shownPeople',
                t: 'checks',
                o: peopleOptions()
            },
            {
                k: 'channels',
                l: 'alerts.field.channels',
                t: 'checks',
                help: 'alerts.field.channelsHelp',
                o: [
                    ['app', T('alerts.channel.app'), true],
                    ['email', T('alerts.channel.email')],
                    ['whatsapp', T('alerts.channel.whatsapp')],
                    ['telegram', T('alerts.channel.telegram')]
                ]
            },
            {
                k: 'recipients',
                l: 'alerts.field.recipients',
                t: 'checks',
                help: config.recipients.length ? null : 'alerts.field.noRecipients',
                o: config.recipients.map(r => [
                    r.id,
                    r.name + (r.active ? '' : ' (' + T('alerts.off') + ')')
                ])
            },
            {
                k: 'recipient_teams',
                l: 'alerts.field.recipientTeams',
                t: 'checks',
                help: 'alerts.field.recipientTeamsHelp',
                o: config.teams.map(team => [team.id, team.name])
            },
            {
                k: 'repeat_hours',
                l: 'alerts.field.repeat',
                t: 'number',
                help: 'alerts.field.repeatHelp'
            },
            { k: 'quiet_from', l: 'alerts.field.quietFrom', t: 'time' },
            { k: 'quiet_to', l: 'alerts.field.quietTo', t: 'time', help: 'alerts.field.quietHelp' },
            { k: 'quiet_critical', l: 'alerts.field.quietCritical', t: 'check' },
            {
                k: 'days',
                l: 'alerts.field.days',
                t: 'checks',
                help: 'alerts.field.daysHelp',
                o: WEEKDAYS.map(d => [d, T('weekday.' + d)])
            },
            { k: 'active', l: 'alerts.field.active', t: 'check' }
        );
        form(
            {
                title: T(rule ? 'alerts.editRule' : 'alerts.newRule', {
                    kind: T('alerts.kind.' + kind)
                }),
                fields,
                values
            },
            async v => {
                const params = {};
                Object.keys(spec.params).forEach(key => {
                    params[key] = v['p_' + key];
                });
                if (spec.rhino_scope) {
                    params.scope = {
                        rhinos: (v.rhinos || []).map(Number),
                        sexes: v.sexes || [],
                        classes: v.classes || []
                    };
                }
                await api('alert_rule_save', {
                    id: rule ? rule.id : undefined,
                    kind,
                    name: v.name,
                    params,
                    severity: v.severity,
                    channels: v.channels,
                    recipients: (v.recipients || []).map(Number),
                    recipient_teams: (v.recipient_teams || []).map(Number),
                    audience: {
                        teams: (v.shown_teams || []).map(Number),
                        people: v.shown_people || []
                    },
                    repeat_hours: v.repeat_hours,
                    quiet_from: v.quiet_from || '',
                    quiet_to: v.quiet_to || '',
                    quiet_critical: v.quiet_critical,
                    days: (v.days || []).map(Number),
                    active: v.active
                });
                config = (await api('alerts_config')).data;
                drawRules(out);
                banner(T('alerts.ruleSaved'), false);
            }
        );
    }

    /**
     * The severity a new rule of a kind starts with.
     *
     * @param {string} kind The kind.
     * @returns {string} The severity.
     */
    function defaultSeverity(kind) {
        if (kind === 'mortality' || kind === 'log_broken') {
            return 'critical';
        }
        return ['calf', 'notch_due', 'dehorn_due', 'seen_again'].indexOf(kind) >= 0
            ? 'info'
            : 'warning';
    }

    /**
     * Remove a rule, after asking.
     *
     * @param {string} id The rule.
     * @param {Element} out The rules part.
     * @returns {void}
     */
    function removeRule(id, out) {
        const rule = config.rules.find(r => String(r.id) === id);
        form(
            {
                title: T('alerts.removeRule', { name: rule.name }),
                ok: 'button.remove',
                fields: [{ t: 'note', text: T('alerts.removeRuleNote') }],
                values: {}
            },
            async () => {
                await api('alert_rule_remove', { id: rule.id });
                config = (await api('alerts_config')).data;
                drawRules(out);
            }
        );
    }

    /* ---------- teams ---------- */

    /**
     * Everyone who has signed in, as choices: name, username and whether online.
     *
     * @returns {Array<Array>} [username, label] pairs.
     */
    function peopleOptions() {
        return config.people.map(p => [
            p.username,
            p.name +
                (p.name.toLowerCase() === p.username ? '' : ' (' + p.username + ')') +
                (p.online ? ' ●' : '')
        ]);
    }

    /**
     * The teams.
     *
     * @param {Element} out Where to draw.
     * @returns {void}
     */
    function drawTeams(out) {
        const nameOf = user => {
            const person = config.people.find(p => p.username === user);
            return person ? person.name : user;
        };
        const rows = config.teams.map(team => [
            '<strong>' +
                esc(team.name) +
                '</strong>' +
                (team.note ? '<div class="small muted">' + esc(team.note) + '</div>' : ''),
            team.members.length
                ? esc(team.members.map(nameOf).join(', '))
                : '<span class="muted">' + esc(T('alerts.noMembers')) + '</span>',
            '<div class="row nowrap"><button type="button" data-edit="' +
                team.id +
                '">' +
                esc(T('button.edit')) +
                '</button><button type="button" class="danger" data-remove="' +
                team.id +
                '">' +
                esc(T('button.remove')) +
                '</button></div>'
        ]);
        out.innerHTML =
            '<div class="card toolbar"><p class="small muted grow">' +
            esc(T('alerts.teamsHelp')) +
            '</p><a class="button-like" href="#/signins/people">' +
            esc(T('alerts.seeSignins')) +
            '</a><button type="button" class="primary" id="team-add">' +
            esc(T('alerts.addTeam')) +
            '</button></div>' +
            table(
                ['alerts.col.team', 'alerts.col.members', 'table.blank'],
                rows,
                T('alerts.noTeams')
            );
        $('#team-add').addEventListener('click', () => teamForm(null, out));
        $all('[data-edit]', out).forEach(button => {
            button.addEventListener('click', () =>
                teamForm(
                    config.teams.find(x => String(x.id) === button.dataset.edit),
                    out
                )
            );
        });
        $all('[data-remove]', out).forEach(button => {
            button.addEventListener('click', () => {
                const team = config.teams.find(x => String(x.id) === button.dataset.remove);
                form(
                    {
                        title: T('alerts.removeTeam', { name: team.name }),
                        ok: 'button.remove',
                        fields: [{ t: 'note', text: T('alerts.removeTeamNote') }],
                        values: {}
                    },
                    async () => {
                        await api('team_remove', { id: team.id });
                        config = (await api('alerts_config')).data;
                        drawTeams(out);
                    }
                );
            });
        });
    }

    /**
     * The form for a team.
     *
     * @param {Object|null} team The team to change, or null.
     * @param {Element} out The teams part.
     * @returns {void}
     */
    function teamForm(team, out) {
        form(
            {
                title: T(team ? 'alerts.editTeam' : 'alerts.addTeam'),
                fields: [
                    { k: 'name', l: 'alerts.col.team', req: true },
                    { k: 'note', l: 'alerts.field.note' },
                    {
                        k: 'members',
                        l: 'alerts.col.members',
                        t: 'checks',
                        help: 'alerts.field.membersHelp',
                        o: peopleOptions()
                    }
                ],
                values: team
                    ? { name: team.name, note: team.note, members: team.members }
                    : { members: [] }
            },
            async v => {
                await api('team_save', Object.assign({ id: team ? team.id : undefined }, v));
                config = (await api('alerts_config')).data;
                drawTeams(out);
            }
        );
    }

    /* ---------- people ---------- */

    /**
     * The people who receive alerts.
     *
     * @param {Element} out Where to draw.
     * @returns {void}
     */
    function drawPeople(out) {
        const rows = config.recipients.map(person => [
            '<strong>' +
                esc(person.name) +
                '</strong>' +
                (person.active ? '' : ' <span class="tag">' + esc(T('alerts.off')) + '</span>') +
                (person.note ? '<div class="small muted">' + esc(person.note) + '</div>' : ''),
            esc(person.email || ''),
            esc(person.whatsapp || ''),
            esc(person.telegram || ''),
            '<div class="row nowrap"><button type="button" data-edit="' +
                person.id +
                '">' +
                esc(T('button.edit')) +
                '</button>' +
                (person.email
                    ? '<button type="button" data-test="email" data-id="' +
                      person.id +
                      '">' +
                      esc(T('alerts.testEmail')) +
                      '</button>'
                    : '') +
                (person.whatsapp
                    ? '<button type="button" data-test="whatsapp" data-id="' +
                      person.id +
                      '">' +
                      esc(T('alerts.testWhatsapp')) +
                      '</button>'
                    : '') +
                (person.telegram
                    ? '<button type="button" data-test="telegram" data-id="' +
                      person.id +
                      '">' +
                      esc(T('alerts.testTelegram')) +
                      '</button>'
                    : '') +
                '<button type="button" class="danger" data-remove="' +
                person.id +
                '">' +
                esc(T('button.remove')) +
                '</button></div>'
        ]);
        out.innerHTML =
            '<div class="card toolbar"><p class="small muted grow">' +
            esc(T('alerts.peopleHelp')) +
            '</p><button type="button" class="primary" id="person-add">' +
            esc(T('alerts.addPerson')) +
            '</button></div>' +
            table(
                [
                    'alerts.col.name',
                    'alerts.col.email',
                    'alerts.col.whatsapp',
                    'alerts.col.telegram',
                    'table.blank'
                ],
                rows,
                T('alerts.noPeople')
            );
        $('#person-add').addEventListener('click', () => personForm(null, out));
        $all('[data-edit]', out).forEach(button => {
            button.addEventListener('click', () =>
                personForm(
                    config.recipients.find(r => String(r.id) === button.dataset.edit),
                    out
                )
            );
        });
        $all('[data-remove]', out).forEach(button => {
            button.addEventListener('click', async () => {
                const person = config.recipients.find(r => String(r.id) === button.dataset.remove);
                form(
                    {
                        title: T('alerts.removePerson', { name: person.name }),
                        ok: 'button.remove',
                        fields: [{ t: 'note', text: T('alerts.removePersonNote') }],
                        values: {}
                    },
                    async () => {
                        await api('alert_recipient_remove', { id: person.id });
                        config = (await api('alerts_config')).data;
                        drawPeople(out);
                    }
                );
            });
        });
        $all('[data-test]', out).forEach(button => {
            button.addEventListener('click', async () => {
                button.disabled = true;
                try {
                    await api('alert_test', {
                        channel: button.dataset.test,
                        recipient_id: Number(button.dataset.id)
                    });
                    banner(T('alerts.testSent'), false);
                } catch (err) {
                    banner(err.message, true);
                } finally {
                    button.disabled = false;
                }
            });
        });
    }

    /**
     * The form for a person.
     *
     * @param {Object|null} person The person to change, or null.
     * @param {Element} out The people part.
     * @returns {void}
     */
    function personForm(person, out) {
        form(
            {
                title: T(person ? 'alerts.editPerson' : 'alerts.addPerson'),
                fields: [
                    { k: 'name', l: 'alerts.col.name', req: true },
                    { k: 'email', l: 'alerts.col.email', t: 'email' },
                    { k: 'whatsapp', l: 'alerts.col.whatsapp', help: 'alerts.field.phoneHelp' },
                    { k: 'telegram', l: 'alerts.col.telegram', help: 'alerts.field.telegramHelp' },
                    {
                        k: 'username',
                        l: 'alerts.field.username',
                        t: 'select',
                        help: 'alerts.field.usernameHelp',
                        o: [['', T('alerts.field.noUsername')]].concat(peopleOptions())
                    },
                    { k: 'note', l: 'alerts.field.note' },
                    { k: 'active', l: 'alerts.field.personActive', t: 'check' },
                    { t: 'note', text: T('alerts.consentNote') }
                ],
                values: Object.assign({ active: true }, person || {}, {
                    active: person ? person.active === 1 : true
                })
            },
            async v => {
                await api(
                    'alert_recipient_save',
                    Object.assign({ id: person ? person.id : undefined }, v)
                );
                config = (await api('alerts_config')).data;
                drawPeople(out);
            }
        );
    }

    /* ---------- delivery ---------- */

    /**
     * One field of the delivery settings.
     *
     * @param {Object} o The field: name, label (a language key), value, and optionally
     *     type, options ([value, label]), help, placeholder and show (the choice it belongs to).
     * @returns {string} HTML.
     */
    function field(o) {
        const { name, value } = o;
        const labelKey = o.label;
        let input;
        if (o.options) {
            input =
                '<select name="' +
                name +
                '">' +
                o.options
                    .map(
                        x =>
                            '<option value="' +
                            esc(x[0]) +
                            '"' +
                            (String(x[0]) === String(value) ? ' selected' : '') +
                            '>' +
                            esc(x[1]) +
                            '</option>'
                    )
                    .join('') +
                '</select>';
        } else {
            input =
                '<input name="' +
                name +
                '" type="' +
                (o.type || 'text') +
                '" value="' +
                esc(value === undefined || value === null ? '' : value) +
                '"' +
                (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') +
                ' autocomplete="off">';
        }
        return (
            '<label' +
            (o.show ? ' data-show="' + o.show + '"' : '') +
            '>' +
            esc(T(labelKey)) +
            input +
            (o.help ? '<span class="small muted">' + esc(T(o.help)) + '</span>' : '') +
            '</label>'
        );
    }

    /**
     * Numbered steps from the language file.
     *
     * @param {string} prefix Key prefix; keys prefix.1, prefix.2 ... are used while they exist.
     * @param {string} [show] The choice the steps belong to.
     * @returns {string} HTML.
     */
    function steps(prefix, show) {
        const items = [];
        for (let i = 1; T(prefix + '.' + i) !== prefix + '.' + i && i < 20; i++) {
            items.push('<li>' + esc(T(prefix + '.' + i)) + '</li>');
        }
        return (
            '<ol class="steps"' +
            (show ? ' data-show="' + show + '"' : '') +
            '>' +
            items.join('') +
            '</ol>'
        );
    }

    /** Settings each email provider fills in. */
    const PROVIDERS = {
        gmail: { method: 'smtp', host: 'smtp.gmail.com', port: 587, security: 'starttls' },
        m365: { method: 'graph' },
        outlook: { method: 'off' },
        other: { method: 'smtp' },
        off: { method: 'off' }
    };

    /**
     * The provider a saved setting belongs to.
     *
     * @param {Object} email The email settings.
     * @returns {string} The provider.
     */
    function providerOf(email) {
        if (email.provider && PROVIDERS[email.provider]) {
            return email.provider;
        }
        if (email.method === 'graph') {
            return 'm365';
        }
        if (email.method === 'smtp') {
            return email.host === 'smtp.gmail.com' ? 'gmail' : 'other';
        }
        return 'off';
    }

    /**
     * The email part of the Sending tab.
     *
     * @param {Object} d The delivery settings.
     * @param {function(string): string} secretHint Says whether a secret is kept.
     * @returns {string} HTML.
     */
    function emailCard(d, secretHint) {
        const smtp = 'gmail other';
        return (
            '<div class="card"><h3>' +
            esc(T('alerts.emailTitle')) +
            '</h3>' +
            field({
                name: 'email_provider',
                label: 'alerts.field.provider',
                value: providerOf(d.email),
                options: ['off', 'gmail', 'm365', 'other', 'outlook'].map(x => [
                    x,
                    T('alerts.provider.' + x)
                ])
            }) +
            steps('alerts.steps.gmail', 'gmail') +
            steps('alerts.steps.m365', 'm365') +
            steps('alerts.steps.other', 'other') +
            '<p class="small" data-show="outlook">' +
            esc(T('alerts.outlookNote')) +
            '</p>' +
            field({
                name: 'email_host',
                label: 'alerts.field.host',
                value: d.email.host,
                show: 'other'
            }) +
            field({
                name: 'email_port',
                label: 'alerts.field.port',
                value: d.email.port,
                type: 'number',
                show: 'other'
            }) +
            field({
                name: 'email_security',
                label: 'alerts.field.security',
                value: d.email.security,
                show: 'other',
                options: [
                    ['starttls', 'STARTTLS'],
                    ['tls', 'TLS'],
                    ['none', T('alerts.field.securityNone')]
                ]
            }) +
            field({
                name: 'email_user',
                label: 'alerts.field.user',
                value: d.email.user,
                show: smtp
            }) +
            field({
                name: 'smtp_password',
                label: 'alerts.field.password',
                value: '',
                type: 'password',
                show: smtp,
                placeholder: secretHint('smtp_password')
            }) +
            field({
                name: 'email_from',
                label: 'alerts.field.from',
                value: d.email.from,
                type: 'email',
                show: smtp
            }) +
            field({
                name: 'email_fromName',
                label: 'alerts.field.fromName',
                value: d.email.fromName,
                show: smtp
            }) +
            field({
                name: 'email_tenant',
                label: 'alerts.field.tenant',
                value: d.email.tenant,
                show: 'm365'
            }) +
            field({
                name: 'email_client_id',
                label: 'alerts.field.clientId',
                value: d.email.client_id,
                show: 'm365'
            }) +
            field({
                name: 'graph_secret',
                label: 'alerts.field.clientSecret',
                value: '',
                type: 'password',
                show: 'm365',
                placeholder: secretHint('graph_secret')
            }) +
            field({
                name: 'email_sender',
                label: 'alerts.field.sender',
                value: d.email.sender,
                type: 'email',
                show: 'm365',
                help: 'alerts.field.senderHelp'
            }) +
            '<div class="test-row" data-show="gmail other m365"><label>' +
            esc(T('alerts.field.testTo')) +
            '<input name="test_to" type="email" autocomplete="off"></label>' +
            '<button type="button" id="email-test">' +
            esc(T('alerts.sendTest')) +
            '</button></div><p class="small muted" data-show="gmail other m365">' +
            esc(T('alerts.testHelp')) +
            '</p></div>'
        );
    }

    /**
     * The Telegram part of the Sending tab.
     *
     * @param {Object} d The delivery settings.
     * @param {function(string): string} secretHint Says whether a secret is kept.
     * @returns {string} HTML.
     */
    function telegramCard(d, secretHint) {
        return (
            '<div class="card"><h3>' +
            esc(T('alerts.telegramTitle')) +
            '</h3>' +
            field({
                name: 'telegram_method',
                label: 'alerts.field.method',
                value: d.telegram.method,
                options: [
                    ['off', T('alerts.method.off')],
                    ['bot', T('alerts.method.bot')]
                ]
            }) +
            steps('alerts.steps.telegram', 'bot') +
            field({
                name: 'telegram_token',
                label: 'alerts.field.botToken',
                value: '',
                type: 'password',
                show: 'bot',
                placeholder: secretHint('telegram_token')
            }) +
            '<div class="row" data-show="bot"><button type="button" id="telegram-look">' +
            esc(T('alerts.findChats')) +
            '</button></div><div id="telegram-chats" data-show="bot"></div>' +
            '<p class="small muted" data-show="bot">' +
            esc(T('alerts.telegramNote')) +
            '</p></div>'
        );
    }

    /**
     * Show the bot and the chats that wrote to it.
     *
     * @param {HTMLFormElement} formEl The form.
     * @returns {Promise<void>} Done.
     */
    async function lookTelegram(formEl) {
        const box = $('#telegram-chats');
        box.innerHTML = '<p class="muted small">' + esc(T('alerts.looking')) + '</p>';
        try {
            const found = (
                await api('alert_telegram', { token: formEl.elements.telegram_token.value.trim() })
            ).data;
            const rows = found.chats.map(chat => [
                esc(chat.name),
                esc(T('alerts.chatKind.' + (chat.kind || 'private'))),
                '<code>' + esc(chat.id) + '</code>'
            ]);
            box.innerHTML =
                '<p class="small">' +
                esc(T('alerts.botFound', { name: found.bot.name, username: found.bot.username })) +
                '</p>' +
                table(CHAT_COLUMNS, rows, T('alerts.noChats'));
        } catch (err) {
            box.innerHTML = '<p class="error small">' + esc(err.message) + '</p>';
        }
    }

    /**
     * The delivery settings.
     *
     * @param {Element} out Where to draw.
     * @returns {void}
     */
    function drawDelivery(out) {
        const d = config.delivery;
        const set = config.secrets_set;
        const secretHint = key => (set[key] ? T('alerts.secretSet') : T('alerts.secretNotSet'));
        out.innerHTML =
            '<form id="delivery" class="grid g2">' +
            emailCard(d, secretHint) +
            telegramCard(d, secretHint) +
            '<div class="card"><h3>' +
            esc(T('alerts.whatsappTitle')) +
            '</h3>' +
            field({
                name: 'whatsapp_method',
                label: 'alerts.field.method',
                value: d.whatsapp.method,
                options: [
                    ['off', T('alerts.method.off')],
                    ['cloud', T('alerts.method.cloud')]
                ]
            }) +
            '<details class="guide"><summary>' +
            esc(T('alerts.whatsappGuide')) +
            '</summary>' +
            steps('alerts.steps.whatsapp') +
            '<p class="small muted">' +
            esc(T('alerts.whatsappCost')) +
            '</p><p class="small muted">' +
            esc(T('alerts.whatsappExisting')) +
            '</p></details>' +
            field({
                name: 'whatsapp_phone_id',
                label: 'alerts.field.phoneId',
                value: d.whatsapp.phone_id,
                show: 'cloud',
                help: 'alerts.field.phoneIdHelp'
            }) +
            field({
                name: 'whatsapp_token',
                label: 'alerts.field.token',
                value: '',
                type: 'password',
                show: 'cloud',
                placeholder: secretHint('whatsapp_token')
            }) +
            field({
                name: 'whatsapp_mode',
                label: 'alerts.field.mode',
                value: d.whatsapp.mode,
                show: 'cloud',
                options: [
                    ['template', T('alerts.mode.template')],
                    ['text', T('alerts.mode.text')]
                ]
            }) +
            field({
                name: 'whatsapp_template',
                label: 'alerts.field.template',
                value: d.whatsapp.template,
                show: 'cloud',
                help: 'alerts.field.templateHelp'
            }) +
            field({
                name: 'whatsapp_language',
                label: 'alerts.field.language',
                value: d.whatsapp.language,
                show: 'cloud'
            }) +
            field({
                name: 'whatsapp_api_version',
                label: 'alerts.field.apiVersion',
                value: d.whatsapp.api_version,
                show: 'cloud'
            }) +
            '</div>' +
            '<div class="card"><h3>' +
            esc(T('alerts.messageTitle')) +
            '</h3><label class="check"><input type="checkbox" name="places"' +
            (d.places ? ' checked' : '') +
            '> ' +
            esc(T('alerts.field.places')) +
            '</label><p class="small muted">' +
            esc(T('alerts.placesNote')) +
            '</p>' +
            field({
                name: 'link',
                label: 'alerts.field.link',
                value: d.link,
                type: 'url',
                help: 'alerts.field.linkHelp'
            }) +
            '<div class="row end"><button type="button" id="delivery-clear">' +
            esc(T('alerts.clearSecrets')) +
            '</button><button type="submit" class="primary">' +
            esc(T('form.save')) +
            '</button></div></div></form>';
        const formEl = $('#delivery');
        const showFor = () => {
            const chosen = [
                formEl.elements['email_provider'].value,
                formEl.elements['whatsapp_method'].value,
                formEl.elements['telegram_method'].value
            ];
            $all('[data-show]', formEl).forEach(el => {
                const wants = el.dataset.show.split(' ');
                el.classList.toggle('hidden', !wants.some(w => chosen.indexOf(w) >= 0));
            });
        };
        ['email_provider', 'whatsapp_method', 'telegram_method'].forEach(name => {
            formEl.elements[name].addEventListener('change', showFor);
        });
        showFor();
        formEl.addEventListener('submit', event => {
            event.preventDefault();
            saveDelivery(formEl, [], out);
        });
        $('#telegram-look').addEventListener('click', () => lookTelegram(formEl));
        $('#email-test').addEventListener('click', async () => {
            const to = formEl.elements.test_to.value.trim();
            try {
                await api('alert_test', { channel: 'email', to });
                banner(T('alerts.testAccepted', { to }), false);
            } catch (err) {
                banner(err.message, true);
            }
        });
        $('#delivery-clear').addEventListener('click', () => {
            form(
                {
                    title: T('alerts.clearSecrets'),
                    ok: 'alerts.clearSecretsOk',
                    fields: [{ t: 'note', text: T('alerts.clearSecretsNote') }],
                    values: {}
                },
                async () =>
                    saveDelivery(
                        formEl,
                        ['smtp_password', 'graph_secret', 'whatsapp_token', 'telegram_token'],
                        out
                    )
            );
        });
    }

    /**
     * Save the delivery settings.
     *
     * @param {HTMLFormElement} formEl The form.
     * @param {string[]} clear Secrets to remove.
     * @param {Element} out The delivery part.
     * @returns {Promise<void>} Done.
     */
    async function saveDelivery(formEl, clear, out) {
        const el = name => formEl.elements[name].value.trim();
        const provider = el('email_provider');
        const preset = PROVIDERS[provider] || PROVIDERS.off;
        const body = {
            email: {
                provider,
                method: preset.method,
                host: preset.host || el('email_host'),
                port: preset.port || Number(el('email_port')) || 587,
                security: preset.security || el('email_security'),
                user: el('email_user'),
                from: el('email_from'),
                fromName: el('email_fromName'),
                tenant: el('email_tenant'),
                client_id: el('email_client_id'),
                sender: el('email_sender')
            },
            whatsapp: {
                method: el('whatsapp_method'),
                phone_id: el('whatsapp_phone_id'),
                mode: el('whatsapp_mode'),
                template: el('whatsapp_template'),
                language: el('whatsapp_language'),
                api_version: el('whatsapp_api_version')
            },
            telegram: { method: el('telegram_method') },
            places: formEl.elements.places.checked,
            link: el('link'),
            smtp_password: el('smtp_password'),
            graph_secret: el('graph_secret'),
            whatsapp_token: el('whatsapp_token'),
            telegram_token: el('telegram_token'),
            clear_secrets: clear
        };
        try {
            config = (await api('alert_delivery_save', body)).data;
            drawDelivery(out);
            banner(T('alerts.deliverySaved'), false);
        } catch (err) {
            banner(err.message, true);
            throw err;
        }
    }

    return { start, refresh, page };
};
