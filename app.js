// Arcane Summon Oracle — Gacha Expected Value & Probability Engine

const PRESETS = {
  custom: {
    name: 'Custom / Flat Rate',
    desc: 'Standard flat-rate probability (default 1%). Edit any parameter below.',
    baseRate: 1,
    softPity: 0,
    hardPity: 0,
    softStep: 0,
    rateUp: 100,
    spark: 0,
    radiance: false,
  },
  genshin: {
    name: 'Genshin Impact',
    desc: '0.6% base, soft pity at 74 (+6%/pull), hard pity 90, 50/50 + Capturing Radiance.',
    baseRate: 0.6,
    softPity: 74,
    hardPity: 90,
    softStep: 6.0,
    rateUp: 50,
    spark: 0,
    radiance: true,
  },
  hsr: {
    name: 'Honkai: Star Rail / ZZZ',
    desc: '0.6% base, soft pity at 74 (+6%/pull), hard pity 90, 50/50 with guarantee.',
    baseRate: 0.6,
    softPity: 74,
    hardPity: 90,
    softStep: 6.0,
    rateUp: 50,
    spark: 0,
    radiance: false,
  },
  wuwa: {
    name: 'Wuthering Waves',
    desc: '0.8% base, soft pity around 66 (+4~8%/pull), hard pity 80, 50/50 with guarantee.',
    baseRate: 0.8,
    softPity: 66,
    hardPity: 80,
    softStep: 6.5,
    rateUp: 50,
    spark: 0,
    radiance: false,
  },
  arknights: {
    name: 'Arknights',
    desc: '2.0% 6★ base, soft pity at 51 (+2%/pull), hard pity 99, 50% rate-up.',
    baseRate: 2.0,
    softPity: 51,
    hardPity: 99,
    softStep: 2.0,
    rateUp: 50,
    spark: 0,
    radiance: false,
  },
  spark: {
    name: 'Spark-Only Gacha',
    desc: '0.7% flat rate with a 200-pull Spark guarantee (e.g. Blue Archive / Uma Musume).',
    baseRate: 0.7,
    softPity: 0,
    hardPity: 0,
    softStep: 0,
    rateUp: 100,
    spark: 200,
    radiance: false,
    poolRule: 'pool_hits',
  },
  monsterstrike: {
    name: 'Monster Strike (Multi-Target Pool)',
    desc: '1.2% per featured 6★ in a shared pool (no pity). Add multiple targets and choose N hits, Any, or All.',
    baseRate: 1.2,
    softPity: 0,
    hardPity: 0,
    softStep: 0,
    rateUp: 100,
    spark: 0,
    radiance: false,
    poolRule: 'pool_hits',
  },
};

const STORAGE_KEY = 'arcane_summon_templates_v1';
const LUCK_STORAGE_KEY = 'arcane_luck_records_v1';

// State
let targets = [
  { id: 1, name: 'Target Character 1', copies: 1, rate: 1.0 },
];
let nextTargetId = 2;

// DOM Refs
const el = (id) => document.getElementById(id);
const gamePreset = el('gamePreset');
const poolRuleSelect = el('poolRuleSelect');
const poolHitsGroup = el('poolHitsGroup');
const poolHitsInput = el('poolHitsInput');
const presetDesc = el('presetDesc');
const pullsInput = el('pullsInput');
const baseRateInput = el('baseRateInput');
const currentPityInput = el('currentPityInput');
const softPityInput = el('softPityInput');
const hardPityInput = el('hardPityInput');
const softPityStepInput = el('softPityStepInput');
const rateUpChanceInput = el('rateUpChanceInput');
const sparkInput = el('sparkInput');
const hasGuaranteeInput = el('hasGuaranteeInput');
const capturingRadianceInput = el('capturingRadianceInput');
const targetsList = el('targetsList');
const btnAddTarget = el('btnAddTarget');
const btnCalculate = el('btnCalculate');
const btnSaveTemplate = el('btnSaveTemplate');
const btnOpenTemplates = el('btnOpenTemplates');
const btnCloseModal = el('btnCloseModal');
const templatesModal = el('templatesModal');
const templatesList = el('templatesList');
const templateCount = el('templateCount');
const tabOdds = el('tabOdds');
const tabLuck = el('tabLuck');
const oddsView = el('oddsView');
const luckView = el('luckView');
const luckPullsInput = el('luckPullsInput');
const luckHitsInput = el('luckHitsInput');
const luckCharactersList = el('luckCharactersList');
const btnCalculateLuck = el('btnCalculateLuck');
const btnSaveLuck = el('btnSaveLuck');
const luckRecordsList = el('luckRecordsList');

let luckCounts = {}; // { targetName: count }

// --- MATH ENGINE ---

/**
 * Exact PMF of pulls needed to get ONE 5★/SSR starting from `startPity`.
 * Returns array `pmf` where `pmf[t]` = P(first hit at pull t), t >= 1.
 */
function buildHitPMF(baseRatePct, softPity, hardPity, softStepPct, startPity = 0, maxCap = 1200) {
  const base = Math.max(0.0001, Math.min(1, baseRatePct / 100));
  const step = Math.max(0, softStepPct / 100);
  const limit = hardPity > 0 ? Math.max(1, hardPity - startPity) : maxCap;

  const pmf = new Float64Array(limit + 1);
  let survival = 1.0;

  for (let t = 1; t <= limit; t++) {
    const pity = startPity + t;
    let p = base;
    if (hardPity > 0 && pity >= hardPity) {
      p = 1.0;
    } else if (softPity > 0 && pity >= softPity) {
      p = Math.min(1.0, base + step * (pity - softPity + 1));
    }
    pmf[t] = survival * p;
    survival *= (1 - p);
    if (survival < 1e-12) break;
  }
  return pmf;
}

