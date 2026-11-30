/* SafeLab PsiBot Pick-and-Place 26/26 Academic Showcase Renderer */
(function (root) {
  'use strict';

  const ENC_DATA_URL = 'data/pick_place_paper_26of26.enc.json';
  const SESSION_KEY_STORAGE = 'safelab_pp_paper_aes_key_v1';
  const LEVELS = ['0', '1', '2', '3'];
  const LEVEL_LABELS = ['+0 cm (±3 cm)', '+1 cm (±4 cm)', '+2 cm (±5 cm)', '+3 cm (±6 cm)'];

  function getSubtleCrypto() {
    const c = (typeof crypto !== 'undefined' && crypto) || (root && root.crypto);
    return c && c.subtle ? c.subtle : null;
  }

  function b64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToB64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  async function deriveAesKeyFromPassword(password, saltB64, iterations) {
    const subtle = getSubtleCrypto();
    if (!subtle) {
      throw new Error('当前浏览器环境不支持 Web Crypto API（请通过 HTTPS 访问）');
    }
    const enc = new TextEncoder();
    const baseKey = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(saltB64),
        iterations: Number(iterations),
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      true,
      ['decrypt']
    );
  }

  async function decryptEnvelopeWithKey(envelope, aesKey) {
    const subtle = getSubtleCrypto();
    if (!subtle) {
      throw new Error('当前浏览器环境不支持 Web Crypto API（请通过 HTTPS 访问）');
    }
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(envelope.iv_b64) },
      aesKey,
      b64ToBytes(envelope.ciphertext_b64)
    );
    const text = new TextDecoder().decode(plainBuf);
    return JSON.parse(text);
  }

  async function decryptPayload(envelope, password) {
    if (!envelope || envelope.schema !== 'safelab.encrypted_payload.v1' || envelope.cipher !== 'AES-256-GCM') {
      throw new Error('加密数据包格式异常');
    }
    const aesKey = await deriveAesKeyFromPassword(password, envelope.salt_b64, envelope.iterations);
    const data = await decryptEnvelopeWithKey(envelope, aesKey);
    return { data, aesKey };
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtPct(v, decimals) {
    if (v == null || Number.isNaN(Number(v))) return '—';
    const d = decimals == null ? 1 : decimals;
    const n = Number(v);
    return Number.isInteger(n) && d === 0 ? `${n}%` : `${n.toFixed(d)}%`;
  }

  function fmtPair(curve, bold) {
    if (!curve || curve.sr == null) return '<span class="cell-dash">—</span>';
    const sr = Number(curve.sr).toFixed(0);
    const ssr = Number(curve.ssr).toFixed(0);
    const cls = bold ? 'cell-main' : '';
    return `<span class="${cls}">${sr}% / ${ssr}%</span>`;
  }

  function fmtDelta(v) {
    if (v == null || Number.isNaN(Number(v))) return '—';
    const n = Number(v);
    const sign = n >= 0 ? '+' : '';
    const cls = n >= 0 ? 'delta-pos' : '';
    return `<span class="${cls}">${sign}${n.toFixed(1)}</span>`;
  }

  function shortSha(sha) {
    if (!sha) return '—';
    return sha.slice(0, 10);
  }

  function validateDataset(data) {
    if (!data || data.schema !== 'safelab.pick_place.paper_report.v1') {
      throw new Error('Unexpected schema in pick_place_paper_26of26.json');
    }
    if (!Array.isArray(data.objects) || data.objects.length !== 13) {
      throw new Error('Expected exactly 13 PsiBot pick_place objects');
    }
    for (const o of data.objects) {
      if (!o.dp || !o.act || !o.dp.accepted || !o.act.accepted) {
        throw new Error(`Object ${o.id} missing accepted DP/ACT records`);
      }
      if (!o.dataset || !Array.isArray(o.dataset.videos) || o.dataset.videos.length < 1) {
        throw new Error(`Object ${o.id} missing dataset demo videos`);
      }
    }
    return true;
  }

  function buildCurveSvg(seriesList, opts) {
    const W = (opts && opts.width) || 580;
    const H = (opts && opts.height) || 305;
    const pad = { l: 48, r: 30, t: 24, b: 64 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const xAt = (i) => pad.l + (i / 3) * pw;
    const yAt = (v) => pad.t + ph - (Math.max(0, Math.min(100, v)) / 100) * ph;

    const parts = [];
    parts.push(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc((opts && opts.ariaLabel) || 'Spatial generalization curves')}">`);
    // Highlight +2 cm main acceptance column
    const x2 = xAt(2);
    parts.push(`<rect x="${(x2 - 24).toFixed(1)}" y="${pad.t}" width="48" height="${ph}" fill="#eff6ff" rx="4" />`);
    parts.push(`<text x="${x2.toFixed(1)}" y="${pad.t - 6}" text-anchor="middle" font-size="10" font-weight="700" fill="#1d4ed8">Formal Main (+2 cm)</text>`);

    // Y gridlines
    for (const tick of [0, 20, 40, 60, 80, 100]) {
      const y = yAt(tick);
      parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="${tick === 0 ? '#94a3b8' : '#e2e8f0'}" stroke-width="1" />`);
      parts.push(`<text x="${pad.l - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b" font-family="ui-monospace,monospace">${tick}%</text>`);
    }

    // X labels
    LEVEL_LABELS.forEach((lbl, i) => {
      const x = xAt(i);
      parts.push(`<line x1="${x.toFixed(1)}" y1="${pad.t + ph}" x2="${x.toFixed(1)}" y2="${pad.t + ph + 5}" stroke="#94a3b8" stroke-width="1" />`);
      parts.push(`<text x="${x.toFixed(1)}" y="${pad.t + ph + 19}" text-anchor="middle" font-size="11" fill="${i === 2 ? '#1d4ed8' : '#334155'}" font-weight="${i === 2 ? '700' : '500'}">${esc(lbl)}</text>`);
    });

    // Optional reference markers at +2 cm (labels placed neatly to left to avoid right-edge clipping)
    if (opts && Array.isArray(opts.refs)) {
      opts.refs.forEach((r, idx) => {
        if (r.val == null) return;
        const y = yAt(r.val);
        parts.push(`<line x1="${(x2 - 24).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x2 + 24).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${r.color}" stroke-width="1.8" stroke-dasharray="4 3" />`);
        const lyOff = idx === 0 ? -4 : 11;
        parts.push(`<text x="${(x2 - 28).toFixed(1)}" y="${(y + lyOff).toFixed(1)}" text-anchor="end" font-size="9.5" fill="${r.color}" font-weight="600">${esc(r.label)}</text>`);
      });
    }

    // Series polylines & markers
    for (const s of seriesList) {
      const pts = [];
      s.values.forEach((v, i) => {
        if (v != null && !Number.isNaN(Number(v))) {
          pts.push({ i, v: Number(v), x: xAt(i), y: yAt(Number(v)) });
        }
      });
      if (pts.length >= 2) {
        const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.4}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linecap="round" stroke-linejoin="round" />`);
      }
      for (const p of pts) {
        parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.2" fill="#ffffff" stroke="${s.color}" stroke-width="2.2"><title>${esc(s.label)} ${LEVEL_LABELS[p.i]}: ${p.v.toFixed(1)}%</title></circle>`);
        if (!s.hideLabels) {
          const dy = s.labelDy != null ? s.labelDy : -9;
          parts.push(`<text x="${p.x.toFixed(1)}" y="${(p.y + dy).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="${s.color}" font-family="ui-monospace,monospace">${p.v.toFixed(1)}%</text>`);
        }
      }
    }

    // Clean 2-row legend guaranteed to fit within viewBox width
    const colW = Math.floor(pw / 2);
    seriesList.forEach((s, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const lx = pad.l + col * colW;
      const ly = H - 24 + row * 16;
      parts.push(`<line x1="${lx}" y1="${ly - 3}" x2="${lx + 18}" y2="${ly - 3}" stroke="${s.color}" stroke-width="2.4" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} />`);
      parts.push(`<text x="${lx + 23}" y="${ly}" font-size="10.8" fill="#334155">${esc(s.label)}</text>`);
    });

    parts.push('</svg>');
    return parts.join('');
  }

  function buildBarComparisonSvg(objects, methodKey, metricKey) {
    const W = 680;
    const H = 315;
    const pad = { l: 44, r: 16, t: 22, b: 92 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const groupW = pw / objects.length;
    const barW = Math.min(14, groupW * 0.34);
    const yAt = (v) => pad.t + ph - (Math.max(0, Math.min(100, v)) / 100) * ph;
    const primaryColor = methodKey === 'dp' ? '#1d4ed8' : '#0f766e';
    const refColor = '#cbd5e1';

    const parts = [];
    parts.push(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Per-object comparison vs Paper Table 20">`);
    for (const tick of [0, 20, 40, 60, 80, 100]) {
      const y = yAt(tick);
      parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="${tick === 0 ? '#94a3b8' : '#e2e8f0'}" stroke-width="1" />`);
      parts.push(`<text x="${pad.l - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#64748b" font-family="ui-monospace,monospace">${tick}%</text>`);
    }

    objects.forEach((o, i) => {
      const rec = o[methodKey];
      const paperVal = metricKey === 'sr' ? rec.paper_sr : rec.paper_ssr;
      const ourVal = metricKey === 'sr' ? rec.formal_sr : rec.formal_ssr;
      const cx = pad.l + (i + 0.5) * groupW;
      const yRef = yAt(paperVal);
      const yOur = yAt(ourVal);
      const hRef = pad.t + ph - yRef;
      const hOur = pad.t + ph - yOur;

      parts.push(`<rect x="${(cx - barW - 1.5).toFixed(1)}" y="${yRef.toFixed(1)}" width="${barW.toFixed(1)}" height="${hRef.toFixed(1)}" fill="${refColor}" rx="2"><title>${esc(o.name_zh)} Paper Ref: ${paperVal}%</title></rect>`);
      parts.push(`<rect x="${(cx + 1.5).toFixed(1)}" y="${yOur.toFixed(1)}" width="${barW.toFixed(1)}" height="${hOur.toFixed(1)}" fill="${primaryColor}" rx="2"><title>${esc(o.name_zh)} Ours (${methodKey.toUpperCase()}): ${ourVal}%</title></rect>`);
      parts.push(`<text x="${(cx + 1.5 + barW / 2).toFixed(1)}" y="${(yOur - 4).toFixed(1)}" text-anchor="middle" font-size="9.2" font-weight="700" fill="${primaryColor}" font-family="ui-monospace,monospace">${ourVal.toFixed(0)}</text>`);

      const shortName = o.name_zh.replace('250mL ', '250 ').replace('100mL ', '100 ');
      const suffix = o.table20_mapping === 'mean_reference' ? '*' : '';
      parts.push(`<text x="${cx.toFixed(1)}" y="${pad.t + ph + 12}" text-anchor="end" transform="rotate(-36 ${cx.toFixed(1)} ${pad.t + ph + 12})" font-size="10.5" fill="#334155">${esc(shortName + suffix)}</text>`);
    });

    // Legend
    parts.push(`<rect x="${pad.l}" y="4" width="11" height="10" fill="${refColor}" rx="2" /><text x="${pad.l + 15}" y="13" font-size="11" fill="#475569">Paper Table 20 Ref (* = Matched-10 Mean)</text>`);
    parts.push(`<rect x="${pad.l + 270}" y="4" width="11" height="10" fill="${primaryColor}" rx="2" /><text x="${pad.l + 285}" y="13" font-size="11" fill="#0f172a" font-weight="600">Ours (${methodKey.toUpperCase()} · ${metricKey.toUpperCase()} @ +2 cm, seed=42×50)</text>`);
    parts.push('</svg>');
    return parts.join('');
  }

  // Export pure functions for Node.js tests
  const api = {
    esc, fmtPct, fmtPair, fmtDelta, shortSha, validateDataset,
    buildCurveSvg, buildBarComparisonSvg, decryptPayload, deriveAesKeyFromPassword, decryptEnvelopeWithKey,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }

  // Browser runtime
  const state = {
    data: null,
    trainFilter: 'all',
    evalFilter: 'all',
    barMethod: 'dp',
    barMetric: 'sr',
    selectedObjectId: 'alcohol_lamp',
    selectedDemoIdx: 0,
    lampDpVideoCond: 'p2',
  };

  function $(id) { return document.getElementById(id); }

  function renderScopeAndKpis(data) {
    const s = data.summary;
    const m10 = s.matched10_vs_paper_table20;
    const sc = data.scope_disclosure;

    $('scopeStrip').innerHTML = `
      <div class="scope-item scope-main">
        <b>✓ PsiBot Pick-and-Place (DP &amp; ACT)</b>
        <span>${esc(sc.psibot_dp_act)}</span>
      </div>
      <div class="scope-item">
        <b>FR3 Pick-and-Place（独立轨道）</b>
        <span>${esc(sc.fr3_pick_place)}</span>
      </div>
      <div class="scope-item">
        <b>UR5e-2F85 Pick-and-Place（独立轨道）</b>
        <span>${esc(sc.ur5e_pick_place)}</span>
      </div>
      <div class="scope-item">
        <b>其余策略家族（VLA / DP3 / OpenPi）</b>
        <span>${esc(sc.other_policies)}</span>
      </div>
    `;

    const dpDeltaSr = (m10.our_dp_sr_mean - m10.paper_dp_sr_mean).toFixed(1);
    const dpDeltaSsr = (m10.our_dp_ssr_mean - m10.paper_dp_ssr_mean).toFixed(1);
    const actDeltaSr = (m10.our_act_sr_mean - m10.paper_act_sr_mean).toFixed(1);
    const actDeltaSsr = (m10.our_act_ssr_mean - m10.paper_act_ssr_mean).toFixed(1);

    $('kpiGrid').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Formal Acceptance · 正式验收</div>
        <div class="kpi-value pass">${s.accepted_pairs} / ${s.total_pairs}</div>
        <div class="kpi-sub">13 物体 × {DP, ACT} 100% 通过 · 共审计 ${s.formal_eval_episodes_audited.toLocaleString()} 个冷启动 N1 回合</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Verified Expert Data · 数据总量</div>
        <div class="kpi-value">${s.total_expert_demos_including_ext.toLocaleString()}</div>
        <div class="kpi-sub">1,300 条主集 (±3 cm) + 675 条 ±5 cm 扩采 · 234 条三视角示教视频在线播放</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Diffusion Policy (+2 cm Mean)</div>
        <div class="kpi-value dp">${s.all13_plus2cm.dp_sr_mean.toFixed(1)}% / ${s.all13_plus2cm.dp_ssr_mean.toFixed(1)}%</div>
        <div class="kpi-sub">13 物体均值 (SR / SSR20) · 10 对应物体超论文 +${dpDeltaSr} / +${dpDeltaSsr} pp</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ACT (+2 cm Mean)</div>
        <div class="kpi-value act">${s.all13_plus2cm.act_sr_mean.toFixed(1)}% / ${s.all13_plus2cm.act_ssr_mean.toFixed(1)}%</div>
        <div class="kpi-sub">13 物体均值 (SR / SSR20) · 10 对应物体超论文 +${actDeltaSr} / +${actDeltaSsr} pp</div>
      </div>
    `;
  }

  function renderDatasetTable(data) {
    const tbody = $('datasetTableBody');
    tbody.innerHTML = data.objects.map((o, idx) => {
      const ds = o.dataset;
      const extStr = ds.extended_episodes
        ? `<span class="badge badge-amber">${ds.extended_episodes} (±${ds.extended_range_cm} cm)</span>`
        : '<span class="cell-dash">—</span>';
      return `
        <tr>
          <td class="num cell-muted">${idx + 1}</td>
          <td class="obj-cell"><strong>${esc(o.name_zh)}</strong><small>${esc(o.name_en)} · <code>${esc(o.id)}</code></small></td>
          <td>${esc(o.category)}<br><small class="cell-muted">${esc(o.material)}</small></td>
          <td class="num"><strong>${ds.primary_episodes}</strong> (±${ds.primary_range_cm} cm)</td>
          <td class="num">${extStr}</td>
          <td><small>${esc(ds.collection_gpu)}</small></td>
          <td><small>${esc(ds.support_calibration)}</small></td>
          <td class="center"><button class="action-link-btn" data-inspect="${esc(o.id)}" data-focus="dataset">▶ ${ds.videos.length}×3 视角</button></td>
        </tr>
      `;
    }).join('');
  }

  function renderArchitectures(data) {
    const dp = data.architectures.dp;
    const act = data.architectures.act;
    $('archGrid').innerHTML = `
      <div class="arch-card dp-card">
        <h3><span>${esc(dp.name)}</span><span class="badge badge-dp">13 / 13 PASS</span></h3>
        <dl class="spec-dl">
          <dt>Vision Encoder</dt><dd>${esc(dp.vision_backbone)}</dd>
          <dt>Policy Network</dt><dd>${esc(dp.policy_network)}</dd>
          <dt>Observation</dt><dd>${esc(dp.observation)}</dd>
          <dt>Horizon / Action</dt><dd>${esc(dp.action_horizon)}</dd>
          <dt>Diffusion Scheduler</dt><dd>${esc(dp.diffusion_scheduler)}</dd>
          <dt>Optimization</dt><dd>${esc(dp.optimizer)}</dd>
        </dl>
      </div>
      <div class="arch-card act-card">
        <h3><span>${esc(act.name)}</span><span class="badge badge-act">13 / 13 PASS</span></h3>
        <dl class="spec-dl">
          <dt>Vision Encoder</dt><dd>${esc(act.vision_backbone)}</dd>
          <dt>Policy Network</dt><dd>${esc(act.policy_network)}</dd>
          <dt>Observation</dt><dd>${esc(act.observation)}</dd>
          <dt>Chunk / Action</dt><dd>${esc(act.action_horizon)}</dd>
          <dt>Optimization</dt><dd>${esc(act.optimizer)}</dd>
        </dl>
      </div>
    `;
  }

  function renderTrainingTable(data) {
    const rows = [];
    for (const o of data.objects) {
      for (const m of ['dp', 'act']) {
        const rec = o[m];
        const t = rec.training;
        if (state.trainFilter === 'dp' && m !== 'dp') continue;
        if (state.trainFilter === 'act' && m !== 'act') continue;
        if (state.trainFilter === 'extended' && t.dataset_range_cm < 5 && !t.recipe_tag.includes('Lookahead') && !t.recipe_tag.includes('Event-Weighted')) continue;
        rows.push({ o, m, rec, t });
      }
    }
    $('trainingTableBody').innerHTML = rows.map(({ o, m, t }) => {
      const mBadge = m === 'dp' ? '<span class="badge badge-dp">DP</span>' : '<span class="badge badge-act">ACT</span>';
      const dataBadge = t.dataset_range_cm >= 5
        ? `<span class="badge badge-amber">${t.dataset_episodes} · ±${t.dataset_range_cm} cm</span>`
        : `${t.dataset_episodes} · ±${t.dataset_range_cm} cm`;
      return `
        <tr>
          <td class="obj-cell"><strong>${esc(o.name_zh)}</strong><small>${esc(o.name_en)}</small></td>
          <td class="center">${mBadge}</td>
          <td class="num">${dataBadge}</td>
          <td class="num">${t.state_dim}D / ${t.action_dim}D / H=${t.horizon}</td>
          <td><small><strong>${esc(t.updates)}</strong><br>lr=${esc(t.lr)} · bs=${t.batch_size}</small></td>
          <td><strong>${esc(t.recipe_tag)}</strong><br><small class="cell-muted">${esc(t.mechanisms.slice(0, 2).join(' · '))}</small></td>
          <td class="center"><code class="sha" data-sha="${esc(t.checkpoint_sha256)}" title="点击复制完整 SHA-256: ${esc(t.checkpoint_sha256)}">${esc(shortSha(t.checkpoint_sha256))}</code></td>
        </tr>
      `;
    }).join('');
  }

  function renderFigures(data) {
    const cm = data.summary.curve_means;
    const m10 = data.summary.matched10_vs_paper_table20;
    const series = [
      { label: 'DP SR (n=13)', color: '#1d4ed8', values: LEVELS.map((k) => cm.dp[k].sr_mean), labelDy: -10 },
      { label: 'DP SSR20 (n=13)', color: '#60a5fa', dash: '5 3', values: LEVELS.map((k) => cm.dp[k].ssr_mean), labelDy: 15 },
      { label: 'ACT SR (n=10/13)', color: '#0f766e', values: LEVELS.map((k) => cm.act[k].sr_mean), labelDy: -10 },
      { label: 'ACT SSR20 (n=10/13)', color: '#5eead4', dash: '5 3', values: LEVELS.map((k) => cm.act[k].ssr_mean), labelDy: 15 },
    ];
    const refs = [
      { label: `Paper DP SR ${m10.paper_dp_sr_mean}%`, val: m10.paper_dp_sr_mean, color: '#1e3a8a' },
      { label: `Paper ACT SR ${m10.paper_act_sr_mean}%`, val: m10.paper_act_sr_mean, color: '#115e59' },
    ];
    $('fig1Wrap').innerHTML = buildCurveSvg(series, { width: 560, height: 295, refs, ariaLabel: '4-level spatial generalization mean decay curves' });
    $('fig2Wrap').innerHTML = buildBarComparisonSvg(data.objects, state.barMethod, state.barMetric);
  }

  function renderEvalTable(data) {
    const bodyParts = [];
    for (const o of data.objects) {
      if (state.evalFilter === 'direct' && o.table20_mapping !== 'direct') continue;
      if (state.evalFilter === 'mean_ref' && o.table20_mapping !== 'mean_reference') continue;
      const methods = state.evalFilter === 'dp' ? ['dp'] : state.evalFilter === 'act' ? ['act'] : ['dp', 'act'];
      methods.forEach((m, mi) => {
        const rec = o[m];
        const t = rec.training;
        const mBadge = m === 'dp' ? '<span class="badge badge-dp">DP</span>' : '<span class="badge badge-act">ACT</span>';
        const refTag = rec.target_kind === 'user_approved_table20_mean' ? '<sup>*</sup>' : '';
        const hasVid = Boolean(rec.eval_video);
        const vidBtn = hasVid
          ? `<button class="action-link-btn" data-inspect="${esc(o.id)}" data-focus="eval">▶ +2 cm</button>`
          : `<button class="action-link-btn" data-inspect="${esc(o.id)}" data-focus="eval">详情</button>`;
        const groupCls = mi === 0 ? 'obj-group-start' : '';
        bodyParts.push(`
          <tr class="${groupCls}">
            <td class="obj-cell"><strong>${esc(o.name_zh)}${refTag}</strong><small>${esc(o.name_en)}</small></td>
            <td class="center">${mBadge}</td>
            <td class="num"><small>${t.dataset_episodes} (±${t.dataset_range_cm} cm)</small></td>
            <td class="num cell-muted">${rec.paper_sr}% / ${rec.paper_ssr}%</td>
            <td class="num">${fmtPair(rec.curves['0'], false)}</td>
            <td class="num">${fmtPair(rec.curves['1'], false)}</td>
            <td class="num">${fmtPair(rec.curves['2'], true)}</td>
            <td class="num">${fmtPair(rec.curves['3'], false)}</td>
            <td class="num">${fmtDelta(rec.delta_sr_vs_paper)} / ${fmtDelta(rec.delta_ssr_vs_paper)}</td>
            <td class="center"><span class="badge badge-pass">PASS</span></td>
            <td class="center">${vidBtn}</td>
          </tr>
        `);
      });
    }
    $('evalTableBody').innerHTML = bodyParts.join('');

    const s = data.summary;
    const m10 = s.matched10_vs_paper_table20;
    const cm = s.curve_means;
    $('evalTableFoot').innerHTML = `
      <tr>
        <td colspan="3">Matched-10 Mean vs. Paper Table 20 (DP)</td>
        <td class="num cell-muted">${m10.paper_dp_sr_mean.toFixed(1)}% / ${m10.paper_dp_ssr_mean.toFixed(1)}%</td>
        <td class="num" colspan="2"></td>
        <td class="num">${m10.our_dp_sr_mean.toFixed(1)}% / ${m10.our_dp_ssr_mean.toFixed(1)}%</td>
        <td class="num"></td>
        <td class="num">${fmtDelta(m10.our_dp_sr_mean - m10.paper_dp_sr_mean)} / ${fmtDelta(m10.our_dp_ssr_mean - m10.paper_dp_ssr_mean)}</td>
        <td class="center" colspan="2"><span class="badge badge-pass">10/10</span></td>
      </tr>
      <tr>
        <td colspan="3">Matched-10 Mean vs. Paper Table 20 (ACT)</td>
        <td class="num cell-muted">${m10.paper_act_sr_mean.toFixed(1)}% / ${m10.paper_act_ssr_mean.toFixed(1)}%</td>
        <td class="num" colspan="2"></td>
        <td class="num">${m10.our_act_sr_mean.toFixed(1)}% / ${m10.our_act_ssr_mean.toFixed(1)}%</td>
        <td class="num"></td>
        <td class="num">${fmtDelta(m10.our_act_sr_mean - m10.paper_act_sr_mean)} / ${fmtDelta(m10.our_act_ssr_mean - m10.paper_act_ssr_mean)}</td>
        <td class="center" colspan="2"><span class="badge badge-pass">10/10</span></td>
      </tr>
      <tr>
        <td colspan="3">All-13 Macro Average · DP (n=13 all 4 levels)</td>
        <td class="num cell-muted">—</td>
        <td class="num">${cm.dp['0'].sr_mean.toFixed(1)}% / ${cm.dp['0'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.dp['1'].sr_mean.toFixed(1)}% / ${cm.dp['1'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.dp['2'].sr_mean.toFixed(1)}% / ${cm.dp['2'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.dp['3'].sr_mean.toFixed(1)}% / ${cm.dp['3'].ssr_mean.toFixed(1)}%</td>
        <td class="num">—</td>
        <td class="center" colspan="2"><span class="badge badge-pass">13/13</span></td>
      </tr>
      <tr>
        <td colspan="3">All-13 Macro Average · ACT (n=10 at +0/+1/+3; n=13 at +2)</td>
        <td class="num cell-muted">—</td>
        <td class="num">${cm.act['0'].sr_mean.toFixed(1)}% / ${cm.act['0'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.act['1'].sr_mean.toFixed(1)}% / ${cm.act['1'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.act['2'].sr_mean.toFixed(1)}% / ${cm.act['2'].ssr_mean.toFixed(1)}%</td>
        <td class="num">${cm.act['3'].sr_mean.toFixed(1)}% / ${cm.act['3'].ssr_mean.toFixed(1)}%</td>
        <td class="num">—</td>
        <td class="center" colspan="2"><span class="badge badge-pass">13/13</span></td>
      </tr>
    `;
  }

  function renderTaskSelector(data) {
    $('taskSelector').innerHTML = data.objects.map((o) => {
      const act = o.id === state.selectedObjectId ? 'active' : '';
      return `<button class="task-chip ${act}" data-select-task="${esc(o.id)}">${esc(o.name_zh)}<span class="chip-sub">${o.dp.formal_sr.toFixed(0)}/${o.act.formal_sr.toFixed(0)}%</span></button>`;
    }).join('');
  }

  function renderMethodPanel(obj, mKey) {
    const rec = obj[mKey];
    const t = rec.training;
    const isDp = mKey === 'dp';
    const hasFarOod = Boolean(rec.far_ood_video);
    const activeVid = (obj.id === 'alcohol_lamp' && isDp && hasFarOod && state.lampDpVideoCond === 'p3')
      ? rec.far_ood_video
      : rec.eval_video;

    let videoHtml = '';
    if (activeVid) {
      const epStr = activeVid.episode_1based != null ? `Ep #${String(activeVid.episode_1based).padStart(2, '0')}` : 'Formal Rollout';
      const dpStr = activeVid.delta_p_mm != null ? `ΔP = ${Number(activeVid.delta_p_mm).toFixed(2)} mm` : 'SSR ≤ 20 mm';
      const originLabel = activeVid.origin === 'local_rtx4090_exact_contract_capture'
        ? 'SHA-verified Checkpoint Rollout Capture (Exact T494 Contract)'
        : 'Archived Formal seed=42 Rollout Video';
      const condToggle = (obj.id === 'alcohol_lamp' && isDp && hasFarOod)
        ? `<div class="btn-group" style="margin-bottom:8px;">
            <button class="pill-btn ${state.lampDpVideoCond === 'p2' ? 'active-dp' : ''}" data-lamp-cond="p2">+2 cm 正式主验收 (74% SR)</button>
            <button class="pill-btn ${state.lampDpVideoCond === 'p3' ? 'active-dp' : ''}" data-lamp-cond="p3">+3 cm 远外环 OOD (64% SR)</button>
           </div>`
        : '';
      videoHtml = `
        ${condToggle}
        <figure class="video-fig">
          <video controls playsinline preload="metadata" src="${esc(activeVid.path)}"></video>
          <figcaption>
            <span><strong>${esc(activeVid.condition || '+2 cm')}</strong> · ${esc(epStr)} · ${esc(dpStr)}</span>
            <span class="badge badge-pass">SR &amp; SSR20 ✓</span>
          </figcaption>
        </figure>
        <p class="figure-caption" style="margin-top:6px;">
          来源：${esc(originLabel)} · 体积 ${(activeVid.bytes / 1024).toFixed(0)} KB (${activeVid.duration_s}s) ·
          权重 <code class="sha" data-sha="${esc(t.checkpoint_sha256)}">${esc(shortSha(t.checkpoint_sha256))}</code>
        </p>
      `;
    } else {
      videoHtml = `<div class="video-placeholder">该模型正式验收成绩已完整归档（${rec.formal_sr_count}/50 SR, ${rec.formal_ssr_count}/50 SSR），回放 MP4 暂未上传至站点目录。</div>`;
    }

    return `
      <div class="method-panel ${isDp ? 'dp-panel' : 'act-panel'}">
        <div class="method-panel-top">
          <h5>${isDp ? 'Diffusion Policy (DP)' : 'ACT (Action Chunking Transformer)'}</h5>
          <span class="badge badge-pass">PASS · ${rec.formal_sr_count}/50 SR · ${rec.formal_ssr_count}/50 SSR</span>
        </div>
        <div class="score-pills">
          <span class="badge ${isDp ? 'badge-dp' : 'badge-act'}">+2 cm: ${rec.formal_sr}% SR / ${rec.formal_ssr}% SSR</span>
          <span class="badge badge-neutral">Paper Ref: ${rec.paper_sr}% / ${rec.paper_ssr}%</span>
          <span class="badge badge-neutral">Data: ${t.dataset_episodes} (±${t.dataset_range_cm} cm)</span>
        </div>
        <dl class="spec-dl" style="margin-bottom:8px;">
          <dt>Recipe</dt><dd><strong>${esc(t.recipe_tag)}</strong></dd>
          <dt>Updates / LR</dt><dd>${esc(t.updates)} · lr=${esc(t.lr)} · bs=${t.batch_size}</dd>
          <dt>State / Horizon</dt><dd>${t.state_dim}D state · ${t.action_dim}D action · H=${t.horizon} (${esc(t.prediction_type)})</dd>
          <dt>Eval Hardware</dt><dd>${esc(rec.eval_gpu)}</dd>
          <dt>Checkpoint SHA</dt><dd><code class="sha" data-sha="${esc(t.checkpoint_sha256)}">${esc(t.checkpoint_sha256.slice(0, 20))}…</code></dd>
        </dl>
        <ul class="mech-list">${t.mechanisms.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${videoHtml}
      </div>
    `;
  }

  function renderInspector(data) {
    const obj = data.objects.find((o) => o.id === state.selectedObjectId) || data.objects[0];
    const ds = obj.dataset;
    if (state.selectedDemoIdx >= ds.videos.length) state.selectedDemoIdx = 0;
    const demo = ds.videos[state.selectedDemoIdx];

    const demoBtns = ds.videos.map((v, i) => `
      <button class="pill-btn ${i === state.selectedDemoIdx ? 'active' : ''}" data-demo-idx="${i}">示范 #${esc(v.episode)}</button>
    `).join('');

    const demoMeta = [
      demo.endpoint_error_mm != null ? `终点误差 ΔP = ${demo.endpoint_error_mm.toFixed(2)} mm` : '终点误差 ≤ 20 mm',
      demo.peak_force_n != null ? `手–物接触峰值 = ${demo.peak_force_n.toFixed(2)} N` : null,
      demo.duration_s != null ? `原速时长 = ${demo.duration_s.toFixed(2)} s` : null,
    ].filter(Boolean).join(' · ');

    const objCurveSeries = [
      { label: 'DP SR', color: '#1d4ed8', values: LEVELS.map((k) => obj.dp.curves[k] ? obj.dp.curves[k].sr : null), labelDy: -10 },
      { label: 'DP SSR20', color: '#60a5fa', dash: '5 3', values: LEVELS.map((k) => obj.dp.curves[k] ? obj.dp.curves[k].ssr : null), labelDy: 15 },
      { label: 'ACT SR', color: '#0f766e', values: LEVELS.map((k) => obj.act.curves[k] ? obj.act.curves[k].sr : null), labelDy: -10 },
      { label: 'ACT SSR20', color: '#5eead4', dash: '5 3', values: LEVELS.map((k) => obj.act.curves[k] ? obj.act.curves[k].ssr : null), labelDy: 15 },
    ];
    const objRefs = [
      { label: `Ref DP ${obj.dp.paper_sr}%`, val: obj.dp.paper_sr, color: '#1e3a8a' },
      { label: `Ref ACT ${obj.act.paper_sr}%`, val: obj.act.paper_sr, color: '#115e59' },
    ];

    $('inspectorContent').innerHTML = `
      <div class="inspector-banner">
        <div>
          <h3>${esc(obj.name_zh)} <span style="font-weight:400;color:var(--muted);font-size:16px;">${esc(obj.name_en)}</span></h3>
          <div class="meta-line">
            ID: <code>${esc(obj.id)}</code> · 类别：${esc(obj.category)} (${esc(obj.material)}) ·
            论文对照：${obj.table20_mapping === 'direct' ? `Table 20 原行 (${esc(obj.paper_object_name)})` : '用户批准 Table 20 对应 10 物体均值目标'}
          </div>
        </div>
        <div class="btn-group">
          <span class="badge badge-pass">DP +2 cm: ${obj.dp.formal_sr}% / ${obj.dp.formal_ssr}%</span>
          <span class="badge badge-pass">ACT +2 cm: ${obj.act.formal_sr}% / ${obj.act.formal_ssr}%</span>
        </div>
      </div>

      <div class="subpanel" id="inspectorDatasetBox">
        <div class="subpanel-head">
          <h4>1. 数据集统计与三视角专家示教视频（${ds.primary_episodes} 条 ±${ds.primary_range_cm} cm 主集${ds.extended_episodes ? ` + 扩采至 ${ds.extended_episodes} 条 ±${ds.extended_range_cm} cm` : ''}）</h4>
          <div class="btn-group">${demoBtns}</div>
        </div>
        <p class="figure-caption" style="margin:0 0 10px;">
          采集硬件：${esc(ds.collection_gpu)} · 频率：${ds.physics_hz} Hz 物理 / ${ds.control_hz} Hz 控制 · 相机：3× ${esc(ds.resolution)} · 质量核验：${esc(ds.support_calibration)}<br>
          <strong>当前示范 #${esc(demo.episode)}</strong>：${esc(demoMeta)}
        </p>
        <div class="views-3">
          <figure class="video-fig">
            <video controls playsinline preload="none" src="${esc(demo.head)}"></video>
            <figcaption><span>Head Camera（头部视角）</span><code>224×224</code></figcaption>
          </figure>
          <figure class="video-fig">
            <video controls playsinline preload="none" src="${esc(demo.chest)}"></video>
            <figcaption><span>Chest Camera（胸部视角）</span><code>224×224</code></figcaption>
          </figure>
          <figure class="video-fig">
            <video controls playsinline preload="none" src="${esc(demo.third)}"></video>
            <figcaption><span>Third-Person Camera（第三视角）</span><code>224×224</code></figcaption>
          </figure>
        </div>
      </div>

      <div class="subpanel">
        <div class="subpanel-head">
          <h4>2. 四档空间泛化曲线（+0 / +1 / +2 / +3 cm · seed=42 × 50）</h4>
          <span class="badge badge-neutral">灰色虚线 = 论文 Table 20 参考 SR</span>
        </div>
        <div class="svg-wrap">${buildCurveSvg(objCurveSeries, { width: 640, height: 265, refs: objRefs, ariaLabel: `${obj.name_en} generalization curve` })}</div>
      </div>

      <div class="subpanel" id="inspectorEvalBox">
        <div class="subpanel-head">
          <h4>3. 训练参数对照与正式 +2 cm 评测回放视频（DP vs. ACT）</h4>
          <span class="badge badge-neutral">点击 SHA-256 可复制完整 64 位校验和</span>
        </div>
        <div class="eval-compare-grid">
          ${renderMethodPanel(obj, 'dp')}
          ${renderMethodPanel(obj, 'act')}
        </div>
      </div>
    `;
  }

  function renderAllEvalGallery(data) {
    const el = $('allEvalGallery');
    if (!el) return;
    const cards = [];
    for (const o of data.objects) {
      for (const m of ['dp', 'act']) {
        const rec = o[m];
        const v = rec.eval_video;
        if (!v) continue;
        const mBadge = m === 'dp' ? '<span class="badge badge-dp">DP</span>' : '<span class="badge badge-act">ACT</span>';
        const epStr = v.episode_1based != null ? `Ep #${String(v.episode_1based).padStart(2, '0')}` : '+2 cm';
        const dpStr = v.delta_p_mm != null ? `ΔP ${Number(v.delta_p_mm).toFixed(1)} mm` : 'SSR20 ✓';
        cards.push(`
          <div class="wall-card">
            <div class="wall-card-head">
              <strong>${esc(o.name_zh)}</strong>
              <span>${mBadge}</span>
            </div>
            <video controls playsinline preload="none" src="${esc(v.path)}"></video>
            <div class="wall-card-foot">
              <span>+2 cm: <strong>${rec.formal_sr}% / ${rec.formal_ssr}%</strong></span>
              <span>${esc(epStr)} · ${esc(dpStr)}</span>
            </div>
          </div>
        `);
      }
    }
    el.innerHTML = cards.join('');
  }

  function bindEvents() {
    document.addEventListener('click', (ev) => {
      const target = ev.target.closest('[data-train-filter], [data-eval-filter], [data-bar-method], [data-bar-metric], [data-select-task], [data-inspect], [data-demo-idx], [data-lamp-cond], [data-sha]');
      if (!target || !state.data) return;

      if (target.dataset.trainFilter) {
        state.trainFilter = target.dataset.trainFilter;
        document.querySelectorAll('[data-train-filter]').forEach((b) => b.classList.toggle('active', b.dataset.trainFilter === state.trainFilter));
        renderTrainingTable(state.data);
        return;
      }
      if (target.dataset.evalFilter) {
        state.evalFilter = target.dataset.evalFilter;
        document.querySelectorAll('[data-eval-filter]').forEach((b) => b.classList.toggle('active', b.dataset.evalFilter === state.evalFilter));
        renderEvalTable(state.data);
        return;
      }
      if (target.dataset.barMethod) {
        state.barMethod = target.dataset.barMethod;
        document.querySelectorAll('[data-bar-method]').forEach((b) => {
          b.classList.remove('active-dp', 'active-act');
          if (b.dataset.barMethod === state.barMethod) b.classList.add(state.barMethod === 'dp' ? 'active-dp' : 'active-act');
        });
        renderFigures(state.data);
        return;
      }
      if (target.dataset.barMetric) {
        state.barMetric = target.dataset.barMetric;
        document.querySelectorAll('[data-bar-metric]').forEach((b) => b.classList.toggle('active', b.dataset.barMetric === state.barMetric));
        renderFigures(state.data);
        return;
      }
      if (target.dataset.selectTask) {
        state.selectedObjectId = target.dataset.selectTask;
        state.selectedDemoIdx = 0;
        renderTaskSelector(state.data);
        renderInspector(state.data);
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, '', `#task=${state.selectedObjectId}`);
        }
        return;
      }
      if (target.dataset.inspect) {
        state.selectedObjectId = target.dataset.inspect;
        state.selectedDemoIdx = 0;
        renderTaskSelector(state.data);
        renderInspector(state.data);
        const anchorId = target.dataset.focus === 'eval' ? 'inspectorEvalBox' : 'inspectorDatasetBox';
        const el = $(anchorId) || $('sec-inspector');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (target.dataset.demoIdx != null) {
        state.selectedDemoIdx = Number(target.dataset.demoIdx);
        renderInspector(state.data);
        return;
      }
      if (target.dataset.lampCond) {
        state.lampDpVideoCond = target.dataset.lampCond;
        renderInspector(state.data);
        return;
      }
      if (target.dataset.sha) {
        const full = target.dataset.sha;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(full).catch(() => {});
        }
        const orig = target.textContent;
        target.classList.add('copied');
        target.textContent = '已复制 ✓';
        setTimeout(() => {
          target.classList.remove('copied');
          target.textContent = orig;
        }, 1200);
      }
    });
  }

  function renderAbstract(data) {
    const el = $('paperAbstract');
    if (!el) return;
    const m10 = data.summary.matched10_vs_paper_table20;
    const dpSrD = (m10.our_dp_sr_mean - m10.paper_dp_sr_mean).toFixed(1);
    const dpSsrD = (m10.our_dp_ssr_mean - m10.paper_dp_ssr_mean).toFixed(1);
    const actSrD = (m10.our_act_sr_mean - m10.paper_act_sr_mean).toFixed(1);
    const actSsrD = (m10.our_act_ssr_mean - m10.paper_act_ssr_mean).toFixed(1);
    const lamp = data.objects.find((o) => o.id === 'alcohol_lamp');
    const lampStr = lamp ? `${fmtPct(lamp.dp.formal_sr, 1)} SR / ${fmtPct(lamp.dp.formal_ssr, 1)} SSR` : '74.0% SR / 74.0% SSR';
    el.innerHTML = `
      <strong>摘要（Abstract）.</strong>
      本报告按学术论文实验章节规范，完整呈现 <strong>SafeLab</strong> 基准中 <strong>PsiBot 双臂灵巧手取放（Pick-and-Place）</strong> 全部 ${data.summary.objects_count} 种化学器皿与两种主流视觉运动控制策略（<strong>Diffusion Policy</strong> 与 <strong>ACT</strong>，共 <strong>${data.summary.accepted_pairs} / ${data.summary.total_pairs}</strong> 组对象–方法对）的最终验收数据。截至 2026-11-30（以 R216 <code>alcohol_lamp</code> DP 正式验收 ${lampStr} 收官），全部 ${data.summary.total_pairs} 个模型均在冻结冷启动 <code>N1</code>、<code>seed=42 × 50</code>、<code>+2 cm</code>（±5 cm 均匀采样，64% 位于 ±3 cm 主采集区外）条件下达到或超越 SafeLab 论文 Table 20（及 3 种新增物体的用户批准对应 10 物体均值）SR 与空间安全成功率（SSR<sub>20</sub>，ΔP ≤ 20 mm）门槛。在 10 个与论文 Table 20 直接对应的物体上，DP 均值达 <strong>${fmtPct(m10.our_dp_sr_mean, 1)} SR / ${fmtPct(m10.our_dp_ssr_mean, 1)} SSR</strong>（较论文 +${dpSrD} / +${dpSsrD} pp），ACT 均值达 <strong>${fmtPct(m10.our_act_sr_mean, 1)} SR / ${fmtPct(m10.our_act_ssr_mean, 1)} SSR</strong>（较论文 +${actSrD} / +${actSsrD} pp）。全站数据均从已审计原始 JSON 收据与 SHA-256 绑定权重自动生成，未作任何插值或补齐。
    `;
  }

  function renderAll(data) {
    validateDataset(data);
    state.data = data;

    // Honor URL hash #task=<id>
    const m = (window.location.hash || '').match(/task=([a-z0-9_]+)/);
    if (m && data.objects.some((o) => o.id === m[1])) {
      state.selectedObjectId = m[1];
    }

    const genDate = (data.generated_utc || '').slice(0, 19).replace('T', ' ') + ' UTC';
    if ($('generatedUtc')) $('generatedUtc').textContent = genDate;

    renderAbstract(data);
    renderScopeAndKpis(data);
    renderDatasetTable(data);
    renderArchitectures(data);
    renderTrainingTable(data);
    renderFigures(data);
    renderEvalTable(data);
    renderTaskSelector(data);
    renderInspector(data);
    renderAllEvalGallery(data);

    if ($('authGate')) $('authGate').hidden = true;
    if ($('protectedReport')) $('protectedReport').hidden = false;
  }

  function clearSessionKey() {
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY_STORAGE);
    } catch (_) {}
  }

  async function saveSessionKey(aesKey) {
    try {
      const subtle = getSubtleCrypto();
      if (!subtle || typeof sessionStorage === 'undefined') return;
      const raw = await subtle.exportKey('raw', aesKey);
      sessionStorage.setItem(SESSION_KEY_STORAGE, bytesToB64(new Uint8Array(raw)));
    } catch (_) {}
  }

  async function tryRestoreFromSession(envelope) {
    try {
      const subtle = getSubtleCrypto();
      if (!subtle || typeof sessionStorage === 'undefined') return false;
      const stored = sessionStorage.getItem(SESSION_KEY_STORAGE);
      if (!stored) return false;
      const aesKey = await subtle.importKey('raw', b64ToBytes(stored), { name: 'AES-GCM' }, false, ['decrypt']);
      const data = await decryptEnvelopeWithKey(envelope, aesKey);
      renderAll(data);
      return true;
    } catch (_) {
      clearSessionKey();
      return false;
    }
  }

  function lockReport() {
    clearSessionKey();
    state.data = null;
    if ($('protectedReport')) $('protectedReport').hidden = true;
    if ($('authGate')) $('authGate').hidden = false;
    if ($('authPassword')) {
      $('authPassword').value = '';
      if (typeof $('authPassword').focus === 'function') $('authPassword').focus();
    }
    if ($('authError')) {
      $('authError').hidden = true;
      $('authError').textContent = '';
    }
  }

  async function init() {
    bindEvents();

    const toggleBtn = $('authToggleBtn');
    const pwdInput = $('authPassword');
    if (toggleBtn && pwdInput && typeof toggleBtn.addEventListener === 'function') {
      toggleBtn.addEventListener('click', () => {
        const show = pwdInput.type === 'password';
        pwdInput.type = show ? 'text' : 'password';
        toggleBtn.textContent = show ? '隐藏' : '显示';
      });
    }

    const lockBtn = $('lockReportBtn');
    if (lockBtn && typeof lockBtn.addEventListener === 'function') {
      lockBtn.addEventListener('click', lockReport);
    }

    const exportBtn = $('exportDecryptedBtn');
    if (exportBtn && typeof exportBtn.addEventListener === 'function') {
      exportBtn.addEventListener('click', () => {
        if (!state.data || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
        const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'pick_place_paper_26of26.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }

    let envelope = null;
    try {
      const res = await fetch(`${ENC_DATA_URL}?v=20261130p2`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      envelope = await res.json();
    } catch (err) {
      const authErr = $('authError');
      if (authErr) {
        authErr.hidden = false;
        authErr.textContent = `加密数据包加载失败：${err.message}，请刷新重试。`;
      }
      return;
    }

    // Auto-unlock within the same browser tab session if already verified
    if (await tryRestoreFromSession(envelope)) {
      return;
    }

    const form = $('authForm');
    if (form && typeof form.addEventListener === 'function') {
      form.addEventListener('submit', async (ev) => {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        const password = ($('authPassword') && $('authPassword').value) || '';
        const submitBtn = $('authSubmit');
        const authErr = $('authError');
        const card = $('authCard');
        if (authErr) {
          authErr.hidden = true;
          authErr.textContent = '';
        }
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = '正在验证并解密…';
        }
        try {
          const { data, aesKey } = await decryptPayload(envelope, password);
          await saveSessionKey(aesKey);
          renderAll(data);
        } catch (err) {
          if (authErr) {
            authErr.hidden = false;
            authErr.textContent = '密码错误或解密校验失败，请重新输入。';
          }
          if (card && card.classList) {
            card.classList.remove('shake');
            card.classList.add('shake');
          }
          if ($('authPassword') && typeof $('authPassword').select === 'function') {
            $('authPassword').select();
          }
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = '验证并解密报告';
          }
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
  }
})(typeof window !== 'undefined' ? window : globalThis);
