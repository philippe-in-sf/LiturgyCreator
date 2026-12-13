import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import * as protocol from '../static/planner-protocol.mjs';

class Element {
    constructor(tag = 'input') { this.tag = tag; this.children = []; this.listeners = {}; this.hidden = false; this.disabled = false; this.storedValue = ''; this.textContent = ''; }
    get value() { return this.storedValue || (this.tag === 'select' ? this.children[0]?.value ?? '' : ''); }
    set value(value) { this.storedValue = value; }
    append(...children) {
        for (const child of children) {
            if (child.parentElement) {
                child.parentElement.children = child.parentElement.children.filter(item => item !== child);
            }
            child.parentElement = this;
            this.children.push(child);
        }
    }
    setAttribute(name, value) { this[name] = value; }
    focus() {}
    replaceChildren(...children) { this.children = children; this.storedValue = ''; }
    querySelectorAll(tag) { return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]); }
    addEventListener(type, callback) { (this.listeners[type] ??= []).push(callback); }
    dispatchEvent(event) { for (const callback of this.listeners[event.type] ?? []) callback(event); }
}
async function fixture() {
    const elements = Object.fromEntries(['hymnPlannerPanel', 'serviceDate', 'serviceType', 'hymnPlannerStatus', 'connectHymnPlanner',
        'refreshHymnPlanner', 'disconnectHymnPlanner', 'hymnPlannerService', 'loadPlannerHymns', 'savePlannerHymns',
        'importedPlannerService', 'importedPlannerFields', 'preludeTitle', 'anthemTitle', 'postludeTitle',
        'hymnPlannerServiceActions', 'hymnPicker', 'hymnPickerStatus', 'hymnPickerResults', 'hymnHistorySearch', 'hymnSuggestions', 'hymnUsageHistory',
        ...Object.values(protocol.targetFields('eucharist')),
        ...Object.values(protocol.targetFields('evensong'))].map(id => [id, new Element(id === 'hymnPlannerService' ? 'select' : 'input')]));
    for (const type of ['eucharist', 'evensong']) {
        for (const id of Object.values(protocol.targetFields(type))) new Element('div').append(elements[id]);
    }
    elements.hymnPlannerPanel.dataset = { plannerOrigin: 'https://liturgy.trinity-connector.org' };
    elements.serviceDate.value = '2026-12-13'; elements.serviceType.value = 'eucharist';
    const sent = []; const timers = new Map(); let timerId = 0; let receive;
    const popup = { closed: false, postMessage(message, origin) { assert.equal(origin, 'https://liturgy.trinity-connector.org'); sent.push(message); } };
    const source = (await readFile(new URL('../static/planner-hymns.mjs', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
    runInNewContext(source, { ...protocol, crypto, Event, URL, Intl, Date,
        setTimeout(callback) { timers.set(++timerId, callback); return timerId; }, clearTimeout(id) { timers.delete(id); },
        document: { querySelector: selector => elements[selector.slice(1)], getElementById: id => elements[id], createElement: tag => new Element(tag), addEventListener() {} },
        window: { open: () => popup, confirm: () => true, addEventListener(type, callback) { receive = callback; } },
    });
    const click = id => elements[id].dispatchEvent({ type: 'click' });
    const reply = data => receive({ source: popup, origin: 'https://liturgy.trinity-connector.org', data: { version: 1, ...data } });
    const context = { date: '2026-12-13', appointment: { name: 'Third Sunday of Advent' }, history: [], services: [],
        suggestions: { Entrance: [{ reference: 'H 76', title: 'On Jordan’s bank' }] } };
    return { elements, sent, timers, click, reply, context };
}

test('wizard connects, chooses a hymn, saves only changed fields and locks editing during save', async () => {
    const f = await fixture(); const e = f.elements;
    f.click('connectHymnPlanner');
    const openPicker = e.openingHymn.parentElement.querySelectorAll('button')[0];
    openPicker.dispatchEvent({ type: 'click' });
    assert.equal(e.hymnPicker.parentElement, e.openingHymn.parentElement);
    const request = f.sent.at(-1);
    f.reply({ type: 'trinity-hymns:response', id: 'stale', date: request.date, context: f.context });
    assert.equal(e.hymnSuggestions.children.length, 0);
    f.reply({ ...request, type: 'trinity-hymns:response', context: f.context });
    assert.equal(e.hymnPlannerService.value, 'new');
    const useButton = e.hymnSuggestions.children[0].children.find(item => item.tag === 'button');
    useButton.dispatchEvent({ type: 'click' });
    assert.equal(e.openingHymn.value, 'H 76 — On Jordan’s bank');
    assert.equal(e.savePlannerHymns.disabled, false);
    f.click('savePlannerHymns');
    const save = f.sent.at(-1);
    assert.equal(save.type, 'trinity-hymns:save');
    assert.equal(save.serviceKey, 'new');
    assert.equal(JSON.stringify(save.changes), JSON.stringify([{ position: 'Entrance', reference: 'H 76', title: 'On Jordan’s bank' }]));
    assert.equal(e.serviceDate.disabled, true);
    assert.equal(e.openingHymn.disabled, true);
    const key = 'eucharist/2026-12-13/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    f.reply({ ...save, type: 'trinity-hymns:saved', savedKey: key, context: { ...f.context, services: [{ key, revision: 1, hymns: save.changes }] } });
    assert.equal(e.hymnPlannerService.value, key);
    assert.equal(e.savePlannerHymns.disabled, true);
    assert.equal(e.serviceDate.disabled, false);
    assert.match(e.hymnPlannerStatus.textContent, /saved/);
    e.openingHymn.value = 'An unsaved edit'; e.openingHymn.dispatchEvent({ type: 'input' });
    f.click('loadPlannerHymns');
    const load = f.sent.at(-1);
    assert.equal(load.type, 'trinity-hymns:load-service');
    const plan = { hymns: save.changes, prelude: { title: 'Prelude', composer: 'Bach' },
        anthem: { title: 'Anthem' }, postlude: { title: 'Postlude' }, notes: 'Private service notes' };
    f.reply({ ...load, type: 'trinity-hymns:service', serviceKey: 'different-service', plan });
    assert.equal(e.openingHymn.value, 'An unsaved edit');
    f.reply({ ...load, type: 'trinity-hymns:service', revision: 1, plan });
    assert.equal(e.preludeTitle.value, 'Prelude — Bach');
    assert.equal(e.anthemTitle.value, 'Anthem');
    assert.equal(e.postludeTitle.value, 'Postlude');
    assert.match(e.importedPlannerFields.textContent, /Private service notes/);
    assert.equal(e.openingHymn.value, 'H 76 — On Jordan’s bank');
    assert.equal(e.savePlannerHymns.disabled, true);
    f.click('disconnectHymnPlanner');
    assert.equal(e.hymnSuggestions.children.length, 0);
    assert.equal(e.hymnPlannerService.children.length, 0);
});

test('an unconfirmed save requires refreshed service data before retrying', async () => {
    const f = await fixture(); const e = f.elements;
    f.click('connectHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: f.context });
    e.communionHymn.value = 'H 321 — My God, thy table'; e.communionHymn.dispatchEvent({ type: 'input' });
    f.click('savePlannerHymns');
    [...f.timers.values()].at(-1)();
    assert.equal(e.savePlannerHymns.disabled, true);
    assert.equal(e.serviceDate.disabled, false);
    assert.equal(e.refreshHymnPlanner.hidden, false);
    assert.match(e.hymnPlannerStatus.textContent, /could not be confirmed/);
});

test('suggestion and history choices cannot replace a hymn during an outstanding save', async () => {
    const f = await fixture(); const e = f.elements;
    const context = { ...f.context,
        suggestions: { Entrance: [...f.context.suggestions.Entrance, { reference: 'H 66', title: 'Second suggestion' }] },
        history: [{ reference: 'H 321', title: 'Earlier selection', services: [{ date: '2026-12-06' }] }],
    };
    f.click('connectHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context });
    e.openingHymn.parentElement.querySelectorAll('button')[0].dispatchEvent({ type: 'click' });
    const [first, second] = e.hymnSuggestions.querySelectorAll('button');
    const [previous] = e.hymnUsageHistory.querySelectorAll('button');
    first.dispatchEvent({ type: 'click' });
    const selected = e.openingHymn.value;
    f.click('savePlannerHymns');
    const save = f.sent.at(-1);
    assert.equal(second.disabled, true);
    assert.equal(previous.disabled, true);
    // Synthetic events also exercise the guard independently of disabled controls.
    second.dispatchEvent({ type: 'click' });
    previous.dispatchEvent({ type: 'click' });
    assert.equal(e.openingHymn.value, selected);
    // Search/position changes can rebuild cards while the save is outstanding.
    e.hymnHistorySearch.dispatchEvent({ type: 'input' });
    assert.equal(e.hymnSuggestions.querySelectorAll('button')[1].disabled, true);
    assert.equal(e.hymnUsageHistory.querySelectorAll('button')[0].disabled, true);
    const key = 'eucharist/2026-12-13/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    f.reply({ ...save, type: 'trinity-hymns:saved', savedKey: key, context: { ...context, services: [{ key, revision: 1, hymns: save.changes }] } });
    assert.equal(e.openingHymn.value, selected);
    assert.equal(e.savePlannerHymns.disabled, true);
    const available = e.hymnSuggestions.querySelectorAll('button')[1];
    assert.equal(available.disabled, false);
    available.dispatchEvent({ type: 'click' });
    assert.equal(e.openingHymn.value, 'H 66 — Second suggestion');
    assert.equal(e.savePlannerHymns.disabled, false);
});

test('one inline picker follows the selected hymn field and old choices cannot change a different field', async () => {
    const f = await fixture(); const e = f.elements;
    const context = { ...f.context, suggestions: { ...f.context.suggestions,
        Communion: [{ reference: 'H 321', title: 'My God, thy table' }] } };
    f.click('connectHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context });
    const opening = e.openingHymn.parentElement.querySelectorAll('button')[0];
    const communion = e.communionHymn.parentElement.querySelectorAll('button')[0];
    opening.dispatchEvent({ type: 'click' });
    const oldChoice = e.hymnSuggestions.querySelectorAll('button')[0];
    communion.dispatchEvent({ type: 'click' });
    assert.equal(e.hymnPicker.parentElement, e.communionHymn.parentElement);
    assert.equal(opening['aria-expanded'], 'false');
    oldChoice.dispatchEvent({ type: 'click' });
    assert.equal(e.openingHymn.value, '');
    assert.equal(e.communionHymn.value, '');
    e.hymnSuggestions.querySelectorAll('button')[0].dispatchEvent({ type: 'click' });
    assert.equal(e.communionHymn.value, 'H 321 — My God, thy table');
});

test('one matching service fills a blank draft, while refresh preserves edits', async () => {
    const f = await fixture(); const e = f.elements;
    const service = { key: 'eucharist/2026-12-13', revision: 1, hymns: [
        { position: 'Entrance', title: 'Saved opening', reference: 'H 76' },
    ] };
    f.click('connectHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: { ...f.context, services: [service] } });
    assert.equal(e.openingHymn.value, 'H 76 — Saved opening');
    assert.equal(e.savePlannerHymns.disabled, true);
    assert.match(e.hymnPlannerStatus.textContent, /Loaded saved hymns/);
    e.openingHymn.value = '';
    e.openingHymn.dispatchEvent({ type: 'input' });
    f.click('refreshHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: { ...f.context, services: [service] } });
    assert.equal(e.openingHymn.value, '');
});

test('connection reports whether the selected date has zero or multiple saved services', async () => {
    const f = await fixture(); const e = f.elements;
    f.click('connectHymnPlanner');
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: f.context });
    assert.match(e.hymnPlannerStatus.textContent, /No saved Eucharist services.*2026-12-13/);
    f.click('refreshHymnPlanner');
    const services = [{ key: 'early', hymns: [] }, { key: 'late', hymns: [] }];
    f.reply({ ...f.sent.at(-1), type: 'trinity-hymns:response', context: { ...f.context, services } });
    assert.match(e.hymnPlannerStatus.textContent, /Found 2 saved services/);
    assert.equal(e.loadPlannerHymns.disabled, true);
});
