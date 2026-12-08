'use strict';

/**
 * Commands of the shared command catalog of ioBroker.assistant (HELP.md, family `device`) on top of
 * the adapter's own commands. They are aliases: `device.startBackup` runs `backupFingerprints`,
 * `device.getBackups` lists like `listBackups`, but both answer in the catalog's shape. The old
 * commands and their answers stay as they are.
 */

const { BACKUP_DIR, isBackupName } = require('./backup-store');

/** The catalog commands this adapter answers (`help` marks them with `standard`). */
const STANDARD_COMMANDS = ['device.startBackup', 'device.getBackups'];

/** After this time `device.startBackup` answers `{ok: true, pending: true}` and the backup goes on. */
const PENDING_AFTER_MS = 15000;

/**
 * Time of a backup from its file name (the name carries the UTC time).
 *
 * @param {string} name backup file name, e.g. `fingerprint-auto-2026-10-16T08-00-00.json`
 * @returns {number} ms since 1970, or 0 for a name that is not a backup of this adapter
 */
function backupTime(name) {
    if (!isBackupName(name)) {
        return 0;
    }
    const m = name.match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.json$/);
    const ts = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
    return Number.isFinite(ts) ? ts : 0;
}

/**
 * Kind of a backup from its file name.
 *
 * @param {string} name backup file name
 * @returns {'manual'|'auto'|'prerestore'} made by hand, automatic or the safety copy before a restore
 */
function backupKind(name) {
    if (name.startsWith('fingerprint-auto-')) {
        return 'auto';
    }
    if (name.startsWith('fingerprint-prerestore-')) {
        return 'prerestore';
    }
    return 'manual';
}

/**
 * The answer of `device.getBackups`: `{backups: [{name, ts, size, storage}]}`, newest first.
 *
 * @param {Array<{name: string, size: number}>} local the backups in the storage folder, newest first
 * @param {string} storageId mount point of the instance, e.g. `fingerprint.0.storage`
 * @returns {{backups: Array<{name: string, ts: number, size: number, storage: string, kind: string, file: string}>}} answer
 */
function getBackupsAnswer(local, storageId) {
    return {
        backups: local
            .filter(b => isBackupName(b.name))
            .map(b => ({
                name: b.name,
                ts: backupTime(b.name),
                size: Number(b.size) || 0,
                storage: 'local',
                kind: backupKind(b.name),
                file: `${storageId}/${BACKUP_DIR}/${b.name}`,
            })),
    };
}

/**
 * The answer of `device.startBackup` for the outcome of a backup: success without `error`,
 * a failure as `{error, reason}`.
 *
 * @param {{ok: boolean, message: string, reason?: string, file?: string, count?: number}} outcome outcome
 * @returns {Record<string, unknown>} answer
 */
function startBackupAnswer(outcome) {
    if (!outcome.ok) {
        return { error: outcome.message, reason: outcome.reason || 'FAILED' };
    }
    return {
        ok: true,
        result: outcome.message,
        ...(outcome.file ? { name: outcome.file, ts: backupTime(outcome.file) } : {}),
        ...(Number.isFinite(outcome.count) ? { count: outcome.count } : {}),
    };
}

/**
 * Wait for a running backup at most `pendingAfterMs`: its answer when it ends in time, otherwise
 * `{ok: true, pending: true}` (the backup goes on and reports to the log and info.lastResult).
 *
 * @param {Promise<{ok: boolean, message: string, reason?: string, file?: string, count?: number}>} running the backup
 * @param {(fn: () => void, ms: number) => unknown} setTimer the adapter's setTimeout
 * @param {(timer: unknown) => void} clearTimer the adapter's clearTimeout
 * @param {number} [pendingAfterMs] when to answer `pending`
 * @returns {Promise<Record<string, unknown>>} the answer for the caller
 */
function answerWhenDoneOrPending(running, setTimer, clearTimer, pendingAfterMs = PENDING_AFTER_MS) {
    return new Promise(resolve => {
        let answered = false;
        const timer = setTimer(() => {
            if (!answered) {
                answered = true;
                resolve({ ok: true, pending: true, result: 'The backup is still running; see info.lastResult' });
            }
        }, pendingAfterMs);
        running.then(
            outcome => {
                clearTimer(timer);
                if (!answered) {
                    answered = true;
                    resolve(startBackupAnswer(outcome));
                }
            },
            err => {
                clearTimer(timer);
                if (!answered) {
                    answered = true;
                    resolve({ error: `Backup failed: ${err && err.message}`, reason: 'FAILED' });
                }
            },
        );
    });
}

/**
 * The answer to a command the adapter does not know (every message with a callback gets one).
 *
 * @param {string} command the command
 * @returns {{error: string, reason: string}} answer
 */
function unknownCommandAnswer(command) {
    return { error: `Unknown command "${command}"; ask "help" for the commands`, reason: 'NOT_SUPPORTED' };
}

module.exports = {
    STANDARD_COMMANDS,
    PENDING_AFTER_MS,
    backupTime,
    backupKind,
    getBackupsAnswer,
    startBackupAnswer,
    answerWhenDoneOrPending,
    unknownCommandAnswer,
};
