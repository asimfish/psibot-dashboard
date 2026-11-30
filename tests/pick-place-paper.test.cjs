'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const PLAIN_DATA_PATH = path.join(REPO, 'data/pick_place_paper_26of26.json');
const ENC_DATA_PATH = path.join(REPO, 'data/pick_place_paper_26of26.enc.json');
const HTML_PATH = path.join(REPO, 'pick_place_paper.html');
const CSS_PATH = path.join(REPO, 'pick-place-paper.css');
const JS_PATH = path.join(REPO, 'pick-place-paper.js');
const api = require(JS_PATH);

const html = fs.readFileSync(HTML_PATH, 'utf8');
const encEnvelope = JSON.parse(fs.readFileSync(ENC_DATA_PATH, 'utf8'));

function encryptFixture(obj, password, iterations = 10000) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    schema: 'safelab.encrypted_payload.v1',
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-256-GCM',
    salt_b64: salt.toString('base64'),
    iv_b64: iv.toString('base64'),
    ciphertext_b64: Buffer.concat([ct, tag]).toString('base64'),
  };
}

function buildSyntheticDataset() {
  const makeCurves = (sr, ssr) => ({
    '0': { sr: Math.min(100, sr + 8), ssr: Math.min(100, ssr + 8), sr_count: 48, ssr_count: 48, n: 50, gpu: 'RTX 4090' },
    '1': { sr: Math.min(100, sr + 4), ssr: Math.min(100, ssr + 4), sr_count: 46, ssr_count: 46, n: 50, gpu: 'RTX 4090' },
    '2': { sr, ssr, sr_count: Math.round(sr / 2), ssr_count: Math.round(ssr / 2), n: 50, gpu: 'RTX 4090' },
    '3': { sr: Math.max(0, sr - 10), ssr: Math.max(0, ssr - 10), sr_count: 35, ssr_count: 35, n: 50, gpu: 'RTX 4090' },
  });
  const makeMethod = (method, sr, ssr, psr, pssr, oid) => ({
    method,
    accepted: true,
    paper_sr: psr,
    paper_ssr: pssr,
    target_kind: 'direct_table20',
    formal_sr: sr,
    formal_ssr: ssr,
    formal_sr_count: Math.round(sr / 2),
    formal_ssr_count: Math.round(ssr / 2),
    formal_episodes: 50,
    formal_seed: 42,
    formal_added_cm: 2,
    delta_sr_vs_paper: Number((sr - psr).toFixed(1)),
    delta_ssr_vs_paper: Number((ssr - pssr).toFixed(1)),
    eval_gpu: 'RTX PRO 6000',
    curves: makeCurves(sr, ssr),
    training: {
      dataset_episodes: 100,
      dataset_range_cm: 3,
      recipe_tag: `${method} Recipe`,
      updates: '50,000',
      lr: '3e-4',
      batch_size: 128,
      state_dim: 27,
      action_dim: 13,
      horizon: 8,
      eef_frame: 'env_local_world_axes',
      prediction_type: 'epsilon',
      mechanisms: ['EMA'],
      checkpoint_sha256: 'a'.repeat(64),
    },
    deviations: [],
    eval_video: {
      path: `assets/pick_place_paper_eval_20261130/${oid}_${method.toLowerCase()}.mp4`,
      checkpoint_sha256: 'a'.repeat(64),
      episode_1based: 1,
      delta_p_mm: 6.2,
      source: 'formal50',
    },
  });
  const ids = [
    ['glass_beaker_100ml', '100mL 玻璃烧杯'],
    ['glass_beaker_250ml', '250mL 玻璃烧杯'],
    ['glass_cylinder_100ml', '100mL 玻璃量筒'],
    ['plastic_cylinder_100ml', '100mL 塑料量筒'],
    ['brown_volumetric_flask_250ml', '250mL 棕色容量瓶'],
    ['clear_volumetric_flask_250ml', '250mL 透明容量瓶'],
    ['brown_reagent_bottle_large', '大棕色试剂瓶'],
    ['clear_reagent_bottle_large', '大透明试剂瓶'],
    ['erlenmeyer_flask', '锥形瓶'],
    ['alcohol_lamp', '酒精灯'],
    ['brown_reagent_bottle_small', '小棕色试剂瓶'],
    ['clear_reagent_bottle_small', '小透明试剂瓶'],
    ['mortar', '研钵'],
  ];
  const objects = ids.map(([id, zh]) => ({
    id,
    name_en: id,
    name_zh: zh,
    category: 'Vessel',
    material: 'Glass',
    table20_mapping: id === 'mortar' ? 'mean_reference' : 'direct',
    paper_object_name: id,
    dataset: {
      primary_episodes: 100,
      primary_range_cm: 3,
      extended_episodes: null,
      extended_range_cm: null,
      collection_gpu: 'RTX 4090',
      support_calibration: 'ok',
      control_hz: 30,
      physics_hz: 120,
      cameras: ['head_camera', 'chest_camera', 'third_camera'],
      resolution: '224×224 RGB',
      videos: [
        {
          episode: '001',
          endpoint_error_mm: 5.0,
          peak_force_n: 20.0,
          duration_s: 20.0,
          head: id === 'mortar' ? 'assets/mortar-settled-nov25/001-head.mp4' : `assets/demo/${id}-head.mp4`,
          chest: id === 'mortar' ? 'assets/mortar-settled-nov25/001-chest.mp4' : `assets/demo/${id}-chest.mp4`,
          third: id === 'mortar' ? 'assets/mortar-settled-nov25/001-third.mp4' : `assets/demo/${id}-third.mp4`,
        },
      ],
    },
    dp: makeMethod('DP', 86, 82, 66, 29, id),
    act: makeMethod('ACT', 70, 54, 59, 21, id),
  }));
  return {
    schema: 'safelab.pick_place.paper_report.v1',
    generated_utc: '2026-11-30T10:00:00+00:00',
    scope_disclosure: {
      psibot_dp_act: '26/26 PASS',
      fr3_pick_place: 'other',
      ur5e_pick_place: 'other',
      other_policies: 'other',
    },
    architectures: {
      dp: {
        name: 'Diffusion Policy',
        vision_backbone: 'ViT-Small',
        policy_network: '7L Transformer',
        observation: '3x RGB + 27D',
        action_horizon: 'H=8',
        diffusion_scheduler: 'DDIM 16',
        optimizer: 'AdamW',
      },
      act: {
        name: 'ACT',
        vision_backbone: 'ResNet-18',
        policy_network: 'CVAE Transformer',
        observation: '3x RGB + 26D',
        action_horizon: 'chunk=4',
        optimizer: 'AdamW',
      },
    },
    summary: {
      accepted_pairs: 26,
      total_pairs: 26,
      objects_count: 13,
      primary_demos_total: 1300,
      total_expert_demos_including_ext: 1975,
      formal_eval_episodes_audited: 4750,
      all13_plus2cm: { dp_sr_mean: 84.5, dp_ssr_mean: 81.4, act_sr_mean: 69.1, act_ssr_mean: 54.0 },
      matched10_vs_paper_table20: {
        paper_dp_sr_mean: 66.4,
        paper_dp_ssr_mean: 29.4,
        our_dp_sr_mean: 85.4,
        our_dp_ssr_mean: 83.0,
        paper_act_sr_mean: 59.4,
        paper_act_ssr_mean: 21.4,
        our_act_sr_mean: 68.6,
        our_act_ssr_mean: 52.6,
      },
      curve_means: {
        dp: {
          '0': { sr_mean: 95.1, ssr_mean: 94.0, n_objects: 13 },
          '1': { sr_mean: 90.6, ssr_mean: 88.3, n_objects: 13 },
          '2': { sr_mean: 84.5, ssr_mean: 81.4, n_objects: 13 },
          '3': { sr_mean: 71.2, ssr_mean: 67.7, n_objects: 13 },
        },
        act: {
          '0': { sr_mean: 79.0, ssr_mean: 56.4, n_objects: 10 },
          '1': { sr_mean: 75.8, ssr_mean: 56.0, n_objects: 10 },
          '2': { sr_mean: 69.1, ssr_mean: 54.0, n_objects: 13 },
          '3': { sr_mean: 53.2, ssr_mean: 42.4, n_objects: 10 },
        },
      },
      eval_videos_available: 26,
    },
    objects,
  };
}

