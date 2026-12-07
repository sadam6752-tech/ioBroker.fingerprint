'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ADMIN = path.join(__dirname, '..', 'admin');
const config = JSON.parse(fs.readFileSync(path.join(ADMIN, 'jsonConfig.json'), 'utf8'));

/** The item of a field anywhere in the jsonConfig tree */
function findField(node, name) {
    if (!node || typeof node !== 'object') {
        return null;
    }
    if (node.items && typeof node.items === 'object' && node.items[name]) {
        return node.items[name];
    }
    for (const value of Object.values(node)) {
        const found = findField(value, name);
        if (found) {
            return found;
        }
    }
    return null;
}

describe('admin => webhook token field (issue 19)', () => {
    const field = findField(config, 'webhookToken');
    // the admin evaluates the validator with the form data as `data`
    const valid = token => new Function('data', `return ${field.validator};`)({ webhookToken: token });

    it('can be edited and cleared', () => {
        assert.ok(field);
        assert.notEqual(field.readOnly, true);
        assert.equal(field.validatorNoSaveOnError, true);
    });

    it('accepts an empty field (new random token) and 16 characters or more', () => {
        assert.equal(valid(''), true);
        assert.equal(valid('   '), true);
        assert.equal(valid(undefined), true);
        assert.equal(valid('a'.repeat(16)), true);
        assert.equal(valid('0123456789abcdef0123456789abcdef0123456789abcdef'), true);
    });

    it('refuses a short own token', () => {
        assert.equal(valid('abc'), false);
        assert.equal(valid(' 123456789012345 '), false);
    });

    it('has the help and the error text in all eleven languages', () => {
        for (const file of fs.readdirSync(path.join(ADMIN, 'i18n'))) {
            const texts = JSON.parse(fs.readFileSync(path.join(ADMIN, 'i18n', file), 'utf8'));
            assert.ok(texts[field.help], `${file}: help`);
            assert.ok(texts[field.validatorErrorText], `${file}: error text`);
        }
    });
});
