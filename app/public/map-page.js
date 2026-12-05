'use strict';
/**
 * Rhino Manager: the Map page.
 *
 * Shows the sightings in the register on the reserve's outline and runs the spatial analyses
 * (heat map, home ranges, associations, space use). The arithmetic is done by the program
 * (app/spatial.js), where the methods and their references are set out; this file only asks
 * for a result and draws it. Nothing is sent to a map service, so no rhino position leaves
 * the PC.
 */
window.RhinoMapPage = function mapPage(deps) {
    const { api, T, esc, $, $all, banner } = deps;
    const DEG = Math.PI / 180;
    const METRES_PER_DEG_LAT = 110574;
    const PADDING_PX = 28;
    const MODES = ['points', 'heat', 'range', 'association', 'use'];
    const RANGE_COLOURS = [
        '#1f6fb4',
        '#d95f02',
        '#2f7d32',
        '#a3366a',
        '#6a51a3',
        '#00897b',
        '#8d5b2b',
        '#c62828'
    ];
    /** Pale yellow to dark red, for density and counts. */
    const RAMP = [
        [255, 247, 188],
        [254, 196, 79],
        [236, 112, 20],
        [153, 52, 4]
    ];
    const SCALE_BARS_M = [100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const MIN_ALPHA = 0.25;
    const MAX_ALPHA = 0.85;
    const HEAT_FLOOR = 8;
    const LINE_BASE = 1;
    const LINE_GAIN = 9;
    const SHARE = 100;

    const chosen = new Set();
    const view = { mode: 'points', from: '', to: '', smoothing: 1, cell: 1000, filter: '' };
    let rhinoList = [];
    let last = null;

    /* ---------- the page ---------- */

    /**
     * Draw the page and run the first analysis.
     *
     * @param {Element} main Where to draw.
     * @returns {Promise<void>} Done.
     */
    async function page(main) {
        rhinoList = await deps.rhinos();
        const modes = MODES.map(mode => {
            const picked = mode === view.mode ? ' selected' : '';
            return (
                '<option value="' +
                mode +
                '"' +
                picked +
                '>' +
                esc(T('map.mode.' + mode)) +
                '</option>'
            );
        }).join('');
        main.innerHTML =
            '<div class="head"><div><h1>' +
            esc(T('map.title')) +
            '</h1><div class="muted">' +
            esc(T('map.intro')) +
            '</div></div><button type="button" id="map-save">' +
            esc(T('map.savePicture')) +
            '</button></div><div class="map-layout"><form class="card" id="map-form">' +
            '<label><span>' +
            esc(T('map.show')) +
            '</span><select name="mode">' +
            modes +
            '</select></label>' +
            deps.period.html('map-period', deps.period.load('map', 'all')) +
            '<div id="map-options"></div><label><span>' +
            esc(T('map.rhinos')) +
            '</span><input type="search" id="map-filter" placeholder="' +
            esc(T('map.filter')) +
            '"></label><div class="rhino-list" id="map-rhinos"></div>' +
            '<p class="small muted" id="map-chosen"></p><div class="row end">' +
            '<button type="button" id="map-clear">' +
            esc(T('map.clear')) +
            '</button><button type="submit" class="primary">' +
            esc(T('map.draw')) +
            '</button></div></form><div><div class="card">' +
            '<canvas class="map-canvas" id="map-canvas"></canvas>' +
            '<div class="map-legend" id="map-legend"></div></div>' +
            '<div id="map-warnings"></div><div id="map-results"></div>' +
            '<div class="method" id="map-method"></div></div></div>';
        drawRhinoList();
        wire(main);
        readForm($('#map-form', main));
        await run();
    }

    /**
     * Wire the form.
     *
     * @param {Element} main The page.
     * @returns {void}
     */
    function wire(main) {
        const form = $('#map-form', main);
        form.addEventListener('submit', event => {
            event.preventDefault();
            readForm(form);
            run();
        });
        deps.period.bind(main, {
            id: 'map-period',
            page: 'map',
            onChange: () => {
                readForm(form);
                run();
            }
        });
        form.elements.mode.addEventListener('change', () => {
            readForm(form);
            run();
        });
        $('#map-filter').addEventListener('input', event => {
            view.filter = event.target.value.toLowerCase();
            drawRhinoList();
        });
        $('#map-clear').addEventListener('click', () => {
            chosen.clear();
            drawRhinoList();
        });
        $('#map-save').addEventListener('click', savePicture);
    }

    /**
     * Read the form into the view.
     *
     * @param {HTMLFormElement} form The form.
     * @returns {void}
     */
    function readForm(form) {
        view.mode = form.elements.mode.value;
        const days = deps.period.range(deps.period.load('map', 'all'));
        view.from = days.from;
        view.to = days.to;
        if (form.elements.smoothing) {
            view.smoothing = Number(form.elements.smoothing.value);
        }
        if (form.elements.cell) {
            view.cell = Number(form.elements.cell.value);
        }
    }

    /**
     * Draw the list of rhinos to choose from: alive first, then by name.
     *
     * @returns {void}
     */
    function drawRhinoList() {
        const shown = rhinoList
            .filter(r => {
                const words = (r.name + ' ' + (r.code || '')).toLowerCase();
                return words.indexOf(view.filter) >= 0;
            })
            .sort((a, b) => {
                return (
                    Number(a.status !== 'alive') - Number(b.status !== 'alive') ||
                    a.name.localeCompare(b.name)
                );
            });
        $('#map-rhinos').innerHTML = shown
            .map(r => {
                const ticked = chosen.has(r.id) ? ' checked' : '';
                const gone = r.status === 'alive' ? '' : ' (' + T('status.' + r.status) + ')';
                return (
                    '<label class="check"><input type="checkbox" value="' +
                    Number(r.id) +
                    '"' +
                    ticked +
                    '> ' +
                    esc(r.name) +
                    ' <span class="code muted">' +
                    esc(r.code || '') +
                    '</span><span class="muted">' +
                    esc(gone) +
                    '</span></label>'
                );
            })
            .join('');
        $all('#map-rhinos input').forEach(box => {
            box.addEventListener('change', () => {
                if (box.checked) {
                    chosen.add(Number(box.value));
                } else {
                    chosen.delete(Number(box.value));
                }
                showChosen();
            });
        });
        showChosen();
    }

    /**
     * Say how many rhinos are chosen.
     *
     * @returns {void}
     */
    function showChosen() {
        $('#map-chosen').textContent =
            chosen.size === 0 ? T('map.allRhinos') : T('map.chosen', { n: chosen.size });
    }

    /**
     * Show the options that belong to the analysis chosen.
     *
     * @param {Object} options What the program offers (smoothing, cells).
     * @returns {void}
     */
    function drawOptions(options) {
        const select = (name, values, label) => {
            return (
                '<label><span>' +
                esc(T('map.opt.' + name)) +
                '</span><select name="' +
                name +
                '">' +
                values
                    .map(v => {
                        const picked = v === view[name] ? ' selected' : '';
                        return (
                            '<option value="' + v + '"' + picked + '>' + esc(label(v)) + '</option>'
                        );
                    })
                    .join('') +
                '</select><span class="small muted">' +
                esc(T('map.optHelp.' + name)) +
                '</span></label>'
            );
        };
        let html = '';
        if (view.mode === 'heat' || view.mode === 'range') {
            html = select('smoothing', options.smoothing, v => {
                return v === 1 ? T('map.href') : T('map.hrefShare', { share: v });
            });
        }
        if (view.mode === 'use') {
            html = select('cell', options.cells, v => T('map.cellSize', { m: v }));
        }
        $('#map-options').innerHTML = html;
    }

    /**
     * Ask for the analysis and show it.
     *
     * @returns {Promise<void>} Done.
     */
    async function run() {
        try {
            last = (
                await api('spatial', {
                    mode: view.mode,
                    rhino_ids: Array.from(chosen),
                    from: view.from,
                    to: view.to,
                    smoothing: view.smoothing,
                    cell: view.cell
                })
            ).data;
        } catch (err) {
            banner(err.message, true);
            return;
        }
        drawOptions(last.options);
        drawMap(last);
        showWarnings(last);
        showResults(last);
        $('#map-method').innerHTML =
            '<b>' +
            esc(T('map.methodTitle')) +
            '</b> ' +
            esc(T('map.method.' + last.mode)) +
            '<br>' +
            esc(T('map.caution'));
    }

    /* ---------- drawing ---------- */

    /**
     * Work out how positions map to the canvas: everything to be drawn fits, north is up and
     * longitude is squeezed by the cosine of the latitude so shapes keep their form.
     *
     * @param {HTMLCanvasElement} canvas The canvas.
     * @param {Array<number[]>} corners Positions [lon, lat] that must fit.
     * @returns {Object} { x(lon), y(lat), metresPerPixel, width, height }.
     */
    function fit(canvas, corners) {
        const lons = corners.map(p => p[0]);
        const lats = corners.map(p => p[1]);
        const west = Math.min(...lons);
        const east = Math.max(...lons);
        const south = Math.min(...lats);
        const north = Math.max(...lats);
        const squeeze = Math.cos(((south + north) / 2) * DEG);
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const spanX = Math.max((east - west) * squeeze, 1e-6);
        const spanY = Math.max(north - south, 1e-6);
        const scale = Math.min((width - 2 * PADDING_PX) / spanX, (height - 2 * PADDING_PX) / spanY);
        const left = (width - spanX * scale) / 2;
        const top = (height - spanY * scale) / 2;
        return {
            x: lon => left + (lon - west) * squeeze * scale,
            y: lat => top + (north - lat) * scale,
            metresPerPixel: METRES_PER_DEG_LAT / scale,
            width,
            height
        };
    }

    /**
     * The positions the picture must hold: the boundary, or the sightings when there is none.
     *
     * @param {Object} data The analysis.
     * @returns {Array<number[]>} Positions [lon, lat].
     */
    function cornersOf(data) {
        if (data.boundary) {
            const box = data.boundary.bbox;
            return [
                [box[0], box[1]],
                [box[2], box[3]]
            ];
        }
        return withoutStrays(data.points);
    }

    /**
     * The points without the few that lie far from all the others (a report with a wrong
     * position), so that one stray point does not shrink the whole map to a corner.
     *
     * @param {Array<number[]>} points Positions [lon, lat].
     * @returns {Array<number[]>} The points that decide what the map shows.
     */
    function withoutStrays(points) {
        const MIN_POINTS = 8;
        const SPREADS = 8;
        const LEAST_DEGREES = 0.02;
        if (points.length < MIN_POINTS) {
            return points;
        }
        const middle = values => {
            const sorted = values.slice().sort((a, b) => a - b);
            return sorted[Math.floor(sorted.length / 2)];
        };
        const reach = axis => {
            const centre = middle(points.map(p => p[axis]));
            const spread = middle(points.map(p => Math.abs(p[axis] - centre)));
            return { centre, far: Math.max(spread * SPREADS, LEAST_DEGREES) };
        };
        const lon = reach(0);
        const lat = reach(1);
        const near = points.filter(
            p => Math.abs(p[0] - lon.centre) <= lon.far && Math.abs(p[1] - lat.centre) <= lat.far
        );
        return near.length > 0 ? near : points;
    }

    /**
     * Draw the analysis on the canvas.
     *
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function drawMap(data) {
        const canvas = $('#map-canvas');
        const ratio = window.devicePixelRatio || 1;
        canvas.width = canvas.clientWidth * ratio;
        canvas.height = canvas.clientHeight * ratio;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.fillStyle = '#f4f0e8';
        ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
        const corners = cornersOf(data);
        if (corners.length === 0) {
            message(ctx, canvas, T('map.nothing'));
            $('#map-legend').innerHTML = '';
            return;
        }
        const to = fit(canvas, corners);
        const pen = { ctx, to };
        const layers = {
            points: () => drawPoints(pen, data.points, '#1f2023'),
            heat: () => drawHeat(pen, data),
            range: () => drawRanges(pen, data),
            association: () => drawAssociations(pen, data),
            use: () => drawUse(pen, data)
        };
        if (data.mode !== 'points' && data.result) {
            layers[data.mode]();
        }
        drawBoundary(pen, data.boundary);
        if (data.mode === 'points' || !data.result) {
            layers.points();
        }
        drawScaleBar(pen);
        $('#map-legend').innerHTML = legendFor(data);
    }

    /**
     * Write a message in the middle of the canvas.
     *
     * @param {CanvasRenderingContext2D} ctx The context.
     * @param {HTMLCanvasElement} canvas The canvas.
     * @param {string} words The message.
     * @returns {void}
     */
    function message(ctx, canvas, words) {
        ctx.fillStyle = '#6d6a64';
        ctx.font = '15px "Aptos Display", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(words, canvas.clientWidth / 2, canvas.clientHeight / 2);
    }

    /**
     * Draw the reserve's outline.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object|null} boundary The boundary.
     * @returns {void}
     */
    function drawBoundary(pen, boundary) {
        if (!boundary) {
            return;
        }
        boundary.rings.forEach(ring => {
            traceRing(pen, ring);
            pen.ctx.strokeStyle = '#1f2023';
            pen.ctx.lineWidth = 2;
            pen.ctx.setLineDash([]);
            pen.ctx.stroke();
        });
    }

    /**
     * Trace a ring of positions as a closed path.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Array<number[]>} ring Positions [lon, lat].
     * @returns {void}
     */
    function traceRing(pen, ring) {
        pen.ctx.beginPath();
        ring.forEach((p, i) => {
            if (i === 0) {
                pen.ctx.moveTo(pen.to.x(p[0]), pen.to.y(p[1]));
            } else {
                pen.ctx.lineTo(pen.to.x(p[0]), pen.to.y(p[1]));
            }
        });
        pen.ctx.closePath();
    }

    /**
     * Draw sightings as dots.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Array<number[]>} points Positions [lon, lat].
     * @param {string} colour The dot colour.
     * @returns {void}
     */
    function drawPoints(pen, points, colour) {
        const RADIUS = 2.6;
        pen.ctx.fillStyle = colour;
        pen.ctx.globalAlpha = 0.55;
        points.forEach(p => {
            pen.ctx.beginPath();
            pen.ctx.arc(pen.to.x(p[0]), pen.to.y(p[1]), RADIUS, 0, 2 * Math.PI);
            pen.ctx.fill();
        });
        pen.ctx.globalAlpha = 1;
    }

    /**
     * A colour on the ramp.
     *
     * @param {number} share 0 (low) to 1 (high).
     * @returns {string} CSS colour.
     */
    function ramp(share) {
        const at = Math.max(0, Math.min(1, share)) * (RAMP.length - 1);
        const low = RAMP[Math.floor(at)];
        const high = RAMP[Math.min(RAMP.length - 1, Math.floor(at) + 1)];
        const mix = at - Math.floor(at);
        const part = i => Math.round(low[i] + (high[i] - low[i]) * mix);
        const alpha = MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * Math.min(1, share);
        return 'rgba(' + part(0) + ',' + part(1) + ',' + part(2) + ',' + alpha.toFixed(2) + ')';
    }

    /**
     * Fill the cells of a grid.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object} grid The grid's place (west, south, steps, cols).
     * @param {function(number): (string|null)} colourOf Colour of a cell by index, or null.
     * @returns {void}
     */
    function fillGrid(pen, grid, colourOf) {
        const total = grid.cols * grid.rows;
        for (let index = 0; index < total; index += 1) {
            const colour = colourOf(index);
            if (colour) {
                const col = index % grid.cols;
                const row = Math.floor(index / grid.cols);
                const x0 = pen.to.x(grid.west + col * grid.lon_step);
                const x1 = pen.to.x(grid.west + (col + 1) * grid.lon_step);
                const y0 = pen.to.y(grid.south + (row + 1) * grid.lat_step);
                const y1 = pen.to.y(grid.south + row * grid.lat_step);
                pen.ctx.fillStyle = colour;
                // half a pixel wider so no hairlines show between cells
                pen.ctx.fillRect(x0, y0, x1 - x0 + 0.5, y1 - y0 + 0.5);
            }
        }
    }

    /**
     * Draw the heat map, with the sightings faint on top.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function drawHeat(pen, data) {
        const result = data.result;
        if (!result.grid) {
            drawPoints(pen, data.points, '#1f2023');
            return;
        }
        const TOP = 255;
        fillGrid(pen, result.grid, index => {
            const value = result.values[index];
            return value >= HEAT_FLOOR ? ramp(value / TOP) : null;
        });
    }

    /**
     * Draw each home range: the kernel's 95% and 50% areas as shading, the 95% MCP as a line
     * and the 100% MCP as a dashed line.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function drawRanges(pen, data) {
        const SHADES = [null, '33', '77'];
        data.result.ranges.forEach((range, i) => {
            const colour = RANGE_COLOURS[i % RANGE_COLOURS.length];
            if (!range.kde) {
                return;
            }
            fillGrid(pen, range.kde.grid, index => {
                const level = range.kde.levels[index];
                return level > 0 ? colour + SHADES[level] : null;
            });
            pen.ctx.strokeStyle = colour;
            pen.ctx.lineWidth = 2;
            traceRing(pen, range.mcp95.ring);
            pen.ctx.setLineDash([]);
            pen.ctx.stroke();
            traceRing(pen, range.mcp100.ring);
            pen.ctx.setLineDash([6, 5]);
            pen.ctx.lineWidth = 1.2;
            pen.ctx.stroke();
            pen.ctx.setLineDash([]);
        });
    }

    /**
     * Draw associations: each rhino at the middle of its sightings, joined to the rhinos it
     * was seen with by lines whose width follows the simple ratio index.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function drawAssociations(pen, data) {
        const NODE = 5;
        const byId = new Map(data.result.rhinos.map(r => [r.id, r]));
        pen.ctx.strokeStyle = 'rgba(147, 105, 42, 0.7)';
        data.result.pairs.forEach(pair => {
            const a = byId.get(pair.a_id);
            const b = byId.get(pair.b_id);
            pen.ctx.lineWidth = LINE_BASE + pair.sri * LINE_GAIN;
            pen.ctx.beginPath();
            pen.ctx.moveTo(pen.to.x(a.lon), pen.to.y(a.lat));
            pen.ctx.lineTo(pen.to.x(b.lon), pen.to.y(b.lat));
            pen.ctx.stroke();
        });
        pen.ctx.font = '12px "Aptos Display", "Segoe UI", sans-serif';
        pen.ctx.textAlign = 'left';
        const linked = new Set();
        data.result.pairs.forEach(pair => {
            linked.add(pair.a_id);
            linked.add(pair.b_id);
        });
        data.result.rhinos
            .filter(r => linked.has(r.id))
            .forEach(r => {
                pen.ctx.fillStyle = '#1f2023';
                pen.ctx.beginPath();
                pen.ctx.arc(pen.to.x(r.lon), pen.to.y(r.lat), NODE, 0, 2 * Math.PI);
                pen.ctx.fill();
                pen.ctx.fillText(r.name, pen.to.x(r.lon) + NODE + 3, pen.to.y(r.lat) + 4);
            });
    }

    /**
     * Draw space use: each grid cell coloured by its number of sightings.
     *
     * @param {Object} pen { ctx, to }.
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function drawUse(pen, data) {
        const result = data.result;
        const counts = new Map(result.cells.map(c => [c.index, c.sightings]));
        // a log scale, because a few cells (waterholes, roads) hold most of the sightings
        const top = Math.log(result.most + 1);
        fillGrid(pen, result.grid, index => {
            return counts.has(index) ? ramp(Math.log(counts.get(index) + 1) / top) : null;
        });
    }

    /**
     * Draw a scale bar at the bottom left.
     *
     * @param {Object} pen { ctx, to }.
     * @returns {void}
     */
    function drawScaleBar(pen) {
        const WANTED_PX = 120;
        const KM = 1000;
        const metres =
            SCALE_BARS_M.filter(m => m / pen.to.metresPerPixel <= WANTED_PX).pop() ||
            SCALE_BARS_M[0];
        const length = metres / pen.to.metresPerPixel;
        const x = 16;
        const y = pen.to.height - 16;
        pen.ctx.strokeStyle = '#1f2023';
        pen.ctx.fillStyle = '#1f2023';
        pen.ctx.lineWidth = 2;
        pen.ctx.setLineDash([]);
        pen.ctx.beginPath();
        pen.ctx.moveTo(x, y - 5);
        pen.ctx.lineTo(x, y);
        pen.ctx.lineTo(x + length, y);
        pen.ctx.lineTo(x + length, y - 5);
        pen.ctx.stroke();
        pen.ctx.font = '12px "Aptos Display", "Segoe UI", sans-serif';
        pen.ctx.textAlign = 'left';
        pen.ctx.fillText(metres >= KM ? metres / KM + ' km' : metres + ' m', x, y - 9);
        pen.ctx.textAlign = 'right';
        pen.ctx.fillText('N ↑', pen.to.width - 14, 22);
    }

    /* ---------- words around the picture ---------- */

    /**
     * The legend for an analysis.
     *
     * @param {Object} data The analysis.
     * @returns {string} HTML.
     */
    function legendFor(data) {
        const swatch = (colour, words) => {
            return '<span><i style="background:' + colour + '"></i>' + esc(words) + '</span>';
        };
        const rampLegend = (low, high) => {
            return (
                '<span>' +
                esc(low) +
                ' <i style="width:90px;background:linear-gradient(90deg,' +
                ramp(0) +
                ',' +
                ramp(0.5) +
                ',' +
                ramp(1) +
                ')"></i>' +
                esc(high) +
                '</span>'
            );
        };
        const count = '<span class="muted">' + esc(T('map.count', data)) + '</span>';
        if (!data.result) {
            return swatch('#1f2023', T('map.legend.sighting')) + count;
        }
        if (data.mode === 'heat') {
            return rampLegend(T('map.legend.low'), T('map.legend.high')) + count;
        }
        if (data.mode === 'use') {
            return (
                rampLegend('1', String(data.result.most) + ' ' + T('map.legend.perCell')) + count
            );
        }
        if (data.mode === 'association') {
            return '<span>' + esc(T('map.legend.association')) + '</span>' + count;
        }
        const names = data.result.ranges
            .map((r, i) =>
                swatch(RANGE_COLOURS[i % RANGE_COLOURS.length], r.name || T('map.pooled'))
            )
            .join('');
        return names + '<span class="muted">' + esc(T('map.legend.range')) + '</span>';
    }

    /**
     * Show what the reader must know before trusting the picture.
     *
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function showWarnings(data) {
        const notes = [];
        if (!data.boundary) {
            notes.push(T('map.warn.noBoundary'));
        }
        if (data.excluded > 0) {
            notes.push(T('map.warn.excluded', { n: data.excluded }));
        }
        if (data.locations === 0) {
            notes.push(T('map.nothing'));
        }
        const result = data.result || {};
        (result.warnings || []).forEach(w => notes.push(T('map.warn.' + w, { name: '' }).trim()));
        (result.ranges || []).forEach(r => {
            r.warnings.forEach(w => {
                notes.push(T('map.warn.' + w, { name: (r.name || T('map.pooled')) + ':' }));
            });
        });
        $('#map-warnings').innerHTML = notes
            .map(n => '<div class="card warn small" style="margin-top:12px">' + esc(n) + '</div>')
            .join('');
    }

    /**
     * A plain table.
     *
     * @param {string[]} head Column headings (already in words).
     * @param {Array<Array<string|number>>} rows The rows.
     * @returns {string} HTML.
     */
    function plainTable(head, rows) {
        const cell = c => '<td>' + esc(c === null || c === undefined ? '' : c) + '</td>';
        return (
            '<div class="tablewrap"><table><tr>' +
            head.map(h => '<th>' + esc(h) + '</th>').join('') +
            '</tr>' +
            rows.map(r => '<tr>' + r.map(cell).join('') + '</tr>').join('') +
            '</table></div>'
        );
    }

    /**
     * The figures behind the picture.
     *
     * @param {Object} data The analysis.
     * @returns {void}
     */
    function showResults(data) {
        const makers = {
            heat: heatResults,
            range: rangeResults,
            association: associationResults,
            use: useResults
        };
        const html = data.result && makers[data.mode] ? makers[data.mode](data.result) : '';
        $('#map-results').innerHTML = html;
    }

    /**
     * Figures for the heat map.
     *
     * @param {Object} result The result.
     * @returns {string} HTML.
     */
    function heatResults(result) {
        if (!result.grid) {
            return '';
        }
        return (
            '<div class="card" style="margin-top:14px">' +
            esc(
                T('map.heatFacts', { n: result.n, h: result.bandwidth_m, cell: result.grid.cell_m })
            ) +
            '</div>'
        );
    }

    /**
     * Figures for the home ranges.
     *
     * @param {Object} result The result.
     * @returns {string} HTML.
     */
    function rangeResults(result) {
        const head = ['rhino', 'n', 'mcp100', 'mcp95', 'kde95', 'kde50', 'h'].map(k =>
            T('map.col.' + k)
        );
        const rows = result.ranges.map(r => {
            const name = r.name || T('map.pooled');
            if (!r.kde) {
                return [name, r.n, '', '', '', '', ''];
            }
            return [name, r.n, r.mcp100.ha, r.mcp95.ha, r.kde.ha95, r.kde.ha50, r.kde.bandwidth_m];
        });
        let html = '<h3>' + esc(T('map.rangeTitle')) + '</h3>' + plainTable(head, rows);
        if (result.overlaps.length > 0) {
            html +=
                '<h3>' +
                esc(T('map.overlapTitle')) +
                '</h3>' +
                plainTable(
                    [T('map.col.a'), T('map.col.b'), T('map.col.ba')],
                    result.overlaps.map(o => [o.a, o.b, o.ba.toFixed(2)])
                );
        }
        return html;
    }

    /**
     * Figures for the associations.
     *
     * @param {Object} result The result.
     * @returns {string} HTML.
     */
    function associationResults(result) {
        const head = ['a', 'b', 'together', 'apart', 'onlyA', 'onlyB', 'sri'].map(k =>
            T('map.col.' + k)
        );
        const rows = result.pairs.map(p => {
            return [p.a, p.b, p.together, p.apart, p.only_a, p.only_b, p.sri.toFixed(2)];
        });
        const facts = T('map.associationFacts', {
            rhinos: result.rhinos.length,
            pairs: result.total_pairs,
            shown: result.pairs.length,
            days: result.min_days
        });
        return (
            '<h3>' +
            esc(T('map.associationTitle')) +
            '</h3><p class="small muted">' +
            esc(facts) +
            '</p>' +
            plainTable(head, rows)
        );
    }

    /**
     * Figures for space use.
     *
     * @param {Object} result The result.
     * @returns {string} HTML.
     */
    function useResults(result) {
        const facts = {
            n: result.n,
            used: result.cells_used,
            cell: result.grid.cell_m,
            most: result.most
        };
        let words = T('map.useFacts', facts);
        if (result.cells_in_reserve) {
            words +=
                ' ' +
                T('map.useShare', {
                    reserve: result.cells_in_reserve,
                    share: Math.round((result.cells_used / result.cells_in_reserve) * SHARE)
                });
        }
        return '<div class="card" style="margin-top:14px">' + esc(words) + '</div>';
    }

    /**
     * Save the picture as a PNG file.
     *
     * @returns {void}
     */
    function savePicture() {
        const link = document.createElement('a');
        link.download = 'rhino-map-' + (last ? last.mode : 'points') + '.png';
        link.href = $('#map-canvas').toDataURL('image/png');
        link.click();
    }

    return page;
};
