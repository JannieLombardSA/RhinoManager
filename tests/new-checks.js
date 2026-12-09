'use strict';
/**
 * Checks of background work, alerts, and ear photos and drawings (added in 1.4.4).
 *
 * Alerts are sent to a pretend mail server started here, and to the pretend WhatsApp and
 * Microsoft 365 of tests/fake-er.js. Nothing leaves this PC.
 *
 * @module new-checks
 */
const net = require('net');
const fs = require('fs');
const path = require('path');

const SMTP_PORT = 9925;

/**
 * A pretend mail server that takes mail without a password and keeps every message.
 *
 * @returns {Promise<{messages: string[], close: function(): void}>} The server.
 */
function fakeSmtp() {
    const messages = [];
    const server = net.createServer(socket => {
        let data = false;
        let text = '';
        socket.write('220 pretend mail ESMTP\r\n');
        socket.on('data', chunk => {
            const lines = String(chunk).split('\r\n');
            lines.forEach(line => {
                if (data) {
                    if (line === '.') {
                        data = false;
                        messages.push(text);
                        text = '';
                        socket.write('250 kept\r\n');
                    } else {
                        text += line + '\n';
                    }
                    return;
                }
                if (/^EHLO/i.test(line)) {
                    socket.write('250-pretend\r\n250 8BITMIME\r\n');
                } else if (/^(MAIL|RCPT)/i.test(line)) {
                    socket.write('250 ok\r\n');
                } else if (/^DATA/i.test(line)) {
                    data = true;
                    socket.write('354 go on\r\n');
                } else if (/^QUIT/i.test(line)) {
                    socket.end('221 bye\r\n');
                }
            });
        });
        socket.on('error', () => {});
    });
    return new Promise(resolve => {
        server.listen(SMTP_PORT, '127.0.0.1', () =>
            resolve({ messages, close: () => server.close() })
        );
    });
}

/**
 * A small JPEG as a phone writes it: a block of camera data with the position and the
 * camera's turn (6: turned a quarter), a comment, and the picture.
 *
 * @returns {Buffer} The file.
 */
function phoneJpeg() {
    const segment = (marker, payload) => {
        const head = Buffer.from([0xff, marker, 0, 0]);
        head.writeUInt16BE(payload.length + 2, 2);
        return Buffer.concat([head, payload]);
    };
    // TIFF, big-endian, one IFD with the orientation and a GPS marker in its data
    const tiff = Buffer.alloc(40);
    tiff.write('MM', 0, 'latin1');
    tiff.writeUInt16BE(42, 2);
    tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8);
    tiff.writeUInt16BE(0x0112, 10);
    tiff.writeUInt16BE(3, 12);
    tiff.writeUInt32BE(1, 14);
    tiff.writeUInt16BE(6, 18);
    tiff.write('GPS-22.3512,28.4411', 22, 'latin1');
    const exif = Buffer.concat([Buffer.from('Exif\u0000\u0000', 'latin1'), tiff]);
    const sof = Buffer.from([8, 0, 48, 0, 64, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    return Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        segment(
            0xe0,
            Buffer.from(
                'JFIF\u0000\u0001\u0002\u0000\u0000\u0001\u0000\u0001\u0000\u0000',
                'latin1'
            )
        ),
        segment(0xe1, exif),
        segment(0xfe, Buffer.from('taken at the north dam', 'latin1')),
        segment(0xc0, sof),
        segment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
        Buffer.from([0x12, 0x34, 0x56, 0x78, 0xff, 0xd9])
    ]);
}

/**
 * Background work: a fetch is listed with how it ended.
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @returns {Promise<void>} Done.
 */
async function testJobs(people, check) {
    await people.jan('sync');
    const list = (await people.jan('jobs')).j.data;
    const fetch = list.find(job => job.kind === 'sync');
    check(
        'a fetch shows in the background work, finished, with its counts',
        fetch && !fetch.running && fetch.percent === 100 && fetch.result !== null,
        list
    );
    check('anyone who may view may see the background work', (await people.sam('jobs')).j.ok);
}

/**
 * Alerts: rights, rules, people, delivery, sending, the bell and the history.
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {Object} env erUrl (the pretend services).
 * @returns {Promise<void>} Done.
 */
