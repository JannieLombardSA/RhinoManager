'use strict';
/**
 * Rhino Manager: sending alerts by email and WhatsApp.
 *
 * Email goes out through a mail server (SMTP, with STARTTLS or TLS and a user name and
 * password) or through Microsoft 365 (Microsoft Graph, with an app registered in the
 * reserve's Microsoft 365 that may send mail). WhatsApp goes out through the WhatsApp
 * Business Cloud API of Meta. Nothing here keeps a password: the caller passes the secrets
 * for one send, from the encrypted register.
 *
 * @module deliver
 */
const net = require('net');
const tls = require('tls');
const os = require('os');
const crypto = require('crypto');
const { t } = require('./text.js');

const SMTP_TIMEOUT_MS = 20000;
const WEB_TIMEOUT_MS = 20000;
/** Base64 lines in a message are at most this long. */
const MIME_LINE = 76;
/** Template parameters may not hold new lines, tabs or more than four spaces in a row. */
const WHATSAPP_PARAM_MAX = 1000;
const WHATSAPP_TEXT_MAX = 4000;
const SMTP = { READY: 220, OK: 250, AUTH_OK: 235, AUTH_MORE: 334, DATA_GO: 354, BYE: 221 };
/** Addresses of the outside services; replaced only by the tests. */
const BASES = {
    graph: process.env.RHINO_TEST_GRAPH_URL || 'https://graph.microsoft.com',
    login: process.env.RHINO_TEST_LOGIN_URL || 'https://login.microsoftonline.com',
    meta: process.env.RHINO_TEST_META_URL || 'https://graph.facebook.com',
    telegram: process.env.RHINO_TEST_TELEGRAM_URL || 'https://api.telegram.org'
};
const ADDRESS_PATTERN = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const PHONE_PATTERN = /^\+?[1-9]\d{7,14}$/;

/** Microsoft 365 tokens, kept until shortly before they run out. */
const graphTokens = new Map();

/**
 * True for an email address that can be written into a message.
 *
 * @param {string} text The address.
 * @returns {boolean} True when it looks right.
 */
function isEmail(text) {
    return ADDRESS_PATTERN.test(String(text || '').trim());
}

/**
 * A WhatsApp number in the international form, without the plus.
 *
 * @param {string} text The number as written, e.g. "+267 71 234 567".
 * @returns {string|null} Digits only, or null when it is no number.
 */
function phoneDigits(text) {
    const plain = String(text || '').replace(/[\s()-]/g, '');
    return PHONE_PATTERN.test(plain) ? plain.replace(/^\+/, '') : null;
}

/* ---------- SMTP ---------- */

/**
 * A conversation with a mail server: send a line, read the answer.
 */
class SmtpTalk {
    /**
     * @param {net.Socket} socket The connection.
     */
    constructor(socket) {
        this.use(socket);
    }

    /**
     * Talk over this connection from now on (after STARTTLS).
     *
     * @param {net.Socket} socket The connection.
     * @returns {void}
     */
    use(socket) {
        this.socket = socket;
        this.buffer = '';
        this.waiting = null;
        this.failure = null;
        socket.setEncoding('utf8');
        socket.on('data', chunk => {
            this.buffer += chunk;
            this.flush();
        });
        socket.on('error', err => {
            this.failure = err;
            this.flush();
        });
        socket.on('close', () => {
            this.failure = this.failure || new Error(t('deliver.closed'));
            this.flush();
        });
    }

    /**
     * Give a complete answer to whoever waits for one.
     *
     * @returns {void}
     */
    flush() {
        if (!this.waiting) {
            return;
        }
        const lines = this.buffer.split('\r\n');
        const end = lines.findIndex(line => /^\d{3} /.test(line) || /^\d{3}$/.test(line));
        if (end >= 0) {
            const answer = lines.slice(0, end + 1);
            this.buffer = lines.slice(end + 1).join('\r\n');
            const done = this.waiting;
            this.waiting = null;
            done.resolve({ code: Number(answer[end].slice(0, 3)), text: answer.join(' ') });
        } else if (this.failure) {
            const done = this.waiting;
            this.waiting = null;
            done.reject(this.failure);
        }
    }

    /**
     * Read the next answer.
     *
     * @returns {Promise<{code: number, text: string}>} The answer.
     */
    read() {
        return new Promise((resolve, reject) => {
            this.waiting = { resolve, reject };
            this.flush();
        });
    }

