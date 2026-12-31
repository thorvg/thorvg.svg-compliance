const PAGE_SIZE = 48;
const $ = id => document.getElementById(id);
const pct = r => r.pass_rate == null ? '—' : (100 * r.pass_rate).toFixed(1) + '%';
const encodePath = path => path.split('/').map(encodeURIComponent).join('/');
const labels = {
  filters: 'Filters', masking: 'Masking', 'paint-servers': 'Paint servers',
  painting: 'Painting', shapes: 'Shapes', structure: 'Structure', text: 'Text'
};
let all = [], filtered = [], shown = 0, summary;

async function load(name) {
  const response = await fetch('data/' + name + '.json?v=2');
  if (!response.ok) throw Error(name + ' HTTP ' + response.status);
  return response.json();
}

Promise.all(['summary', 'results', 'analysis'].map(load)).then(([s, rows, analysis]) => {
  summary = s;
  all = rows;
  for (const r of all) {
    r.category = r.feature.split('/')[0];
    if (r.status === 'FAIL') {
      r.review = analysis[r.suite + '/' + r.test];
      r.cause = r.review?.cause || 'Pending review';
    }
  }
  renderSummary();
  rankFailures();
  fillFilters();
  applyFilters();
  openLink();
}).catch(error => { $('baseline').textContent = 'Unable to load report data. ' + error });

function renderSummary() {
  const t = summary.thorvg;
  const generated = new Date(summary.generated_at).toISOString().slice(0, 10);
  $('baseline').textContent = 'Updated ' + generated + ' UTC  ·  ThorVG ';
  const version = document.createElement(t.commit ? 'a' : 'span');
  version.textContent = t.commit?.slice(0, 12) || t.converter_sha256.slice(0, 12);
  if (t.commit) version.href = t.commit_url;
  $('baseline').append(version, t.dirty ? ' (dirty working tree)' : '');
  for (const s of summary.suites) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'suite';
    button.dataset.id = s.id;
    button.setAttribute('aria-controls', 'coverage');
    button.innerHTML = `<span class="track">${s.track} · ${s.spec}</span>
      <strong>${s.name}</strong><span class="rate">${pct(s)}</span>
      <progress max="1" value="${s.pass_rate || 0}" aria-label="Pass rate"></progress>
      <span class="stats">${s.total} tests · ${s.pass} pass · ${s.fail} fail · ${s.skip} skip</span>`;
    button.onclick = () => renderMatrix(s);
    $('suites').append(button);
  }
  renderMatrix(summary.suites.find(s => s.id === 'resvg-test-suite') || summary.suites[0]);
}

function renderMatrix(suite) {
  for (const button of $('suites').children) {
    button.setAttribute('aria-pressed', button.dataset.id === suite.id);
  }
  $('matrix-title').textContent = suite.name;
  const snapshots = all.filter(r => r.suite === suite.id && r.reference_renderer).length;
  $('method').textContent = suite.name + ' · ' + suite.oracle
    + (snapshots && snapshots < suite.total ? ' · ' + snapshots + ' Chrome reference overrides' : '');
  const table = document.querySelector('.matrix table');
  for (const body of [...table.tBodies]) body.remove();
  for (const group of suite.categories) {
    const body = table.createTBody();
    const toggle = document.createElement('button');
    toggle.textContent = labels[group.id];
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      const expand = toggle.getAttribute('aria-expanded') === 'false';
      toggle.setAttribute('aria-expanded', expand);
      for (const row of [...body.rows].slice(1)) row.hidden = !expand;
    };
    matrixRow(body, suite, group, toggle);
    for (const feature of group.features) {
      matrixRow(body, suite, feature, feature.id.split('/')[1]).hidden = true;
    }
  }
}

function matrixRow(body, suite, item, label) {
  const row = body.insertRow();
  const heading = document.createElement('th');
  heading.scope = 'row';
  heading.append(label);
  row.append(heading);
  for (const key of ['total', 'pass', 'fail', 'skip']) {
    const cell = row.insertCell();
    if (!item[key]) {
      cell.textContent = '0';
      continue;
    }
    const button = document.createElement('button');
    button.className = key;
    button.textContent = item[key];
    button.setAttribute('aria-label', item.id + ' · ' + item[key] + ' ' + key);
    button.onclick = () => inspectCases({
      suite: suite.id, feature: item.id, status: key === 'total' ? '' : key.toUpperCase()
    });
    cell.append(button);
  }
  const rate = row.insertCell();
  rate.textContent = pct(item);
  if (item.pass_rate != null) {
    const bar = document.createElement('progress');
    bar.max = 1;
    bar.value = item.pass_rate;
    bar.setAttribute('aria-hidden', 'true');
    rate.prepend(bar);
  }
  return row;
}