async function testAlerts(people, check, env) {
    const smtp = await fakeSmtp();
    try {
        check('a viewer may not set up alerts', (await people.sam('alerts_config')).status === 403);
        check('a viewer may read the bell', (await people.sam('alerts_inbox')).j.ok);
        let res = await people.jan('alert_recipient_save', {
            name: 'Ops Room',
            email: 'ops@reserve.test',
            whatsapp: '+267 71 234 567'
        });
        check('a person is added for alerts', res.j.ok && res.j.data.whatsapp === '+26771234567');
        const person = res.j.data;
        res = await people.jan('alert_recipient_save', { name: 'Bad', email: 'not-an-address' });
        check('a wrong email address is refused', !res.j.ok);
        res = await people.jan('alert_delivery_save', {
            email: {
                method: 'smtp',
                host: '127.0.0.1',
                port: 9925,
                security: 'none',
                from: 'rhino@reserve.test'
            },
            whatsapp: { method: 'cloud', phone_id: '1065403522', mode: 'template' },
            whatsapp_token: 'wa-token'
        });
        check(
            'delivery saved; the token is never given back',
            res.j.ok &&
                res.j.data.secrets_set.whatsapp_token === true &&
                JSON.stringify(res.j.data).indexOf('wa-token') < 0,
            res.j
        );
        res = await people.jan('alert_delivery_save', {
            email: {
                method: 'smtp',
                host: '127.0.0.1',
                port: 9925,
                security: 'none',
                from: 'rhino@reserve.test',
                user: 'x'
            },
            smtp_password: 'secret'
        });
        check(
            'delivery keeps the token when none is sent again',
            res.j.ok && res.j.data.secrets_set.whatsapp_token
        );
        res = await people.jan('alert_test', { channel: 'email', recipient_id: person.id });
        check('a password is never sent without encryption', !res.j.ok, res.j);
        await people.jan('alert_delivery_save', {
            email: {
                method: 'smtp',
                host: '127.0.0.1',
                port: 9925,
                security: 'none',
                from: 'rhino@reserve.test'
            },
            whatsapp: { method: 'cloud', phone_id: '1065403522', mode: 'template' }
        });
        res = await people.jan('alert_test', { channel: 'email', recipient_id: person.id });
        check(
            'a test email reaches the mail server',
            res.j.ok && smtp.messages.length === 1,
            res.j
        );
        res = await people.jan('alert_test', { channel: 'whatsapp', recipient_id: person.id });
        check('a test WhatsApp message is sent', res.j.ok, res.j);
        res = await people.jan('alert_rule_save', {
            kind: 'not_seen',
            name: 'Not seen in 1 day',
            params: { days: 1 },
            severity: 'warning',
            channels: ['app', 'email', 'whatsapp'],
            recipients: [person.id],
            audience: { people: ['sam'] }
        });
        check('a rule is added', res.j.ok && res.j.data.kind === 'not_seen', res.j);
        const rule = res.j.data;
        res = await people.jan('alert_rule_save', { kind: 'not_seen', params: { days: 0 } });
        check('a rule setting out of range is refused', !res.j.ok);
        res = await people.jan('alert_rule_save', { kind: 'nothing' });
        check('an unknown kind of rule is refused', !res.j.ok);
        res = await people.jan('alert_check');
        const made = res.j.data && res.j.data.made;
        check('checking the rules makes alerts', res.j.ok && made > 0, res.j);
        const inbox = (await people.sam('alerts_inbox')).j.data;
        check('the bell shows the alerts to a viewer as unseen', inbox.unseen >= made, inbox);
        const mail = smtp.messages[smtp.messages.length - 1] || '';
        const body = Buffer.from(
            mail.split('\n\n').slice(1).join('').replace(/\s/g, ''),
            'base64'
        ).toString('utf8');
        check(
            "one email lists the rule's new alerts and gives no position",
            smtp.messages.length === 2 &&
                /not seen/.test(body) &&
                !/-22\.\d{3}|28\.\d{3}/.test(body),
            body.slice(0, 300)
        );
        const outbox = (await (await fetch(env.erUrl + '/test/outbox')).json()).outbox;
        const wa = outbox.filter(x => x.channel === 'whatsapp');
        check(
            'WhatsApp goes as the approved template, on one line',
            wa.length === 2 &&
                wa[1].body.type === 'template' &&
                wa[1].body.to === '26771234567' &&
                !/\n/.test(wa[1].body.template.components[0].parameters[0].text),
            wa
        );
        res = await people.jan('alert_check');
        check('a finding is not alerted twice', res.j.ok && res.j.data.made === 0, res.j);
        await people.sam('alerts_seen', { all: true });
        check('alerts seen by one person', (await people.sam('alerts_inbox')).j.data.unseen === 0);
        check('and still unseen by another', (await people.jan('alerts_inbox')).j.data.unseen > 0);
        const history = (await people.sam('alerts_history', {})).j.data;
        check(
            'the history shows what was sent',
            history.length >= made &&
                history[0].delivery.some(d => d.channel === 'email' && d.ok) &&
                history[0].delivery.some(d => d.channel === 'whatsapp' && d.ok),
            history[0]
        );
        // quiet all day: messages wait, the bell does not
        await people.jan('alert_rule_save', {
            id: rule.id,
            kind: 'not_seen',
            name: rule.name,
            params: { days: 1 },
            audience: { people: ['sam'] },
            channels: ['app', 'email'],
            recipients: [person.id],
            repeat_hours: 0,
            quiet_from: '00:00',
            quiet_to: '23:59',
            quiet_critical: false
        });
        res = await people.jan('alert_rule_save', {
            kind: 'backup_old',
            params: { days: 1 },
            severity: 'critical',
            channels: ['app', 'email'],
            recipients: [person.id],
            quiet_from: '00:00',
            quiet_to: '23:59'
        });
        const before = smtp.messages.length;
        res = await people.jan('alert_check');
        check(
            'a critical alert goes out in the quiet hours when the rule lets it',
            res.j.ok && smtp.messages.length === before + 1,
            { check: res.j, mails: smtp.messages.length - before }
        );
        await testAudience(people, check, env);
        res = await people.jan('alert_rule_remove', { id: rule.id });
        check(
            'a rule is removed; its alerts stay',
            res.j.ok && (await people.jan('alerts_history', {})).j.data.length >= made
        );
        const log = (await people.jan('audit', { limit: 60 })).j.data.lines;
        check(
            'alert set-up is in the change log, without the secrets',
            log.some(l => l.action === 'alert rule added') &&
                log.some(l => l.action === 'alert delivery changed') &&
                !JSON.stringify(log).includes('wa-token') &&
                !JSON.stringify(log).includes('"secret"'),
            log.slice(0, 5).map(l => l.action)
        );
        await people.jan('alert_delivery_save', { clear_secrets: ['whatsapp_token'] });
        check(
            'the token can be removed',
            (await people.jan('alerts_config')).j.data.secrets_set.whatsapp_token === false
        );
    } finally {
        smtp.close();
    }
}

