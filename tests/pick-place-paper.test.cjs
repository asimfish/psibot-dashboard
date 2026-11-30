'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const DATA_PATH = path.join(REPO, 'data/pick_place_paper_26of26.json');
const HTML_PATH = path.join(REPO, 'pick_place_paper.html');
const CSS_PATH = path.join(REPO, 'pick-place-paper.css');
const api = require(path.join(REPO, 'pick-place-paper.js'));

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const html = fs.readFileSync(HTML_PATH, 'utf8');

test('pick_place_paper_26of26.json passes schema and 26/26 acceptance checks', () => {
  assert.equal(api.validateDataset(data), true);
  assert.equal(data.summary.accepted_pairs, 26);
  assert.equal(data.summary.total_pairs, 26);
  assert.equal(data.objects.length, 13);

  for (const obj of data.objects) {
    for (const m of ['dp', 'act']) {
      const rec = obj[m];
      assert.equal(rec.accepted, true, `${obj.id} ${m} must be accepted`);
      assert.ok(rec.formal_sr >= rec.paper_sr - 1e-6, `${obj.id} ${m} SR ${rec.formal_sr} < target ${rec.paper_sr}`);
      assert.ok(rec.formal_ssr >= rec.paper_ssr - 1e-6, `${obj.id} ${m} SSR ${rec.formal_ssr} < target ${rec.paper_ssr}`);
      assert.match(rec.training.checkpoint_sha256, /^[0-9a-f]{64}$/, `${obj.id} ${m} invalid SHA-256`);
      assert.equal(rec.curves['2'].sr, rec.formal_sr);
      assert.equal(rec.curves['2'].ssr, rec.formal_ssr);
    }
  }
});

