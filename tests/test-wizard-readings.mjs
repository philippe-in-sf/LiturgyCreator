import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const page = await readFile(new URL('../templates/wizard.html', import.meta.url), 'utf8');
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

function wizard(serviceType = 'eucharist') {
    return runInNewContext(script + '\n({ upcomingSunday, readingsUrl });', {
        document: { addEventListener() {}, getElementById: () => ({ value: serviceType }) },
    });
}

test('the default uses the local Sunday even late at night and on Sunday itself', () => {
    const { upcomingSunday } = wizard();
    assert.equal(upcomingSunday(new Date(2026, 11, 12, 22, 14)), '2026-12-13');
    assert.equal(upcomingSunday(new Date(2026, 11, 13, 22, 14)), '2026-12-13');
    assert.equal(upcomingSunday(new Date(2026, 11, 14, 8)), '2026-12-20');
});

test('readings use the selected date and service type', () => {
    assert.equal(wizard().readingsUrl('2026-12-13'), '/api/readings/2026-12-13?service_type=eucharist');
    assert.equal(wizard('evensong').readingsUrl('2026-12-13'), '/api/readings/2026-12-13?service_type=evensong');
});
