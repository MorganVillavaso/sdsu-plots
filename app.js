
'use strict';

const API = 'https://sdsu-plots-api.g6nvnz24c5.workers.dev';
const $ = s => document.querySelector(s);

const dialog = $('#test-dialog');
const search = $('#test-search');
const results = $('.no-tests');
const count = $('.test-count');

const mobile = window.matchMedia('(max-width: 950px)');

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

    if (text !== undefined) {
        e.textContent = text;
    }

    if (cls) {
        e.className = cls;
    }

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
    closeMobilePanels();

    previousFocus = document.activeElement;
    search.value = '';

    dialog.showModal();

    if (!mobile.matches) {
        search.focus();
    }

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

// SHOW UNUSED CHANNELS

const showUnused = el('input');

showUnused.type = 'checkbox';
showUnused.checked = false;
showUnused.style.width = 'auto';
showUnused.style.accentColor = '#d52840';

const unusedLabel = el('label');

unusedLabel.style.display = 'flex';
unusedLabel.style.alignItems = 'center';
unusedLabel.style.gap = '8px';
unusedLabel.style.marginTop = '12px';
unusedLabel.style.fontSize = '13px';
unusedLabel.style.cursor = 'pointer';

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

    dialog.close();
    closeMobilePanels();

    manifest = null;
    selected.clear();
    cache.clear();
    range = null;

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

function measurement(c) {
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
            selected.delete(c.id);

            renderChannels();
            renderPicked();
            draw();
        };

        picked.append(b);
    }

    updateMobileCounts();
}

// BINARY DATA DOWNLOAD

async function binary(id, file) {
    const key = id + '/' + file;

    if (cache.has(key)) {
        return cache.get(key);
    }

    const promise = (async () => {
        const r = await get(
            `/data/${encodeURIComponent(id)}/` +
            file.split('/').map(encodeURIComponent).join('/')
        );

        let buf = await r.arrayBuffer();

        const bytes = new Uint8Array(buf);

        if (bytes[0] === 31 && bytes[1] === 139) {
            if (typeof DecompressionStream === 'undefined') {
                throw Error(
                    'This browser does not support gzip decompression. Update your browser or iOS.'
                );
            }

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

        const x = [];
        const y = [];

        for (let i = 0; i < buf.byteLength; i += 16) {
            x.push(d.getFloat64(i, true));
            y.push(d.getFloat64(i + 8, true));
        }

        return { x, y };

    })();

    cache.set(key, promise);

    const cacheLimit = mobile.matches ? 30 : 100;

    if (cache.size > cacheLimit) {
        cache.delete(cache.keys().next().value);
    }

    try {
        return await promise;

    } catch (e) {
        cache.delete(key);
        throw e;
    }
}

// FULL RESOLUTION ON ZOOM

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

            axisLayout[
                i === 1 ? 'yaxis' : 'yaxis' + i
            ] = {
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
                })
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

                        line: {
                            color,
                            width: small ? 1.2 : 1.4
                        },

                        hovertemplate:
                            `%{x:.6f} s<br>` +
                            `%{y:.6g} ${a.unit}` +
                            `<extra>${label(c)}</extra>`
                    }
                };
            })
        );

        if (
            rev !== revision ||
            g !== generation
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

                    hoverformat: '.6f',

                    showspikes: true,
                    spikemode: 'across',
                    spikesnap: 'cursor',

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

                hovermode: 'x unified',

                hoverlabel: {
                    bgcolor: '#111',

                    font: {
                        color: '#eee',
                        size: small ? 10 : 12
                    }
                },

                dragmode: small ? 'pan' : 'zoom',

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
    closeMobilePanels();

    if (manifest && selected.size) {
        draw();
    }
});

updateMobileCounts();
