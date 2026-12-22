/* 瀏覽器端到端測試：npm run test:e2e
   第一次執行前需下載瀏覽器：npx playwright install chromium
   內容：建置後的各版本能正常載入、不出錯；基本操作、網址分享、視角模式與介入工具；
   最後在 harness 版本中跑完整的自我檢查（含需要畫面的項目）。
   PERF_SOFT=1：繪製時間超標只提醒、不算失敗（CI 等速度不穩定的機器）。 */
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = v => 'file://' + path.join(root, 'dist', v + '.html');
let failed = 0;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

/* 每組測試用自己的分頁，互不影響，可以同時進行；訊息集中輸出 */
async function group(name, variant, hash, fn, init){
  const out = [], check = (ok, msg) => { out.push((ok ? '✓ ' : '✗ ') + msg); if(!ok) failed++; };
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 } }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if(m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errors.push(m.text()); });
  try {
    if(init) await page.addInitScript(init);
    await page.goto(url(variant) + hash); await page.waitForTimeout(1200);
    await fn(page, check);
  } catch(e){ check(false, '測試中斷：' + e.message.split('\n')[0]); }
  check(!errors.length, '沒有錯誤' + (errors.length ? '：' + errors[0] : ''));
  await ctx.close(); console.log([`— ${name}`, ...out].join('\n'));
}
/* 等到頁面中的條件成立（機器忙碌時畫面更新較慢，不能只等固定時間） */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 }).then(() => true, () => false);

const variants = fs.readdirSync(path.join(root, 'dist')).filter(f => f.endsWith('.html')).map(f => f.replace('.html', ''));
await Promise.all(variants.map(v => group(`載入 ${v}.html`, v, '#seed=4242', async (page, check) => check(await page.$eval('#sS', e => e.textContent) === '4242', '載入正常'))));

