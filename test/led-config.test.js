'use strict';

const assert = require('node:assert/strict');
const {
    parseTime,
    isNight,
    msUntilNextSwitch,
    configuredColors,
    wantedOff,
    usesLedConfig,
    ledConfigQuery,
} = require('../lib/led-config');

/** A local time on 9 December 2026. */
const at = (h, m) => new Date(2026, 11, 9, h, m, 0, 0);

describe('LED ring configuration and night mode', () => {
    it('parses HH:MM and refuses anything else', () => {
        assert.equal(parseTime('22:00'), 22 * 60);
        assert.equal(parseTime('6:30'), 6 * 60 + 30);
        assert.equal(parseTime(' 00:00 '), 0);
        for (const bad of ['24:00', '12:60', '1200', '', null, undefined, 'abc']) {
            assert.equal(parseTime(bad), null, String(bad));
        }
    });

    it('knows the night across midnight', () => {
        assert.equal(isNight(at(22, 0), '22:00', '06:00'), true);
        assert.equal(isNight(at(3, 15), '22:00', '06:00'), true);
        assert.equal(isNight(at(5, 59), '22:00', '06:00'), true);
        assert.equal(isNight(at(6, 0), '22:00', '06:00'), false);
        assert.equal(isNight(at(21, 59), '22:00', '06:00'), false);
    });

    it('knows a window within one day', () => {
        assert.equal(isNight(at(13, 0), '12:00', '14:00'), true);
        assert.equal(isNight(at(14, 0), '12:00', '14:00'), false);
    });

    it('has no window for equal or invalid times', () => {
        assert.equal(isNight(at(3, 0), '22:00', '22:00'), false);
        assert.equal(isNight(at(3, 0), '22:00', 'x'), false);
        assert.equal(msUntilNextSwitch(at(3, 0), '22:00', '22:00'), null);
        assert.equal(msUntilNextSwitch(at(3, 0), '', '06:00'), null);
    });

    it('waits for the next start or end of the window', () => {
        assert.equal(msUntilNextSwitch(at(21, 0), '22:00', '06:00'), 60 * 60 * 1000);
        assert.equal(msUntilNextSwitch(at(23, 0), '22:00', '06:00'), 7 * 60 * 60 * 1000);
        assert.equal(msUntilNextSwitch(at(6, 0), '22:00', '06:00'), 16 * 60 * 60 * 1000);
    });

    it('sends colors only when the adapter sets them, with defaults for bad values', () => {
        assert.equal(configuredColors({ ledSource: 'device', ledReadyColor: 4 }), null);
        assert.equal(configuredColors({}), null);
        assert.deepEqual(
            configuredColors({
                ledSource: 'adapter',
                ledReadyColor: 4,
                ledReadyMode: 1,
                ledScanColor: 5,
                ledMatchColor: 6,
                ledNoMatchColor: 7,
            }),
            { readyColor: 4, readyMode: 1, scanColor: 5, matchColor: 6, noMatchColor: 7 },
        );
        assert.deepEqual(configuredColors({ ledSource: 'adapter', ledReadyColor: 0, ledReadyMode: 9 }), {
            readyColor: 2,
            readyMode: 2,
            scanColor: 1,
            matchColor: 3,
            noMatchColor: 1,
        });
    });

    it('keeps the ring dark in the night window, otherwise as control.ledOff says', () => {
        const night = { ledNightEnabled: true, ledNightFrom: '22:00', ledNightTo: '06:00' };
        assert.equal(wantedOff(night, false, at(23, 0)), true);
        assert.equal(wantedOff(night, false, at(12, 0)), false);
        assert.equal(wantedOff(night, true, at(12, 0)), true);
        assert.equal(wantedOff({ ...night, ledNightEnabled: false }, false, at(23, 0)), false);
        assert.equal(wantedOff({}, true, at(23, 0)), true);
    });

    it('uses the LED configuration only when colors or the night mode are set', () => {
        assert.equal(usesLedConfig({}), false);
        assert.equal(usesLedConfig({ ledSource: 'device', ledNightEnabled: false }), false);
        assert.equal(usesLedConfig({ ledSource: 'adapter' }), true);
        assert.equal(usesLedConfig({ ledNightEnabled: true }), true);
    });

    it('builds the query of /api/led-config from the given fields only', () => {
        assert.equal(ledConfigQuery({ off: true }), 'off=1');
        assert.equal(ledConfigQuery({ off: false }), 'off=0');
        assert.equal(
            ledConfigQuery({ readyColor: 2, readyMode: 2, scanColor: 1, matchColor: 3, noMatchColor: 1, off: false }),
            'readyColor=2&readyMode=2&scanColor=1&matchColor=3&noMatchColor=1&off=0',
        );
        assert.equal(ledConfigQuery({}), '');
    });
});
