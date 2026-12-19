import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { challengeCatalog, challengeConfig, demoChallenge, rules, scoringConfig, simulationConfig } from '../../src/config.mjs';

// react-native-web Pressable applies new `disabled`/`onPress` in a passive effect, so a click
// sent right after the DOM changes can hit the previous configuration. Let effects flush first.
const effectSettleMs = 50;
const afterClickMs = 40;
const screenTimerDelays = [rules.pollIntervalMs, rules.arrivalClockMs, simulationConfig.tickMs];
// The routing mock treats a 0.0002° grid as the road network: snapped pins land on grid points.
const roadGridDegrees = 0.0002;
const onRoad = value => Math.round(value / roadGridDegrees) * roadGridDegrees;
const isOnRoad = value => Math.abs(onRoad(value) - value) < 1e-5;
const snappingText = 'ピンを道路に合わせています…';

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
  const routeRequests = [];
  let clipboard = '';
  const intervals = new Map();
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  // The UI test runs a development build, so React/React Native Web warnings surface here and fail the test.
  console.on('error', (...args) => errors.push(args.map(String).join(' ')));
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.SVGSVGElement.prototype.createSVGRect = () => ({});
      Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { get() { return this.classList?.contains('leaflet-container') ? 360 : 0; } });
      Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { get() { return this.classList?.contains('leaflet-container') ? 420 : 0; } });
      window.fetch = async url => {
        assert.ok(url.startsWith('https://routing.openstreetmap.de/routed-foot/route/v1/foot/'));
        const points = url.split('/foot/')[1].split('?')[0].split(';').map(pair => pair.split(',').map(Number));
        routeRequests.push(points);
        const coordinates = [points[0]];
        for (let index = 1; index < points.length; index++) coordinates.push([points[index][0], points[index - 1][1]], points[index]);
        // Grid streets: each leg walks east-west then north-south, so its length is the Manhattan distance.
        const legs = points.slice(1).map((point, index) => ({ distance: Math.abs(point[0] - points[index][0]) * 111320 * Math.cos(point[1] * Math.PI / 180) + Math.abs(point[1] - points[index][1]) * 110540 }));
        return { ok: true, json: async () => ({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates }, legs }], waypoints: points.map(location => ({ location: location.map(onRoad) })) }) };
      };
      const setInterval = window.setInterval.bind(window);
      const clearInterval = window.clearInterval.bind(window);
      window.setInterval = (handler, delay, ...args) => { const id = setInterval(handler, delay, ...args); intervals.set(id, delay); return id; };
      window.clearInterval = id => { intervals.delete(id); clearInterval(id); };
      window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      window.ResizeObserver = function () { return { observe() {}, unobserve() {}, disconnect() {} }; };
      Object.defineProperty(window.navigator, 'permissions', { value: { query: async () => ({ state: 'prompt' }) } });
      Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async text => { clipboard = text; }, readText: async () => clipboard } });
      Object.defineProperty(window.navigator, 'geolocation', { value: {
        getCurrentPosition() { throw new Error('Real GPS must not be used in simulation'); },
        watchPosition() { throw new Error('Real GPS watcher must not be used in simulation'); },
        clearWatch(id) { watchers.delete(id); },
      } });
    },
  });
  t.after(() => dom.window.close());
  dom.window.eval(code);
  const document = dom.window.document;
  const visible = element => !element.closest('[aria-hidden="true"]');
  const button = label => [...document.querySelectorAll('[role="button"],[role="radio"],button')].find(element => visible(element) && element.getAttribute('aria-label') === label);
  const text = () => document.body.textContent;
  const click = async label => {
    await eventually(() => button(label), `Button not found: ${label}; ${errors.join("; ")}; ${text().slice(-1200)}`);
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
  return { click, fill, button, text, errors, watchers, routeRequests, window: dom.window, labelled: label => document.querySelector(`[aria-label="${label}"]`),
    async pan() {
      const map = document.querySelector('[aria-label="実地図。ドラッグで移動できます。"]');
      const pane = map.querySelector('.leaflet-map-pane');
      const before = pane.style.transform + pane.style.left;
      for (const [type, x, y] of [['mousedown', 100, 150], ['mousemove', 120, 160], ['mousemove', 160, 180], ['mouseup', 160, 180]]) {
        const event = new dom.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons: type === 'mouseup' ? 0 : 1 });
        Object.defineProperty(event, 'which', { value: 1 });
        map.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.notEqual(pane.style.transform + pane.style.left, before, 'Dragging must move the map camera');
    },
    screenTimers: () => [...intervals.values()].filter(delay => screenTimerDelays.includes(delay)),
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
  assert.equal(app.button('お題を引く →'), undefined);
  assert.deepEqual(app.errors, []);
});