test('plaintext dataset is removed and encrypted AES-256-GCM payload is valid', () => {
  assert.equal(fs.existsSync(PLAIN_DATA_PATH), false, 'Plaintext pick_place_paper_26of26.json must not be committed');
  assert.equal(fs.existsSync(ENC_DATA_PATH), true, 'Encrypted payload must exist');
  assert.equal(encEnvelope.schema, 'safelab.encrypted_payload.v1');
  assert.equal(encEnvelope.kdf, 'PBKDF2-SHA256');
  assert.equal(encEnvelope.cipher, 'AES-256-GCM');
  assert.ok(encEnvelope.iterations >= 200000, 'PBKDF2 iterations must be >= 200,000');
  assert.equal(Buffer.from(encEnvelope.salt_b64, 'base64').length, 16);
  assert.equal(Buffer.from(encEnvelope.iv_b64, 'base64').length, 12);
  assert.ok(Buffer.from(encEnvelope.ciphertext_b64, 'base64').length > 50000);
});

test('wrong password fails Web Crypto decryption cleanly on real encrypted payload', async () => {
  await assert.rejects(
    () => api.decryptPayload(encEnvelope, 'definitely-wrong-password-12345'),
    'Wrong password must fail AES-GCM authentication'
  );
});

test('optional live password env decrypts real 26/26 payload and verifies all hosted videos', async () => {
  const pwd = process.env.SAFELAB_TEST_PASSWORD;
  if (!pwd) return;
  const { data } = await api.decryptPayload(encEnvelope, pwd);
  assert.equal(api.validateDataset(data), true);
  assert.equal(data.summary.accepted_pairs, 26);
  assert.equal(data.objects.length, 13);

  const tracked = new Set(
    execFileSync(
      'git',
      ['-C', REPO, 'ls-tree', '-r', '--name-only', 'HEAD', 'assets/dataset-psibot-pp-nov20', 'assets/dataset-psibot-pp-nov25', 'assets/mortar-settled-nov25'],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }
    ).trim().split('\n')
  );
  let evalCount = 0;
  for (const obj of data.objects) {
    assert.equal(obj.dataset.videos.length, 6);
    for (const v of obj.dataset.videos) {
      for (const view of ['head', 'chest', 'third']) {
        assert.ok(tracked.has(v[view]), `Missing tracked dataset video: ${v[view]}`);
      }
    }
    for (const m of ['dp', 'act']) {
      const rec = obj[m];
      assert.equal(rec.accepted, true);
      assert.ok(rec.formal_sr >= rec.paper_sr - 1e-6);
      assert.ok(rec.formal_ssr >= rec.paper_ssr - 1e-6);
      assert.match(rec.training.checkpoint_sha256, /^[0-9a-f]{64}$/);
      assert.ok(fs.existsSync(path.join(REPO, rec.eval_video.path)));
      evalCount += 1;
    }
  }
  assert.equal(evalCount, 26);
});

