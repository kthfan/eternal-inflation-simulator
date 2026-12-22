/* 控制版：基礎版 + 介入工具（放泡泡、推動、抹除、調整真空的誕生權重）。所有介入都是可重現的動作紀錄 */
import { startApp } from '../../src/app/main.js';
import { control } from '../../plugins/control/index.js';
startApp({ plugins: [control()] });
