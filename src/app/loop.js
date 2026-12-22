/* 應用層｜主迴圈與啟動：推進模擬（stepWorld）、每格繪製與介面更新。 */
import { emit } from './hooks.js';
import { S } from './state.js';
import { Music, musicEvents } from '../audio/music.js';
import { P, clampCam, defaultZoom, resize, stepZoomAnim } from '../render/camera.js';
import { collect, render, shiftOrigin } from '../render/scene.js';
import { updateCard } from '../ui/card.js';
import { initialScript, restart, setComoving } from '../ui/controls.js';
import { autoQuality, updatePerf } from '../ui/perf.js';
import { updateStats } from '../ui/status.js';
import { drawSpark, goLive, updateTimeline } from '../ui/timeline.js';

export let uiT = 0, spT = 0, pfT = 0;

/* 畫面時刻由 t0 變成 t1 之後，調整鏡頭：
   · 期間觀測者移動過 → 座標原點換了，鏡頭與畫在空間上的紋理要跟著平移，畫面才不會跳。
     之後鏡頭再平順地移回觀測者身邊（ease）；若是跟著使用者的拖曳移動，鏡頭本來就已經在新的位置，不需要補。
   · 共動視角 → 縮放與膨脹互相抵銷，空間在畫面上靜止。 */
function moveCamera(t0, t1, dtR){
  if(t0 === t1 && !S.ease.x && !S.ease.y) return;
  const back = t1 < t0, lo = back ? t1 : t0, hi = back ? t0 : t1;
  if(hi - lo < 2) for(let i=S.U.foci.length-1;i>=0;i--){
    const f = S.U.foci[i]; if(f.t <= lo) break; if(f.t > hi) continue;
    const k = (back ? -1 : 1)*Math.exp(S.HUB*(t1 - f.t)), dx = f.x*k, dy = f.y*k;
    P.x -= dx; P.y -= dy; shiftOrigin(dx, dy);
    if(!(S.isLive && S.follow)){ S.ease.x += dx; S.ease.y += dy; }
  } else S.ease.x = S.ease.y = 0;
  const e = 1 - Math.exp(-5*dtR), ex = S.ease.x*e, ey = S.ease.y*e;
  P.x += ex; P.y += ey; S.ease.x -= ex; S.ease.y -= ey;
  if(Math.hypot(S.ease.x, S.ease.y)*S.Z < .3){ P.x += S.ease.x; P.y += S.ease.y; S.ease.x = S.ease.y = 0; }
  if(S.comoving && t0 !== t1){
    const k = Math.exp(S.HUB*(t1 - t0)), z = S.Z/k; P.x *= k; P.y *= k; S.Z = z; clampCam();
    if(!back && S.Z > z*1.0001) setComoving(false);      // 已縮到模擬範圍的極限，無法再抵銷膨脹
  } else clampCam();
}

/* 大範圍視角：鏡頭離開觀測者多遠，就把觀測者（連同模擬區域）往那裡移動。只在直播時有效，回看時拖曳只移動鏡頭 */
function followCamera(){
  if(!S.follow || !S.isLive || Math.hypot(P.x, P.y)*S.Z < 1) return;
  const last = S.U.foci[S.U.foci.length - 1];
  if(!last || S.U.tSim - last.t > .12) S.U.act({ type: 'focus', x: P.x, y: P.y });
}

// 推進模擬一步；draw 為 false 時（背景運行）只計算不繪製
export function stepWorld(dtR, draw){
  const dt = dtR*S.speed;
  followCamera();
  S.U.advance(dt);
  if(S.isLive) S.tView = S.U.tLive;
  else if(S.playing && !S.scrubbing){ S.tView += dt; if(S.tView >= S.U.tLive){ goLive(); } }
  if(S.tView < S.U.tStart) S.tView = S.U.tStart;      // 暫停太久：停留的時刻已超出回放保留範圍，跟著最早的可回看時刻走
  moveCamera(S.camT, S.tView, dtR); S.camT = S.tView;
  emit('frame', { dtR, dt, draw });
  S.pendingCol = [];
  if(draw){ stepZoomAnim(); render(S.tView); }
  else if(Music.on) collect(S.tView);
  if(Music.on){
    if(S.tView > S.prevT && S.tView - S.prevT < Math.max(.5, dt*1.2)) musicEvents(S.prevT, S.tView);
    Music.tick(dtR, S.HUB*S.tView/Math.LN2/4);
  }
  S.prevT = S.tView;
}

export function frame(now){
  requestAnimationFrame(frame);
  if(document.hidden) return;
  if(now - S.last < 1000/S.fpsCap - 2) return;          // 影格率上限
  const dtR = Math.min(.1, (now - S.last)/1000); S.last = now;
  const w0 = performance.now();
  stepWorld(dtR, true);
  updateTimeline();
  uiT += dtR; if(uiT > .2){ uiT = 0; updateStats(); updateCard(); }
  spT += dtR; if(spT > .5){ spT = 0; drawSpark(); }
  const work = performance.now() - w0;
  S.workEma += (work - S.workEma)*.08;
  S.fpsEma += (1/Math.max(dtR, 1e-3) - S.fpsEma)*.05;
  S.frames++; S.fpsClock += dtR; if(S.fpsClock >= 1){ S.fpsShown = Math.round(S.frames/S.fpsClock); S.frames = 0; S.fpsClock = 0; }
  autoQuality(dtR, now);
  pfT += dtR; if(pfT > 1){ pfT = 0; updatePerf(); }
}

/* 模組初始化：依原本的執行順序，由 app/main.js 統一呼叫 */
export function init(){
  /* ---------- 啟動 ---------- */
  resize();
  S.Z = defaultZoom();
  clampCam();
  restart(initialScript);
  drawSpark();
  S.prevT = S.tView;
  requestAnimationFrame(frame);
}
