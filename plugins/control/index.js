/* 外掛「介入工具」（控制版）：在暴脹中放置、推動、抹除泡泡，並調整各種真空的誕生權重。
   所有介入都透過 api.act 進入核心的動作紀錄，因此可以回放、復原、分享，重播時分毫不差。
   · 介入發生在畫面上的這一刻。回看時介入，會從那一刻分岔出新的歷史
   · 能不能放、能不能推，一律由核心判斷（api.check），這裡只負責顯示原因
   需要 variants/control 的 extra.html（工具列）與 style.css。 */
const KINDS = ['nucleate', 'push', 'remove', 'weight'];      // 「復原」與紀錄清單只處理這幾種，不含拖動滑桿與移動觀測者
const HINT = {
  view: '',
  place: '點一下空間放置泡泡，拖曳仍可平移畫面。',
  push: '按住泡泡往外拖，放開後它就朝那個方向漂移，內部的子泡泡會跟著走。速度最快到光速。',
  erase: '點一下泡泡，把它和內部的所有子泡泡一起抹除。',
};

export function control(){
  let api, mode = 'view', mx = -1, my = -1, drag = null, msgT = 0, logN = -1;
  const el = id => document.getElementById(id);
  const name = i => api.U.VAC[i].name;

  function say(text, bad = false, keep = 4){ const m = el('toolMsg'); m.textContent = text; m.hidden = !text; m.classList.toggle('bad', bad); msgT = keep; }
  function setMode(m){
    mode = m; drag = null;
    for(const b of el('toolModes').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === m);
    el('toolVac').hidden = m !== 'place';
    api.camera.cv.classList.toggle('tool', m !== 'view');
    say(HINT[m], false, 7);
  }
  /* 執行動作並說明結果 */
  function act(a, done){
    const r = api.act(a);
    if(!r.ok) say(r.why, true);
    else say(done + (r.forked > .05 ? `。從這一刻分岔，原本之後 ${r.forked.toFixed(1)} 秒的歷史由新的歷史取代；按「復原」可以回到原本的歷史。` : ''));
    return r.ok;
  }
  /* 要放哪一種真空：指定的，或依誕生權重從這裡允許的真空中隨機挑一種。都不行時回傳第一個原因 */
  function vacFor(x, y){
    const want = el('toolVac').value, mk = vac => ({ type: 'nucleate', x, y, t: api.tView, vac });
    if(want !== 'auto'){ const a = mk(+want); return { a, ...api.check(a) }; }
    let why = '', tot = 0; const ok = [];
    for(const V of api.U.VAC){ const a = mk(V.i), r = api.check(a); if(r.ok){ const w = api.U.weights[V.i]; if(w > 0){ ok.push([a, w]); tot += w; } } else why = why || r.why; }
    if(!ok.length) return { ok: false, why: why || '所有允許的真空，誕生權重都是 0' };
    let k = Math.random()*tot; for(const [a, w] of ok){ k -= w; if(k <= 0) return { ok: true, a, auto: true }; }
    return { ok: true, a: ok[ok.length - 1][0], auto: true };
  }
  const bubbleAt = (sx, sy) => { const [x, y] = api.camera.toPhysical(sx, sy), o = api.U.ownerAt(x, y, api.tView); return o && o.b; };
  /* 拖曳的螢幕距離 → 推動量（物理長度），最多一個哈伯半徑（對應光速） */
  function pushOf(d){ const Z = api.camera.Z, RH = api.U.p.RH; let x = (d.x - d.x0)/Z, y = (d.y - d.y0)/Z; const l = Math.hypot(x, y); if(l > RH){ x *= RH/l; y *= RH/l; } return { x, y, f: Math.min(1, l/RH) }; }
  function undo(){
    const t = api.U.tSim, ok = api.undo(KINDS), wait = api.U.actions.filter(a => a.ok === undefined).length; refresh();
    say(!ok ? '沒有可以復原的介入，或它已超出回放保留範圍。' : (api.U.tSim < t ? '已復原上一個介入，回到它發生之前的那一刻。' : '已取消最後一個還沒重播到的介入。') + (wait ? `之後的 ${wait} 個動作會依序重播。` : ''), !ok);
  }

  function describe(a){
    if(a.type === 'nucleate') return `放置 ${name(a.vac)}${a.born ? ` #${a.born}` : ''}`;
    if(a.type === 'push') return `推動 #${a.id}`;
    if(a.type === 'remove') return `抹除 #${a.id}`;
    return `${name(a.vac)}的誕生權重改為 ${(a.value/api.U.VAC[a.vac].w).toFixed(2)}×`;
  }
  function refreshLog(){
    const list = api.U.actions.filter(a => KINDS.includes(a.type));
    el('toolUndo').disabled = !list.length;
    el('ctlLog').innerHTML = list.slice(-60).reverse().map(a => `<li><button data-t="${a.n*api.STEP}" ${a.n*api.STEP < api.U.tStart || a.ok === undefined ? 'disabled' : ''}><time>${(a.n*api.STEP).toFixed(1)} s</time><span>${describe(a)}${a.ok === undefined ? '（等待重播）' : a.ok ? '' : '（未生效）'}</span></button></li>`).join('') || '<li class="note">還沒有任何介入。</li>';
  }
  function refreshWeights(){
    const U = api.U;
    el('ctlWeights').innerHTML = U.VAC.map(V => { const k = V.w > 0 ? U.weights[V.i]/V.w : 0, c = api.S.PAL[V.i].wall;
      return `<label class="wt"><i style="background:${api.rgba(c, 1)}"></i><span>${V.name}</span><input type="range" min="0" max="5" step="0.1" value="${k}" data-v="${V.i}"><output>${k.toFixed(1)}×</output></label>`; }).join('');
  }
  const refresh = () => { refreshLog(); refreshWeights(); logN = api.U.actions.length; };

  return {
    name: 'control',
    setup(a){
      api = a;
      const p = api.addPanel({ title: '介入', open: false, html: `
        <p class="note">你的每個介入都會記錄下來。點一筆紀錄可以回到那一刻；用「宇宙參數」裡的「複製這個宇宙的連結」就能把整段歷史分享出去。</p>
        <ul class="log" id="ctlLog"></ul>
        <p class="note" style="margin-top:12px">各種真空的誕生權重：越大越常誕生，0 代表不再誕生。只影響之後誕生的泡泡。</p>
        <div id="ctlWeights"></div>` });
      p.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if(b) api.time.seek(+b.dataset.t); });
      p.addEventListener('input', e => { if(e.target.dataset.v) e.target.nextElementSibling.textContent = (+e.target.value).toFixed(1) + '×'; });
      p.addEventListener('change', e => { const v = e.target.dataset.v; if(v !== undefined) act({ type: 'weight', vac: +v, value: api.U.VAC[v].w*e.target.value }, `${name(+v)}的誕生權重改為 ${(+e.target.value).toFixed(1)}×`); });
      el('toolModes').addEventListener('click', e => { const m = e.target.dataset.mode; if(m) setMode(m); });
      el('toolUndo').addEventListener('click', undo);
      api.camera.cv.addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; });
      api.camera.cv.addEventListener('pointerleave', () => { mx = -1; });

      api.on('universe', U => {
        const keep = el('toolVac').value;
        el('toolVac').innerHTML = '<option value="auto">依機率挑選真空</option>' + U.VAC.map(V => `<option value="${V.i}">${V.name}（${V.kind === 'ads' ? '大擠壓' : V.kind === 'tiny' ? '熱寂' : V.kind === 'void' ? '沒有時空' : '仍在暴脹'}）</option>`).join('');
        if([...el('toolVac').options].some(o => o.value === keep)) el('toolVac').value = keep;
        U.on('act', x => { if(KINDS.includes(x.type)) refresh(); }); U.on('fork', refresh);
        drag = null; refresh();
      });
      api.on('frame', ({ dtR }) => {
        if(msgT > 0 && (msgT -= dtR) <= 0) say('');
        if(api.U.actions.length !== logN) { refreshLog(); logN = api.U.actions.length; }
      });

      api.on('click', ({ x, y }) => {
        if(mode === 'place'){
          const [px, py] = api.camera.toPhysical(x, y), r = vacFor(px, py);
          if(!r.ok) say(r.why, true); else act(r.a, `放置了一個${name(r.a.vac)}泡泡`);
          return true;
        }
        if(mode === 'erase'){ const b = bubbleAt(x, y); if(!b) say('這裡是假真空，沒有泡泡可以抹除。', true); else act({ type: 'remove', id: b.id }, `抹除了 #${b.id}`); return true; }
        return mode === 'push';
      });
      api.on('pointerdown', e => {
        if(drag){ drag = null; return false; }                     // 第二根手指：取消推動，改為縮放
        if(mode !== 'push' || e.button) return false;
        const b = bubbleAt(e.clientX, e.clientY); if(!b) return false;     // 按在假真空上：照常平移
        drag = { b, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
        api.camera.cv.setPointerCapture(e.pointerId); return true;
      });
      api.on('pointermove', e => { if(!drag || e.pointerId !== drag.id) return false; drag.x = e.clientX; drag.y = e.clientY; return true; });
      api.on('pointerup', e => {
        if(!drag || e.pointerId !== drag.id) return false;
        const d = drag; drag = null;
        if(e.type === 'pointercancel' || Math.hypot(d.x - d.x0, d.y - d.y0) < 6) return true;
        const v = pushOf(d); act({ type: 'push', id: d.b.id, x: v.x, y: v.y }, `以 ${v.f.toFixed(2)} 倍光速推動 #${d.b.id}`);
        return true;
      });
      api.on('keydown', e => {
        const m = { 1: 'view', 2: 'place', 3: 'push', 4: 'erase' }[e.key];
        if(m){ setMode(m); return true; }
        if(e.key === 'z' || e.key === 'Z'){ undo(); return true; }
        if(e.key === 'Escape' && (drag || mode !== 'view')){ if(drag) drag = null; else setMode('view'); return true; }
        return false;
      });

      api.on('render:overlay', ({ ctx }) => {
        ctx.save(); ctx.font = '12px "Noto Sans TC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if(drag){                                                  // 推動：由泡泡中心指向它相對於膨脹背景最終會移動到的位置
          const c = api.U.circleAt(drag.b, api.tView), v = pushOf(drag), [x0, y0] = api.camera.toScreen(c.cx, c.cy), [x1, y1] = api.camera.toScreen(c.cx + v.x, c.cy + v.y);
          const far = Math.hypot(x0 - drag.x0, y0 - drag.y0) > 4000, ox = far ? drag.x0 : x0, oy = far ? drag.y0 : y0, ex = ox + x1 - x0, ey = oy + y1 - y0, a = Math.atan2(ey - oy, ex - ox);
          ctx.strokeStyle = ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ex, ey); for(const s of [-1, 1]) ctx.lineTo(ex - 11*Math.cos(a + s*.45), ey - 11*Math.sin(a + s*.45)); ctx.fill();
          ctx.shadowColor = '#000'; ctx.shadowBlur = 6; ctx.fillText(`${v.f.toFixed(2)} c`, ex + 24*Math.cos(a), ey + 18*Math.sin(a));
        } else if(mode === 'place' && mx >= 0){
          const [px, py] = api.camera.toPhysical(mx, my), r = vacFor(px, py), col = !r.ok ? [255,120,130] : r.auto ? [255,255,255] : api.S.PAL[r.a.vac].wall;
          ctx.strokeStyle = api.rgba(col, .95); ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.arc(mx, my, 13, 0, Math.PI*2); ctx.stroke(); ctx.setLineDash([]);
          if(!r.ok){ ctx.beginPath(); ctx.moveTo(mx - 9, my - 9); ctx.lineTo(mx + 9, my + 9); ctx.stroke(); }
        } else if((mode === 'erase' || mode === 'push') && mx >= 0){
          const b = bubbleAt(mx, my);
          if(b){ const c = api.U.circleAt(b, api.tView), [x, y] = api.camera.toScreen(c.cx, c.cy), rr = c.r*api.camera.Z;
            if(rr < 2e4){ ctx.strokeStyle = mode === 'erase' ? 'rgba(255,120,130,.95)' : 'rgba(255,255,255,.8)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(x, y, rr + 5, 0, Math.PI*2); ctx.stroke(); } }
        }
        ctx.restore();
      });

      api.addCheck({ name: '外掛：介入工具', desc: '在獨立的宇宙中放置、推動、抹除再全部復原，歷史必須與從未介入相同', run(){
        const P = { ...api.U.p, seed: 4242, typical: true }, mk = () => { const U = api.createUniverse(P, { gamma: 2.5e-6, innerMul: 1, wallK: 1 }); U.presim(10); return U; }, A = mk(), B = mk();
        let id = 0; for(let k=0;k<60 && !id;k++) for(const V of B.VAC){ const r = B.act({ type: 'nucleate', x: 700*Math.cos(k), y: 700*Math.sin(k), t: B.tSim, vac: V.i }); if(r.ok){ B.presim(1); id = r.action.born; break; } }
        const p = B.act({ type: 'push', id, x: 50, y: 0 }).ok; B.presim(1); const e = B.act({ type: 'remove', id }).ok; B.presim(1);
        const gone = !B.live.some(b => b.id === id); let u = 0; while(B.undo(KINDS)) u++;
        A.presim(6); while(B.stepN < A.stepN) B.advance(api.STEP);
        const same = A.fingerprint(1e9) === B.fingerprint(1e9);
        return { pass: !!id && p && e && gone && u === 3 && same, detail: `復原 ${u} 個介入，歷史${same ? '完全相同' : '不同'}` };
      }});
    },
    ready(){ setMode('view'); },
  };
}