/** Convolve two discrete PMFs (truncated at maxLen, skipping zero tails) */
function convolve(a, b, maxLen) {
  let lenA = Math.min(a.length, maxLen + 1);
  while (lenA > 1 && a[lenA - 1] < 1e-12) lenA--;
  let lenB = Math.min(b.length, maxLen + 1);
  while (lenB > 1 && b[lenB - 1] < 1e-12) lenB--;

  const outLen = Math.min(maxLen + 1, lenA + lenB - 1);
  const res = new Float64Array(outLen);
  for (let i = 0; i < lenA; i++) {
    const ai = a[i];
    if (ai < 1e-12) continue;
    const jMax = Math.min(lenB - 1, outLen - 1 - i);
    for (let j = 0; j <= jMax; j++) {
      res[i + j] += ai * b[j];
    }
  }
  return res;
}

/** Weighted sum of two PMFs: w * a + (1 - w) * b */
function mixPMF(a, b, w) {
  const len = Math.max(a.length, b.length);
  const res = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    res[i] = w * (a[i] || 0) + (1 - w) * (b[i] || 0);
  }
  return res;
}

/**
 * Computes exact pull-cost PMF for obtaining `totalCopies` featured targets,
 * supporting pity, 50/50, guarantee, Capturing Radiance, and per-target custom rates.
 */
