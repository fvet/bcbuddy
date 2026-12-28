// BC Buddy - end-to-end checks of the docked panel in a real browser.
//
// Loads the unpacked extension in a headless Chrome or Edge, on a small
// imitation of Business Central served from this machine, and runs the same
// steps twice: in a normal tab and in an app window (an installed web app).
//
//   node tests/e2e.mjs <path to chrome.exe or msedge.exe>
//
// tests/run-tests.ps1 calls it for every installed browser. No packages:
// Node 22 or newer for its WebSocket. Exit code 1 when a check fails.
//
// What it cannot see, because headless has no browser UI: the permission
// prompt for downloads and the email app opening the .eml.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const exe = process.argv[2];
if (!exe || !fs.existsSync(exe)) { console.error('Usage: node tests/e2e.mjs <browser executable>'); process.exit(2); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- the imitation of Business Central ---- */

const TOP = `<!DOCTYPE html><html lang="en-US"><title>Vendors - CRONUS</title><body style="margin:0;font:14px sans-serif">
<div id="O365_NavHeader" style="height:48px;background:#002050;color:#fff;display:flex;justify-content:flex-end">
<div style="display:flex"><div id="O365_MainLink_Help_container"><div><button style="width:48px;height:48px">?</button></div></div></div></div>
<iframe class="designer-client-frame" src="/BC/frame" style="border:0;width:100%;height:640px;display:block"></iframe></body></html>`;

// The client frame: one page, and window.tip() for the popup of a field with
// an error, whose Share details menu copies as BC's does.
const FRAME = `<!DOCTYPE html><body style="font:14px sans-serif"><div class="spa-container"><div class="spa-view"><h1>Vendor card (test page)</h1></div></div>
<div style="position:fixed;right:0;top:0;bottom:0;width:24px;background:#c00000"></div>
<script>
window.tip = () => {
  const t = document.createElement('div');
  t.className = 'ms-nav-customtooltip';
  t.style.cssText = 'width:300px;background:#fde7e9;padding:8px';
  t.innerHTML = '<div class="ms-cui-validationerror-tooltip"><div class="ms-cui-tooltip-description">The field Country code contains a value that was not found.</div><div class="ms-nav-validationerror-browsersideactions-container"><button class="fui-MenuButton">share</button></div></div>';
  document.querySelector('.spa-container').appendChild(t);
  t.querySelector('button').onclick = () => {
    const p = document.createElement('div');
    p.className = 'fui-MenuPopover';
    p.innerHTML = '<div role="menuitem">Copy error details</div>';
    document.body.appendChild(p);
    p.firstChild.onclick = () => {
      document.addEventListener('copy', e => { e.clipboardData.setData('text/plain', 'Session ID: 123'); e.preventDefault(); }, { once: true });
      document.execCommand('copy');
      p.remove();
    };
  };
};
</script></body>`;

/* ---- DevTools protocol ---- */

function connect(url, errors) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const waiting = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id) waiting.get(m.id)?.(m);
      else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || 'exception');
      else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url || '')) errors.push(m.params.entry.text);
    };
    ws.onerror = () => reject(new Error('no DevTools connection'));
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); })
    });
  });
}

/* ---- one run: a browser, a mode ---- */

let failed = 0;
let total = 0;
function check(name, ok, got) {
  total++;
  if (ok) return;
  failed++;
  console.log(`FAIL  ${name}${got === undefined ? '' : '  (got ' + JSON.stringify(got) + ')'}`);
}

