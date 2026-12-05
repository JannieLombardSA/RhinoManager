'use strict';
/**
 * Rhino Manager: the period filter, the same on every page that filters by date.
 *
 * Quick choices (last 7, 30 and 90 days, last 12 months, this year, all time) and a From and
 * To date with a Show button. The choice is remembered per page for the life of the browser
 * tab. Days are reserve days: the reserve's hours ahead of UTC come from the program.
 */
window.RhinoPeriod = function period(deps) {
    const { T, esc } = deps;
    const DAY_MS = 86400000;
    const HOUR_MS = 3600000;
    const STORE_PREFIX = 'rhino-manager.period.';
    /** The quick choices, in the order shown, with how far back each goes. */
    const PRESETS = [
        { key: 'd7', days: 7 },
        { key: 'd30', days: 30 },
        { key: 'd90', days: 90 },
        { key: 'm12', days: 365 },
        { key: 'year' },
        { key: 'all' }
    ];
    const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

    /**
     * Today at the reserve, as yyyy-mm-dd.
     *
     * @param {number} [backDays] Days before today.
     * @returns {string} The day.
     */
    function reserveDay(backDays) {
        const ahead = Number(deps.tzHours()) || 0;
        const at = Date.now() + ahead * HOUR_MS - (backDays || 0) * DAY_MS;
        return new Date(at).toISOString().slice(0, 10);
    }

    /**
     * The days a choice stands for.
     *
     * @param {{preset: string, from: string, to: string}} choice The choice.
     * @returns {{from: string, to: string}} The days; empty for no limit.
     */
    function range(choice) {
        const preset = PRESETS.find(p => p.key === choice.preset);
        if (!preset) {
            return { from: choice.from || '', to: choice.to || '' };
        }
        if (preset.key === 'all') {
            return { from: '', to: '' };
        }
        if (preset.key === 'year') {
            return { from: reserveDay().slice(0, 4) + '-01-01', to: '' };
        }
        return { from: reserveDay(preset.days), to: '' };
    }

    /**
     * The choice last made on a page in this tab.
     *
     * @param {string} page The page.
     * @param {string} fallback The quick choice to start with.
     * @returns {{preset: string, from: string, to: string}} The choice.
     */
    function load(page, fallback) {
        try {
            const kept = JSON.parse(window.sessionStorage.getItem(STORE_PREFIX + page) || 'null');
            if (kept && typeof kept.preset === 'string') {
                return {
                    preset: kept.preset,
                    from: DAY_PATTERN.test(kept.from) ? kept.from : '',
                    to: DAY_PATTERN.test(kept.to) ? kept.to : ''
                };
            }
        } catch (err) {
            console.warn('period not read', err);
        }
        return { preset: fallback, from: '', to: '' };
    }

    /**
     * Remember a page's choice for this tab.
     *
     * @param {string} page The page.
     * @param {Object} choice The choice.
     * @returns {void}
     */
    function save(page, choice) {
        try {
            window.sessionStorage.setItem(STORE_PREFIX + page, JSON.stringify(choice));
        } catch (err) {
            console.warn('period not kept', err);
        }
    }

    /**
     * The filter as HTML.
     *
     * @param {string} id A name for this filter on the page.
     * @param {Object} choice The current choice.
     * @returns {string} HTML.
     */
    function html(id, choice) {
        const days = range(choice);
        const chips = PRESETS.map(
            p =>
                '<button type="button" class="chip' +
                (choice.preset === p.key ? ' on' : '') +
                '" data-preset="' +
                p.key +
                '">' +
                esc(T('period.' + p.key)) +
                '</button>'
        ).join('');
        return (
            '<div class="period" role="group" id="' +
            esc(id) +
            '"><div class="chips">' +
            chips +
            '</div><div class="period-days"><label><span>' +
            esc(T('period.from')) +
            '</span><input type="date" name="from" value="' +
            esc(days.from) +
            '"></label><label><span>' +
            esc(T('period.to')) +
            '</span><input type="date" name="to" value="' +
            esc(days.to) +
            '"></label><button type="button" data-show="1">' +
            esc(T('period.show')) +
            '</button></div></div>'
        );
    }

    /**
     * Make a filter drawn by html() work.
     *
     * @param {Element} root What holds the filter.
     * @param {Object} spec The filter.
     * @param {string} spec.id Its name.
     * @param {string} spec.page The page, to remember the choice.
     * @param {function(Object, {from: string, to: string}): void} spec.onChange Called with
     *     the new choice and its days.
     * @returns {void}
     */
    function bind(root, spec) {
        const { id, page, onChange } = spec;
        const box = root.querySelector('#' + id);
        const field = name => box.querySelector('input[name="' + name + '"]');
        const tell = choice => {
            save(page, choice);
            onChange(choice, range(choice));
        };
        box.querySelectorAll('[data-preset]').forEach(button => {
            button.addEventListener('click', () => {
                const choice = { preset: button.dataset.preset, from: '', to: '' };
                const days = range(choice);
                field('from').value = days.from;
                field('to').value = days.to;
                box.querySelectorAll('[data-preset]').forEach(other => {
                    other.classList.toggle('on', other === button);
                });
                tell(choice);
            });
        });
        const custom = () => {
            box.querySelectorAll('[data-preset]').forEach(other => {
                other.classList.remove('on');
            });
            tell({ preset: 'custom', from: field('from').value, to: field('to').value });
        };
        box.querySelector('[data-show]').addEventListener('click', custom);
        ['from', 'to'].forEach(name => {
            field(name).addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    custom();
                }
            });
        });
    }

    return { html, bind, range, load, save, PRESETS };
};
