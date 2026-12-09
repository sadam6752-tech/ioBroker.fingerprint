'use strict';

const assert = require('node:assert/strict');
const EspClient = require('../lib/esp-client');

describe('EspClient', () => {
    describe('constructor', () => {
        it('applies defaults for port, timeout and credentials', () => {
            const client = new EspClient({ ip: '192.168.1.50' });
            assert.equal(client.ip, '192.168.1.50');
            assert.equal(client.port, 80);
            assert.equal(client.timeout, 5000);
            assert.equal(client.user, '');
            assert.equal(client.password, '');
        });

        it('keeps explicit values', () => {
            const client = new EspClient({
                ip: '10.0.0.2',
                port: 8080,
                timeout: 1000,
                user: 'admin',
                password: 'secret',
            });
            assert.equal(client.port, 8080);
            assert.equal(client.timeout, 1000);
            assert.equal(client.user, 'admin');
            assert.equal(client.password, 'secret');
        });
    });

    describe('_parseDebug', () => {
        it('parses the key/value lines of the /debug output', () => {
            const client = new EspClient({ ip: '127.0.0.1' });
            const info = client._parseDebug('Free heap: 123456\nUptime: 42\nFirmware: v0.9.4\n');
            assert.deepEqual(info, { 'Free heap': '123456', Uptime: '42', Firmware: 'v0.9.4' });
        });

        it('keeps colons inside the value', () => {
            const client = new EspClient({ ip: '127.0.0.1' });
            assert.deepEqual(client._parseDebug('Time: 12:34:56'), { Time: '12:34:56' });
        });

        it('ignores lines without a key', () => {
            const client = new EspClient({ ip: '127.0.0.1' });
            assert.deepEqual(client._parseDebug('no colon here\n: empty key\nKey: value'), { Key: 'value' });
        });

        it('handles empty input', () => {
            const client = new EspClient({ ip: '127.0.0.1' });
            assert.deepEqual(client._parseDebug(''), {});
        });
    });

    describe('error messages', () => {
        it('do not leak the query string (webhook token) of a timed out request', async () => {
            const http = require('node:http');
            const srv = http.createServer(() => {}); // never answers
            await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
            const client = new EspClient({ ip: '127.0.0.1', port: srv.address().port, timeout: 200 });
            try {
                await client.registerServer('10.0.0.1', 8095, 'SECRET-TOKEN');
                assert.fail('should time out');
            } catch (err) {
                assert.match(err.message, /timed out/);
                assert.equal(err.message.includes('SECRET-TOKEN'), false);
            } finally {
                srv.closeAllConnections();
                srv.close();
            }
        });
    });

    describe('ledConfig', () => {
        const http = require('node:http');

        /**
         * A device stub that answers /api/led-config.
         *
         * @param {number} status HTTP status
         * @param {string} body answer
         * @returns {Promise<{srv: import('node:http').Server, urls: string[]}>} server and requested URLs
         */
        async function device(status, body) {
            const urls = [];
            const srv = http.createServer((req, res) => {
                urls.push(req.url);
                res.writeHead(status, { 'Content-Type': 'application/json' });
                res.end(body);
            });
            await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
            return { srv, urls };
        }

        it('sends the fields as query and returns the device configuration', async () => {
            const { srv, urls } = await device(200, '{"ok":true,"readyColor":4,"off":true}');
            try {
                const client = new EspClient({ ip: '127.0.0.1', port: srv.address().port, timeout: 1000 });
                const res = await client.ledConfig('readyColor=4&off=1');
                assert.equal(res.ok, true);
                assert.equal(res.config.off, true);
                assert.deepEqual(urls, ['/api/led-config?readyColor=4&off=1']);
            } finally {
                srv.close();
            }
        });

        it('reports an older firmware (404) as not ok with the status', async () => {
            const { srv } = await device(404, 'Not found');
            try {
                const client = new EspClient({ ip: '127.0.0.1', port: srv.address().port, timeout: 1000 });
                const res = await client.ledConfig('off=1');
                assert.deepEqual(res, { ok: false, status: 404, config: null });
            } finally {
                srv.close();
            }
        });
    });

    describe('ping', () => {
        it('reports an unreachable device without throwing', async () => {
            const client = new EspClient({ ip: '127.0.0.1', port: 59999, timeout: 1000 });
            const result = await client.ping();
            assert.equal(result.reachable, false);
            assert.deepEqual(result.info, {});
        });
    });
});