/**
 * Teams, who sees which alerts, and the sign-in log.
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {Object} env signInAs, post.
 * @returns {Promise<void>} Done.
 */
async function testAudience(people, check, env) {
    await env.post('/api/signin', { username: 'sam', password: 'wrong' });
    const log = (await people.jan('signins_log', {})).j.data;
    check(
        'the sign-in log has the sign-ins and the refused one, with the device',
        log.some(l => l.username === 'jan' && l.ok === 1 && l.device) &&
            log.some(l => l.username === 'sam' && l.ok === 0 && l.reason === 'wrong password'),
        log.slice(0, 3)
    );
    check(
        'a viewer may not read the sign-in log',
        (await people.sam('signins_log', {})).status === 403
    );
    const online = (await people.jan('signins_online')).j.data;
    check(
        'who is online now, without their session numbers',
        online.some(s => s.username === 'sam') && !JSON.stringify(online).includes('"sid"'),
        online
    );
    const everyone = (await people.jan('signins_people')).j.data;
    check(
        'everyone who signed in is listed',
        ['jan', 'sam'].every(u => everyone.some(p => p.username === u))
    );
    let res = await people.jan('team_save', { name: 'Ecology', members: ['sam', 'nobody-here'] });
    check(
        'a team is made from people who signed in',
        res.j.ok && res.j.data.members.join() === 'sam',
        res.j
    );
    const team = res.j.data;
    res = await people.jan('team_save', { name: 'ecology' });
    check('two teams cannot have one name', !res.j.ok);
    // a rule for the Ops Room only: the ecology team does not see it
    await people.jan('team_save', { name: 'Ops Room', members: ['ops'] });
    const teams = (await people.jan('alerts_config')).j.data.teams;
    const opsTeam = teams.find(x => x.name === 'Ops Room');
    res = await people.jan('alert_rule_save', {
        kind: 'review_backlog',
        name: 'Backlog for the Ops Room',
        params: { count: 1 },
        audience: { teams: [opsTeam.id] }
    });
    const opsRule = res.j.data;
    res = await people.jan('alert_rule_save', {
        kind: 'dehorn_due',
        name: 'Dehorning, ecology',
        params: { months: 0 },
        audience: { teams: [team.id] }
    });
    await people.jan('alert_check');
    const samSees = (await people.sam('alerts_history', {})).j.data;
    check(
        'a team member sees only the alerts of rules shown to their team',
        samSees.every(a => a.rule_name !== 'Backlog for the Ops Room') &&
            samSees.some(a => a.rule_name === 'Dehorning, ecology'),
        samSees.map(a => a.rule_name).slice(0, 5)
    );
    const janSees = (await people.jan('alerts_history', {})).j.data;
    check(
        'a superuser sees every alert',
        janSees.some(a => a.rule_name === 'Backlog for the Ops Room') &&
            janSees.some(a => a.rule_name === 'Not seen in 1 day')
    );
    check(
        'the bell counts only what the person may see',
        (await people.sam('alerts_inbox')).j.data.alerts.every(
            a => a.rule_name !== 'Backlog for the Ops Room'
        )
    );
    await people.jan('alert_rule_remove', { id: opsRule.id });
    // a superuser ends another person's session
    const extra = await env.signInAs('sam');
    const ref = (await people.jan('signins_online')).j.data.find(s => s.username === 'sam').ref;
    res = await people.jan('signins_end', { ref });
    const after = await extra('alerts_inbox');
    const samNow = await people.sam('alerts_inbox');
    check(
        'a superuser can end a session; that person must sign in again',
        res.j.ok && (after.status === 401 || samNow.status === 401),
        { end: res.j, after: after.status }
    );
}

/**
 * Ear photos and drawings.
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {Object} env dataDir, addEvent.
 * @returns {Promise<void>} Done.
 */