function calculateAll() {
  const pulls = Math.max(1, Math.min(5000, parseInt(pullsInput.value, 10) || 1));
  const baseRate = Math.max(0.01, Math.min(100, parseFloat(baseRateInput.value) || 1));
  const currentPity = Math.max(0, parseInt(currentPityInput.value, 10) || 0);
  const softPity = Math.max(0, parseInt(softPityInput.value, 10) || 0);
  const hardPity = Math.max(0, parseInt(hardPityInput.value, 10) || 0);
  const softStep = Math.max(0, parseFloat(softPityStepInput.value) || 0);
  const rateUp = Math.max(1, Math.min(100, parseFloat(rateUpChanceInput.value) || 100)) / 100;
  const spark = Math.max(0, parseInt(sparkInput.value, 10) || 0);
  const hasGuarantee = hasGuaranteeInput.checked;
  const useRadiance = capturingRadianceInput.checked;
  const poolRule = poolRuleSelect.value;

  const totalCopies = targets.reduce((acc, t) => acc + Math.max(1, t.copies), 0);

  // Max horizon for curve & quantile calculation (capped for fast response)
  const estMaxPerCopy = hardPity > 0 ? hardPity * 2 : Math.ceil(400 / Math.max(0.1, baseRate));
  const maxHorizon = Math.min(2500, Math.max(pulls + 50, totalCopies * estMaxPerCopy + 20));

  const isComplexPity = hardPity > 0 || softPity > 0 || rateUp < 1;

  // --- SHARED POOL / FLAT-RATE MODE ---
  if (!isComplexPity) {
    const rates = targets.map((t) => Math.max(0.0001, Math.min(1, t.rate / 100)));
    const pSum = Math.min(1, rates.reduce((a, b) => a + b, 0));

    let probAllAt;
    let evCopies = 0;

    if (poolRule === 'pool_any') {
      probAllAt = (n) => {
        if (spark > 0 && n >= spark) return 1.0;
        return 1 - Math.pow(1 - pSum, n);
      };
      evCopies = pulls * pSum + (spark > 0 ? Math.floor(pulls / spark) : 0);
    } else if (poolRule === 'pool_all') {
      const m = rates.length;
      probAllAt = (n) => {
        if (spark > 0 && Math.floor(n / spark) >= m) return 1.0;
        if (m <= 14) {
          let sum = 0;
          const totalSubsets = 1 << m;
          for (let mask = 0; mask < totalSubsets; mask++) {
            let subRate = 0;
            let bits = 0;
            for (let i = 0; i < m; i++) {
              if (mask & (1 << i)) {
                subRate += rates[i];
                bits++;
              }
            }
            const term = Math.pow(Math.max(0, 1 - subRate), n);
            sum += (bits % 2 === 0 ? 1 : -1) * term;
          }
          return Math.max(0, Math.min(1, sum));
        }
        return rates.reduce((acc, r) => acc * (1 - Math.pow(1 - r, n)), 1);
      };
      evCopies = rates.reduce((acc, r) => acc + (1 - Math.pow(1 - r, pulls)), 0);
    } else {
      // pool_hits: get N total hits from combined pool
      const wantedHits = Math.max(1, parseInt(poolHitsInput.value, 10) || 1);
      const singlePoolPMF = buildHitPMF(pSum * 100, 0, 0, 0, 0, maxHorizon);
      const hitDists = [];
      let d = new Float64Array([1]);
      for (let k = 0; k < wantedHits; k++) {
        d = convolve(d, singlePoolPMF, maxHorizon);
        hitDists.push(d);
      }
      probAllAt = (n) => {
        const free = spark > 0 ? Math.floor(n / spark) : 0;
        const needed = wantedHits - free;
        if (needed <= 0) return 1.0;
        const td = hitDists[needed - 1];
        let s = 0;
        const lim = Math.min(n, td.length - 1);
        for (let i = 0; i <= lim; i++) s += td[i];
        return Math.min(1, s);
      };
      evCopies = pulls * pSum + (spark > 0 ? Math.floor(pulls / spark) : 0);
    }

    const successPct = probAllAt(pulls) * 100;
    let evPulls = 0, prevCum = 0, q50 = null, q80 = null, q95 = null;
    for (let n = 1; n <= maxHorizon; n++) {
      const cum = probAllAt(n);
      evPulls += n * Math.max(0, cum - prevCum);
      if (q50 === null && cum >= 0.5) q50 = n;
      if (q80 === null && cum >= 0.8) q80 = n;
      if (q95 === null && cum >= 0.95) q95 = n;
      prevCum = cum;
      if (cum >= 0.999999) break;
    }

    setKpiPct('resSuccessPct', successPct);
    el('resSuccessSub').textContent =
      poolRule === 'pool_any' ? `at least 1 of ${targets.length} in ${pulls} pulls` :
      poolRule === 'pool_all' ? `all ${targets.length} distinct in ${pulls} pulls` :
      `${Math.max(1, parseInt(poolHitsInput.value, 10) || 1)} pool hits in ${pulls} pulls`;
    el('resEvCopies').textContent = evCopies.toFixed(2);
    el('resEvSub').textContent = poolRule === 'pool_all' ? `distinct targets expected` : `expected pool hits`;
    const evText = prevCum > 0.95 ? `${Math.round(evPulls)}` : `~${Math.round(evPulls)}+`;
    el('resEvPulls').textContent = evText;
    updateMobileSummary(successPct, pulls, evText);
    el('m50').textContent = q50 ? `${q50} pulls` : '—';
    el('m80').textContent = q80 ? `${q80} pulls` : '—';
    el('m95').textContent = q95 ? `${q95} pulls` : '—';
    el('m100').textContent = spark > 0 ? `${spark * (poolRule === 'pool_any' ? 1 : (poolRule === 'pool_hits' ? Math.max(1, parseInt(poolHitsInput.value, 10) || 1) : totalCopies))} pulls` : 'No Cap';

    const breakdownEl = el('targetBreakdown');
    breakdownEl.innerHTML = '';
    targets.forEach((tgt) => {
      const r = Math.max(0.0001, Math.min(1, tgt.rate / 100));
      const pOne = (1 - Math.pow(1 - r, pulls)) * 100;
      const row = document.createElement('div');
      row.className = 'breakdown-item';
      row.innerHTML = `<span><strong>${escapeHtml(tgt.name)}</strong> (${tgt.rate}% each)</span><span class="breakdown-pct">${formatPct(pOne)} (≥1)</span>`;
      breakdownEl.appendChild(row);
    });

    drawChart(probAllAt, pulls, q95 || pulls * 1.5);
    calculateLuck();
    return;
  }

  // --- PITY / 50-50 MODE (Genshin, HSR, WuWa, Arknights, etc.) ---
  const wantedPityHits = poolRule === 'pool_any' ? 1 : Math.max(1, parseInt(poolHitsInput.value, 10) || 1);
  const allCopyDists = [];
  {
    let d = new Float64Array([1]);
    let g = hasGuarantee;
    let ls = 0;
    for (let c = 0; c < wantedPityHits; c++) {
      const ps = c === 0 ? Math.min(currentPity, Math.max(0, hardPity - 1)) : 0;
      const fh = buildHitPMF(baseRate, softPity, hardPity, softStep, ps, maxHorizon);
      const nh = ps === 0 ? fh : buildHitPMF(baseRate, softPity, hardPity, softStep, 0, maxHorizon);
      let sp;
      if (rateUp >= 0.9999 || g) {
        sp = fh;
        g = false;
      } else {
        let wp = rateUp;
        if (useRadiance) {
          if (ls === 1) wp = Math.min(1, rateUp + 0.05);
          else if (ls >= 2) wp = 1.0;
        }
        sp = mixPMF(fh, convolve(fh, nh, maxHorizon), wp);
        ls = wp < 1 ? Math.min(2, ls + 1) : 0;
      }
      d = convolve(d, sp, maxHorizon);
      allCopyDists.push(d);
    }
  }

  const probAllAt = (n) => {
    const free = spark > 0 ? Math.floor(n / spark) : 0;
    const needed = wantedPityHits - free;
    if (needed <= 0) return 1.0;
    const targetDist = allCopyDists[needed - 1];
    let sum = 0;
    const lim = Math.min(n, targetDist.length - 1);
    for (let i = 0; i <= lim; i++) sum += targetDist[i];
    return Math.min(1, sum);
  };

  const successPct = probAllAt(pulls) * 100;

  let evNatural = 0;
  for (let k = 0; k < allCopyDists.length; k++) {
    const d = allCopyDists[k];
    let pAtLeastK = 0;
    const lim = Math.min(pulls, d.length - 1);
    for (let i = 0; i <= lim; i++) pAtLeastK += d[i];
    evNatural += Math.min(1, pAtLeastK);
  }
  const sparkBonus = spark > 0 ? Math.floor(pulls / spark) : 0;
  const evCopies = Math.min(wantedPityHits, evNatural + sparkBonus);

  let evPulls = 0;
  let prevCum = 0;
  let q50 = null, q80 = null, q95 = null;
  for (let n = 1; n <= maxHorizon; n++) {
    const cum = probAllAt(n);
    const pExact = Math.max(0, cum - prevCum);
    evPulls += n * pExact;
    if (q50 === null && cum >= 0.5) q50 = n;
    if (q80 === null && cum >= 0.8) q80 = n;
    if (q95 === null && cum >= 0.95) q95 = n;
    prevCum = cum;
    if (cum >= 0.999999) break;
  }

  let worstCase = '∞';
  if (spark > 0) {
    worstCase = `${spark * wantedPityHits}`;
  } else if (hardPity > 0) {
    const mult = rateUp >= 0.9999 ? 1 : 2;
    const firstWorst = hasGuarantee ? (hardPity - Math.min(currentPity, hardPity - 1)) : (hardPity * mult - Math.min(currentPity, hardPity - 1));
    worstCase = `${firstWorst + Math.max(0, wantedPityHits - 1) * hardPity * mult}`;
  }

  // Update UI
  setKpiPct('resSuccessPct', successPct);
  el('resSuccessSub').textContent = `in ${pulls} pull${pulls === 1 ? '' : 's'} (${wantedPityHits} hit${wantedPityHits === 1 ? '' : 's'})`;
  el('resEvCopies').textContent = evCopies.toFixed(2);
  el('resEvSub').textContent = `out of ${wantedPityHits} wanted`;
  const evText = prevCum > 0.95 ? `${Math.round(evPulls)}` : `~${Math.round(evPulls)}+`;
  el('resEvPulls').textContent = evText;
  updateMobileSummary(successPct, pulls, evText);

  el('m50').textContent = q50 ? `${q50} pulls` : '—';
  el('m80').textContent = q80 ? `${q80} pulls` : '—';
  el('m95').textContent = q95 ? `${q95} pulls` : '—';
  el('m100').textContent = worstCase === '∞' ? 'No Cap' : `${worstCase} pulls`;

  // Target-by-Target Breakdown (1..wantedPityHits milestones)
  const breakdownEl = el('targetBreakdown');
  breakdownEl.innerHTML = '';
  for (let h = 1; h <= wantedPityHits; h++) {
    const free = spark > 0 ? Math.floor(pulls / spark) : 0;
    const needed = h - free;
    let pct = 100;
    if (needed > 0) {
      const d = allCopyDists[needed - 1];
      let s = 0;
      const lim = Math.min(pulls, d.length - 1);
      for (let i = 0; i <= lim; i++) s += d[i];
      pct = Math.min(100, s * 100);
    }
    const row = document.createElement('div');
    row.className = 'breakdown-item';
    row.innerHTML = `
      <span><strong>Hit #${h}</strong></span>
      <span class="breakdown-pct">${formatPct(pct)}</span>
    `;
    breakdownEl.appendChild(row);
  }

  // Draw Chart
  drawChart(probAllAt, pulls, q95 || pulls * 1.5);
  calculateLuck();
}