    /**
     * Send a line and read the answer, which must have the code wanted.
     *
     * @param {string|null} line The line, or null to only read.
     * @param {number|number[]} wanted The code or codes that mean it went well.
     * @param {string} [shown] What to show of the line in an error (passwords are hidden).
     * @returns {Promise<{code: number, text: string}>} The answer.
     */
    async step(line, wanted, shown) {
        if (line !== null) {
            this.socket.write(line + '\r\n');
        }
        const answer = await this.read();
        const ok = [].concat(wanted).indexOf(answer.code) >= 0;
        if (!ok) {
            const asked = shown === undefined ? line : shown;
            throw new Error(
                t('deliver.smtpAnswer', { answer: answer.text.trim(), asked: asked || '-' })
            );
        }
        return answer;
    }
}

/**
 * Open a connection to a mail server.
 *
 * @param {Object} server The server settings.
 * @returns {Promise<net.Socket>} The connection.
 */
function smtpConnect(server) {
    return new Promise((resolve, reject) => {
        const options = { host: server.host, port: Number(server.port) || 587 };
        const socket =
            server.security === 'tls'
                ? tls.connect(Object.assign({ servername: server.host }, options))
                : net.connect(options);
        socket.setTimeout(SMTP_TIMEOUT_MS, () => {
            socket.destroy(new Error(t('deliver.smtpTimeout')));
        });
        socket.once(server.security === 'tls' ? 'secureConnect' : 'connect', () => resolve(socket));
        socket.once('error', reject);
    });
}

/**
 * Turn a plain connection into an encrypted one (STARTTLS).
 *
 * @param {net.Socket} socket The plain connection.
 * @param {string} host The server's name, checked against its certificate.
 * @returns {Promise<tls.TLSSocket>} The encrypted connection.
 */
function upgrade(socket, host) {
    return new Promise((resolve, reject) => {
        socket.removeAllListeners('data');
        socket.removeAllListeners('close');
        socket.removeAllListeners('error');
        const secure = tls.connect({ socket, servername: host }, () => resolve(secure));
        secure.once('error', reject);
    });
}

/**
 * A header value in UTF-8 that any mail program reads.
 *
 * @param {string} text The value.
 * @returns {string} Plain when it is plain ASCII, encoded otherwise.
 */
function headerWord(text) {
    const value = String(text).replace(/[\r\n]+/g, ' ');
    return /^[\x20-\x7e]*$/.test(value)
        ? value
        : '=?UTF-8?B?' + Buffer.from(value, 'utf8').toString('base64') + '?=';
}

/**
 * A whole email as the mail server receives it.
 *
 * @param {Object} mail The email.
 * @param {string} mail.from Sender address.
 * @param {string} [mail.fromName] Sender name.
 * @param {string[]} mail.to Addresses.
 * @param {string} mail.subject Subject.
 * @param {string} mail.text Body.
 * @returns {string} The message, lines ending in CRLF.
 */
function buildMessage(mail) {
    const body = Buffer.from(mail.text, 'utf8').toString('base64');
    const wrapped = body.match(new RegExp('.{1,' + MIME_LINE + '}', 'g')) || [''];
    const domain = mail.from.split('@')[1] || 'localhost';
    const from = mail.fromName ? headerWord(mail.fromName) + ' <' + mail.from + '>' : mail.from;
    return [
        'From: ' + from,
        'To: ' + mail.to.join(', '),
        'Subject: ' + headerWord(mail.subject),
        'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
        'Message-ID: <' + crypto.randomUUID() + '@' + domain + '>',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapped.join('\r\n')
    ].join('\r\n');
}

/**
 * Send an email through a mail server.
 *
 * @param {Object} server host, port, security ("starttls", "tls" or "none"), user, from,
 *     fromName.
 * @param {string} password The password, or '' when the server takes mail without one.
 * @param {Object} mail to (addresses), subject, text.
 * @returns {Promise<string>} The server's last answer.
 */
async function smtpSend(server, password, mail) {
    const socket = await smtpConnect(server);
    const talk = new SmtpTalk(socket);
    const name = os.hostname().replace(/[^A-Za-z0-9.-]/g, '') || 'rhino-manager';
    try {
        await talk.step(null, SMTP.READY);
        let hello = await talk.step('EHLO ' + name, SMTP.OK);
        if (server.security === 'starttls') {
            if (!/STARTTLS/i.test(hello.text)) {
                throw new Error(t('deliver.noStarttls'));
            }
            await talk.step('STARTTLS', SMTP.READY);
            talk.use(await upgrade(talk.socket, server.host));
            hello = await talk.step('EHLO ' + name, SMTP.OK);
        }
        if (server.user) {
            if (server.security === 'none') {
                throw new Error(t('deliver.noPlainPassword'));
            }
            await talk.step('AUTH LOGIN', SMTP.AUTH_MORE);
            await talk.step(
                Buffer.from(server.user).toString('base64'),
                SMTP.AUTH_MORE,
                'AUTH user'
            );
            await talk.step(
                Buffer.from(password || '').toString('base64'),
                SMTP.AUTH_OK,
                'AUTH password'
            );
        }
        await talk.step('MAIL FROM:<' + server.from + '>', SMTP.OK);
        for (const to of mail.to) {
            await talk.step('RCPT TO:<' + to + '>', [SMTP.OK, 251]);
        }
        await talk.step('DATA', SMTP.DATA_GO);
        const message = buildMessage(
            Object.assign({ from: server.from, fromName: server.fromName }, mail)
        );
        // a line starting with a dot is sent with a second dot (RFC 5321)
        const last = await talk.step(
            message.replace(/\r\n\./g, '\r\n..') + '\r\n.',
            SMTP.OK,
            'DATA'
        );
        talk.socket.write('QUIT\r\n');
        return last.text;
    } finally {
        setTimeout(() => talk.socket.destroy(), 200).unref();
    }
}