async function testEars(people, check, env) {
    await people.jan('settings_set', { values: { NOTCH_PATTERN: 'botswana' } });
    const added = (
        await people.jan('add', { name: 'Eartest', sex: 'F', notch: '13', reason: 'test' })
    ).j;
    check('a rhino for the ear tests', added.ok, added);
    const id = added.data.id;
    let ears = (await people.sam('ears', { rhino_id: id })).j;
    check(
        'a first drawing is made from the notch number (13 = 1 + 2 + 10)',
        ears.ok &&
            ears.data.status === 'none' &&
            ears.data.from_number.reduce((s, m) => s + m.value, 0) === 13 &&
            ears.data.from_number.length === 3,
        ears.data && ears.data.from_number
    );
    await people.jan('settings_set', { values: { NOTCH_PATTERN: 'botswana_tip' } });
    ears = (await people.sam('ears', { rhino_id: id })).j;
    const tipPlaces = ears.ok ? ears.data.positions.map(x => x.value + '@' + x.at) : [];
    check(
        'the tip layout cuts 4 and 40 on the top edge past the tip',
        tipPlaces.indexOf('4@157') >= 0 &&
            tipPlaces.indexOf('40@157') >= 0 &&
            tipPlaces.indexOf('2@75') >= 0 &&
            ears.data.from_number.some(m => m.value === 2 && m.at === 75) &&
            ears.data.positions.some(x => x.value === 100 && x.x === 38 && x.y === 49),
        tipPlaces
    );
    await people.jan('settings_set', { values: { NOTCH_PATTERN: 'botswana' } });
    const jpeg = phoneJpeg();
    let res = await people.sam('ear_photo_add', { rhino_id: id, data: jpeg.toString('base64') });
    check('a viewer may not add ear photos', res.status === 403);
    res = await people.jan('ear_photo_add', {
        rhino_id: id,
        data: 'data:image/jpeg;base64,' + jpeg.toString('base64'),
        taken_on: '2026-11-30',
        side: 'left'
    });
    check('an ear photo is kept', res.j.ok && res.j.data.orientation === 6, res.j);
    const photo = res.j.data;
    const kept = fs.readFileSync(path.join(env.dataDir, 'photos', photo.file));
    check(
        'the photo file is encrypted',
        kept.subarray(0, 10).toString() === 'RHINOPHO01' && kept.indexOf(Buffer.from('JFIF')) < 0
    );
    res = await people.sam('ear_photo', { id: photo.id });
    const back = Buffer.from(res.j.data.data, 'base64');
    check(
        'the photo comes back without its position, camera data or comments',
        res.j.ok &&
            back.indexOf(Buffer.from('GPS')) < 0 &&
            back.indexOf(Buffer.from('Exif')) < 0 &&
            back.indexOf(Buffer.from('north dam')) < 0 &&
            back.indexOf(Buffer.from([0x12, 0x34, 0x56, 0x78])) > 0,
        back.length
    );
    res = await people.jan('ear_photo_add', {
        rhino_id: id,
        data: Buffer.from('GIF89a....').toString('base64')
    });
    check('a picture that is not JPEG, PNG or WebP is refused', !res.j.ok);
    ears = (await people.jan('ears', { rhino_id: id })).j.data;
    const marks = ears.from_number;
    res = await people.jan('ear_sketch_save', {
        rhino_id: id,
        marks,
        photo_id: photo.id,
        note: 'from photo'
    });
    check(
        'a drawing is saved as version 1',
        res.j.ok && res.j.data.version === 1 && res.j.data.sum === 13,
        res.j
    );
    ears = (await people.jan('ears', { rhino_id: id })).j.data;
    check('the drawing fits the notch number', ears.status === 'fits', ears.status);
    const torn = marks.concat([{ ear: 'R', kind: 'tear', at: 40 }]).slice(1);
    res = await people.jan('ear_sketch_save', {
        rhino_id: id,
        marks: torn,
        note: 'notch 1 not seen'
    });
    ears = (await people.jan('ears', { rhino_id: id })).j.data;
    check(
        'a second version is kept beside the first, and is flagged when it no longer fits',
        res.j.data.version === 2 && ears.sketches.length === 2 && ears.status === 'differs',
        ears.status
    );
    res = await people.jan('ear_sketch_save', {
        rhino_id: id,
        marks: torn.concat([
            {
                ear: 'L',
                kind: 'free',
                points: [
                    [10, 20],
                    [30, 40],
                    [500, -9]
                ]
            }
        ]),
        note: 'a torn piece drawn by hand'
    });
    ears = (await people.jan('ears', { rhino_id: id })).j.data;
    const free = res.j.ok ? ears.sketches[0].marks.find(m => m.kind === 'free') : null;
    check(
        'a freehand line is kept, held near the ear, and adds nothing to the notch number',
        free &&
            free.points[2][0] === 130 &&
            free.points[2][1] === -9 &&
            ears.sketches[0].sum === res.j.data.sum,
        res.j
    );
    res = await people.jan('ear_sketch_save', {
        rhino_id: id,
        marks: [{ ear: 'L', kind: 'free', points: [[1, 2]] }]
    });
    check('a freehand line needs two points', !res.j.ok);
    check(
        'the reason a number cannot be drawn is given',
        ears.misfit === null || typeof ears.misfit === 'string'
    );
    const toCheck = (await people.jan('ears_to_check')).j.data;
    check(
        'the rhino is listed for a look',
        toCheck.some(x => x.rhino_id === id && x.reason === 'differs')
    );
    res = await people.jan('ear_photo_hide', { id: photo.id });
    check('a photo is hidden only with a reason', !res.j.ok);
    res = await people.jan('ear_photo_hide', { id: photo.id, reason: 'blurred' });
    check(
        'a photo is hidden, never removed',
        res.j.ok &&
            res.j.data.hidden === 1 &&
            fs.existsSync(path.join(env.dataDir, 'photos', photo.file))
    );
    // a picture on a report in EarthRanger that names two rhinos is left for a person
    const second = (
        await people.jan('add', { name: 'Eartest2', sex: 'M', notch: '14', reason: 'test' })
    ).j;
    check('a second rhino for the picture tests', second.ok);
    // the first change to a drawing made from the notch number keeps the original
    const fromNumber = (await people.jan('ears', { rhino_id: second.data.id })).j.data.from_number;
    res = await people.jan('ear_sketch_save', {
        rhino_id: second.data.id,
        marks: fromNumber.slice(1),
        note: 'one notch torn away'
    });
    const versions = (await people.jan('ears', { rhino_id: second.data.id })).j.data.sketches;
    check(
        'the original drawing is kept as version 1 when the first drawing differs from it',
        res.j.ok &&
            res.j.data.version === 2 &&
            versions.length === 2 &&
            versions[1].version === 1 &&
            versions[1].sum === 14 &&
            versions[0].sum !== 14,
        versions.map(k => [k.version, k.sum])
    );
    await env.addEvent({
        id: 'ev-ear',
        serial_number: 999777,
        time: new Date().toISOString(),
        event_type: 'rhino_sighting',
        location: { latitude: -22.4, longitude: 28.5 },
        event_details: {
            Rhino_Details: [{ Line_2_Ear_Notch_Number: '13' }, { Line_2_Ear_Notch_Number: '14' }]
        },
        reported_by: { name: 'Tester' },
        files: [
            {
                id: 'f-ear-1',
                filename: 'ear.jpg',
                file_type: 'image',
                test_bytes: jpeg.toString('base64')
            }
        ]
    });
    await people.jan('sync');
    const pictures = (await people.jan('ear_er_pictures', { rhino_id: id })).j.data;
    check(
        "pictures on the rhino's reports are listed",
        pictures.some(p => p.file_id === 'f-ear-1'),
        pictures
    );
    const pic = pictures.find(p => p.file_id === 'f-ear-1');
    if (pic) {
        res = await people.sam('ear_er_picture', {
            sighting_id: pic.sighting_id,
            file_id: pic.file_id
        });
        check(
            'a picture from EarthRanger is shown cleaned; the token stays with EarthRanger',
            res.j.ok && Buffer.from(res.j.data.data, 'base64').indexOf(Buffer.from('GPS')) < 0,
            res.j
        );
        res = await people.jan('ear_photo_from_er', {
            rhino_id: id,
            sighting_id: pic.sighting_id,
            file_id: pic.file_id,
            side: 'right'
        });
        check(
            'a picture from EarthRanger is kept as an ear photo',
            res.j.ok && res.j.data.source === 'er' && res.j.data.er_serial === 999777,
            res.j
        );
        res = await people.jan('ear_photo_from_er', {
            rhino_id: id,
            sighting_id: pic.sighting_id,
            file_id: pic.file_id
        });
        check('the same picture is not kept twice', !res.j.ok);
    }
    // a picture on a report that names one rhino is taken in by the fetch itself, even when
    // EarthRanger describes the file rather than giving the picture at its usual address
    await env.addEvent({
        id: 'ev-ear-auto',
        serial_number: 999778,
        time: new Date().toISOString(),
        event_type: 'rhino_sighting',
        location: { latitude: -22.41, longitude: 28.51 },
        event_details: { Rhino_Details: [{ Line_2_Ear_Notch_Number: '13' }] },
        reported_by: { name: 'Tester' },
        files: [
            {
                id: 'f-ear-auto',
                filename: 'IMG_0101.jpg',
                file_type: 'image',
                test_bytes: jpeg.toString('base64'),
                test_described: true
            }
        ]
    });
    res = await people.jan('sync');
    let photos = (await people.jan('ears', { rhino_id: id })).j.data.photos;
    const auto = photos.find(p => p.er_file_id === 'f-ear-auto');
    check(
        'a fetch takes in the picture of a report naming one rhino, side not said',
        auto && auto.source === 'er' && auto.side === 'unknown' && auto.er_serial === 999778,
        photos
    );
    if (auto) {
        res = await people.sam('ear_photo_side', { id: auto.id, side: 'left' });
        check('a viewer may not say which ear a photo shows', res.status === 403);
        res = await people.jan('ear_photo_side', { id: auto.id, side: 'left' });
        check('a superuser says which ear a photo shows', res.j.ok && res.j.data.side === 'left');
        const log = (await people.jan('audit', { limit: 5 })).j.data.lines;
        check(
            'the change of side is in the change log',
            log.some(l => l.action === 'ear photo side set')
        );
    }
    await people.jan('sync');
    photos = (await people.jan('ears', { rhino_id: id })).j.data.photos;
    check(
        'a picture taken in is not taken in again',
        photos.filter(p => p.er_file_id === 'f-ear-auto').length === 1
    );
    // a report held for review keeps its pictures, and linking it brings them to the rhino
    await env.addEvent({
        id: 'ev-ear-held',
        serial_number: 999779,
        time: new Date().toISOString(),
        event_type: 'rhino_sighting',
        location: { latitude: -22.42, longitude: 28.52 },
        event_details: { Rhino_Details: [{ Line_2_Ear_Notch_Number: '9997' }] },
        reported_by: { name: 'Tester' },
        files: [{ id: 'f-ear-held', filename: 'held.jpg', file_type: 'image' }]
    });
    await people.jan('sync');
    const held = (await people.jan('review')).j.data;
    const line = held.find(l => l.er_serial === 999779);
    check('the report with a picture is held for review', Boolean(line), held);
    if (line) {
        res = await people.jan('review_resolve', {
            id: line.id,
            decision: 'link',
            rhino_id: id
        });
        check('the held line is linked', res.j.ok, res.j);
        const listed = (await people.jan('ear_er_pictures', { rhino_id: id })).j.data;
        check(
            "a linked report's pictures are listed for the rhino",
            listed.some(p => p.file_id === 'f-ear-held'),
            listed
        );
    }
    ears = (await people.jan('ears', { rhino_id: id })).j.data;
    check(
        'a newer photo asks for the drawing to be compared',
        ears.status === 'photo',
        ears.status
    );
}