function calculateLuck() {
  const n = Math.max(1, Math.min(5000, parseInt(luckPullsInput.value, 10) || 1));
  const k = Math.max(0, Math.min(100, parseInt(luckHitsInput.value, 10) || 0));

  const baseRate = Math.max(0.01, Math.min(100, parseFloat(baseRateInput.value) || 1));
  const currentPity = Math.max(0, parseInt(currentPityInput.value, 10) || 0);
  const softPity = Math.max(0, parseInt(softPityInput.value, 10) || 0);
  const hardPity = Math.max(0, parseInt(hardPityInput.value, 10) || 0);
  const softStep = Math.max(0, parseFloat(softPityStepInput.value) || 0);
  const rateUp = Math.max(1, Math.min(100, parseFloat(rateUpChanceInput.value) || 100)) / 100;
  const spark = Math.max(0, parseInt(sparkInput.value, 10) || 0);
  const hasGuarantee = hasGuaranteeInput.checked;
  const useRadiance = capturingRadianceInput.checked;
  const poolRule = poolRuleSelect.value;

  const isComplexPity = hardPity > 0 || softPity > 0 || rateUp < 1;
  const maxCheck = Math.max(k + 1, 1);

  let pAtLeastK = 0;
  let pExactK = 0;
  let expectedHits = 0;

  if (!isComplexPity) {
    const pRaw = poolRule !== 'sequential'
      ? Math.min(1, targets.reduce((s, t) => s + Math.max(0.01, t.rate), 0) / 100)
      : Math.min(1, baseRate / 100);
    const sparkFree = spark > 0 ? Math.floor(n / spark) : 0;
    const neededNat = Math.max(0, k - sparkFree);

    // Exact Binomial PMF via DP
    let binom = new Float64Array(n + 1);
    binom[0] = 1;
    for (let i = 1; i <= n; i++) {
      for (let j = i; j >= 1; j--) {
        binom[j] = binom[j] * (1 - pRaw) + binom[j - 1] * pRaw;
      }
      binom[0] *= (1 - pRaw);
    }
    for (let j = neededNat; j <= n; j++) pAtLeastK += binom[j];
    pExactK = neededNat <= n ? binom[neededNat] : 0;
    expectedHits = n * pRaw + sparkFree;
  } else {
    // Exact pity DP for k and k+1 copies
    const sparkFree = spark > 0 ? Math.floor(n / spark) : 0;
    const neededNat = Math.max(0, k - sparkFree);
    const maxK = Math.max(neededNat + 1, Math.min(12, Math.ceil(n / 40) + 2));
    const copyCumProbs = [1];
    let d = new Float64Array([1]);
    let g = hasGuarantee;
    let ls = 0;

    for (let c = 0; c < maxK; c++) {
      const ps = c === 0 ? Math.min(currentPity, Math.max(0, hardPity - 1)) : 0;
      const fh = buildHitPMF(baseRate, softPity, hardPity, softStep, ps, n + 5);
      const nh = ps === 0 ? fh : buildHitPMF(baseRate, softPity, hardPity, softStep, 0, n + 5);
      let sp;
      if (rateUp >= 0.9999 || g) {
        sp = fh;
        g = false;
      } else {
        let wp = rateUp;
        if (useRadiance) {
          if (ls === 1) wp = Math.min(1, rateUp + 0.05);
          else if (ls >= 2) wp = 1.0;
        }
        sp = mixPMF(fh, convolve(fh, nh, n + 5), wp);
        ls = wp < 1 ? Math.min(2, ls + 1) : 0;
      }
      d = convolve(d, sp, n + 5);
      let s = 0;
      const lim = Math.min(n, d.length - 1);
      for (let i = 0; i <= lim; i++) s += d[i];
      copyCumProbs.push(Math.min(1, s));
      if (c + 1 > neededNat + 1 && s < 1e-6) break;
    }

    pAtLeastK = neededNat < copyCumProbs.length ? copyCumProbs[neededNat] : 0;
    const pAtLeastNext = (neededNat + 1) < copyCumProbs.length ? copyCumProbs[neededNat + 1] : 0;
    pExactK = Math.max(0, pAtLeastK - pAtLeastNext);
    for (let c = 1; c < copyCumProbs.length; c++) expectedHits += copyCumProbs[c];
    expectedHits += sparkFree;
  }

  const pct = pAtLeastK * 100;
  let rank = 'Average';
  let verdict = '';
  if (k === 0) {
    const zeroPct = pExactK * 100;
    if (zeroPct < 10) {
      rank = '💀 Cursed';
      verdict = `Ouch! Only a ${zeroPct.toFixed(2)}% chance of getting 0 targets in ${n} pulls (expected ~${expectedHits.toFixed(2)}). Pure salt.`;
    } else if (zeroPct < 35) {
      rank = '🧂 Salty';
      verdict = `Unlucky — there was a ${(100 - zeroPct).toFixed(1)}% chance to get at least 1 target in ${n} pulls.`;
    } else {
      rank = '😐 Normal';
      verdict = `Getting 0 targets in ${n} pulls happens ${zeroPct.toFixed(1)}% of the time. Keep saving!`;
    }
  } else if (pct <= 1) {
    rank = '🌟 Mythic';
    verdict = `Blessed by RNGesus! You are in the top ${pct.toFixed(2)}% luckiest summoners for ${n} pulls.`;
  } else if (pct <= 10) {
    rank = '🔥 Legendary';
    verdict = `S-Rank luck! Only ${pct.toFixed(2)}% of players get ${k}+ targets in ${n} pulls.`;
  } else if (pct <= 35) {
    rank = '✨ Rare';
    verdict = `Above average! You beat ${(100 - pct).toFixed(1)}% of outcomes (expected ~${expectedHits.toFixed(2)}).`;
  } else if (pct <= 70) {
    rank = '⚖️ Average';
    verdict = `Right around expected value (~${expectedHits.toFixed(2)} hits in ${n} pulls).`;
  } else {
    rank = '🧂 Below Avg';
    verdict = `A bit rough compared to the average of ${expectedHits.toFixed(2)} hits, but you still made it!`;
  }

  el('luckRankText').textContent = rank;
  el('luckPercentileSub').textContent = k > 0 ? `Top ${formatPct(pct)}` : `0 hits (${formatPct(pExactK * 100)})`;
  setKpiPct('luckAtLeastPct', pct);
  el('luckExpectedHits').textContent = expectedHits.toFixed(2);
  el('luckExactPctSub').textContent = `exact ${k}: ${formatPct(pExactK * 100)}`;
  el('luckVerdictBox').textContent = verdict;
}

