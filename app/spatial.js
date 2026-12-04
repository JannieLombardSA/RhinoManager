'use strict';
/**
 * Rhino Manager: spatial analysis of the sightings in the register.
 *
 * The analyses follow published methods, named here so the results can be reported and
 * repeated:
 *
 *   Home range, minimum convex polygon (MCP): Mohr (1947). The 95% MCP leaves out the 5% of
 *     locations farthest from the arithmetic centre, as in Calenge (2006, adehabitatHR).
 *   Home range and heat map, kernel density estimate (KDE): Worton (1989), bivariate normal
 *     kernel. The smoothing parameter is the reference bandwidth
 *     h = sigma * n^(-1/6), sigma^2 = (var x + var y) / 2, optionally scaled down because
 *     the reference bandwidth oversmooths clumped locations (Kie 2013). The 95% isopleth is
 *     the range and the 50% isopleth the core area. Seaman et al. (1999) advise at least 30
 *     locations, preferably 50, for a kernel estimate; smaller samples are flagged.
 *   Associations: the simple ratio index, SRI = x / (x + yAB + yA + yB) (Cairns & Schwager
 *     1987; Ginsberg & Young 1992), with the day as sampling period: x days seen together in
 *     one sighting, yAB days both seen but apart, yA and yB days only one was seen.
 *   Range overlap: Bhattacharyya's affinity between two utilisation distributions,
 *     BA = sum sqrt(UD1 * UD2), 0 (none) to 1 (identical) (Fieberg & Kochanny 2005).
 *   Space use: sightings and distinct rhinos per grid cell, and the share of the reserve's
 *     cells with at least one sighting.
 *
 * Sightings are opportunistic: they show where rhinos were seen, which also depends on where
 * people looked. Every result carries that caution, and the number of locations it rests on.
 *
 * Distances use a local flat projection centred on the data (error under 0.1% at reserve
 * scale).
 *
 * @module spatial
 */
const { db, state } = require('./context.js');
const { need, isDate } = require('./check.js');
const { contains } = require('./boundary.js');

const DEG = Math.PI / 180;
const METRES_PER_DEG_LAT = 110574;
const METRES_PER_DEG_LON = 111320;
const SQ_M_PER_HA = 10000;
const GRID_CELLS = 90;
/** The kernel is evaluated this many bandwidths beyond the outermost location. */
const KERNEL_REACH = 3;
const MIN_KDE = 30;
const MIN_MCP = 5;
const MIN_DAYS_SRI = 5;
const MAX_RANGES = 8;
const MAX_POINTS = 6000;
const MAX_PAIRS = 60;
const MCP_KEEP = 0.95;
const CELL_SIZES = [250, 500, 1000, 2000];
const SMOOTHING = [1, 0.8, 0.6, 0.4];
const STRAY_METRES = 100000;
const MODES = ['points', 'heat', 'range', 'association', 'use'];

/* ---------- reading the sightings ---------- */

/**
 * The located sightings that fit the filters, one row per rhino per sighting.
 *
 * @param {Object} query Filters: rhino_ids, from, to.
 * @returns {Object[]} Rows with sighting_id, day, lat, lon, rhino_id and name.
 */
function locations(query) {
    const where = ['s.lat IS NOT NULL', 's.lon IS NOT NULL'];
    const args = [];
    const ids = (query.rhino_ids || []).map(Number).filter(n => Number.isInteger(n));
    if (ids.length > 0) {
        where.push('sr.rhino_id IN (' + ids.map(() => '?').join(',') + ')');
        args.push(...ids);
    }
    if (query.from) {
        need(isDate(query.from), 'err.badDate', { what: 'from' });
        where.push('s.time >= ?');
        args.push(query.from);
    }
    if (query.to) {
        need(isDate(query.to), 'err.badDate', { what: 'to' });
        where.push('s.time < ?');
        args.push(query.to + ' 99');
    }
    const rows = db().all(
        'SELECT s.id AS sighting_id, substr(s.time, 1, 10) AS day, s.lat, s.lon, ' +
            'sr.rhino_id, r.name FROM sighting s ' +
            'JOIN sighting_rhino sr ON sr.sighting_id = s.id ' +
            'JOIN rhino r ON r.id = sr.rhino_id WHERE ' +
            where.join(' AND ') +
            ' ORDER BY s.time',
        ...args
    );
    return withoutStrays(rows);
}