await Promise.all([
  group('基本操作', 'harness', '#seed=4242', async (page, check) => {
    let opened = false;
    for(let x = 420; x < 1100 && !opened; x += 50) for(let y = 30; y < 740 && !opened; y += 50){
      await page.mouse.click(x, y); await page.waitForTimeout(30);
      opened = !(await page.$eval('#card', e => e.hidden));
    }
    check(opened, '點選泡泡會開啟資訊卡');
    await page.evaluate(() => { document.getElementById('obsSel').value = 'typical'; document.getElementById('applyBtn').click(); });
    check(await until(page, () => document.getElementById('sO').textContent !== '假真空（暴脹中）'), '典型觀測者模式：觀測者會被泡泡吞沒');
    await page.evaluate(() => document.getElementById('resetAll').click());
    check(await page.evaluate(() => !__ei.U.p.typical), '還原預設也包含觀測者模式');
  }),
  group('鍵盤', 'harness', '#seed=4242', async (page, check) => {
    await page.focus('#controls summary'); await page.keyboard.press(' ');
    check(await page.evaluate(() => __ei.S.playing && !document.querySelector('#controls details').open), '焦點在設定區塊標題時，空白鍵是收合，不是暫停');
    await page.evaluate(() => { document.activeElement.blur(); for(const key of ['h', 'l', '+']) dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true })); });
    check(await page.evaluate(() => !document.body.classList.contains('ui-hidden')), '瀏覽器的 Ctrl 快捷鍵不會觸發模擬器的快捷鍵');
    check(await page.evaluate(() => { const d = [...document.querySelectorAll('#controls details')]; d.forEach(e => e.open = true); const ok = [...document.querySelectorAll('#controls select, #controls .apply')].every(e => e.getBoundingClientRect().right <= e.closest('details').getBoundingClientRect().right + 1); d.forEach(e => e.open = false); return ok; }), '設定面板內的欄位不會超出邊界');
    await page.keyboard.press('h'); check(await page.evaluate(() => document.body.classList.contains('ui-hidden')), 'H 隱藏面板');
  }),
  group('時間軸', 'harness', '#seed=1&obs=typical', async (page, check) => {
    const r = await page.evaluate(async () => { const a = __ei, wait = ms => new Promise(r => setTimeout(r, ms)); a.time.togglePlay(); a.U.window = 300; for(let i=0;i<400;i++) a.U.advance(1); a.step(1/60); await wait(50); return a.tView >= a.U.tStart && parseFloat(document.getElementById('thumb').style.left) >= 0; });
    check(r, '暫停到超出回放保留範圍時，停在最早的可回看時刻');
    await page.evaluate(() => { document.getElementById('seedIn').value = 1; __ei.restart(); for(let i=0;i<400;i++){ __ei.U.advance(1); const k = __ei.U.observer(__ei.U.tSim).kind; if(k === 'crunch' || k === 'heat') break; } __ei.time.goLive(); });
    check(await until(page, () => !document.getElementById('banner').hidden), '觀測者走到終局時出現提示');
    await page.evaluate(() => __ei.time.seek(__ei.U.tStart + 3));
    check(await until(page, () => document.getElementById('banner').hidden), '回看到終局之前，提示會消失');
  }),
  group('分享連結', 'harness', '#seed=4242', async (page, check) => {
    await page.evaluate(() => { location.hash = '#seed=777&obs=typical&H=0.4&vac=6&void=0.1&G=4'; });
    check(await until(page, () => { const p = __ei.U.p; return p.seed === 777 && p.typical && p.H === .4 && p.vacN === 6 && p.voidP === .1 && Math.abs(__ei.U.tune.gamma - 4e-6) < 1e-15; }), '在同一個分頁貼上連結會載入那個宇宙與所有參數');
    const a = await page.evaluate(() => { const e = __ei; for(const [k, v] of [['wallK', 1.6], ['innerMul', .5]]){ const el = document.getElementById('p_' + k); el.value = v; el.dispatchEvent(new Event('input')); e.U.advance(2); } e.U.advance(5); return { link: e.shareLink(), n: e.U.stepN, fp: e.U.fingerprint(1e9), acts: e.U.actions.length }; });
    const q = await page.context().newPage(); await q.goto(a.link); await q.waitForTimeout(500);
    const b = await q.evaluate(n => { const U = __ei.U; if(U.stepN < n) U.advance((n - U.stepN)/30 + .001); return { fp: U.fingerprint(n/30 + .001), slider: document.getElementById('p_wallK').value }; }, a.n);
    check(a.acts === 2 && a.fp === b.fp, `連結重現完全相同的歷史（含 ${a.acts} 次參數調整）`);
    check(b.slider === '1.6', '重播時滑桿跟著動作紀錄改變');
    await q.goto(url('harness') + '#seed=5&H=99&act=garbage'); await q.reload(); await q.waitForTimeout(400);
    check(await q.evaluate(() => __ei.U.p.H === .7 && __ei.U.actions.length === 0), '不合理的參數會被限制在範圍內，無法辨識的動作紀錄會被忽略');
  }),
  group('視角模式', 'harness', '#seed=4242', async (page, check) => {
    await page.evaluate(() => __ei.camera.setFollow(true));
    await page.mouse.move(700, 300); await page.mouse.down(); for(let i=1;i<=12;i++){ await page.mouse.move(700 - i*25, 300 + i*6); await page.waitForTimeout(16); } await page.mouse.up();
    check(await until(page, () => __ei.U.foci.length > 0 && Math.hypot(__ei.camera.P.x, __ei.camera.P.y) < 5), '大範圍視角：拖曳會移動觀測者，鏡頭與觀測者同行');
    const r = await page.evaluate(() => { const a = __ei; a.camera.setFollow(false); a.camera.setComoving(true); a.S.zoomAnim = null; a.camera.set(20, 0, a.S.minZ*10); const u = () => Math.log(a.camera.Z) + a.U.p.H*a.tView, u0 = u(); let m = 0; for(let i=0;i<60;i++){ a.step(1/30); m = Math.max(m, Math.abs(u() - u0)); } const on = a.S.comoving; for(let i=0;i<600 && a.S.comoving;i++) a.step(1/30); return { m, on, off: !a.S.comoving }; });
    check(r.on && r.m < 1e-6, '共動視角：縮放剛好抵銷膨脹'); check(r.off, '共動視角縮到極限時自動結束');
  }),
  group('介入工具', 'control', '#seed=4242', async (page, check) => {
    const acts = () => page.$$eval('#ctlLog [data-t]', l => l.length), msg = () => page.textContent('#toolMsg');
    await page.keyboard.press('2'); await page.mouse.click(700, 425);
    check((await msg()).includes('觀測者太近') && await acts() === 0, '不合法的放置會說明原因，且不留下紀錄');
    const now = () => page.$eval('#sT', e => parseFloat(e.textContent));
    let n = 0, at0; for(const [x, y] of [[500, 550], [520, 260], [900, 560], [880, 250], [470, 420]]){ const t = await now(); await page.mouse.click(x, y); await page.waitForTimeout(150); n = await acts(); if(n){ at0 = { x, y, t }; break; } }
    check(n === 1, '點擊放置泡泡');
    await page.keyboard.press('Escape'); await page.keyboard.press('3');
    const at = await until(page, () => document.querySelectorAll('#ctlLog [data-t]').length === 1 && /#\d+/.test(document.querySelector('#ctlLog').textContent)); check(at, '放置的泡泡已誕生');
    // 泡泡隨膨脹外流：算出它現在在畫面上的位置，再從那裡往觀測者的反方向拖
    await page.waitForTimeout(700); const E = Math.exp(.25*(await now() - at0.t + .15)), bx = 700 + (at0.x - 700)*E, by = 425 + (at0.y - 425)*E;
    await page.mouse.move(bx, by); await page.mouse.down(); await page.mouse.move(bx + (bx - 700)*.25, by + (by - 425)*.25, { steps: 4 }); await page.mouse.up();
    check(await until(page, () => document.querySelectorAll('#ctlLog [data-t]').length === 2 && document.querySelector('#ctlLog').textContent.includes('推動')) && (await msg()).includes('倍光速推動'), '拖曳推動泡泡');
    await page.evaluate(() => { const r = document.querySelector('#ctlWeights input'); r.value = 0; r.dispatchEvent(new Event('change', { bubbles: true })); });
    check(await until(page, () => document.querySelectorAll('#ctlLog [data-t]').length === 3), '調整誕生權重');
    // 點紀錄回到第一次介入的時刻，在那裡再介入一次：從那一刻分岔，之後的紀錄被新的歷史取代
    await page.evaluate(() => [...document.querySelectorAll('#ctlLog [data-t]')].at(-1).click()); await page.waitForTimeout(400);
    check(await until(page, () => !document.getElementById('live').classList.contains('on')), '點介入紀錄會回到那一刻');
    await page.evaluate(() => { const r = document.querySelector('#ctlWeights input'); r.value = 3; r.dispatchEvent(new Event('change', { bubbles: true })); });
    check((await msg()).includes('分岔') && await until(page, () => document.querySelectorAll('#ctlLog [data-t]').length === 2 && document.getElementById('live').classList.contains('on')), '回看時介入會從那一刻分岔');
    await page.keyboard.press('z'); check(await until(page, () => { const t = document.querySelector('#ctlLog').textContent; return document.querySelectorAll('#ctlLog [data-t]').length === 3 && t.includes('推動') && t.includes('放置'); }), 'Z 復原，被取代的介入也會回來');
  }),
  group('音樂開關', 'harness', '#seed=4242', async (page, check) => {
    const b = await page.locator('#musicBtn').boundingBox(); await page.mouse.move(b.x + b.width - 15, b.y + 9); await page.mouse.down(); await page.waitForTimeout(700); await page.mouse.up(); await page.waitForTimeout(500);
    check(await page.getAttribute('#musicBtn', 'aria-pressed') === 'true', '上次開著音樂時，直接按音樂鈕會開啟（不會開了又關）');
  }, () => localStorage.setItem('ei3:music', '1')),
  group('背景運行', 'harness', '#seed=4242', async (page, check) => {
    // 模擬瀏覽器在背景把計時幾乎停掉：畫面更新停止、背景計時器一次也沒有觸發，回到頁面時必須補上整段時間
    const d = await page.evaluate(async () => { const hide = v => { window.__stop = v; Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
      hide(true); const t = __ei.U.tLive, r = performance.now(); await new Promise(r => setTimeout(r, 1500)); const still = __ei.U.tLive - t; hide(false); return { still, got: __ei.U.tLive - t, want: (performance.now() - r)/1000 }; });
    check(d.still < .1 && Math.abs(d.got - d.want) < .15, `回到頁面時補上離開期間的演化（離開 ${d.want.toFixed(2)} 秒，補了 ${d.got.toFixed(2)} 秒）`);
  }, () => { localStorage.setItem('ei3:bg', '1'); window.Worker = class { postMessage(){} }; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(function g(t){ window.__stop ? raf(g) : f(t); }); }),
]);

// 完整自我檢查含效能量測，單獨執行
await group('自我檢查', 'harness', '#seed=4242', async (page, check) => {
  await page.evaluate(() => { document.getElementById('checkBtn').closest('details').open = true; });
  await page.click('#checkBtn');
  await page.waitForFunction(() => document.querySelector('#checkOut .sum'), null, { timeout: 300000 });
  for(const [cls, name, detail] of await page.$$eval('#checkOut li:not(.sum)', ls => ls.map(l => [l.className, l.querySelector('b').textContent.replace(/^[✓✗] /, ''), l.querySelector('span').textContent]))){
    const soft = process.env.PERF_SOFT && cls !== 'ok' && ['繪製效能', '巨大泡泡繪製'].includes(name);
    check(cls === 'ok' || soft, `${name}${cls === 'ok' ? '' : `：${detail}${soft ? '（僅提醒）' : ''}`}`);
  }
});

await browser.close();
console.log(failed ? `\n${failed} 項失敗` : '\n全部通過');
process.exit(failed ? 1 : 0);
