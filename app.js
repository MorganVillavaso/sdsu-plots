// CUSTOM DESKTOP AND IOS PLOT INTERACTION

(() => {
    'use strict';

    const popup = document.createElement('div');
    const line = document.createElement('div');
    const readings = document.createElement('div');
    const heading = document.createElement('div');
    const close = document.createElement('button');

    Object.assign(popup.style, {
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
        pointerEvents: 'none'
    });

    Object.assign(line.style, {
        position: 'fixed',
        display: 'none',
        zIndex: '9999',
        width: '0',
        borderLeft: '1px dashed #bbb',
        pointerEvents: 'none'
    });

    Object.assign(heading.style, {
        fontWeight: 'bold',
        marginBottom: '6px',
        paddingRight: '25px'
    });

    close.textContent = '×';
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss readings');

    Object.assign(close.style, {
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

    popup.append(heading, readings, close);
    document.body.append(line, popup);

    const style = document.createElement('style');

    style.textContent = `
        #graph .hoverlayer {
            display: none !important;
        }

        #graph .nsewdrag {
            cursor: crosshair !important;
        }

        @media (max-width: 950px) {
            #graph {
                touch-action: none;
            }
        }
    `;

    document.head.append(style);

    let gesture = null;
    let touchActive = false;
    let navigationUsed = false;

    function dismiss() {
        popup.style.display = 'none';
        line.style.display = 'none';
    }

    close.addEventListener('click', dismiss);

    function graphInfo() {
        const graph = document.getElementById('graph');

        if (
            !graph ||
            !graph._fullLayout ||
            !graph.data ||
            !graph.data.length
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

    function interpolate(xs, ys, time) {
        if (!xs || !ys || !xs.length) return null;

        if (
            time < xs[0] ||
            time > xs[xs.length - 1]
        ) {
            return null;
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

        if (xs[hi] === xs[lo]) {
            return ys[lo];
        }

        const f =
            (time - xs[lo]) /
            (xs[hi] - xs[lo]);

        return ys[lo] + f * (ys[hi] - ys[lo]);
    }

    function showCursor(info, x, y, isTouch) {
        const px = clamp(
            x,
            info.left,
            info.left + info.width
        );

        const time = info.xa.p2l(px - info.left);

        if (!Number.isFinite(time)) return;

        Object.assign(line.style, {
            display: 'block',
            left: `${px}px`,
            top: `${info.top}px`,
            height: `${info.height}px`
        });

        heading.textContent =
            `Time: ${time.toFixed(6)} s`;

        readings.replaceChildren();

        const entries = [...selected.values()];

        const status =
            document.getElementById('plot-status');

        const approximate =
            /overview/i.test(status?.textContent || '');

        info.graph.data.forEach((trace, index) => {
            const value = interpolate(
                trace.x,
                trace.y,
                time
            );

            const entry = entries[index];

            const unit = entry
                ? measurement(entry.c).unit
                : '';

            const row = document.createElement('div');
            const swatch = document.createElement('span');
            const text = document.createElement('span');

            Object.assign(row.style, {
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginTop: '4px'
            });

            Object.assign(swatch.style, {
                width: '16px',
                height: '3px',
                flexShrink: '0',
                background: trace.line?.color || '#fff'
            });

            const formatted =
                value === null || !Number.isFinite(value)
                    ? 'N/A'
                    : `${Number(value).toPrecision(6)} ${unit}`;

            text.textContent =
                `${trace.name}: ${formatted}`;

            row.append(swatch, text);
            readings.append(row);
        });

        const note = document.createElement('div');

        note.textContent = approximate
            ? 'Approximate · overview data'
            : 'Interpolated at cursor time';

        Object.assign(note.style, {
            color: '#999',
            fontSize: '10px',
            marginTop: '7px'
        });

        readings.append(note);

        popup.style.display = 'block';
        popup.style.pointerEvents =
            isTouch ? 'auto' : 'none';

        close.style.display =
            isTouch ? 'block' : 'none';

        const w = popup.offsetWidth;
        const h = popup.offsetHeight;

        let popupX;
        let popupY;

        if (isTouch) {
            // Keep readings above the finger.

            popupX = px + 18;
            popupY = y - h - 28;

            if (popupX + w > window.innerWidth - 8) {
                popupX = px - w - 18;
            }

            if (popupY < 8) {
                popupY = y + 28;
            }

        } else {
            // Desktop popup follows both mouse axes.

            popupX = px + 20;
            popupY = y - h / 2;

            if (popupX + w > window.innerWidth - 8) {
                popupX = px - w - 20;
            }
        }

        popup.style.left = `${
            clamp(
                popupX,
                8,
                Math.max(8, window.innerWidth - w - 8)
            )
        }px`;

        popup.style.top = `${
            clamp(
                popupY,
                8,
                Math.max(8, window.innerHeight - h - 8)
            )
        }px`;
    }

    // DESKTOP MOUSE INTERACTION

    document.addEventListener('pointermove', event => {
        if (
            event.pointerType !== 'mouse' ||
            mobile.matches
        ) return;

        const info = graphInfo();

        if (
            !info ||
            event.buttons ||
            !inside(info, event.clientX, event.clientY)
        ) {
            dismiss();
            return;
        }

        showCursor(
            info,
            event.clientX,
            event.clientY,
            false
        );

    }, { passive: true });

    // IOS TWO-FINGER NAVIGATION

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

        gesture = {
            graph: info.graph,
            info,
            center: midpoint(a, b),
            distance: distance(a, b),
            xRange: [...info.xa.range],
            yRanges: {}
        };

        for (const [key, axis] of Object.entries(
            info.graph._fullLayout
        )) {
            if (
                /^yaxis\d*$/.test(key) &&
                Array.isArray(axis.range)
            ) {
                gesture.yRanges[key] = [...axis.range];
            }
        }

        navigationUsed = true;
        dismiss();
    }

    function navigate(touches) {
        if (!gesture) return;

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

        Plotly.relayout(gesture.graph, update)
            .catch(console.error);
    }

    function intercept(event) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }

    // ONE FINGER = CURSOR ONLY
    // TWO FINGERS = PAN AND ZOOM

    document.addEventListener('touchstart', event => {
        if (!mobile.matches) return;
        if (popup.contains(event.target)) return;

        const info = graphInfo();

        if (!info) return;

        const touch = event.touches[0];

        if (
            !touchActive &&
            (
                !info.graph.contains(event.target) ||
                !inside(info, touch.clientX, touch.clientY)
            )
        ) {
            dismiss();
            return;
        }

        intercept(event);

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

    }, { capture: true, passive: false });

    let pendingFrame = 0;
    let latestTouches = null;

    document.addEventListener('touchmove', event => {
        if (!mobile.matches || !touchActive) return;

        intercept(event);

        const info = graphInfo();

        if (!info) return;

        if (event.touches.length >= 2) {
            if (!gesture) {
                startNavigation(info, event.touches);
            }

            latestTouches = Array.from(event.touches);

            if (!pendingFrame) {
                pendingFrame = requestAnimationFrame(() => {
                    pendingFrame = 0;

                    if (gesture && latestTouches) {
                        navigate(latestTouches);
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

    }, { capture: true, passive: false });

    document.addEventListener('touchend', event => {
        if (!touchActive) return;

        intercept(event);

        if (event.touches.length === 0) {
            touchActive = false;
            gesture = null;
            latestTouches = null;

            if (pendingFrame) {
                cancelAnimationFrame(pendingFrame);
                pendingFrame = 0;
            }

            if (navigationUsed) {
                dismiss();
            }

            navigationUsed = false;

            // Single-finger readings remain visible.
        }

    }, { capture: true, passive: false });

    document.addEventListener('touchcancel', () => {
        touchActive = false;
        navigationUsed = false;
        gesture = null;
        latestTouches = null;

        if (pendingFrame) {
            cancelAnimationFrame(pendingFrame);
            pendingFrame = 0;
        }

        dismiss();

    }, { passive: true });

    // DISMISS WHEN TAPPING OUTSIDE THE GRAPH

    document.addEventListener('pointerdown', event => {
        if (popup.contains(event.target)) return;

        const info = graphInfo();

        if (
            !info ||
            !info.graph.contains(event.target) ||
            !inside(info, event.clientX, event.clientY)
        ) {
            dismiss();
        }

    }, { passive: true });

    // CLEAR OLD CURSOR WHEN SWITCHING TESTS

    const plotArea = document.querySelector('.plot');

    if (plotArea) {
        const observer = new MutationObserver(() => {
            dismiss();
        });

        observer.observe(plotArea, {
            childList: true
        });
    }

    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);

})();