/**
 * Phone access through Tailscale, with the stand-in tailscale command (1.4.6).
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {Object} env post (to call as a phone).
 * @returns {Promise<void>} Done.
 */
async function testReach(people, check, env) {
    let res = await people.sam('reach_status');
    check('a viewer may not see phone access', res.status === 403);
    res = await people.jan('reach_status');
    check(
        'phone access is off at first, with Tailscale found',
        res.j.ok && res.j.data.installed && res.j.data.signed_in && !res.j.data.serving,
        res.j
    );
    const me = (await people.jan('me')).j.data;
    check('the PC knows it is the PC', me.this_pc === true);
    // a phone comes in through Tailscale Serve: from this PC's own address, with its headers
    const phone = {
        'Tailscale-User-Login': 'naledi@example.org',
        'Tailscale-User-Name': 'Naledi D'
    };
    const signin = await env.post('/api/signin', { username: 'jan', password: 'pw' }, phone);
    const fromPhone = (action, body) =>
        env.post('/api/' + action, body, Object.assign({ 'X-Session': signin.j.session }, phone));
    check('a phone is not taken for the PC', (await fromPhone('me')).j.data.this_pc === false);
    res = await fromPhone('reach_start');
    check('phone access cannot be switched on from a phone', !res.j.ok, res.j);
    res = await people.jan('reach_start');
    check(
        'phone access is switched on from the PC',
        res.j.ok && res.j.data.serving && /^https:\/\/ops-pc\./.test(res.j.data.address),
        res.j
    );
    res = await people.jan('settings_get');
    check('the phone address is kept', res.j.ok && res.j.data.values.REACH === 'tailscale', res.j);
    res = await people.jan('reach_stop');
    check('phone access is switched off', res.j.ok && !res.j.data.serving, res.j);
}