/* ---------- web calls ---------- */

/**
 * Call a web service with a time limit and read its JSON answer.
 *
 * @param {string} url Address.
 * @param {Object} request fetch options.
 * @returns {Promise<{status: number, json: *}>} The answer.
 */
async function webCall(url, request) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEB_TIMEOUT_MS);
    try {
        const res = await fetch(url, Object.assign({ signal: controller.signal }, request));
        const text = await res.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = { text };
        }
        return { status: res.status, json };
    } catch (err) {
        throw new Error(err.name === 'AbortError' ? t('deliver.webTimeout') : err.message);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * The reason a web service gave for a refusal.
 *
 * @param {*} json Its answer.
 * @returns {string} The reason.
 */
function webReason(json) {
    if (!json) {
        return t('deliver.noReason');
    }
    if (json.error && typeof json.error === 'object') {
        return json.error.message || json.error.code || JSON.stringify(json.error);
    }
    return json.error_description || json.error || json.text || JSON.stringify(json).slice(0, 200);
}

/* ---------- Microsoft 365 ---------- */

/**
 * A Microsoft Graph token for the app registered in the reserve's Microsoft 365.
 *
 * @param {Object} app tenant, client_id.
 * @param {string} secret The app's client secret.
 * @returns {Promise<string>} The token.
 */
async function graphToken(app, secret) {
    const key = app.tenant + '/' + app.client_id;
    const kept = graphTokens.get(key);
    if (kept && kept.until > Date.now()) {
        return kept.token;
    }
    const body = new URLSearchParams({
        client_id: app.client_id,
        client_secret: secret,
        scope: 'https://graph.microsoft.com/.default',
        grant_type: 'client_credentials'
    });
    const answer = await webCall(
        BASES.login + '/' + encodeURIComponent(app.tenant) + '/oauth2/v2.0/token',
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString()
        }
    );
    if (answer.status !== 200 || !answer.json || !answer.json.access_token) {
        throw new Error(t('deliver.graphSignIn', { reason: webReason(answer.json) }));
    }
    const lifeMs = (Number(answer.json.expires_in) || 3600) * 1000;
    graphTokens.set(key, { token: answer.json.access_token, until: Date.now() + lifeMs - 120000 });
    return answer.json.access_token;
}

/**
 * Send an email through Microsoft 365.
 *
 * @param {Object} app tenant, client_id, sender (the mailbox it is sent from).
 * @param {string} secret The app's client secret.
 * @param {Object} mail to, subject, text.
 * @returns {Promise<string>} "accepted".
 */
async function graphSend(app, secret, mail) {
    const token = await graphToken(app, secret);
    const answer = await webCall(
        BASES.graph + '/v1.0/users/' + encodeURIComponent(app.sender) + '/sendMail',
        {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: {
                    subject: mail.subject,
                    body: { contentType: 'Text', content: mail.text },
                    toRecipients: mail.to.map(address => ({ emailAddress: { address } }))
                },
                saveToSentItems: false
            })
        }
    );
    if (answer.status !== 202) {
        throw new Error(t('deliver.graphRefused', { reason: webReason(answer.json) }));
    }
    return 'accepted';
}

/* ---------- WhatsApp ---------- */

/**
 * Text that a WhatsApp template parameter takes: one line, no tabs, no long runs of spaces.
 *
 * @param {string} text The message.
 * @returns {string} The flattened text.
 */
function oneLine(text) {
    return String(text)
        .replace(/[\r\n\t]+/g, ' | ')
        .replace(/ {4,}/g, '   ')
        .trim()
        .slice(0, WHATSAPP_PARAM_MAX);
}

