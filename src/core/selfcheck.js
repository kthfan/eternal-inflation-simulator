/* 核心｜自我檢查：用全新的宇宙實例驗證不變式。瀏覽器內的「自我檢查」按鈕與 npm test 執行的是同一組。 */
import { TAU, mulberry32 } from './math.js';
import { Territory } from './territory.js';
import { SIGMA, STEP, createUniverse } from './universe.js';
import { decodeActions, encodeActions, normalizeAction } from './actions.js';

/* ---------- 自我檢查：用全新的宇宙實例驗證不變式（不影響正在執行的模擬） ---------- */
export const SelfCheck = (() => {
  const baseP = { seed: 4242, H: .25, RH: 140, R0: 3, RGEN: 3000, typical: false, vacN: 12, crunchP: .25, oddDimP: .15 };
  const baseT = () => ({ gamma: 2.5e-6, innerMul: 1, wallK: 1 });
  // 以物理座標為所有存活泡泡建立規則（與畫面呼叫同一個 Territory.buildRules，只是縮放倍率為 1）
  function buildRules(U, t){
    const byB = new Map(), cs = U.aliveAt(t).map(b => { const c = U.circleAt(b, t); byB.set(b, c); return c; });
    cs.sort((a, b) => a.b.tn - b.b.tn || a.b.id - b.b.id);
    const F = U.frame(t, 1, b => byB.get(b) || U.circleAt(b, t));
    Territory.buildRules(cs, F);
    return { cs, F, byB };
  }
  /* 一個「被使用者大量介入」的宇宙：放泡泡、推泡泡、抹除、改參數、移動觀測者都用上。
     每秒一次、以固定亂數決定做什麼，用來確認介入之後所有不變式仍然成立 */
  function meddled(p, sec, onAct){
    const U = createUniverse({ ...baseP, ...p }, baseT()), r = mulberry32(p.seed + 1);
    U.presim(18);
    const done = {};
    for(let i=0;i<sec;i++){
      const k = i % 6, live = U.live.filter(b => { const c = U.circleAt(b, U.tSim); return c.r > 20 && Math.hypot(c.cx, c.cy) < 1800; }), pick = live[(r()*live.length)|0], a = r()*TAU;
      let act = null;
      if(k === 0 || k === 3){ const rr = 200 + 900*r(); act = { type: 'nucleate', x: Math.cos(a)*rr, y: Math.sin(a)*rr, t: U.tSim, vac: (r()*U.VAC.length)|0 }; }
      else if(k === 1 && pick) act = { type: 'push', id: pick.id, x: Math.cos(a)*U.p.RH*(.2 + r()), y: Math.sin(a)*U.p.RH*(.2 + r()) };
      else if(k === 2) act = { type: 'focus', x: Math.cos(a)*250, y: Math.sin(a)*250 };
      else if(k === 4) act = r() < .5 ? { type: 'tune', key: ['gamma', 'innerMul', 'wallK'][(r()*3)|0], value: r()*2 } : { type: 'weight', vac: (r()*U.VAC.length)|0, value: r()*3 };
      else if(k === 5 && i % 12 === 5 && pick) act = { type: 'remove', id: pick.id };
      if(act && act.key === 'gamma') act.value *= 3e-6;
      if(act && U.act(act).ok) done[act.type] = (done[act.type] || 0) + 1;
      U.advance(1); if(onAct) onAct(U);
    }
    return { U, done };
  }
  /* 泡泡誕生當下的座標與那一刻的圓在同一個原點之下，才能互相比較 */
  const birthOwner = (U, b) => Territory.ownerAt(U.frame(b.tn), U.aliveAt(b.tn).filter(o => o.id < b.id).map(o => U.circleAt(o, b.tn)), b.x, b.y);
  const tests = [
    { name: '可重現性', desc: '同一個種子、以不同的時間切分推進，前 25 秒的每個泡泡必須完全相同', run(){
      const A = createUniverse(baseP, baseT()), B = createUniverse(baseP, baseT());
      for(let i=0;i<30*30;i++) A.advance(STEP);
      for(let i=0;i<81;i++) B.advance(.3711);
      const fa = A.fingerprint(25), fb = B.fingerprint(25);
      return { pass: fa === fb && fa.length > 0, detail: `${A.bornBy(25)} 個泡泡${fa === fb ? '完全一致' : '不一致'}` };
    }},
    { name: '成核合法性', desc: '每個泡泡誕生處的擁有者必須正是它的母宇宙；只有仍在暴脹的宇宙能成核，大擠壓區更不行', run(){
      let bad = 0, ads = 0, crunched = 0, n = 0;
      for(const [typical, busy] of [[false, false], [true, false], [false, true], [true, true]]){
        const p = { ...baseP, seed: typical ? 23 : 4242, typical }, U = busy ? meddled(p, 42).U : createUniverse(p, baseT());
        if(!busy) U.presim(60);
        for(const b of U.hist){
          const t = b.tn, own = birthOwner(U, b); n++;
          if((own ? own.b : null) !== b.parent) bad++;
          if(b.parent && U.VAC[b.parent.vac].kind !== 'ds') ads++;
          if(b.parent && U.crunchedAt(b.parent, b.x, b.y, t)) crunched++;
        }
      }
      return { pass: !bad && !ads && !crunched, detail: `檢查 ${n} 個泡泡：歸屬不符 ${bad}、誕生在不再暴脹的宇宙 ${ads}、誕生在大擠壓區 ${crunched}` };
    }},
    { name: '物理與畫面歸屬一致', desc: '隨機取點，模擬判定的擁有者必須等於畫面上實際顯示的宇宙', run(){
      let mis = 0, n = 0;
      for(const [seed, typical, busy] of [[4242, false], [99, false], [23, true], [7, false, true], [5, true, true]]){
        const p = { ...baseP, seed, typical }, U = busy ? meddled(p, 52).U : createUniverse(p, baseT());
        if(!busy) U.presim(70);
        for(const t of [40, 55, 70]){
          const { cs, F } = buildRules(U, t);
          const order = cs.slice().sort((a, b) => Territory.drawOrder(F, a, b));
          const r = mulberry32(seed + t);
          for(let i=0;i<1500;i++){
            const rr = 2400*Math.sqrt(r()), a = r()*TAU, x = Math.cos(a)*rr, y = Math.sin(a)*rr;
            const sim = Territory.ownerAt(F, cs, x, y);
            let disp = null; for(const c of order) if(Territory.drawContains(c, x, y)) disp = c;
            n++; if((sim ? sim.b : null) !== (disp ? disp.b : null)) mis++;
          }
        }
      }
      return { pass: mis/n < .002, detail: `${n} 個取樣點中 ${mis} 個不一致（${(mis/n*100).toFixed(2)}%）` };
    }},
    { name: '繪製邊界正確', desc: '畫面用射線算出的領域邊界，必須與逐點判斷的結果吻合', run(){
      const U = createUniverse(baseP, baseT()); U.presim(60);
      const { cs } = buildRules(U, 60), r = mulberry32(7);
      let bad = 0, n = 0;
      for(const c of cs){
        if(!c.rules.length || c.r < 5) continue;
        for(let k=0;k<24;k++){
          const a = r()*TAU, ex = Math.cos(a), ey = Math.sin(a), rho = Territory.cellRay(c, ex, ey, c.r);
          const eps = Math.max(.05, c.r*1e-4);
          const inn = rho > 2*eps ? Territory.drawContains(c, c.cx + ex*(rho - eps), c.cy + ey*(rho - eps)) : true;
          const out = rho < c.r - 2*eps ? !Territory.drawContains(c, c.cx + ex*(rho + eps), c.cy + ey*(rho + eps)) : true;
          n++; if(!inn || !out) bad++;
        }
      }
      return { pass: bad/n < .01, detail: `${n} 條射線中 ${bad} 條不吻合（${(bad/Math.max(1,n)*100).toFixed(2)}%）` };
    }},
    { name: '穿隧率正確', desc: '實際成核次數必須符合各區域真空的穿隧率（以隨機取樣估計預期值）', run(){
      const U = createUniverse(baseP, baseT()); U.presim(90);
      const r = mulberry32(11), G = U.tune.gamma, RG = U.p.RGEN, T0 = 20, T1 = U.tSim;
      let accFV = 0, accIn = 0, S = 5000;
      for(let i=0;i<S;i++){
        const t = T0 + r()*(T1 - T0), rr = RG*Math.sqrt(r()), a = r()*TAU, x = Math.cos(a)*rr, y = Math.sin(a)*rr;
        if(rr < U.p.RH + U.p.R0 + 3) continue;
        const own = U.ownerAt(x, y, t);
        if(!own) accFV++; else if(Territory.arrival(own, x, y) <= -U.p.R0*2) accIn += U.VAC[own.b.vac].grel*U.tune.innerMul;
      }
      const vol = Math.PI*RG*RG*(T1 - T0), eTop = G*vol*accFV/S, eIn = G*vol*accIn/S;
      let top = 0, inn = 0; for(const b of U.hist){ if(b.tn < T0) continue; if(b.parent) inn++; else top++; }
      const ok = Math.abs(top - eTop) < .12*eTop + 30 && Math.abs(inn - eIn) < .15*eIn + 30;
      return { pass: ok, detail: `假真空：預期約 ${Math.round(eTop)}、實際 ${top}；口袋宇宙內部：預期約 ${Math.round(eIn)}、實際 ${inn}` };
    }},
    { name: '觀測者歸屬不跳回', desc: '典型觀測者模式下連續演化 400 秒：觀測者所在的宇宙一旦換掉就不會再換回來，永遠存在的巨大泡泡也不會累積', run(){
      let returns = 0, maxEternal = 0, n = 0;
      for(const seed of [1, 4, 7, 23, 4242]){
        const U = createUniverse({ ...baseP, seed, typical: true }, baseT());
        const seen = new Set(); let prev = null;
        for(let t=0;t<400;t+=.5){
          U.advance(.5); n++;
          const o = U.observer(U.tSim), id = o.b ? o.b.id : 0;
          if(id !== prev){ if(seen.has(id)) returns++; seen.add(id); prev = id; }
        }
        maxEternal = Math.max(maxEternal, U.live.filter(b => !isFinite(b.texit)).length);
      }
      return { pass: !returns && maxEternal <= 3, detail: `5 個宇宙、${n} 個時間點：跳回 ${returns} 次；最後同時存在的永久泡泡最多 ${maxEternal} 個` };
    }},
    { name: '交界線連續', desc: '沿多條掃描線找出畫面上所有「兩種不同真空（或真空與假真空）相鄰」的地方，每一處都必須有泡壁或疇壁線經過，特別是三個泡泡的交會處', run(){
      let total = 0, miss = 0;
      for(const seed of [99, 7]){
        const U = createUniverse({ ...baseP, seed }, baseT()); U.presim(60);
        const t = U.tSim, { cs, F, byB } = buildRules(U, t);
        cs.slice().sort((a, b) => Territory.drawOrder(F, a, b)).forEach((c, n) => c.ord = n);
        const candsOf = v => { const set = new Set([v]); for(const R of v.rules) set.add(Territory.otherOf(R, v)); for(const k of v.kids || []) set.add(k); for(let q = v.b.parent; q; q = q.parent){ const c = byB.get(q); if(c) set.add(c); } return [...set]; };
        const B = { x0: -1300, y0: -1300, x1: 1300, y1: 1300 };
        // 收集所有畫出的線上的點（以 4 單位的格子索引）
        const grid = new Map(), put = (x, y) => { const k = Math.floor(x/4) + ',' + Math.floor(y/4); grid.set(k, (grid.get(k) || []).concat([[x, y]])); };
        const seen = new Set();
        for(const c of cs) for(const R of c.rules){
          if(R.kind === 'inherit' || seen.has(R)) continue; seen.add(R);
          const dw = R.kind === 'wall' ? Territory.domainWall(R, candsOf(R.W).concat(candsOf(R.L)), B) : Territory.mergeCurve(R, candsOf(R.A).concat(candsOf(R.B)), B);
          if(!dw) continue;
          for(const [a, b2] of dw.segs){ const [x0, y0] = dw.P(a), [x1, y1] = dw.P(b2); const n = Math.min(4000, Math.ceil(Math.hypot(x1 - x0, y1 - y0)*1.5) + 8); for(let i=0;i<=n;i++){ const [x, y] = dw.P(a + (b2 - a)*i/n); put(x, y); } }
        }
        for(const c of cs){
          if(c.cx + c.r < B.x0 || c.cx - c.r > B.x1 || c.cy + c.r < B.y0 || c.cy - c.r > B.y1) continue;
          const cd = candsOf(c), n = Math.min(40000, Math.ceil(c.r*TAU));
          for(let i=0;i<n;i++){ const a = TAU*i/n, x = c.cx + Math.cos(a)*c.r, y = c.cy + Math.sin(a)*c.r; if(x < B.x0 || x > B.x1 || y < B.y0 || y > B.y1) continue; if(Territory.shellVisible(c, cd, x, y, Math.cos(a), Math.sin(a), 1.5)) put(x, y); }
        }
        const near = (x, y) => { const gx = Math.floor(x/4), gy = Math.floor(y/4); for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(const [px, py] of grid.get((gx+i) + ',' + (gy+j)) || []) if(Math.hypot(px - x, py - y) < 3) return true; return false; };
        // 掃描線：找出顯示的宇宙改變之處
        for(let y=B.y0 + 17; y<B.y1; y+=40){
          let prev = Territory.displayOwner(cs, B.x0, y);
          for(let x=B.x0 + 1; x<=B.x1; x+=1){
            const cur = Territory.displayOwner(cs, x, y);
            if(cur !== prev && (!cur || !prev || cur.b.vac !== prev.b.vac)){ total++; if(!near(x - .5, y)) miss++; }
            prev = cur;
          }
        }
      }
      return { pass: total > 0 && miss/total < .005, detail: `${total} 處交界中，沒有線經過的有 ${miss} 處（${(miss/Math.max(1,total)*100).toFixed(2)}%）` };
    }},
    { name: '長時間數值穩定', desc: '典型觀測者模式、高膨脹率下連續演化 40 分鐘，所有幾何量都必須是有限數值', run(){
      const U = createUniverse({ ...baseP, seed: 23, typical: true, H: .6, RH: 140 }, baseT());
      const t0 = performance.now(); U.presim(40*60); const ms = performance.now() - t0;
      const t = U.tSim, cs = U.aliveAt(t).map(b => U.circleAt(b, t));
      const finite = cs.every(c => isFinite(c.cx) && isFinite(c.cy) && isFinite(c.r));
      const obs = U.observer(t);
      return { pass: finite && !!obs, detail: `${cs.length} 個存活泡泡，數值${finite ? '全部有限' : '出現無限大'}；40 分鐘的演化耗時 ${(ms/1000).toFixed(1)} 秒` };
    }},
    { name: '疇壁穩定', desc: '以每秒 60 格的間隔連續計算 2 秒，疇壁不應忽隱忽現（出現又在 10 格內消失，或反之）', run(){
      const U = createUniverse(baseP, baseT()); U.presim(60);
      const hist = new Map(); let obs = 0;
      for(let i=0;i<120;i++){
        const t = 58 + i/60, { cs, F, byB } = buildRules(U, t), seen = new Set();
        cs.slice().sort((a, b) => Territory.drawOrder(F, a, b)).forEach((c, n) => c.ord = n);
        const candsOf = v => { const set = new Set([v]); for(const R of v.rules) set.add(Territory.otherOf(R, v)); for(const k of v.kids || []) set.add(k); for(let q = v.b.parent; q; q = q.parent){ const c = byB.get(q); if(c) set.add(c); } return [...set]; };
        for(const c of cs) for(const R of c.rules){
          if(R.kind !== 'wall' || seen.has(R)) continue; seen.add(R);
          const k = R.W.b.id + ':' + R.L.b.id, dw = Territory.domainWall(R, candsOf(R.W).concat(candsOf(R.L)));
          let len = 0;   // 只計長度超過 2 單位的疇壁（次像素的極短殘段不算）
          if(dw) for(const [a2, b2] of dw.segs){ let p0 = dw.P(a2); for(let j=1;j<=12;j++){ const q = dw.P(a2 + (b2 - a2)*j/12); len += Math.hypot(q[0] - p0[0], q[1] - p0[1]); p0 = q; } }
          if(!hist.has(k)) hist.set(k, []);
          hist.get(k)[i] = len > 2; obs++;
        }
      }
      let flick = 0;
      for(const arr of hist.values()){
        for(let i=1;i<arr.length;i++){
          if(arr[i] === undefined || arr[i-1] === undefined || arr[i] === arr[i-1]) continue;
          for(let j=i+1;j<Math.min(arr.length, i+10);j++) if(arr[j] === arr[i-1]){ flick++; break; }
        }
      }
      return { pass: flick === 0, detail: `${obs} 次觀測中忽隱忽現 ${flick} 次` };
    }},
    { name: '動作紀錄可重現', desc: '相同種子＋相同動作紀錄，經過編碼再解碼、並以不同的時間切分推進，歷史、泡泡位置與歸屬必須完全相同', run(){
      const bad = []; let n = 0, kinds = {};
      for(const [seed, typical] of [[4242, false], [23, true], [99, false]]){
        const { U: A, done } = meddled({ seed, typical }, 48); for(const k in done) kinds[k] = (kinds[k] || 0) + done[k];
        const code = encodeActions(A.actions), script = decodeActions(code);
        const B = createUniverse({ ...baseP, seed, typical }, baseT(), script);
        while(B.tLive < A.tSim) B.advance(Math.min(.3711, A.tSim - B.tLive + 1e-9));
        n += A.actions.length;
        if(B.stepN !== A.stepN) bad.push('步數'); if(A.fingerprint(1e9) !== B.fingerprint(1e9)) bad.push('歷史');
        const pos = U => U.aliveAt(U.tSim).map(b => { const c = U.circleAt(b, U.tSim); return [b.id, c.cx, c.cy, c.r]; }).sort((p, q) => p[0] - q[0]).join();
        if(pos(A) !== pos(B)) bad.push('位置');
        const r = mulberry32(3); for(let i=0;i<400;i++){ const x = 4000*(r() - .5), y = 4000*(r() - .5), t = 20 + 45*r(), a = A.ownerAt(x, y, t), b = B.ownerAt(x, y, t); if((a ? a.b.id : 0) !== (b ? b.b.id : 0)){ bad.push('歸屬'); break; } }
      }
      const all = ['nucleate', 'push', 'focus', 'tune', 'weight', 'remove'].every(k => kinds[k] > 0);
      const junk = ['x1_2', 't1_9_1', 'n1_1_2', 'p1_3_NaN_2', 'f-1_1_1', 'w1_-1_2', 't1_0_', 'constructor'].every(c => decodeActions(c) === null) && [null, { type: 'tune', key: 'x', value: 1 }, { type: 'toString' }].every(a => normalizeAction(a) === null);
      return { pass: !bad.length && all && junk, detail: `${n} 個動作（${Object.keys(kinds).length} 種）${bad.length ? '，不一致：' + bad.join('、') : '重播完全一致'}${junk ? '' : '；格式錯誤的紀錄沒有被擋下'}` };
    }},
    { name: '分岔與復原', desc: '回到過去再推進、不做任何介入，必須得到與原本完全相同的歷史；復原動作必須等同從未做過；分岔後只有新的動作生效', run(){
      let bad = [], n = 0;
      const state = U => U.fingerprint(1e9) + U.vacCount.join() + U.buckets.join() + JSON.stringify(U.tune) + U.weights.join() + U.aliveAt(U.tSim).map(b => b.id + ':' + U.circleAt(b, U.tSim).cx + ':' + b.texit).sort().join();
      for(const [seed, typical] of [[4242, false], [23, true]]){
        const { U } = meddled({ seed, typical }, 40), T = U.tSim, want = state(U), acts = U.actions.slice();
        for(const t of [51.23, 40, 33.3, 18.7]){
          const at = U.fork(t); n++;
          if(Math.abs(at - t) > STEP || U.hist.some(b => b.tn > at + 1e-9) || U.actions.some(a => a.n*STEP > at + 1e-9)) bad.push('殘留未來');
          U.actions.push(...acts.filter(a => a.n > U.stepN)); while(U.stepN < Math.round(T/STEP)) U.advance(STEP);
          if(state(U) !== want) bad.push(`分岔於 ${t}`);
        }
      }
      { const mk = () => { const U = createUniverse(baseP, baseT()); U.presim(20); return U; };
        const A = mk(), B = mk(), x = 700, find = () => { for(let k=0;k<40;k++) for(const V of B.VAC){ const a = { type: 'nucleate', x: Math.cos(k)*x, y: Math.sin(k)*x, t: B.tSim, vac: V.i }; if(B.check(a).ok) return a; } };
        const acted = B.act(find()).ok; B.presim(5); const changed = B.fingerprint(1e9) !== (A.presim(5), A.fingerprint(1e9)); const un = B.undo(); while(B.stepN < A.stepN) B.advance(STEP);
        if(!acted || !changed || !un || A.fingerprint(1e9) !== B.fingerprint(1e9)) bad.push('復原'); }
      // 從過去分岔會取代之後的介入，復原後必須全部回來；只復原某一種時，之後其他種類的調整要保留
      { const mk = () => { const U = createUniverse(baseP, baseT()); U.presim(20); return U; }, to = (U, n) => { while(U.stepN < n) U.advance(STEP); return U; };
        const find = U => { for(let k=0;k<40;k++) for(const V of U.VAC){ const a = { type: 'nucleate', x: Math.cos(k)*700, y: Math.sin(k)*700, t: U.tSim, vac: V.i }; if(U.check(a).ok) return a; } };
        const U = mk(), n0 = U.stepN, nuc = find(U); U.act(nuc); to(U, n0 + 60); U.act({ type: 'tune', key: 'wallK', value: 2 }); to(U, n0 + 120); U.act({ type: 'push', id: U.actions[0].born, x: 80, y: 0 }); to(U, n0 + 200);
        const want = state(U), three = encodeActions(U.actions);
        U.fork((n0 + 30)*STEP); U.act({ type: 'weight', vac: 1, value: 0 }); to(U, n0 + 80); const alone = U.actions.length === 2; U.undo(); to(U, n0 + 200);
        if(!alone || encodeActions(U.actions) !== three || state(U) !== want) bad.push('復原分岔');
        U.fork((n0 + 30)*STEP); U.act({ type: 'weight', vac: 1, value: 0 }); U.undo(); U.undo(['push']); to(U, n0 + 200);      // 還沒重播到的也能取消
        const V = mk(); V.act(nuc); to(V, n0 + 60); V.act({ type: 'tune', key: 'wallK', value: 2 }); to(V, n0 + 200); if(state(U) !== state(V)) bad.push('取消待重播');
        V.undo(['nucleate']); to(V, n0 + 200); const W = mk(); to(W, n0 + 60); W.act({ type: 'tune', key: 'wallK', value: 2 }); to(W, n0 + 200); if(state(V) !== state(W)) bad.push('只復原一種'); }
      // 做了各種動作之後回到動作之前、走另一條路（什麼都不做），必須與從未動過手的宇宙相同
      for(const [seed, typical] of [[4242, false], [23, true]]){
        const mk = () => { const U = createUniverse({ ...baseP, seed, typical }, baseT()); U.presim(20); return U; }, A = mk(), B = mk(), t = B.tSim;
        const vis = B.live.filter(b => { const c = B.circleAt(b, t); return c.r > 30 && Math.hypot(c.cx, c.cy) < 2000; }).sort((p, q) => q.vac - p.vac || p.id - q.id);
        let ok = 0; for(const a of [...vis.slice(0, 4).map(b => ({ type: 'remove', id: b.id })), ...vis.slice(4, 8).map(b => ({ type: 'push', id: b.id, x: 90, y: -60 })), { type: 'focus', x: 200, y: 100 }, { type: 'tune', key: 'wallK', value: 2 }, { type: 'tune', key: 'innerMul', value: 3 }, { type: 'weight', vac: 1, value: 0 }]){ if(B.act(a).ok) ok++; B.advance(.4); }
        B.fork(t); n++; A.presim(12); while(B.stepN < A.stepN) B.advance(STEP);
        if(ok < 9 || state(A) !== state(B)) bad.push('走另一條路');
      }
      return { pass: !bad.length, detail: `${n} 次分岔${bad.length ? '，不符：' + bad.join('、') : '與復原都能精確還原'}` };
    }},
    { name: '調整參數不改寫過去', desc: '中途調整疇壁速度倍率後，之前每個時刻的歸屬都不得改變；疇壁位置必須連續，之後才逐漸反映新的倍率', run(){
      const U = createUniverse(baseP, baseT()); U.presim(50);
      const r = mulberry32(9), pts = []; for(let i=0;i<4000;i++){ const a = r()*TAU, d = 2400*Math.sqrt(r()); pts.push([Math.cos(a)*d, Math.sin(a)*d, 25 + 25*r()]); }
      const own = () => pts.map(([x, y, t]) => { const o = U.ownerAt(x, y, t); return o ? o.b.id : 0; });
      const { cs } = buildRules(U, U.tSim), pairs = []; for(const c of cs) for(const R of c.rules) if(R.kind === 'wall' && R.W === c) pairs.push([R.W.b, R.L.b]);
      const before = own(), s0 = pairs.map(([w, l]) => U.shift(w, l, U.tSim)), t0 = U.tSim;
      U.act({ type: 'tune', key: 'wallK', value: 0 }); U.presim(4);
      const after = own(), jump = Math.max(...pairs.map(([w, l], i) => Math.abs(U.shift(w, l, t0) - s0[i])));
      const cont = Math.max(...pairs.map(([w, l]) => Math.abs(U.shift(w, l, t0 + STEP + 1e-6) - U.shift(w, l, t0 + STEP - 1e-6))/Math.max(1, U.shift(w, l, t0))));
      // 倍率為 0 之後，疇壁只隨膨脹被動拉長：s(t) = s(t₀)·e^{H(t−t₀)}
      const t1 = t0 + STEP, k = Math.exp(U.p.H*(U.tSim - t1)), passive = Math.max(...pairs.map(([w, l]) => { const a = U.shift(w, l, t1)*k; return Math.abs(U.shift(w, l, U.tSim) - a)/Math.max(1, a); }));
      const mis = before.filter((v, i) => v !== after[i]).length;
      return { pass: !mis && pairs.length > 20 && jump < 1e-6 && cont < 1e-3 && passive < 1e-6, detail: `${pts.length} 個過去的取樣點中歸屬改變 ${mis} 個；${pairs.length} 道疇壁的位置連續` };
    }},
    { name: '移動泡泡', desc: '推動後位置連續、速度不超過光速、內部的子孫跟著走、相撞後不再分開，流出範圍的時刻也必須正確', run(){
      let vmax = 0, gap = 0, split = 0, stray = 0, exitErr = 0, n = 0, moved = 0, born = 0;
      for(const seed of [4242, 7, 99]){
        const U = createUniverse({ ...baseP, seed, typical: true }, baseT()), r = mulberry32(seed); U.presim(12);
        for(let i=0;i<10;i++){
          const big = U.live.filter(b => isFinite(b.texit) && U.circleAt(b, U.tSim).r > 15), b = big[(r()*big.length)|0]; if(!b) continue;
          const a = r()*TAU, kids = U.live.filter(o => Territory.isAncestor(b, o)); if(!U.act({ type: 'push', id: b.id, x: Math.cos(a)*400, y: Math.sin(a)*400 }).ok) continue;
          const pairs = []; { const { cs } = buildRules(U, U.tSim); for(const c of cs) for(const R of c.rules) if(R.kind === 'wall' && R.W === c) pairs.push([R.W.b, R.L.b]); }
          U.advance(1.2); moved++;
          const t0 = b.mv[b.mv.length - 1].t;
          for(let k=0;k<12;k++){ const t = t0 - .2 + k*.1, h = 1e-4, p = U.circleAt(b, t), q = U.circleAt(b, t + h); n++;
            vmax = Math.max(vmax, Math.hypot((q.cx - p.cx)/h - U.p.H*p.cx, (q.cy - p.cy)/h - U.p.H*p.cy)/(U.p.H*U.p.RH)); }
          const p = U.circleAt(b, t0 - 1e-7), q = U.circleAt(b, t0 + 1e-7); gap = Math.max(gap, Math.hypot(p.cx - q.cx, p.cy - q.cy));
          const B = U.circleAt(b, U.tSim); for(const o of kids) if(o.texit > U.tSim && !Territory.insideOf(U.circleAt(o, U.tSim), { ...B, r: B.r + 1e-6*B.r })) stray++;
          for(const [w, l] of pairs) if(w.texit > U.tSim && l.texit > U.tSim){ const c = U.circleAt(w, U.tSim), d = U.circleAt(l, U.tSim); if(Math.hypot(c.cx - d.cx, c.cy - d.cy) >= c.r + d.r) split++; }
        }
        // 正在移動的宇宙裡新誕生的泡泡，也要帶著同樣的速度，不能被母宇宙拋在後面
        const top = U.VAC.filter(v => v.kind === 'ds').sort((p, q) => q.eps - p.eps)[0], W = createUniverse({ ...baseP, seed, typical: true }, baseT()); W.presim(4);
        let put = null; for(let k=0;k<40 && !put;k++){ const q = W.act({ type: 'nucleate', x: 260*Math.cos(k), y: 260*Math.sin(k), t: W.tSim, vac: top.i }); if(q.ok) put = q.action; }
        W.advance(4); const host = put && W.live.find(b => b.id === put.born);
        if(host){
          W.act({ type: 'push', id: host.id, x: 140, y: 0 }); W.act({ type: 'tune', key: 'gamma', value: 3e-5 }); const from = W.nextId; W.advance(3);
          const H = W.circleAt(host, W.tSim); for(const o of W.live) if(o.id >= from && Territory.isAncestor(host, o)){ born++; const c = W.circleAt(o, W.tSim); if(!o.mv || Math.hypot(c.cx - H.cx, c.cy - H.cy) + c.r > H.r*(1 + 1e-9)) stray++; }
        }
        for(const b of U.live) if(b.mv && isFinite(b.texit)){ const c = U.circleAt(b, b.texit); exitErr = Math.max(exitErr, Math.abs(Math.hypot(c.cx, c.cy) - c.r - U.p.RGEN - 60)); }
      }
      return { pass: moved > 15 && born > 5 && vmax < 1.001 && vmax > .5 && gap < 1e-3 && !split && !stray && exitErr < .1, detail: `推動 ${moved} 次：最大速度 ${vmax.toFixed(3)} c，位置跳動 ${gap.toExponential(1)}，子泡泡脫離 ${stray}（移動中誕生 ${born} 個），撞後分開 ${split}` };
    }},
    { name: '移動觀測者', desc: '移動前後，空間中同一點的歸屬必須相同；連續移動時不得露出沒有模擬過的區域；長途旅行後數值仍然穩定', run(){
      let mis = 0, n = 0, badExit = 0;
      for(const [seed, typical] of [[4242, false], [23, true], [7, false]]){
        // 關掉成核，比較「移動」與「不移動」兩個宇宙：同一點應該永遠屬於同一個泡泡
        const mk = () => { const U = createUniverse({ ...baseP, seed, typical }, baseT()); U.presim(25); U.act({ type: 'tune', key: 'gamma', value: 0 }); U.presim(.1); return U; };
        const A = mk(), B = mk(), r = mulberry32(seed), t0 = B.tSim;
        for(let i=0;i<8;i++){ const a = r()*TAU; B.act({ type: 'focus', x: Math.cos(a)*200, y: Math.sin(a)*200 }); A.advance(.5); B.advance(.5); }
        // 換了原點，每個泡泡流出範圍的時刻都要重新計算：流出當下剛好越過邊緣，不會流出的必定吞沒觀測者
        for(const b of B.live){ const T = isFinite(b.texit) ? b.texit : B.tSim + 60, c = B.circleAt(b, T), e = Math.hypot(c.cx, c.cy) - c.r; if(b.texit > B.tSim && (isFinite(b.texit) ? Math.abs(e - B.p.RGEN - 60) > .1 : e > 0)) badExit++; }
        for(let i=0;i<1200;i++){
          const t = t0 + 4*r(), a = r()*TAU, d = 1500*Math.sqrt(r()), x = Math.cos(a)*d, y = Math.sin(a)*d, [q, w] = A.carry(x, y, t, t0), [X, Y] = B.carry(q, w, t0, t);
          const [bx, by] = B.carry(X, Y, t, t0); if(Math.hypot(bx - q, by - w) > 1e-6*(1 + d)) mis++;
          const o1 = A.ownerAt(x, y, t), o2 = B.ownerAt(X, Y, t); n++; if((o1 ? o1.b.id : 0) !== (o2 ? o2.b.id : 0)) mis++;
        }
      }
      // 以最快速度一直往同一個方向走：模擬過的範圍（舊的圓盤隨膨脹擴大）必須始終涵蓋看得到的 0.9 倍範圍
      const U = createUniverse({ ...baseP, seed: 4242 }, baseT()); U.presim(20);
      let worst = Infinity, edges = [], dist = 0, foci = 0;
      for(let i=0;i<60*30;i++){
        U.act({ type: 'focus', x: 1e5, y: 0 }); U.advance(STEP);
        const f = U.foci[U.foci.length - 1], g = Math.exp(U.p.H*STEP);
        edges = edges.map(e => e*g); if(f && Math.abs(f.t - U.tSim) < 1e-9){ edges = edges.map(e => e - f.x); edges.push(U.p.RGEN - f.x); dist += f.x; foci++; }
        edges = edges.filter(e => e < U.p.RGEN*1.2); if(edges.length) worst = Math.min(worst, ...edges);
      }
      const cs = U.aliveAt(U.tSim).map(b => U.circleAt(b, U.tSim)), finite = cs.length > 0 && cs.every(c => isFinite(c.cx + c.cy + c.r));
      return { pass: !mis && !badExit && finite && worst >= .9*U.p.RGEN - 1 && foci > 1000, detail: `${n} 個取樣點不一致 ${mis} 個、流出時刻錯誤 ${badExit} 個；連續移動 ${Math.round(dist).toLocaleString('zh-TW')} 單位後數值${finite ? '全部有限' : '出現異常'}，已模擬範圍最少涵蓋 ${(worst/U.p.RGEN*100).toFixed(0)}%` };
    }},
    { name: '張力與空無泡泡', desc: '選用的物理：關閉時不影響既有宇宙；開啟後張力對稱且在範圍內，空無泡泡內部不得再有任何泡泡，歸屬規則照常成立', run(){
      const p = { ...baseP, seed: 77, typical: true }, U = createUniverse({ ...p, voidP: .25, tension: 1 }, baseT()), base = createUniverse(p, baseT()); U.presim(60);
      const n = p.vacN, same = base.VAC.every((v, i) => JSON.stringify(v) === JSON.stringify(U.VAC[i])) && base.sigma(0, 1) === SIGMA;
      let sym = true, lo = 9, hi = 0; for(let i=0;i<=n;i++) for(let j=0;j<=n;j++){ const s = U.sigma(i, j); if(s !== U.sigma(j, i)) sym = false; if(i !== j){ lo = Math.min(lo, s); hi = Math.max(hi, s); } }
      let bad = 0, voids = 0; for(const b of U.hist){ if(b.vac === n) voids++; if(b.parent && b.parent.vac === n) bad++; const o = birthOwner(U, b); if((o ? o.b : null) !== b.parent) bad++; }
      let beaten = 0; for(const t of [30, 45, 60]) for(const c of buildRules(U, t).cs) for(const R of c.rules) if(R.kind === 'wall' && R.L.b.vac === n) beaten++;
      return { pass: same && sym && lo >= SIGMA/4 && hi <= SIGMA*4 && hi/lo > 2 && voids > 20 && !bad && !beaten, detail: `空無泡泡 ${voids} 個（輸給其他真空 ${beaten} 次）、歸屬不符 ${bad}；張力 ${lo.toFixed(2)}～${hi.toFixed(2)}` };
    }},
  ];
  return { tests, buildRules };
})();