/**
 * Telegram alerts through the pretend Bot API (1.4.6).
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {Object} env erUrl.
 * @returns {Promise<void>} Done.
 */
async function testTelegram(people, check, env) {
    const token = '123456789:AAtestTOKENtestTOKENtestTOKEN';
    let res = await people.jan('alert_telegram', { token: 'not-a-token' });
    check('a malformed bot token is refused', !res.j.ok);
    res = await people.jan('alert_telegram', { token });
    check(
        'the bot and the chats that wrote to it are found, each once',
        res.j.ok && res.j.data.bot.username === 'res_bot' && res.j.data.chats.length === 2,
        res.j
    );
    res = await people.jan('alert_delivery_save', {
        telegram: { method: 'bot', bot: 'res_bot' },
        telegram_token: token
    });
    check(
        'the bot token is kept and never given back',
        res.j.ok &&
            res.j.data.secrets_set.telegram_token === true &&
            JSON.stringify(res.j.data).indexOf(token) < 0,
        res.j
    );
    res = await people.jan('alert_recipient_save', { name: 'Kabo', telegram: 'abc' });
    check('a wrong Telegram chat is refused', !res.j.ok);
    res = await people.jan('alert_recipient_save', { name: 'Kabo', telegram: '555123' });
    check('a person is added with a Telegram chat', res.j.ok && res.j.data.telegram === '555123');
    res = await people.jan('alert_test', { channel: 'telegram', recipient_id: res.j.data.id });
    const box = (await (await fetch(env.erUrl + '/test/outbox')).json()).outbox;
    const last = box[box.length - 1] || {};
    check(
        'a test Telegram message reaches the chat',
        res.j.ok && last.channel === 'telegram' && last.body.chat_id === '555123',
        res.j
    );
}