/**
 * Leave out locations that cannot be on the reserve: outside the boundary when one is set,
 * otherwise more than 100 km from the middle (median) of all locations. A wrong GPS position
 * would otherwise stretch every range and map.
 *
 * @param {Object[]} rows Locations.
 * @returns {Object[]} The locations kept; `excluded` on the array says how many were left out.
 */
function withoutStrays(rows) {
    if (rows.length === 0) {
        return rows;
    }
    const middle = key => rows.map(r => r[key]).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    const lat0 = middle('lat');
    const lon0 = middle('lon');
    const kept = rows.filter(r => {
        if (state.boundary) {
            return contains(state.boundary, r.lat, r.lon);
        }
        const dx = (r.lon - lon0) * METRES_PER_DEG_LON * Math.cos(lat0 * DEG);
        return Math.hypot(dx, (r.lat - lat0) * METRES_PER_DEG_LAT) <= STRAY_METRES;
    });
    kept.excluded = rows.length - kept.length;
    return kept;
}

/**
 * One location per sighting (a sighting of four rhinos is one place people saw rhinos).
 *
 * @param {Object[]} rows From locations().
 * @returns {Object[]} One row per sighting.
 */
function oncePerSighting(rows) {
    const seen = new Set();
    return rows.filter(row => {
        if (seen.has(row.sighting_id)) {
            return false;
        }
        seen.add(row.sighting_id);
        return true;
    });
}

/* ---------- geometry ---------- */

/**
 * A local flat projection in metres, centred on the mean of some locations.
 *
 * @param {Object[]} rows Locations with lat and lon.
 * @returns {{toXY: Function, toLonLat: Function}} The projection.
 */
function projectionFor(rows) {
    const lat0 = rows.reduce((sum, r) => sum + r.lat, 0) / rows.length;
    const lon0 = rows.reduce((sum, r) => sum + r.lon, 0) / rows.length;
    const kx = METRES_PER_DEG_LON * Math.cos(lat0 * DEG);
    return {
        toXY: row => ({ x: (row.lon - lon0) * kx, y: (row.lat - lat0) * METRES_PER_DEG_LAT }),
        toLonLat: p => [round(lon0 + p.x / kx), round(lat0 + p.y / METRES_PER_DEG_LAT)]
    };
}

/**
 * Degrees to 6 decimals (about 10 cm).
 *
 * @param {number} n Degrees.
 * @returns {number} Rounded.
 */
function round(n) {
    return Math.round(n * 1e6) / 1e6;
}

/**
 * The convex hull of points (Andrew's monotone chain).
 *
 * @param {Array<{x: number, y: number}>} points The points.
 * @returns {Array<{x: number, y: number}>} The hull, anticlockwise.
 */
function convexHull(points) {
    const sorted = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = list => {
        const hull = [];
        list.forEach(p => {
            while (
                hull.length >= 2 &&
                cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0
            ) {
                hull.pop();
            }
            hull.push(p);
        });
        hull.pop();
        return hull;
    };
    return half(sorted).concat(half(sorted.slice().reverse()));
}

/**
 * The area of a polygon (shoelace formula).
 *
 * @param {Array<{x: number, y: number}>} ring The corners.
 * @returns {number} Square metres.
 */
function polygonArea(ring) {
    let twice = 0;
    ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        twice += p.x * q.y - q.x * p.y;
    });
    return Math.abs(twice) / 2;
}

/**
 * A minimum convex polygon around a share of the points: those nearest the arithmetic centre.
 *
 * @param {Array<{x: number, y: number}>} points The locations.
 * @param {number} share 1 for all, 0.95 for the 95% MCP.
 * @param {Object} projection From projectionFor().
 * @returns {{ring: Array<number[]>, ha: number}} The polygon in degrees and its area.
 */
function mcp(points, share, projection) {
    const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const byDistance = points.slice().sort((a, b) => {
        return Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy);
    });
    const kept = byDistance.slice(0, Math.max(3, Math.floor(points.length * share)));
    const hull = convexHull(kept);
    return { ring: hull.map(projection.toLonLat), ha: Math.round(polygonArea(hull) / SQ_M_PER_HA) };
}

/* ---------- kernel density ---------- */

/**
 * The reference bandwidth of Worton (1989).
 *
 * @param {Array<{x: number, y: number}>} points The locations.
 * @returns {number} h in metres.
 */
