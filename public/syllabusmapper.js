'use strict';

// Seed data mirrors the example course from the design prototype so the app
// is useful immediately; every row is fully editable.
const state = {
  outcomes: [
    { id: 'LO1', text: 'Apply exploratory data analysis' },
    { id: 'LO2', text: 'Build supervised ML models' },
    { id: 'LO3', text: 'Evaluate model performance' },
    { id: 'LO4', text: 'Communicate findings visually' },
    { id: 'LO5', text: 'Apply ethical data practices' },
  ],
  assessments: [
    { id: 'A1', title: 'EDA Report', weight: '20%' },
    { id: 'A2', title: 'ML Pipeline Project', weight: '30%' },
    { id: 'A3', title: 'Midterm Exam', weight: '20%' },
    { id: 'A4', title: 'Final Presentation', weight: '30%' },
  ],
  topics: [
    { week: '1', topic: 'Introduction & Course Overview' },
    { week: '2', topic: 'Data Wrangling with Pandas' },
    { week: '3', topic: 'Exploratory Data Analysis' },
    { week: '4', topic: 'Data Visualization & Storytelling' },
    { week: '5', topic: 'Statistical Foundations' },
    { week: '6', topic: 'Intro to Machine Learning' },
    { week: '7', topic: 'Regression Models' },
    { week: '8', topic: 'Classification Models' },
    { week: '9', topic: 'Midterm Review & Exam' },
    { week: '10', topic: 'Model Evaluation & Validation' },
    { week: '11', topic: 'Ensemble Methods' },
    { week: '12', topic: 'Unsupervised Learning & Clustering' },
    { week: '13', topic: 'Ethics in Data Science' },
    { week: '14', topic: 'Final Presentations' },
  ],
};

let lastResult = null;

// ---- Row rendering ---------------------------------------------------------

const FIELD_CONFIG = {
  outcomes: [
    { key: 'id', placeholder: 'LO1', width: 'w-20' },
    { key: 'text', placeholder: 'Outcome description', width: 'flex-1' },
  ],
  assessments: [
    { key: 'id', placeholder: 'A1', width: 'w-16' },
    { key: 'title', placeholder: 'Assessment title', width: 'flex-1' },
    { key: 'weight', placeholder: '20%', width: 'w-20' },
  ],
  topics: [
    { key: 'week', placeholder: 'Wk', width: 'w-16' },
    { key: 'topic', placeholder: 'Weekly topic', width: 'flex-1' },
  ],
};

function escapeAttr(value) {
  return String(value ?? '').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function renderRows(kind) {
  const container = document.getElementById(`${kind}Rows`);
  const fields = FIELD_CONFIG[kind];
  container.innerHTML = state[kind]
    .map((row, i) => {
      const inputs = fields
        .map(
          (f) =>
            `<input data-kind="${kind}" data-index="${i}" data-key="${f.key}" value="${escapeAttr(row[f.key])}" placeholder="${f.placeholder}" class="${f.width} border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500" />`
        )
        .join('');
      return `<div class="flex items-center gap-2">${inputs}
        <button data-remove="${kind}" data-index="${i}" class="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg flex-shrink-0" aria-label="Remove row">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
        </button></div>`;
    })
    .join('');
}

function renderAll() {
  renderRows('outcomes');
  renderRows('assessments');
  renderRows('topics');
}

// ---- Editing events --------------------------------------------------------

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.kind && el.dataset.key) {
    state[el.dataset.kind][Number(el.dataset.index)][el.dataset.key] = el.value;
  }
});

document.addEventListener('click', (e) => {
  const addBtn = e.target.closest('[data-add]');
  if (addBtn) {
    const kind = addBtn.dataset.add;
    const blank = {};
    for (const f of FIELD_CONFIG[kind]) blank[f.key] = '';
    if (kind === 'topics') blank.week = String(state.topics.length + 1);
    state[kind].push(blank);
    renderRows(kind);
    return;
  }
  const rmBtn = e.target.closest('[data-remove]');
  if (rmBtn) {
    const kind = rmBtn.dataset.remove;
    state[kind].splice(Number(rmBtn.dataset.index), 1);
    renderRows(kind);
  }
});

// ---- API call & UI state ---------------------------------------------------

const $ = (id) => document.getElementById(id);

