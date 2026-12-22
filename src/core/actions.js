/* 核心｜動作紀錄：使用者介入演化的唯一途徑。
   相同種子 + 相同參數 + 相同動作紀錄 → 完全相同的歷史，所以介入也能回放、分岔、復原與分享。
   每個動作記錄它在第幾個模擬步（n）生效；實際套用在 universe.js。這裡只負責格式：檢查、量化、編碼成網址可用的短字串。

   種類與欄位：
   · tune     { key, value }        改變演化參數（gamma、innerMul、wallK）
   · weight   { vac, value }        改變某種真空的誕生權重（0 = 不再誕生）
   · nucleate { x, y, t, vac }      在 t 時刻的物理座標 (x, y) 放一個泡泡（之後隨膨脹帶到生效時刻）
   · push     { id, x, y }          推動泡泡（與它內部的所有子孫）：(x, y) 是最終位移，以生效當下的物理長度計
   · remove   { id }                抹除泡泡與它內部的所有子孫
   · focus    { x, y }              把觀測者與模擬區域移到物理座標 (x, y) */
export const TUNE_KEYS = ['gamma', 'innerMul', 'wallK'];

/* 每種動作的欄位順序（編碼用）。型別：f 浮點、i 非負整數、k 參數名稱 */
const SPEC = {
  tune: [['key', 'k'], ['value', 'f']],
  weight: [['vac', 'i'], ['value', 'f']],
  nucleate: [['x', 'f'], ['y', 'f'], ['t', 'f'], ['vac', 'i']],
  push: [['id', 'i'], ['x', 'f'], ['y', 'f']],
  remove: [['id', 'i']],
  focus: [['x', 'f'], ['y', 'f']],
};
const CODES = { tune: 't', weight: 'w', nucleate: 'n', push: 'p', remove: 'r', focus: 'f' };
const TYPES = Object.fromEntries(Object.entries(CODES).map(([k, v]) => [v, k]));

/* 檢查欄位並量化成 9 位有效數字。記錄與套用的是同一個數值，編碼後再解碼也不會有差異。格式不對時回傳 null */
export function normalizeAction(a){
  const spec = a && Object.hasOwn(SPEC, a.type) ? SPEC[a.type] : null;
  if(!spec) return null;
  const out = { type: a.type };
  for(const [name, kind] of spec){
    const v = a[name];
    if(kind === 'k'){ if(!TUNE_KEYS.includes(v)) return null; out[name] = v; }
    else if(typeof v !== 'number' || !isFinite(v)) return null;
    else if(kind === 'i'){ if(!Number.isInteger(v) || v < 0) return null; out[name] = v; }
    else out[name] = +v.toPrecision(9);
  }
  if((a.type === 'tune' || a.type === 'weight') && out.value < 0) return null;
  return out;
}

/* 動作清單 ↔ 只含網址安全字元的字串。步數以差值記錄，縮短長度 */
export function encodeActions(actions){
  let n0 = 0;
  return actions.map(a => {
    const head = CODES[a.type] + (a.n - n0); n0 = a.n;
    return [head, ...SPEC[a.type].map(([name, kind]) => kind === 'k' ? TUNE_KEYS.indexOf(a[name]) : String(a[name]).replace('e+', 'e'))].join('_');
  }).join('~');
}
export function decodeActions(str){
  const out = []; let n = 0;
  for(const item of String(str || '').split('~')){
    if(!item) continue;
    const [head, ...f] = item.split('_'), type = TYPES[head[0]], dn = Number(head.slice(1));
    if(!type || !Number.isInteger(dn) || dn < 0 || f.length !== SPEC[type].length) return null;
    const a = { type };
    SPEC[type].forEach(([name, kind], i) => { a[name] = kind === 'k' ? TUNE_KEYS[Number(f[i])] : f[i] === '' ? NaN : Number(f[i]); });
    const q = normalizeAction(a); if(!q) return null;
    n += dn; q.n = n; out.push(q);
  }
  return out;
}