// --- LUCK RECORDS (localStorage) ---

function loadLuckRecords() {
  try {
    return JSON.parse(localStorage.getItem(LUCK_STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveLuckRecords(list) {
  localStorage.setItem(LUCK_STORAGE_KEY, JSON.stringify(list));
}

function renderLuckCharacters() {
  luckCharactersList.innerHTML = '';
  let total = 0;
  targets.forEach((t, idx) => {
    const key = t.name || `Target ${idx + 1}`;
    if (luckCounts[key] === undefined) {
      luckCounts[key] = idx === 0 ? 1 : 0;
    }
    const count = Math.max(0, parseInt(luckCounts[key], 10) || 0);
    total += count;

    const row = document.createElement('div');
    row.className = 'breakdown-item';
    row.innerHTML = `
      <span><strong>${escapeHtml(key)}</strong></span>
      <div style="display:flex;align-items:center;gap:6px;">
        <span class="field-hint">Got:</span>
        <button type="button" class="mobile-stepper-btn luck-step" data-delta="-1" aria-label="Decrease count">−</button>
        <input type="number" inputmode="numeric" class="rpg-input luck-char-count" data-name="${escapeHtml(key)}" min="0" max="100" value="${count}" style="width:68px;padding:6px 8px;text-align:center;" />
        <button type="button" class="mobile-stepper-btn luck-step" data-delta="1" aria-label="Increase count">+</button>
      </div>
    `;
    luckCharactersList.appendChild(row);
  });
  luckHitsInput.value = total;

  luckCharactersList.querySelectorAll('.luck-char-count').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      luckCounts[e.target.dataset.name] = Math.max(0, parseInt(e.target.value, 10) || 0);
      luckHitsInput.value = targets.reduce((s, t, i) => s + (luckCounts[t.name || `Target ${i + 1}`] || 0), 0);
      calculateLuck();
    });
  });

  luckCharactersList.querySelectorAll('.luck-step').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const inp = e.currentTarget.parentElement.querySelector('.luck-char-count');
      if (!inp) return;
      const next = Math.max(0, Math.min(100, (parseInt(inp.value, 10) || 0) + Number(e.currentTarget.dataset.delta)));
      inp.value = next;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

function renderLuckRecords() {
  const list = loadLuckRecords();
  luckRecordsList.innerHTML = '';
  if (list.length === 0) {
    luckRecordsList.innerHTML = '<p class="field-hint">No saved luck records yet. Click "Save Luck Record" to log your summons.</p>';
    return;
  }
  list.forEach((rec, idx) => {
    const charSummary = Array.isArray(rec.characters) && rec.characters.length > 0
      ? rec.characters.map((c) => `${escapeHtml(c.name)} ×${c.count}`).join(', ')
      : `${rec.hits} hit(s)`;
    const item = document.createElement('div');
    item.className = 'template-item';
    item.innerHTML = `
      <div class="template-meta">
        <h4>${escapeHtml(rec.label)} — ${escapeHtml(rec.rank)}</h4>
        <p>${escapeHtml(rec.game)} • ${rec.pulls} pulls → ${charSummary} • ${escapeHtml(rec.pctText)} • ${escapeHtml(rec.date)}</p>
      </div>
      <div class="template-actions">
        <button type="button" class="rpg-btn rpg-btn-emerald luck-load" data-idx="${idx}">Load</button>
        <button type="button" class="rpg-btn rpg-btn-danger luck-del" data-idx="${idx}">Delete</button>
      </div>
    `;
    luckRecordsList.appendChild(item);
  });

  luckRecordsList.querySelectorAll('.luck-load').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const rec = loadLuckRecords()[Number(e.target.dataset.idx)];
      if (!rec) return;
      luckPullsInput.value = rec.pulls;
      if (Array.isArray(rec.characters)) {
        rec.characters.forEach((c) => { luckCounts[c.name] = c.count; });
      }
      renderLuckCharacters();
      calculateLuck();
    });
  });

  luckRecordsList.querySelectorAll('.luck-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const list = loadLuckRecords();
      list.splice(Number(e.target.dataset.idx), 1);
      saveLuckRecords(list);
      renderLuckRecords();
    });
  });
}