function setLoading(on, text) {
  $('loadingState').classList.toggle('hidden', !on);
  if (text) $('loadingText').textContent = text;
  const btn = $('checkBtn');
  btn.disabled = on;
  $('checkBtnText').textContent = on ? 'Analyzing…' : 'Check Alignment';
  $('checkIcon').classList.toggle('spin', on);
}

function showError(message) {
  $('errorText').textContent = message;
  $('errorBanner').classList.remove('hidden');
}

function clearError() {
  $('errorBanner').classList.add('hidden');
}

async function runCheck() {
  clearError();
  $('matrixSection').classList.add('hidden');

  const payload = {
    courseName: $('courseName').value,
    outcomes: state.outcomes,
    assessments: state.assessments,
    topics: state.topics,
  };

  setLoading(true, 'Building alignment matrix and flagging gaps…');
  try {
    const res = await fetch('/api/syllabusmapper', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);

    lastResult = data;
    renderMatrix(data.matrix);
    renderReport(data.analysis);
    $('matrixSection').classList.remove('hidden');
    openPanel();
  } catch (err) {
    showError(err.message || 'Could not reach the server. Please try again.');
  } finally {
    setLoading(false);
  }
}

// ---- Matrix rendering ------------------------------------------------------

function strengthCell(strength) {
  const map = {
    strong: '<span class="inline-block w-3 h-3 rounded-full bg-emerald-500" title="Strong"></span>',
    partial: '<span class="inline-block w-3 h-3 rounded-full bg-amber-500" title="Partial"></span>',
  };
  return map[strength] || '<span class="inline-block w-3 h-3 rounded-full bg-gray-200" title="None"></span>';
}

function lookupStrength(outcomesArr, outcomeId) {
  const hit = (outcomesArr || []).find((o) => o.outcomeId === outcomeId);
  return hit ? hit.strength : 'none';
}

function renderMatrix(matrix) {
  const table = $('matrixTable');
  const outcomeIds = state.outcomes.map((o) => o.id || '');
  const header = `<thead><tr class="bg-gray-50 text-left">
      <th class="px-4 py-3 font-medium text-gray-600 sticky left-0 bg-gray-50">Syllabus element</th>
      ${outcomeIds.map((id) => `<th class="px-3 py-3 font-medium text-gray-600 text-center">${escapeAttr(id)}</th>`).join('')}
    </tr></thead>`;

  const topicRows = (matrix.topics || []).map((t) => {
    const label = `<span class="text-gray-400 text-xs mr-1">Wk ${escapeAttr(t.week)}</span>${escapeAttr(t.topic)}`;
    return rowHtml(label, outcomeIds, t.outcomes);
  });
  const assessRows = (matrix.assessments || []).map((a) => {
    const label = `<span class="inline-block px-1.5 py-0.5 bg-blue-50 text-blue-700 text-xs font-medium rounded mr-1">${escapeAttr(a.id)}</span>${escapeAttr(a.title)}`;
    return rowHtml(label, outcomeIds, a.outcomes);
  });

  table.innerHTML = header + `<tbody>
    <tr><td class="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 uppercase" colspan="${outcomeIds.length + 1}">Weekly topics</td></tr>
    ${topicRows.join('')}
    <tr><td class="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 uppercase" colspan="${outcomeIds.length + 1}">Assessments</td></tr>
    ${assessRows.join('')}
  </tbody>`;
}

function rowHtml(label, outcomeIds, outcomesArr) {
  return `<tr class="border-t border-gray-100">
    <td class="px-4 py-2.5 text-gray-900 sticky left-0 bg-white">${label}</td>
    ${outcomeIds.map((id) => `<td class="px-3 py-2.5 text-center">${strengthCell(lookupStrength(outcomesArr, id))}</td>`).join('')}
  </tr>`;
}

// ---- Report rendering ------------------------------------------------------

const SEV = {
  critical: { wrap: 'bg-red-50 border-red-200', title: 'text-red-800', body: 'text-red-700', dot: 'bg-red-500 gap-pulse', label: 'text-red-700' },
  minor: { wrap: 'bg-amber-50 border-amber-200', title: 'text-amber-800', body: 'text-amber-700', dot: 'bg-amber-500', label: 'text-amber-700' },
  info: { wrap: 'bg-blue-50 border-blue-200', title: 'text-blue-800', body: 'text-blue-700', dot: 'bg-blue-500', label: 'text-blue-700' },
};

