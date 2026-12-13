import { trustedPlannerMessage, hymnText, currentResponse, targetFields, parseHymnText } from './planner-protocol.mjs';

const panel = document.querySelector('#hymnPlannerPanel');
if (panel) {
    const plannerOrigin = panel.dataset.plannerOrigin;
    const dateInput = document.querySelector('#serviceDate');
    const typeInput = document.querySelector('#serviceType');
    const status = document.querySelector('#hymnPlannerStatus');
    const connect = document.querySelector('#connectHymnPlanner');
    const refresh = document.querySelector('#refreshHymnPlanner');
    const disconnect = document.querySelector('#disconnectHymnPlanner');
    const service = document.querySelector('#hymnPlannerService');
    const loadService = document.querySelector('#loadPlannerHymns');
    const saveService = document.querySelector('#savePlannerHymns');
    const serviceActions = document.querySelector('#hymnPlannerServiceActions');
    const picker = document.querySelector('#hymnPicker');
    const pickerStatus = document.querySelector('#hymnPickerStatus');
    const pickerResults = document.querySelector('#hymnPickerResults');
    const pickerButtons = [];
    let active = null;
    const search = document.querySelector('#hymnHistorySearch');
    const suggestions = document.querySelector('#hymnSuggestions');
    const history = document.querySelector('#hymnUsageHistory');
    let popup = null;
    let context = null;
    let requestId = '';
    let timer;
    let saving = false;
    let importing = null;
    const musicFields = { prelude: 'preludeTitle', anthem: 'anthemTitle', postlude: 'postludeTitle' };
    const imported = document.querySelector('#importedPlannerService');
    const importedFields = document.querySelector('#importedPlannerFields');
    function clearImportedService() {
        imported.hidden = true;
        importedFields.textContent = '';
    }
    const changed = new Set();

    function node(tag, text, className) {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        return element;
    }
    function dateLabel(service) {
        const formatted = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${service.date}T00:00:00Z`));
        return `${formatted}${service.time ? ` at ${service.time}` : ''}${service.title ? ` · ${service.title}` : ''}`;
    }
    function useHymn(hymn, choice) {
        if (saving || importing || active !== choice) return;
        const { field, label } = choice;
        if (field.value.trim() && field.value.trim() !== hymnText(hymn)
            && !window.confirm(`Replace the current ${label.toLowerCase()} hymn?`)) return;
        field.value = hymnText(hymn);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        status.textContent = `Added ${hymnText(hymn)} to ${label.toLowerCase()}.`;
        field.focus();
    }
    function card(hymn, lastPlanned) {
        const choice = active;
        const article = node('article', undefined, 'hymn-choice');
        article.append(node('strong', hymnText(hymn)));
        if (hymn.why) article.append(node('p', hymn.why));
        article.append(node('p', lastPlanned ? `Last planned: ${dateLabel(lastPlanned)}` : 'No earlier use in your saved planner history.', 'hymn-last-planned'));
        if (hymn.source) {
            try {
                const url = new URL(hymn.source);
                if (url.protocol === 'https:' && url.hostname === 'hymnary.org') {
                    const link = node('a', 'View hymn source');
                    link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
                    article.append(link);
                }
            } catch { /* A missing source link does not prevent choosing a hymn. */ }
        }
        const button = node('button', `Use for ${choice.label.toLowerCase()}`, 'btn btn-secondary');
        button.disabled = saving || Boolean(importing);
        button.type = 'button'; button.addEventListener('click', () => useHymn(hymn, choice));
        article.append(button);
        return article;
    }
    function render() {
        suggestions.replaceChildren(); history.replaceChildren();
        const ready = Boolean(context && context.date === dateInput.value);
        pickerStatus.hidden = ready;
        pickerResults.hidden = !ready;
        if (!ready || !active) return;
        const entries = typeInput.value === 'eucharist' ? context.suggestions?.[active.label] ?? [] : [];
        if (!entries.length) suggestions.append(node('p', typeInput.value === 'eucharist'
            ? 'No curated suggestions for this date and position. You can still choose from your history.'
            : 'Curated suggestions are for Eucharist services. Your hymn history is available below.'));
        for (const hymn of entries) suggestions.append(card(hymn, hymn.lastPlanned));
        const query = search.value.trim().toLocaleLowerCase();
        const matches = context.history.filter(hymn => hymnText(hymn).toLocaleLowerCase().includes(query));
        if (!matches.length) history.append(node('p', query ? 'No matching hymns in your earlier plans.' : 'No earlier hymn selections in your saved plans.'));
        for (const hymn of matches.slice(0, 40)) {
            const article = card(hymn, hymn.services[0]);
            const details = node('details');
            details.append(node('summary', `${hymn.services.length} earlier planned service${hymn.services.length === 1 ? '' : 's'}`));
            const dates = node('ul');
            for (const service of hymn.services) dates.append(node('li', dateLabel(service)));
            details.append(dates); article.append(details); history.append(article);
        }
        if (matches.length > 40) history.append(node('p', 'Showing 40 hymns. Search to narrow the list.'));
    }
    function updateSave() {
        serviceActions.hidden = !context || typeInput.value !== 'eucharist';
        for (const choice of pickerButtons) choice.button.disabled = saving || Boolean(importing);
        saveService.disabled = saving || Boolean(importing) || !context || !service.value || typeInput.value !== 'eucharist' || !changed.size;
        loadService.disabled = saving || Boolean(importing) || typeInput.value !== 'eucharist' || !context?.services?.some(item => item.key === service.value);
        for (const element of [connect, refresh, disconnect, service, dateInput, typeInput,
            ...Object.values(targetFields('eucharist')).map(id => document.getElementById(id))]) element.disabled = saving;
        for (const id of [...Object.values(targetFields('eucharist')), ...Object.values(musicFields)]) {
            document.getElementById(id).disabled = saving || Boolean(importing);
        }
        for (const area of [suggestions, history]) {
            for (const button of area.querySelectorAll('button')) button.disabled = saving || Boolean(importing);
        }
    }
    function renderServices(savedKey) {
        const previous = savedKey || service.value;
        service.replaceChildren();
        const services = context?.services ?? [];
        if (services.length > 1) {
            const option = node('option', 'Choose the service to update'); option.value = ''; service.append(option);
        }
        for (const entry of services) {
            const option = node('option', `${entry.time || 'Time not set'} · ${context.appointment?.name || dateInput.value}`);
            option.value = entry.key; service.append(option);
        }
        if (context?.appointment) {
            const option = node('option', 'Create a new Eucharist service'); option.value = 'new'; service.append(option);
        }
        if (services.some(item => item.key === previous)) service.value = previous;
        updateSave();
    }
    function forget() {
        clearTimeout(timer); requestId = ''; context = null; saving = false; importing = null;
        refresh.hidden = !popup || popup.closed; disconnect.hidden = !popup;
        service.replaceChildren(); updateSave();
        render();
    }
    function requestHistory() {
        forget();
        if (!popup || popup.closed) {
            status.textContent = 'Connect Liturgy Planner to load your current hymn history.';
            return;
        }
        if (!dateInput.value) { status.textContent = 'Choose a service date first.'; return; }
        requestId = crypto.randomUUID();
        status.textContent = 'Loading your current hymn suggestions and history…';
        popup.postMessage({ type: 'trinity-hymns:request', version: 1, id: requestId, date: dateInput.value }, plannerOrigin);
        timer = setTimeout(() => { status.textContent = 'Finish signing in to the planner, then choose Connect Liturgy Planner again if needed.'; }, 15000);
    }
    function closePicker() {
        active?.button.setAttribute('aria-expanded', 'false');
        active = null;
        picker.hidden = true;
    }
    for (const type of ['eucharist', 'evensong']) {
        for (const [label, id] of Object.entries(targetFields(type))) {
            const field = document.getElementById(id);
            const button = node('button', 'Suggestions & history', 'btn btn-secondary hymn-picker-toggle');
            const positionName = label === 'Entrance' ? 'opening hymn' : label.toLowerCase() + ' hymn';
            button.id = `${id}PickerButton`;
            button.type = 'button';
            button.setAttribute('aria-label', `Suggestions and history for the ${positionName}`);
            button.setAttribute('aria-controls', 'hymnPicker');
            button.setAttribute('aria-expanded', 'false');
            field.parentElement.append(button);
            const choice = { label, field, button };
            pickerButtons.push(choice);
            button.addEventListener('click', () => {
                if (saving) return;
                const wasOpen = active === choice;
                closePicker();
                if (!wasOpen) {
                    active = choice;
                    field.parentElement.append(picker);
                    button.setAttribute('aria-expanded', 'true');
                    picker.hidden = false;
                    render();
                }
            });
        }
    }
    function updateFields() {
        closePicker();
        panel.hidden = !Object.keys(targetFields(typeInput.value)).length;
        render();
        updateSave();
    }
    connect.addEventListener('click', () => {
        if (!dateInput.value) { status.textContent = 'Choose a service date first.'; return; }
        forget();
        popup = window.open(`${plannerOrigin}/connector`, 'trinity-hymn-planner', 'popup,width=620,height=620');
        if (!popup) { status.textContent = 'Allow the planner window to open, then try Connect again.'; return; }
        status.textContent = 'Sign in to Liturgy Planner in the window that opened.';
        // An existing connected window may not reload, so send a request as well.
        requestHistory();
    });
    refresh.addEventListener('click', requestHistory);
    disconnect.addEventListener('click', () => {
        forget(); popup = null; changed.clear(); clearImportedService(); updateSave();
        status.textContent = 'Disconnected. Your hymn history has been cleared from this page.';
    });
    service.addEventListener('change', () => {
        if (importing) { clearTimeout(timer); importing = null; }
        clearImportedService();
        updateSave();
    });
    for (const [label, id] of Object.entries(targetFields('eucharist'))) {
        document.getElementById(id).addEventListener('input', () => { changed.add(label); updateSave(); });
    }
    function loadHymns(selected) {
        const fields = targetFields('eucharist');
        const aliases = { Entrance: /^(entrance|opening|processional)/i, Sequence: /^(sequence|gradual|gospel)/i,
            Offertory: /^(offertory|offering)/i, Communion: /^(communion|at communion|distribution)/i, Closing: /^(closing|recessional|sending)/i };
        let loaded = false;
        for (const [label, id] of Object.entries(fields)) {
            const hymn = selected.hymns.find(item => aliases[label].test(item.position) && hymnText(item));
            document.getElementById(id).value = hymn ? hymnText(hymn) : '';
            loaded ||= Boolean(hymn);
        }
        changed.clear();
        updateSave();
        return loaded;
    }
    function showConnectionStatus() {
        const date = context.appointment?.name ?? dateInput.value;
        if (typeInput.value !== 'eucharist') {
            status.textContent = 'Connected. Saved service import is available for Eucharist.';
            return;
        }
        const services = context.services ?? [];
        if (!services.length) {
            status.textContent = `Connected. No saved Eucharist services for ${date} (${dateInput.value}).`;
            return;
        }
        if (services.length > 1) {
            status.textContent = `Found ${services.length} saved services for ${date}. Choose one and select Import full service.`;
            return;
        }
        const fields = Object.values(targetFields('eucharist'));
        if (!changed.size && fields.every(id => !document.getElementById(id).value.trim()) && service.value === services[0].key) {
            status.textContent = loadHymns(services[0]) ? `Loaded saved hymns for ${date}. Select Import full service for the rest of the plan.` : `The saved service for ${date} has no hymns to load.`;
            return;
        }
        status.textContent = `Found a saved service for ${date}. Select Import full service to copy the full plan.`;
    }
    loadService.addEventListener('click', () => {
        if (loadService.disabled) return;
        if (!popup || popup.closed) {
            status.textContent = 'Reconnect to Planner before importing a service.';
            return;
        }
        const ids = [...Object.values(targetFields('eucharist')), ...Object.values(musicFields)];
        if (ids.some(id => document.getElementById(id).value.trim())
            && !window.confirm('Replace the current hymn and music fields with this saved service?')) return;
        importing = { id: crypto.randomUUID(), date: dateInput.value, serviceKey: service.value };
        updateSave();
        status.textContent = 'Loading the full service from Planner…';
        popup.postMessage({ type: 'trinity-hymns:load-service', version: 1, ...importing }, plannerOrigin);
        clearTimeout(timer);
        timer = setTimeout(() => {
            importing = null;
            updateSave();
            status.textContent = 'The full service did not load. Reconnect to Planner and try again.';
        }, 15000);
    });
    saveService.addEventListener('click', () => {
        if (saveService.disabled || !popup || popup.closed) { status.textContent = 'Reconnect to the planner before saving.'; return; }
        const selected = context.services?.find(item => item.key === service.value);
        if (!selected && service.value !== 'new') return;
        const fields = targetFields('eucharist');
        const changes = [...changed].map(label => ({ position: label, ...parseHymnText(document.getElementById(fields[label]).value) }));
        saving = true; updateSave(); requestId = crypto.randomUUID();
        status.textContent = 'Saving your changed hymn fields to the planner…';
        popup.postMessage({ type: 'trinity-hymns:save', version: 1, id: requestId, date: dateInput.value,
            serviceKey: service.value, revision: selected?.revision ?? 0, changes }, plannerOrigin);
        clearTimeout(timer);
        timer = setTimeout(() => { forget(); status.textContent = 'The save could not be confirmed. Refresh the planner history and check the service before trying again.'; }, 15000);
    });
    search.addEventListener('input', render);
    dateInput.addEventListener('change', () => { clearImportedService(); changed.clear(); if (popup) requestHistory(); else forget(); });
    typeInput.addEventListener('change', () => {
        if (importing) { clearTimeout(timer); importing = null; }
        clearImportedService();
        updateFields();
    });
    window.addEventListener('message', event => {
        if (!trustedPlannerMessage(event, popup, plannerOrigin)) return;
        const message = event.data;
        if (message.type === 'trinity-hymns:ready') { if (!saving) requestHistory(); return; }
        if (importing && message.id === importing.id && message.date === dateInput.value) {
            const matchingService = message.serviceKey === importing.serviceKey && service.value === importing.serviceKey;
            if (message.type !== 'trinity-hymns:error' && (message.type !== 'trinity-hymns:service' || !matchingService)) return;
            clearTimeout(timer);
            importing = null;
            updateSave();
            if (message.type === 'trinity-hymns:error') {
                status.textContent = message.error;
                return;
            }
            const { plan } = message;
            if (!plan || !Array.isArray(plan.hymns)) return;
            loadHymns(plan);
            for (const [piece, id] of Object.entries(musicFields)) {
                const music = plan[piece];
                document.getElementById(id).value = [music?.title, music?.composer].filter(Boolean).join(' — ');
            }
            const selected = context.services.find(entry => entry.key === message.serviceKey);
            if (selected) selected.revision = message.revision;
            importedFields.textContent = JSON.stringify(plan, null, 2);
            imported.hidden = false;
            status.textContent = 'Imported the full service. Review all saved fields under Full imported service.';
            return;
        }
        if (message.id !== requestId || message.date !== dateInput.value) return;
        clearTimeout(timer);
        saving = false;
        if (message.type === 'trinity-hymns:error') { forget(); status.textContent = message.error || 'Could not load hymn history.'; return; }
        if (!currentResponse(message, requestId, dateInput.value) || !Array.isArray(message.context?.history)) return;
        context = message.context;
        if (message.type === 'trinity-hymns:saved') changed.clear();
        renderServices(message.savedKey);
        refresh.hidden = false; disconnect.hidden = false;
        if (message.type === 'trinity-hymns:saved') status.textContent = 'Hymn selections saved to Planner.';
        else showConnectionStatus();
        render();
    });
    updateFields();
    document.addEventListener('DOMContentLoaded', updateFields, { once: true });
}
