'use strict';

/**
 * LED ring configuration and night mode (firmware >= v0.9.5, `/api/led-config`).
 *
 * The firmware keeps the colors of the states ready, scan, match and no match in its own settings
 * and uses them after every touch, so the adapter changes the ring lastingly only through that
 * configuration: the colors (when the admin says "set by the adapter") and the flag `off`, which
 * keeps the ring dark (night mode or control.ledOff).
 */

/** Color codes of the R503 ring: 1 red, 2 blue, 3 purple, 4 green, 5 yellow, 6 cyan, 7 white. */
const COLOR_MIN = 1;
const COLOR_MAX = 7;

/**
 * Minutes after midnight of a time "HH:MM".
 *
 * @param {unknown} value e.g. "22:00" or "6:30"
 * @returns {number|null} 0..1439, or null when it is no valid time
 */
function parseTime(value) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(value ?? ''));
    if (!m) {
        return null;
    }
    const h = Number(m[1]);
    const min = Number(m[2]);
    return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/**
 * Whether a time lies in the night window [from, to), also across midnight. An equal start and
 * end, or an invalid time, is no window.
 *
 * @param {Date} now the time (host local time)
 * @param {unknown} from start "HH:MM"
 * @param {unknown} to end "HH:MM"
 * @returns {boolean} true in the window
 */
function isNight(now, from, to) {
    const start = parseTime(from);
    const end = parseTime(to);
    if (start === null || end === null || start === end) {
        return false;
    }
    const t = now.getHours() * 60 + now.getMinutes();
    return start < end ? t >= start && t < end : t >= start || t < end;
}

/**
 * Milliseconds until the next start or end of the night window (at least one second), for the
 * timer that switches the ring.
 *
 * @param {Date} now the time (host local time)
 * @param {unknown} from start "HH:MM"
 * @param {unknown} to end "HH:MM"
 * @returns {number|null} ms, or null when there is no valid window
 */
function msUntilNextSwitch(now, from, to) {
    const start = parseTime(from);
    const end = parseTime(to);
    if (start === null || end === null || start === end) {
        return null;
    }
    let best = Infinity;
    for (const minutes of [start, end]) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minutes, 0, 0);
        if (at.getTime() <= now.getTime()) {
            at.setDate(at.getDate() + 1);
        }
        best = Math.min(best, at.getTime() - now.getTime());
    }
    return Math.max(1000, best);
}

/**
 * A color of the admin as a ring code, or the default.
 *
 * @param {unknown} value configured value
 * @param {number} def default code
 * @returns {number} 1..7
 */
function colorCode(value, def) {
    const n = Number(value);
    return Number.isInteger(n) && n >= COLOR_MIN && n <= COLOR_MAX ? n : def;
}

/**
 * The colors to send when the admin sets them ("set by the adapter"), or null when the device
 * keeps its own settings.
 *
 * @param {Record<string, unknown>} config adapter config
 * @returns {{readyColor: number, readyMode: number, scanColor: number, matchColor: number, noMatchColor: number}|null} colors
 */
function configuredColors(config) {
    if (config.ledSource !== 'adapter') {
        return null;
    }
    const mode = Number(config.ledReadyMode);
    return {
        readyColor: colorCode(config.ledReadyColor, 2),
        readyMode: Number.isInteger(mode) && mode >= 0 && mode <= 3 ? mode : 2,
        scanColor: colorCode(config.ledScanColor, 1),
        matchColor: colorCode(config.ledMatchColor, 3),
        noMatchColor: colorCode(config.ledNoMatchColor, 1),
    };
}

/**
 * Whether the ring should be dark now: in the night window (when switched on), otherwise as
 * control.ledOff says.
 *
 * @param {Record<string, unknown>} config adapter config
 * @param {boolean} manualOff value of control.ledOff
 * @param {Date} now the time (host local time)
 * @returns {boolean} true = dark
 */
function wantedOff(config, manualOff, now) {
    if (config.ledNightEnabled === true && isNight(now, config.ledNightFrom, config.ledNightTo)) {
        return true;
    }
    return manualOff === true;
}

/**
 * Whether the admin uses the LED features of firmware v0.9.5 at all.
 *
 * @param {Record<string, unknown>} config adapter config
 * @returns {boolean} true when the colors or the night mode are set in the adapter
 */
function usesLedConfig(config) {
    return config.ledSource === 'adapter' || config.ledNightEnabled === true;
}

/**
 * Query string of `/api/led-config`.
 *
 * @param {{readyColor?: number, readyMode?: number, scanColor?: number, matchColor?: number, noMatchColor?: number, off?: boolean}} fields the fields to set
 * @returns {string} e.g. `readyColor=2&off=1`
 */
function ledConfigQuery(fields) {
    const parts = [];
    for (const key of ['readyColor', 'readyMode', 'scanColor', 'matchColor', 'noMatchColor']) {
        if (Number.isInteger(fields[key])) {
            parts.push(`${key}=${fields[key]}`);
        }
    }
    if (typeof fields.off === 'boolean') {
        parts.push(`off=${fields.off ? 1 : 0}`);
    }
    return parts.join('&');
}

module.exports = {
    parseTime,
    isNight,
    msUntilNextSwitch,
    configuredColors,
    wantedOff,
    usesLedConfig,
    ledConfigQuery,
};
