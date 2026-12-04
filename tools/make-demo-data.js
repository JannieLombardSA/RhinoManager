'use strict';
/**
 * Make invented data to try Rhino Manager with: a first register of some 150 made-up rhinos with
 * two years of sighting reports, and a made-up reserve boundary.
 *
 * Nothing here is real: the reserve, the rhinos, the people and the positions are invented.
 * The sightings include a share of faulty reports on purpose (no rhino, no position,
 * outside the reserve, unknown code, duplicates, impossible moves), so the To review page
 * and the checks can be tried.
 *
 * The same inputs always give the same data. Dates count back from the day given, so make
 * the data afresh when recent sightings are wanted.
 *
 * Usage: node tools/make-demo-data.js [yyyy-mm-dd] [output-folder]
 *
 * @module make-demo-data
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const DAYS_BACK = 730;
const REPORTS_PER_DAY = 14;
const FAULTY_EVERY = 28;
const CALVING_YEARS = 2.8;
const FIRST_CALF_AGE = 6.5;
const WEANED_YEARS = 2.5;
const NOTCHED_FROM_YEARS = 2.2;
const SPREAD_KM = 1.6;
const KM_PER_DEG = 111;
const FORM = 'rhino_sighting';
/** The invented reserve: an uneven shape about 16 km by 12 km, as [lon, lat] corners. */
const BOUNDARY = [
    [26.4, -23.92],
    [26.47, -23.9],
    [26.535, -23.915],
    [26.56, -23.96],
    [26.545, -24.005],
    [26.5, -24.02],
    [26.44, -24.01],
    [26.405, -23.975]
];
const COW_NAMES = [
    'Marula',
    'Baobab',
    'Mopane',
    'Acacia',
    'Tamboti',
    'Jackalberry',
    'Leadwood',
    'Kiaat',
    'Milkwood',
    'Bushwillow',
    'Sausage-tree',
    'Knobthorn',
    'Weeping-wattle',
    'Stinkwood',
    'Syringa',
    'Mahogany',
    'Shepherd-tree',
    'Waterberry',
    'Camelthorn',
    'Sweet-thorn',
    'Silverleaf',
    'Rain-tree',
    'Wild-pear',
    'Sandalwood',
    'Ebony',
    'Sycamore',
    'Boer-bean',
    'Ironwood',
    'Bluebush',
    'Sourplum',
    'Monkey-thorn',
    'Coral-tree',
    'Wild-olive'
];
const BULL_NAMES = [
    'Granite',
    'Basalt',
    'Quartz',
    'Shale',
    'Dolerite',
    'Gneiss',
    'Schist',
    'Jasper',
    'Flint',
    'Slate',
    'Gabbro',
    'Chert',
    'Obsidian'
];
const CALF_NAMES = [
    'Aloe',
    'Buffalo-thorn',
    'Corkwood',
    'Dombeya',
    'Fever-tree',
    'Guarri',
    'Hook-thorn',
    'Karee',
    'Lala',
    'Monkey-orange',
    'Num-num',
    'Olive',
    'Pod-mahogany',
    'Raisin-bush',
    'Sickle-bush',
    'Torchwood',
    'Umbrella-thorn',
    'Velvet-bushwillow',
    'Wild-fig',
    'Yellowwood',
    'Zebrawood',
    'Apple-leaf',
    'Cluster-fig',
    'Hornbill',
    'Roller',
    'Bee-eater',
    'Kingfisher',
    'Oxpecker',
    'Francolin',
    'Korhaan',
    'Bustard',
    'Lapwing',
    'Dikkop',
    'Nightjar',
    'Hoopoe',
    'Barbet',
    'Shrike',
    'Drongo',
    'Oriole',
    'Bulbul',
    'Babbler',
    'Chat',
    'Robin',
    'Wagtail',
    'Pipit',
    'Longclaw',
    'Starling',
    'Sunbird',
    'Weaver',
    'Bishop',
    'Widowbird',
    'Waxbill',
    'Firefinch',
    'Canary',
    'Bunting',
    'Lark',
    'Swallow',
    'Martin',
    'Swift',
    'Mousebird',
    'Trogon',
    'Woodpecker',
    'Honeyguide',
    'Cuckoo',
    'Coucal',
    'Turaco',
    'Lourie',
    'Parrot',
    'Dove',
    'Sandgrouse',
    'Plover',
    'Stilt',
    'Avocet',
    'Jacana',
    'Crake',
    'Moorhen',
    'Coot',
    'Heron',
    'Egret',
    'Stork',
    'Ibis',
    'Spoonbill',
    'Hamerkop',
    'Darter',
    'Cormorant',
    'Grebe',
    'Teal',
    'Shoveler',
    'Pochard',
    'Thatchgrass',
    'Buffalograss',
    'Redgrass',
    'Fingergrass',
    'Lovegrass',
    'Bristlegrass',
    'Speargrass',
    'Turpentine',
    'Guineagrass',
    'Couch',
    'Sedge',
    'Bulrush',
    'Reed',
    'Papyrus',
    'Waterlily',
    'Protea',
    'Erica',
    'Restio',
    'Gazania',
    'Arum',
    'Clivia',
    'Agapanthus',
    'Strelitzia',
    'Gerbera',
    'Lobelia',
    'Plumbago',
    'Jasmine',
    'Gardenia',
    'Hibiscus',
    'Ixia',
    'Freesia',
    'Watsonia',
    'Nerine',
    'Crinum',
    'Kniphofia',
    'Dierama',
    'Babiana',
    'Moraea'
];
const PLACES = ['North pan', 'River bend', 'Old airstrip', 'Rocky ridge', 'East fence', 'Dam wall'];
const PEOPLE = ['A. Ranger', 'B. Monitor', 'C. Scout', 'D. Guide'];
const CONDITIONS = ['three', 'threepointfive', 'four', 'four', 'fourpointfive', 'five'];