function drawChart(probAtFn, userPulls, suggestedMax) {
  const canvas = el('probChart');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const maxX = Math.max(userPulls * 1.25, suggestedMax, 20);
  const pad = { top: 18, right: 20, bottom: 30, left: 44 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  // Grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
  ctx.lineWidth = 1;
  ctx.font = '11px Inter, sans-serif';
  ctx.fillStyle = '#94a3b8';

  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(`${100 - i * 25}%`, 6, y + 4);
  }

  // Curve
  ctx.beginPath();
  const steps = 80;
  for (let s = 0; s <= steps; s++) {
    const n = Math.round((s / steps) * maxX);
    const p = probAtFn(n);
    const x = pad.left + (n / maxX) * plotW;
    const y = pad.top + (1 - p) * plotH;
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Fill under curve
  ctx.lineTo(pad.left + plotW, pad.top + plotH);
  ctx.lineTo(pad.left, pad.top + plotH);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, 'rgba(52, 211, 153, 0.28)');
  grad.addColorStop(1, 'rgba(52, 211, 153, 0.0)');
  ctx.fillStyle = grad;
  ctx.fill();

  // User Pulls Marker
  const ux = pad.left + (Math.min(userPulls, maxX) / maxX) * plotW;
  const up = probAtFn(userPulls);
  const uy = pad.top + (1 - up) * plotH;

  ctx.strokeStyle = '#ffd978';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(ux, pad.top);
  ctx.lineTo(ux, pad.top + plotH);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#ffd978';
  ctx.beginPath();
  ctx.arc(ux, uy, 5, 0, Math.PI * 2);
  ctx.fill();

  // X-axis labels
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('0', pad.left, h - 8);
  ctx.fillText(`${Math.round(maxX / 2)}`, pad.left + plotW / 2 - 10, h - 8);
  ctx.fillText(`${Math.round(maxX)} pulls`, w - pad.right - 52, h - 8);
}

// --- UI RENDERING & EVENTS ---

let calcTimer = null;
function scheduleCalc() {
  clearTimeout(calcTimer);
  calcTimer = setTimeout(calculateAll, 250);
}

function renderTargets() {
  targetsList.innerHTML = '';
  const mobBadge = el('mobTargetBadge');
  if (mobBadge) mobBadge.textContent = targets.length;
  const isComplex = parseInt(hardPityInput.value, 10) > 0 || parseInt(softPityInput.value, 10) > 0 || parseFloat(rateUpChanceInput.value) < 100;

  targets.forEach((tgt, idx) => {
    const card = document.createElement('div');
    card.className = 'target-card';
    card.innerHTML = `
      <div>
        <span class="mini-label">Character Name</span>
        <input type="text" class="rpg-input tgt-name" data-id="${tgt.id}" value="${escapeHtml(tgt.name)}" />
      </div>
      <div>
        <span class="mini-label">Copies</span>
        <div class="num-stepper">
          <button type="button" class="mobile-stepper-btn tgt-copies-step" data-delta="-1" aria-label="Decrease copies">−</button>
          <input type="number" inputmode="numeric" class="rpg-input tgt-copies" data-id="${tgt.id}" min="1" max="20" value="${tgt.copies}" />
          <button type="button" class="mobile-stepper-btn tgt-copies-step" data-delta="1" aria-label="Increase copies">+</button>
        </div>
      </div>
      <div>
        <span class="mini-label">Rate (%)</span>
        <input type="number" inputmode="decimal" class="rpg-input tgt-rate" data-id="${tgt.id}" min="0.01" max="100" step="0.01" value="${tgt.rate}" ${isComplex ? 'disabled title="Controlled by game banner rate"' : ''} />
      </div>
      <button type="button" class="rpg-btn rpg-btn-danger tgt-remove" data-id="${tgt.id}" ${targets.length === 1 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>✕</button>
    `;
    targetsList.appendChild(card);
  });

  // Bind target inputs
  targetsList.querySelectorAll('.tgt-name').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      const t = targets.find((x) => x.id === Number(e.target.dataset.id));
      if (t) { t.name = e.target.value; scheduleCalc(); }
    });
  });
  targetsList.querySelectorAll('.tgt-copies').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      const t = targets.find((x) => x.id === Number(e.target.dataset.id));
      if (t) { t.copies = Math.max(1, parseInt(e.target.value, 10) || 1); scheduleCalc(); }
    });
  });
  targetsList.querySelectorAll('.tgt-copies-step').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const inp = e.currentTarget.parentElement.querySelector('.tgt-copies');
      if (!inp) return;
      const next = Math.max(1, Math.min(20, (parseInt(inp.value, 10) || 1) + Number(e.currentTarget.dataset.delta)));
      inp.value = next;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  targetsList.querySelectorAll('.tgt-rate').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      const t = targets.find((x) => x.id === Number(e.target.dataset.id));
      if (t) {
        t.rate = Math.max(0.01, parseFloat(e.target.value) || 1);
        if (targets.indexOf(t) === 0) baseRateInput.value = t.rate;
        scheduleCalc();
      }
    });
  });
  targetsList.querySelectorAll('.tgt-remove').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (targets.length <= 1) return;
      const id = Number(e.target.dataset.id);
      targets = targets.filter((x) => x.id !== id);
      renderTargets();
      calculateAll();
    });
  });
}