test('create, edit, confirm, simulate walking, check in all pins and resume', async t => {
  const app = await launch(t);
  await app.click('チームを作る');
  assert.equal(app.button('作成して仲間を招待する').getAttribute('aria-disabled'), 'true');
  await app.fill('チーム名', 'テスト散歩部');
  await app.click('作成して仲間を招待する');
  await eventually(() => app.text().includes('参加メンバー 1人'));
  await app.click('コピー');
  assert.match(app.clipboard(), /^[A-Z0-9]{6}$/);
  await app.click('サンプルメンバーを追加');
  await eventually(() => app.text().includes('参加メンバー 2人') && app.text().includes('ユイ'));
  await app.click('サンプルメンバーを追加');
  await eventually(() => app.text().includes('参加メンバー 3人') && app.text().includes('リク'));
  // Draw the star deterministically: the mock picks index floor(random() * count).
  const star = challengeCatalog.findIndex(entry => entry.shape === 'star');
  const originalRandom = app.window.Math.random;
  app.window.Math.random = () => (star + 0.5) / challengeCatalog.length;
  await app.click('お題を引く →');
  app.window.Math.random = originalRandom;
  await eventually(() => app.text().includes('今回のお題') && app.text().includes('頂点の数5個'));
  assert.ok(app.text().includes(challengeCatalog[star].name));
  await app.click('戻る');
  await eventually(() => app.button('お題を引く →'));
  app.window.Math.random = () => 0;
  await app.click('お題を引く →');
  app.window.Math.random = originalRandom;
  await eventually(() => app.text().includes('今回のお題'));
  assert.ok(app.text().includes('頂点の数5個'), 'Drawing again keeps the same challenge');
  for (const label of ['難易度むずかしい', '開催期間12/15〜12/31', `エリア${challengeConfig.areaName}`, '採点方法', '安全のために']) {
    assert.ok(app.text().includes(label), `Detail shows ${label}`);
  }
  const checked = label => app.button(`目標距離 ${label}`).getAttribute('aria-checked');
  assert.equal(checked('1 km'), 'true');
  await app.click('目標距離 3 km');
  await eventually(() => checked('3 km') === 'true' && checked('1 km') === 'false');
  await app.click('目標距離 1 km');
  await eventually(() => checked('1 km') === 'true');
  await app.click('この距離で計画する →');
  await eventually(() => app.text().includes('5 / 5 ピン'));
  await eventually(() => !app.text().includes(snappingText), 'Initial road snap must finish');
  await app.click('地点を編集');
  assert.ok(!/\d+\.\d{5}, \d+\.\d{5}/.test(app.text()), 'The pin sheet does not show raw coordinates');
  const assigneeOf = pin => app.button(`ピン${pin}の担当を変更`).textContent;
  assert.match(assigneeOf(1), /^未定/);
  assert.equal(app.button('ピン1の担当 ユイ'), undefined, 'Assignee choices stay closed until requested');
  await app.click('ピン1の担当を変更');
  await eventually(() => app.button('ピン1の担当 未定')?.getAttribute('aria-checked') === 'true');
  await app.click('ピン2の担当を変更');
  await eventually(() => app.button('ピン2の担当 未定') && !app.button('ピン1の担当 未定'), 'Only one row is open at a time');
  await app.click('ピン1の担当を変更');
  await app.click('ピン1の担当 ユイ');
  await eventually(() => assigneeOf(1).startsWith('ユイ') && !app.button('ピン1の担当 ユイ'), 'Choosing closes the row');
  await app.click('ピン2の担当を変更');
  await app.click('ピン2の担当 あなた');
  await eventually(() => assigneeOf(2).startsWith('あなた'));
  await app.click('ピン5を削除');
  await eventually(() => !app.text().includes(snappingText), 'Snap after deleting must finish');
  await app.click('地図に戻る');
  assert.equal(app.button('計画を確認する →').getAttribute('aria-disabled'), 'true');
  await app.click('元に戻す');
  await app.click('計画を確認する →');
  for (const row of ['ピン1 ユイ', 'ピン2 あなた', 'ピン3 未定']) assert.ok(app.labelled(row), `Confirmation shows ${row}`);
  assert.ok(app.text().includes('担当が未定のピンがあります。'));
  await app.click('ピンの配置を修正する');
  await app.click('計画を確認する →');
  await app.click('計画を確定する');
  await eventually(() => app.text().includes('到達範囲外'));
  assert.equal(app.button('チェックインする').getAttribute('aria-disabled'), 'true');
  // The plan check routes the closed loop of the confirmed pins: every pin must sit on the (grid) road network.
  const planCheck = app.routeRequests.findLast(points => points.length === 6 && points[0].join() === points[5].join());
  assert.ok(planCheck, 'Confirming validates the closed pin loop');
  assert.ok(planCheck.flat().every(isOnRoad), `Confirmed pins are on roads: ${planCheck}`);
  // Outlines are only requested for road-snapped layouts, never for the raw initial pins.
  for (const points of app.routeRequests.filter(points => points.length === 6 && points[0].join() === points[5].join())) assert.ok(points.flat().every(isOnRoad), `Outline requests use snapped pins: ${points}`);
  assert.ok(app.text().includes('ピン2にチェックイン') && app.text().includes('担当 あなた'), 'Check-in starts on the user\'s own pin and shows its assignee');
  // ユイ is a demo teammate assigned to pin 1: she walks there on her own and checks in as herself.
  assert.ok(app.text().includes('メンバーの状況'));
  // Watch ユイ's pin: once she checks it in, the selection moves back to the user's own pin.
  await app.click('地点一覧');
  await app.click('ピン1を選択');
  await eventually(() => app.text().includes('ピン1にチェックイン') && app.text().includes('担当 ユイ'));
  await eventually(() => app.labelled('ユイの現在地'), 'Teammate marker is shown on the map');
  await eventually(() => app.text().includes('ユイ担当ピンにすべて到達') && app.text().includes('1 / 5'), `Teammate checks in pin 1: ${app.text().slice(-400)}`);
  await eventually(() => app.labelled('ピン1 到達済み'), 'Map marks pin 1 as checked');
  await eventually(() => app.text().includes('ピン2にチェックイン'), 'Selection moves to the user\'s pin when a teammate checks in the selected one');
  assert.ok(!app.text().includes('リク'), 'Members without assigned pins do not walk');
  await app.pan();
  await app.click('地図全体を表示');
  await app.click('拡大');
  await app.click('縮小');
  await app.click('地点一覧');
  await app.click('ピン2を選択');
  assert.ok(!app.text().includes('経路検索時に選択した座標'), 'Simulation help starts collapsed');
  await app.click('模擬散歩の説明を表示');
  await eventually(() => app.text().includes('経路検索時に選択した座標を外部サービスへ送ります。'));
  await app.click('模擬散歩の説明を閉じる');
  await eventually(() => !app.text().includes('経路検索時に選択した座標'));
  await app.click('ピン2へ歩く');
  assert.equal(app.button('チェックインする').getAttribute('aria-disabled'), 'true');
  await eventually(() => app.button('一時停止'));
  await app.click('一時停止');
  await app.click('速度 100倍');
  for (let index = 1; index < demoChallenge.initialPins.length; index++) {
    await app.click(`ピン${index + 1}へ歩く`);
    await eventually(() => app.button('チェックインする')?.getAttribute('aria-disabled') !== 'true' && app.button('チェックインする'));
    await app.click('チェックインする');
  }
  await eventually(() => app.text().includes('すべての地点に到達！'));
  assert.ok(app.text().includes('5 / 5'));
  await eventually(() => app.watchers.size === 0, 'Location watcher must be removed on completion');
  await eventually(() => app.screenTimers().length === 0, 'Polling and clock timers must stop on completion');
  assert.ok(!app.text().includes('図形の周長'), 'Automatic completion must not navigate to the result');
  await app.click('結果を見る →');
  await eventually(() => app.text().includes(`${demoChallenge.symbol} ${demoChallenge.name} 完成！`), 'Result screen must open');
  await eventually(() => app.text().includes('/ 100 点'), 'Score must load');
  for (const label of ['チーム テスト散歩部', '合計', '角度の正確さ', '辺の正確さ', '道路との一致度', '到達地点の周長', '目標距離', '歩いた距離', '5 / 5']) {
    assert.ok(app.text().includes(label), `Result must show: ${label}`);
  }
  assert.ok(app.text().includes('チェックインした人'));
  for (const row of ['ピン1 ユイ', 'ピン2 あなた', 'ピン3 あなた', 'ピン5 あなた']) assert.ok(app.labelled(row), `Result shows who checked in: ${row}`);
  assert.ok(app.window.document.querySelector('path[stroke="#E8743B"]'), 'Result map draws ユイ\'s trail in her color');
  assert.match(app.text(), /合計\d+(\.\d)?\/ 100 点/, 'Total is a number rounded to one decimal');
  assert.match(app.text(), new RegExp(`形\\d+(\\.\\d)? / ${scoringConfig.shapeMaxPoints} 点`));
  assert.match(app.text(), new RegExp(`距離\\d+(\\.\\d)? / ${scoringConfig.distanceMaxPoints} 点`));
  assert.ok(!app.text().includes('採点しています…'));
  assert.ok(!app.text().includes('端末内で計算'), 'No technical preview notes');
  // The shape outline follows the (grid) roads: more corners than the 5 straight sides of the star.
  await eventually(() => {
    const outline = app.window.document.querySelector('path[stroke-dasharray="7 7"]');
    return outline && (outline.getAttribute('d').match(/L/g) ?? []).length > 5;
  });
  assert.equal(app.button('現在地を表示'), undefined, 'Result screen has no locate button');
  assert.deepEqual(app.screenTimers(), [], 'Result screen must not poll');
  await app.click('チームルームに戻る');
  await app.click('チェックインを再開する');
  await eventually(() => app.text().includes('すべての地点に到達！'));
  assert.deepEqual(app.screenTimers(), [], 'A completed game must not start polling or clock timers');
  assert.equal(app.button('計画を確認する →'), undefined);
  assert.deepEqual(app.errors, []);
});
