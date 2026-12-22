/* 介面｜設定面板：顯示開關、即時參數、宇宙參數、種子、真空地景、視角模式、分享連結、介入與分岔、重新開始（restart 會建立新的宇宙實例）。 */
import { emit } from '../app/hooks.js';
import { S } from '../app/state.js';
import { K, colSeen, isHab, tune } from '../app/config.js';
import { STEP, createUniverse } from '../core/universe.js';
import { decodeActions, encodeActions } from '../core/actions.js';
import { MAXZ, P, animateZoom, buildPalettes, clampCam, defaultZoom } from '../render/camera.js';
import { opt, resetTemporal, rgba } from '../render/scene.js';
import { card } from './card.js';
import { $ } from './dom.js';
import { drawSpark } from './timeline.js';

/* 控制面板 */
export const OPT_IDS = { optGrid:'grid', optWarp:'warp', optHz:'hz', optQ:'q', optNeb:'neb', optStars:'stars', optCol:'col', optFlash:'flash', optLbl:'lbl', optVig:'vig' };

/* key：會影響演化的參數（以動作紀錄的形式交給模擬核心）；unit：滑桿數值換算成實際數值的倍率；url：分享連結中的名稱 */
export const LIVE_P = [
  { id:'gamma', label:'穿隧成核率 Γ', min:.5, max:8, step:.1, def:2.5, fmt:v => `${v.toFixed(1)} × 10⁻⁶`, key:'gamma', unit:1e-6, url:'G',
    note:'每單位體積、單位時間發生量子穿隧的機率。Γ 越小，泡泡越難填滿假真空，暴脹越「永恆」。' },
  { id:'innerMul', label:'口袋宇宙內部穿隧倍率', min:0, max:3, step:.05, def:1, fmt:v => `${v.toFixed(2)}×`, key:'innerMul', unit:1, url:'in',
    note:'正真空能的口袋宇宙內部，穿隧出下一層泡泡的速率倍數。設為 0 就不會產生巢狀泡泡。' },
  { id:'wallK', label:'疇壁速度倍率', min:0, max:2, step:.05, def:1, fmt:v => `${v.toFixed(2)}×`, key:'wallK', unit:1, url:'wall',
    note:'不同真空之間的疇壁被能量差推動的速度。設為 0 時疇壁不再推進，只隨膨脹拉長。' },
  { id:'habTol', label:'宜居容許範圍', min:5, max:80, step:1, def:30, fmt:v => `1/α 在 137 ± ${v}`, set:v => K.habTol = v,
    note:'精細結構常數要多接近我們的宇宙，才標記為可能宜居（✦）。' },
  { id:'gridBase', label:'網格密度', min:14, max:60, step:1, def:26, fmt:v => `${v} px`, set:v => K.gridBase = v,
    note:'最細一層網格的螢幕間距。數字越小網格越密。' },
  { id:'warp', label:'扭曲強度', min:0, max:3, step:.05, def:1, fmt:v => `${v.toFixed(2)}×`, set:v => K.warp = v,
    note:'泡壁張力、哈伯視界與量子抖動讓網格彎曲的程度。' },
  { id:'neb', label:'能量雲亮度', min:0, max:1.8, step:.05, def:1, fmt:v => `${v.toFixed(2)}×`, set:v => K.neb = v,
    note:'代表假真空能量密度的背景雲。' },
  { id:'ripples', label:'量子漲落密度', min:0, max:8, step:1, def:2, fmt:v => `${v * 5} 個／秒`, set:v => K.ripples = v,
    note:'哈伯視界內每秒出現的漲落數量。' },
  { id:'stars', label:'泡內星光', min:0, max:1.5, step:.05, def:1, fmt:v => `${v.toFixed(2)}×`, set:v => K.stars = v,
    note:'口袋宇宙冷卻後浮現的星系與恆星亮度。' },
  { id:'lblMin', label:'編號顯示門檻', min:10, max:160, step:2, def:38, fmt:v => `半徑 > ${v} px`, set:v => K.lblMin = v,
    note:'泡泡在螢幕上大於這個半徑才會標上編號。' },
];

