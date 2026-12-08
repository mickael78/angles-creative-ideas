// The page's behavior. AI text is untrusted, so everything is written with textContent, never innerHTML.
import { angleToMarkdown, buildMarkdown, slugify } from './markdown.js';

const $ = (id) => document.getElementById(id);
const els = {
  form: $('angle-form'),
  topic: $('topic'),
  submit: $('submit'),
  tries: $('tries'),
  message: $('message'),
  results: $('results'),
  title: $('results-title'),
  previewNote: $('preview-note'),
  cards: $('cards'),
  copyAll: $('copy-all'),
  download: $('download'),
};
const GROUPS = ['purpose', 'audience', 'voice'];
const FIELDS = [
  ['Premise', 'premise'],
  ['The take', 'take'],
  ['Hook', 'hook'],
  ['Risk', 'risk'],
];

let current = null; // { topic, angles } of the latest result

init();

async function init() {
  try {
    const [options, status] = await Promise.all([getJson('/api/options'), getJson('/api/status')]);
    for (const group of GROUPS) fillSelect($(group), options[group]);
    showTries(status.remaining, status.limit);
  } catch {
    els.submit.disabled = true;
    showMessage('error', "The page couldn't load its options. Please refresh and try again.");
  }
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function fillSelect(select, group) {
  select.replaceChildren(
    ...group.options.map((o) => {
      const option = document.createElement('option');
      option.value = o.id;
      option.textContent = o.label;
      option.selected = o.id === group.default;
      return option;
    })
  );
}

// ---------- Submitting ----------

els.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const topic = els.topic.value.trim();
  if (!topic) {
    showMessage('info', 'Please enter a topic first.');
    els.topic.focus();
    return;
  }

  setBusy(true);
  hideMessage();
  try {
    const res = await fetch('/api/angles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        purpose: $('purpose').value,
        audience: $('audience').value,
        voice: $('voice').value,
      }),
    });
    handleResponse(await res.json(), topic);
  } catch {
    showMessage('error', 'Something went wrong. Please try again.');
  } finally {
    setBusy(false);
  }
});

function handleResponse(data, topic) {
  if (typeof data.remaining === 'number') showTries(data.remaining, data.limit);

  switch (data.status) {
    case 'ok':
      showResults(topic, data.angles, Boolean(data.preview));
      break;
    case 'too_vague':
      showMessage('info', data.message || 'Please try a more specific topic.');
      break;
    case 'limit':
      showMessage('warn', data.message);
      break;
    default:
      showMessage('error', data.message || 'Something went wrong. Please try again.');
  }
}

function setBusy(busy) {
  els.submit.disabled = busy;
  els.submit.textContent = busy ? 'Writing 18 angles… (10–20 seconds)' : 'Get angles';
}

// ---------- Messages and counter ----------

function showMessage(kind, text) {
  els.message.className = `message ${kind}`;
  els.message.textContent = text;
  els.message.hidden = false;
}

function hideMessage() {
  els.message.hidden = true;
}

function showTries(remaining, limit) {
  els.tries.textContent = `${remaining} of ${limit} tries left today`;
}

// ---------- Results ----------

function showResults(topic, angles, preview) {
  current = { topic, angles };
  els.title.textContent = `Angles on: ${topic}`;
  els.previewNote.hidden = !preview;
  els.cards.replaceChildren(...angles.map(buildCard));
  els.results.hidden = false;
  els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function buildCard(angle, index) {
  const card = document.createElement('article');
  card.className = 'card';

  const head = document.createElement('div');
  head.className = 'card-head';
  const num = document.createElement('span');
  num.className = 'card-num';
  num.textContent = `${index + 1}.`;
  const name = document.createElement('h3');
  name.textContent = String(angle.name ?? '');
  const lens = document.createElement('span');
  lens.className = 'lens';
  lens.textContent = String(angle.lens ?? '');
  head.append(num, name, lens);

  const list = document.createElement('dl');
  for (const [label, key] of FIELDS) {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(angle[key] ?? '');
    wrap.append(dt, dd);
    list.append(wrap);
  }

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'secondary small copy-one';
  copy.textContent = 'Copy';
  copy.addEventListener('click', () => copyText(angleToMarkdown(angle, index), copy));

  card.append(head, list, copy);
  return card;
}

// ---------- Copy and download ----------

els.copyAll.addEventListener('click', () => {
  if (current) copyText(buildMarkdown(current.topic, current.angles), els.copyAll);
});

els.download.addEventListener('click', () => {
  if (!current) return;
  const blob = new Blob([buildMarkdown(current.topic, current.angles)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `angles-${slugify(current.topic)}.md`;
  link.click();
  URL.revokeObjectURL(url);
});

async function copyText(text, button) {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => (button.textContent = original), 1500);
}