/**
 * A repeatable source of numbers between 0 and 1 (mulberry32).
 *
 * @param {number} seed Where to start.
 * @returns {function(): number} The next number.
 */
function numbersFrom(seed) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * True when a position lies inside the invented reserve (even-odd rule).
 *
 * @param {number} lon Longitude.
 * @param {number} lat Latitude.
 * @returns {boolean} Inside or not.
 */
function inside(lon, lat) {
    let within = false;
    BOUNDARY.forEach((a, i) => {
        const b = BOUNDARY[(i + 1) % BOUNDARY.length];
        const crosses = a[1] > lat !== b[1] > lat;
        if (crosses && lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) {
            within = !within;
        }
    });
    return within;
}

/**
 * A date as yyyy-mm-dd.
 *
 * @param {number} ms Milliseconds since 1970.
 * @returns {string} The date.
 */
function day(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The invented rhinos: founders, and the calves the cows have had since.
 *
 * @param {number} now Today, in milliseconds.
 * @param {function(): number} next Source of numbers.
 * @returns {Object[]} Rhinos with name, sex, born (ms), mother, notch and home position.
 */
function makeRhinos(now, next) {
    const YEAR_MS = 365.25 * DAY_MS;
    const rhinos = [];
    let notch = 101;
    const home = () => {
        let p = null;
        while (!p || !inside(p[0], p[1])) {
            p = [26.4 + next() * 0.16, -24.02 + next() * 0.12];
        }
        return p;
    };
    const founder = (name, sex, age) => {
        notch += 3;
        rhinos.push({ name, sex, born: now - age * YEAR_MS, notch: String(notch), home: home() });
    };
    COW_NAMES.forEach((name, i) => founder(name, 'F', 9 + (i % 12) * 1.4));
    BULL_NAMES.forEach((name, i) => founder(name, 'M', 10 + (i % 7) * 2));
    const names = CALF_NAMES.slice();
    rhinos
        .filter(r => r.sex === 'F')
        .forEach(cow => {
            let born = cow.born + FIRST_CALF_AGE * YEAR_MS + next() * YEAR_MS;
            while (born < now - 20 * DAY_MS && names.length > 0) {
                const age = (now - born) / YEAR_MS;
                const calf = {
                    name: names.shift(),
                    sex: age < 0.4 ? 'U' : ['M', 'F'][Math.floor(next() * 2)],
                    born,
                    mother: cow,
                    home: age > WEANED_YEARS ? home() : cow.home
                };
                if (age > NOTCHED_FROM_YEARS) {
                    notch += 3;
                    calf.notch = String(notch);
                    calf.notched = born + NOTCHED_FROM_YEARS * YEAR_MS;
                }
                rhinos.push(calf);
                born += (CALVING_YEARS + next() * 0.8) * YEAR_MS;
            }
        });
    return rhinos;
}

/**
 * The calf code of a rhino: its mother's notch, C and its year of birth.
 *
 * @param {Object} rhino A calf.
 * @returns {string} The code.
 */
function calfCode(rhino) {
    return rhino.mother.notch + '-C-' + new Date(rhino.born).getUTCFullYear();
}

/**
 * The code a rhino goes by on a given day.
 *
 * @param {Object} rhino The rhino.
 * @param {number} when The day, in milliseconds.
 * @returns {string} Notch or calf code.
 */
function codeOn(rhino, when) {
    if (rhino.mother && (!rhino.notched || when < rhino.notched)) {
        return calfCode(rhino);
    }
    return rhino.notch;
}

/**
 * The seed's rhino, code and mortality rows.
 *
 * @param {Object[]} rhinos From makeRhinos().
 * @param {Object} lost The rhino that died, and when.
 * @returns {{rhinos: Object[], codes: Object[], mortalities: Object[]}} Rows.
 */
function registerRows(rhinos, lost) {
    const rows = { rhinos: [], codes: [], mortalities: [] };
    rhinos.forEach(r => {
        const dead = r === lost.rhino;
        rows.rhinos.push({
            name: r.name,
            sex: r.sex,
            dob: day(r.born),
            dob_precision: r.mother ? 'day' : 'year',
            status: dead ? 'dead' : 'alive',
            origin: r.mother ? 'born' : 'introduced',
            mother: r.mother ? r.mother.name : undefined,
            notes: 'Invented for trying Rhino Manager'
        });
        if (r.mother) {
            rows.codes.push({
                rhino: r.name,
                code: calfCode(r),
                kind: 'calf',
                valid_from: day(r.born),
                valid_to: r.notched ? day(r.notched) : null
            });
        }
        if (r.notch) {
            rows.codes.push({
                rhino: r.name,
                code: r.notch,
                kind: 'notch',
                valid_from: day(r.notched || r.born),
                valid_to: null
            });
        }
    });
    rows.mortalities.push({
        rhino: lost.rhino.name,
        date_of_death: day(lost.when),
        cause: 'Fight with another bull (invented)',
        cause_category: 'fighting'
    });
    return rows;
}

/**
 * One sighting report in EarthRanger's form.
 *
 * @param {number} serial ER number.
 * @param {Object} what when (ms), position ([lon, lat] or null), codes, place and person.
 * @returns {Object} The report.
 */
function report(serial, what) {
    return {
        id: 'demo-' + serial,
        serial_number: serial,
        time: new Date(what.when).toISOString(),
        event_type: FORM,
        location: what.position
            ? { latitude: what.position[1], longitude: what.position[0] }
            : null,
        event_details: {
            location: what.place,
            Rhino_Details: what.codes.map((code, i) => ({
                Line_2_Ear_Notch_Number: code,
                Line_3_Condition: CONDITIONS[(serial + i) % CONDITIONS.length]
            }))
        },
        reported_by: { name: what.person }
    };
}

/**
 * Turn a sound report into a faulty one, a different fault each time.
 *
 * @param {Object} what The report's facts (changed in place).
 * @param {number} turn Which fault.
 * @returns {void}
 */
function spoil(what, turn) {
    const faults = [
        w => {
            w.codes = [];
        },
        w => {
            w.position = null;
        },
        w => {
            w.position = [26.7, -23.7];
        },
        w => {
            w.codes = ['9' + w.codes[0]];
        },
        w => {
            w.codes = [w.codes[0], w.codes[0]];
        }
    ];
    faults[turn % faults.length](what);
}

/**
 * A faulty report made from a sound one: every sixth is the same report sent again two
 * minutes later (a duplicate); the others get one of the faults in spoil(), two hours on.
 *
 * @param {Object} what The sound report's facts.
 * @param {number} turn Which fault.
 * @returns {Object} The faulty report's facts.
 */
function faultyCopy(what, turn) {
    const DUPLICATE_EVERY = 6;
    if (turn % DUPLICATE_EVERY === DUPLICATE_EVERY - 1) {
        return Object.assign({}, what, { when: what.when + 2 * MINUTE_MS });
    }
    const copy = Object.assign({}, what, { when: what.when + 2 * HOUR_MS });
    spoil(copy, turn);
    return copy;
}

/**
 * Two years of sighting reports. Each day a few groups are seen near their home; a rhino is
 * reported at most once a day, so sound reports pass the movement check.
 *
 * @param {Object} world rhinos, lost ({rhino, when}), now (ms) and next (numbers).
 * @returns {Object[]} The reports, oldest first.
 */
function makeReports(world) {
    const { rhinos, lost, now, next } = world;
    const reports = [];
    const near = home => {
        const step = () => ((next() + next() + next() - 1.5) * SPREAD_KM * 2) / KM_PER_DEG;
        let p = null;
        while (!p || !inside(p[0], p[1])) {
            p = [home[0] + step(), home[1] + step()];
        }
        return p;
    };
    let serial = 50000;
    const add = (leader, dawn, alive) => {
        const group = [leader].concat(
            rhinos.filter(r => alive(r) && r.mother === leader && r.home === leader.home)
        );
        serial += 1 + Math.floor(next() * 40);
        const what = {
            when: dawn + (5 + next() * 12) * HOUR_MS,
            position: near(leader.home),
            codes: group.map(r => codeOn(r, dawn)),
            place: PLACES[Math.floor(next() * PLACES.length)],
            person: PEOPLE[Math.floor(next() * PEOPLE.length)]
        };
        reports.push(report(serial, what));
        if (reports.length % FAULTY_EVERY === 0) {
            serial += 1;
            reports.push(report(serial, faultyCopy(what, reports.length / FAULTY_EVERY)));
        }
    };
    for (let back = DAYS_BACK; back >= 1; back -= 1) {
        const dawn = now - back * DAY_MS;
        const alive = r => r.born < dawn && !(r === lost.rhino && dawn > lost.when);
        const leaders = rhinos.filter(r => alive(r) && (!r.mother || r.home !== r.mother.home));
        const seenToday = new Set();
        for (let n = 0; n < REPORTS_PER_DAY; n += 1) {
            const leader = leaders[Math.floor(next() * leaders.length)];
            if (!seenToday.has(leader)) {
                seenToday.add(leader);
                add(leader, dawn, alive);
            }
        }
    }
    return reports;
}

/**
 * The invented boundary as a KML file.
 *
 * @returns {string} KML.
 */
function boundaryKml() {
    const ring = BOUNDARY.concat([BOUNDARY[0]])
        .map(p => p[0] + ',' + p[1] + ',0')
        .join(' ');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
        '<name>Demo Reserve (invented)</name><Placemark><name>Demo Reserve</name>' +
        '<Polygon><outerBoundaryIs><LinearRing><coordinates>' +
        ring +
        '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>\n'
    );
}