test('all 13 objects have 6x3=18 hosted dataset demo videos present in git tree', () => {
  const tracked = new Set(
    execFileSync('git', ['-C', REPO, 'ls-tree', '-r', '--name-only', 'HEAD', 'assets/dataset-psibot-pp-nov20', 'assets/dataset-psibot-pp-nov25', 'assets/mortar-settled-nov25'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
      .trim()
      .split('\n')
  );
  let totalClips = 0;
  for (const obj of data.objects) {
    assert.equal(obj.dataset.videos.length, 6, `${obj.id} expected 6 dataset demos`);
    for (const v of obj.dataset.videos) {
      for (const view of ['head', 'chest', 'third']) {
        assert.ok(tracked.has(v[view]), `Missing tracked dataset video: ${v[view]}`);
        totalClips += 1;
      }
    }
  }
  assert.equal(totalClips, 13 * 6 * 3);
});

test('all referenced evaluation rollout videos exist on disk and are under 2 MB', () => {
  let count = 0;
  for (const obj of data.objects) {
    for (const m of ['dp', 'act']) {
      const ev = obj[m].eval_video;
      if (ev) {
        const abs = path.join(REPO, ev.path);
        assert.ok(fs.existsSync(abs), `Missing eval video on disk: ${ev.path}`);
        const st = fs.statSync(abs);
        assert.ok(st.size > 10_000 && st.size < 2_000_000, `Unexpected eval video size: ${ev.path} (${st.size} B)`);
        assert.equal(ev.checkpoint_sha256, obj[m].training.checkpoint_sha256, `Video SHA mismatch for ${obj.id} ${m}`);
        count += 1;
      }
      const far = obj[m].far_ood_video;
      if (far) {
        const abs = path.join(REPO, far.path);
        assert.ok(fs.existsSync(abs), `Missing far-OOD eval video on disk: ${far.path}`);
        const st = fs.statSync(abs);
        assert.ok(st.size > 10_000 && st.size < 2_000_000);
      }
    }
  }
  assert.equal(count, 26, `Expected all 26/26 verified eval videos, got ${count}`);
});

test('SVG curve and bar renderers produce valid markup with no NaN or undefined', () => {
  const cm = data.summary.curve_means;
  const svg1 = api.buildCurveSvg([
    { label: 'DP SR', color: '#1d4ed8', values: ['0', '1', '2', '3'].map((k) => cm.dp[k].sr_mean) },
    { label: 'ACT SR', color: '#0f766e', values: ['0', '1', '2', '3'].map((k) => cm.act[k].sr_mean) },
  ]);
  assert.ok(svg1.startsWith('<svg') && svg1.endsWith('</svg>'));
  assert.ok(!svg1.includes('NaN') && !svg1.includes('undefined'));

  const svg2 = api.buildBarComparisonSvg(data.objects, 'dp', 'sr');
  assert.ok(svg2.startsWith('<svg') && svg2.endsWith('</svg>'));
  assert.ok(!svg2.includes('NaN') && !svg2.includes('undefined'));
});

test('pick_place_paper.html, index.html, and pick_place.html contain required anchors and links', () => {
  assert.ok(fs.existsSync(CSS_PATH));
  for (const id of ['kpiGrid', 'scopeStrip', 'datasetTableBody', 'archGrid', 'trainingTableBody', 'fig1Wrap', 'fig2Wrap', 'evalTableBody', 'evalTableFoot', 'taskSelector', 'inspectorContent']) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM anchor #${id} in pick_place_paper.html`);
  }
  const indexHtml = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  const ppHtml = fs.readFileSync(path.join(REPO, 'pick_place.html'), 'utf8');
  assert.ok(indexHtml.includes('pick_place_paper.html'), 'index.html must link to pick_place_paper.html');
  assert.ok(ppHtml.includes('pick_place_paper.html'), 'pick_place.html must link to pick_place_paper.html');
  assert.ok(!indexHtml.includes('\uFFFD'), 'index.html must not contain replacement U+FFFD chars');
  assert.ok(!ppHtml.includes('\uFFFD'), 'pick_place.html must not contain replacement U+FFFD chars');
});

test('browser runtime renders all sections, 13 dataset rows, 26 eval rows, SVGs, and interactive inspector without errors', async () => {
  const vm = require('node:vm');
  const jsSource = fs.readFileSync(path.join(REPO, 'pick-place-paper.js'), 'utf8');
  const elements = new Map();
  function makeEl(id) {
    return {
      id,
      innerHTML: '',
      textContent: '',
      hidden: id === 'loadError',
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, f) { if (f) this._set.add(c); else this._set.delete(c); },
      },
      scrollIntoView() {},
    };
  }
  for (const id of [
    'loadError', 'scopeStrip', 'kpiGrid', 'datasetTableBody', 'archGrid',
    'trainingTableBody', 'fig1Wrap', 'fig2Wrap', 'evalTableBody', 'evalTableFoot',
    'taskSelector', 'inspectorContent', 'inspectorDatasetBox', 'inspectorEvalBox',
    'sec-inspector', 'generatedUtc', 'allEvalGallery',
  ]) {
    elements.set(id, makeEl(id));
  }

  let domReadyCb = null;
  let clickCb = null;
  const document = {
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: () => [],
    addEventListener: (ev, cb) => {
      if (ev === 'DOMContentLoaded') domReadyCb = cb;
      if (ev === 'click') clickCb = cb;
    },
  };
  const window = {
    location: { hash: '' },
    history: { replaceState() {} },
  };
  const ctx = vm.createContext({
    window,
    document,
    navigator: {},
    setTimeout,
    fetch: async (url) => {
      assert.ok(url.startsWith('data/pick_place_paper_26of26.json'));
      return { ok: true, status: 200, json: async () => data };
    },
  });
  vm.runInContext(jsSource, ctx);
  assert.equal(typeof domReadyCb, 'function');
  await domReadyCb();

  assert.equal(elements.get('loadError').hidden, true, 'loadError must remain hidden');
  assert.equal((elements.get('kpiGrid').innerHTML.match(/class="kpi-card"/g) || []).length, 4);
  assert.equal((elements.get('datasetTableBody').innerHTML.match(/data-focus="dataset"/g) || []).length, 13);
  assert.equal((elements.get('trainingTableBody').innerHTML.match(/<tr>/g) || []).length, 26);
  assert.equal((elements.get('evalTableBody').innerHTML.match(/data-focus="eval"/g) || []).length, 26);
  assert.ok(elements.get('fig1Wrap').innerHTML.includes('<svg '));
  assert.ok(elements.get('fig2Wrap').innerHTML.includes('<svg '));
  assert.equal((elements.get('inspectorContent').innerHTML.match(/<video /g) || []).length >= 5, true);
  assert.equal((elements.get('allEvalGallery').innerHTML.match(/class="wall-card"/g) || []).length, 26);

  // Test interactive task switch to mortar
  clickCb({ target: { closest: () => ({ dataset: { selectTask: 'mortar' } }) } });
  assert.ok(elements.get('inspectorContent').innerHTML.includes('研钵'));
  assert.ok(elements.get('inspectorContent').innerHTML.includes('assets/mortar-settled-nov25/'));

  // Test filter to DP only
  clickCb({ target: { closest: () => ({ dataset: { evalFilter: 'dp' } }) } });
  assert.equal((elements.get('evalTableBody').innerHTML.match(/data-focus="eval"/g) || []).length, 13);
});
