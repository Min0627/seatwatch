// Run with: node test.js
const assert = require('assert');
const M = require('./model.js');
const data = require('./sample.json')[0];          // dates are days before or after today (0)
const now = M.known(data, 0, true), rates = M.learn(data, 0, data.teams);
const team = data.teams.find(t => t.id === 'support'), run = o => M.forecast(now, rates, team, 0, 30, o).empty;

assert(rates.base.every(b => b.p > 0 && b.p < 1), 'pass rates are between 0 and 1');
assert(run({ addPerWeek: 3 }) < run(), 'more applicants means fewer empty weeks');
assert(run({ leave: .5 }) < run(), 'fewer leavers means fewer empty weeks');
assert(run({ speed: .5 }) < run(), 'faster hiring means fewer empty weeks');
assert(run({ need: team.need + 5 }) > run(), 'more seats needed means more empty weeks');
const todo = M.actions(now, rates, data.teams, 0, 30);
assert(todo.every((a, i) => !i || todo[i - 1].save >= a.save), 'tasks are ranked by weeks saved');
console.log('All 6 checks passed');
