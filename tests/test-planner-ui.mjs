import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as protocol from '../static/planner-protocol.mjs';

class Element {
    constructor(tag = 'input') { this.tag = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.attributes = {}; this.hidden = false; this.disabled = false; this.storedValue = ''; this.textContent = ''; }
    get value() { return this.storedValue || (this.tag === 'select' ? this.children[0]?.value ?? '' : ''); }
    set value(value) { this.storedValue = value; }
    get lastElementChild() { return this.children.at(-1); }
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    add(child) { this.append(child); }
    replaceChildren(...children) { this.children = []; this.storedValue = ''; this.append(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    focus() { this.focused = true; }
    matches(selector) {
        if (selector.startsWith('[data-hymn-field=')) return this.dataset.hymnField === selector.match(/"(.*?)"/)[1];
        return this.tag === selector;
    }
    querySelectorAll(selector) { return this.children.flatMap(child => [...(selector.split(',').some(tag => child.matches(tag.trim())) ? [child] : []), ...child.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    addEventListener(type, callback) { (this.listeners[type] ??= []).push(callback); }
    dispatchEvent(event) {
        for (const callback of this.listeners[event.type] ?? []) callback(event);
        if (event.bubbles) this.parent?.dispatchEvent(event);
    }
}
const input = (element, value) => { element.value = value; element.dispatchEvent({ type: 'input', bubbles: true }); };
const click = element => element.dispatchEvent({ type: 'click', preventDefault() {} });
const findText = (root, tag, text) => root.querySelectorAll(tag).find(item => item.textContent === text);
const field = (row, name) => row.querySelector(`[data-hymn-field="${name}"]`);
const serviceKey = 'eucharist/2026-12-13/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
async function fixture() {
    const ids = ['hymnPlannerPanel', 'serviceDate', 'serviceType', 'hymnPlannerStatus', 'connectHymnPlanner', 'refreshHymnPlanner', 'disconnectHymnPlanner',
        'hymnPlannerService', 'loadPlannerHymns', 'savePlannerHymns', 'addPlannerHymn', 'plannerHymnRows', 'wizardHymns', 'hymnHistorySearch', 'hymnUsageHistory',
        ...Object.values(protocol.targetFields('eucharist')), ...Object.values(protocol.targetFields('evensong'))];
    const elements = Object.fromEntries(ids.map(id => [id, new Element(id === 'hymnPlannerService' ? 'select' : 'input')]));
    elements.hymnPlannerPanel.dataset = { plannerOrigin: 'https://liturgylite.beaudette.me' };
    elements.serviceDate.value = '2026-12-13'; elements.serviceType.value = 'eucharist';
    const sent = [], timers = new Map(); let timerId = 0, receive, confirm = true;
    const popup = { closed: false, postMessage(message, origin) { assert.equal(origin, 'https://liturgylite.beaudette.me'); sent.push(message); } };
    const strip = source => source.replace(/^import .*;\n/gm, '');
    const editor = (await readFile(new URL('../static/hymn-editor.mjs', import.meta.url), 'utf8')).replace('export function', 'function');
    const source = strip(await readFile(new URL('../static/planner-hymns.mjs', import.meta.url), 'utf8'));
    runInNewContext(editor + '\n' + source, { ...protocol, crypto, URL, Intl, Date,
        Option: function(text, value = text) { const option = new Element('option'); option.textContent = text; option.value = value; return option; },
        setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; }, clearTimeout(id) { timers.delete(id); },
        document: { querySelector: selector => elements[selector.slice(1)], getElementById: id => elements[id], createElement: tag => new Element(tag), addEventListener() {} },
        window: { open: () => popup, confirm: () => confirm, addEventListener(type, callback) { receive = callback; } },
    });
    const reply = data => receive({ source: popup, origin: 'https://liturgylite.beaudette.me', data: { version: 1, ...data } });
    const hymn = { reference: 'H 76', title: 'On Jordan’s bank', why: 'The Advent Gospel calls us to prepare.', source: 'https://hymnary.org/hymn/EH1982/76' };
    const context = { capabilities: { hymnEditor: 1 }, date: '2026-12-13', appointment: { name: 'Third Sunday of Advent', year: 'B' },
        history: [{ ...hymn, services: [{ date: '2026-12-06', title: 'Second Sunday of Advent', time: '10:30' }] }],
        allHistory: [{ ...hymn, services: [{ date: '2026-12-20', title: 'Fourth Sunday of Advent' }] }], usageByNumber: { 76: { date: '2026-12-06' } },
        services: [{ key: serviceKey, revision: 2, time: '10:30', hymns: Object.keys(protocol.targetFields('eucharist')).map(position => ({ position, title: '', reference: '' })) }],
        suggestions: Object.fromEntries(Object.keys(protocol.targetFields('eucharist')).map(position => [position, [hymn]])) };
    function connect() { click(elements.connectHymnPlanner); reply({ ...sent.at(-1), type: 'trinity-hymns:response', context }); }
    return { elements, sent, timers, reply, context, connect, confirm(value) { confirm = value; }, fire(delay) {
        const match = [...timers].find(([, timer]) => timer.delay === delay); assert.ok(match, `timer ${delay}`); timers.delete(match[0]); match[1].callback();
    } };
}

test('planner-style rows show rationale, choose a hymn into separate fields, and autosave existing services', async () => {
    const f = await fixture(); const e = f.elements; f.connect();
    assert.equal(e.plannerHymnRows.children.length, 5);
    let row = e.plannerHymnRows.children[0];
    assert.equal(field(row, 'position').value, 'Entrance');
    const why = findText(row, 'a', 'Why this hymn?'); click(why);
    assert.equal(why.attributes['aria-expanded'], 'true');
    click(findText(row, 'button', 'Use H 76'));
    assert.equal(field(row, 'title').value, 'On Jordan’s bank');
    assert.equal(field(row, 'reference').value, 'H 76');
    assert.equal(e.openingHymn.value, 'H 76 — On Jordan’s bank');
    f.fire(800);
    const save = f.sent.at(-1);
    assert.equal(save.type, 'trinity-hymns:replace'); assert.equal(save.revision, 2);
    assert.equal(save.hymns[0].reference, 'H 76');
    assert.equal(field(row, 'title').disabled, false);
    // Stale/synthetic suggestion clicks cannot mutate a pending save.
    click(findText(row, 'button', 'Use H 76'));
    f.reply({ ...save, type: 'trinity-hymns:saved', savedKey: serviceKey,
        context: { ...f.context, services: [{ ...f.context.services[0], revision: 3, hymns: save.hymns }] } });
    assert.match(e.hymnPlannerStatus.textContent, /Saved across devices/);
    assert.equal(e.savePlannerHymns.disabled, true);
    row = e.plannerHymnRows.children[0]; assert.equal(field(row, 'title').disabled, false);
    input(field(row, 'title'), 'Changed after save'); f.fire(800);
    assert.equal(f.sent.at(-1).revision, 3);
});

test('add/remove/custom rows and additional Communion hymns reach the complete save payload', async () => {
    const f = await fixture(); const e = f.elements; f.connect();
    click(e.addPlannerHymn);
    let row = e.plannerHymnRows.lastElementChild;
    input(field(row, 'position'), 'Communion #2'); input(field(row, 'title'), 'Additional hymn'); input(field(row, 'reference'), 'H 324');
    assert.equal(e.plannerHymnRows.children.length, 6);
    click(e.plannerHymnRows.children[0].querySelector('button'));
    assert.equal(e.plannerHymnRows.children.length, 5);
    click(e.savePlannerHymns);
    const save = f.sent.at(-1);
    assert.equal(save.hymns.at(-1).position, 'Communion #2');
    assert.equal(save.hymns.at(-1).reference, 'H 324');
    assert.equal(save.hymns.some(hymn => hymn.position === 'Entrance'), false);
    assert.deepEqual(JSON.parse(e.wizardHymns.value), JSON.parse(JSON.stringify(save.hymns)));
});

test('new services require an explicit save and use the created service identity afterward', async () => {
    const f = await fixture(); const e = f.elements;
    f.context.services = []; f.connect();
    input(field(e.plannerHymnRows.children[0], 'title'), 'New draft');
    assert.equal([...f.timers.values()].some(timer => timer.delay === 800), false);
    click(e.savePlannerHymns);
    const save = f.sent.at(-1); assert.equal(save.serviceKey, 'new');
    f.reply({ ...save, type: 'trinity-hymns:saved', savedKey: serviceKey, context: { ...f.context, services: [{ key: serviceKey, revision: 1, hymns: save.hymns }] } });
    assert.equal(e.hymnPlannerService.value, serviceKey);
    input(field(e.plannerHymnRows.children[0], 'title'), 'Later edit'); f.fire(800);
    assert.equal(f.sent.at(-1).serviceKey, serviceKey);
});

test('an unconfirmed save preserves rows and requires refresh/review before retrying', async () => {
    const f = await fixture(); const e = f.elements; f.connect();
    input(field(e.plannerHymnRows.children[0], 'title'), 'Do not lose this'); f.fire(800);
    const save = f.sent.at(-1); f.fire(15000);
    assert.equal(e.savePlannerHymns.disabled, true);
    assert.equal(field(e.plannerHymnRows.children[0], 'title').value, 'Do not lose this');
    assert.equal(e.serviceDate.disabled, false);
    click(e.refreshHymnPlanner);
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: f.context });
    assert.match(e.hymnPlannerStatus.textContent, /Review/);
    f.confirm(false); click(e.savePlannerHymns);
    assert.notEqual(f.sent.at(-1).type, 'trinity-hymns:replace');
    f.confirm(true); click(e.savePlannerHymns); assert.equal(f.sent.at(-1).type, 'trinity-hymns:replace');
    f.reply({ ...save, type: 'trinity-hymns:saved', context: f.context }); // stale acknowledgement
    assert.match(e.hymnPlannerStatus.textContent, /Saving/);
});

test('service loading respects unsaved rows and history matches the planner across all saved dates', async () => {
    const f = await fixture(); const e = f.elements; f.connect();
    assert.match(e.hymnUsageHistory.children[0].children[0].children[0].textContent, /Fourth Sunday/);
    input(e.hymnHistorySearch, 'H76'); assert.equal(e.hymnUsageHistory.children.length, 1);
    input(field(e.plannerHymnRows.children[0], 'title'), 'Local selection');
    f.confirm(false); click(e.loadPlannerHymns);
    assert.equal(field(e.plannerHymnRows.children[0], 'title').value, 'Local selection');
    click(e.disconnectHymnPlanner);
    assert.equal(e.hymnUsageHistory.children.length, 0);
    assert.equal(field(e.plannerHymnRows.children[0], 'title').value, 'Local selection');
    assert.equal(e.savePlannerHymns.disabled, true);
});

test('edits typed during a save keep their row/focus and are queued against the returned revision', async () => {
    const f = await fixture(); const e = f.elements; f.connect();
    const row = e.plannerHymnRows.children[0]; const title = field(row, 'title');
    title.focus(); input(title, 'First edit'); f.fire(800);
    const first = f.sent.at(-1);
    input(title, 'Latest edit while saving');
    assert.equal(first.hymns[0].title, 'First edit');
    f.reply({ ...first, type: 'trinity-hymns:saved', savedKey: serviceKey,
        context: { ...f.context, services: [{ ...f.context.services[0], revision: 3, hymns: first.hymns }] } });
    assert.equal(e.plannerHymnRows.children[0], row);
    assert.equal(title.focused, true);
    assert.equal(title.value, 'Latest edit while saving');
    assert.doesNotMatch(e.hymnPlannerStatus.textContent, /Saved across devices/);
    f.fire(800); const latest = f.sent.at(-1);
    assert.equal(latest.revision, 3); assert.equal(latest.hymns[0].title, 'Latest edit while saving');
});

test('switching between service types loads saved rows before editing and keeps Evensong separate', async () => {
    const f = await fixture(); const e = f.elements;
    f.context.services[0].hymns[0].title = 'Keep the saved entrance hymn'; f.connect();
    e.serviceType.value = 'evensong'; e.serviceType.dispatchEvent({ type: 'change' });
    assert.equal(e.plannerHymnRows.children.length, 2);
    input(field(e.plannerHymnRows.children[0], 'title'), 'Evensong only');
    assert.equal(e.savePlannerHymns.disabled, true);
    e.serviceType.value = 'special'; e.serviceType.dispatchEvent({ type: 'change' });
    assert.equal(field(e.plannerHymnRows.children[0], 'title').value, 'Keep the saved entrance hymn');
    input(field(e.plannerHymnRows.children[1], 'title'), 'A special-service sequence'); f.fire(800);
    assert.equal(f.sent.at(-1).hymns[0].title, 'Keep the saved entrance hymn');
    assert.equal(f.sent.at(-1).hymns.some(hymn => hymn.title === 'Evensong only'), false);
});

test('multiple services require an explicit choice before a row can be saved', async () => {
    const f = await fixture(); const e = f.elements;
    f.context.services.push({ key: 'eucharist/2026-12-13/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', revision: 1, time: '18:00', hymns: [] });
    f.connect(); input(field(e.plannerHymnRows.children[0], 'title'), 'Choose target first');
    assert.equal(e.hymnPlannerService.value, ''); assert.equal(e.savePlannerHymns.disabled, true);
    assert.equal([...f.timers.values()].some(timer => timer.delay === 800), false);
});

test('switching types restores the dirty draft and its specific saved service', async () => {
    const f = await fixture(); const e = f.elements;
    const second = 'eucharist/2026-12-13/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    f.context.services.push({ key: second, revision: 5, time: '18:00', hymns: f.context.services[0].hymns });
    f.connect();
    e.hymnPlannerService.value = serviceKey;
    e.hymnPlannerService.dispatchEvent({ type: 'change' });
    input(field(e.plannerHymnRows.children[0], 'title'), 'Unsaved Eucharist entrance');

    e.serviceType.value = 'special';
    e.serviceType.dispatchEvent({ type: 'change' });
    e.hymnPlannerService.value = second;
    e.hymnPlannerService.dispatchEvent({ type: 'change' });
    input(field(e.plannerHymnRows.children[0], 'title'), 'Unsaved special service entrance');

    e.serviceType.value = 'eucharist';
    e.serviceType.dispatchEvent({ type: 'change' });
    assert.equal(e.hymnPlannerService.value, serviceKey);
    assert.equal(field(e.plannerHymnRows.children[0], 'title').value, 'Unsaved Eucharist entrance');
    input(field(e.plannerHymnRows.children[1], 'title'), 'Continue Eucharist edits');
    f.fire(800);
    assert.equal(f.sent.at(-1).serviceKey, serviceKey);
    assert.equal(f.sent.at(-1).revision, 2);
    assert.equal(f.sent.at(-1).hymns[0].title, 'Unsaved Eucharist entrance');
});