/**
 * Support reports: rhino records removed, shown first, then sent (1.4.6).
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @returns {Promise<void>} Done.
 */
async function testSupport(people, check) {
    const rhino = (await people.jan('list', {})).j.data.find(r => r.name && r.code);
    const report = {
        kind: 'problem',
        part: 'Rhinos › ' + rhino.name,
        page: 'Rhinos',
        text: rhino.name + ' (' + rhino.code + ') was seen at -22.45123, 28.51234 but not shown.',
        version: '1.4.6'
    };
    let res = await people.sam('support_preview', report);
    const text = res.j.ok ? res.j.data.text : '';
    check(
        'a report shows no rhino name, notch number or position',
        res.j.ok &&
            text.indexOf(rhino.name) < 0 &&
            text.indexOf('(' + rhino.code + ')') < 0 &&
            text.indexOf('28.51234') < 0 &&
            res.j.data.to === 'jan.louis.lombard@gmail.com',
        res.j
    );
    res = await people.sam('support_preview', { kind: 'idea', text: 'x' });
    check('an empty report is refused', !res.j.ok);
    const smtp = await fakeSmtp();
    try {
        res = await people.sam('support_send', report);
        check(
            'a report is sent through the reserve email settings',
            res.j.ok && smtp.messages.length === 1 && smtp.messages[0].indexOf(rhino.name) < 0,
            res.j
        );
    } finally {
        smtp.close();
    }
}

/**
 * Introductions, DNA samples, the father, and the three printouts (1.4.7).
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @returns {Promise<void>} Done.
 */
async function testPrintouts(people, check) {
    const cow = (
        await people.jan('add', { name: 'Printcow', sex: 'F', notch: '25', reason: 'test' })
    ).j.data;
    const bull = (
        await people.jan('add', { name: 'Printbull', sex: 'M', notch: '37', reason: 'test' })
    ).j.data;
    let res = await people.sam('introduction', {
        rhino_id: cow.id,
        date: '2023-04-12',
        source: 'X'
    });
    check('a viewer may not record an introduction', res.status === 403);
    res = await people.jan('introduction', { rhino_id: cow.id, date: '2023-04-12' });
    check('an introduction needs where the rhino came from', !res.j.ok, res.j);
    res = await people.jan('introduction', {
        rhino_id: cow.id,
        date: '2023-04-12',
        source: 'Test Park',
        source_id: 'TP 7',
        permit: 'P1'
    });
    check(
        'an introduction is kept',
        res.j.ok &&
            res.j.data.introductions.length === 1 &&
            res.j.data.introductions[0].source === 'Test Park',
        res.j
    );
    const introId = res.j.id;
    res = await people.jan('dna_sample', { rhino_id: cow.id, date: '2023-04-12', kind: 'bone' });
    check('an unknown kind of DNA sample is refused', !res.j.ok, res.j);
    res = await people.jan('dna_sample', {
        rhino_id: cow.id,
        date: '2023-04-12',
        kind: 'blood',
        sample_number: 'KIT 42',
        sent_on: '2023-04-20'
    });
    check(
        'a DNA sample is kept',
        res.j.ok && res.j.data.dna_samples[0].sample_number === 'KIT 42',
        res.j
    );
    res = await people.jan('update', { id: cow.id, fields: { sire_id: cow.id }, reason: 'test' });
    check('a cow cannot be a father', !res.j.ok, res.j);
    res = await people.jan('update', { id: cow.id, fields: { sire_id: bull.id }, reason: 'test' });
    const seen = (await people.sam('rhino', { id: cow.id })).j.data;
    check('the father is kept and named', res.j.ok && seen.sire_name === 'Printbull', res.j);

    res = await people.sam('printout', {
        kind: 'identikits',
        ids: [cow.id]
    });
    const kit = res.j.ok ? res.j.data.rhinos[0] : null;
    check(
        'a viewer may print an identikit with its family, origin, DNA and ears',
        kit &&
            kit.father === 'Printbull' &&
            kit.introduction.source === 'Test Park' &&
            kit.dna.length === 1 &&
            kit.ears.source === 'number' &&
            kit.ears.sum === 25,
        res.j
    );
    res = await people.sam('printout', { kind: 'identikits' });
    const alive = (await people.sam('list', {})).j.data.length;
    check(
        'with no rhinos chosen, every living rhino gets an identikit',
        res.j.ok && res.j.data.rhinos.length === alive,
        res.j.data && res.j.data.rhinos.length
    );
    res = await people.sam('printout', { kind: 'notch_sheet' });
    const numbers = res.j.ok ? res.j.data.rhinos.map(r => Number(r.ears.number) || Infinity) : [];
    check(
        'the notch sheet lists every living rhino by notch number',
        numbers.length === alive && numbers.every((n, i) => i === 0 || numbers[i - 1] <= n),
        numbers
    );
    res = await people.sam('printout', { kind: 'population', year: '2023' });
    check(
        'the population summary counts the introductions of the year',
        res.j.ok &&
            res.j.data.summary.year === '2023' &&
            res.j.data.summary.introductions.some(i => i.name === 'Printcow'),
        res.j
    );
    res = await people.sam('printout', { kind: 'poster' });
    check('an unknown printout is refused', !res.j.ok);
    res = await people.jan('delete', {
        entity: 'introduction',
        id: introId,
        confirm: introId,
        reason: 'test'
    });
    check('an introduction recorded by mistake can be deleted', res.j.ok, res.j);
}