function referenceBandwidth(points) {
    const n = points.length;
    const mean = key => points.reduce((sum, p) => sum + p[key], 0) / n;
    const variance = key => {
        const m = mean(key);
        return points.reduce((sum, p) => sum + (p[key] - m) * (p[key] - m), 0) / (n - 1);
    };
    const sigma = Math.sqrt((variance('x') + variance('y')) / 2);
    return sigma * Math.pow(n, -1 / 6);
}

/**
 * A grid that covers points with room for the kernel around them.
 *
 * @param {Array<{x: number, y: number}>} points The locations.
 * @param {number} margin Room around the outermost points, in metres.
 * @returns {Object} { x0, y0, cell, cols, rows }.
 */
function gridAround(points, margin) {
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const x0 = Math.min(...xs) - margin;
    const y0 = Math.min(...ys) - margin;
    const width = Math.max(...xs) + margin - x0;
    const height = Math.max(...ys) + margin - y0;
    const cell = Math.max(width, height) / GRID_CELLS;
    return { x0, y0, cell, cols: Math.ceil(width / cell), rows: Math.ceil(height / cell) };
}

/**
 * The kernel density of points on a grid, as a utilisation distribution that sums to 1.
 *
 * @param {Array<{x: number, y: number}>} points The locations.
 * @param {number} h Bandwidth in metres.
 * @param {Object} grid From gridAround().
 * @returns {Float64Array} The share of use in each cell, row by row from the south-west.
 */
function kernelDensity(points, h, grid) {
    const ud = new Float64Array(grid.cols * grid.rows);
    const reach = KERNEL_REACH * h;
    const twoH2 = 2 * h * h;
    points.forEach(p => {
        const c0 = Math.max(0, Math.floor((p.x - reach - grid.x0) / grid.cell));
        const c1 = Math.min(grid.cols - 1, Math.floor((p.x + reach - grid.x0) / grid.cell));
        const r0 = Math.max(0, Math.floor((p.y - reach - grid.y0) / grid.cell));
        const r1 = Math.min(grid.rows - 1, Math.floor((p.y + reach - grid.y0) / grid.cell));
        for (let row = r0; row <= r1; row += 1) {
            addKernelRow({ ud, grid, row, c0, c1, p, twoH2 });
        }
    });
    const total = ud.reduce((sum, v) => sum + v, 0);
    return total > 0 ? ud.map(v => v / total) : ud;
}

/**
 * Add one location's kernel to one row of the grid.
 *
 * @param {Object} job The grid, the row, the column range, the location and 2h squared.
 * @returns {void}
 */
function addKernelRow(job) {
    const { ud, grid, row, p, twoH2 } = job;
    const dy = grid.y0 + (row + 0.5) * grid.cell - p.y;
    for (let col = job.c0; col <= job.c1; col += 1) {
        const dx = grid.x0 + (col + 0.5) * grid.cell - p.x;
        ud[row * grid.cols + col] += Math.exp(-(dx * dx + dy * dy) / twoH2);
    }
}

/**
 * The density value above which a share of the use lies (the isopleth).
 *
 * @param {Float64Array} ud Utilisation distribution.
 * @param {number} share e.g. 0.95.
 * @returns {{level: number, cells: number}} The threshold and how many cells are above it.
 */
function isopleth(ud, share) {
    const sorted = Array.from(ud).sort((a, b) => b - a);
    let sum = 0;
    let cells = 0;
    while (cells < sorted.length && sum < share) {
        sum += sorted[cells];
        cells += 1;
    }
    return { level: cells > 0 ? sorted[cells - 1] : 0, cells };
}

/**
 * A grid's place on the map, for drawing.
 *
 * @param {Object} grid From gridAround().
 * @param {Object} projection From projectionFor().
 * @returns {Object} South-west corner, the cell size in degrees and in metres, cols and rows.
 */
function gridPlace(grid, projection) {
    const southWest = projection.toLonLat({ x: grid.x0, y: grid.y0 });
    const next = projection.toLonLat({ x: grid.x0 + grid.cell, y: grid.y0 + grid.cell });
    return {
        west: southWest[0],
        south: southWest[1],
        lon_step: next[0] - southWest[0],
        lat_step: next[1] - southWest[1],
        cell_m: Math.round(grid.cell),
        cols: grid.cols,
        rows: grid.rows
    };
}