export const UNI_P = [
  { id:'hub', url:'H', label:'哈伯參數 H', min:.08, max:.7, step:.01, def:.25, fmt:v => `${v.toFixed(2)} / 秒`,
    note:'每秒膨脹的 e-fold 數，也就是暴脹的速率。' },
  { id:'rh', url:'RH', label:'哈伯半徑 R<sub>H</sub>', min:50, max:280, step:5, def:140, fmt:v => `${v} px`,
    note:'等於 c / H。決定視界大小，也決定泡壁擴張的光速 c。' },
  { id:'r0', url:'R0', label:'泡泡初始半徑', min:1, max:30, step:1, def:3, fmt:v => `${v} px`,
    note:'穿隧剛完成時，真真空泡泡的大小。' },
  { id:'rgen', url:'range', label:'模擬範圍', min:1500, max:6000, step:100, def:3000, fmt:v => `${v} px`,
    note:'離觀測者多遠以內會產生泡泡。越大可縮得越遠，但也越吃效能。' },
  { id:'vacN', url:'vac', label:'真空種類數', min:4, max:16, step:1, def:12, fmt:v => `${v} 種`,
    note:'這個宇宙的地景裡有多少種可能的真空。種類越少，同種真空相遇融合的機會越多。' },
  { id:'crunchP', url:'ads', label:'負真空能比例', min:0, max:.6, step:.01, def:.25, fmt:v => `${Math.round(v*100)}%`,
    note:'地景中真空能為負、終將走向大擠壓的真空所佔比例。' },
  { id:'oddDimP', url:'dim', label:'異常維度比例', min:0, max:.6, step:.01, def:.15, fmt:v => `${Math.round(v*100)}%`,
    note:'空間維度不是 3 的真空所佔比例。' },
  { id:'tension', url:'tension', label:'疇壁張力差異', min:0, max:1, step:.05, def:0, fmt:v => v ? `最多 ${Math.pow(4, v).toFixed(1)} 倍` : '全部相同',
    note:'每一對真空之間的疇壁有自己的張力，由種子決定。張力大的疇壁較難推動，能量差相同也可能走得很慢。' },
  { id:'voidP', url:'void', label:'空無泡泡比例', min:0, max:.3, step:.01, def:0, fmt:v => v ? `${Math.round(v*100)}%` : '無',
    note:'裡面連時空都不存在的泡泡（維騰的「空無泡泡」）。泡壁以接近光速擴張，勝過任何真空。' },
  { id:'presim', url:'pre', label:'預先演化時間', min:0, max:60, step:1, def:18, fmt:v => `${v} 秒`,
    note:'重新開始時先在背景跑多久，讓畫面一開始就有泡泡與可回看的歷史。' },
];

export const uniVal = {};

export function buildSliders(host, list, onInput){
  for(const p of list){
    const w = document.createElement('div'); w.className = 'sl';
    w.innerHTML = `<label for="p_${p.id}"><span>${p.label}</span><output id="o_${p.id}"></output></label>`+
      `<input type="range" id="p_${p.id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.def}">`+
      (p.note ? `<p class="note">${p.note}</p>` : '');
    host.appendChild(w);
    const inp = w.querySelector('input'), out = w.querySelector('output');
    const upd = () => { const v = parseFloat(inp.value); out.textContent = p.fmt(v); onInput(p, v); };
    inp.addEventListener('input', upd);
    p.el = inp; p.upd = upd; upd();
  }
}

export let uniReady = false;

/* 開啟頁面時，網址裡附帶的動作紀錄 */
export let initialScript = [];