test('SVG curve and bar renderers produce valid markup with no NaN or undefined', () => {
  const data = buildSyntheticDataset();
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

test('pick_place_paper.html has password gate anchors, hidden protected wrapper, and valid navigation links', () => {
  assert.ok(fs.existsSync(CSS_PATH));
  for (const id of [
    'authGate', 'authForm', 'authPassword', 'authSubmit', 'authError', 'protectedReport', 'lockReportBtn',
    'paperAbstract', 'kpiGrid', 'scopeStrip', 'datasetTableBody', 'archGrid', 'trainingTableBody',
    'fig1Wrap', 'fig2Wrap', 'evalTableBody', 'evalTableFoot', 'taskSelector', 'inspectorContent',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM anchor #${id} in pick_place_paper.html`);
  }
  assert.ok(html.includes('<div id="protectedReport" hidden>'), 'Protected content must be hidden by default');
  assert.ok(!html.includes('85.4% SR'), 'Static HTML must not embed plaintext summary metrics before decryption');

  const indexHtml = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  const ppHtml = fs.readFileSync(path.join(REPO, 'pick_place.html'), 'utf8');
  assert.ok(indexHtml.includes('pick_place_paper.html'));
  assert.ok(ppHtml.includes('pick_place_paper.html'));
  assert.ok(!indexHtml.includes('\uFFFD'));
  assert.ok(!ppHtml.includes('\uFFFD'));
});

test('browser runtime starts locked, rejects wrong password, unlocks on valid password, renders full DOM, and re-locks', async () => {
  const vm = require('node:vm');
  const fixtureData = buildSyntheticDataset();
  const fixturePassword = 'synthetic-test-password-only';
  const fixtureEnvelope = encryptFixture(fixtureData, fixturePassword);
  const jsSource = fs.readFileSync(JS_PATH, 'utf8');

  const elements = new Map();
  function makeEl(id) {
    const listeners = {};
    return {
      id,
      value: '',
      type: 'password',
      disabled: false,
      innerHTML: '',
      textContent: '',
      hidden: id === 'loadError' || id === 'authError' || id === 'protectedReport',
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, f) { if (f) this._set.add(c); else this._set.delete(c); },
      },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      _trigger(ev, payload) { return listeners[ev] && listeners[ev](payload); },
      focus() {},
      select() {},
      scrollIntoView() {},
    };
  }
  for (const id of [
    'authGate', 'authCard', 'authForm', 'authPassword', 'authToggleBtn', 'authSubmit', 'authError',
    'protectedReport', 'lockReportBtn', 'exportDecryptedBtn', 'paperAbstract',
    'loadError', 'scopeStrip', 'kpiGrid', 'datasetTableBody', 'archGrid',
    'trainingTableBody', 'fig1Wrap', 'fig2Wrap', 'evalTableBody', 'evalTableFoot',
    'taskSelector', 'inspectorContent', 'inspectorDatasetBox', 'inspectorEvalBox',
    'sec-inspector', 'generatedUtc', 'allEvalGallery',
  ]) {
    elements.set(id, makeEl(id));
  }

  let domReadyCb = null;
  let clickCb = null;
  const sessionStore = new Map();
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
    crypto: crypto.webcrypto,
  };
  const ctx = vm.createContext({
    window,
    document,
    navigator: {},
    crypto: crypto.webcrypto,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Buffer,
    sessionStorage: {
      getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
      setItem: (k, v) => sessionStore.set(k, String(v)),
      removeItem: (k) => sessionStore.delete(k),
    },
    setTimeout,
    fetch: async (url) => {
      assert.ok(url.startsWith('data/pick_place_paper_26of26.enc.json'));
      return { ok: true, status: 200, json: async () => fixtureEnvelope };
    },
  });
  vm.runInContext(jsSource, ctx);
  assert.equal(typeof domReadyCb, 'function');
  await domReadyCb();

  // Must remain locked initially
  assert.equal(elements.get('authGate').hidden, false);
  assert.equal(elements.get('protectedReport').hidden, true);
  assert.equal(elements.get('kpiGrid').innerHTML, '');

  // Wrong password must fail & stay locked
  elements.get('authPassword').value = 'wrong-pass';
  await elements.get('authForm')._trigger('submit', { preventDefault() {} });
  assert.equal(elements.get('authGate').hidden, false);
  assert.equal(elements.get('protectedReport').hidden, true);
  assert.equal(elements.get('authError').hidden, false);

  // Correct password must decrypt, hide gate, reveal report, and render all 13/26 sections
  elements.get('authPassword').value = fixturePassword;
  await elements.get('authForm')._trigger('submit', { preventDefault() {} });
  assert.equal(elements.get('authGate').hidden, true);
  assert.equal(elements.get('protectedReport').hidden, false);
  assert.equal(elements.get('authError').hidden, true);
  assert.ok(elements.get('paperAbstract').innerHTML.includes('85.4%'));
  assert.equal((elements.get('kpiGrid').innerHTML.match(/class="kpi-card"/g) || []).length, 4);
  assert.equal((elements.get('datasetTableBody').innerHTML.match(/data-focus="dataset"/g) || []).length, 13);
  assert.equal((elements.get('trainingTableBody').innerHTML.match(/<tr>/g) || []).length, 26);
  assert.equal((elements.get('evalTableBody').innerHTML.match(/data-focus="eval"/g) || []).length, 26);
  assert.ok(elements.get('fig1Wrap').innerHTML.includes('<svg '));
  assert.ok(elements.get('fig2Wrap').innerHTML.includes('<svg '));
  assert.equal((elements.get('allEvalGallery').innerHTML.match(/class="wall-card"/g) || []).length, 26);

  // Interactive switch works while unlocked
  clickCb({ target: { closest: () => ({ dataset: { selectTask: 'mortar' } }) } });
  assert.ok(elements.get('inspectorContent').innerHTML.includes('研钵'));

  // Lock button re-locks cleanly and clears session key
  elements.get('lockReportBtn')._trigger('click');
  assert.equal(elements.get('authGate').hidden, false);
  assert.equal(elements.get('protectedReport').hidden, true);
  assert.equal(sessionStore.size, 0);
});
