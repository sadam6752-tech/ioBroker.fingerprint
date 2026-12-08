'use strict';

const assert = require('node:assert/strict');
const {
    STANDARD_COMMANDS,
    backupTime,
    backupKind,
    getBackupsAnswer,
    startBackupAnswer,
    answerWhenDoneOrPending,
    unknownCommandAnswer,
} = require('../lib/standard-commands');
const { COMMANDS } = require('../lib/agent-help');

/** Timers for the tests: run the pending timer only when the test says so. */
function fakeTimers() {
    const timers = new Set();
    return {
        set: fn => {
            const t = { fn };
            timers.add(t);
            return t;
        },
        clear: t => timers.delete(t),
        fire: () => [...timers].forEach(t => t.fn()),
        count: () => timers.size,
    };
}

describe('shared command catalog (family device)', () => {
    it('declares exactly the catalog commands that help marks', () => {
        assert.deepEqual(
            COMMANDS.filter(c => c.standard).map(c => c.command),
            STANDARD_COMMANDS,
        );
    });

    it('reads time and kind from the backup name', () => {
        assert.equal(backupTime('fingerprint-auto-2026-10-16T08-00-00.json'), Date.UTC(2026, 9, 16, 8, 0, 0));
        assert.equal(backupTime('notes.txt'), 0);
        assert.equal(backupKind('fingerprint-auto-2026-10-16T08-00-00.json'), 'auto');
        assert.equal(backupKind('fingerprint-prerestore-2026-10-16T08-00-00.json'), 'prerestore');
        assert.equal(backupKind('fingerprint-backup-2026-10-16T08-00-00.json'), 'manual');
    });

    it('device.getBackups answers {backups: [{name, ts, size, storage}]} in the given order', () => {
        const answer = getBackupsAnswer(
            [
                { name: 'fingerprint-backup-2026-12-08T10-00-00.json', size: 1234 },
                { name: 'other.json', size: 1 },
                { name: 'fingerprint-auto-2026-12-07T08-00-00.json', size: 99 },
            ],
            'fingerprint.0.storage',
        );
        assert.equal(answer.error, undefined);
        assert.deepEqual(answer.backups, [
            {
                name: 'fingerprint-backup-2026-12-08T10-00-00.json',
                ts: Date.UTC(2026, 11, 8, 10, 0, 0),
                size: 1234,
                storage: 'local',
                kind: 'manual',
                file: 'fingerprint.0.storage/backups/fingerprint-backup-2026-12-08T10-00-00.json',
            },
            {
                name: 'fingerprint-auto-2026-12-07T08-00-00.json',
                ts: Date.UTC(2026, 11, 7, 8, 0, 0),
                size: 99,
                storage: 'local',
                kind: 'auto',
                file: 'fingerprint.0.storage/backups/fingerprint-auto-2026-12-07T08-00-00.json',
            },
        ]);
    });

    it('device.getBackups answers an empty list, not an error, when there is no backup', () => {
        assert.deepEqual(getBackupsAnswer([], 'fingerprint.0.storage'), { backups: [] });
    });

    it('device.startBackup answers success without an error key', () => {
        const answer = startBackupAnswer({
            ok: true,
            message: 'Backup saved: 3 finger(s)',
            file: 'fingerprint-backup-2026-12-08T10-00-00.json',
            count: 3,
        });
        assert.equal('error' in answer, false);
        assert.deepEqual(answer, {
            ok: true,
            result: 'Backup saved: 3 finger(s)',
            name: 'fingerprint-backup-2026-12-08T10-00-00.json',
            ts: Date.UTC(2026, 11, 8, 10, 0, 0),
            count: 3,
        });
    });

    it('device.startBackup answers a failure as {error, reason}', () => {
        assert.deepEqual(
            startBackupAnswer({ ok: false, message: 'Device IP not configured', reason: 'NOT_CONNECTED' }),
            {
                error: 'Device IP not configured',
                reason: 'NOT_CONNECTED',
            },
        );
        assert.deepEqual(startBackupAnswer({ ok: false, message: 'disk full' }), {
            error: 'disk full',
            reason: 'FAILED',
        });
    });

    it('answers the outcome when the backup ends in time and clears the timer', async () => {
        const timers = fakeTimers();
        const answer = await answerWhenDoneOrPending(
            Promise.resolve({
                ok: true,
                message: 'Backup saved',
                file: 'fingerprint-backup-2026-12-08T10-00-00.json',
                count: 1,
            }),
            timers.set,
            timers.clear,
        );
        assert.equal(answer.ok, true);
        assert.equal(answer.pending, undefined);
        assert.equal(answer.count, 1);
        assert.equal(timers.count(), 0);
    });

    it('answers {ok: true, pending: true} when the backup takes longer', async () => {
        const timers = fakeTimers();
        let finish;
        const running = new Promise(resolve => (finish = resolve));
        const answered = answerWhenDoneOrPending(running, timers.set, timers.clear);
        timers.fire();
        const answer = await answered;
        assert.equal(answer.ok, true);
        assert.equal(answer.pending, true);
        assert.equal('error' in answer, false);
        finish({ ok: true, message: 'late' }); // the late outcome changes nothing
        assert.deepEqual(await answered, answer);
    });

    it('answers a rejected backup as {error, reason}, never as an Error object', async () => {
        const timers = fakeTimers();
        const answer = await answerWhenDoneOrPending(Promise.reject(new Error('boom')), timers.set, timers.clear);
        assert.deepEqual(answer, { error: 'Backup failed: boom', reason: 'FAILED' });
    });

    it('answers an unknown command with NOT_SUPPORTED', () => {
        const answer = unknownCommandAnswer('device.identify');
        assert.equal(answer.reason, 'NOT_SUPPORTED');
        assert.match(answer.error, /device\.identify/);
    });
});