/**
 * Make the demo files.
 *
 * @param {string} [today] The day to count back from, yyyy-mm-dd (default: today).
 * @param {string} [out] Output folder (default: demo).
 * @returns {{rhinos: number, reports: number, folder: string}} What was made.
 */
function main(today, out) {
    const now = Date.parse((today || day(Date.now())) + 'T00:00:00Z');
    const next = numbersFrom(20261203);
    const rhinos = makeRhinos(now, next);
    const lost = { rhino: rhinos.find(r => r.name === BULL_NAMES[3]), when: now - 200 * DAY_MS };
    const rows = registerRows(rhinos, lost);
    const events = makeReports({ rhinos, lost, now, next });
    const folder = out || path.join(ROOT, 'demo');
    fs.mkdirSync(folder, { recursive: true });
    const seed = Object.assign(
        { note: 'Invented demo data: no real reserve, rhino or person' },
        rows,
        { events, skip: [] }
    );
    fs.writeFileSync(path.join(folder, 'demo-register.json'), JSON.stringify(seed));
    fs.writeFileSync(path.join(folder, 'demo-boundary.kml'), boundaryKml());
    return { rhinos: rhinos.length, reports: events.length, folder };
}

if (require.main === module) {
    const made = main(process.argv[2], process.argv[3]);
    process.stdout.write(
        made.rhinos +
            ' invented rhinos and ' +
            made.reports +
            ' reports written to ' +
            made.folder +
            '\n'
    );
}

module.exports = { main };
