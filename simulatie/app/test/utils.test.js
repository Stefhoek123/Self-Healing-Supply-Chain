'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatteerCent } = require('@acme-demo/utils');

test('prijs wordt goed getoond (@acme-demo/utils)', () => assert.equal(formatteerCent(1874), 'EUR 18.74'));