/**
 * Standard places: matching typed names, holding reports with an unknown place, sorting
 * names out, the place lists in EarthRanger and the guarded form update (1.4.8).
 *
 * @param {Object} people Callers.
 * @param {Function} check Records a check.
 * @param {{addEvent: Function}} env Helpers.
 * @returns {Promise<void>} Done.
 */
async function testPlaces(people, check, env) {
    let res = await people.sam('places_add', { name: 'Marula pan' });
    check('a viewer may not add a place', res.status === 403);
    res = await people.jan('places_add', { name: 'Marula pan' });
    check('a landmark is added', res.j.ok, res.j);
    res = await people.jan('places_add', { name: 'marula  Pan' });
    check('the same landmark written another way is refused', !res.j.ok, res.j);
    const now = new Date().toISOString();
    const report = (serial, place) => ({
        id: 'ev-place-' + serial,
        serial_number: serial,
        // hours apart and a little apart, so that no report looks like another sent twice
        time: new Date(Date.now() - (serial - 888000) * 3 * 3600000).toISOString(),
        event_type: 'rhino_sighting',
        location: { latitude: -22.4 - (serial - 888000) * 0.001, longitude: 28.5 },
        event_details: {
            rhinosightingrep_areaname: place,
            Rhino_Details: [{ Line_2_Ear_Notch_Number: '13' }]
        },
        reported_by: { name: 'Tester' }
    });
    await env.addEvent(report(888001, 'west of marula pan'));
    await env.addEvent(report(888002, 'Rok koppie'));
    await people.jan('sync');
    const open = (await people.jan('review', {})).j.data;
    check(
        'a place written as a landmark with a direction goes in without review',
        !open.some(line => line.er_serial === 888001),
        open.filter(line => line.er_serial === 888001)
    );
    const held = open.find(line => line.er_serial === 888002);
    check(
        'a report with an unknown place is held for review',
        held && /place/.test(held.kinds),
        held
    );
    let places = (await people.sam('places')).j.data;
    const name = places.unsorted.find(n => n.raw === 'Rok koppie');
    check(
        'the unknown name is listed to sort out, with a new landmark suggested',
        name && name.held === 1 && name.suggestion.new_name === 'Rok koppie',
        name
    );
    res = await people.jan('places_sort', {
        items: [{ raw: 'Rok koppie', new_name: 'Rock koppie', dir: 'north' }]
    });
    check('a name is sorted out into a new landmark', res.j.ok && res.j.data.names === 1, res.j);
    await people.jan('sync', { full: true });
    const still = (await people.jan('review', {})).j.data;
    check(
        'once sorted out, the held report goes in',
        !still.some(line => line.er_serial === 888002),
        still.filter(line => line.er_serial === 888002)
    );
    places = (await people.sam('places')).j.data;
    check(
        'the landmarks are listed with their sightings',
        places.landmarks.length === 2 && places.landmarks.every(p => p.sightings >= 1),
        places.landmarks
    );
    res = await people.jan('places_er', {});
    const plan = res.j.data;
    check(
        'the place lists for EarthRanger are planned first, nothing changed',
        res.j.ok && plan.changes.some(c => c.value === 'marula_pan') && plan.confirm,
        plan
    );
    res = await people.jan('places_er', { confirm: 'wrong' });
    check('a plan is carried out only with its own token', !res.j.ok);
    res = await people.jan('places_er', { confirm: plan.confirm });
    check(
        'the place lists are brought up to date',
        res.j.ok && res.j.data.failed.length === 0,
        res.j
    );
    res = await people.jan('places_er', {});
    check(
        'afterwards EarthRanger matches',
        res.j.ok && res.j.data.changes.length === 0,
        res.j.data
    );
    await env.addEvent({
        id: 'ev-form-used',
        serial_number: 888003,
        time: now,
        event_type: 'rm_rhino_sighting',
        location: { latitude: -22.4, longitude: 28.5 },
        event_details: { place_landmark: 'marula_pan', place_direction: 'south', rhinos: [] },
        reported_by: { name: 'Tester' }
    });
    res = await people.jan('erform_update_plan', { category: 'monitoring' });
    check(
        'once a report is made on the form, its fields are no longer changed',
        res.j.ok && res.j.data.blocks.length === 1,
        res.j.data && res.j.data.blocks
    );
    res = await people.jan('erform_update', { category: 'monitoring', confirm: 'x' });
    check('the update is refused', !res.j.ok, res.j);
}

module.exports = {
    testJobs,
    testAlerts,
    testEars,
    testReach,
    testTelegram,
    testSupport,
    testPrintouts,
    testPlaces
};
