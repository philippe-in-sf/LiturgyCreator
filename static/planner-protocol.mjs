export function trustedPlannerMessage(event, popup, origin) {
    return Boolean(popup && event.source === popup && event.origin === origin
        && event.data?.version === 1
        && ['trinity-hymns:ready', 'trinity-hymns:response', 'trinity-hymns:saved', 'trinity-hymns:service', 'trinity-hymns:error'].includes(event.data.type));
}

export function hymnText(hymn) {
    return [hymn.reference?.trim(), hymn.title?.trim()].filter(Boolean).join(' — ');
}

export function currentResponse(message, requestId, date) {
    return message.id === requestId && message.date === date && message.context?.date === date;
}

export function targetFields(serviceType) {
    if (['eucharist', 'special'].includes(serviceType)) return {
        Entrance: 'openingHymn', Sequence: 'sequenceHymn', Offertory: 'offertoryHymn',
        Communion: 'communionHymn', Closing: 'closingHymn',
    };
    if (serviceType === 'evensong') return { Entrance: 'evensongOpeningHymn', Closing: 'evensongClosingHymn' };
    return {};
}

export function parseHymnText(value) {
    const text = value.trim();
    const match = /^(?:H(?:ymn)?\s*)?(\d{1,3})\s*[—–-]\s*(.+)$/i.exec(text);
    if (match) return { reference: `H ${Number(match[1])}`, title: match[2].trim() };
    return { reference: '', title: text };
}
