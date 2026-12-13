import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const page = await readFile(new URL('../templates/calendar.html', import.meta.url), 'utf8');
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

test('Today replaces a previously selected wizard date with the local calendar date', () => {
    const today = new Date(2026, 11, 13, 22, 30);
    const wizardLink = {};
    const selectedDate = {};
    const dayButton = { classList: { add() {}, remove() {} } };
    const requests = [];
    const functions = runInNewContext(script + `
        loadReadingsForDate = date => requests.push(date);
        loadCalendar = () => {};
        ({ selectDate, goToToday });
    `, {
        Date: class extends Date {
            constructor(...args) { super(...(args.length ? args : [today.getTime()])); }
        },
        URLSearchParams,
        document: {
            addEventListener() {},
            getElementById: id => ({ serviceWizardLink: wizardLink, selectedDate })[id],
            querySelectorAll: () => [dayButton],
        },
        window: { addEventListener() {} },
        requests,
    });
    functions.selectDate('2026-12-20', dayButton);
    assert.equal(wizardLink.href, '/wizard?date=2026-12-20');
    functions.goToToday();
    assert.equal(wizardLink.href, '/wizard?date=2026-12-13');
    assert.match(selectedDate.textContent, /December 13, 2026/);
    assert.deepEqual(requests, ['2026-12-20', '2026-12-13']);
});