/**
 * A kernel estimate for one set of locations.
 *
 * @param {Array<{x: number, y: number}>} points The locations.
 * @param {number} smoothing Share of the reference bandwidth to use (1 = reference).
 * @returns {Object} { h, grid, ud }.
 */
function kernelFor(points, smoothing) {
    const h = Math.max(referenceBandwidth(points) * smoothing, 1);
    const grid = gridAround(points, KERNEL_REACH * h);
    return { h, grid, ud: kernelDensity(points, h, grid) };
}

/* ---------- the analyses ---------- */

/**
 * Heat map: kernel density of all the sightings chosen, scaled 0 to 255 for drawing.
 *
 * @param {Object[]} rows One row per sighting.
 * @param {Object} query Options: smoothing.
 * @returns {Object} The grid and its values.
 */
function heat(rows, query) {
    if (rows.length < MIN_MCP) {
        return { n: rows.length, warnings: ['tooFew'] };
    }
    const projection = projectionFor(rows);
    const points = rows.map(projection.toXY);
    const k = kernelFor(points, pick(query.smoothing, SMOOTHING));
    const peak = Math.max(...k.ud);
    return {
        n: rows.length,
        bandwidth_m: Math.round(k.h),
        grid: gridPlace(k.grid, projection),
        values: Array.from(k.ud, v => Math.round((v / peak) * 255)),
        warnings: rows.length < MIN_KDE ? ['fewLocations'] : []
    };
}

/**
 * Home ranges: MCP 100% and 95%, and kernel 95% and 50%, per rhino chosen (or all sightings
 * pooled when none is chosen), with the overlap between every two ranges.
 *
 * @param {Object[]} rows One row per rhino per sighting.
 * @param {Object} query Options: rhino_ids, smoothing.
 * @returns {Object} The ranges and their overlaps.
 */
function ranges(rows, query) {
    const chosen = (query.rhino_ids || []).length > 0;
    const groups = new Map();
    (chosen ? rows : oncePerSighting(rows)).forEach(row => {
        const key = chosen ? row.rhino_id : 0;
        if (!groups.has(key)) {
            groups.set(key, { rhino_id: key, name: chosen ? row.name : null, rows: [] });
        }
        groups.get(key).rows.push(row);
    });
    need(groups.size <= MAX_RANGES, 'spatial.err.tooMany', { max: MAX_RANGES });
    const projection = projectionFor(rows);
    const smoothing = pick(query.smoothing, SMOOTHING);
    const list = Array.from(groups.values()).map(group =>
        oneRange(group, { projection, smoothing })
    );
    return { ranges: list, overlaps: overlaps(list, { projection, smoothing }) };
}

/**
 * One animal's home range.
 *
 * @param {Object} group { rhino_id, name, rows }.
 * @param {Object} how The projection and the smoothing.
 * @returns {Object} MCPs, kernel isopleths, areas and warnings.
 */
function oneRange(group, how) {
    const points = group.rows.map(how.projection.toXY);
    const out = {
        rhino_id: group.rhino_id,
        name: group.name,
        n: points.length,
        warnings: [],
        points
    };
    if (points.length < MIN_MCP) {
        out.warnings.push('tooFew');
        return out;
    }
    out.mcp100 = mcp(points, 1, how.projection);
    out.mcp95 = mcp(points, MCP_KEEP, how.projection);
    const k = kernelFor(points, how.smoothing);
    const range = isopleth(k.ud, 0.95);
    const core = isopleth(k.ud, 0.5);
    const cellHa = (k.grid.cell * k.grid.cell) / SQ_M_PER_HA;
    out.kde = {
        bandwidth_m: Math.round(k.h),
        ha95: Math.round(range.cells * cellHa),
        ha50: Math.round(core.cells * cellHa),
        grid: gridPlace(k.grid, how.projection),
        // 2 = inside the 50% core, 1 = inside the 95% range, 0 = outside
        levels: Array.from(k.ud, v => (v >= core.level ? 2 : Number(v >= range.level)))
    };
    if (points.length < MIN_KDE) {
        out.warnings.push('fewLocations');
    }
    return out;
}

/**
 * Bhattacharyya's affinity between every two ranges, on one grid that covers both.
 *
 * @param {Object[]} list Ranges from oneRange() (their `points` are removed here).
 * @param {Object} how The smoothing.
 * @returns {Object[]} { a, b, ba } for each pair with enough locations.
 */
