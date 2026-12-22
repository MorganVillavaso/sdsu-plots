
'use strict';

const API = 'https://sdsu-plots-api.g6nvnz24c5.workers.dev';
const $ = s => document.querySelector(s);

const dialog = $('#test-dialog');
const search = $('#test-search');
const results = $('.no-tests');
const count = $('.test-count');

let tests = [];
let manifest = null;
let selected = new Map();
let generation = 0;
let revision = 0;
let timer;
let previousFocus;
let range = null;

const cache = new Map();

async function get(path) {
  const r = await fetch(API + path);
  if (!r.ok) throw Error(`HTTP ${r.status}: ${path}`);
  return r;
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function showTests() {
  results.replaceChildren();
  count.textContent = `${tests.length} tests`;

  for (const t of tests.filter(t =>
    t.name.toLowerCase().includes(search.value.toLowerCase())
  )) {
    const b = el('button', undefined, 'test-item');

    b.append(
      el('strong', t.name),
      el('small', `${t.channels} channels`)
    );

    b.onclick = () => openTest(t);
    results.append(b);
  }

  if (!results.children.length) {
    results.textContent = 'No matching tests.';
  }
}

async function openTests() {
  previousFocus = document.activeElement;
  search.value = '';
  dialog.showModal();
  search.focus();

  results.textContent = 'Loading tests…';

  try {
    const loaded = [];
    let cursor;

    do {
      const p = await (
        await get('/tests' + (
          cursor ? '?cursor=' + encodeURIComponent(cursor) : ''
        ))
      ).json();

      loaded.push(...p.tests);
      cursor = p.nextCursor;
    } while (cursor);

    tests = loaded;
    showTests();

  } catch (e) {
    results.textContent = e.message;
  }
}

$('#open-menu').onclick = openTests;
$('#open-center').onclick = openTests;
$('#close-menu').onclick = () => dialog.close();

search.oninput = showTests;

dialog.addEventListener('close', () => previousFocus?.focus());

const channelSearch = $('.search-wrap input');
const channelList = el('div', undefined, 'channel-list');

$('.channels .sidebar-note').replaceWith(channelList);

const mode = el('select');
mode.setAttribute('aria-label', 'Channel type');

for (const [v, t] of [
  ['scaled', 'Scaled'],
  ['raw', 'Raw'],
  ['all', 'All channels']
]) {
  const o = el('option', t);
  o.value = v;
  mode.append(o);
}

mode.disabled = true;

$('.search-wrap').append(mode);

channelSearch.oninput = mode.onchange = renderChannels;

const picked = el('div', undefined, 'picked-list');

$('.plotted .sidebar-note').replaceWith(picked);

const colors = [
  '#ff5268',
  '#55b9ff',
  '#68df9a',
  '#ffca65',
  '#bda0ff',
  '#ff9866',
  '#55e0de',
  '#e4a4d4'
];

async function openTest(t) {
  const g = ++generation;
  ++revision;

  clearTimeout(timer);
  dialog.close();

  manifest = null;
  selected.clear();
  cache.clear();
  range = null;

  channelList.replaceChildren();
  picked.replaceChildren();

  $('.channels h2 span').textContent = '0';
  $('.plotted h2 span').textContent = '0';

  channelSearch.disabled = mode.disabled = true;

  const area = $('.plot');

  area.replaceChildren(el('p', 'Loading test…'));

  try {
    const m = await (
      await get(`/data/${encodeURIComponent(t.id)}/manifest.json`)
    ).json();

    if (g !== generation) return;

    manifest = m;

    channelSearch.disabled = mode.disabled = false;
    channelSearch.value = '';
    mode.value = 'scaled';

    area.replaceChildren();

    const heading = el('h2', m.name, 'plot-title');

    const status = el(
      'div',
      'Select channels to plot.',
      'plot-status'
    );

    status.id = 'plot-status';

    const graph = el('div', undefined, 'graph');
    graph.id = 'graph';

    area.append(heading, status, graph);

    renderChannels();
    renderPicked();

  } catch (e) {
    if (g === generation) {
      area.replaceChildren(el('p', e.message));
    }
  }
}

function label(c) {
  return `${c.name} (${c.mode})`;
}

function renderChannels() {
  channelList.replaceChildren();

  if (!manifest) return;

  const q = channelSearch.value.toLowerCase();

  const cs = manifest.channels.filter(c =>
    (mode.value === 'all' || c.mode === mode.value) &&
    `${c.name} ${c.column} ${c.group}`.toLowerCase().includes(q)
  );

  $('.channels h2 span').textContent = cs.length;

  for (const group of ['PT', 'LC', 'TC']) {
    const items = cs.filter(c => c.group === group);

    if (!items.length) continue;

    channelList.append(el('h3', group, 'group-title'));

    for (const c of items) {
      const b = el('button', label(c), 'channel-button');

      b.title = c.column;

      b.setAttribute(
        'aria-pressed',
        String(selected.has(c.id))
      );

      b.onclick = () => {
        if (selected.has(c.id)) {
          selected.delete(c.id);
        } else {
          selected.set(c.id, {
            c,
            color: colors[selected.size % colors.length]
          });
        }

        renderChannels();
        renderPicked();
        draw();
      };

      channelList.append(b);
    }
  }
}

function renderPicked() {
  picked.replaceChildren();

  $('.plotted h2 span').textContent = selected.size;

  for (const { c, color } of selected.values()) {
    const b = el(
      'button',
      `${label(c)} ×`,
      'picked-button'
    );

    b.style.borderLeft = `4px solid ${color}`;

    b.onclick = () => {
      selected.delete(c.id);

      renderChannels();
      renderPicked();
      draw();
    };

    picked.append(b);
  }
}

async function binary(id, file) {
  const key = id + '/' + file;

  if (cache.has(key)) {
    return cache.get(key);
  }

  const promise = (async () => {
    const r = await get(
      `/data/${encodeURIComponent(id)}/${file
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`
    );

    let buf = await r.arrayBuffer();

    const bytes = new Uint8Array(buf);

    if (bytes[0] === 31 && bytes[1] === 139) {
      buf = await new Response(
        new Blob([buf])
          .stream()
          .pipeThrough(new DecompressionStream('gzip'))
      ).arrayBuffer();
    }

    if (buf.byteLength % 16) {
      throw Error('Invalid binary chunk');
    }

    const d = new DataView(buf);
    const x = [];
    const y = [];

    for (let i = 0; i < buf.byteLength; i += 16) {
      x.push(d.getFloat64(i, true));
      y.push(d.getFloat64(i + 8, true));
    }

    return { x, y };
  })();

  cache.set(key, promise);

  if (cache.size > 100) {
    cache.delete(cache.keys().next().value);
  }

  try {
    return await promise;
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

async function traceData(id, c, r) {
  const chunks = r
    ? c.chunks.filter(k =>
        k.end >= r[0] && k.start <= r[1]
      )
    : [];

  if (
    !r ||
    chunks.reduce((n, k) => n + k.count, 0) > 300000
  ) {
    return {
      ...await binary(id, c.overview),
      detail: false
    };
  }

  const parts = await Promise.all(
    chunks.map(k => binary(id, k.file))
  );

  const points = [];

  for (const p of parts) {
    for (let i = 0; i < p.x.length; i++) {
      if (p.x[i] >= r[0] && p.x[i] <= r[1]) {
        points.push([p.x[i], p.y[i]]);
      }
    }
  }

  points.sort((a, b) => a[0] - b[0]);

  return {
    x: points.map(p => p[0]),
    y: points.map(p => p[1]),
    detail: true
  };
}

async function draw() {
  const rev = ++revision;
  const g = generation;
  const m = manifest;
  const r = range && [...range];

  const graph = $('#graph');
  const status = $('#plot-status');

  if (!m || !graph) return;

  if (!window.Plotly) {
    status.textContent = 'Plotly failed to load.';
    return;
  }

  if (!selected.size) {
    Plotly.purge(graph);
    graph.replaceChildren();
    status.textContent = 'Select channels to plot.';
    return;
  }

  status.textContent = 'Loading channels…';

  try {
    const entries = [...selected.values()];

    const data = await Promise.all(
      entries.map(async ({ c, color }) => {
        const d = await traceData(m.id, c, r);

        return {
          detail: d.detail,
          trace: {
            x: d.x,
            y: d.y,
            name: label(c),
            type: 'scattergl',
            mode: 'lines',
            line: {
              color,
              width: 1.4
            },
            hovertemplate:
              `%{x:.6f} s<br>%{y:.6g} ${c.unit}<extra></extra>`
          }
        };
      })
    );

    if (rev !== revision || g !== generation) return;

    await Plotly.react(
      graph,
      data.map(d => d.trace),
      {
        paper_bgcolor: '#1e1e1e',
        plot_bgcolor: '#1e1e1e',

        font: {
          color: '#eee'
        },

        margin: {
          l: 65,
          r: 20,
          t: 20,
          b: 65
        },

        xaxis: {
          title: 'Time since recording start (s)',
          gridcolor: '#383838',
          ...(r ? { range: r } : { autorange: true })
        },

        yaxis: {
          title: 'Recorded value (mixed units)',
          gridcolor: '#383838',
          autorange: true
        },

        hovermode: 'closest',
        dragmode: 'zoom',
        showlegend: false,

        legend: {
          orientation: 'h'
        },

        uirevision: String(g)
      },
      {
        responsive: true,
        scrollZoom: true,
        displaylogo: false
      }
    );

    if (rev !== revision || g !== generation) return;

    status.textContent = data.every(d => d.detail)
      ? 'Full-resolution samples in view'
      : 'Overview data • Zoom in for full resolution';

    graph.removeAllListeners('plotly_relayout');

    graph.on('plotly_relayout', e => {
      if (e['xaxis.autorange']) {
        range = null;

      } else if (
        e['xaxis.range[0]'] !== undefined &&
        e['xaxis.range[1]'] !== undefined
      ) {
        range = [
          Number(e['xaxis.range[0]']),
          Number(e['xaxis.range[1]'])
        ];

      } else if (Array.isArray(e['xaxis.range'])) {
        range = e['xaxis.range'].map(Number);

      } else {
        return;
      }

      clearTimeout(timer);
      timer = setTimeout(draw, 250);
    });

  } catch (e) {
    if (rev === revision && g === generation) {
      status.textContent = 'Plot error: ' + e.message;
    }
  }
}
