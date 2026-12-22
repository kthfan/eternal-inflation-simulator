/* 核心｜模擬：真空地景、泡泡的誕生與演化、疇壁位移、退場、歷史保留、使用者介入（動作紀錄）與分岔。
   createUniverse(p, tune, actions) 建立一個獨立、可用種子重現的宇宙實例。純計算，不依賴瀏覽器。
   所有泡泡幾何都必須經過 U.circleAt；泡泡的移動、觀測者的移動也都只在那裡生效。 */
import { TAU, hash, mulberry32, poisson } from './math.js';
import { Territory } from './territory.js';
import { normalizeAction } from './actions.js';

/* ---------- 3. 模擬核心 ---------- */
export const STEP = 1/30;   // 固定模擬步長：與影格率無關，才能用種子重現

export const EMAX = 1e13;   // 單一泡泡的膨脹倍數上限（只是最後的保險，避免數值溢位）。

                          // 各泡泡到達上限的時間不同，若上限太低，彼此的相對幾何會被扭曲，造成歸屬來回跳動；
                          // 實際上永遠存在的泡泡在那之前就會「退場」（見 retire），只剩一個，不會再與誰比較。
export const LONG = 90;   // 壽命超過此值（含永遠不會流出者）的泡泡另外保存，回放時一律納入

export const BUCKET = 0.5, MAXB = 160000, FALSE_EPS = 1;

export const SIGMA = .25;   // 疇壁張力的基準值：疇壁速度 = 0.85c·Δε/(Δε + σ)，張力越大越難推動

export const VNAMES = '子丑寅卯辰巳午未申酉戌亥甲乙丙丁';