function overlaps(list, how) {
    const out = [];
    const usable = list.filter(r => r.n >= MIN_MCP);
    usable.forEach((a, i) => {
        usable.slice(i + 1).forEach(b => {
            const ha = Math.max(referenceBandwidth(a.points) * how.smoothing, 1);
            const hb = Math.max(referenceBandwidth(b.points) * how.smoothing, 1);
            const grid = gridAround(a.points.concat(b.points), KERNEL_REACH * Math.max(ha, hb));
            const udA = kernelDensity(a.points, ha, grid);
            const udB = kernelDensity(b.points, hb, grid);
            const ba = udA.reduce((sum, v, cell) => sum + Math.sqrt(v * udB[cell]), 0);
            out.push({ a: a.name, b: b.name, ba: Math.round(ba * 100) / 100 });
        });
    });
    list.forEach(r => {
        delete r.points;
    });
    return out;
}

/**
 * Associations: the simple ratio index between every two rhinos, by day.
 *
 * @param {Object[]} rows One row per rhino per sighting.
 * @returns {Object} The pairs, strongest first, and each rhino's mean position for drawing.
 */
function associations(rows) {
    const byRhino = new Map();
    rows.forEach(row => {
        if (!byRhino.has(row.rhino_id)) {
            byRhino.set(row.rhino_id, {
                id: row.rhino_id,
                name: row.name,
                days: new Map(),
                lat: 0,
                lon: 0,
                n: 0
            });
        }
        const rhino = byRhino.get(row.rhino_id);
        if (!rhino.days.has(row.day)) {
            rhino.days.set(row.day, new Set());
        }
        rhino.days.get(row.day).add(row.sighting_id);
        rhino.lat += row.lat;
        rhino.lon += row.lon;
        rhino.n += 1;
    });
    const rhinos = Array.from(byRhino.values()).filter(r => r.days.size >= MIN_DAYS_SRI);
    const pairs = [];
    rhinos.forEach((a, i) => {
        rhinos.slice(i + 1).forEach(b => {
            const pair = simpleRatio(a, b);
            if (pair.together > 0) {
                pairs.push(pair);
            }
        });
    });
    pairs.sort((p, q) => q.sri - p.sri || q.together - p.together);
    return {
        min_days: MIN_DAYS_SRI,
        rhinos: rhinos.map(r => ({
            id: r.id,
            name: r.name,
            days: r.days.size,
            lon: round(r.lon / r.n),
            lat: round(r.lat / r.n)
        })),
        pairs: pairs.slice(0, MAX_PAIRS),
        total_pairs: pairs.length
    };
}

/**
 * The simple ratio index of two rhinos.
 *
 * @param {Object} a One rhino, with its sightings by day.
 * @param {Object} b The other.
 * @returns {Object} Counts of days and the index.
 */
function simpleRatio(a, b) {
    let together = 0;
    let apart = 0;
    a.days.forEach((sightings, day) => {
        const other = b.days.get(day);
        if (!other) {
            return;
        }
        if (Array.from(sightings).some(id => other.has(id))) {
            together += 1;
        } else {
            apart += 1;
        }
    });
    const onlyA = a.days.size - together - apart;
    const onlyB = b.days.size - together - apart;
    const sri = together / (together + apart + onlyA + onlyB);
    return {
        a: a.name,
        b: b.name,
        a_id: a.id,
        b_id: b.id,
        together,
        apart,
        only_a: onlyA,
        only_b: onlyB,
        sri: Math.round(sri * 100) / 100
    };
}

/**
 * Space use: sightings and distinct rhinos per grid cell, and how much of the reserve has
 * sightings.
 *
 * @param {Object[]} rows One row per rhino per sighting.
 * @param {Object} query Options: cell (metres).
 * @returns {Object} The grid, counts per cell and the share of the reserve used.
 */
function spaceUse(rows, query) {
    const cell = pick(Number(query.cell), CELL_SIZES, 1);
    const projection = projectionFor(rows);
    const points = rows.map(row => Object.assign(projection.toXY(row), row));
    const corners = boundaryCorners(projection).concat(points);
    const grid = gridOfSize(corners, cell);
    const sightings = new Map();
    const rhinos = new Map();
    points.forEach(p => {
        const index =
            Math.floor((p.y - grid.y0) / cell) * grid.cols + Math.floor((p.x - grid.x0) / cell);
        add(sightings, index, p.sighting_id);
        add(rhinos, index, p.rhino_id);
    });
    const cells = Array.from(sightings.keys()).map(index => ({
        index,
        sightings: sightings.get(index).size,
        rhinos: rhinos.get(index).size
    }));
    const inReserve = state.boundary ? countReserveCells(grid, projection) : null;
    return {
        n: oncePerSighting(rows).length,
        grid: gridPlace(grid, projection),
        cells,
        cells_used: cells.length,
        cells_in_reserve: inReserve,
        most: cells.reduce((top, c) => Math.max(top, c.sightings), 0)
    };
}