/**
 * Send a WhatsApp message through the WhatsApp Business Cloud API.
 *
 * In "template" mode an approved message template with one body variable carries the alert;
 * this reaches people at any time. In "text" mode a plain message is sent, which WhatsApp
 * delivers only within 24 hours of the person last writing to the reserve's number.
 *
 * @param {Object} account phone_id, api_version, mode ("template" or "text"), template,
 *     language.
 * @param {string} token The access token.
 * @param {{to: string, text: string}} message The number (digits only) and the message.
 * @returns {Promise<string>} The id WhatsApp gave the message.
 */
async function whatsappSend(account, token, message) {
    const { to, text } = message;
    const version = /^v\d+\.\d+$/.test(account.api_version || '') ? account.api_version : 'v26.0';
    const payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
    if (account.mode === 'text') {
        payload.type = 'text';
        payload.text = { body: String(text).slice(0, WHATSAPP_TEXT_MAX), preview_url: false };
    } else {
        payload.type = 'template';
        payload.template = {
            name: account.template,
            language: { code: account.language || 'en' },
            components: [{ type: 'body', parameters: [{ type: 'text', text: oneLine(text) }] }]
        };
    }
    const answer = await webCall(
        BASES.meta + '/' + version + '/' + encodeURIComponent(account.phone_id) + '/messages',
        {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }
    );
    if (answer.status !== 200 || !answer.json || !Array.isArray(answer.json.messages)) {
        throw new Error(t('deliver.whatsappRefused', { reason: webReason(answer.json) }));
    }
    return answer.json.messages[0].id;
}

/* ---------- Telegram ---------- */

const TELEGRAM_TEXT_MAX = 4000;

/**
 * Call the Telegram Bot API.
 *
 * @param {string} token The bot's token from BotFather.
 * @param {string} method The API method.
 * @param {Object} [body] What to send.
 * @returns {Promise<*>} The result.
 */
async function telegramCall(token, method, body) {
    if (!/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(String(token || ''))) {
        throw new Error(t('deliver.telegramToken'));
    }
    const answer = await webCall(BASES.telegram + '/bot' + token + '/' + method, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
    });
    if (!answer.json || answer.json.ok !== true) {
        const reason = answer.json && answer.json.description ? answer.json.description : '';
        throw new Error(t('deliver.telegramRefused', { reason: reason || answer.status }));
    }
    return answer.json.result;
}

/**
 * Send a Telegram message from the reserve's bot.
 *
 * @param {string} token The bot's token.
 * @param {{chat: string, text: string}} message The chat and the message.
 * @returns {Promise<number>} The id Telegram gave the message.
 */
async function telegramSend(token, message) {
    const sent = await telegramCall(token, 'sendMessage', {
        chat_id: String(message.chat),
        text: String(message.text).slice(0, TELEGRAM_TEXT_MAX),
        disable_web_page_preview: true
    });
    return sent.message_id;
}

/**
 * The bot's name, to show that the token works.
 *
 * @param {string} token The bot's token.
 * @returns {Promise<{name: string, username: string}>} The bot.
 */
async function telegramBot(token) {
    const me = await telegramCall(token, 'getMe');
    return { name: me.first_name || '', username: me.username || '' };
}

/**
 * The chats that wrote to the bot lately (people who pressed Start, groups it was added to),
 * so a superuser can pick each person's chat instead of looking up numbers.
 *
 * @param {string} token The bot's token.
 * @returns {Promise<Array<{id: string, name: string, kind: string}>>} The chats, each once.
 */
async function telegramChats(token) {
    const updates = await telegramCall(token, 'getUpdates', { limit: 100, timeout: 0 });
    const found = new Map();
    (updates || []).forEach(u => {
        const m = u.message || u.edited_message || u.channel_post || u.my_chat_member || {};
        const chat = m.chat;
        if (chat && chat.id !== undefined) {
            const name =
                chat.title ||
                [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
                chat.username ||
                String(chat.id);
            found.set(String(chat.id), { id: String(chat.id), name, kind: chat.type || '' });
        }
    });
    return Array.from(found.values());
}

/**
 * Send one email by the way chosen in the settings.
 *
 * @param {Object} email The email settings (method "smtp" or "graph").
 * @param {Object} secrets smtp_password, graph_secret.
 * @param {Object} mail to, subject, text.
 * @returns {Promise<string>} What the server said.
 */
function sendEmail(email, secrets, mail) {
    if (email.method === 'smtp') {
        return smtpSend(email, secrets.smtp_password || '', mail);
    }
    if (email.method === 'graph') {
        return graphSend(email, secrets.graph_secret || '', mail);
    }
    return Promise.reject(new Error(t('deliver.emailOff')));
}

module.exports = {
    isEmail,
    phoneDigits,
    sendEmail,
    smtpSend,
    graphSend,
    whatsappSend,
    telegramSend,
    telegramBot,
    telegramChats,
    oneLine,
    buildMessage
};