export function refreshDerived(){
  const h = uniVal.hub, rh = uniVal.rh;
  const q = S.U ? S.U.p : {};
  const dirty = !S.U || h !== q.H || rh !== q.RH || uniVal.r0 !== q.R0 || uniVal.rgen !== q.RGEN || uniVal.presim !== S.PRESIM ||
    uniVal.vacN !== q.vacN || uniVal.crunchP !== q.crunchP || uniVal.oddDimP !== q.oddDimP || uniVal.tension !== q.tension || uniVal.voidP !== q.voidP ||
    parseSeed($('seedIn').value) !== q.seed || ($('obsSel').value === 'typical') !== q.typical;
  $('derived').innerHTML =
    `泡壁速度 c = H·R<sub>H</sub> = <b>${(h*rh).toFixed(1)} px/s</b><br>`+
    `空間倍增時間 ln2 / H = <b>${(Math.LN2/h).toFixed(2)} 秒</b><br>`+
    `每分鐘膨脹 <b>10<sup>${(h*60/Math.LN10).toFixed(1)}</sup></b> 倍`;
  $('applyBtn').classList.toggle('dirty', dirty);
  $('applyBtn').textContent = dirty ? '套用並重新開始（有未套用的變更）' : '套用並重新開始';
}

export function parseSeed(str){
  str = String(str || '').trim();
  if(/^\d{1,10}$/.test(str)) return Number(str) >>> 0;
  let h = 2166136261; for(const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function landHTML(){
  return S.U.VAC.map(V => {
    const p = S.PAL[V.i];
    const tag = V.kind === 'void' ? '沒有時空，勝過任何真空' : V.kind === 'ads' ? `Λ<0，${V.crunchT.toFixed(1)} s 後大擠壓` : V.kind === 'tiny' ? `Λ≈0，不再暴脹，${V.hdT.toFixed(0)} s 後熱寂` : `Λ>0，仍在暴脹，內部穿隧 ${V.grel.toFixed(2)}Γ`;
    const hab = isHab({ vac: V.i }) ? ' ✦' : '';
    return `<div class="vr"><i style="background:radial-gradient(circle,${rgba(p.core,1)} 40%,${rgba(p.rim,1)} 75%,${rgba(p.wall,1)} 100%)"></i>`+
      `<span><b>${V.name}${hab}</b>　${tag}${V.dims !== 3 && V.kind !== 'void' ? `，${V.dims} 維` : ''}</span><em id="vc${V.i}">0</em></div>`;
  }).join('');
}

export function updateLandCounts(){ for(const V of S.U.VAC){ const el = document.getElementById('vc' + V.i); if(el) el.textContent = S.U.vacCount[V.i].toLocaleString('zh-TW'); } }

/* ---------- 分享連結 ----------
   網址 # 之後完整描述一個宇宙：種子、觀測者模式、所有與預設不同的參數（宇宙參數與開始時的演化參數），以及選用的動作紀錄 act。
   沒寫的參數就是預設值，所以同一個連結在任何人手上都會得到同一個宇宙。 */
const urlParams = () => [...UNI_P, ...LIVE_P.filter(p => p.key)];

function hashOf(script){
  const q = S.U.p, now = { hub: q.H, rh: q.RH, r0: q.R0, rgen: q.RGEN, vacN: q.vacN, crunchP: q.crunchP, oddDimP: q.oddDimP, tension: q.tension, voidP: q.voidP, presim: S.PRESIM };
  let h = '#seed=' + q.seed + (q.typical ? '&obs=typical' : '');
  for(const p of urlParams()){ const v = p.key ? +(S.U.tune0[p.key]/p.unit).toPrecision(6) : now[p.id]; if(v !== p.def) h += `&${p.url}=${v}`; }
  return h + (script.length ? '&act=' + encodeActions(script) : '');
}

/* 目前宇宙的完整連結，包含到目前為止的所有介入 */
export const shareLink = () => location.href.split('#')[0] + hashOf(S.U.actions);

/* 讀取網址並填入各控制項，回傳其中的動作紀錄。數值一律限制在滑桿的範圍內 */
export function readHash(){
  const m = new URLSearchParams(location.hash.slice(1));
  $('seedIn').value = m.has('seed') ? parseSeed(m.get('seed')) : (Math.random()*1e9) >>> 0;
  $('obsSel').value = m.get('obs') === 'typical' ? 'typical' : 'post';
  for(const p of urlParams()){
    const v = m.has(p.url) ? parseFloat(m.get(p.url)) : NaN;
    p.el.value = isFinite(v) ? Math.max(p.min, Math.min(p.max, v)) : p.def; p.upd();
  }
  const script = decodeActions(m.get('act'));
  if(!script) console.warn('連結中的動作紀錄無法辨識，已忽略');
  return script || [];
}

async function copyLink(){
  const url = shareLink(), btn = $('shareBtn'); let ok = true;
  try { await navigator.clipboard.writeText(url); }
  catch(e){ const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove(); }
  btn.textContent = ok ? (url.length > 4000 ? '已複製（連結很長，部分通訊軟體可能截斷）' : '已複製連結') : '瀏覽器不允許複製，請直接複製網址列';
  setTimeout(() => { btn.textContent = '複製這個宇宙的連結'; }, 2500);
}

/* ---------- 介入與分岔 ----------
   介入發生在「畫面上的這一刻」。回看過去時介入，會先從那一刻分岔：之後的歷史捨棄，改由新的歷史取代。
   先檢查再分岔，不合法的動作不會白白丟掉歷史。 */
/* 介入發生的時刻：畫面上的這一刻，對齊到模擬步（與分岔後的時刻一致，檢查結果才不會不同） */
export const actT = () => S.isLive ? S.U.tSim : Math.floor(S.tView/STEP + 1e-6)*STEP;
export function act(a){
  const r = S.U.check(a, actT()); if(!r.ok) return r;
  const lost = S.isLive ? 0 : S.U.tLive - S.tView;
  if(!S.isLive) forkAt(S.tView);
  return { ...S.U.act(a), forked: lost };
}
export function forkAt(t){ S.U.fork(t); S.tView = S.camT = S.U.tLive; S.isLive = true; S.playing = true; }
export function undo(types){
  if(!S.U.undo(types)) return false;
  S.tView = S.camT = S.U.tLive; S.isLive = true; S.playing = true; return true;
}

/* 滑桿跟上模擬核心的參數（重播動作紀錄、分岔、復原時會改變） */
let syncing = false;
function syncTune(){
  syncing = true;
  for(const p of LIVE_P) if(p.key){ p.el.value = +(S.U.tune[p.key]/p.unit).toPrecision(6); p.upd(); }
  syncing = false;
}
function setLive(p, v){
  if(!p.key){ p.set(v); return; }
  tune[p.key] = +(v*p.unit).toPrecision(9);
  if(S.U && !syncing) S.U.act({ type: 'tune', key: p.key, value: tune[p.key] });
}

/* ---------- 視角模式 ---------- */
export function setFollow(v){ S.follow = v; $('optFollow').checked = v; }
export function setComoving(v){
  S.comoving = v; $('optCom').checked = v;
  // 縮放會一路縮小到模擬範圍的極限為止，所以先放大，留下足夠的時間
  if(v && S.Z < S.minZ*8) animateZoom(Math.min(MAXZ, S.minZ*12)/S.Z);
}

/* 重新開始：用目前的參數建立一個全新的宇宙（舊的直接丟棄）。script：要重播的動作紀錄 */
export function restart(script = []){
  const seed = parseSeed($('seedIn').value);
  $('seedIn').value = seed;
  S.PRESIM = uniVal.presim;
  S.U = createUniverse({ seed, H: uniVal.hub, RH: uniVal.rh, R0: uniVal.r0, RGEN: uniVal.rgen, typical: $('obsSel').value === 'typical',
    vacN: uniVal.vacN, crunchP: uniVal.crunchP, oddDimP: uniVal.oddDimP, tension: uniVal.tension, voidP: uniVal.voidP }, tune, script);
  S.U.on('act', a => { if(a.type === 'tune') syncTune(); });
  S.U.on('fork', t => {
    syncTune(); colSeen.clear();
    if(S.selected && S.selected.tn > t + 1e-6){ S.selected = null; card.hidden = true; emit('select', null); }
  });
  S.U.window = S.HIST;
  S.HUB = S.U.p.H; S.RH = S.U.p.RH; S.R0 = S.U.p.R0; S.RGEN = S.U.p.RGEN;
  S.PAL = buildPalettes(S.U.VAC);
  $('landscape').innerHTML = landHTML(); $('sS').textContent = seed;
  S.obsEndKey = ''; $('banner').hidden = true; $('reseedBtn').hidden = true;
  resetTemporal();
  try { history.replaceState(null, '', hashOf(script)); } catch(e){}
  colSeen.clear(); S.pendingCol = [];
  S.tView = 0; S.isLive = true; S.playing = true; S.scrubbing = false;
  S.selected = null; card.hidden = true; S.zoomAnim = null;
  S.ease.x = S.ease.y = 0; setComoving(false);
  clampCam();
  S.U.presim(S.PRESIM); S.tView = S.U.tLive; S.prevT = S.camT = S.tView;
  drawSpark(); refreshDerived();
  emit('universe', S.U);
}

/* 模組初始化：依原本的執行順序，由 app/main.js 統一呼叫 */
export function init(){
  for(const [id,key] of Object.entries(OPT_IDS)) $(id).addEventListener('change', e => opt[key] = e.target.checked);
  buildSliders($('liveSliders'), LIVE_P, setLive);
  buildSliders($('uniSliders'), UNI_P, (p,v) => { uniVal[p.id] = v; if(uniReady) refreshDerived(); });
  initialScript = readHash();       // 初始種子：網址 #seed=… 優先，否則隨機
  uniReady = true;
  refreshDerived();
  $('applyBtn').addEventListener('click', () => restart());
  addEventListener('hashchange', () => restart(readHash()));      // 在同一個分頁貼上別人的連結
  $('shareBtn').addEventListener('click', copyLink);
  $('optFollow').addEventListener('change', e => setFollow(e.target.checked));
  $('optCom').addEventListener('change', e => setComoving(e.target.checked));
  $('seedIn').addEventListener('input', refreshDerived);
  $('obsSel').addEventListener('change', refreshDerived);
  $('seedRnd').addEventListener('click', () => { $('seedIn').value = (Math.random()*1e9) >>> 0; refreshDerived(); });
  $('bannerClose').addEventListener('click', () => { $('banner').hidden = true; });
  $('bannerNew').addEventListener('click', () => { $('seedIn').value = (Math.random()*1e9) >>> 0; restart(); });
  $('reseedBtn').addEventListener('click', () => { $('seedIn').value = (Math.random()*1e9) >>> 0; restart(); });
  $('resetAll').addEventListener('click', () => {
    for(const p of LIVE_P){ p.el.value = p.def; p.upd(); }
    for(const p of UNI_P){ p.el.value = p.def; p.upd(); }
    for(const [id,key] of Object.entries(OPT_IDS)){ $(id).checked = true; opt[key] = true; }
    $('obsSel').value = 'post'; setFollow(false);
    restart();
  });
  $('zin').addEventListener('click', () => animateZoom(1.8));
  $('zout').addEventListener('click', () => animateZoom(1/1.8));
  $('zreset').addEventListener('click', () => { S.zoomAnim = null; setComoving(false); S.Z = defaultZoom(); P.x = 0; P.y = 0; clampCam(); });
}
