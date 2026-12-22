/* Seat forecast model. Plain functions, no page code, so it can be tested on its own.
   Dates are day numbers (days since 1970). One unit measures everything: weeks a seat stays empty. */
const Model = (() => {
  const STAGES = ['Applied', 'Screening', 'Interview', 'Offer'];
  const ORDER = [...STAGES, 'Hired'];
  const WEEKS = 26, SMALL = 5;
  const sum = a => a.reduce((x, y) => x + y, 0);

  // What was known on day T. Lets the same code forecast today or replay the past.
  function known(data, T, isToday) {
    const cands = data.cands.filter(c => c.hist.Applied <= T).map(c => {
      let s = 0;
      ORDER.forEach((k, i) => { if (c.hist[k] != null && c.hist[k] <= T) s = i; });
      return { ...c, s, closed: c.outOn != null && c.outOn <= T, since: c.hist[ORDER[s]] };
    });
    const emps = data.emps.filter(e => (e.hiredOn ?? e.start) <= T && !(e.left != null && e.left <= T))
      .map(e => ({ ...e, left: isToday ? e.left : null }));
    return { cands, emps };
  }

  // Learn pass rates, stage times, leaving rates and applicant flow from the team's own history.
  function learn(data, T, teams) {
    const { cands } = known(data, T, false);
    const tally = list => STAGES.map((k, s) => {
      let pass = 0, stop = 0, days = 0;
      for (const c of list) {
        if (c.s > s) { pass++; days += c.hist[ORDER[s + 1]] - c.hist[k]; }
        else if (c.s === s && c.closed) { stop++; days += c.outOn - c.hist[k]; }
      }
      return { pass, stop, n: pass + stop, days };
    });
    const all = tally(cands), prior = [.45, .5, .4, .8], priorDays = [6, 8, 14, 7];
    const base = all.map((a, s) => ({ p: (a.pass + 6 * prior[s]) / (a.n + 6), d: (a.days + 6 * priorDays[s]) / (a.n + 6) }));
    // Leaving rate per week by length of service, from the last two years
    const BANDS = [365, 1095, Infinity], L = [0, 0, 0], X = [0, 0, 0], tl = {}, tx = {};
    const spans = [];
    for (const e of data.emps) {
      if (e.start > T) continue;
      const end = e.left != null && e.left <= T ? e.left : T, from = Math.max(e.start, T - 730);
      if (end <= from) continue;
      let lo = 0;
      BANDS.forEach((hi, b) => {
        const w = Math.max(0, Math.min(end, e.start + hi) - Math.max(from, e.start + lo)) / 7;
        X[b] += w; spans.push([e.team, b, w]); lo = hi;
      });
      if (e.left != null && e.left <= T) { const b = BANDS.findIndex(h => e.left - e.start < h); L[b]++; tl[e.team] = (tl[e.team] || 0) + 1; }
    }
    const h = L.map((l, b) => (l + 1) / (X[b] + [150, 300, 500][b]));
    for (const [t, b, w] of spans) tx[t] = (tx[t] || 0) + w * h[b];
    const team = {};
    for (const t of teams) {
      const own = tally(cands.filter(c => c.team === t.id));
      team[t.id] = {
        p: own.map((o, s) => (o.pass + 10 * base[s].p) / (o.n + 10)),   // small teams lean on the company average
        d: own.map((o, s) => (o.days + 10 * base[s].d) / (o.n + 10)),
        lam: cands.filter(c => c.team === t.id && c.hist.Applied > T - 84).length / 12,
        m: ((tl[t.id] || 0) + 4) / ((tx[t.id] || 0) + 4),
      };
    }
    const src = {};
    for (const s of new Set(cands.map(c => c.source))) {
      const l = cands.filter(c => c.source === s && (c.closed || c.s === 4));
      src[s] = { n: l.length, hired: l.filter(c => c.s === 4).length };
    }
    const doneAll = cands.filter(c => c.closed || c.s === 4), hireRate = (doneAll.filter(c => c.s === 4).length + 1) / (doneAll.length + 12);
    for (const s in src) src[s].lift = ((src[s].hired + 12 * hireRate) / (src[s].n + 12)) / hireRate;
    return { base, h, leavers: L, exposure: X, team, src };
  }

  // J[s][w]: chance that someone in stage s today has accepted an offer by week w
  function journey(p, d, W) {
    const J = Array.from({ length: 5 }, () => new Float64Array(W + 1)); J[4].fill(1);
    const go = d.map(x => Math.min(1, 7 / Math.max(7, x)));
    for (let w = 1; w <= W; w++) for (let s = 3; s >= 0; s--)
      J[s][w] = (1 - go[s]) * J[s][w - 1] + go[s] * p[s] * J[s + 1][w - 1];
    return J;
  }
  const pdf = z => Math.exp(-z * z / 2) / 2.5066282746;
  const cdf = z => { const t = 1 / (1 + .2316419 * Math.abs(z)), q = pdf(z) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z > 0 ? 1 - q : q; };

  /* Forecast one team for 26 weeks. opt changes one thing at a time:
     need, addPerWeek, speed (stage times x), slow {s,x}, leave (all leaving x), firstYear (x), decide (Set of ids), burst {n,lift} */
  function forecast(k, R, team, T, notice, opt = {}, W = WEEKS) {
    const r = R.team[team.id], need = opt.need ?? team.need, N = Math.round(notice / 7);
    const d = r.d.map((x, s) => x * (opt.speed ?? 1) * (opt.slow?.s === s ? opt.slow.x : 1));
    const J = journey(r.p, d, W);
    const staff = k.emps.filter(e => e.team === team.id), pipe = k.cands.filter(c => c.team === team.id && !c.closed && c.s < 4);
    const lam = r.lam + (opt.addPerWeek || 0), out = { mu: [], sd: [], stay: [], short: [], need };
    const live = staff.map(e => ({ e, q: e.start <= T ? 1 : 0 }));
    let fresh = 0, prev = 0;
    for (let w = 0; w <= W; w++) {
      const day = T + w * 7; let mu = 0, v = 0, nw = 0;
      for (const o of live) {
        const { e } = o;
        if (w && e.start <= day) {
          if (e.start > day - 7 && !o.q) o.q = 1;
          else { const sv = day - e.start, b = sv < 365 ? 0 : sv < 1095 ? 1 : 2; o.q *= 1 - Math.min(.5, R.h[b] * r.m * (opt.leave ?? 1) * (b ? 1 : opt.firstYear ?? 1)); }
        }
        if (e.left != null && e.left <= day) o.q = 0;
        if (e.start > T) nw += o.q; else mu += o.q;
        v += o.q * (1 - o.q);
      }
      const t = w - N; let j = 0;
      if (t > 0) {
        for (const c of pipe) { const q = opt.decide?.has(c.id) ? r.p[c.s] * J[c.s + 1][t] : J[c.s][t]; j += q; v += q * (1 - q); }
        let a = 0; for (let u = 1; u <= t; u++) a += lam * J[0][t - u];
        if (opt.burst) { const q = opt.burst.n * Math.min(1, opt.burst.lift) * J[0][Math.max(0, t - 2)] * Math.max(1, opt.burst.lift); a += q; }
        j += a; v += a;
      }
      fresh = fresh * (1 - R.h[0] * r.m * (opt.leave ?? 1) * (opt.firstYear ?? 1)) + Math.max(0, j - prev); prev = j;
      const m = mu + nw + fresh, sd = Math.sqrt(v), z = sd > .01 ? (need - m) / sd : 0;
      out.stay.push(mu); out.mu.push(m); out.sd.push(sd);
      out.short.push(sd > .01 ? Math.max(0, sd * pdf(z) + (need - m) * cdf(z)) : Math.max(0, need - m));
    }
    out.empty = sum(out.short.slice(1));                 // total empty weeks over the period
    return out;
  }

  // Ranked to-do list: re-run the forecast with one change and see how many empty weeks it saves.
  function actions(k, R, teams, T, notice) {
    const A = [], best = Object.entries(R.src).filter(([, v]) => v.n >= 8 && v.hired >= 2).sort((a, b) => b[1].lift - a[1].lift)[0];
    for (const t of teams) {
      const f = forecast(k, R, t, T, notice), r = R.team[t.id], save = o => f.empty - forecast(k, R, t, T, notice, o).empty;
      const add = (type, key, o, x) => { const s = save(o); if (s >= .5) A.push({ id: `${type}.${t.id}${key}`, type, team: t.id, save: s, ...x }); };
      STAGES.forEach((n, s) => {
        const w = k.cands.filter(c => c.team === t.id && !c.closed && c.s === s && T - c.since > r.d[s] * 1.15);
        if (w.length) add('decide', '.' + s, { decide: new Set(w.map(c => c.id)) }, { stage: s, ids: w.map(c => c.id), who: 'TA' });
      });
      if (best) add('source', '', { burst: { n: 10, lift: best[1].lift } }, { source: best[0], who: 'TA' });
      const slow = r.d.map((d, s) => [d, s]).sort((a, b) => b[0] - a[0])[0];
      if (slow[0] > 9) add('speed', '', { slow: { s: slow[1], x: .7 } }, { stage: slow[1], from: slow[0], to: slow[0] * .7, who: 'TA' });
      const fy = k.emps.filter(e => e.team === t.id && e.start <= T && T - e.start < 365).length;
      if (fy >= SMALL) add('keep', '', { firstYear: .7 }, { count: fy, who: 'PA' });
    }
    return A.sort((a, b) => b.save - a.save);
  }

  // Replay: forecast from 13 weeks ago using only what was known then, against what happened.
  function replay(data, teams, T, notice, W = 13) {
    const T0 = T - W * 7, k = known(data, T0, false), R = learn(data, T0, teams), now = known(data, T, true);
    return teams.map(t => {
      const f = forecast(k, R, t, T0, notice, {}, W), act = Math.min(t.need, now.emps.filter(e => e.team === t.id && e.start <= T).length);
      return { team: t, said: t.need - f.short[W], actual: act, sd: f.sd[W] };
    });
  }
  return { STAGES, ORDER, WEEKS, SMALL, known, learn, forecast, actions, replay };
})();
if (typeof module !== 'undefined') module.exports = Model;
