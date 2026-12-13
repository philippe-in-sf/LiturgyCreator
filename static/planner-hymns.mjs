import { trustedPlannerMessage, hymnText, currentResponse, targetFields } from './planner-protocol.mjs';
import { renderHymnEditor } from './hymn-editor.mjs';

const panel = document.querySelector('#hymnPlannerPanel');
if (panel) {
    const find = id => document.getElementById(id);
    const plannerOrigin = panel.dataset.plannerOrigin;
    const dateInput = find('serviceDate'), typeInput = find('serviceType');
    const status = find('hymnPlannerStatus'), service = find('hymnPlannerService');
    const connect = find('connectHymnPlanner'), refresh = find('refreshHymnPlanner'), disconnect = find('disconnectHymnPlanner');
    const load = find('loadPlannerHymns'), save = find('savePlannerHymns'), add = find('addPlannerHymn');
    const rows = find('plannerHymnRows'), search = find('hymnHistorySearch'), history = find('hymnUsageHistory');
    const drafts = new Map();
    let popup = null, context = null, requestId = '', timer, autoTimer, saving = false, savedVersion = 0;
    const clone = hymns => hymns.map(({ position, title = '', reference = '' }) => ({ position, title, reference }));
    const emptyRows = () => Object.keys(targetFields(typeInput.value)).map(position => ({ position, title: '', reference: '' }));
    const key = () => `${dateInput.value}/${typeInput.value}`;
    function draft() {
        if (!drafts.has(key())) drafts.set(key(), { hymns: emptyRows(), dirty: false, version: 0, serviceKey: '', revision: 0, needsReview: false });
        return drafts.get(key());
    }
    function node(tag, text) {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        return element;
    }
    const normalized = value => (value || '').toLowerCase().normalize('NFKC').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    function dateLabel(item) {
        return [item.title, new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${item.date}T00:00:00Z`)), item.time].filter(Boolean).join(' · ');
    }
    function positionFor(label) {
        const value = label.toLowerCase().trim().replace(/\s+#?\d+$/, '').replace(/\s+hymn$/, '');
        const positions = Object.keys(context?.suggestions ?? {});
        const exact = positions.find(position => position.toLowerCase() === value);
        if (exact) return exact;
        const aliases = { Entrance: ['entrance', 'opening', 'processional'], Sequence: ['sequence', 'gradual', 'gospel'],
            Offertory: ['offertory', 'offering'], Communion: ['communion', 'at communion', 'distribution'], Closing: ['closing', 'recessional', 'sending'] };
        const canonical = Object.keys(aliases).find(position => aliases[position].includes(value));
        if (canonical === 'Communion' && positions.includes('Communion (if administered)')) return 'Communion (if administered)';
        return canonical;
    }
    function usageText(hymn) {
        if (!context) return 'Connect Liturgy Planner to see earlier choices';
        const number = /^(?:(?:h|(?:the\s+)?hymnal\s+1982)\s*)?#?\s*(\d{1,3})$/i.exec(hymn.reference?.trim())?.[1];
        const earlier = context.history.find(entry => (hymn.reference?.trim() && normalized(entry.reference) === normalized(hymn.reference))
            || (hymn.title?.trim() && normalized(entry.title) === normalized(hymn.title)));
        const previous = (number && context.usageByNumber?.[Number(number)]) || earlier?.services[0];
        return previous ? `Last chosen for ${dateLabel(previous)}` : 'No earlier choice recorded';
    }
    function sync() {
        find('wizardHymns').value = JSON.stringify(draft().hymns);
        for (const [position, id] of Object.entries(targetFields(typeInput.value))) {
            const hymn = draft().hymns.find(item => positionFor(item.position) === position
                || (position === 'Communion' && positionFor(item.position) === 'Communion (if administered)'));
            find(id).value = hymn ? hymnText(hymn) : '';
        }
    }
    function renderRows() {
        renderHymnEditor({ target: rows, items: draft().hymns,
            appointment: context?.appointment ?? { name: dateInput.value || 'this service', year: '—' },
            positions: Object.keys(context?.suggestions ?? targetFields(typeInput.value)), positionFor,
            suggestionsFor: position => ['eucharist', 'special'].includes(typeInput.value) ? context?.suggestions?.[position] ?? [] : [],
            usageText, onChange: edited, addButton: add, isDisabled: () => saving, isInputDisabled: () => false });
        sync();
    }
    function renderHistory() {
        history.replaceChildren();
        if (!context) return;
        const query = search.value.toLowerCase().replace(/['’]/g, '').replace(/\s/g, '');
        const entries = (context.allHistory ?? context.history).filter(item => [item.title, item.reference].join(' ').toLowerCase().replace(/['’]/g, '').replace(/\s/g, '').includes(query));
        if (!entries.length) history.append(node('p', query ? 'No matching hymns.' : 'No hymns chosen yet.'));
        for (const entry of entries) {
            const details = node('details');
            const summary = node('summary', [entry.title, entry.reference].filter(Boolean).join(' · '));
            const usage = node('span', `Last chosen for ${dateLabel(entry.services[0])}`); usage.className = 'hymn-usage'; summary.append(usage);
            const list = node('ul');
            for (const item of entry.services) list.append(node('li', dateLabel(item)));
            details.append(summary, list); history.append(details);
        }
    }
    function canSave() {
        return !saving && Boolean(context?.capabilities?.hymnEditor === 1 && service.value && service.value === draft().serviceKey && draft().dirty
            && (service.value === 'new' || context.services?.some(item => item.key === service.value))
            && ['eucharist', 'special'].includes(typeInput.value));
    }
    function updateControls() {
        save.disabled = !canSave();
        load.disabled = saving || !['eucharist', 'special'].includes(typeInput.value) || !context?.services?.some(item => item.key === service.value);
        for (const element of [connect, refresh, disconnect, service, dateInput, typeInput, add]) element.disabled = saving;
        service.disabled = saving || !['eucharist', 'special'].includes(typeInput.value);
        for (const element of rows.querySelectorAll('input, select, button')) element.disabled = saving && !element.matches('input');
        save.textContent = service.value === 'new' ? 'Save new planner service' : 'Save hymn changes to Planner';
    }
    function edited() {
        draft().dirty = true; draft().version += 1; sync(); updateControls();
        clearTimeout(autoTimer);
        status.textContent = saving ? 'Saving earlier changes; your latest edits will follow.' : context ? 'Unsaved hymn changes.' : 'Hymn choices stay in this wizard. Connect to save them to Planner.';
        if (canSave() && service.value !== 'new' && !draft().needsReview) autoTimer = setTimeout(() => saveHymns(false), 800);
    }
    function clearContext() {
        clearTimeout(timer); clearTimeout(autoTimer); requestId = ''; context = null; saving = false;
        service.replaceChildren(); refresh.hidden = !popup || popup.closed; disconnect.hidden = !popup;
        renderRows(); renderHistory(); updateControls();
    }
    function requestHistory() {
        if (draft().dirty && draft().serviceKey && draft().serviceKey !== 'new') draft().needsReview = true;
        clearContext();
        if (!popup || popup.closed) { status.textContent = 'Connect Liturgy Planner to load your current services and hymn history.'; return; }
        requestId = crypto.randomUUID();
        status.textContent = 'Loading current planner services and hymn history…';
        popup.postMessage({ type: 'trinity-hymns:request', version: 1, id: requestId, date: dateInput.value }, plannerOrigin);
        timer = setTimeout(() => { status.textContent = 'Finish signing in, then choose Connect again if needed.'; }, 15000);
    }
    function renderServices() {
        const { serviceKey: wanted, dirty } = draft();
        const services = context.services ?? [];
        service.replaceChildren();
        const targetMissing = dirty && (!wanted || (wanted !== 'new' && !services.some(item => item.key === wanted)));
        if (services.length > 1 || targetMissing) {
            const option = node('option', 'Choose the planner service'); option.value = ''; service.append(option);
        }
        for (const entry of services) {
            const option = node('option', `${entry.time || 'Time not set'} · ${context.appointment?.name || dateInput.value}`);
            option.value = entry.key; service.append(option);
        }
        if (context.appointment) { const option = node('option', 'Create a new Eucharist service'); option.value = 'new'; service.append(option); }
        if ((wanted === 'new' && context.appointment) || services.some(item => item.key === wanted)) service.value = wanted;
    }
    function loadSelected(confirm = true) {
        if (saving) return false;
        if (confirm && draft().dirty && !window.confirm('Replace the current hymn rows with this planner service’s selections?')) return false;
        const selected = context?.services.find(item => item.key === service.value);
        draft().hymns = selected ? clone(selected.hymns) : Object.keys(context?.suggestions ?? targetFields(typeInput.value)).map(position => ({ position, title: '', reference: '' }));
        draft().dirty = false;
        draft().needsReview = false;
        draft().serviceKey = service.value;
        draft().revision = selected?.revision ?? 0;
        clearTimeout(autoTimer); renderRows(); updateControls();
        status.textContent = selected ? 'Loaded this service’s hymns. Changes save automatically.' : 'New service draft. Choose Save new planner service when ready.';
        return true;
    }
    function saveHymns(manual) {
        clearTimeout(autoTimer);
        if (!canSave() || !popup || popup.closed) { status.textContent = 'Reconnect to Planner before saving.'; return; }
        const selected = context.services.find(item => item.key === service.value);
        if (selected && selected.revision !== draft().revision) {
            draft().needsReview = true;
            status.textContent = 'This service has newer saved hymns. Review the service before saving your draft.';
        }
        if (draft().needsReview && (!manual || !window.confirm('Replace this saved service’s hymn rows with your current choices? Other service details will be kept.'))) return;
        savedVersion = draft().version; saving = true; requestId = crypto.randomUUID(); updateControls();
        status.textContent = 'Saving hymn selections…';
        popup.postMessage({ type: 'trinity-hymns:replace', version: 1, id: requestId, date: dateInput.value,
            serviceKey: service.value, revision: selected?.revision ?? 0, hymns: clone(draft().hymns) }, plannerOrigin);
        clearTimeout(timer);
        timer = setTimeout(() => { draft().needsReview = true; clearContext(); status.textContent = 'Save could not be confirmed. Refresh and check the service before saving again. Your hymn rows are kept here.'; }, 15000);
    }
    connect.addEventListener('click', () => {
        if (!dateInput.value) { status.textContent = 'Choose a service date first.'; return; }
        popup = window.open(`${plannerOrigin}/connector`, 'trinity-hymn-planner', 'popup,width=620,height=620');
        if (!popup) { status.textContent = 'Allow the planner window to open, then try Connect again.'; return; }
        requestHistory();
    });
    refresh.addEventListener('click', () => { if (draft().dirty) draft().needsReview = true; requestHistory(); });
    disconnect.addEventListener('click', () => { popup = null; clearContext(); status.textContent = 'Disconnected. Your selected hymns remain in the wizard; planner history has been cleared.'; });
    add.addEventListener('click', () => {
        if (saving) return;
        if (draft().hymns.length >= 100) return;
        draft().hymns.push({ position: '', title: '', reference: '' }); renderRows(); edited();
        rows.lastElementChild?.querySelector('input')?.focus();
    });
    load.addEventListener('click', () => loadSelected());
    save.addEventListener('click', () => saveHymns(true));
    service.addEventListener('change', () => { const old = draft().serviceKey; if (!loadSelected()) service.value = old; });
    search.addEventListener('input', renderHistory);
    dateInput.addEventListener('change', () => { if (popup) requestHistory(); else clearContext(); });
    typeInput.addEventListener('change', () => {
        panel.hidden = !Object.keys(targetFields(typeInput.value)).length;
        clearTimeout(autoTimer);
        if (context) renderServices();
        if (context && ['eucharist', 'special'].includes(typeInput.value) && !draft().dirty) loadSelected(false);
        else { renderRows(); updateControls(); }
    });
    window.addEventListener('message', event => {
        if (!trustedPlannerMessage(event, popup, plannerOrigin)) return;
        const message = event.data;
        if (message.type === 'trinity-hymns:ready') { if (!saving) requestHistory(); return; }
        if (message.id !== requestId || message.date !== dateInput.value) return;
        if (message.type === 'trinity-hymns:error') { draft().needsReview = draft().dirty; clearContext(); status.textContent = message.error || 'Could not load Planner. Your hymn rows are kept here.'; return; }
        if (!currentResponse(message, requestId, dateInput.value) || !Array.isArray(message.context?.history)) return;
        clearTimeout(timer); saving = false; context = message.context;
        const saved = message.type === 'trinity-hymns:saved';
        if (saved) {
            draft().dirty = draft().version !== savedVersion;
            draft().needsReview = false;
            draft().serviceKey = message.savedKey || draft().serviceKey;
            draft().revision = context.services?.find(item => item.key === draft().serviceKey)?.revision ?? 0;
        }
        renderServices();
        if (!draft().dirty && !saved && ['eucharist', 'special'].includes(typeInput.value)) loadSelected(false);
        else { if (!saved) renderRows(); updateControls(); }
        refresh.hidden = false; disconnect.hidden = false;
        status.textContent = saved ? draft().dirty ? 'Saving your latest hymn edits…' : 'Saved across devices.' : draft().needsReview ? 'Review the saved service, then load its hymns or save your current rows.'
            : context.capabilities?.hymnEditor !== 1 ? 'Planner needs the hymn editor update before these rows can be saved.'
            : !['eucharist', 'special'].includes(typeInput.value) ? 'Connected for hymn history. These service choices stay in the wizard.'
            : !service.value ? 'Choose a planner service to load its hymns.'
            : draft().dirty ? 'Your wizard hymn choices are ready to save to the selected service.'
            : service.value === 'new' ? 'New service draft. Save when ready.' : 'Connected. Hymn changes save automatically.';
        renderHistory();
        if (saved && draft().dirty) autoTimer = setTimeout(() => saveHymns(false), 800);
    });
    panel.hidden = !Object.keys(targetFields(typeInput.value)).length;
    renderRows(); updateControls();
    document.addEventListener('DOMContentLoaded', () => {
        panel.hidden = !Object.keys(targetFields(typeInput.value)).length;
        renderRows(); updateControls();
    }, { once: true });
}
