// MOBILE TOUCH CURSOR MODE

(() => {
    let enabled = false;
    let active = false;

    const button = document.createElement('button');
    button.textContent = 'Cursor: OFF';
    button.setAttribute('aria-pressed', 'false');

    mobileControls.append(button);

    const overlay = document.createElement('div');

    Object.assign(overlay.style, {
        position: 'absolute',
        zIndex: '100',
        touchAction: 'none',
        display: 'none',
        cursor: 'crosshair'
    });

    const line = document.createElement('div');

    Object.assign(line.style, {
        position: 'absolute',
        top: '0',
        bottom: '0',
        borderLeft: '1px dashed #dddddd',
        pointerEvents: 'none',
        display: 'none'
    });

    const popup = document.createElement('div');

    Object.assign(popup.style, {
        position: 'fixed',
        background: 'rgba(15,15,15,0.96)',
        border: '1px solid #555',
        borderRadius: '6px',
        padding: '10px',
        color: '#ffffff',
        fontSize: '12px',
        lineHeight: '1.6',
        pointerEvents: 'none',
        zIndex: '99999',
        maxWidth: '85vw',
        maxHeight: '40vh',
        overflow: 'hidden',
        display: 'none'
    });

    overlay.append(line);
    document.body.append(popup);

    function hideCursor() {
        line.style.display = 'none';
        popup.style.display = 'none';
    }

    function syncOverlay() {
        const graph = document.querySelector('#graph');

        if (
            !enabled ||
            !mobile.matches ||
            !graph ||
            !graph._fullLayout ||
            !graph.data?.length
        ) {
            overlay.style.display = 'none';
            hideCursor();
            return;
        }

        const layout = graph._fullLayout;
        const x = layout.xaxis;
        const y = layout.yaxis;

        graph.style.position = 'relative';

        if (overlay.parentElement !== graph) {
            graph.append(overlay);
        }

        Object.assign(overlay.style, {
            left: `${x._offset}px`,
            top: `${y._offset}px`,
            width: `${x._length}px`,
            height: `${y._length}px`,
            display: 'block'
        });
    }

    function interpolate(xs, ys, t) {
        if (!xs.length) return null;

        if (t < xs[0] || t > xs[xs.length - 1]) {
            return null;
        }

        let lo = 0;
        let hi = xs.length - 1;

        while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);

            if (xs[mid] <= t) {
                lo = mid;
            } else {
                hi = mid;
            }
        }

        if (xs[lo] === t || xs[hi] === xs[lo]) {
            return ys[lo];
        }

        const f = (t - xs[lo]) /
                  (xs[hi] - xs[lo]);

        return ys[lo] + f * (ys[hi] - ys[lo]);
    }

    function updateCursor(event) {
        const graph = document.querySelector('#graph');

        if (!graph?._fullLayout) return;

        const rect = overlay.getBoundingClientRect();

        const px = Math.max(
            0,
            Math.min(
                rect.width,
                event.clientX - rect.left
            )
        );

        const axis = graph._fullLayout.xaxis;

        const t = axis.p2l(px);

        line.style.left = `${px}px`;
        line.style.display = 'block';

        popup.replaceChildren();

        const heading = document.createElement('div');

        heading.textContent = `${t.toFixed(6)} s`;
        heading.style.fontWeight = 'bold';
        heading.style.marginBottom = '6px';

        popup.append(heading);

        const entries = [...selected.values()];

        graph.data.forEach((trace, index) => {
            const value = interpolate(
                trace.x,
                trace.y,
                t
            );

            const entry = entries[index];

            const unit = entry
                ? measurement(entry.c).unit
                : '';

            const row = document.createElement('div');

            row.style.color =
                trace.line?.color || '#ffffff';

            row.textContent =
                `${trace.name}: ` +
                (
                    value === null
                    ? 'N/A'
                    : `${Number(value).toPrecision(6)} ${unit}`
                );

            popup.append(row);
        });

        popup.style.display = 'block';

        const width = popup.offsetWidth;
        const height = popup.offsetHeight;

        let left = event.clientX - width / 2;
        let top = event.clientY - height - 35;

        if (top < 8) {
            top = event.clientY + 35;
        }

        left = Math.max(
            8,
            Math.min(
                window.innerWidth - width - 8,
                left
            )
        );

        top = Math.max(
            8,
            Math.min(
                window.innerHeight - height - 8,
                top
            )
        );

        popup.style.left = `${left}px`;
        popup.style.top = `${top}px`;
    }

    overlay.addEventListener('pointerdown', event => {
        event.preventDefault();
        event.stopPropagation();

        active = true;

        overlay.setPointerCapture(event.pointerId);

        updateCursor(event);
    });

    overlay.addEventListener('pointermove', event => {
        if (!active) return;

        event.preventDefault();
        event.stopPropagation();

        updateCursor(event);
    });

    overlay.addEventListener('pointerup', event => {
        active = false;

        if (overlay.hasPointerCapture(event.pointerId)) {
            overlay.releasePointerCapture(
                event.pointerId
            );
        }
    });

    overlay.addEventListener('pointercancel', () => {
        active = false;
        hideCursor();
    });

    button.onclick = () => {
        enabled = !enabled;

        button.textContent = enabled
            ? 'Cursor: ON'
            : 'Cursor: OFF';

        button.classList.toggle('active', enabled);

        button.setAttribute(
            'aria-pressed',
            String(enabled)
        );

        active = false;

        closeMobilePanels();
        hideCursor();
        syncOverlay();
    };

    window.addEventListener('resize', () => {
        hideCursor();
        syncOverlay();
    });

    mobile.addEventListener('change', () => {
        enabled = false;
        active = false;

        button.textContent = 'Cursor: OFF';
        button.classList.remove('active');
        button.setAttribute('aria-pressed', 'false');

        hideCursor();
        syncOverlay();
    });

    setInterval(() => {
        if (enabled) syncOverlay();
    }, 300);

})();