function syncPoolHitsVisibility() {
  poolHitsGroup.classList.toggle('hidden', poolRuleSelect.value !== 'pool_hits');
}

function applyPreset(key) {
  const p = PRESETS[key];
  if (!p) return;
  presetDesc.textContent = p.desc;
  baseRateInput.value = p.baseRate;
  softPityInput.value = p.softPity;
  hardPityInput.value = p.hardPity;
  softPityStepInput.value = p.softStep;
  rateUpChanceInput.value = p.rateUp;
  sparkInput.value = p.spark;
  capturingRadianceInput.checked = p.radiance;
  poolRuleSelect.value = p.poolRule || 'pool_hits';
  syncPoolHitsVisibility();
  targets.forEach((t) => { t.rate = p.baseRate; });
  renderTargets();
  calculateAll();
}

// --- TEMPLATES (localStorage) ---

function loadTemplates() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveTemplates(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  templateCount.textContent = list.length;
}

function renderTemplatesModal() {
  const list = loadTemplates();
  templateCount.textContent = list.length;
  templatesList.innerHTML = '';

  if (list.length === 0) {
    templatesList.innerHTML = '<p class="field-hint">No saved templates yet. Configure your calculation and click "Save as Template".</p>';
    return;
  }

  list.forEach((tpl, idx) => {
    const item = document.createElement('div');
    item.className = 'template-item';
    item.innerHTML = `
      <div class="template-meta">
        <h4>${escapeHtml(tpl.name)}</h4>
        <p>${escapeHtml(PRESETS[tpl.preset]?.name || 'Custom')} • ${tpl.pulls} pulls • ${tpl.targets.length} target(s)</p>
      </div>
      <div class="template-actions">
        <button type="button" class="rpg-btn rpg-btn-emerald tpl-load" data-idx="${idx}">Load</button>
        <button type="button" class="rpg-btn rpg-btn-danger tpl-del" data-idx="${idx}">Delete</button>
      </div>
    `;
    templatesList.appendChild(item);
  });

  templatesList.querySelectorAll('.tpl-load').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const tpl = loadTemplates()[Number(e.target.dataset.idx)];
      if (!tpl) return;
      gamePreset.value = tpl.preset || 'custom';
      presetDesc.textContent = PRESETS[gamePreset.value]?.desc || '';
      pullsInput.value = tpl.pulls;
      baseRateInput.value = tpl.baseRate;
      currentPityInput.value = tpl.currentPity;
      softPityInput.value = tpl.softPity;
      hardPityInput.value = tpl.hardPity;
      softPityStepInput.value = tpl.softStep;
      rateUpChanceInput.value = tpl.rateUp;
      sparkInput.value = tpl.spark;
      hasGuaranteeInput.checked = !!tpl.hasGuarantee;
      capturingRadianceInput.checked = !!tpl.useRadiance;
      poolRuleSelect.value = (tpl.poolRule && tpl.poolRule !== 'sequential') ? tpl.poolRule : 'pool_hits';
      if (tpl.poolHits) poolHitsInput.value = tpl.poolHits;
      syncPoolHitsVisibility();
      targets = tpl.targets.map((t, i) => ({ ...t, id: i + 1 }));
      nextTargetId = targets.length + 1;
      renderTargets();
      calculateAll();
      templatesModal.classList.add('hidden');
    });
  });

  templatesList.querySelectorAll('.tpl-del').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const list = loadTemplates();
      list.splice(Number(e.target.dataset.idx), 1);
      saveTemplates(list);
      renderTemplatesModal();
    });
  });
}

function formatPct(pct) {
  if (pct <= 0) return '0.000000%';
  if (pct >= 100) return '100.00%';
  return `${pct.toFixed(6)}%`;
}

function setKpiPct(elementId, pct) {
  const node = el(elementId);
  const text = formatPct(pct);
  node.textContent = text;
  node.classList.toggle('kpi-value-sm', text.length >= 9);
}

function updateMobileSummary(successPct) {
  const oddsBadge = el('mobOddsBadge');
  if (oddsBadge) {
    oddsBadge.textContent = successPct >= 100 ? '100%' : `${successPct.toFixed(0)}%`;
  }
}