/**
 * Add a value to the set kept for a key.
 *
 * @param {Map} map Sets by key.
 * @param {number} key The key.
 * @param {*} value The value.
 * @returns {void}
 */
function add(map, key, value) {
    if (!map.has(key)) {
        map.set(key, new Set());
    }
    map.get(key).add(value);
}

/**
 * The corners of the reserve boundary's box, projected (none when there is no boundary).
 *
 * @param {Object} projection From projectionFor().
 * @returns {Array<{x: number, y: number}>} Two corners, or none.
 */
function boundaryCorners(projection) {
    if (!state.boundary) {
        return [];
    }
    const box = state.boundary.bbox;
    return [
        projection.toXY({ lon: box[0], lat: box[1] }),
        projection.toXY({ lon: box[2], lat: box[3] })
    ];
}

/**
 * A grid of a given cell size that covers some points.
 *
 * @param {Array<{x: number, y: number}>} points The points.
 * @param {number} cell Cell size in metres.
 * @returns {Object} { x0, y0, cell, cols, rows }.
 */
function gridOfSize(points, cell) {
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const x0 = Math.floor(Math.min(...xs) / cell) * cell;
    const y0 = Math.floor(Math.min(...ys) / cell) * cell;
    return {
        x0,
        y0,
        cell,
        cols: Math.floor((Math.max(...xs) - x0) / cell) + 1,
        rows: Math.floor((Math.max(...ys) - y0) / cell) + 1
    };
}

/**
 * How many grid cells have their centre inside the reserve.
 *
 * @param {Object} grid The grid.
 * @param {Object} projection From projectionFor().
 * @returns {number} Cells.
 */
function countReserveCells(grid, projection) {
    let count = 0;
    for (let row = 0; row < grid.rows; row += 1) {
        for (let col = 0; col < grid.cols; col += 1) {
            const centre = projection.toLonLat({
                x: grid.x0 + (col + 0.5) * grid.cell,
                y: grid.y0 + (row + 0.5) * grid.cell
            });
            count += contains(state.boundary, centre[1], centre[0]) ? 1 : 0;
        }
    }
    return count;
}

/**
 * A value if it is one of the allowed ones, otherwise the default.
 *
 * @param {*} value What was sent.
 * @param {Array} allowed Allowed values.
 * @param {number} [fallback] Index of the default (0 when left out).
 * @returns {*} The value to use.
 */
function pick(value, allowed, fallback) {
    return allowed.indexOf(Number(value)) >= 0 ? Number(value) : allowed[fallback || 0];
}

/**
 * Run an analysis for the Map page.
 *
 * @param {Object} query mode ("points", "heat", "range", "association" or "use"), rhino_ids,
 *     from, to, smoothing, cell.
 * @returns {Object} The locations to draw, the boundary and the analysis's result.
 */
function analyse(query) {
    const mode = MODES.indexOf(query.mode) >= 0 ? query.mode : 'points';
    const rows = locations(query);
    const base = {
        mode,
        boundary: state.boundary,
        locations: rows.length,
        excluded: rows.excluded || 0,
        sightings: oncePerSighting(rows).length,
        points: oncePerSighting(rows)
            .slice(-MAX_POINTS)
            .map(r => [r.lon, r.lat]),
        options: {
            smoothing: SMOOTHING,
            cells: CELL_SIZES,
            max_ranges: MAX_RANGES,
            min_kde: MIN_KDE
        }
    };
    if (rows.length === 0 || mode === 'points') {
        return base;
    }
    const results = {
        heat: () => heat(oncePerSighting(rows), query),
        range: () => ranges(rows, query),
        association: () => associations(rows),
        use: () => spaceUse(rows, query)
    };
    return Object.assign(base, { result: results[mode]() });
}

module.exports = {
    analyse,
    convexHull,
    polygonArea,
    referenceBandwidth,
    kernelDensity,
    isopleth,
    gridAround
};
