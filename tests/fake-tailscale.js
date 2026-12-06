'use strict';
/**
 * A stand-in for the Tailscale command line, for the tests. It keeps its state in the file
 * named by FAKE_TS_STATE. FAKE_TS_NEED_HTTPS=1 makes "serve" ask for HTTPS first.
 */
const fs = require('fs');

const file = process.env.FAKE_TS_STATE;
const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { serving: null };
const args = process.argv.slice(2);
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const NAME = 'ops-pc.tail1234.ts.net';

if (args[0] === 'status') {
    process.stdout.write(
        JSON.stringify({
            BackendState: 'Running',
            Self: { HostName: 'ops-pc', DNSName: NAME + '.', UserID: 7 },
            User: { 7: { LoginName: 'ops@example.org' } },
            CertDomains: process.env.FAKE_TS_NEED_HTTPS ? [] : [NAME]
        })
    );
} else if (args[0] === 'serve' && args[1] === 'status') {
    const web = {};
    if (state.serving) {
        web[NAME + ':443'] = { Handlers: { '/': { Proxy: state.serving } } };
    }
    process.stdout.write(JSON.stringify(state.serving ? { Web: web } : {}));
} else if (args[0] === 'serve' && args[args.length - 1] === 'off') {
    state.serving = null;
    save();
} else if (args[0] === 'serve' && args[1] === '--bg') {
    if (process.env.FAKE_TS_NEED_HTTPS) {
        process.stderr.write(
            'Serve is not enabled on your tailnet.\nTo enable, visit:\n\n' +
                '         https://login.tailscale.com/f/serve?node=abc123\n'
        );
        process.exit(1);
    }
    state.serving = args[args.length - 1];
    save();
} else {
    process.exit(2);
}