async function run(mode, url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bcbuddy-e2e-'));
  const browser = spawn(exe, ['--headless=new', '--no-sandbox', '--disable-gpu', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--enable-unsafe-extension-debugging', '--remote-debugging-port=0', '--window-size=1200,800',
    mode === 'app' ? '--app=' + url : url], { stdio: 'ignore' });
  const errors = [];
  const is = (name, ok, got) => check(`${mode}: ${name}`, ok, got);
  try {
    let port = '', wsPath = '';
    for (let i = 0; i < 80 && !wsPath; i++) {
      await sleep(250);
      try { [port, wsPath] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { /* not yet */ }
    }
    const targets = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const main = await connect(`ws://127.0.0.1:${port}${wsPath}`, errors);
    const attach = async t => {
      const c = await connect(t.webSocketDebuggerUrl, errors);
      await c.send('Runtime.enable');
      await c.send('Log.enable');
      return c;
    };
    const ev = async (c, expression, gesture) => {
      const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: !!gesture });
      if (r.error) return 'CDP ' + r.error.message;
      if (r.result.exceptionDetails) return 'THROWN ' + r.result.exceptionDetails.exception?.description;
      return r.result.result.value;
    };
    const mouse = (c, type, x, y, extra = {}) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
    // Another tab may have come in front (a welcome page of the browser or of
    // another extension it loads by itself): a hidden page paints nothing.
    let front = null;
    const click = async (c, [x, y]) => { if (front) await front.send('Page.bringToFront'); await mouse(c, 'mousePressed', x, y); await mouse(c, 'mouseReleased', x, y); };
    const press = async (c, selector) => click(c, await ev(c, `(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`));

    const loaded = await main.send('Extensions.loadUnpacked', { path: root });
    if (!loaded.result) { is('the extension loads', false, loaded.error); return; }
    const id = loaded.result.id;
    await sleep(1500);
    const worker = await attach((await targets()).find(t => t.type === 'service_worker' && t.url.includes(id)));
    await ev(worker, `chrome.storage.local.set({settings:{webClientEnabled:true,feedbackEnabled:true,feedbackEmail:'helpdesk@example.com'}})`);
    const page = await attach((await targets()).find(t => t.type === 'page' && t.url.startsWith(url.split('?')[0])));
    await page.send('Page.enable');
    front = page;
    await page.send('Page.bringToFront');
    await page.send('Page.reload');
    await sleep(3000);
    const kinds = await ev(worker, `chrome.windows.getAll().then(l=>l.map(w=>w.type).join())`);
    is('the window is of the kind under test', kinds.split(',').includes(mode === 'app' ? 'app' : 'normal'), kinds);

    const state = async () => JSON.parse(await ev(page, `(()=>{const d=document.getElementById('bcb-dock');const f=document.querySelector('iframe.designer-client-frame');
      return JSON.stringify({open:!!d&&!d.hidden,dock:d?Math.round(d.getBoundingClientRect().width):0,bc:Math.round(f.getBoundingClientRect().width)})})()`));
    const frames = async () => (await targets()).filter(t => t.url.includes('sidepanel.html?'));
    const panel = async () => {
      const list = await frames();
      if (!list.length) return null;
      const c = await attach(list[list.length - 1]);
      await sleep(300);
      return c;
    };
    const icon = async () => {
      await click(page, await ev(page, `(()=>{const r=document.querySelector('#O365_MainLink_Help_container').previousElementSibling.querySelector('button').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`));
      await sleep(1800);
    };
    const view = f => ev(f, `['home','help','shortcuts'].filter(v=>!document.getElementById('view-'+v).hidden).join()`);

    await icon();
    let s = await state();
    is('the icon docks the panel and BC makes room', s.open && s.dock > 200 && s.bc < 1184 - 200, s);
    let f = await panel();
    is('it starts on the main view', await view(f) === 'home', await view(f));
    await press(f, '#go-shortcuts');
    await sleep(1200);
    is('the shortcuts view lists shortcuts', await ev(f, `document.querySelectorAll('#list dd').length`) > 0);
    // How far the first line of each explanation sits from the middle of its keys.
    const off = await ev(f, `Math.max(...[...document.querySelectorAll('#list dd')].map(d => {
      const key = d.previousElementSibling.querySelector('kbd').getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(d);
      const line = range.getClientRects()[0];
      return Math.abs((key.top + key.bottom) - (line.top + line.bottom)) / 2; }))`);
    is('each explanation is level with its keys', off <= 1.5, off);

    await press(f, '#dock-close');
    await sleep(1000);
    s = await state();
    is('X closes it and drops the frame', !s.open && (await frames()).length === 0, s);
    await icon();
    f = await panel();
    is('reopened, it is on the main view', await view(f) === 'home', await view(f));

    await press(f, '#dock-fold');
    await sleep(600);
    s = await state();
    is('the fold button folds it to a strip', s.open && s.dock < 60, s);
    await click(page, await ev(page, `(()=>{const r=document.getElementById('bcb-dock').getBoundingClientRect();return [r.x+r.width/2,r.y+26]})()`));
    await sleep(600);
    s = await state();
    is('the strip opens it again', s.dock > 200, s);
    const before = s.dock;
    const edge = await ev(page, `document.getElementById('bcb-dock').getBoundingClientRect().left`);
    await mouse(page, 'mousePressed', edge + 4, 300);
    await mouse(page, 'mouseMoved', edge - 100, 300, { buttons: 1 });
    await sleep(200);
    await mouse(page, 'mouseReleased', edge - 100, 300);
    await sleep(500);
    s = await state();
    is('the left edge resizes it', s.dock > before + 50, s);
    await press(f, '#dock-close');
    await sleep(1000);

    // Report a problem from the popup of a field, with the panel closed.
    await ev(page, `document.querySelector('iframe.designer-client-frame').contentWindow.tip()`);
    await sleep(800);
    const link = await ev(page, `(()=>{const fe=document.querySelector('iframe.designer-client-frame');const b=fe.contentDocument.querySelector('[data-bcb-error-link]');
      if(!b)return null;const r=b.getBoundingClientRect(),o=fe.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]})()`);
    is('the field popup has Report a problem', !!link);
    if (!link) return;
    await click(page, link);
    await sleep(4000);
    s = await state();
    is('it opens the panel', s.open, s);
    f = await panel();
    if (!f) return;
    is('on the report', await view(f) === 'help', await view(f));
    is('with a screenshot as a step', await ev(f, `document.querySelectorAll('#help-thumbs img').length`) === 1);
    is('and the error as its text', /Country code/.test(await ev(f, `document.getElementById('help-thumbs').textContent`)));

    // The drawing editor lives in a closed shadow root: only DevTools sees in.
    await press(f, '#help-thumbs .thumb-edit');
    await sleep(1500);
    const tree = await page.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n, key) => {
      const a = n.attributes || [];
      for (let i = 0; i < a.length; i += 2) if (a[i] === 'id' && a[i + 1] === key) return n;
      for (const c of [...(n.children || []), ...(n.shadowRoots || []), ...(n.contentDocument ? [n.contentDocument] : [])]) {
        const hit = find(c, key);
        if (hit) return hit;
      }
      return null;
    };
    const box = async key => {
      const n = find(tree.result.root, key);
      if (!n) return null;
      const q = (await page.send('DOM.getBoxModel', { nodeId: n.nodeId })).result.model.border;
      return { left: q[0], top: q[1], right: q[4], bottom: q[5] };
    };
    const win = await box('bcb-sp-ed-win');
    const bar = await box('bcb-sp-ed-bar');
    const shot = await box('bcb-sp-ed-canvas');
    const inner = await ev(page, `[innerWidth, innerHeight]`);
    is('the editor is a window that fits the page', !!win && win.left >= 0 && win.top >= 0 && win.right <= inner[0] && win.bottom <= inner[1], { win, inner });
    is('with the screenshot above the buttons, all inside it', !!win && !!bar && !!shot &&
      shot.top > win.top && shot.bottom <= bar.top && bar.bottom <= win.bottom + 1 && shot.left >= win.left && shot.right <= win.right, { win, shot, bar });
    if (process.env.BCB_SHOTS) {
      const png = await page.send('Page.captureScreenshot');
      fs.writeFileSync(path.join(process.env.BCB_SHOTS, `editor-${path.basename(exe, '.exe')}-${mode}.png`), Buffer.from(png.result.data, 'base64'));
    }
    // Crop: drag from well inside the screenshot to past its corner, save.
    const key = async (name, code, vk, modifiers = 0) => {
      for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: vk, modifiers });
    };
    const size = () => ev(f, `(async()=>{const i=document.querySelector('#help-thumbs img');await i.decode();return [i.naturalWidth,i.naturalHeight]})()`);
    const whole = await size();
    const tool = await box('bcb-sp-ed-crop');
    await click(page, [(tool.left + tool.right) / 2, (tool.top + tool.bottom) / 2]);
    await mouse(page, 'mousePressed', (shot.left + shot.right) / 2, (shot.top + shot.bottom) / 2);
    await mouse(page, 'mouseMoved', shot.right + 8, shot.bottom + 8, { buttons: 1 });
    await mouse(page, 'mouseReleased', shot.right + 8, shot.bottom + 8);
    await sleep(300);
    await key('Enter', 'Enter', 13);
    await sleep(1500);
    const part = await size();
    is('Crop keeps the part dragged around', Math.abs(part[0] - whole[0] / 2) <= 3 && Math.abs(part[1] - whole[1] / 2) <= 3, { whole, part });
    // Reopened, the crop is still there and Undo takes it back.
    await press(f, '#help-thumbs .thumb-edit');
    await sleep(1500);
    await key('z', 'KeyZ', 90, 2);
    await key('Enter', 'Enter', 13);
    await sleep(1500);
    const undone = await size();
    is('Undo brings the whole screenshot back', undone[0] === whole[0] && undone[1] === whole[1], { whole, undone });

    // Whole screen: BC takes the panel's room, so its own right edge (the red
    // bar) is at the right edge of the picture, and gives it up again after.
    const narrow = (await state()).bc;
    await press(f, '#help-add-full');
    await sleep(2500);
    const edgeColour = await ev(f, `(async()=>{const l=document.querySelectorAll('#help-thumbs img');const i=l[l.length-1];await i.decode();
      const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);
      return [l.length,...x.getImageData(c.width-20,Math.round(c.height/2),1,1).data.slice(0,3)]})()`);
    is('Whole screen leaves no strip for the panel', edgeColour[0] === 2 && edgeColour[1] > 150 && edgeColour[2] < 60, edgeColour);
    is('and BC makes room again', (await state()).bc === narrow, { narrow, now: (await state()).bc });

    is('the address under Email is a mailto link',
      await ev(f, `document.querySelector('#help-sends-to a')?.getAttribute('href')`) === 'mailto:helpdesk@example.com');
    // Runs after the panel's own copy listener, so it sees what that put there.
    await ev(f, `window.addEventListener('copy', e => { window.copied = e.clipboardData.getData('text/html'); })`);
    await press(f, '#help-send-more');
    await sleep(300);
    await press(f, '#help-send-menu [data-value="copy"]');
    await sleep(1500);
    const status = await ev(f, `document.getElementById('help-status').textContent`);
    is('Copy puts the report on the clipboard', status === '', status);
    is('with the error in it', /Country code/.test(await ev(f, `window.copied || ''`)));
    is('and offers Done', await ev(f, `!document.getElementById('help-close').hidden`) === true);
    await press(f, '#help-close');
    await sleep(1000);
    is('Done closes the panel', !(await state()).open);

    // The panel page outside BC Buddy's own frame stays empty.
    const own = await main.send('Target.createTarget', { url: `chrome-extension://${id}/src/sidepanel/sidepanel.html?dock=0` });
    await sleep(1500);
    const outside = await attach((await targets()).find(t => t.id === own.result.targetId));
    is('without a token the panel page is empty', await ev(outside, `document.body.textContent.trim()`) === '');

    is('no script errors', errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    is('the run finishes', false, String(e.stack || e).slice(0, 400));
  } finally {
    const gone = new Promise(r => browser.once('exit', r));
    browser.kill();
    await Promise.race([gone, sleep(3000)]);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still locked */ }
  }
}

const server = http.createServer((q, res) => {
  res.setHeader('content-type', 'text/html');
  // As strict as a page can be about the clipboard: its frames get no right to
  // it either. Copy has to work all the same.
  res.setHeader('permissions-policy', 'clipboard-write=(), clipboard-read=()');
  res.end(q.url.startsWith('/BC/frame') ? FRAME : TOP);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/BC/?company=CRONUS`;
for (const mode of ['tab', 'app']) await run(mode, url);
server.close();
console.log(`TOTAL: ${total} checks, ${failed} failed.`);
process.exit(failed ? 1 : 0);