const scopes = {
  'Existing engine': 'Likely feasible with existing ThorVG operations through changes to SVG parsing, styling or scene construction.',
  'Engine extension': 'Likely needs new rendering or text layout capabilities. Confirm the gap with a reduced test before changing the engine.',
  'Test or reference': 'Check the reference, fonts, resources or test harness before planning renderer work.',
  'Needs investigation': 'The evidence is inconclusive. Isolate the behavior before deciding whether an engine change is needed.',
  'Pending review': 'These failures have no development assessment yet.'
};

function rankFailures() {
  const failures = all.filter(r => r.status === 'FAIL');
  const counts = new Map();
  for (const r of failures) {
    r.scope = r.review?.plan?.scope || 'Pending review';
    const key = r.scope + '/' + r.feature;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const points = {Low: 1, Medium: 2, High: 3};
  for (const r of failures) {
    const plan = r.review?.plan;
    if (!plan) continue;
    r.frequency = counts.get(r.scope + '/' + r.feature);
    const frequency = r.frequency >= 8 ? 3 : r.frequency >= 3 ? 2 : 1;
    const score = points[plan.relevance] + points[plan.impact] + frequency - points[plan.effort];
    r.priority = score >= 6 ? 'P1' : score >= 4 ? 'P2' : 'P3';
  }
  if (!failures.length) {
    $('priorities').hidden = true;
    return;
  }
  for (const scope of Object.keys(scopes)) {
    const rows = failures.filter(r => r.scope === scope);
    if (!rows.length) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = scope + ' · ' + rows.length;
    button.setAttribute('aria-controls', 'ranking');
    button.onclick = () => {
      for (const item of $('scopes').children) item.setAttribute('aria-pressed', item === button);
      $('scope-description').textContent = scopes[scope];
      renderRanking(rows);
    };
    $('scopes').append(button);
  }
  $('scopes').firstElementChild.click();
}

function renderRanking(rows) {
  const groups = new Map();
  for (const {feature, priority, scope} of rows) {
    const key = priority + '/' + feature;
    if (!groups.has(key)) groups.set(key, {feature, priority, scope, count: 0});
    groups.get(key).count++;
  }
  const sorted = [...groups.values()].sort((a, b) =>
    (a.priority || '').localeCompare(b.priority || '') || b.count - a.count || a.feature.localeCompare(b.feature));
  const limit = 6;
  const expand = $('expand-ranking');
  expand.hidden = sorted.length <= limit;
  function show(expanded) {
    expand.setAttribute('aria-expanded', expanded);
    expand.textContent = expanded ? 'Show fewer' : 'Show all ' + sorted.length + ' groups';
    $('ranking').replaceChildren();
    for (const group of sorted.slice(0, expanded ? sorted.length : limit)) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const badge = document.createElement('span');
      badge.className = 'tier';
      badge.textContent = group.priority || '—';
      const count = document.createElement('span');
      count.textContent = group.count + (group.count === 1 ? ' failure' : ' failures') + ' →';
      button.append(badge, group.feature, count);
      button.onclick = () => inspectCases({...group, status: 'FAIL'});
      item.append(button);
      $('ranking').append(item);
    }
  }
  expand.onclick = () => show(expand.getAttribute('aria-expanded') !== 'true');
  show(false);
}

function inspectCases({feature, status, suite = '', scope = '', priority = ''}) {
  resetFilters();
  $('category-filter').value = feature.split('/')[0];
  fillFeatures();
  if (feature.includes('/')) $('feature-filter').value = feature;
  $('suite-filter').value = suite;
  $('status-filter').value = status;
  $('scope-filter').value = scope;
  $('priority-filter').value = priority;
  applyFilters();
  $('search').focus({preventScroll: true});
  $('results-section').scrollIntoView();
}

const filters = {suite: 'suite', category: 'category', feature: 'feature', status: 'status',
                 element: 'elements', issue: 'issue_type', cause: 'cause', scope: 'scope', priority: 'priority'};

function fillFeatures() {
  const category = $('category-filter').value;
  const select = $('feature-filter');
  select.length = 1;
  const values = all.filter(r => !category || category === r.category).map(r => r.feature);
  for (const value of [...new Set(values)].sort()) {
    select.add(new Option(category ? value.split('/')[1] : value, value));
  }
}

function fillFilters() {
  for (const [id, key] of Object.entries(filters)) {
    const select = $(id + '-filter');
    const values = all.flatMap(r => r[key]).filter(Boolean);
    for (const value of [...new Set(values)].sort()) {
      let name = key === 'category' ? labels[value] : value;
      if (['cause', 'scope', 'priority'].includes(key)) name += ' (' + values.filter(v => v === value).length + ')';
      select.add(new Option(name, value));
    }
    select.onchange = () => {
      if (key === 'category') fillFeatures();
      applyFilters();
    };
  }
  $('search').oninput = applyFilters;
  $('reset').onclick = () => { resetFilters(); applyFilters() };
  $('more').onclick = renderMore;
}

function resetFilters() {
  document.querySelector('.filters').reset();
  fillFeatures();
}

