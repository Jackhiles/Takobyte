(() => {
    'use strict';

    const DATA = window.HUNDRED_LINE_DATA;
    const STORE_KEY = 'completedEndings'; // same key as the original version, so saved progress carries over
    const THEME_KEY = 'hl-theme';
    const VIEW_KEY = 'hl-view';
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    // Flowchart geometry (px, before zoom)
    const G = {
        decW: 240, endW: 264, colGap: 64, rowGap: 12,
        padX: 12, padY: 10, line: 17, stepGap: 10, metaLine: 15, stripe: 5, checkR: 9,
        stepFont: `13px ${FONT_FAMILY}`,
        titleFont: `600 13.5px ${FONT_FAMILY}`,
    };

    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const pad3 = n => String(n).padStart(3, '0');
    const norm = s => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');
    const isLock = step => /story lock/i.test(step);

    function h(tag, props = {}, ...kids) {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v == null || v === false) continue;
            if (k === 'class') n.className = v;
            else if (k === 'style') n.style.cssText = v;
            else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
            else if (k in n) n[k] = v;
            else n.setAttribute(k, v);
        }
        for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
        return n;
    }

    function sv(tag, attrs = {}, text) {
        const n = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        if (text != null) n.textContent = text;
        return n;
    }

    // ------------------------------------------------------------------
    // Model
    // ------------------------------------------------------------------
    const routes = DATA.routes.map((r, i) => ({
        index: i,
        id: `route-${i + 1}`,
        name: r.name,
        color: `hsl(${Math.round((i * 137.508) % 360)} 62% 52%)`,
        endings: [],
    }));

    const endings = [];
    DATA.routes.forEach((r, i) => r.endings.forEach(raw => {
        const sep = raw.title.indexOf(': ');
        const e = {
            number: raw.number,
            id: `ending-${raw.number}`,
            fullTitle: raw.title,
            title: sep >= 0 ? raw.title.slice(sep + 2) : raw.title,
            route: routes[i],
            steps: raw.requirements.split('\n').map(s => s.trim()).filter(Boolean),
            ui: {},
        };
        e.haystack = norm([e.fullTitle, e.route.name, ...e.steps].join('\n'));
        routes[i].endings.push(e);
        endings.push(e);
    }));
    endings.sort((a, b) => a.number - b.number);
    const endingByNumber = new Map(endings.map(e => [e.number, e]));

    // Build a decision tree: endings that share a run of choices share nodes.
    // Runs of choices with no branching are merged into one box.
    function buildTree() {
        let nextId = 0;
        const make = (steps, parent) => ({ id: `d${nextId++}`, kind: 'decision', steps, parent, children: [], endings: [] });
        const root = make(['New game'], null);
        root.isRoot = true;

        for (const e of endings) {
            let node = root;
            for (const step of e.steps) {
                let child = node.children.find(c => c.steps[0] === step);
                if (!child) {
                    child = make([step], node);
                    node.children.push(child);
                }
                node = child;
            }
            node.endings.push(e);
        }

        (function compress(n) {
            if (!n.isRoot) {
                while (n.children.length === 1 && n.endings.length === 0) {
                    const c = n.children[0];
                    n.steps.push(...c.steps);
                    n.children = c.children;
                    n.endings = c.endings;
                    n.children.forEach(k => { k.parent = n; });
                }
            }
            n.children.forEach(compress);
        })(root);

        (function finalize(n, depth) {
            n.depth = depth;
            const leaves = n.endings.map(e => {
                const leaf = { id: `e${e.number}`, kind: 'ending', ending: e, parent: n, kids: [], depth: depth + 1, minNum: e.number };
                e.leaf = leaf;
                return leaf;
            });
            n.children.forEach(c => finalize(c, depth + 1));
            n.kids = [...leaves, ...n.children].sort((a, b) => a.minNum - b.minNum);
            n.minNum = Math.min(...n.kids.map(k => k.minNum));
        })(root, 0);

        return root;
    }

    const tree = buildTree();

    // ------------------------------------------------------------------
    // Progress
    // ------------------------------------------------------------------
    const completed = loadProgress();

    function parseProgress(raw) {
        const set = new Set();
        const add = n => { n = Number(n); if (endingByNumber.has(n)) set.add(n); };
        if (Array.isArray(raw)) raw.forEach(add);
        else if (raw && Array.isArray(raw.completed)) raw.completed.forEach(add);
        else if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (v) add(k);
        return set;
    }

    function loadProgress() {
        try { return parseProgress(JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); }
        catch { return new Set(); }
    }

    function saveProgress() {
        const obj = {};
        [...completed].sort((a, b) => a - b).forEach(n => { obj[n] = true; });
        try { localStorage.setItem(STORE_KEY, JSON.stringify(obj)); } catch { /* storage unavailable */ }
    }

    function setCompleted(e, done) {
        if (done) completed.add(e.number); else completed.delete(e.number);
        saveProgress();
        refreshProgress();
    }

    function refreshProgress() {
        const done = completed.size;
        $('#done-count').textContent = done;
        $('#total-count').textContent = endings.length;
        $('#done-bar').style.width = `${(done / endings.length) * 100}%`;

        for (const e of endings) {
            const isDone = completed.has(e.number);
            if (e.ui.checkbox) e.ui.checkbox.checked = isDone;
            if (e.ui.row) e.ui.row.classList.toggle('done', isDone);
            if (e.ui.node) {
                e.ui.node.classList.toggle('done', isDone);
                e.ui.node.setAttribute('aria-pressed', String(isDone));
            }
        }
        for (const r of routes) {
            const n = r.endings.filter(e => completed.has(e.number)).length;
            r.ui.count.textContent = `${n} / ${r.endings.length}`;
            r.ui.bar.style.width = `${(n / r.endings.length) * 100}%`;
            r.ui.details.classList.toggle('complete', n === r.endings.length);
        }
        if (selected) renderDetailToggle(selected);
        applyListFilter();
    }

    // ------------------------------------------------------------------
    // Flowchart: measure, lay out, render
    // ------------------------------------------------------------------
    const measureCtx = document.createElement('canvas').getContext('2d');

    function wrap(text, font, maxW) {
        measureCtx.font = font;
        const lines = [];
        let line = '';
        for (const word of text.split(/\s+/)) {
            const test = line ? `${line} ${word}` : word;
            if (line && measureCtx.measureText(test).width > maxW) {
                lines.push(line);
                line = word;
            } else {
                line = test;
            }
        }
        if (line) lines.push(line);
        return lines;
    }

    const stepLabel = s => (isLock(s) ? `🔒 ${s}` : s);

    function measure(n) {
        if (n.kind === 'ending') {
            n.w = G.endW;
            n.titleLines = wrap(n.ending.title, G.titleFont, G.endW - G.padX * 2 - G.stripe - G.checkR * 2 - 8);
            n.h = G.padY * 2 + G.metaLine + 3 + n.titleLines.length * G.line;
        } else {
            n.w = G.decW;
            n.blocks = n.steps.map(s => wrap(stepLabel(s), G.stepFont, G.decW - G.padX * 2 - 12));
            const lines = n.blocks.reduce((sum, b) => sum + b.length, 0);
            n.h = G.padY * 2 + lines * G.line + (n.blocks.length - 1) * G.stepGap;
        }
        n.x = n.depth * (G.decW + G.colGap);
        n.kids.forEach(measure);
    }

    function shift(n, dy) {
        n.y += dy;
        n.kids.forEach(k => shift(k, dy));
    }

    // Returns the bottom edge of the laid-out subtree.
    function place(n, top) {
        if (!n.kids.length) {
            n.y = top;
            return top + n.h;
        }
        let y = top;
        n.kids.forEach((k, i) => {
            if (i) y += G.rowGap;
            y = place(k, y);
        });
        // Line the parent up with its first child, so the chart reads top-down like an outline.
        const first = n.kids[0];
        n.y = first.y + first.h / 2 - n.h / 2;
        if (n.y < top) {
            const dy = top - n.y;
            n.kids.forEach(k => shift(k, dy));
            y += dy;
            n.y = top;
        }
        return Math.max(y, n.y + n.h);
    }

    function walk(n, fn) {
        fn(n);
        n.kids.forEach(k => walk(k, fn));
    }

    const svg = $('#chart');
    const world = sv('g', { class: 'world' });
    const nodeEl = new Map();
    const edgeEl = new Map();
    let chartSize = { w: 0, h: 0 };

    function renderChart() {
        measure(tree);
        const bottom = place(tree, 0);
        let right = 0;
        walk(tree, n => { right = Math.max(right, n.x + n.w); });
        chartSize = { w: right, h: bottom };

        const edges = sv('g', { class: 'edges' });
        const nodes = sv('g', { class: 'nodes' });

        walk(tree, n => {
            for (const k of n.kids) {
                const x1 = n.x + n.w, y1 = n.y + n.h / 2;
                const x2 = k.x, y2 = k.y + k.h / 2;
                const mx = x1 + G.colGap / 2;
                const dy = y2 - y1;
                let d;
                if (Math.abs(dy) < 1) {
                    d = `M${x1},${y1} H${x2}`;
                } else {
                    const s = Math.sign(dy), r = Math.min(8, Math.abs(dy) / 2);
                    d = `M${x1},${y1} H${mx - r} Q${mx},${y1} ${mx},${y1 + s * r} V${y2 - s * r} Q${mx},${y2} ${mx + r},${y2} H${x2}`;
                }
                const p = sv('path', { class: 'edge', d });
                edgeEl.set(k.id, p);
                edges.append(p);
            }
            const g = n.kind === 'ending' ? renderEnding(n) : renderDecision(n);
            nodeEl.set(n.id, g);
            nodes.append(g);
        });

        world.append(edges, nodes);
        svg.append(world);
    }

    function renderDecision(n) {
        const g = sv('g', { class: `dnode${n.isRoot ? ' root' : ''}`, transform: `translate(${n.x},${n.y})` });
        g.append(sv('title', {}, n.steps.map(stepLabel).join('\n↓\n')));
        g.append(sv('rect', { class: 'box', width: n.w, height: n.h, rx: 8 }));

        let y = G.padY;
        n.blocks.forEach((lines, i) => {
            if (i) {
                g.append(sv('line', { class: 'sep', x1: G.padX, x2: n.w - G.padX, y1: y + G.stepGap / 2 - G.stepGap, y2: y + G.stepGap / 2 - G.stepGap }));
            }
            const lock = isLock(n.steps[i]);
            if (!n.isRoot && !lock) g.append(sv('circle', { class: 'bullet', cx: G.padX + 3, cy: y + G.line / 2, r: 2.5 }));
            const t = sv('text', { class: `step${lock ? ' lock' : ''}` });
            lines.forEach((ln, j) => {
                t.append(sv('tspan', { x: n.isRoot ? G.padX : G.padX + 12, y: y + j * G.line + 13 }, ln));
            });
            g.append(t);
            y += lines.length * G.line + G.stepGap;
        });
        return g;
    }

    function renderEnding(n) {
        const e = n.ending;
        const g = sv('g', {
            class: 'enode',
            transform: `translate(${n.x},${n.y})`,
            tabindex: 0,
            role: 'button',
            'data-n': e.number,
            'aria-label': `Ending ${e.number}: ${e.fullTitle}`,
        });
        g.style.setProperty('--route', e.route.color);
        g.append(sv('rect', { class: 'box', width: n.w, height: n.h, rx: 8 }));
        g.append(sv('rect', { class: 'stripe', width: G.stripe, height: n.h - 2, x: 1, y: 1, rx: 2 }));

        const tx = G.padX + G.stripe;
        g.append(sv('text', { class: 'meta', x: tx, y: G.padY + 11 }, `#${pad3(e.number)} · ${e.route.name}`));
        const t = sv('text', { class: 'etitle' });
        n.titleLines.forEach((ln, j) => {
            t.append(sv('tspan', { x: tx, y: G.padY + G.metaLine + 3 + j * G.line + 13 }, ln));
        });
        g.append(t);

        const cx = n.w - G.padX - G.checkR, cy = G.padY + G.checkR;
        const check = sv('g', { class: 'check' });
        check.append(sv('title', {}, 'Mark as completed'));
        check.append(sv('circle', { cx, cy, r: G.checkR + 6, class: 'hit' }));
        check.append(sv('circle', { cx, cy, r: G.checkR, class: 'ring' }));
        check.append(sv('path', { d: `M${cx - 4.5},${cy} l3,3 l6,-6.5` }));
        g.append(check);

        e.ui.node = g;
        return g;
    }

    // ------------------------------------------------------------------
    // Flowchart: pan & zoom
    // ------------------------------------------------------------------
    const vp = { x: 0, y: 0, k: 1 };
    const MIN_K = 0.06, MAX_K = 2.5;
    let viewInitialised = false;
    let animFrame = 0;

    function applyView() {
        world.setAttribute('transform', `translate(${vp.x} ${vp.y}) scale(${vp.k})`);
        svg.classList.toggle('far', vp.k < 0.4); // overview mode: endings drawn as route-coloured blocks
        $('#zoom-level').textContent = `${Math.round(vp.k * 100)}%`;
    }

    function zoomAt(cx, cy, factor) {
        cancelAnimationFrame(animFrame);
        const k = clamp(vp.k * factor, MIN_K, MAX_K);
        const f = k / vp.k;
        vp.x = cx - (cx - vp.x) * f;
        vp.y = cy - (cy - vp.y) * f;
        vp.k = k;
        applyView();
    }

    function zoomCenter(factor) {
        const r = svg.getBoundingClientRect();
        zoomAt(r.width / 2, r.height / 2, factor);
    }

    function animateTo(target, ms = 380) {
        cancelAnimationFrame(animFrame);
        const from = { ...vp };
        const t0 = performance.now();
        const ease = t => 1 - Math.pow(1 - t, 3);
        const step = now => {
            const t = clamp((now - t0) / ms, 0, 1);
            const e = ease(t);
            vp.x = from.x + (target.x - from.x) * e;
            vp.y = from.y + (target.y - from.y) * e;
            vp.k = from.k + (target.k - from.k) * e;
            applyView();
            if (t < 1) animFrame = requestAnimationFrame(step);
        };
        animFrame = requestAnimationFrame(step);
    }

    function fitAll(animate = true) {
        const r = svg.getBoundingClientRect();
        const k = clamp(Math.min((r.width - 48) / chartSize.w, (r.height - 48) / chartSize.h), MIN_K, 1);
        const target = { k, x: (r.width - chartSize.w * k) / 2, y: (r.height - chartSize.h * k) / 2 };
        if (animate) animateTo(target); else { Object.assign(vp, target); applyView(); }
    }

    // The part of the chart not covered by the details panel.
    function visibleArea() {
        const r = svg.getBoundingClientRect();
        const panel = $('#detail');
        let w = r.width, hgt = r.height;
        if (!panel.hidden) {
            const p = panel.getBoundingClientRect();
            if (p.left > r.left + 100) w = p.left - r.left; else hgt = p.top - r.top;
        }
        return { w, h: hgt };
    }

    function focusOn(n, minK = 0.9) {
        const { w, h: hgt } = visibleArea();
        const k = Math.max(vp.k, minK);
        animateTo({ k, x: w / 2 - (n.x + n.w / 2) * k, y: hgt / 2 - (n.y + n.h / 2) * k });
    }

    function initialView() {
        const r = svg.getBoundingClientRect();
        const k = r.width < 700 ? 0.6 : 0.85;
        Object.assign(vp, { k, x: 20, y: r.width < 900 ? 16 : 56 });
        applyView();
    }

    const pointers = new Map();
    let drag = null;
    let pinch = null;
    let moved = false;

    function svgPoint(e) {
        const r = svg.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function startPinch() {
        const [a, b] = [...pointers.values()];
        pinch = {
            d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
            c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            start: { ...vp },
        };
    }

    svg.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        cancelAnimationFrame(animFrame);
        pointers.set(e.pointerId, svgPoint(e));
        moved = false;
        if (pointers.size === 1) {
            const p = svgPoint(e);
            drag = { x: p.x, y: p.y, vx: vp.x, vy: vp.y, id: e.pointerId };
        } else if (pointers.size === 2) {
            drag = null;
            startPinch();
        }
    });

    svg.addEventListener('pointermove', e => {
        if (!pointers.has(e.pointerId)) return;
        const p = svgPoint(e);
        pointers.set(e.pointerId, p);

        if (pinch && pointers.size >= 2) {
            const [a, b] = [...pointers.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const k = clamp(pinch.start.k * (d / pinch.d), MIN_K, MAX_K);
            const wx = (pinch.c.x - pinch.start.x) / pinch.start.k;
            const wy = (pinch.c.y - pinch.start.y) / pinch.start.k;
            vp.k = k;
            vp.x = c.x - wx * k;
            vp.y = c.y - wy * k;
            moved = true;
            applyView();
            return;
        }

        if (drag) {
            const dx = p.x - drag.x, dy = p.y - drag.y;
            if (!moved && Math.hypot(dx, dy) > 4) {
                moved = true;
                svg.setPointerCapture(e.pointerId);
                svg.classList.add('panning');
            }
            if (moved) {
                vp.x = drag.vx + dx;
                vp.y = drag.vy + dy;
                applyView();
            }
        }
    });

    function endPointer(e) {
        if (!pointers.has(e.pointerId)) return;
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = null;
        if (pointers.size === 1) {
            const [id, p] = [...pointers.entries()][0];
            drag = { x: p.x, y: p.y, vx: vp.x, vy: vp.y, id };
        } else if (pointers.size === 0) {
            drag = null;
            svg.classList.remove('panning');
        }
    }
    svg.addEventListener('pointerup', endPointer);
    svg.addEventListener('pointercancel', endPointer);

    // A drag should not count as a click on whatever is under the pointer.
    svg.addEventListener('click', e => {
        if (moved) {
            e.stopPropagation();
            e.preventDefault();
            moved = false;
        }
    }, true);

    svg.addEventListener('wheel', e => {
        e.preventDefault();
        const p = svgPoint(e);
        const scale = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0018;
        zoomAt(p.x, p.y, Math.exp(-e.deltaY * scale));
    }, { passive: false });

    svg.addEventListener('click', e => {
        const node = e.target.closest('.enode');
        if (!node) return;
        const ending = endingByNumber.get(Number(node.dataset.n));
        if (e.target.closest('.check')) setCompleted(ending, !completed.has(ending.number));
        else selectEnding(ending);
    });

    svg.addEventListener('keydown', e => {
        const node = e.target.closest && e.target.closest('.enode');
        if (!node) return;
        const ending = endingByNumber.get(Number(node.dataset.n));
        if (e.key === 'Enter') { e.preventDefault(); selectEnding(ending, { pan: true }); }
        else if (e.key === ' ') { e.preventDefault(); setCompleted(ending, !completed.has(ending.number)); }
    });

    svg.addEventListener('focusin', e => {
        const node = e.target.closest && e.target.closest('.enode');
        // Keep keyboard focus on screen when tabbing through endings.
        if (node && node.matches(':focus-visible')) {
            focusOn(endingByNumber.get(Number(node.dataset.n)).leaf, vp.k);
        }
    });

    $('#zoom-in').addEventListener('click', () => zoomCenter(1.25));
    $('#zoom-out').addEventListener('click', () => zoomCenter(0.8));
    $('#zoom-fit').addEventListener('click', () => fitAll());
    $('#zoom-level').addEventListener('click', () => {
        const r = svg.getBoundingClientRect();
        zoomAt(r.width / 2, r.height / 2, 1 / vp.k);
    });

    // ------------------------------------------------------------------
    // Path highlighting & search
    // ------------------------------------------------------------------
    let pathEls = [];

    function highlightPath(e) {
        pathEls.forEach(n => n.classList.remove('on-path', 'selected'));
        pathEls = [];
        svg.classList.toggle('has-path', !!e);
        if (!e) return;
        for (let n = e.leaf; n; n = n.parent) {
            const g = nodeEl.get(n.id);
            g.classList.add('on-path');
            pathEls.push(g);
            const edge = edgeEl.get(n.id);
            if (edge) {
                edge.classList.add('on-path');
                edge.parentNode.append(edge); // draw above the grey edges that share its trunk
                pathEls.push(edge);
            }
        }
        e.ui.node.classList.add('selected');
    }

    let query = '';
    let matchSet = null;

    function runSearch() {
        query = norm($('#search').value.trim());
        const num = query.replace(/^#/, '');
        matchSet = null;
        if (query) {
            matchSet = new Set(endings.filter(e =>
                (/^\d+$/.test(num) ? e.number === Number(num) : false) || e.haystack.includes(query)
            ).map(e => e.number));
        }

        // Flowchart
        $$('.match, .hit', svg).forEach(n => n.classList.remove('match', 'hit'));
        svg.classList.toggle('searching', !!matchSet);
        if (matchSet) {
            for (const num of matchSet) {
                for (let n = endingByNumber.get(num).leaf; n; n = n.parent) {
                    nodeEl.get(n.id).classList.add('match');
                    const edge = edgeEl.get(n.id);
                    if (edge) {
                        edge.classList.add('match');
                        edge.parentNode.append(edge);
                    }
                }
            }
            walk(tree, n => {
                if (n.kind === 'decision' && !n.isRoot && n.steps.some(s => norm(s).includes(query))) {
                    nodeEl.get(n.id).classList.add('hit');
                }
            });
        }

        const count = $('#search-count');
        count.hidden = !matchSet;
        if (matchSet) count.textContent = `${matchSet.size}`;

        applyListFilter();
    }

    let searchTimer = 0;
    $('#search').addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runSearch, 120);
    });
    $('#search').addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            runSearch();
            const first = endings.find(x => matchSet && matchSet.has(x.number));
            if (first) selectEnding(first, { pan: true });
        } else if (e.key === 'Escape') {
            e.target.value = '';
            runSearch();
        }
    });

    // ------------------------------------------------------------------
    // Checklist
    // ------------------------------------------------------------------
    function renderList() {
        const root = $('#route-list');
        for (const r of routes) {
            const count = h('span', { class: 'rcount' });
            const bar = h('i');
            const list = h('ul', { class: 'elist' });

            for (const e of r.endings) {
                const checkbox = h('input', {
                    type: 'checkbox',
                    'aria-label': `Completed: ${e.fullTitle}`,
                    onchange: ev => setCompleted(e, ev.target.checked),
                });
                const row = h('li', { class: 'erow', id: e.id },
                    checkbox,
                    h('button', { type: 'button', class: 'etitle-btn', onclick: () => selectEnding(e) },
                        h('span', { class: 'num' }, `#${pad3(e.number)}`),
                        h('span', { class: 'etitle-text' }, e.title),
                    ),
                );
                e.ui.checkbox = checkbox;
                e.ui.row = row;
                list.append(row);
            }

            const details = h('details', { class: 'route', id: r.id, style: `--route: ${r.color}` },
                h('summary', {},
                    h('span', { class: 'swatch', 'aria-hidden': 'true' }),
                    h('span', { class: 'rname' }, `${r.index + 1}. ${r.name}`),
                    h('span', { class: 'rprog' }, count, h('span', { class: 'rbar', 'aria-hidden': 'true' }, bar)),
                ),
                list,
            );
            r.ui = { details, count, bar, list };
            root.append(details);
        }
    }

    function applyListFilter() {
        const hideDone = $('#hide-done').checked;
        let visibleTotal = 0;
        for (const r of routes) {
            let visible = 0;
            for (const e of r.endings) {
                const show = (!matchSet || matchSet.has(e.number)) && !(hideDone && completed.has(e.number));
                e.ui.row.hidden = !show;
                if (show) visible++;
            }
            r.ui.details.hidden = visible === 0;
            if (matchSet && visible) r.ui.details.open = true;
            visibleTotal += visible;
        }
        $('#list-empty').hidden = visibleTotal > 0;
    }

    $('#hide-done').addEventListener('change', applyListFilter);
    $('#expand-all').addEventListener('click', () => routes.forEach(r => { r.ui.details.open = true; }));
    $('#collapse-all').addEventListener('click', () => routes.forEach(r => { r.ui.details.open = false; }));

    // ------------------------------------------------------------------
    // Details panel
    // ------------------------------------------------------------------
    let selected = null;

    function stepContent(step) {
        const frag = document.createDocumentFragment();
        if (!/ending/i.test(step)) {
            frag.append(step);
            return frag;
        }
        // Turn ending numbers in story-lock steps into links.
        step.split(/(\d{1,3})/).forEach(part => {
            const target = /^\d+$/.test(part) && endingByNumber.get(Number(part));
            if (target) {
                frag.append(h('button', {
                    type: 'button',
                    class: `elink${completed.has(target.number) ? ' done' : ''}`,
                    title: target.fullTitle,
                    onclick: () => selectEnding(target, { pan: true }),
                }, part));
            } else {
                frag.append(part);
            }
        });
        return frag;
    }

    function renderDetailToggle(e) {
        const done = completed.has(e.number);
        const btn = $('#detail-toggle');
        btn.textContent = done ? '✓ Completed' : 'Mark as completed';
        btn.classList.toggle('is-done', done);
        btn.setAttribute('aria-pressed', String(done));
    }

    function renderDetail(e) {
        const panel = $('#detail');
        panel.style.setProperty('--route', e.route.color);
        $('#detail-route').textContent = e.route.name;
        $('#detail-num').textContent = `Ending #${pad3(e.number)}`;
        $('#detail-title').textContent = e.title;
        renderDetailToggle(e);

        // Steps, with the alternatives available at each branch point.
        const path = [];
        for (let n = e.leaf.parent; n && !n.isRoot; n = n.parent) path.unshift(n);
        const ol = $('#detail-steps');
        ol.replaceChildren();
        for (const node of path) {
            node.steps.forEach((step, i) => {
                const li = h('li', { class: isLock(step) ? 'lock' : '' }, h('span', { class: 'step-text' }, stepContent(step)));
                if (i === 0) {
                    const alts = node.parent.kids.filter(k => k !== node && k.kind === 'decision').map(k => k.steps[0]);
                    if (alts.length) {
                        li.classList.add('branch');
                        li.append(h('span', { class: 'alts' }, `Other option${alts.length > 1 ? 's' : ''}: ${alts.join(' · ')}`));
                    }
                }
                ol.append(li);
            });
        }

        const twins = e.leaf.parent.endings.filter(x => x !== e);
        const shared = $('#detail-shared');
        shared.hidden = !twins.length;
        if (twins.length) {
            shared.replaceChildren(
                'The same choices are listed for ',
                ...twins.flatMap((t, i) => [i ? ', ' : '', h('button', { type: 'button', class: 'elink', onclick: () => selectEnding(t, { pan: true }) }, `#${pad3(t.number)} ${t.title}`)]),
                '. The guide data may be incomplete here.',
            );
        }

        const idx = endings.indexOf(e);
        const prev = endings[idx - 1], next = endings[idx + 1];
        $('#detail-prev').disabled = !prev;
        $('#detail-next').disabled = !next;
        $('#detail-prev').textContent = prev ? `← #${pad3(prev.number)}` : '←';
        $('#detail-next').textContent = next ? `#${pad3(next.number)} →` : '→';
        $('#detail-locate').hidden = currentView === 'chart';
    }

    function selectEnding(e, { pan = false } = {}) {
        selected = e;
        renderDetail(e);
        $('#detail').hidden = false;
        highlightPath(e);
        history.replaceState(null, '', `#${e.id}`);
        if (currentView === 'chart' && pan) requestAnimationFrame(() => focusOn(e.leaf));
        if (currentView === 'list') {
            const r = e.route.ui.details;
            if (!r.open) r.open = true;
            e.ui.row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        $$('.erow.active').forEach(x => x.classList.remove('active'));
        e.ui.row.classList.add('active');
    }

    function closeDetail() {
        selected = null;
        $('#detail').hidden = true;
        highlightPath(null);
        $$('.erow.active').forEach(x => x.classList.remove('active'));
        history.replaceState(null, '', location.pathname + location.search);
    }

    $('#detail-close').addEventListener('click', closeDetail);
    $('#detail-toggle').addEventListener('click', () => selected && setCompleted(selected, !completed.has(selected.number)));
    $('#detail-prev').addEventListener('click', () => {
        const i = endings.indexOf(selected);
        if (i > 0) selectEnding(endings[i - 1], { pan: true });
    });
    $('#detail-next').addEventListener('click', () => {
        const i = endings.indexOf(selected);
        if (i < endings.length - 1) selectEnding(endings[i + 1], { pan: true });
    });
    $('#detail-locate').addEventListener('click', () => {
        if (!selected) return;
        setView('chart');
        renderDetail(selected);
        requestAnimationFrame(() => focusOn(selected.leaf));
    });

    // ------------------------------------------------------------------
    // Views, theme, menu
    // ------------------------------------------------------------------
    let currentView = 'chart';

    function setView(v) {
        currentView = v;
        try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ }
        $('#view-chart').hidden = v !== 'chart';
        $('#view-list').hidden = v !== 'list';
        $$('.seg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
        if (v === 'chart' && !viewInitialised) {
            initialView();
            viewInitialised = true;
        }
        if (selected) $('#detail-locate').hidden = v === 'chart';
    }

    $$('.seg button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

    $('#theme-toggle').addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    });

    function toast(msg) {
        const t = $('#toast');
        t.textContent = msg;
        t.hidden = false;
        clearTimeout(toast.timer);
        toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
    }

    const menu = $('.menu');
    const closeMenu = () => { menu.open = false; };
    document.addEventListener('click', e => { if (!menu.contains(e.target)) closeMenu(); });

    $('#export-btn').addEventListener('click', () => {
        closeMenu();
        const blob = new Blob([JSON.stringify({
            app: 'hundred-line-flowchart',
            exportedAt: new Date().toISOString(),
            completed: [...completed].sort((a, b) => a - b),
        }, null, 2)], { type: 'application/json' });
        const a = h('a', { href: URL.createObjectURL(blob), download: 'hundred-line-progress.json' });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });

    $('#import-btn').addEventListener('click', () => { closeMenu(); $('#import-file').click(); });
    $('#import-file').addEventListener('change', async e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
            const set = parseProgress(JSON.parse(await file.text()));
            completed.clear();
            set.forEach(n => completed.add(n));
            saveProgress();
            refreshProgress();
            toast(`Imported ${set.size} completed endings.`);
        } catch {
            toast('That file could not be read as progress data.');
        }
    });

    $('#reset-btn').addEventListener('click', () => {
        closeMenu();
        if (!confirm('Clear all completed endings? This cannot be undone (export first if you want a backup).')) return;
        completed.clear();
        saveProgress();
        refreshProgress();
        toast('Progress cleared.');
    });

    document.addEventListener('keydown', e => {
        const typing = e.target.matches('input, textarea, select');
        if (e.key === 'Escape' && !typing) {
            if (menu.open) closeMenu();
            else if (selected) closeDetail();
            return;
        }
        if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === '/') { e.preventDefault(); $('#search').focus(); return; }
        if (currentView !== 'chart') return;
        if (e.key === '+' || e.key === '=') zoomCenter(1.25);
        else if (e.key === '-' || e.key === '_') zoomCenter(0.8);
        else if (e.key === '0') fitAll();
    });

    // ------------------------------------------------------------------
    // Start-up
    // ------------------------------------------------------------------
    function applyHash() {
        const m = location.hash.match(/^#(route|ending)-(\d+)$/);
        if (!m) return;
        if (m[1] === 'route') {
            const r = routes[Number(m[2]) - 1];
            if (!r) return;
            setView('list');
            r.ui.details.open = true;
            r.ui.details.scrollIntoView({ block: 'start' });
        } else {
            const e = endingByNumber.get(Number(m[2]));
            if (e) selectEnding(e, { pan: true });
        }
    }

    renderChart();
    renderList();
    refreshProgress();

    let savedView = 'chart';
    try { savedView = localStorage.getItem(VIEW_KEY) || 'chart'; } catch { /* ignore */ }
    setView(savedView === 'list' ? 'list' : 'chart');
    runSearch(); // the browser may restore a previous search into the box
    applyHash();
    window.addEventListener('hashchange', applyHash);
})();
