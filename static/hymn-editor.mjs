// Shared with Trinity Connector's vendored copy; keep the two files identical.
export function renderHymnEditor({ target, items, appointment, positions, suggestionsFor, positionFor, usageText, onChange, addButton, isDisabled = () => false, isInputDisabled = isDisabled }) {
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== null && text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function hymnField(index, key, label, placeholder, maxLength) {
    const field = element('label', label);
    const input = document.createElement('input');
    input.value = items[index][key];
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.setAttribute('aria-label', `${label}, hymn ${index + 1}`);
    input.dataset.hymnField = key;
    input.disabled = isInputDisabled();
    input.addEventListener('input', () => {
      if (isInputDisabled()) return;
      items[index][key] = input.value;
      onChange();
    });
    field.append(input);
    return field;
  }

  function hymnSuggestionPanel(hymn, index, row, refreshUsage) {
    const panel = element('details', null, 'hymn-suggestions');
    const summary = element('summary', 'Suggest hymns');
    summary.setAttribute('aria-label', `Suggest hymns for hymn ${index + 1}`);
    const content = element('div', null, 'suggestion-content');
    const positionInput = row.querySelector('[data-hymn-field="position"]');
    const titleInput = row.querySelector('[data-hymn-field="title"]');
    const referenceInput = row.querySelector('[data-hymn-field="reference"]');
    let position = positionFor(hymn.position);

    function render() {
      content.replaceChildren();
      if (!positionFor(hymn.position)) {
        const field = element('label', 'Suggest hymns for this service position');
        const picker = document.createElement('select');
        picker.add(new Option('Choose a position', ''));
        for (const label of positions) picker.add(new Option(label));
        picker.value = position ?? '';
        picker.disabled = isDisabled();
        picker.addEventListener('change', () => {
          if (isDisabled()) return;
          position = picker.value;
          render();
          content.querySelector('select').focus();
        });
        field.append(picker);
        content.append(field);
      }
      if (!position) return;

      content.append(element('p', `${position} · ${appointment.name} · Year ${appointment.year} · The Hymnal 1982`, 'suggestion-label'));
      const suggestions = suggestionsFor(position);
      if (!suggestions.length) {
        content.append(element('p', `Suggestions have not yet been curated for ${appointment.name}, Year ${appointment.year}, at ${position}.`));
        return;
      }

      const list = element('ul', null, 'suggestion-list');
      for (const [choice, suggestion] of suggestions.entries()) {
        const item = element('li');
        const name = element('strong', `${suggestion.reference} · ${suggestion.title}`);
        const use = element('button', `Use ${suggestion.reference}`);
        use.type = 'button';
        use.disabled = isDisabled();
        use.addEventListener('click', () => {
          if (isDisabled()) return;
          if (!hymn.position.trim()) hymn.position = position;
          hymn.title = suggestion.title;
          hymn.reference = suggestion.reference;
          positionInput.value = hymn.position;
          titleInput.value = hymn.title;
          referenceInput.value = hymn.reference;
          panel.open = false;
          render();
          refreshUsage();
          summary.focus();
          onChange();
        });

        const rationale = element('div', null, 'suggestion-rationale');
        rationale.id = `hymn-why-${index + 1}-${choice + 1}`;
        rationale.hidden = true;
        const source = element('a', 'View Hymnary entry');
        source.href = suggestion.source;
        source.target = '_blank';
        source.rel = 'noreferrer';
        rationale.append(element('p', suggestion.why), source);
        const why = element('a', 'Why this hymn?');
        why.href = `#${rationale.id}`;
        why.setAttribute('aria-controls', rationale.id);
        why.setAttribute('aria-expanded', 'false');
        why.setAttribute('aria-label', `Why this hymn? ${suggestion.reference}`);
        why.addEventListener('click', event => {
          event.preventDefault();
          rationale.hidden = !rationale.hidden;
          why.setAttribute('aria-expanded', String(!rationale.hidden));
        });

        const actions = element('div', null, 'suggestion-actions');
        actions.append(why, use);
        item.append(name, element('p', usageText(suggestion), 'hymn-usage'), actions, rationale);
        list.append(item);
      }
      content.append(list);
    }

    positionInput.addEventListener('input', () => {
      position = positionFor(hymn.position);
      render();
    });
    panel.append(summary, content);
    render();
    return panel;
  }

  function renderHymns() {
    const rows = items.map((hymn, index) => {
      const entry = element('div', null, 'hymn-entry');
      const row = element('div', null, 'hymn-row');
      const remove = element('button', '×', 'remove');
      remove.type = 'button';
      remove.disabled = isDisabled();
      remove.setAttribute('aria-label', `Remove hymn ${index + 1}`);
      remove.addEventListener('click', () => {
        if (isDisabled()) return;
        items.splice(index, 1);
        renderHymns();
        onChange();
        const nextRow = target.children[Math.min(index, target.children.length - 1)];
        (nextRow?.querySelector('button') ?? addButton).focus();
      });
      row.append(
        hymnField(index, 'position', 'Position', 'e.g. Communion', 60),
        hymnField(index, 'title', 'Hymn title', 'e.g. Come, thou long-expected Jesus', 160),
        hymnField(index, 'reference', 'Hymnal / no.', 'e.g. H 66', 80),
        remove,
      );
      const usage = element('p', null, 'hymn-usage');
      function refreshUsage() {
        usage.hidden = !(hymn.title.trim() || hymn.reference.trim());
        usage.textContent = usage.hidden ? '' : usageText(hymn);
      }
      row.addEventListener('input', refreshUsage);
      refreshUsage();
      entry.append(row, usage, hymnSuggestionPanel(hymn, index, row, refreshUsage));
      return entry;
    });
    target.replaceChildren(...rows);
  }


  renderHymns();
}