/* 由種子生成真空地景：負真空能 → 大擠壓（τ ≈ 1.5 /(H√|ε|)）；近乎為零 → 極穩定；一般正真空能 → 內部繼續穿隧 */
export function makeLandscape(r, p){
  const n = p.vacN, VAC = [];
  const hues = []; for(let i=0;i<n;i++) hues.push((i*360/n + r()*12) % 360);
  for(let i=n-1;i>0;i--){ const j = (r()*(i+1))|0; [hues[i], hues[j]] = [hues[j], hues[i]]; }
  const nA = Math.min(n-1, Math.round(n*p.crunchP)), nT = Math.max(1, Math.round(n*.18));
  const kinds = []; for(let i=0;i<n;i++) kinds.push(i < nA ? 'ads' : i < nA + nT ? 'tiny' : 'ds');
  for(let i=n-1;i>0;i--){ const j = (r()*(i+1))|0; [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  for(let i=0;i<n;i++){
    const kind = kinds[i];
    let eps, lexp, lman;
    if(kind === 'tiny'){ eps = 0; lexp = 100 + Math.floor(r()*23); lman = 1 + r()*8.9; }
    else {
      const mag = .05 + r()*.85;
      eps = kind === 'ads' ? -mag : mag;
      const val = mag*1e-10; lexp = Math.ceil(-Math.log10(val)); lman = val*Math.pow(10, lexp);
    }
    const dims = r() < 1 - p.oddDimP ? 3 : [1,2,4,5,6,7,10][(r()*7)|0];
    const ainv = kind === 'tiny' ? 137 + (r()-.5)*80 : 60 + r()*190;
    const mratio = kind === 'tiny' ? 600 + r()*2800 : 300 + r()*3600;
    // 只有仍在暴脹的正真空能宇宙會繼續穿隧；真空能近乎為零的宇宙（像我們的）衰變率極低，在模擬時間內視為穩定
    const grel = kind === 'ds' ? .25 + r()*1.25 : 0;
    r();   // 保留一次亂數消耗，讓其他屬性的抽樣順序不變
    VAC.push({ i, name: VNAMES[i] + '型真空', kind, eps, lexp, lman, lsign: eps < 0 ? -1 : 1, dims, ainv, mratio, grel, hue: hues[i],
      w: .4 + r(), crunchT: kind === 'ads' ? Math.max(3, 1.5/(p.H*Math.sqrt(-eps))) : Infinity,
      // 熱寂：真空能近乎為零的宇宙會一直膨脹、冷卻，恆星燃盡、星系彼此遠離到視界之外。Λ 越小越慢（時間尺度 ∝ 1/√Λ，這裡以指數 lexp 示意）
      hdT: kind === 'tiny' ? (30 + (lexp - 100)*2)*(.25/p.H) : Infinity });
  }
  // 空無泡泡（選用）：泡泡裡面沒有時空。能量視為最低，所以勝過所有真空、內部不再發生任何事。不消耗亂數，其他真空不受影響
  if(p.voidP > 0) VAC.push({ i: n, name: '空無', kind: 'void', eps: -1, lexp: 0, lman: 0, lsign: 0, dims: 0, ainv: 0, mratio: 0, grel: 0, hue: 0,
    w: p.voidP/(1 - p.voidP)*VAC.reduce((s, v) => s + v.w, 0), crunchT: Infinity, hdT: Infinity });
  return VAC;
}

/* p：建立後不可變的宇宙參數 { seed, H, RH, R0, RGEN, typical, vacN, crunchP, oddDimP }，選用 { voidP, tension }（預設 0）
   tune0：開始時的演化參數 { gamma, innerMul, wallK }。會複製一份，之後只能用 U.act({ type:'tune', … }) 改變，才能重現
   script：預先載入的動作紀錄（重播別人分享的宇宙時使用），到了各自的步數才會生效 */
export function createUniverse(p, tune0, script = []){
  const rng = mulberry32(p.seed);
  const VAC = makeLandscape(rng, p);
  const maxInner = Math.max(0, ...VAC.map(v => v.grel));
  const tune = { ...tune0 };
  const U = { p, tune, tune0: { ...tune0 }, VAC, weights: VAC.map(v => v.w), tSim: 0, acc: 0, tStart: 0, trimmed: 0, hist: [], longs: [], live: [],
    buckets: [], bucketBase: 0, vacCount: VAC.map(() => 0), window: 1200, nextId: 1, stepN: 0,
    actions: script.map(a => ({ ...a })).sort((a, b) => a.n - b.n), foci: [] };
  let done = 0;                                       // actions 中已經生效的個數（其餘是預先載入、還沒到時間的）
  const kT = [{ t: -Infinity, k: tune.wallK }];       // 疇壁速度倍率的變化歷程：過去的疇壁位置只由當時的倍率決定
  let rngLog = [rng.get()], rngBase = 0;              // rngLog[n − rngBase]：第 n 步結束時的亂數狀態，分岔時用來回到過去
  Object.defineProperty(U, 'tLive', { get: () => U.tSim + U.acc });
  Object.defineProperty(U, 'pending', { get: () => U.actions.length - done });
  /* 事件：'born'（新泡泡誕生）、'retire'（永久泡泡退場）、'act'（動作生效）、'fork'（從過去分岔）。只通知、不影響演化，所以不破壞可重現性 */
  const listeners = { born: [], retire: [], act: [], fork: [] };
  U.on = (name, fn) => { listeners[name].push(fn); return () => { const a = listeners[name], i = a.indexOf(fn); if(i >= 0) a.splice(i, 1); }; };
  const notify = (name, b) => { for(const fn of listeners[name]) fn(b); };

  const E = (b, t) => Math.min(EMAX, Math.exp(p.H*(t - b.tn)));
  U.E = E;
  /* 軌跡：沒有被移動過的泡泡，中心就是誕生處隨膨脹外流 (x, y)·e。
     被移動過的泡泡以 b.mv 分段記錄：每段 { t, x, y, ux, uy } 代表 t 時刻位於 (x, y)、從此帶有固定的本動速度 H·(ux, uy)，
     之後的位置是 (x+ux)·k − ux，k 為 t 以來的膨脹倍數。(ux, uy) 就是它相對於膨脹背景最終會移動的量（以 t 時刻的長度計）。
     位置隨時間連續，速度不超過 c，所以泡泡不會瞬間跳動，兩個泡泡一旦相撞也不會再分開。
     觀測者移動（focus）則是換一個原點：同一時刻所有泡泡的位置一起平移。各時刻的座標都以「當時的觀測者」為原點。 */
  const segAt = (b, t) => {
    const m = b.mv; if(!m || m[0].t > t) return null;
    let lo = 0, hi = m.length - 1;
    while(lo < hi){ const k = (lo + hi + 1) >> 1; if(m[k].t <= t) lo = k; else hi = k - 1; }
    return m[lo];
  };
  U.circleAt = (b, t) => {
    const e = E(b, t), r = p.R0*e + p.RH*(e - 1), s = b.mv ? segAt(b, t) : null;
    if(!s) return { b, cx: b.x*e, cy: b.y*e, r };
    const k = e/E(b, s.t);
    return { b, cx: (s.x + s.ux)*k - s.ux, cy: (s.y + s.uy)*k - s.uy, r };
  };
  /* 隨膨脹靜止的一點：t0 時刻的座標 (x, y) 在 t1 時刻的座標（往前、往後都可以，包含期間觀測者的移動） */
  U.carry = (x, y, t0, t1) => {
    const f = U.foci; let t = t0;
    const go = to => { const k = Math.exp(p.H*(to - t)); x *= k; y *= k; t = to; };
    if(t1 >= t0){ for(const a of f) if(a.t > t0 && a.t <= t1){ go(a.t); x -= a.x; y -= a.y; } }
    else for(let i=f.length-1;i>=0;i--){ const a = f[i]; if(a.t <= t1) break; if(a.t <= t0){ go(a.t); x += a.x; y += a.y; } }
    go(t1); return [x, y];
  };
  U.eps = b => VAC[b.vac].eps;

  /* 兩泡泡第一次相撞的時刻（二分法，快取；只取決於兩個泡泡本身） */
  const tcCache = new Map();
  U.collideTime = (a, b) => {
    const key = a.id < b.id ? a.id*1e7 + b.id : b.id*1e7 + a.id;
    let tc = tcCache.get(key); if(tc !== undefined) return tc;
    const f = t => { const A = U.circleAt(a, t), B = U.circleAt(b, t); return Math.hypot(A.cx - B.cx, A.cy - B.cy) - A.r - B.r; };
    let lo = Math.max(a.tn, b.tn), hi = lo + .5;
    if(f(lo) <= 0) tc = lo;
    else { while(f(hi) > 0 && hi - lo < 600) hi = lo + (hi - lo)*2; for(let i=0;i<40;i++){ const m = (lo + hi)/2; if(f(m) > 0) lo = m; else hi = m; } tc = hi; }
    if(tcCache.size > 40000) tcCache.clear();
    tcCache.set(key, tc); return tc;
  };
  /* 疇壁張力：tension 為 0 時所有疇壁相同；大於 0 時每一對真空有自己的張力（由種子決定，最多相差 4 倍） */
  const sig = VAC.map(a => VAC.map(b => p.tension > 0 ? SIGMA*Math.pow(2, (hash(Math.min(a.i, b.i), Math.max(a.i, b.i), p.seed)*4 - 2)*p.tension) : SIGMA));
  U.sigma = (i, j) => sig[i][j];
  /* 疇壁位移（物理長度，W 佔上風為正）：v = 0.85c·Δε/(|Δε|+σ)，再隨背景膨脹拉長。
     速度倍率在中途改變時分段累積：ds/dt = k(t)·v + H·s，所以過去的疇壁位置不受之後的調整影響 */
  const grow = x => Math.min(EMAX, Math.exp(p.H*x));
  U.shift = (W, L, t) => {
    if(W.vac === L.vac) return 0;
    const D = U.eps(L) - U.eps(W), tc = U.collideTime(W, L);
    if(t <= tc) return 0;
    const v = .85*D/(Math.abs(D) + sig[W.vac][L.vac]);
    if(kT.length === 1) return v*kT[0].k*p.RH*(grow(t - tc) - 1);
    let s = 0;
    for(let i=kT.length-1, end=t; i>=0 && end>tc; i--){
      if(kT[i].t >= end) continue;
      const a = Math.max(tc, kT[i].t); s += kT[i].k*(grow(t - a) - grow(t - end)); end = a;
    }
    return v*p.RH*s;
  };
  U.frame = (t, scale = 1, circ) => ({ t, eps: U.eps, shift: (W, L) => U.shift(W, L, t)*scale, circ: circ || (b => U.circleAt(b, t)) });

  U.bornBy = t => { const h = U.hist; let lo = 0, hi = h.length; while(lo < hi){ const m = (lo + hi) >> 1; if(h[m].tn <= t) lo = m + 1; else hi = m; } return lo; };
  U.born = t => U.trimmed + U.bornBy(t);
  /* 時刻 t 仍存活的泡泡（直播或回放共用同一個入口） */
  U.aliveAt = t => {
    if(t >= U.tSim - 1e-9) return U.live.filter(b => b.tn <= t && b.texit > t);
    const out = U.longs.filter(b => b.tn <= t && b.texit > t);
    for(let i = U.bornBy(t) - 1; i >= 0; i--){ const b = U.hist[i]; if(b.tn < t - LONG) break; if(!b.long && b.texit > t) out.push(b); }
    return out;
  };
  U.ownerAt = (x, y, t) => Territory.ownerAt(U.frame(t), U.aliveAt(t).map(b => U.circleAt(b, t)), x, y);
  U.crunchedAt = (b, x, y, t) => {
    if(!b.crunch) return false;
    const c = U.circleAt(b, t), xx = Math.min(1, Math.hypot(x - c.cx, y - c.cy)/c.r);
    return (t - b.tn)*Math.sqrt(1 - xx*xx) >= b.crunchT;
  };
  /* 內部時間 τ = 年齡·√(1−x²)（與大擠壓相同的同時性），超過 heatT 即進入熱寂 */
  U.heatAt = (b, x, y, t) => {
    if(!isFinite(b.heatT)) return false;
    const c = U.circleAt(b, t), xx = Math.min(1, Math.hypot(x - c.cx, y - c.cy)/c.r);
    return (t - b.tn)*Math.sqrt(1 - xx*xx) >= b.heatT;
  };
  U.observer = t => {
    const o = U.ownerAt(0, 0, t);
    if(!o) return { kind:'false' };
    if(VAC[o.b.vac].kind === 'void') return { kind:'void', b:o.b };
    if(U.crunchedAt(o.b, 0, 0, t)) return { kind:'crunch', b:o.b };
    if(U.heatAt(o.b, 0, 0, t)) return { kind:'heat', b:o.b };
    return { kind:'pocket', b:o.b, V:VAC[o.b.vac] };
  };

  /* 依目前（最後一段）的軌跡，整個泡泡流出模擬範圍的時刻；會吞沒觀測者的泡泡永遠不會流出 */
  function exitTime(b){
    const s = b.mv ? b.mv[b.mv.length - 1] : { t: b.tn, x: b.x, y: b.y, ux: 0, uy: 0 }, es = E(b, s.t);
    const A = p.R0*es + p.RH*(es - 1) + p.RH, G = p.RGEN + 60 - p.RH, X = s.x + s.ux, Y = s.y + s.uy, den = Math.hypot(X, Y) - A;
    if(!(den > 0)) return Infinity;
    if(!s.ux && !s.uy) return s.t + Math.log(G/den)/p.H;
    const f = k => Math.hypot(X*k - s.ux, Y*k - s.uy) - A*k - G;
    if(f(1) >= 0) return s.t;
    let lo = 1, hi = 2; while(f(hi) < 0 && hi < EMAX) hi *= 2;
    for(let i=0;i<60;i++){ const m = (lo + hi)/2; if(f(m) < 0) lo = m; else hi = m; }
    return s.t + Math.log(hi)/p.H;
  }
  /* 改變流出（或退場）時刻，並記下變更時間，分岔時才能復原 */
  function setExit(b, v){
    if(v === b.texit) return;
    (b.tx || (b.tx = [{ t: -Infinity, v: b.texit }])).push({ t: U.tSim, v });
    b.texit = v;
    if(!b.long && !(v - b.tn <= LONG)){ b.long = true; U.longs.push(b); }
  }
  /* 從 t 時刻起改走新的一段軌跡 */
  function addSeg(b, seg){
    const m = b.mv || (b.mv = []);
    if(m.length && m[m.length - 1].t === seg.t) m[m.length - 1] = seg; else m.push(seg);
  }
  /* forced：使用者指定的真空（不消耗亂數） */
  function addBubble(x, y, d, t, parent, forced){
    let vac = 0;
    if(forced !== undefined) vac = forced;
    else {
      const pe = parent ? VAC[parent.vac].eps : FALSE_EPS;
      let tot = 0; for(const v of VAC) if(v.eps < pe) tot += U.weights[v.i];
      if(tot <= 0) return null;
      let pick = rng()*tot;
      for(const v of VAC) if(v.eps < pe && U.weights[v.i] > 0){ vac = v.i; pick -= U.weights[v.i]; if(pick <= 0) break; }
    }
    const V = VAC[vac];
    const b = { id: U.nextId++, tn: t, x, y, d, vac, seed: forced === undefined ? rng() : hash(U.stepN, U.nextId, p.seed), parent: parent || null, depth: parent ? parent.depth + 1 : 0,
      crunch: V.kind === 'ads', crunchT: V.crunchT, heatT: V.hdT, texit: 0 };
    if(forced !== undefined) b.user = true;
    // 母宇宙若正在移動，誕生在裡面的泡泡也帶著同樣的速度
    const ps = parent && parent.mv && parent.mv[parent.mv.length - 1];
    if(ps && (ps.ux || ps.uy)) b.mv = [{ t, x, y, ux: ps.ux, uy: ps.uy }];
    b.texit = exitTime(b);
    b.long = !(b.texit - t <= LONG);
    U.hist.push(b); U.live.push(b); if(b.long) U.longs.push(b);
    U.vacCount[vac]++;
    notify('born', b);
    const k = Math.floor(t/BUCKET) - U.bucketBase; while(U.buckets.length <= k) U.buckets.push(0); U.buckets[k]++;
    return b;
  }
  /* 成核：以最大可能穿隧率撒點，再依該點所屬真空的穿隧率接受。歸屬判斷與畫面使用同一個 Territory.ownerAt */
  function nucleate(){
    const t = U.tSim, gmax = Math.max(1, maxInner*tune.innerMul);
    const n = poisson(rng, tune.gamma*gmax*Math.PI*p.RGEN*p.RGEN*STEP);
    if(!n) return;
    const F = U.frame(t), circles = [];
    for(const b of U.live) if(b.texit > t) circles.push(U.circleAt(b, t));
    for(let i=0;i<n;i++){
      const rr = p.RGEN*Math.sqrt(rng()), ang = rng()*TAU, u = rng();
      if(!p.typical && rr < p.RH + p.R0 + 3) continue;      // 後選模式：會吞沒觀測者的泡泡不在這條世界線的過去
      const x = Math.cos(ang)*rr, y = Math.sin(ang)*rr;
      const own = Territory.ownerAt(F, circles, x, y);
      let rel = 1;
      if(own){
        if(Territory.arrival(own, x, y) > -p.R0*2) continue;   // 太貼近泡壁的地方不成核
        rel = VAC[own.b.vac].grel*tune.innerMul;
      }
      if(u*gmax >= rel) continue;
      const b = addBubble(x, y, rr, t, own ? own.b : null);
      if(b) circles.push(U.circleAt(b, t));
    }
  }
  /* 退場：永遠不會流出模擬範圍的巨大泡泡（吞沒了觀測者的那些），一旦在整個模擬範圍內已經不可能再擁有任何地盤，就讓它退場。
     否則它們會一層層累積、半徑無限增長，彼此之間的幾何計算終究會失去精度，造成歸屬來回跳動與繪製變慢。
     判斷條件（三者任一）：被自己的子孫完整覆蓋；被一個勝過它的宇宙以疇壁完整佔據；或與同種真空的另一個泡泡都已覆蓋整個範圍（保留較早誕生者）。 */
  function retire(){
    const t = U.tSim, Rg = p.RGEN + 200;
    const live = U.live.filter(b => b.texit > t && b.tn < t);
    if(live.length < 2) return;
    const C = new Map(live.map(b => [b, U.circleAt(b, t)]));
    const covers = c => Math.hypot(c.cx, c.cy) + Rg < c.r;
    const ring = []; for(let k=0;k<48;k++) ring.push([Math.cos(TAU*k/48)*Rg, Math.sin(TAU*k/48)*Rg]); ring.push([0, 0]);
    const F = U.frame(t);
    for(const b of live){
      if(isFinite(b.texit)) continue;
      const cb = C.get(b);
      for(const o of live){
        if(o === b) continue;
        const co = C.get(o);
        if(!covers(co)) continue;
        let gone = false;
        if(Territory.isAncestor(b, o)) gone = true;
        else if(!Territory.related(b, o)){
          // 用與畫面、成核完全相同的規則判斷（包含「光錐被包住時沿用祖先疇壁」的情況）
          const R = Territory.rule(F, co, cb);
          if(!R) gone = false;
          else if(R.kind === 'merge') gone = covers(cb) && (o.tn < b.tn || (o.tn === b.tn && o.id < b.id));
          else if(R.kind === 'wall') gone = R.W === co && ring.every(([x, y]) => Territory.arrival(cb, x, y) >= 0 || !R.g.lSide(x, y));
          else if(R.kind === 'inherit'){
            if(R.X === cb) gone = !R.free && (!R.g || ring.every(([x, y]) => !R.g.lSide(x, y)));
            else gone = !!R.free;      // o 在 b 的光錐內且不受 b 限制，又已覆蓋整個範圍：b 再也拿不到地盤
          }
        }
        if(gone){ setExit(b, t + STEP/2); notify('retire', b); break; }   // 從下一步起退場（這一步誕生的泡泡仍看得到它）
      }
    }
  }

  /* ---------- 使用者介入 ----------
     U.check(a, t)：在 t 時刻（預設為現在）能不能這樣做，回傳 { ok, why }。
     U.act(a)  ：記錄動作，並在下一個模擬步生效（與影格率無關，才能重現）。不合法的動作不會被記錄。
     介入一律發生在「現在」。要從過去介入，先以 U.fork(t) 回到那一刻 —— 之後的歷史會被捨棄。 */
  const FOCUS_CAP = .1*p.RGEN, FOCUS_V = p.H*Math.max(.1*p.RGEN, .9*p.RGEN - p.RH);
  /* 觀測者移動的額度。移動得比模擬範圍邊緣的膨脹還快，就會看到從未模擬過的區域，所以要限速 */
  U.focusBudget = t => { const f = U.foci[U.foci.length - 1]; return f ? Math.min(FOCUS_CAP, f.left + FOCUS_V*Math.max(0, t - f.t)) : FOCUS_CAP; };
  const family = (b, t) => U.aliveAt(t).filter(o => o === b || Territory.isAncestor(b, o)).sort((x, y) => x.id - y.id);
  /* t 時刻當時所知的流出時刻（之後可能因退場、移動而改變） */
  const exitAt = (b, t) => { let v = b.texit; if(b.tx) for(const e of b.tx) if(e.t <= t) v = e.v; return v; };
  /* 推動後的軌跡：累計速度不超過光速（|u| ≤ RH） */
  function pushed(b, dx, dy, t){
    const c = U.circleAt(b, t), s = b.mv ? segAt(b, t) : null; let ux = (s ? s.ux : 0) + dx, uy = (s ? s.uy : 0) + dy;
    const l = Math.hypot(ux, uy); if(l > p.RH){ ux *= p.RH/l; uy *= p.RH/l; }
    return { t, x: c.cx, y: c.cy, ux, uy };
  }
  const swallows = (b, s) => { const e = E(b, s.t); return Math.hypot(s.x + s.ux, s.y + s.uy) <= p.R0*e + p.RH*(e - 1) + p.RH; };
  const no = why => ({ ok: false, why });
  function check(a, t){
    if(a.type === 'nucleate'){
      const V = VAC[a.vac]; if(!V) return no('沒有這種真空');
      const [x, y] = U.carry(a.x, a.y, a.t, t), d = Math.hypot(x, y);
      if(d > p.RGEN) return no('超出模擬範圍');
      if(!p.typical && d < p.RH + p.R0 + 3) return no('離觀測者太近：後選模式下，會吞沒觀測者的泡泡不存在於這條世界線。可改用典型觀測者模式');
      const own = U.ownerAt(x, y, t), O = own && VAC[own.b.vac];
      if(O && O.kind !== 'ds') return no(`${O.name}已不再暴脹，無法再穿隧出新的泡泡`);
      if(O && Territory.arrival(own, x, y) > -p.R0*2) return no('太靠近泡壁');
      if(O && V.eps >= O.eps) return no(`只能穿隧到能量更低的真空：${V.name}的能量不低於這裡的${O.name}`);
      return { ok: true, x, y, d, parent: own ? own.b : null };
    }
    if(a.type === 'push' || a.type === 'remove'){
      const b = U.aliveAt(t).find(o => o.id === a.id); if(!b) return no('這個泡泡已不在模擬範圍內');
      if(a.type === 'push' && !p.typical) for(const o of family(b, t)) if(isFinite(exitAt(o, t)) && swallows(o, pushed(o, a.x, a.y, t))) return no('會推去吞沒觀測者：後選模式下不允許。可改用典型觀測者模式');
      return { ok: true, b };
    }
    if(a.type === 'weight' && !VAC[a.vac]) return no('沒有這種真空');
    if(a.type === 'focus' && U.focusBudget(t + STEP) < 1e-6) return no('移動太快');
    return { ok: true };
  }
  U.check = (a, t = U.tSim) => { const q = normalizeAction(a); return q ? check(q, t) : no('動作格式不正確'); };
  U.act = a => {
    let q = normalizeAction(a); if(!q) return no('動作格式不正確');
    if(q.type === 'focus'){   // 超過限速的部分先截掉，記錄實際移動的量
      const l = Math.hypot(q.x, q.y), m = U.focusBudget(U.tSim + STEP); if(l > m) q = normalizeAction({ ...q, x: q.x*m/l, y: q.y*m/l });
    }
    const r = check(q, U.tSim); if(!r.ok) return r;
    q.n = U.stepN + 1;
    // 介入會改變之後的歷史，預先載入而尚未生效的動作就不再適用
    const over = (cutN === U.stepN ? cutOff : []).concat(U.actions.slice(done).filter(o => o.n > q.n)); cutOff = [];
    if(over.length) q.cut = over;                                            // 被這次介入取代的動作，復原時放回去
    U.actions = U.actions.filter((o, i) => i < done || o.n <= q.n);
    const same = U.actions.findIndex((o, i) => i >= done && o.type === q.type && ((q.type === 'tune' && o.key === q.key) || (q.type === 'weight' && o.vac === q.vac)));
    if(same >= 0){ if(U.actions[same].cut) q.cut = U.actions[same].cut; U.actions[same] = q; }                                       // 同一步內重複調整同一個參數，只留最後一次
    else if(q.type === 'focus') U.actions.splice(done, 0, q);                // 換原點先做，同一步的其他動作才會用新的座標
    else U.actions.push(q);
    return { ok: true, action: q };
  };
  function apply(a){
    const t = U.tSim, r = check(a, t);
    if(r.ok){
      if(a.type === 'tune'){ tune[a.key] = a.value; if(a.key === 'wallK') kT.push({ t, k: a.value }); }
      else if(a.type === 'weight') U.weights[a.vac] = a.value;
      else if(a.type === 'nucleate') a.born = addBubble(r.x, r.y, r.d, t, r.parent, a.vac).id;
      else if(a.type === 'remove') for(const o of family(r.b, t)) setExit(o, t);
      else if(a.type === 'push'){ for(const o of family(r.b, t)){ addSeg(o, pushed(o, a.x, a.y, t)); setExit(o, Math.max(t + STEP/2, exitTime(o))); } tcCache.clear(); }
      else if(a.type === 'focus'){
        const m = U.focusBudget(t), l = Math.hypot(a.x, a.y), k = l > m ? m/l : 1, x = a.x*k, y = a.y*k;
        // 規則會用到已退場的祖先，所以祖先也要一起換座標
        const all = new Set(U.live); for(const b of U.live) for(let q = b.parent; q && !all.has(q); q = q.parent) all.add(q);
        for(const b of all){ const c = U.circleAt(b, t), s = b.mv ? segAt(b, t) : null; addSeg(b, { t, x: c.cx - x, y: c.cy - y, ux: s ? s.ux : 0, uy: s ? s.uy : 0 }); }
        U.foci.push({ t, x, y, left: m - l*k });
        for(const b of U.live) if(b.texit > t) setExit(b, Math.max(t + STEP/2, exitTime(b)));
      }
    }
    a.ok = r.ok; notify('act', a);
  }

  /* 回到過去的 t 時刻，捨棄之後的歷史（包含之後的動作）。之後再推進：不介入就會得到與原本完全相同的歷史。
     不需要從頭重算：每一步的亂數狀態都有記錄，其餘狀態都能由保留的歷史還原。 */
  let cutOff = [], cutN = -1;                                                  // 上一次分岔捨棄的動作，與分岔所在的步數
  U.fork = t => {
    const n = Math.max(rngBase, Math.min(U.stepN, Math.floor(t/STEP + 1e-6))), T = n*STEP, cut = T + STEP/4;
    const removed = U.hist.splice(U.bornBy(cut));
    for(const b of removed) U.vacCount[b.vac]--;
    if(removed.length) U.nextId = removed[0].id;
    U.longs = U.longs.filter(b => b.tn <= cut);
    const kept = new Set(U.hist.concat(U.longs)), all = new Set(kept);
    for(const b of kept) for(let q = b.parent; q && !all.has(q); q = q.parent) all.add(q);
    for(const b of all){
      if(b.mv){ while(b.mv.length && b.mv[b.mv.length - 1].t > cut) b.mv.pop(); if(!b.mv.length) b.mv = undefined; }
      if(b.tx){ while(b.tx[b.tx.length - 1].t > cut) b.tx.pop(); b.texit = b.tx[b.tx.length - 1].v; }
    }
    U.live = [...kept].filter(b => b.texit > T).sort((a, b) => a.id - b.id);
    while(U.foci.length && U.foci[U.foci.length - 1].t > cut) U.foci.pop();
    while(kT[kT.length - 1].t > cut) kT.pop();
    cutOff = U.actions.filter(a => a.n > n); cutN = n;
    U.actions = U.actions.filter(a => a.n <= n); done = U.actions.length;
    Object.assign(tune, U.tune0); U.weights = VAC.map(v => v.w);
    for(const a of U.actions) if(a.ok){ if(a.type === 'tune') tune[a.key] = a.value; else if(a.type === 'weight') U.weights[a.vac] = a.value; }
    const k = Math.floor(T/BUCKET); U.buckets.length = Math.max(0, Math.min(U.buckets.length, k - U.bucketBase));
    U.buckets.push(U.bornBy(cut) - U.bornBy(k*BUCKET - 1e-9));
    rngLog.length = n - rngBase + 1; rng.set(rngLog[n - rngBase]);
    U.stepN = n; U.tSim = T; U.acc = 0; tcCache.clear();
    notify('fork', T);
    return T;
  };
  /* 復原最後一個動作（可限定種類）：回到它生效之前，之後的演化就像從來沒有做過它。太久以前、已超出保留範圍的無法復原。
     · 它若是從過去分岔出來的，放回當時被取代的動作，依序重播 → 重得原本的歷史
     · 否則重播它之後的其他動作。少了它，之後誕生的泡泡編號會不同，所以指名那些泡泡的動作不再適用 */
  const again = o => { const c = normalizeAction(o); c.n = o.n; if(o.cut) c.cut = o.cut; return c; };
  U.undo = types => {
    let j = U.actions.length - 1; while(j >= 0 && types && !types.includes(U.actions[j].type)) j--;
    const a = U.actions[j]; if(!a || (j < done && a.n - 1 < rngBase)) return false;
    const before = U.actions.slice(0, j).filter(o => o.n === a.n), after = U.actions.slice(j + 1);
    if(j < done) U.fork((a.n - 1)*STEP + STEP/8);
    else { U.actions.length = j; before.length = 0; notify('fork', U.tSim); }    // 還沒重播到的動作：直接取消，不必回到過去
    U.actions.push(...before.map(again), ...(a.cut ? after.filter(o => o.n === a.n).concat(a.cut) : after.filter(o => o.id === undefined || o.id < U.nextId)).map(again));
    cutOff = [];
    return true;
  };

  U.advance = dt => {
    U.acc += dt;
    let n = 0;
    while(U.acc >= STEP && n < 20000){
      U.acc -= STEP; U.stepN++; U.tSim = U.stepN*STEP; n++;
      while(done < U.actions.length && U.actions[done].n <= U.stepN) apply(U.actions[done++]);
      nucleate();
      if(U.stepN % 30 === 0) retire();
      rngLog.push(rng.get());
    }
    if(U.live.some(b => b.texit <= U.tSim)) U.live = U.live.filter(b => b.texit > U.tSim);
    const k = Math.floor(U.tLive/BUCKET) - U.bucketBase; while(U.buckets.length <= k) U.buckets.push(0);
    U.trim();
  };
  /* 只保留回放視窗內的歷史：一般泡泡壽命不超過 LONG，視窗前 LONG 秒以前的可以丟；長壽泡泡另存在 longs */
  U.trim = () => {
    const tl = U.tLive;
    let cut = tl - U.window;
    if(U.hist.length > MAXB) cut = Math.max(cut, U.hist[U.hist.length - Math.floor(MAXB*.9)].tn + LONG + 1);
    cut = Math.min(cut, tl - 5);
    if(cut <= U.tStart + .5) return;
    U.tStart = cut;
    const old = Math.ceil(cut/STEP) - rngBase; if(old > 3000){ rngLog = rngLog.slice(old); rngBase += old; }
    const idx = U.bornBy(cut - LONG - 1);
    if(idx > 0){ U.hist.splice(0, idx); U.trimmed += idx; }
    if(U.longs.some(b => b.texit <= cut)) U.longs = U.longs.filter(b => b.texit > cut);
    const kb = Math.floor(cut/BUCKET) - U.bucketBase;
    if(kb > 0){ U.buckets.splice(0, kb); U.bucketBase += kb; }
  };
  U.presim = sec => { for(let i=0;i<Math.round(sec/STEP);i++) U.advance(STEP); };
  U.fingerprint = tMax => U.hist.filter(b => b.tn <= tMax).map(b => `${b.id}:${b.tn.toFixed(6)}:${b.x.toFixed(4)}:${b.y.toFixed(4)}:${b.vac}:${b.parent ? b.parent.id : 0}`).join('|');
  return U;
}
