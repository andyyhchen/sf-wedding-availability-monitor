# SF County Clerk — marriage appointment monitor

A small Node.js service that uses [Playwright](https://playwright.dev/) to check the [San Francisco County Clerk](https://countyclerk.sfgov.org/SchedulerOnline/en/) online scheduler for marriage license and ceremony appointments. When the calendar opens a new last bookable day and/or your **target date** becomes bookable, it can email you via [Resend](https://resend.com/).

This project is for personal automation. Respect the county site’s terms of use, avoid aggressive polling, and run it responsibly.

## What it checks

1. **Furthest bookable date** — how far forward appointments are currently offered.
2. **Your target date** — whether the specific day you care about shows as selectable on the calendar.

The browser automation follows the same path a human would: landing page → service selection → info → scheduler calendar.

## Requirements

- **Node.js** 18+ (recommended: current LTS)
- **Playwright Chromium** (installed in setup below)

## Setup

```bash
git clone <your-repo-url> wedding_booking_bot
cd wedding_booking_bot
npm install
npx playwright install chromium
cp .env.example .env
```

Edit `.env` with your values (see [Configuration](#configuration)).

## Configuration

Copy `.env.example` to `.env` and set:

| Variable | Required | Description |
|----------|----------|-------------|
| `TARGET_DATE` | Yes | Wedding date to watch, `YYYY-MM-DD` (e.g. `2026-06-05`). |
| `RESEND_API_KEY` | Yes for email | API key from [Resend](https://resend.com/api-keys). |
| `NOTIFY_EMAIL` | Yes for email | Address that receives alerts. |
| `RESEND_FROM` | No | Sender identity. Defaults to Resend’s test sender if unset. |

You can override the target date for one-off commands:

```bash
npm run check -- --date=2026-06-05
```

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run start` | Run the **daemon**: cron schedule + state + email alerts. |
| `npm run check` | **One** availability check (`--once`), then exit. |
| `npm run test:local` | Open a **visible** browser and print results (good for debugging). |
| `npm run test:email` | Send a test message through Resend (needs API key + email). |
| `npm run test:pipeline` | Full scrape + pipeline report email (live site + Resend). |
| `npm test` | Unit tests (e.g. `notify` helpers). |

### Running the pipeline in the background

From your machine (e.g. after SSH or in a terminal multiplexer):

```bash
nohup npm run test:pipeline >> pipeline-run.log 2>&1 &
```

Tail the log with `tail -f pipeline-run.log`.

## How `npm run start` behaves

- **Schedule** — Configured in [`src/config.ts`](src/config.ts): by default **every day at 9:05 AM Pacific** (`America/Los_Angeles`). The process does **not** run a check immediately on startup; the next run follows the cron expression.
- **Retries** — Failed checks are retried up to a small limit with backoff.
- **Email deduplication** — At most one digest email per **Pacific calendar day** when there is something new to report (see code in `src/index.ts`).
- **State** — `last-state.json` tracks last check and notification metadata; `change-log.json` records when the “furthest” bookable day moves.

Stop the daemon with **Ctrl+C** or by stopping the process on your host (systemd, PM2, etc.).

## Project layout

```
src/
  config.ts      # URLs, cron, timeouts, TARGET_DATE parsing
  index.ts       # Cron + state + notifications
  monitor.ts     # Playwright flow against the live scheduler
  notify.ts      # Resend email helpers
```

## Development

```bash
npx tsc --noEmit   # typecheck
```

## Troubleshooting

- **`browserType.launch` / Chromium missing** — Run `npx playwright install chromium`.
- **Timeouts or layout errors** — The county site can change; update selectors in `monitor.ts` if the UI changes.
- **No email** — Confirm `RESEND_API_KEY`, `NOTIFY_EMAIL`, and that Resend allows your `RESEND_FROM` domain if you use a custom sender.

## Disclaimer

This tool is unofficial and not affiliated with San Francisco County. Use at your own risk; availability and site behavior can change without notice.
