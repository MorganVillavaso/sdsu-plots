
'use strict';

const API = 'https://sdsu-plots-api.g6nvnz24c5.workers.dev';
const $ = s => document.querySelector(s);
const mobile = window.matchMedia('(max-width: 950px)');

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
let mobileNavigating = false;
let mobileYRanges = {};
let cursorState = null;
let cursorFrame = 0;

const cache = new Map();
const downloads = new Map();
const cursorLoads = new Map();
const failedChunks = new Map();

async function get(path) {
    const metadata =
        path.startsWith('/tests') ||
        path.includes('manifest.json');

    const url = API + path + (
        metadata
            ? (path.includes('?') ? '&' : '?') +
              '_fresh=' + Date.now()
            : ''
    );

    const r = await fetch(url, {
        cache: metadata ? 'no-store' : 'default'
    });

    if (!r.ok) {
        throw Error(`HTTP ${r.status}: ${path}`);
    }

    return r;
}

function el(tag, text, cls) {
    const e = document.createElement(tag);

    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;

    return e;
}

// TEST SELECTION

function showTests() {
    results.replaceChildren();
    count.textContent = `${tests.length} tests`;

    const q = search.value.toLowerCase();

    for (const t of tests.filter(t =>
        t.name.toLowerCase().includes(q)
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
    dismissCursor();
    closeMobilePanels();

    previousFocus = document.activeElement;
    search.value = '';

    dialog.showModal();

    if (!mobile.matches) search.focus();

    results.textContent = 'Loading tests…';

    try {
        const loaded = [];
        let cursor;

        do {
            const p = await (
                await get('/tests' + (
                    cursor
                        ? '?cursor=' + encodeURIComponent(cursor)
                        : ''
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

dialog.addEventListener('close', () => {
    previousFocus?.focus();
});

// CHANNEL CONTROLS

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

const showUnused = el('input');

showUnused.type = 'checkbox';
showUnused.checked = false;
showUnused.style.width = 'auto';
showUnused.style.accentColor = '#d52840';

const unusedLabel = el('label');

Object.assign(unusedLabel.style, {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginTop: '12px',
    fontSize: '13px',
    cursor: 'pointer'
});

unusedLabel.append(
    showUnused,
    document.createTextNode('Show unused channels')
);

$('.search-wrap').append(unusedLabel);

showUnused.onchange = renderChannels;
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

// OPEN TEST

async function openTest(t) {
    const g = ++generation;

    ++revision;
    clearTimeout(timer);

    dismissCursor();
    dialog.close();
    closeMobilePanels();

    manifest = null;
    selected.clear();
    cache.clear();
    downloads.clear();
    cursorLoads.clear();
    failedChunks.clear();

    range = null;
    mobileYRanges = {};
    mobileNavigating = false;

    channelList.replaceChildren();
    picked.replaceChildren();

    $('.channels h2 span').textContent = '0';
    $('.plotted h2 span').textContent = '0';

    channelSearch.disabled = mode.disabled = true;

    updateMobileCounts();

    const area = $('.plot');
    const oldGraph = $('#graph');

    if (oldGraph && oldGraph._fullLayout) {
        Plotly.purge(oldGraph);
    }

    area.classList.remove('has-graph');

    area.replaceChildren(
        el('p', 'Loading test…')
    );

    try {
        const m = await (
            await get(
                `/data/${encodeURIComponent(t.id)}/manifest.json`
            )
        ).json();

        if (g !== generation) return;

        manifest = m;

        channelSearch.disabled = mode.disabled = false;
        channelSearch.value = '';
        mode.value = 'scaled';

        area.replaceChildren();
        area.classList.add('has-graph');

        const heading = el(
            'h2',
            m.name,
            'plot-title'
        );

        const status = el(
            'div',
            'Select channels to plot.',
            'plot-status'
        );

        status.id = 'plot-status';

        const graph = el(
            'div',
            undefined,
            'graph'
        );

        graph.id = 'graph';

        area.append(heading, status, graph);

        renderChannels();
        renderPicked();

        if (mobile.matches) {
            toggleMobilePanel(
                mobileChannelsPanel,
                mobileChannelsButton
            );
        }

    } catch (e) {
        if (g === generation) {
            area.classList.remove('has-graph');

            area.replaceChildren(
                el('p', e.message)
            );
        }
    }
}

function label(c) {
    return `${c.name} (${c.mode})`;
}

function nextColor() {
    const used = new Set(
        [...selected.values()].map(v => v.color)
    );

    return colors.find(c => !used.has(c)) ||
        colors[selected.size % colors.length];
}

function renderChannels() {
    channelList.replaceChildren();

    if (!manifest) return;

    const q = channelSearch.value.toLowerCase();

    const cs = manifest.channels.filter(c =>
        (showUnused.checked || !/unused/i.test(c.name)) &&
        (mode.value === 'all' ||
         c.mode === mode.value) &&
        `${c.name} ${c.column} ${c.group}`
            .toLowerCase()
            .includes(q)
    );

    $('.channels h2 span').textContent = cs.length;

    for (const group of ['PT', 'LC', 'TC']) {
        const items = cs.filter(c => c.group === group);

        if (!items.length) continue;

        channelList.append(
            el('h3', group, 'group-title')
        );

        for (const c of items) {
            const b = el(
                'button',
                label(c),
                'channel-button'
            );

            b.title = c.column;

            b.setAttribute(
                'aria-pressed',
                String(selected.has(c.id))
            );

            b.onclick = () => {
                dismissCursor();

                if (selected.has(c.id)) {
                    selected.delete(c.id);
                } else {
                    selected.set(c.id, {
                        c,
                        color: nextColor()
                    });
                }

                renderChannels();
                renderPicked();
                draw();
            };

            channelList.append(b);
        }
    }

    updateMobileCounts();
}

// MEASUREMENT UNITS
// Operator-defined units take priority.
// Units change labels only, never recorded values.

function measurement(c) {
    const override =
        typeof c.unitOverride === 'string'
            ? c.unitOverride.trim()
            : '';

    if (override) {
        const known = {
            psi: ['psi', 'Pressure (PSI)', 'PSI'],
            gpm: ['gpm', 'Volumetric Flow (GPM)', 'GPM'],
            v: ['V', 'Voltage (V)', 'V'],
            a: ['A', 'Current (A)', 'A'],
            '°c': ['C', 'Temperature (°C)', '°C'],
            lbf: ['lbf', 'Force (lbf)', 'lbf'],
            '%': ['percent', 'Percentage (%)', '%']
        };

        const key = override.toLowerCase();

        const match = Object.prototype.hasOwnProperty.call(
            known, key
        ) ? known[key] : null;

        if (match) {
            return {
                key: match[0],
                title: match[1],
                unit: match[2]
            };
        }

        return {
            key: 'other:' + override,
            title: `Recorded value (${override})`,
            unit: override
        };
    }

    // Automatic fallback for existing tests.

    const col = c.column || '';
    const n = Number(col.split('_').pop());

    if (c.group === 'TC') {
        return {
            key: 'C',
            title: 'Temperature (°C)',
            unit: '°C'
        };
    }

    if (c.group === 'LC') {
        return {
            key: 'lbf',
            title: 'Force (lbf)',
            unit: 'lbf'
        };
    }

    if (c.group === 'PT' && c.mode === 'raw') {
        return n >= 64
            ? {
                key: 'A',
                title: 'Current (A)',
                unit: 'A'
            }
            : {
                key: 'V',
                title: 'Voltage (V)',
                unit: 'V'
            };
    }

    if (c.group === 'PT' && c.mode === 'scaled') {
        const name = c.name.trim();

        if (/^(Fuel Turbine|Ox Turbine)$/i.test(name)) {
            return {
                key: 'gpm',
                title: 'Volumetric Flow (GPM)',
                unit: 'GPM'
            };
        }

        if (
            /^psi$/i.test(c.unit || '') ||
            /^(?:Fuel Supply|Ox Supply|Fuel Pilot|Ox Pilot|Fuel Tank [12]|Ox Tank (?:[12]|Top)|Fuel Feed|Ox Feed|Purge|Fuel Fill Tank|Main Fuel Line|Main Ox Line|Chamber (?:Bottom|Left|Right|Top)|Engine (?:Dome|Chamber)|Regen IN\s*[12]?|Regen Out)$/i.test(name)
        ) {
            return {
                key: 'psi',
                title: 'Pressure (PSI)',
                unit: 'PSI'
            };
        }
    }

    const unit = c.unit || 'unverified';

    return {
        key: 'other:' + unit,

        title: unit === 'Scaled'
            ? 'Scaled value (unit unverified)'
            : `Recorded value (${unit})`,

        unit: unit === 'Scaled'
            ? 'unit unverified'
            : unit
    };
}

// DYNAMIC Y AXES

function axesFor(entries) {
    const axes = new Map();

    for (const { c, color } of [...entries].reverse()) {
        const m = measurement(c);

        if (!axes.has(m.key)) {
            axes.set(m.key, {
                ...m,
                color,
                index: axes.size + 1
            });
        }
    }

    return axes;
}

function renderPicked() {
    picked.replaceChildren();

    $('.plotted h2 span').textContent = selected.size;

    const axes = axesFor([...selected.values()]);

    for (const { c, color } of selected.values()) {
        const a = axes.get(measurement(c).key);

        const b = el(
            'button',
            `y${a.index} · ${label(c)} ×`,
            'picked-button'
        );

        b.style.borderLeft = `4px solid ${color}`;

        b.onclick = () => {
            dismissCursor();
            selected.delete(c.id);
            renderChannels();
            renderPicked();
            draw();
        };

        picked.append(b);
    }

    updateMobileCounts();
}

// FAST BINARY CACHE

function cacheKey(id, file) {
    return id + '/' + file;
}

function cachedBinary(id, file) {
    const key = cacheKey(id, file);

    if (!cache.has(key)) return null;

    const data = cache.get(key);

    cache.delete(key);
    cache.set(key, data);

    return data;
}

function trimCache() {
    const maxBytes = mobile.matches
        ? 96 * 1024 * 1024
        : 256 * 1024 * 1024;

    let total = 0;

    for (const data of cache.values()) {
        total += data.x.byteLength + data.y.byteLength;
    }

    while (total > maxBytes && cache.size > 1) {
        const key = cache.keys().next().value;
        const data = cache.get(key);

        total -= data.x.byteLength + data.y.byteLength;

        cache.delete(key);
    }
}

async function binary(id, file) {
    const key = cacheKey(id, file);

    const existing = cachedBinary(id, file);

    if (existing) return existing;

    if (downloads.has(key)) {
        return downloads.get(key);
    }

    const currentGeneration = generation;

    const promise = (async () => {
        const r = await get(
            `/data/${encodeURIComponent(id)}/` +
            file.split('/').map(encodeURIComponent).join('/')
        );

        let buf = await r.arrayBuffer();

        const bytes = new Uint8Array(buf);

        if (bytes[0] === 31 && bytes[1] === 139) {
            buf = await new Response(
                new Blob([buf])
                    .stream()
                    .pipeThrough(
                        new DecompressionStream('gzip')
                    )
            ).arrayBuffer();
        }

        if (buf.byteLength % 16) {
            throw Error('Invalid binary chunk');
        }

        const d = new DataView(buf);

        const length = buf.byteLength / 16;

        const x = new Float64Array(length);
        const y = new Float64Array(length);

        for (let i = 0; i < length; i++) {
            x[i] = d.getFloat64(i * 16, true);
            y[i] = d.getFloat64(i * 16 + 8, true);
        }

        const data = { x, y };

        if (currentGeneration === generation) {
            cache.set(key, data);
            trimCache();
        }

        return data;
    })();

    downloads.set(key, promise);

    try {
        return await promise;

    } finally {
        if (downloads.get(key) === promise) {
            downloads.delete(key);
        }
    }
}

// GRAPH DATA

async function traceData(id, c, r) {
    const chunks = r
        ? c.chunks.filter(k =>
            k.end >= r[0] &&
            k.start <= r[1]
        )
        : [];

    const sampleLimit = mobile.matches
        ? 150000
        : 300000;

    if (
        !r ||
        chunks.reduce((n, k) => n + k.count, 0) > sampleLimit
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
            if (
                p.x[i] >= r[0] &&
                p.x[i] <= r[1]
            ) {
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

// PLOT RENDERING

async function draw() {
    const rev = ++revision;
    const g = generation;
    const m = manifest;
    const r = range && [...range];

    const graph = $('#graph');
    const status = $('#plot-status');

    if (!m || !graph) return;

    dismissCursor();

    if (!selected.size) {
        if (graph._fullLayout) {
            Plotly.purge(graph);
        }

        graph.replaceChildren();

        status.textContent =
            'Select channels to plot.';

        return;
    }

    status.textContent = 'Loading channels…';

    try {
        const entries = [...selected.values()];
        const axes = axesFor(entries);
        const axisLayout = {};

        const small = mobile.matches;
        const extra = axes.size - 1;

        const step = Math.min(
            small ? 0.13 : 0.105,
            0.40 / Math.max(1, extra)
        );

        const left = step * Math.floor(extra / 2);

        const right =
            1 - step * Math.ceil(extra / 2);

        for (const a of axes.values()) {
            const i = a.index;

            const side =
                i === 1 || i % 2 === 1
                    ? 'left'
                    : 'right';

            const position = side === 'left'
                ? left - step * Math.floor((i - 1) / 2)
                : right + step * Math.floor((i - 2) / 2);

            const key =
                i === 1 ? 'yaxis' : 'yaxis' + i;

            axisLayout[key] = {
                title: {
                    text: small ? a.unit : a.title,

                    font: {
                        color: a.color,
                        size: small ? 11 : 14
                    },

                    standoff: small ? 4 : 8
                },

                tickfont: {
                    color: a.color,
                    size: small ? 10 : 12
                },

                autorange: true,
                showgrid: i === 1,
                gridcolor: '#383838',
                zeroline: false,
                automargin: true,
                side,

                ...(i === 1 ? {} : {
                    overlaying: 'y',
                    anchor: 'free',

                    position: Math.max(
                        0,
                        Math.min(1, position)
                    )
                }),

                ...(small && mobileYRanges[key]
                    ? {
                        range: mobileYRanges[key],
                        autorange: false
                    }
                    : {})
            };
        }

        const data = await Promise.all(
            entries.map(async ({ c, color }) => {
                const d = await traceData(m.id, c, r);

                const a = axes.get(
                    measurement(c).key
                );

                return {
                    detail: d.detail,

                    trace: {
                        x: d.x,
                        y: d.y,

                        name: label(c),

                        type: 'scattergl',
                        mode: 'lines',

                        yaxis: a.index === 1
                            ? 'y'
                            : 'y' + a.index,

                        showlegend: false,
                        hoverinfo: 'skip',

                        meta: {
                            unit: a.unit,
                            detail: d.detail,
                            channelId: c.id
                        },

                        line: {
                            color,
                            width: small ? 1.2 : 1.4
                        }
                    }
                };
            })
        );

        if (
            rev !== revision ||
            g !== generation ||
            mobileNavigating
        ) return;

        await Plotly.react(
            graph,

            data.map(d => d.trace),

            {
                paper_bgcolor: '#1e1e1e',
                plot_bgcolor: '#1e1e1e',

                autosize: true,

                font: {
                    color: '#eee',
                    size: small ? 10 : 12
                },

                margin: {
                    l: small ? 48 : 85,
                    r: small
                        ? (extra ? 48 : 12)
                        : (extra ? 85 : 20),
                    t: small ? 32 : 20,
                    b: small ? 48 : 85
                },

                xaxis: {
                    domain: [left, right],

                    showspikes: false,

                    title: {
                        text: small
                            ? 'Time (s)'
                            : 'Time since recording start (s)',

                        standoff: small ? 6 : 15
                    },

                    automargin: true,
                    gridcolor: '#383838',

                    ...(r
                        ? { range: r }
                        : { autorange: true }
                    )
                },

                ...axisLayout,

                hovermode: false,

                dragmode: small ? false : 'zoom',

                showlegend: false,

                uirevision:
                    String(g) + ':' +
                    [...axes.keys()].join('|')
            },

            {
                responsive: true,
                scrollZoom: !small,
                displaylogo: false,

                displayModeBar: small ? true : 'hover',

                modeBarButtonsToRemove: [
                    'lasso2d',
                    'select2d'
                ]
            }
        );

        if (
            rev !== revision ||
            g !== generation
        ) return;

        status.textContent = data.every(d => d.detail)
            ? 'Full-resolution graph and cursor'
            : 'Overview graph • Full-resolution cursor';

        graph.removeAllListeners('plotly_relayout');

        graph.on('plotly_relayout', e => {
            if (mobileNavigating) return;

            dismissCursor();

            if (e['xaxis.autorange']) {
                range = null;
                mobileYRanges = {};

            } else if (
                e['xaxis.range[0]'] !== undefined &&
                e['xaxis.range[1]'] !== undefined
            ) {
                range = [
                    Number(e['xaxis.range[0]']),
                    Number(e['xaxis.range[1]'])
                ];

            } else if (
                Array.isArray(e['xaxis.range'])
            ) {
                range = e['xaxis.range'].map(Number);

            } else {
                return;
            }

            clearTimeout(timer);

            timer = setTimeout(draw, 250);
        });

        installCursorEvents(graph);

    } catch (e) {
        if (
            rev === revision &&
            g === generation
        ) {
            status.textContent =
                'Plot error: ' + e.message;
        }
    }
}

// MOBILE INTERFACE

const mobileControls = el(
    'div',
    undefined,
    'mobile-controls'
);

const mobileChannelsButton = el(
    'button',
    '☰ Channels'
);

const mobilePlottedButton = el(
    'button',
    'Plotted (0)'
);

const mobileChannelsPanel = $('.channels');
const mobilePlottedPanel = $('.plotted');

mobileChannelsButton.setAttribute(
    'aria-expanded',
    'false'
);

mobilePlottedButton.setAttribute(
    'aria-expanded',
    'false'
);

mobileControls.append(
    mobileChannelsButton,
    mobilePlottedButton
);

$('.workspace').after(mobileControls);

function updateMobileCounts() {
    mobileChannelsButton.textContent =
        '☰ Channels';

    mobilePlottedButton.textContent =
        `Plotted (${selected.size})`;
}

function closeMobilePanels() {
    mobileChannelsPanel.classList.remove('mobile-open');
    mobilePlottedPanel.classList.remove('mobile-open');

    mobileChannelsButton.classList.remove('active');
    mobilePlottedButton.classList.remove('active');

    mobileChannelsButton.setAttribute(
        'aria-expanded',
        'false'
    );

    mobilePlottedButton.setAttribute(
        'aria-expanded',
        'false'
    );
}

function toggleMobilePanel(panel, button) {
    dismissCursor();

    const wasOpen = panel.classList.contains('mobile-open');

    closeMobilePanels();

    if (!wasOpen) {
        panel.classList.add('mobile-open');
        button.classList.add('active');

        button.setAttribute(
            'aria-expanded',
            'true'
        );
    }
}

mobileChannelsButton.onclick = () => {
    toggleMobilePanel(
        mobileChannelsPanel,
        mobileChannelsButton
    );
};

mobilePlottedButton.onclick = () => {
    toggleMobilePanel(
        mobilePlottedPanel,
        mobilePlottedButton
    );
};

$('.plot').addEventListener('pointerdown', () => {
    if (mobile.matches) {
        closeMobilePanels();
    }
});

let resizeTimer;

window.addEventListener('resize', () => {
    dismissCursor();

    if (!mobile.matches) {
        closeMobilePanels();
    }

    clearTimeout(resizeTimer);

    resizeTimer = setTimeout(() => {
        const graph = $('#graph');

        if (graph && graph._fullLayout) {
            Plotly.Plots.resize(graph);
        }
    }, 150);
});

mobile.addEventListener('change', () => {
    dismissCursor();
    closeMobilePanels();

    mobileYRanges = {};

    if (manifest && selected.size) {
        draw();
    }
});

// CUSTOM CURSOR ELEMENTS

const cursorPopup = el('div');
const cursorLine = el('div');
const cursorHeading = el('div');
const cursorReadings = el('div');
const cursorClose = el('button', '×');
const cursorNote = el('div');

const cursorRows = new Map();

Object.assign(cursorPopup.style, {
    position: 'fixed',
    display: 'none',
    zIndex: '10000',
    background: 'rgba(17,17,17,0.97)',
    border: '1px solid #555',
    borderRadius: '7px',
    padding: '10px 12px',
    color: '#eee',
    fontSize: '12px',
    lineHeight: '1.6',
    maxWidth: '85vw',
    maxHeight: '65vh',
    overflowY: 'auto',
    boxShadow: '0 4px 15px #0006',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    fontVariantNumeric: 'tabular-nums'
});

Object.assign(cursorLine.style, {
    position: 'fixed',
    display: 'none',
    zIndex: '9999',
    width: '0',
    borderLeft: '1px dashed #bbb',
    pointerEvents: 'none'
});

Object.assign(cursorHeading.style, {
    fontWeight: 'bold',
    marginBottom: '6px',
    paddingRight: '25px'
});

Object.assign(cursorNote.style, {
    color: '#999',
    fontSize: '10px',
    marginTop: '7px'
});

cursorClose.type = 'button';

cursorClose.setAttribute(
    'aria-label',
    'Dismiss readings'
);

Object.assign(cursorClose.style, {
    position: 'absolute',
    right: '4px',
    top: '2px',
    width: '30px',
    height: '30px',
    border: 'none',
    background: 'transparent',
    color: '#eee',
    fontSize: '22px',
    cursor: 'pointer',
    display: 'none'
});

cursorPopup.append(
    cursorHeading,
    cursorReadings,
    cursorNote,
    cursorClose
);

document.body.append(
    cursorLine,
    cursorPopup
);

function dismissCursor() {
    cursorState = null;

    if (cursorFrame) {
        cancelAnimationFrame(cursorFrame);
        cursorFrame = 0;
    }

    cursorPopup.style.display = 'none';
    cursorLine.style.display = 'none';
}

cursorClose.onclick = dismissCursor;

const cursorStyle = el('style');

cursorStyle.textContent = `
    #graph .nsewdrag {
        cursor: crosshair !important;
    }

    @media (max-width: 950px) {
        #graph {
            touch-action: none;
        }
    }
`;

document.head.append(cursorStyle);

// CURSOR GEOMETRY

function graphInfo(graph) {
    if (
        !graph ||
        !graph._fullLayout ||
        !graph.data?.length
    ) {
        return null;
    }

    const xa = graph._fullLayout.xaxis;
    const ya = graph._fullLayout.yaxis;

    if (!xa || !ya) return null;

    const rect = graph.getBoundingClientRect();

    return {
        graph,
        xa,
        ya,
        left: rect.left + xa._offset,
        top: rect.top + ya._offset,
        width: xa._length,
        height: ya._length
    };
}

function inside(info, x, y) {
    return (
        x >= info.left &&
        x <= info.left + info.width &&
        y >= info.top &&
        y <= info.top + info.height
    );
}

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

// NEAREST ORIGINAL RECORDED SAMPLE
// No interpolation, averaging, or downsampling.
// Returns an actual stored sensor measurement.

function nearestSample(xs, ys, time) {
    if (!xs || !ys || !xs.length) return null;

    if (
        time < xs[0] ||
        time > xs[xs.length - 1]
    ) {
        return null;
    }

    if (xs.length === 1) {
        return ys[0];
    }

    let lo = 0;
    let hi = xs.length - 1;

    while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);

        if (xs[mid] <= time) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    const distanceLo = Math.abs(time - xs[lo]);
    const distanceHi = Math.abs(xs[hi] - time);

    return distanceLo <= distanceHi
        ? ys[lo]
        : ys[hi];
}

// FIND ORIGINAL DATA CHUNKS

function findChunks(channel, time) {
    const chunks = channel.chunks || [];

    if (!chunks.length) return null;

    let lo = 0;
    let hi = chunks.length;

    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);

        if (chunks[mid].end < time) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }

    if (lo >= chunks.length) return null;

    const current = chunks[lo];

    if (time >= current.start) {
        return {
            index: lo,
            files: [current.file]
        };
    }

    if (lo === 0) return null;

    return {
        index: lo,
        files: [
            chunks[lo - 1].file,
            current.file
        ]
    };
}

// SYNCHRONOUS FULL-RESOLUTION LOOKUP
// Always selects the closest original sample.

function cachedReading(testId, channel, time) {
    const target = findChunks(channel, time);

    if (!target) {
        return {
            ready: true,
            value: null,
            target: null
        };
    }

    const parts = target.files.map(
        file => cachedBinary(testId, file)
    );

    if (parts.some(p => !p)) {
        return {
            ready: false,
            target
        };
    }

    if (parts.length === 1) {
        return {
            ready: true,
            value: nearestSample(
                parts[0].x,
                parts[0].y,
                time
            ),
            target
        };
    }

    const a = parts[0];
    const b = parts[1];

    if (!a.x.length || !b.x.length) {
        return {
            ready: true,
            value: null,
            target
        };
    }

    const i = a.x.length - 1;

    return {
        ready: true,
        value: nearestSample(
            [a.x[i], b.x[0]],
            [a.y[i], b.y[0]],
            time
        ),
        target
    };
}

// DOWNLOAD MISSING CHUNKS ONLY

function requestChunk(testId, file) {
    const key = cacheKey(testId, file);

    if (
        cache.has(key) ||
        cursorLoads.has(key)
    ) return;

    const failedAt = failedChunks.get(key);

    if (
        failedAt &&
        Date.now() - failedAt < 5000
    ) return;

    const g = generation;

    const promise = binary(testId, file);

    cursorLoads.set(key, promise);

    promise.then(() => {
        if (g === generation) {
            failedChunks.delete(key);
        }

    }).catch(error => {
        if (g === generation) {
            failedChunks.set(key, Date.now());
        }

        console.error('Cursor download:', error);

    }).finally(() => {
        if (cursorLoads.get(key) === promise) {
            cursorLoads.delete(key);
        }

        if (
            g === generation &&
            cursorState
        ) {
            scheduleCursorUpdate();
        }
    });
}

// PREFETCH NEIGHBORING CHUNKS

function prefetchNeighbors(testId, channel, target) {
    if (!target) return;

    const chunks = channel.chunks || [];

    const candidates = [
        chunks[target.index - 1],
        chunks[target.index + 1]
    ];

    const maxBackground = mobile.matches ? 4 : 8;

    for (const chunk of candidates) {
        if (!chunk) continue;

        if (downloads.size >= maxBackground) {
            break;
        }

        requestChunk(testId, chunk.file);
    }
}

// REUSE EXISTING POPUP ROWS

let cursorSignature = '';

function ensureCursorRows(entries) {
    const signature =
        generation + ':' +
        entries
            .map(({ c, color }) => `${c.id}:${color}`)
            .join('|');

    if (signature === cursorSignature) return;

    cursorSignature = signature;

    cursorRows.clear();
    cursorReadings.replaceChildren();

    for (const { c, color } of entries) {
        const row = el('div');
        const swatch = el('span');
        const reading = el('span');

        Object.assign(row.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginTop: '4px'
        });

        Object.assign(swatch.style, {
            display: 'inline-block',
            width: '16px',
            height: '3px',
            flexShrink: '0',
            background: color
        });

        row.append(swatch, reading);
        cursorReadings.append(row);

        cursorRows.set(c.id, reading);
    }
}

// POSITION POPUP

function positionCursorPopup(state) {
    const { px, y, isTouch } = state;

    const w = cursorPopup.offsetWidth;
    const h = cursorPopup.offsetHeight;

    let popupX;
    let popupY;

    if (isTouch) {
        popupX = px + 18;
        popupY = y - h - 28;

        if (popupX + w > window.innerWidth - 8) {
            popupX = px - w - 18;
        }

        if (popupY < 8) {
            popupY = y + 28;
        }

    } else {
        popupX = px + 20;
        popupY = y - h / 2;

        if (popupX + w > window.innerWidth - 8) {
            popupX = px - w - 20;
        }
    }

    cursorPopup.style.left = `${
        clamp(
            popupX,
            8,
            Math.max(8, window.innerWidth - w - 8)
        )
    }px`;

    cursorPopup.style.top = `${
        clamp(
            popupY,
            8,
            Math.max(8, window.innerHeight - h - 8)
        )
    }px`;
}

// UPDATE CURSOR AT DISPLAY FRAME RATE

function scheduleCursorUpdate() {
    if (cursorFrame) return;

    cursorFrame = requestAnimationFrame(() => {
        cursorFrame = 0;
        updateCursorReadings();
    });
}

function updateCursorReadings() {
    const state = cursorState;

    if (
        !state ||
        !manifest ||
        state.generation !== generation ||
        dialog.open
    ) return;

    const entries = [...selected.values()];

    ensureCursorRows(entries);

    cursorHeading.textContent =
        `Time: ${state.time.toFixed(6)} s`;

    let loading = false;
    let unavailable = false;

    const missing = [];
    const prefetch = [];

    for (const { c } of entries) {
        const reading = cursorRows.get(c.id);

        if (!reading) continue;

        const unit = measurement(c).unit;

        const result = cachedReading(
            state.testId,
            c,
            state.time
        );

        if (result.ready) {
            const value = result.value;

            const formatted =
                value === null ||
                !Number.isFinite(value)
                    ? 'N/A'
                    : `${Number(value).toPrecision(8)} ${unit}`;

            const text = `${label(c)}: ${formatted}`;

            if (reading.textContent !== text) {
                reading.textContent = text;
            }

            prefetch.push({
                channel: c,
                target: result.target
            });

        } else {
            const failed = result.target.files.some(file => {
                const key = cacheKey(state.testId, file);
                const at = failedChunks.get(key);

                return !cache.has(key) &&
                    at &&
                    Date.now() - at < 5000;
            });

            if (failed) {
                unavailable = true;

                reading.textContent =
                    `${label(c)}: Data unavailable`;

            } else {
                loading = true;

                reading.textContent =
                    `${label(c)}: Loading…`;
            }

            for (const file of result.target.files) {
                if (!cache.has(cacheKey(state.testId, file))) {
                    missing.push(file);
                }
            }
        }
    }

    // Prioritize data required at the cursor timestamp.

    for (const file of missing) {
        requestChunk(state.testId, file);
    }

    // Prefetch neighboring chunks for smooth movement.

    if (!loading) {
        for (const item of prefetch) {
            prefetchNeighbors(
                state.testId,
                item.channel,
                item.target
            );
        }
    }

    cursorNote.textContent = loading
        ? 'Downloading original samples…'
        : unavailable
            ? 'Some original samples unavailable'
            : 'Full-resolution data · Nearest recorded sample to cursor';

    positionCursorPopup(state);
}

// DISPLAY FLOATING CURSOR

function showCursor(info, x, y, isTouch) {
    if (dialog.open || !manifest) {
        dismissCursor();
        return;
    }

    const px = clamp(
        x,
        info.left,
        info.left + info.width
    );

    const time = info.xa.p2l(px - info.left);

    if (!Number.isFinite(time)) return;

    cursorState = {
        generation,
        testId: manifest.id,
        time,
        px,
        y,
        isTouch
    };

    Object.assign(cursorLine.style, {
        display: 'block',
        left: `${px}px`,
        top: `${info.top}px`,
        height: `${info.height}px`
    });

    cursorPopup.style.display = 'block';

    cursorPopup.style.pointerEvents =
        isTouch ? 'auto' : 'none';

    cursorClose.style.display =
        isTouch ? 'block' : 'none';

    scheduleCursorUpdate();
}

// GRAPH-SPECIFIC INTERACTION

const installedGraphs = new WeakSet();

function installCursorEvents(graph) {
    if (installedGraphs.has(graph)) return;

    installedGraphs.add(graph);

    let gesture = null;
    let touchActive = false;
    let navigationUsed = false;

    let pendingFrame = 0;
    let pendingUpdate = null;
    let navigationPromise = Promise.resolve();

    // DESKTOP MOUSE

    graph.addEventListener('pointermove', event => {
        if (
            mobile.matches ||
            event.pointerType === 'touch'
        ) return;

        const info = graphInfo(graph);

        if (
            !info ||
            event.buttons ||
            !inside(
                info,
                event.clientX,
                event.clientY
            )
        ) {
            dismissCursor();
            return;
        }

        showCursor(
            info,
            event.clientX,
            event.clientY,
            false
        );

    }, { passive: true });

    graph.addEventListener('pointerleave', () => {
        if (!mobile.matches) {
            dismissCursor();
        }
    });

    graph.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse') {
            dismissCursor();
        }
    });

    // TWO-FINGER GEOMETRY

    function midpoint(a, b) {
        return {
            x: (a.clientX + b.clientX) / 2,
            y: (a.clientY + b.clientY) / 2
        };
    }

    function distance(a, b) {
        return Math.max(
            1,
            Math.hypot(
                a.clientX - b.clientX,
                a.clientY - b.clientY
            )
        );
    }

    function startNavigation(info, touches) {
        const a = touches[0];
        const b = touches[1];

        clearTimeout(timer);
        ++revision;

        mobileNavigating = true;
        navigationUsed = true;

        gesture = {
            info,
            center: midpoint(a, b),
            distance: distance(a, b),
            xRange: [...info.xa.range],
            yRanges: {}
        };

        for (const [key, axis] of Object.entries(
            graph._fullLayout
        )) {
            if (
                /^yaxis\d*$/.test(key) &&
                Array.isArray(axis.range)
            ) {
                gesture.yRanges[key] = [...axis.range];
            }
        }

        dismissCursor();
    }

    function navigationUpdate(touches) {
        if (!gesture) return null;

        const a = touches[0];
        const b = touches[1];

        const center = midpoint(a, b);

        const scale = clamp(
            gesture.distance / distance(a, b),
            0.0001,
            10000
        );

        const info = gesture.info;

        const xr = gesture.xRange;
        const xSpan = xr[1] - xr[0];

        const anchorX =
            (gesture.center.x - info.left) /
            info.width;

        const newXSpan = xSpan * scale;

        const shiftX =
            (center.x - gesture.center.x) /
            info.width * newXSpan;

        const xAnchor =
            xr[0] + anchorX * xSpan;

        const xMin =
            xAnchor -
            anchorX * newXSpan -
            shiftX;

        const update = {
            'xaxis.range': [
                xMin,
                xMin + newXSpan
            ],
            'xaxis.autorange': false
        };

        for (const [key, yr] of Object.entries(
            gesture.yRanges
        )) {
            const ySpan = yr[1] - yr[0];

            const anchorY =
                1 -
                (gesture.center.y - info.top) /
                info.height;

            const newYSpan = ySpan * scale;

            const shiftY =
                (center.y - gesture.center.y) /
                info.height * newYSpan;

            const yAnchor =
                yr[0] + anchorY * ySpan;

            const yMin =
                yAnchor -
                anchorY * newYSpan +
                shiftY;

            update[`${key}.range`] = [
                yMin,
                yMin + newYSpan
            ];

            update[`${key}.autorange`] = false;
        }

        return update;
    }

    function applyNavigation(update) {
        if (!update) return;

        navigationPromise = navigationPromise
            .then(() => {
                if (!graph.isConnected) return;
                return Plotly.relayout(graph, update);
            })
            .catch(console.error);
    }

    function intercept(event) {
        if (event.cancelable) {
            event.preventDefault();
        }

        event.stopImmediatePropagation();
    }

    // IOS TOUCH START

    graph.addEventListener('touchstart', event => {
        if (!mobile.matches || dialog.open) return;

        const info = graphInfo(graph);

        if (!info || !event.touches.length) return;

        const touch = event.touches[0];

        if (
            !touchActive &&
            !inside(
                info,
                touch.clientX,
                touch.clientY
            )
        ) return;

        intercept(event);

        closeMobilePanels();

        if (!touchActive) {
            navigationUsed = false;
        }

        touchActive = true;

        if (event.touches.length >= 2) {
            startNavigation(info, event.touches);
            return;
        }

        if (!navigationUsed) {
            showCursor(
                info,
                touch.clientX,
                touch.clientY,
                true
            );
        }

    }, {
        capture: true,
        passive: false
    });

    // IOS TOUCH MOVE

    graph.addEventListener('touchmove', event => {
        if (!mobile.matches || !touchActive) return;

        intercept(event);

        const info = graphInfo(graph);

        if (!info) return;

        if (event.touches.length >= 2) {
            if (!gesture) {
                startNavigation(info, event.touches);
            }

            pendingUpdate =
                navigationUpdate(event.touches);

            if (!pendingFrame) {
                pendingFrame = requestAnimationFrame(() => {
                    pendingFrame = 0;

                    if (pendingUpdate) {
                        applyNavigation(pendingUpdate);
                        pendingUpdate = null;
                    }
                });
            }

            return;
        }

        if (navigationUsed) return;

        const touch = event.touches[0];

        if (touch) {
            showCursor(
                info,
                touch.clientX,
                touch.clientY,
                true
            );
        }

    }, {
        capture: true,
        passive: false
    });

    // IOS TOUCH END

    function finishTouch() {
        touchActive = false;

        if (pendingFrame) {
            cancelAnimationFrame(pendingFrame);
            pendingFrame = 0;
        }

        if (pendingUpdate) {
            applyNavigation(pendingUpdate);
            pendingUpdate = null;
        }

        if (navigationUsed) {
            dismissCursor();

            const currentGeneration = generation;

            navigationPromise.finally(() => {
                if (
                    currentGeneration !== generation ||
                    !graph.isConnected ||
                    !graph._fullLayout
                ) return;

                mobileNavigating = false;

                range = [
                    ...graph._fullLayout.xaxis.range
                ];

                mobileYRanges = {};

                for (const [key, axis] of Object.entries(
                    graph._fullLayout
                )) {
                    if (
                        /^yaxis\d*$/.test(key) &&
                        Array.isArray(axis.range)
                    ) {
                        mobileYRanges[key] = [...axis.range];
                    }
                }

                clearTimeout(timer);
                timer = setTimeout(draw, 250);
            });
        }

        gesture = null;
        navigationUsed = false;
    }

    graph.addEventListener('touchend', event => {
        if (!touchActive) return;

        intercept(event);

        if (event.touches.length === 0) {
            finishTouch();
        }

    }, {
        capture: true,
        passive: false
    });

    graph.addEventListener('touchcancel', () => {
        if (touchActive) {
            finishTouch();
        }

        dismissCursor();
    });
}

// DISMISS CURSOR OUTSIDE GRAPH

document.addEventListener('pointerdown', event => {
    if (cursorPopup.contains(event.target)) return;

    const graph = $('#graph');

    if (!graph || !graph.contains(event.target)) {
        dismissCursor();
    }

}, { passive: true });

window.addEventListener('blur', dismissCursor);

// INITIALIZE

updateMobileCounts();

// AUTOMATIC PEAK AND VALLEY SNAPPING

const SNAP_RADIUS = 5;
const SNAP_VERTICAL_RADIUS = 25;

const originalShowCursor = showCursor;
const originalUpdateReadings = updateCursorReadings;
const originalDismissCursor = dismissCursor;

const snapDot = el('div');

Object.assign(snapDot.style, {
    position: 'fixed',
    display: 'none',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    border: '2px solid white',
    transform: 'translate(-50%, -50%)',
    pointerEvents: 'none',
    zIndex: '9999'
});

document.body.append(snapDot);

dismissCursor = function () {
    snapDot.style.display = 'none';
    originalDismissCursor();
};

function snapLowerBound(xs, time) {
    let lo = 0;
    let hi = xs.length;

    while (lo < hi) {
        const mid = (lo + hi) >>> 1;

        if (xs[mid] < time) {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }

    return lo;
}

showCursor = function (info, x, y, isTouch) {
    originalShowCursor(info, x, y, isTouch);

    if (!cursorState || !manifest) return;

    cursorState.snapInput = {
        info,
        x,
        y,
        radius: isTouch ? 10 : SNAP_RADIUS,
        verticalRadius: isTouch
            ? 40
            : SNAP_VERTICAL_RADIUS
    };
};

function findAutomaticSnap(state) {
    const input = state.snapInput;

    if (!input || !manifest) return null;

    const {
        info,
        x,
        y,
        radius,
        verticalRadius
    } = input;

    if (!info.graph.isConnected) return null;

    const px = clamp(
        x - info.left,
        0,
        info.width
    );

    const a = info.xa.p2l(
        Math.max(0, px - radius)
    );

    const b = info.xa.p2l(
        Math.min(info.width, px + radius)
    );

    const low = Math.min(a, b);
    const high = Math.max(a, b);

    if (
        !Number.isFinite(low) ||
        !Number.isFinite(high)
    ) {
        return null;
    }

    const layout = info.graph._fullLayout;
    const rect = info.graph.getBoundingClientRect();

    let closestChannel = null;
    let closestDistance = Infinity;
    let loading = false;

    for (const trace of info.graph.data) {
        const id = trace.meta?.channelId;
        const entry = selected.get(id);

        if (!entry) continue;

        const c = entry.c;

        const axisName = trace.yaxis || 'y';

        const axisKey = axisName === 'y'
            ? 'yaxis'
            : 'yaxis' + axisName.slice(1);

        const ya = layout[axisKey];

        if (!ya) continue;

        const chunks = c.chunks.filter(
            k => k.end >= low &&
                 k.start <= high
        );

        let maximum = null;
        let minimum = null;
        let nearest = null;
        let nearestDistance = Infinity;

        for (const chunk of chunks) {
            const part = cachedBinary(
                state.testId,
                chunk.file
            );

            if (!part) {
                loading = true;

                requestChunk(
                    state.testId,
                    chunk.file
                );

                continue;
            }

            const xs = part.x;
            const ys = part.y;

            const start = snapLowerBound(xs, low);

            for (
                let i = start;
                i < xs.length && xs[i] <= high;
                i++
            ) {
                if (!Number.isFinite(ys[i])) {
                    continue;
                }

                const sx =
                    info.left +
                    info.xa.l2p(xs[i]);

                const sy =
                    rect.top +
                    ya._offset +
                    ya.l2p(ys[i]);

                if (!inside(info, sx, sy)) {
                    continue;
                }

                const point = {
                    time: xs[i],
                    value: ys[i],
                    channel: c,
                    color: entry.color,
                    px: sx,
                    py: sy
                };

                if (
                    !maximum ||
                    point.value > maximum.value ||
                    (
                        point.value === maximum.value &&
                        Math.abs(sx - x) <
                        Math.abs(maximum.px - x)
                    )
                ) {
                    maximum = point;
                }

                if (
                    !minimum ||
                    point.value < minimum.value ||
                    (
                        point.value === minimum.value &&
                        Math.abs(sx - x) <
                        Math.abs(minimum.px - x)
                    )
                ) {
                    minimum = point;
                }

                const dx = sx - x;
                const dy = sy - y;

                const distance =
                    dx * dx + dy * dy;

                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearest = point;
                }
            }
        }

        if (
            nearest &&
            nearestDistance < closestDistance
        ) {
            closestDistance = nearestDistance;

            closestChannel = {
                maximum,
                minimum,
                nearest
            };
        }
    }

    if (loading) {
        return {
            best: null,
            loading: true
        };
    }

    if (!closestChannel) {
        return {
            best: null,
            loading: false
        };
    }

    const {
        maximum,
        minimum,
        nearest
    } = closestChannel;

    const maxDistance = maximum
        ? Math.abs(maximum.py - y)
        : Infinity;

    const minDistance = minimum
        ? Math.abs(minimum.py - y)
        : Infinity;

    let best = null;

    if (
        maxDistance <= verticalRadius ||
        minDistance <= verticalRadius
    ) {
        if (maxDistance <= minDistance) {
            best = {
                ...maximum,
                snapType: 'Maximum'
            };
        } else {
            best = {
                ...minimum,
                snapType: 'Minimum'
            };
        }
    } else if (
        closestDistance <=
        verticalRadius * verticalRadius
    ) {
        best = {
            ...nearest,
            snapType: 'Nearest sample'
        };
    }

    return {
        best,
        loading: false
    };
}

updateCursorReadings = function () {
    const state = cursorState;

    snapDot.style.display = 'none';

    if (
        !state ||
        !state.snapInput ||
        !manifest ||
        state.generation !== generation ||
        dialog.open
    ) {
        originalUpdateReadings();
        return;
    }

    const { info, x } = state.snapInput;

    const normalPx = clamp(
        x,
        info.left,
        info.left + info.width
    );

    state.px = normalPx;

    state.time = info.xa.p2l(
        normalPx - info.left
    );

    const result = findAutomaticSnap(state);

    const best = result?.loading
        ? null
        : result?.best;

    if (best) {
        state.time = best.time;
        state.px = best.px;

        Object.assign(snapDot.style, {
            display: 'block',
            left: `${best.px}px`,
            top: `${best.py}px`,
            background: best.color
        });
    }

    cursorLine.style.left =
        `${state.px}px`;

    originalUpdateReadings();

    if (best) {
        const reading = cursorRows.get(
            best.channel.id
        );

        if (reading) {
            reading.textContent =
                `${label(best.channel)}: ` +
                `${best.value.toPrecision(8)} ` +
                measurement(best.channel).unit;
        }

        cursorNote.textContent +=
            ` · ${best.snapType} snap · ` +
            best.channel.name;

    } else if (result?.loading) {
        cursorNote.textContent +=
            ' · Checking nearby samples';
    }

    positionCursorPopup(state);
};

cursorClose.onclick = dismissCursor;

window.addEventListener('blur', dismissCursor);

// END AUTOMATIC PEAK AND VALLEY SNAPPING
