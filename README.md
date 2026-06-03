# job-tracker

A **zero-dependency** Node.js CLI that tracks **software** job postings across companies on four
ATS platforms — **Greenhouse, Lever, Ashby, and Workday**. On each run it fetches current
listings, filters them down to software/engineering roles, diffs them against the previous run,
and reports what's **new** and what's **gone**. It also writes a `report.json` that powers a
static, read-only **web UI** for browsing results.

No `npm install` needed — it uses only built-in Node modules and the global `fetch` (Node ≥ 18).

---

## Quick start

```bash
# 1. Edit companies.json to list the companies you want to track (see below)
# 2. Run the tracker
node index.js          # or: npm start

# 3. Browse the results
open ui/index.html     # then re-run node index.js anytime to refresh
```

First run treats every current listing as "new" and saves a baseline (`snapshot.json`).
Subsequent runs only report what changed since last time.

---

## Configuring `companies.json`

`companies.json` is the only file you edit. Two shapes are accepted.

**Simple — a plain array of companies:**

```json
[
  { "name": "Stripe", "ats": "greenhouse", "slug": "stripe" },
  { "name": "Spotify", "ats": "lever", "slug": "spotify" },
  { "name": "Linear", "ats": "ashby", "slug": "linear" },
  { "name": "Red Hat", "ats": "workday", "slug": "redhat", "workdayId": "redhat", "site": "Jobs", "wdNum": 5 }
]
```

**Full — an object that also overrides the software-keyword filter:**

```json
{
  "keywords": ["engineer", "developer", "software", "sre", "devops"],
  "companies": [
    { "name": "Stripe", "ats": "greenhouse", "slug": "stripe" }
  ]
}
```

Each company entry:

| Field        | Required | Notes                                                            |
| ------------ | -------- | ---------------------------------------------------------------- |
| `name`       | yes      | Display name (also the snapshot key).                            |
| `ats`        | yes      | One of `greenhouse`, `lever`, `ashby`, `workday`.                |
| `slug`       | yes      | The company's identifier on that ATS (see below).                |
| `workdayId`  | Workday  | Workday tenant; defaults to `slug` if omitted.                   |
| `site`       | Workday  | Career-site path segment (usually required, e.g. `Jobs`).        |
| `wdNum`      | Workday  | Datacenter number (`1`–`5`); skips probing if set.               |

### The software-role filter

Only roles whose **title or department** match a software keyword are tracked (word-boundary,
case-insensitive). The built-in keyword list covers `engineer`, `developer`, `software`,
`backend`, `frontend`, `full stack`, `sde`, `mobile`, `ios`, `android`, `devops`, `platform`,
`infrastructure`, `sre`, `cloud`, and more. To customize it, add a top-level `keywords` array to
`companies.json` (the full object shape above) — your list **replaces** the default entirely.

---

## How to find a company's slug

| ATS            | Public board URL                                          | Slug          | API used                                                                 |
| -------------- | --------------------------------------------------------- | ------------- | ------------------------------------------------------------------------ |
| **Greenhouse** | `https://boards.greenhouse.io/stripe`                     | `stripe`      | `https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`     |
| **Lever**      | `https://jobs.lever.co/spotify`                           | `spotify`     | `https://api.lever.co/v0/postings/{slug}?mode=json`                       |
| **Ashby**      | `https://jobs.ashbyhq.com/linear`                         | `linear`      | `https://api.ashbyhq.com/posting-api/job-board/{slug}`                    |
| **Workday**    | `https://redhat.wd5.myworkdayjobs.com/en-US/Jobs`         | see below     | `https://{tenant}.wd{n}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs`  |

The slug is the path segment right after the ATS domain.

### Workday is fiddly

Workday URLs vary per company by **datacenter number** (`wd1`–`wd5`) and **career-site path**.
From a Workday careers URL like `https://redhat.wd5.myworkdayjobs.com/en-US/Jobs`:

- `slug` / `workdayId` → `redhat` (the subdomain / tenant)
- `wdNum` → `5` (the `wd5` part)
- `site` → `Jobs` (the path segment after `en-US`)

If you omit `wdNum`/`site`, the fetcher does a **best-effort** probe of `wd1`–`wd5`. Many boards
require the `site` segment, so if a company fails with a clear "Workday fetch failed" message,
pin `site` (and ideally `wdNum`) from the careers URL.

---

## Running it

```bash
node index.js                          # fetch, diff, print, write report.json
npm start                              # same thing
node index.js --webhook <url>          # also POST the diff to a Slack/Discord webhook
```

Output shows new/removed listings per company and a summary line
(`X new, Y removed across N companies`), or `No new listings found.` when nothing changed.

### Webhook notifications

`--webhook <url>` POSTs a JSON body to any Slack- or Discord-compatible incoming webhook (the
payload includes both a Slack `text` field and a Discord `content` field, plus a `summary`
object). It only fires when there are actual changes.

```bash
node index.js --webhook https://hooks.slack.com/services/XXX/YYY/ZZZ
```

### Running on a schedule

**cron** (every weekday at 9am, posting to a webhook):

```cron
0 9 * * 1-5 cd /path/to/jobTracker && /usr/bin/node index.js --webhook <url> >> tracker.log 2>&1
```

> Tip: the `"watch"` use case is just running `node index.js` on a timer — there is no daemon.
> Use cron, a `watch -n 3600 node index.js` loop, or GitHub Actions.

**GitHub Actions** (`.github/workflows/track.yml`):

```yaml
name: job-tracker
on:
  schedule:
    - cron: "0 9 * * 1-5"   # 9am UTC, weekdays
  workflow_dispatch:
jobs:
  track:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      # Restore snapshot from cache so diffs persist between runs
      - uses: actions/cache@v4
        with:
          path: snapshot.json
          key: job-tracker-snapshot
      - run: node index.js --webhook ${{ secrets.WEBHOOK_URL }}
```

> `snapshot.json` is gitignored, so on CI you need to persist it (cache or an artifact) for
> diffing to work across runs — otherwise every run reports everything as "new".

---

## The web UI

The UI is a single self-contained `ui/index.html` — no build step, no framework.

```bash
node index.js          # refresh the data (writes report.json)
open ui/index.html     # browse it; file:// works
```

It shows a summary bar, a search box (filter by job title), ATS filter buttons, and a responsive
grid of company cards. New listings are highlighted with a green accent / **NEW** badge; removed
listings appear struck-through. All filtering happens client-side after load. If you open it
before running the tracker, it shows *"Run the tracker first to generate report.json"*.

> The tracker writes `report.json` to both the project root and `ui/report.json` so the page can
> `fetch('./report.json')` from the same directory under `file://` (browsers block parent-directory
> fetches). Both copies are gitignored.

---

## Project layout

```
jobTracker/
├── index.js              # CLI: orchestrate, print, write report, webhook
├── companies.json        # your config (committed sample included)
├── src/
│   ├── tracker.js        # load config, fetch concurrently, software filter, diff, snapshot
│   ├── http.js           # shared fetch helper
│   └── ats/              # one fetcher per platform
│       ├── greenhouse.js
│       ├── lever.js
│       ├── ashby.js
│       └── workday.js
├── ui/
│   └── index.html        # static read-only dashboard
├── snapshot.json         # generated state (gitignored)
└── report.json           # generated UI data (gitignored)
```

## License

MIT
