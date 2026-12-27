// Queue for the current editor settings. Audio stays in memory during the session.
(() => {
    const jobs = [];
    let running = false;
    const originals = { route, makeScene: S.makeScene };
    Object.assign(S.PALETTES, {
        Aurora: ['#061a20','#16c9a1','#58b7ff','#b77dff'],
        Ember: ['#210907','#ff4b1f','#ff9e38','#ffe4a0'],
        Glacier: ['#071827','#58c5e8','#a2e8ff','#e1f8ff'],
        Orchid: ['#190b24','#ae52e8','#f56ec7','#ffd1ef'],
        Desert: ['#24180e','#c58a43','#e9ba78','#fff0c4'],
        Lagoon: ['#042126','#008d9c','#4ee5c2','#b9ffe1']
    });
    R3W = [['copper', 'Copper', 'Classic'], ['galaxy', 'Galaxy', 'Stars'], ['electric', 'Electric', 'Electric arcs'], ['solar', 'Solar', 'Golden light']];
    for (const [name, hex] of [['Teal','#19b8ad'], ['Lavender','#bda0ff'], ['Coral','#ff7861'], ['Amber','#ffb020'], ['Mint','#67e8b3'], ['Cobalt','#315dff'], ['Magenta','#e72bb3'], ['Pearl','#e6d9c9']]) {
        if (!RCOLS.some(x => x[0] === name)) RCOLS.push([name, hex]);
    }
    // Render the same accents in the preview and in exported frames.
    S.makeScene = function(kind, opts) {
        if (kind === 'rings' && opts) {
            const color = RCOLS.find(x => x[0] === opts.ringColor);
            if (color && ['Teal','Lavender','Coral','Amber','Mint','Cobalt','Magenta','Pearl'].includes(color[0])) opts = { ...opts, ringColor: color[1] };
        }
        const world = opts && opts.world;
        if (kind !== 'rings' || !['electric', 'solar'].includes(world)) return originals.makeScene(kind, opts);
        const scene = originals.makeScene(kind, { ...opts, world: 'copper', ringColor: world === 'solar' && opts.ringColor === 'Copper' ? 'Gold' : opts.ringColor });
        const render = scene.render;
        scene.render = function(ctx) {
            render.call(scene, ctx);
            const w = ctx.canvas.width, h = ctx.canvas.height, t = scene.t;
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const g = ctx.createRadialGradient(w/2,h/2,w*.11,w/2,h/2,w*.72);
            g.addColorStop(0, 'transparent');
            g.addColorStop(.45, world === 'solar' ? 'rgba(255,132,22,.20)' : 'rgba(25,112,255,.13)');
            g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.fillRect(0,0,w,h);
            if (world === 'electric') {
                ctx.strokeStyle = '#91dcff'; ctx.lineWidth = Math.max(1,w/340);
                ctx.shadowColor = '#318dff'; ctx.shadowBlur = w/45;
                for (let k=0;k<8;k++) {
                    const a = k*Math.PI/4 + t*.6;
                    ctx.beginPath();
                    for (let n=0;n<9;n++) {
                        const r=w*(.16+n*.024), b=a+Math.sin(k*17+n*9+Math.floor(t*12))*.055;
                        const x=w/2+Math.cos(b)*r, y=h/2+Math.sin(b)*r;
                        if (!n) ctx.moveTo(x,y); else ctx.lineTo(x,y);
                    }
                    ctx.stroke();
                }
            }
            ctx.restore();
        };
        return scene;
    };
    const enqueue = t => {
        const c = cfg(t);
        if (!checks(t, c)) return;
        const snapshot = { ...c, fx: { ...c.fx }, dplan: structuredClone(c.dplan), seen: [...(c.seen || [])] };
        jobs.push({ id: Date.now() + Math.random(), t, c: snapshot, name: c.track?.name || t.name, state: 'Waiting' });
        toast('Added to queue', 'ok');
    };
    const view = () => `<div class="wrap tp"><h1>Video queue</h1><p class="mut">Keep this page open while videos are rendered. Save videos to Photos from the share menu.</p><div class="row"><button class="btn main" id="qStart" ${running || !jobs.some(j => j.state === 'Waiting') ? 'disabled' : ''}>Start queue</button><button class="btn" id="qSave" ${!jobs.some(j => j.video) ? 'disabled' : ''}>Save all</button></div><div class="pan">${jobs.map((j,i) => `<div class="row"><b>${esc(j.name)}</b><span class="mut" ${j.state.startsWith('Rendering') ? 'id="qProgress"' : ''}>${esc(j.state)}</span>${j.video ? `<button class="btn sm" data-qsave="${i}">Save</button>` : ''}${!running ? `<button class="btn sm" data-qremove="${i}">Remove</button>` : ''}</div>`).join('') || '<p class="mut">Your queue is empty.</p>'}</div><a class="btn" href="#/">Back to create</a></div>`;
    const repaint = () => { if (location.hash === '#/queue') route(); };
    async function saveAll() {
        const videos = jobs.filter(j => j.video).map(j => j.video);
        if (!videos.length) return;
        const files = videos.map(v => new File([v.blob], `video-${v.id}.${v.ext}`, { type: v.blob.type }));
        if (navigator.canShare && navigator.canShare({ files })) {
            try { await navigator.share({ files }); } catch (e) { if (e.name !== 'AbortError') toast('Save videos individually.'); }
        } else if (!isTouch()) {
            for (const v of videos) { await save(v); await new Promise(r => setTimeout(r, 500)); }
        } else toast('Save videos individually using the Save buttons.');
    }
    async function renderJob(j) {
        const t = j.t, old = cfgs[t.slug];
        cfgs[t.slug] = j.c;
        try {
            const o = buildOpts(t);
            const pre = S.makeScene(t.kind, o);
            while (!pre.done) pre.step(1 / 60);
            const buf = j.c.music === 'none' ? null : await S.buildAudio(pre, pre.T, audioOpts(t, j.c, pre));
            const sup = await SLMP4.supported(!!buf, buf ? buf.sampleRate : 44100);
            if (!sup) throw new Error('MP4 export unavailable in this browser');
            const blob = await SLMP4.exportMP4({ W: S.W, H: S.H, kind: t.kind,
                makeScene: () => S.makeScene(t.kind, o), audio: buf, audioKind: sup.audio,
                fps: 30, bitrate: 5e6, onProgress: p => { j.state = `Rendering ${Math.round(p * 100)}%`; const el = document.getElementById('qProgress'); if (el) el.textContent = j.state; } });
            const v = { id: Date.now(), name: t.name, slug: t.slug, ext: blob.type === 'video/quicktime' ? 'mov' : 'mp4', blob, when: new Date(), tpl: t.slug, cfg: cfgSnap(j.c), caption: captionFor(t, j.c), len: Math.round(pre.T) };
            await libPut(v);
            return v;
        } finally { if (old) cfgs[t.slug] = old; else delete cfgs[t.slug]; }
    }
    async function run() {
        if (running || busy) return;
        running = true; busy = true;
        try {
            const ac = actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            await ac.resume();
            for (const j of jobs.filter(x => x.state === 'Waiting')) {
                j.state = 'Rendering'; repaint();
                try { j.video = await renderJob(j); j.state = 'Ready'; }
                catch (e) { j.state = 'Failed: ' + String(e.message || e); }
                repaint();
            }
        } finally { running = false; busy = false; repaint(); }
    }
    // Keep existing routes and editor controls intact.
    route = function() {
        if (location.hash === '#/queue') {
            stopPreview(); stopSound();
            document.getElementById('app').innerHTML = header() + view();
            document.getElementById('tb').innerHTML = tabbar();
            document.getElementById('qStart').onclick = run;
            document.getElementById('qSave').onclick = saveAll;
            document.querySelectorAll('[data-qremove]').forEach(b => b.onclick = () => { jobs.splice(+b.dataset.qremove, 1); repaint(); });
            document.querySelectorAll('[data-qsave]').forEach(b => b.onclick = () => saveVideo(jobs[+b.dataset.qsave].video));
            return;
        }
        originals.route();
        if (cur && location.hash.startsWith('#/t/')) {
            const t = cur, anchor = document.querySelector('.e2f, .ssf');
            if (anchor && !document.getElementById('queueAdd')) {
                const b = document.createElement('button'); b.id = 'queueAdd'; b.className = 'btn'; b.textContent = 'Add to queue';
                b.onclick = () => enqueue(t); anchor.appendChild(b);
            }
        }
        const tb = document.getElementById('tb');
        if (tb && !document.getElementById('queueNav')) {
            const a = document.createElement('a'); a.id = 'queueNav'; a.href = '#/queue'; a.textContent = 'Queue'; tb.appendChild(a);
        }
    };
    window.removeEventListener('hashchange', originals.route);
    window.addEventListener('hashchange', route);
    route();
})();
