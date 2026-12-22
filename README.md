# Seatwatch

A tool that helps talent acquisition and people analytics teams decide what to do first.

Recruiters track hiring. People analysts track attrition. Seatwatch puts both in one unit: **how many weeks seats stay empty**. That way a slow interview and a first-year resignation can sit in the same ranked to-do list.

![Seatwatch showing each seat in the company as a chair](screenshot.png)

## What it does

- **This week:** a map of every seat (staying, in notice period, new joiner or empty), a 26-week slider, the list of people in their notice period, and tasks ranked by empty weeks saved
- **Teams:** a forecast for each team, with sliders to test a plan
- **Candidates:** a hiring board with stage filters that flags anyone waiting too long
- **What works:** hiring sources, early retention, and a check of last quarter's forecast against what happened

## How the forecast works

1. It learns pass rates, time in each stage and leaving rates from the company's own history. Small teams lean on the company average.
2. It works out week by week how likely each candidate is to join and each employee is to stay.
3. It combines these into the expected number of empty seats, with a range.
4. To rank tasks, it runs the forecast again with one change at a time and compares the empty weeks.

The calculations are in `model.js`, separate from the page.

## Run it

Open a terminal in this folder:

```
python -m http.server 8000
```

Then go to http://localhost:8000. Opening `index.html` directly will not load the sample data.

To test the model: `node test.js`

## Files

| File | Purpose |
|---|---|
| `index.html` | The page and its interface |
| `model.js` | Forecast, task ranking and past-forecast check |
| `storage.js` | Saves changes in the browser |
| `sample.json` | An invented company |
| `test.js` | Checks on the model |

## Limits

- All sample people are invented. Do not load real employee records.
- Data is saved in one browser and is not shared between users.
- Forecasts are estimates. The effect of first-year check-ins (preventing 3 in 10 exits) is an assumption, not a finding.
- It compares groups and stages. It does not score individual people.

Built with help from Claude, an AI assistant.
