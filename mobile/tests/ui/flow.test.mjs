import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { demoChallenge, rules } from '../../src/config.mjs';

// react-native-web Pressable applies new `disabled`/`onPress` in a passive effect, so a click
// sent right after the DOM changes can hit the previous configuration. Let effects flush first.
const effectSettleMs = 50;
const afterClickMs = 40;
const screenTimerDelays = [rules.pollIntervalMs, rules.arrivalClockMs];

const exportDir = process.env.APP_EXPORT_DIR || path.resolve('dist-web');
const html = fs.readFileSync(path.join(exportDir, 'index.html'), 'utf8');
const scriptPaths = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(match => match[1]);
const code = scriptPaths.map(file => fs.readFileSync(path.join(exportDir, file.replace(/^\//, '')), 'utf8')).join('\n');

async function eventually(check, message = 'UI condition was not met') {
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.ok(check(), message);
}

async function launch(t) {
  const errors = [];
  const watchers = new Map();
  let watchId = 0;
  let permission = 'prompt';
  let location = { ...demoChallenge.initialPins[0], accuracy: 8 };
  let clipboard = '';
  const intervals = new Map();
  const sample = () => ({ coords: { ...location, altitude: null, heading: null, speed: null, altitudeAccuracy: null }, timestamp: Date.now() });
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
    beforeParse(window) {
      const setInterval = window.setInterval.bind(window);
      const clearInterval = window.clearInterval.bind(window);
      window.setInterval = (handler, delay, ...args) => { const id = setInterval(handler, delay, ...args); intervals.set(id, delay); return id; };
      window.clearInterval = id => { intervals.delete(id); clearInterval(id); };
      window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      window.ResizeObserver = function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
      Object.defineProperty(window.navigator, 'permissions', { value: { query: async () => ({ state: permission }) } });
      Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async text => { clipboard = text; }, readText: async () => clipboard } });
      Object.defineProperty(window.navigator, 'geolocation', { value: {
        getCurrentPosition(success) { permission = 'granted'; window.setTimeout(() => success(sample()), 0); },
        watchPosition(success) { const id = ++watchId; watchers.set(id, success); window.setTimeout(() => success(sample()), 0); return id; },
        clearWatch(id) { watchers.delete(id); },
      } });
    },
  });
  t.after(() => dom.window.close());
  dom.window.eval(code);
  const document = dom.window.document;
  const visible = element => !element.closest('[aria-hidden="true"]');
  const button = label => [...document.querySelectorAll('[role="button"],button')].find(element => visible(element) && element.getAttribute('aria-label') === label);
  const text = () => document.body.textContent;
  const click = async label => {
    await eventually(() => button(label), `Button not found: ${label}`);
    await new Promise(resolve => setTimeout(resolve, effectSettleMs));
    assert.ok(button(label), `Button disappeared: ${label}`);
    assert.notEqual(button(label).getAttribute('aria-disabled'), 'true', `Disabled button: ${label}`);
    button(label).click();
    await new Promise(resolve => setTimeout(resolve, afterClickMs));
  };
  const fill = async (label, value) => {
    const input = document.querySelector(`input[aria-label="${label}"]`);
    assert.ok(input, `Input not found: ${label}`);
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, afterClickMs));
  };
  await eventually(() => text().includes('誰と描く？'), errors.join('\n'));
  return { click, fill, button, text, errors, watchers,
    screenTimers: () => [...intervals.values()].filter(delay => screenTimerDelays.includes(delay)),
    move: next => { location = { ...next, accuracy: next.accuracy ?? 8 }; for (const receive of watchers.values()) receive(sample()); },
    clipboard: () => clipboard,
  };
}

test('join preview rejects invalid codes and joins once as a member', async t => {
  const app = await launch(t);
  await app.click('招待コードで参加');
  await app.fill('招待コード', 'ZZZZZZ');
  await eventually(() => app.text().includes('招待コードが見つかりません'));
  assert.equal(app.button('このチームに参加する').getAttribute('aria-disabled'), 'true');
  await app.fill('招待コード', 'ｋ７ｐｘ４２');
  await eventually(() => app.text().includes('現在3人'));
  await app.click('このチームに参加する');
  await eventually(() => app.text().includes('参加メンバー 4人'));
  assert.ok(app.text().includes('リーダーが開始するまで'));
  assert.equal(app.button('距離を設定する →'), undefined);
  assert.deepEqual(app.errors, []);
});

test('create, edit, confirm, request location, check in all pins and resume the fixed game', async t => {
  const app = await launch(t);
  await app.click('チームを作る');
  assert.equal(app.button('作成して仲間を招待する').getAttribute('aria-disabled'), 'true');
  await app.fill('チーム名', 'テスト散歩部');
  await app.click('作成して仲間を招待する');
  await eventually(() => app.text().includes('参加メンバー 1人'));
  await app.click('コピー');
  assert.match(app.clipboard(), /^[A-Z0-9]{6}$/);
  await app.click('距離を設定する →');
  await app.click('地点を編集');
  await app.click('ピン5を削除');
  await app.click('地図に戻る');
  assert.equal(app.button('計画を確認する →').getAttribute('aria-disabled'), 'true');
  await app.click('元に戻す');
  await app.click('計画を確認する →');
  await app.click('ピンの配置を修正する');
  await app.click('計画を確認する →');
  await app.click('計画を確定する');
  await eventually(() => app.text().includes('現在地を使って到達を確認'));
  assert.equal(app.watchers.size, 0, 'Location must not be watched before permission');
  await app.click('あとで設定する');
  await app.click('位置情報を設定する');
  await app.click('位置情報の許可に進む');
  await eventually(() => app.button('チェックインする')?.getAttribute('aria-disabled') !== 'true' && app.button('チェックインする'));
  app.move({ latitude: 0, longitude: 0 });
  await eventually(() => app.text().includes('到達範囲外'));
  assert.equal(app.button('チェックインする').getAttribute('aria-disabled'), 'true');
  for (const pin of demoChallenge.initialPins) {
    app.move(pin);
    await eventually(() => app.button('チェックインする')?.getAttribute('aria-disabled') !== 'true' && app.button('チェックインする'));
    await app.click('チェックインする');
  }
  await eventually(() => app.text().includes('すべての地点に到達！'));
  assert.ok(app.text().includes('5 / 5'));
  await eventually(() => app.watchers.size === 0, 'Location watcher must be removed on completion');
  await eventually(() => app.screenTimers().length === 0, 'Polling and clock timers must stop on completion');
  await app.click('戻る');
  await app.click('チェックインを再開する');
  await eventually(() => app.text().includes('すべての地点に到達！'));
  assert.deepEqual(app.screenTimers(), [], 'A completed game must not start polling or clock timers');
  assert.equal(app.button('計画を確認する →'), undefined);
  assert.deepEqual(app.errors, []);
});
