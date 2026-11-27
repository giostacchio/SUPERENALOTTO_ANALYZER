'use strict'; // Selezione deterministica V6.3, indipendente dai vecchi pesi V6.0.

(() => {
  const POOL_SIZE = 18;
  const HISTORY_LIMIT = 900;
  const PAIR_WINDOW = 360;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function localDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
  }

  function hashSeed(value) {
    let hash = 2166136261;
    const text = String(value);
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function combinations(values, k, callback) {
    const picked = Array(k);
    function walk(start, depth) {
      if (depth === k) {
        callback(picked.slice());
        return;
      }
      const remaining = k - depth;
      for (let i = start; i <= values.length - remaining; i += 1) {
        picked[depth] = values[i];
        walk(i + 1, depth + 1);
      }
    }
    walk(0, 0);
  }

  function frequency(history, windowSize) {
    const rows = history.slice(-windowSize);
    const counts = Array(91).fill(0);
    rows.forEach((draw) => (draw.nums || []).forEach((n) => {
      const value = Number(n);
      if (value >= 1 && value <= 90) counts[value] += 1;
    }));
    return { counts, total: rows.length };
  }

  function lastSeen(history) {
    const last = Array(91).fill(-1);
    history.forEach((draw, index) => (draw.nums || []).forEach((n) => {
      const value = Number(n);
      if (value >= 1 && value <= 90) last[value] = index;
    }));
    return last;
  }

  function normalizedFrequency(count, draws) {
    if (!draws) return 0;
    const expected = draws * 6 / 90;
    const variance = Math.max(0.001, draws * (6 / 90) * (84 / 90));
    return clamp((count - expected) / Math.sqrt(variance), -2.5, 2.5) / 2.5;
  }

  function guardInfo() {
    // Parametri predefiniti: il precedente backtest V6.0 valutava un algoritmo
    // diverso e NON può decidere i pesi della sestina unica.
    return {
      accepted: false,
      freqWeight: 0.06,
      delayWeight: 0.03
    };
  }

  function numberSignals(history, model) {
    const short = frequency(history, Math.min(36, history.length));
    const medium = frequency(history, Math.min(120, history.length));
    const long = frequency(history, Math.min(360, history.length));
    const full = frequency(history, history.length);
    const last = lastSeen(history);
    const guard = guardInfo(model);
    const score = Array(91).fill(0);
    const details = Array(91).fill(null);

    for (let n = 1; n <= 90; n += 1) {
      const zShort = normalizedFrequency(short.counts[n], short.total);
      const zMedium = normalizedFrequency(medium.counts[n], medium.total);
      const zLong = normalizedFrequency(long.counts[n], long.total);
      const zFull = normalizedFrequency(full.counts[n], full.total);
      const gap = last[n] < 0 ? 15 : Math.max(0, history.length - 1 - last[n]);
      const delay = clamp((gap - 14) / 42, -1, 1);
      const stability = 1 - clamp(Math.abs(zShort - zMedium) / 2, 0, 1);
      const neutral = 1 - clamp(Math.abs(zFull), 0, 1);
      const trend = zShort * 0.45 + zMedium * 0.35 + zLong * 0.20;
      const antiCrowd = n <= 31 ? -0.025 : 0.012;

      const raw =
        1 +
        guard.freqWeight * trend +
        guard.delayWeight * delay +
        0.045 * stability +
        0.025 * neutral +
        antiCrowd;

      score[n] = Math.max(0.55, raw);
      details[n] = { zShort, zMedium, zLong, zFull, gap, stability, neutral, raw: score[n] };
    }

    return { score, details, guard };
  }

  function pairMap(history) {
    const rows = history.slice(-Math.min(PAIR_WINDOW, history.length));
    const pairs = new Map();
    rows.forEach((draw) => {
      const nums = (draw.nums || []).map(Number).sort((a, b) => a - b);
      for (let i = 0; i < nums.length; i += 1) {
        for (let j = i + 1; j < nums.length; j += 1) {
          const key = nums[i] + '-' + nums[j];
          pairs.set(key, (pairs.get(key) || 0) + 1);
        }
      }
    });
    let max = 1;
    pairs.forEach((value) => { max = Math.max(max, value); });
    return { pairs, max };
  }

  function historicalShape(history) {
    const rows = history.slice(-Math.min(500, history.length));
    const sums = [];
    const odds = [];
    const lows = [];
    const decades = [];
    rows.forEach((draw) => {
      const nums = (draw.nums || []).map(Number).sort((a, b) => a - b);
      if (nums.length !== 6) return;
      sums.push(nums.reduce((a, b) => a + b, 0));
      odds.push(nums.filter((n) => n % 2 === 1).length);
      lows.push(nums.filter((n) => n <= 45).length);
      decades.push(new Set(nums.map((n) => Math.floor((n - 1) / 10))).size);
    });
    const mean = (arr, fallback) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback;
    const sd = (arr, m, fallback) => arr.length > 1
      ? Math.sqrt(arr.reduce((sum, value) => sum + Math.pow(value - m, 2), 0) / (arr.length - 1))
      : fallback;
    const sumMean = mean(sums, 273);
    return {
      sumMean,
      sumSd: Math.max(22, sd(sums, sumMean, 55)),
      oddMean: mean(odds, 3),
      lowMean: mean(lows, 3),
      decadeMean: mean(decades, 4.7)
    };
  }

  function consecutiveCount(ticket) {
    let count = 0;
    for (let i = 1; i < ticket.length; i += 1) if (ticket[i] === ticket[i - 1] + 1) count += 1;
    return count;
  }

  function ticketScore(ticket, signals, pairs, shape) {
    const numberComponent = ticket.reduce((sum, n) => sum + Math.log(signals.score[n]), 0);
    let pairComponent = 0;
    for (let i = 0; i < ticket.length; i += 1) {
      for (let j = i + 1; j < ticket.length; j += 1) {
        const key = ticket[i] + '-' + ticket[j];
        pairComponent += (pairs.pairs.get(key) || 0) / pairs.max;
      }
    }
    pairComponent /= 15;

    const sum = ticket.reduce((a, b) => a + b, 0);
    const odd = ticket.filter((n) => n % 2 === 1).length;
    const low = ticket.filter((n) => n <= 45).length;
    const decades = new Set(ticket.map((n) => Math.floor((n - 1) / 10))).size;
    const consecutive = consecutiveCount(ticket);

    const sumFit = Math.exp(-0.5 * Math.pow((sum - shape.sumMean) / shape.sumSd, 2));
    const oddFit = Math.exp(-0.65 * Math.pow(odd - shape.oddMean, 2));
    const lowFit = Math.exp(-0.65 * Math.pow(low - shape.lowMean, 2));
    const decadeFit = Math.exp(-0.55 * Math.pow(decades - shape.decadeMean, 2));
    const consecutivePenalty = consecutive <= 1 ? 0 : (consecutive - 1) * 0.11;

    const structural = 0.19 * sumFit + 0.10 * oddFit + 0.10 * lowFit + 0.08 * decadeFit;
    return numberComponent + 0.12 * pairComponent + structural - consecutivePenalty;
  }

  function lexicographicLess(a, b) {
    if (!b) return true;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  }

  function selectDeterministicTicket(history, model) {
    const signals = numberSignals(history, model);
    const pairStats = pairMap(history);
    const shape = historicalShape(history);
    const pool = Array.from({ length: 90 }, (_unused, index) => index + 1)
      .sort((a, b) => signals.score[b] - signals.score[a] || a - b)
      .slice(0, POOL_SIZE)
      .sort((a, b) => a - b);

    let bestTicket = null;
    let bestScore = -Infinity;
    combinations(pool, 6, (ticket) => {
      const score = ticketScore(ticket, signals, pairStats, shape);
      if (score > bestScore + 1e-12 || (Math.abs(score - bestScore) <= 1e-12 && lexicographicLess(ticket, bestTicket))) {
        bestScore = score;
        bestTicket = ticket;
      }
    });

    const rankedPool = pool.slice().sort((a, b) => signals.score[b] - signals.score[a] || a - b);
    return {
      ticket: bestTicket || rankedPool.slice(0, 6).sort((a, b) => a - b),
      pool: rankedPool,
      score: bestScore,
      signals
    };
  }

  function coverage(ticket) {
    return { uniqueNumbers: 6, uniquePairs: 15, maxOverlap: 0, score: 100 };
  }

  function createRecord(draws) {
    if (!Array.isArray(draws) || draws.length < HISTORY_LIMIT) {
      throw new Error('Servono almeno 900 estrazioni per generare la sestina.');
    }
    const ordered = draws.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const lastDraw = ordered[ordered.length - 1];
    const history = ordered.slice(-HISTORY_LIMIT);
    const selected = selectDeterministicTicket(history);
    const now = new Date();
    const generatedAt = now.toISOString();
    const ticket = selected.ticket;
    const deterministicSeed = hashSeed(lastDraw.date + '-' + ticket.join('-') + '-v63-shadow');

    const record = {
      id: 'g' + Date.now(),
      generatedAt,
      generatedDate: localDate(now),
      afterDrawDate: lastDraw.date,
      afterContest: lastDraw.contest || null,
      ticket,
      tickets: [ticket],
      portfolioSize: 1,
      pool: selected.pool,
      coverage: coverage(ticket),
      seed: deterministicSeed,
      shadowSeed: (deterministicSeed ^ 0x9e3779b9) >>> 0,
      model: 'V6.3 deterministica · parametri fissi',
      engineGuard: {
        deterministic: true,
        finalScore: Number.isFinite(selected.score) ? Number(selected.score.toFixed(6)) : null
      },
      played: null,
      playedLines: 0,
      cost: 0,
      returnAmount: null
    };

    return record;
  }

  function choose(n, k) {
    if (k < 0 || k > n) return 0;
    let value = 1;
    for (let i = 1; i <= k; i += 1) value = value * (n - i + 1) / i;
    return value;
  }

  const probability2Plus = 1 - (choose(84, 6) + 6 * choose(84, 5)) / choose(90, 6);

  async function backtestSingle(orderedDraws, reportProgress) {
    if (!Array.isArray(orderedDraws) || orderedDraws.length < 1060) {
      throw new Error('Servono almeno 1.060 estrazioni per un test su 160 concorsi futuri simulati.');
    }
    const ordered = orderedDraws.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const testN = 160;
    const counts = Array(7).fill(0);
    let totalHits = 0;
    for (let j = 0; j < testN; j += 1) {
      const index = ordered.length - testN + j;
      // Tutti i dati della data valutata e successivi sono esclusi dalla previsione.
      const history = ordered.slice(index - HISTORY_LIMIT, index);
      const prediction = selectDeterministicTicket(history).ticket;
      const actual = new Set(ordered[index].nums);
      const matches = prediction.filter(n => actual.has(n)).length;
      counts[matches] += 1;
      totalHits += matches;
      if (j % 5 === 0) {
        reportProgress?.(j + 1, testN);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    const any2plus = counts.slice(2).reduce((a, b) => a + b, 0);
    const expected2plus = testN * probability2Plus;
    const standardDeviation = Math.sqrt(testN * probability2Plus * (1 - probability2Plus));
    return {
      version: 'V6.3',
      createdAt: new Date().toISOString(),
      testN,
      trainWindow: HISTORY_LIMIT,
      any2plus,
      expected2plus,
      z: standardDeviation ? (any2plus - expected2plus) / standardDeviation : 0,
      matches: counts,
      meanHits: totalHits / testN,
      expectedMeanHits: 0.4,
      holdoutStart: ordered[ordered.length - testN].date,
      holdoutEnd: ordered.at(-1).date,
      probability2Plus
    };
  }

  window.SESingleV63 = Object.freeze({ createRecord, backtestSingle, probability2Plus });
})();