function setMobileTab(tab) {
  document.body.dataset.mobileTab = tab;
  document.querySelectorAll('.mob-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  if (tab === 'odds') {
    tabOdds.click();
  } else if (tab === 'luck') {
    tabLuck.click();
  }
  if (window.matchMedia('(max-width: 960px)').matches) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// Event Listeners
gamePreset.addEventListener('change', (e) => applyPreset(e.target.value));
poolRuleSelect.addEventListener('change', () => { syncPoolHitsVisibility(); renderTargets(); calculateAll(); });
poolHitsInput.addEventListener('input', scheduleCalc);
btnCalculate.addEventListener('click', calculateAll);
btnCalculateLuck.addEventListener('click', calculateLuck);

tabOdds.addEventListener('click', () => {
  tabOdds.classList.add('active');
  tabLuck.classList.remove('active');
  oddsView.classList.remove('hidden');
  luckView.classList.add('hidden');
});

tabLuck.addEventListener('click', () => {
  tabLuck.classList.add('active');
  tabOdds.classList.remove('active');
  luckView.classList.remove('hidden');
  oddsView.classList.add('hidden');
  renderLuckCharacters();
  calculateLuck();
});

luckPullsInput.addEventListener('input', calculateLuck);

luckHitsInput.addEventListener('input', () => {
  const targetTotal = Math.max(0, Math.min(100, parseInt(luckHitsInput.value, 10) || 0));
  const keys = targets.map((t, i) => t.name || `Target ${i + 1}`);
  const currentTotal = keys.reduce((s, k) => s + Math.max(0, parseInt(luckCounts[k], 10) || 0), 0);

  if (targetTotal === 0) {
    keys.forEach((k) => { luckCounts[k] = 0; });
  } else if (targetTotal > currentTotal && keys.length > 0) {
    luckCounts[keys[0]] = Math.max(0, parseInt(luckCounts[keys[0]], 10) || 0) + (targetTotal - currentTotal);
  } else if (targetTotal < currentTotal) {
    let rem = currentTotal - targetTotal;
    for (let i = keys.length - 1; i >= 0 && rem > 0; i--) {
      const cur = Math.max(0, parseInt(luckCounts[keys[i]], 10) || 0);
      const take = Math.min(cur, rem);
      luckCounts[keys[i]] = cur - take;
      rem -= take;
    }
  }

  luckCharactersList.querySelectorAll('.luck-char-count').forEach((inp) => {
    const k = inp.dataset.name;
    if (k !== undefined) inp.value = Math.max(0, parseInt(luckCounts[k], 10) || 0);
  });
  calculateLuck();
});

btnSaveLuck.addEventListener('click', () => {
  const gameName = PRESETS[gamePreset.value]?.name || 'Custom';
  const pulls = parseInt(luckPullsInput.value, 10) || 0;
  const characters = targets.map((t, i) => {
    const name = t.name || `Target ${i + 1}`;
    return { name, count: Math.max(0, parseInt(luckCounts[name], 10) || 0) };
  });
  const hits = characters.reduce((s, c) => s + c.count, 0);
  const label = prompt('Name this Luck Record (e.g. Banner / Session):', `${gameName} (${hits} in ${pulls})`);
  if (!label || !label.trim()) return;
  const list = loadLuckRecords();
  list.unshift({
    label: label.trim(),
    game: gameName,
    pulls,
    hits,
    characters,
    rank: el('luckRankText').textContent,
    pctText: el('luckPercentileSub').textContent,
    date: new Date().toLocaleDateString(),
  });
  saveLuckRecords(list);
  renderLuckRecords();
});

[
  pullsInput, baseRateInput, currentPityInput, softPityInput,
  hardPityInput, softPityStepInput, rateUpChanceInput, sparkInput,
].forEach((inp) => {
  inp.addEventListener('input', () => {
    if (inp === baseRateInput && targets[0]) {
      targets[0].rate = parseFloat(baseRateInput.value) || 1;
    }
    if (inp === softPityInput || inp === hardPityInput || inp === rateUpChanceInput) {
      renderTargets();
    }
    scheduleCalc();
  });
});

[hasGuaranteeInput, capturingRadianceInput].forEach((chk) => {
  chk.addEventListener('change', calculateAll);
});

document.querySelectorAll('.pill-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    pullsInput.value = btn.dataset.pulls;
    calculateAll();
  });
});

btnAddTarget.addEventListener('click', () => {
  const rate = parseFloat(baseRateInput.value) || 1;
  targets.push({ id: nextTargetId++, name: `Target Character ${nextTargetId - 1}`, copies: 1, rate });
  renderTargets();
  calculateAll();
});

btnSaveTemplate.addEventListener('click', () => {
  const defaultName = `${PRESETS[gamePreset.value]?.name || 'Custom'} (${pullsInput.value} pulls)`;
  const name = prompt('Enter a name for this Summon Template:', defaultName);
  if (!name || !name.trim()) return;
  const list = loadTemplates();
  list.unshift({
    name: name.trim(),
    preset: gamePreset.value,
    pulls: parseInt(pullsInput.value, 10) || 90,
    baseRate: parseFloat(baseRateInput.value) || 1,
    currentPity: parseInt(currentPityInput.value, 10) || 0,
    softPity: parseInt(softPityInput.value, 10) || 0,
    hardPity: parseInt(hardPityInput.value, 10) || 0,
    softStep: parseFloat(softPityStepInput.value) || 0,
    rateUp: parseFloat(rateUpChanceInput.value) || 100,
    spark: parseInt(sparkInput.value, 10) || 0,
    hasGuarantee: hasGuaranteeInput.checked,
    useRadiance: capturingRadianceInput.checked,
    poolRule: poolRuleSelect.value,
    poolHits: parseInt(poolHitsInput.value, 10) || 2,
    targets: targets.map((t) => ({ name: t.name, copies: t.copies, rate: t.rate })),
  });
  saveTemplates(list);
  renderTemplatesModal();
});

btnOpenTemplates.addEventListener('click', () => {
  renderTemplatesModal();
  templatesModal.classList.remove('hidden');
});

btnCloseModal.addEventListener('click', () => templatesModal.classList.add('hidden'));
templatesModal.addEventListener('click', (e) => {
  if (e.target === templatesModal) templatesModal.classList.add('hidden');
});

// Mobile Navigation & Steppers
document.querySelectorAll('.mob-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setMobileTab(btn.dataset.tab));
});

document.querySelectorAll('.mobile-stepper-btn[data-step-target]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const inp = el(btn.dataset.stepTarget);
    if (!inp) return;
    const min = inp.min !== '' ? Number(inp.min) : -Infinity;
    const max = inp.max !== '' ? Number(inp.max) : Infinity;
    const cur = parseInt(inp.value, 10) || 0;
    const next = Math.max(min, Math.min(max, cur + Number(btn.dataset.step)));
    inp.value = next;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

// Init
if (window.matchMedia('(max-width: 960px)').matches) {
  const adv = el('advancedMechanics');
  if (adv) adv.removeAttribute('open');
  setMobileTab('setup');
}
applyPreset('custom');
templateCount.textContent = loadTemplates().length;
renderLuckCharacters();
renderLuckRecords();