function gapCard(gap) {
  const s = SEV[gap.severity] || SEV.info;
  const ids = (gap.outcomeIds || []).join(', ');
  return `<div class="${s.wrap} border rounded-lg p-4 fade-in">
      <p class="font-medium ${s.title} text-sm mb-2">${escapeAttr(gap.title)}${ids ? ` <span class="opacity-70">(${escapeAttr(ids)})</span>` : ''}</p>
      <p class="text-sm ${s.body} mb-3">${escapeAttr(gap.explanation)}</p>
      <div class="bg-white rounded-lg p-3 border ${s.wrap}">
        <p class="text-xs font-semibold text-gray-700 mb-1">💡 AI Suggestion</p>
        <p class="text-xs text-gray-600">${escapeAttr(gap.suggestion)}</p>
      </div>
    </div>`;
}

function renderReport(analysis) {
  const score = Number.isFinite(analysis.score) ? analysis.score : '—';
  const gaps = analysis.gaps || [];
  const over = analysis.overAssessed || [];
  const well = analysis.wellAligned || [];

  const gapsBySev = (sev, heading) => {
    const items = gaps.filter((g) => g.severity === sev);
    if (!items.length) return '';
    const s = SEV[sev] || SEV.info;
    return `<div><h3 class="text-sm font-semibold ${s.label} uppercase tracking-wide mb-3 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full ${s.dot}"></span>${heading}</h3>
        <div class="space-y-3">${items.map(gapCard).join('')}</div></div>`;
  };

  const overHtml = over.length
    ? `<div><h3 class="text-sm font-semibold text-purple-700 uppercase tracking-wide mb-3 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full bg-purple-500"></span>Over-assessed Outcomes</h3>
        <div class="space-y-2">${over.map((o) => `<div class="bg-purple-50 border border-purple-200 rounded-lg p-3 fade-in">
          <p class="text-sm font-medium text-purple-800">${escapeAttr(o.outcomeId)} — ${escapeAttr(o.assessmentCount)} assessments</p>
          <p class="text-sm text-purple-700 mt-1">${escapeAttr(o.explanation)}</p>
          <p class="text-xs text-gray-600 mt-2">💡 ${escapeAttr(o.suggestion)}</p></div>`).join('')}</div></div>`
    : '';

  const wellHtml = well.length
    ? `<div><h3 class="text-sm font-semibold text-emerald-700 uppercase tracking-wide mb-3 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full bg-emerald-500"></span>Well Aligned</h3>
        <div class="space-y-2">${well.map((w) => `<div class="bg-emerald-50 border border-emerald-200 rounded-lg p-3 flex items-start gap-3 fade-in">
          <svg class="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
          <p class="text-sm text-emerald-800"><strong>${escapeAttr(w.outcomeId)}</strong> — ${escapeAttr(w.note)}</p></div>`).join('')}</div></div>`
    : '';

  $('reportBody').innerHTML = `
    <div class="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl p-5 border border-indigo-100">
      <div class="flex items-center justify-between">
        <div><p class="text-sm text-gray-600 mb-1">Overall Constructive Alignment</p>
          <p class="text-3xl font-bold text-indigo-700">${score}${typeof score === 'number' ? '%' : ''}</p></div>
        <div class="w-16 h-16 rounded-full border-4 border-indigo-200 flex items-center justify-center text-indigo-400 text-xl font-bold">AI</div>
      </div>
      <p class="text-xs text-gray-500 mt-2">${escapeAttr(analysis.summary || '')}</p>
    </div>
    ${gapsBySev('critical', 'Critical Gaps')}
    ${gapsBySev('minor', 'Minor Gaps')}
    ${gapsBySev('info', 'Notes')}
    ${overHtml}
    ${wellHtml}`;
}

// ---- Panel & init ----------------------------------------------------------

function openPanel() {
  $('aiPanel').classList.remove('hidden');
  $('aiOverlay').classList.remove('hidden');
}

function closePanel() {
  $('aiPanel').classList.add('hidden');
  $('aiOverlay').classList.add('hidden');
}

$('checkBtn').addEventListener('click', runCheck);
$('openReportBtn').addEventListener('click', openPanel);
$('closePanelBtn').addEventListener('click', closePanel);
$('aiOverlay').addEventListener('click', closePanel);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePanel();
});

renderAll();