function applyFilters() {
  const q = $('search').value.trim().toLowerCase();
  const active = Object.entries(filters).map(([id, key]) => [key, $(id + '-filter').value]);
  filtered = all.filter(r =>
    active.every(([key, value]) => !value || (key === 'elements' ? r.elements.includes(value) : r[key] === value))
    && (!q || [r.test, r.title, r.feature, ...r.elements, r.cause, r.review?.note, r.scope, r.priority, r.review?.plan?.action].join(' ').toLowerCase().includes(q))
  );
  shown = 0;
  $('results').replaceChildren();
  $('match-count').textContent = filtered.length.toLocaleString() + ' of ' + all.length.toLocaleString() + ' indexed files';
  renderMore();
}

function renderMore() {
  const end = Math.min(shown + PAGE_SIZE, filtered.length);
  $('results').append(...filtered.slice(shown, end).map(card));
  shown = end;
  $('more').hidden = shown >= filtered.length;
}

function card(r) {
  const node = $('card-template').content.firstElementChild.cloneNode(true);
  const find = selector => node.querySelector(selector);
  node.classList.add(r.status.toLowerCase());
  node.dataset.test = r.test;
  find('.suite-name').textContent = r.suite + ' · ' + r.feature;
  find('.permalink').textContent = r.test;
  find('.permalink').href = '#' + r.suite + '/' + encodePath(r.test);
  find('.status').textContent = r.status;
  find('.description').textContent = r.title;
  const assessment = find('.baseline-assessment');
  assessment.hidden = !r.baseline_suitability;
  if (r.baseline_suitability) assessment.textContent = 'Baseline ' + r.baseline_suitability + ' · ' + r.baseline_reason;
  const oracle = r.reference_renderer || summary.suites.find(s => s.id === r.suite).oracle;
  find('.tags').textContent = `Elements · ${r.elements.join(', ') || 'none'} · ${r.issue_type} · ${r.reason} · Reference · ${oracle}`;
  if (r.status === 'FAIL') {
    find('.analysis').hidden = false;
    find('.analysis strong').textContent = 'Likely cause · ' + r.cause;
    if (r.review) {
      find('.diagnosis').textContent = r.review.note;
      const plan = r.review.plan;
      if (plan) {
        find('.plan').hidden = false;
        find('.tier').textContent = r.priority;
        find('.plan b').textContent = r.scope;
        find('.action').textContent = plan.action;
        find('.factors').textContent = `Relevance ${plan.relevance} · Impact ${plan.impact} · Effort ${plan.effort} · ${r.frequency} failure${r.frequency === 1 ? '' : 's'} for this feature and scope`;
      }
      find('.review-date').textContent = 'Reviewed ' + r.review.date + ' · ' + r.review.revision.slice(0, 10);
    }
  }
  for (const [name, url] of [['reference', r.reference_image], ['rendered', r.rendered_image], ['diff', r.diff_image]]) {
    const link = find('.' + name + '-link');
    if (url === 'assets/render-error.png') {
      link.replaceWith('Unavailable');
    } else {
      find('.' + name).src = link.href = encodePath(url);
    }
  }
  find('.metrics').textContent = r.issue_type === 'render-error' ? 'Image comparison unavailable' :
    `Changed ${(100*r.changed_ratio).toFixed(2)}% · content ${(100*r.content_changed_ratio).toFixed(2)}% · MAE ${r.mae.toFixed(3)}`;
  const source = encodePath(r.source);
  find('.open-source').href = find('.download-source').href = source;
  find('.upstream').href = r.upstream.replaceAll('#', '%23');
  find('.copy-source').onclick = async event => {
    const button = event.currentTarget;
    try {
      const response = await fetch(source);
      if (!response.ok) throw Error(response.status);
      const bytes = await response.arrayBuffer();
      const [a, b] = new Uint8Array(bytes);
      const encoding = a === 255 && b === 254 ? 'utf-16le' : a === 254 && b === 255 ? 'utf-16be' : 'utf-8';
      await navigator.clipboard.writeText(new TextDecoder(encoding).decode(bytes));
      button.textContent = 'Copied';
    } catch { button.textContent = 'Copy failed' }
    setTimeout(() => button.textContent = 'Copy SVG', 1200);
  };
  return node;
}

function openLink() {
  let hash;
  try { hash = decodeURIComponent(location.hash.slice(1)) } catch { return }
  const cut = hash.indexOf('/');
  if (cut < 0) {
    if (hash === 'priorities') $('priorities').scrollIntoView();
    return;
  }
  const suite = hash.slice(0, cut), path = hash.slice(cut + 1);
  const rows = all.filter(r => r.suite === suite);
  const named = rows.filter(r => r.test.split('/').pop() === path);
  const r = rows.find(r => r.test === path) || (named.length === 1 && named[0]);
  if (!r) return;
  resetFilters();
  $('suite-filter').value = suite;
  $('search').value = r.test;
  applyFilters();
  const node = [...$('results').children].find(n => n.dataset.test === r.test);
  node.classList.add('target');
  node.scrollIntoView({block: 'center'});
}
window.addEventListener('hashchange', openLink);
