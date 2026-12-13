import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trustedPlannerMessage, currentResponse, targetFields, hymnText, parseHymnText } from '../static/planner-protocol.mjs';

test('planner messages require both the exact origin and the connected window', () => {
    const popup = {};
    const origin = 'https://liturgy.trinity-connector.org';
    const event = { source: popup, origin, data: { type: 'trinity-hymns:response', version: 1 } };
    assert.equal(trustedPlannerMessage(event, popup, origin), true);
    assert.equal(trustedPlannerMessage({ ...event, origin: 'https://evil.example' }, popup, origin), false);
    assert.equal(trustedPlannerMessage({ ...event, source: {} }, popup, origin), false);
    assert.equal(trustedPlannerMessage({ ...event, data: { ...event.data, version: 2 } }, popup, origin), false);
    assert.equal(trustedPlannerMessage(event, null, origin), false);
});

test('typed hymn choices retain a number and title, including explicitly cleared fields', () => {
    assert.deepEqual(parseHymnText('H 76 — On Jordan’s bank'), { reference: 'H 76', title: 'On Jordan’s bank' });
    assert.deepEqual(parseHymnText('Hymn 321 - My God, thy table'), { reference: 'H 321', title: 'My God, thy table' });
    assert.deepEqual(parseHymnText('A hymn with no number'), { reference: '', title: 'A hymn with no number' });
    assert.deepEqual(parseHymnText(''), { reference: '', title: '' });
});

test('late replies from a previous date or request cannot replace current hymn data', () => {
    const message = { id: 'current', date: '2026-12-13', context: { date: '2026-12-13' } };
    assert.equal(currentResponse(message, 'current', '2026-12-13'), true);
    assert.equal(currentResponse(message, 'previous', '2026-12-13'), false);
    assert.equal(currentResponse(message, 'current', '2026-12-20'), false);
    assert.equal(currentResponse({ ...message, context: { date: '2026-12-06' } }, 'current', '2026-12-13'), false);
});

test('hymns map to the correct editable field and Communion stays distinct from the motet', () => {
    assert.equal(targetFields('eucharist').Communion, 'communionHymn');
    assert.equal(targetFields('eucharist').Entrance, 'openingHymn');
    assert.equal(targetFields('evensong').Entrance, 'evensongOpeningHymn');
    assert.equal(targetFields('evensong').Closing, 'evensongClosingHymn');
    assert.deepEqual(targetFields('concert'), {});
    assert.equal(hymnText({ reference: ' H 76 ', title: ' On Jordan’s bank ' }), 'H 76 — On Jordan’s bank');
    assert.equal(hymnText({ reference: '', title: 'A hymn without a number' }), 'A hymn without a number');
});
