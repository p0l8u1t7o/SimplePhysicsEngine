// 拍攝動畫片段（評估簡報每面一頁用，2026-12-01 使用者要求「每一頁補上拍攝動畫的 gif 動畫片段」）
//   每個拍攝姿態（SEGMENTS，7 個）錄一段 GIF：從手臂送進前約 0.9 s 到拍完退開，近看該站的相機與手臂（面板、相機小窗都藏起來）。
//   時間窗從網頁時間軸的拍攝軌（shot3／shot4）取，和 tools/motion-check.mjs 同一套；取第一次出現的那顆工件。
//   輸出 docs/optics-sim/clips/<姿態>.gif（只留本機）；faces.json（optics-sim.mjs 產生）的 images.clip 指到這裡。
//   node project-site/MotorBodyAOI-1st/tools/face-clips.mjs [--fps 15] [--port 0]
//   需要 Chrome／Edge 與 ffmpeg（tools/bin/，setup.ps1 -Ffmpeg）
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../../core/tools/serve.mjs';
import { openBrowser, sleep } from '../../../core/tools/cdp.mjs';
import { findFfmpeg } from '../../../core/tools/export-mp4.mjs';

const SITE = fileURLToPath(new URL('..', import.meta.url)), ID = 'MotorBodyAOI-1st';
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const FPS = +opt('--fps', 15), W = 960, H = 540, OUT_W = 560, PRE = .9, POST = .3;
// 近看各站的視角：[相機位置, 注視點]（世界 mm）：從機框內側、斜上方看手臂把工件送到台面支撐架的相機上方（相機朝上）
const CLIP_VIEWS = {
  3: [[-1250, 2000, 0], [-560, 1210, -420]],
  4: [[1250, 2000, 0], [520, 1210, -420]],
};

const ffmpeg = findFfmpeg();
if (!ffmpeg) { console.log('✗ 找不到 ffmpeg：先執行 scripts\\setup.ps1 -Ffmpeg'); process.exit(1); }
const server = await startServer({ port: +opt('--port', 0), quiet: true }), port = server.address().port;
const browser = await openBrowser({ width: W, height: H });
const out = join(SITE, 'docs', 'optics-sim', 'clips'); mkdirSync(out, { recursive: true });
let code = 0;
try {
  const open = async st => { if (!await browser.goto(`http://127.0.0.1:${port}/${ID}/?pause&clip&cam=${CLIP_VIEWS[st].flat().join(',')}`)) throw new Error('頁面載入逾時'); await sleep(1500); };
  await open(3);
  // 拍攝窗：shot3／shot4 軌上 seg 開→關；每個姿態取第一次
  const wins = await browser.evaluate(`(() => {
    const tl = window.sim.project.timeline, out = [];
    for (const [name, st] of [['shot3', 3], ['shot4', 4]]) {
      const steps = tl.tracks[name].steps; let prevOff = -1e9;
      for (const s of steps) {
        if (!s.end || !s.end.seg || out.some(o => o.seg === s.end.seg)) continue;
        const off = (steps.find(x => x.start >= s.start && x !== s && !(x.end && x.end.seg)) || s).start;
        out.push({ seg: s.end.seg, st, on: s.start, off, from: Math.max(s.start - ${PRE}, prevOff), to: off + ${POST} });
        prevOff = off + ${POST};
      }
    }
    return out;
  })()`);
  if (!wins.length) throw new Error('時間軸上找不到拍攝軌（shot3／shot4）');
  let at = 3;
  for (const w of wins) {
    if (w.st !== at) { await open(w.st); at = w.st; }
    const tmp = join(tmpdir(), `face-clip-${process.pid}-${w.seg}`); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    await browser.evaluate(`(() => { window.sim.seekTo(${w.from}); return true; })()`);
    await browser.frames(); await sleep(500); await browser.frames();
    const n = Math.max(2, Math.round((w.to - w.from) * FPS));
    for (let i = 0; i <= n; i++) {
      await browser.evaluate(`(() => { window.sim.seekTo(${w.from + i / FPS}); return true; })()`);
      await browser.frames();
      writeFileSync(join(tmp, `f${String(i).padStart(4, '0')}.png`), await browser.screenshot('png'));
    }
    const gif = join(out, `${w.seg}.gif`);
    const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', join(tmp, 'f%04d.png'),
      '-vf', `scale=${OUT_W}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-loop', '0', gif], { windowsHide: true, encoding: 'utf8' });
    rmSync(tmp, { recursive: true, force: true });
    if (r.status !== 0) throw new Error(`ffmpeg 失敗（${w.seg}）：${(r.stderr || '').slice(-300)}`);
    console.log(`${w.seg}  t ${w.from.toFixed(2)}～${w.to.toFixed(2)} s，${n + 1} 格 → ${gif}`);
  }
  const errs = browser.errors.splice(0);
  for (const e of errs) console.log(`✗ 主控台錯誤：${String(e).slice(0, 200)}`);
  if (errs.length) code = 1;
} catch (e) { console.log(`✗ ${e.message}`); code = 1; }
finally { await browser.close(); server.close(); }
process.exit(code);
