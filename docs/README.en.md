# CrazyGame

**A local-first simulated-portfolio and AI review tool for the web.**

<p align="center">
  <img alt="Python 3.11" src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white">
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white">
  <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-yellow.svg">
</p>

<p align="center">
  <a href="../README.md">简体中文</a> | <a href="README.en.md">English</a>
</p>

CrazyGame turns the question "what if I had bought this stock back then?" into a simulated holding you can check every day. Record your buys and sells and it works out cost, cash, P&L and a return curve from real quotes. When you need a second opinion, hand a single instrument or a whole portfolio to AI review and get a conclusion plus an action list grounded in your actual positions.

Everything stays on this machine: no account, no login, no cloud server. SQLite stores application state, and AI and notification credentials are encrypted at rest.

> [!IMPORTANT]
> Quotes come from public web endpoints, not licensed exchange feeds. Data may be delayed, rate-limited, or changed; intraday open-end fund values are estimates, and official NAV governs returns.
>
> AI-generated content is for reference only and is not investment advice.

## Features

<table>
  <tr>
    <td width="50%">
      <img src="images/overview.jpg" alt="Overview: aggregate, ranking, and today's read" width="100%">
    </td>
    <td width="50%">
      <img src="images/watchlist.jpg" alt="Watchlist: unified search and grouped view" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Overview: aggregate, ranking, and today's read</td>
    <td align="center">Watchlist: unified search and grouped view</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/portfolio.jpg" alt="Portfolio: simulated holdings, curve, and positions" width="100%">
    </td>
    <td width="50%">
      <img src="images/trade.jpg" alt="Trade dialog: direction, amount, and staging" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Portfolio: simulated holdings, curve, and positions</td>
    <td align="center">Trade dialog: direction, amount, and multi-leg staging</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/ai.jpg" alt="AI review: pick an instrument or portfolio as context" width="100%">
    </td>
    <td width="50%">
      <img src="images/alerts.jpg" alt="Alerts: price rules and daily report subscriptions" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">AI review: instrument or portfolio as context</td>
    <td align="center">Alerts: price rules and report subscriptions</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/settings.jpg" alt="Settings: LLM, language, and notifications" width="100%">
    </td>
    <td width="50%"></td>
  </tr>
  <tr>
    <td align="center">Settings: LLM, language, and notifications</td>
    <td></td>
  </tr>
</table>

### Portfolios: turn an idea into a holding you can track

Portfolios are the core of the product. One portfolio is one simulated holding: tell it when you bought, what you bought, and how much you put in, and it fills each trade at that day's close and works out cost, cash, and P&L.

- **A simulated holding, not a ledger**: each buy or sell becomes a trade; quantity and moving weighted cost are derived from the ledger. Overselling is rejected, and deleting a trade first checks that the ledger still balances.
- **A curve that matches real ownership**: the ledger is replayed day by day and returns are time-weighted, so deposits and withdrawals do not invent gains or losses.
- **Four numbers at a glance**: market value, today's P&L, total P&L, and position size, with the caption pulled to the right on wide screens and stacked on narrow ones.
- **Adjust several instruments in one go**: fill one entry, choose "Adjust the next instrument" to stage it, and keep going; "Confirm trade" submits everything. Closing the dialog with staged trades asks first.
- **Add instruments on the spot**: the picker lists current holdings first, then the watchlist, then live search results — so you can buy something that is not on your watchlist yet.
- **Amount, unit, and date**: the amount/share toggle sits inside the input, the unit follows the instrument (CNY / shares / units), and the date uses a themed calendar that refuses future dates.
- **A daily report at 16:30**: after the A-share close, every subscribed portfolio gets a report. The data section always exists (return, ranking, streak, position size); when an LLM is configured, a position review and rebalancing suggestions are appended. Reports also land in the inbox.
- **Many portfolios, side by side**: the rail can be dragged into order (newest first by default) and each portfolio can be renamed, described, given a planned capital, or deleted. Every card carries its market tag.

> A portfolio holds one market only: A-shares and listed ETFs share the mainland clock, while Hong Kong, US, and open-end funds stay separate. Creating a portfolio no longer asks for a market — **the first trade sets it** — and later trades only offer instruments from the same market, so the currency stays unambiguous.

### AI review: ask with your positions attached

- **Context can be an instrument or a whole portfolio**: the left rail groups them under "Portfolios" and "Instruments". "Ask AI" on a watchlist card carries that instrument straight over.
- **A structured report**: trend, score, support and resistance, risks, catalysts, position guidance, and an action checklist — shown together with quote timing and data-quality notes.
- **Conversations see your cost basis**: quotes, positions, and costs travel with the question, so "where is the risk in this portfolio?" gets an answer about your actual book.
- **Without an LLM**: the AI page says what needs configuring, what the feature can do, and keeps every credential local.

### Overview

Today in five numbers: the aggregate market value, today's P&L, total P&L, invested capital, and position size — beside the portfolio ranking (total return or today's move), the latest subscribed report's read, unread messages, and the four largest watchlist movers. Each card fetches and fails independently.

### Watchlist

One box searches A-shares, Hong Kong, US stocks, listed ETFs, and open-end funds, with every result labelled by market and type. Switch between mixed and grouped views, drag cards within a group, and keep the search and filters pinned while scrolling. Cards offer details, alerts, and removal; the detail modal links straight into AI review.

### Alerts

Price and daily-change rules check once a day, every 30 minutes, hourly, or every six hours, optionally only during market hours, and deliver in-app, through Feishu, or by SMS. Portfolio report subscriptions live here too; unsubscribed portfolios get no report.

### Settings

Interface language (Simplified Chinese by default), LLM configuration and capability checks, the global daily-report switch, delivery channels, and the about and privacy sections all live on one page. The LLM key and notification credentials are encrypted locally and never returned by any endpoint.

## Stack

| Layer | Technology |
| --- | --- |
| Backend API | Python 3.11, FastAPI, Pydantic, SQLAlchemy |
| Scheduling and storage | APScheduler, SQLite, WAL |
| Market data | Tencent, Sina, Eastmoney, Stooq |
| Open-end funds | Eastmoney fund estimates and NAV |
| Frontend | React 18, TypeScript, Vite, i18next |
| Charts | lightweight-charts |
| AI | OpenAI-compatible Chat Completions, Tool Calls, streaming, and image input |
| Notifications | Feishu bot and Alibaba Cloud SMS |
| Deployment | Docker Compose |

## Quick start

```bash
git clone https://github.com/panvv-ai/CrazyGame.git
cd CrazyGame
./docker-start.sh v2
```

The script builds and starts the container. Open <http://127.0.0.1:8000> when it completes.

## Configuration

CrazyGame does not require an environment file. Language, LLM, news search, notification channels, and the report switch are configured in Settings.

- Enter the provider Base URL, API Key, and model ID; leave the vision model empty to inherit the main model. Run the capability test before saving.
- Without an LLM, portfolio reports contain the data section only and the AI page explains what to configure.
- The daily report switch is global: with it off, no portfolio gets a report even if subscribed. Per-portfolio subscriptions are toggled under Alerts.

## Project layout

```text
.
├── backend/
│   ├── main.py
│   ├── requirements.txt
│   └── src/crazygame/   # API, domain, core, providers, and services
├── frontend/
│   ├── src/crazygame/   # React UI, components, i18n, and visual system
│   └── public/
├── marketdata/          # Reusable quote and daily-line package
├── docs/                # Architecture, design language, and READMEs
├── docker-start.sh      # One-command build and deployment
├── compose.yaml
├── Dockerfile
└── Makefile
```

See [architecture.md](architecture.md) and [design-language.md](design-language.md) for details.

## Mobile

The Android app uses a dedicated mobile React UI in `frontend/mobile`, hosted by a Kotlin `WebView`. Portfolios, trades, overview, daily reports, inbox and alerts run fully offline on the device; mobile data is not synchronized with PC Web. Build with `make android-debug` or `make android-release`.

## Data and privacy

CrazyGame is a local, personal project with no cloud server and no remote data storage. The SQLite database, configuration, and encryption key stay on this machine; watchlists, portfolios, trades, alert rules, and settings are never uploaded. When AI or news features are used, requests go to the third-party services you configure.

## Disclaimer

This project is for learning and research only and does not constitute investment advice. Markets carry risk, and investment decisions require caution. The author is not responsible for any loss arising from use of this project.

## License

Copyright © 2026 CrazyGame contributors.

Licensed under the [MIT License](../LICENSE).

See [third-party notices](third-party-notices.md) for architecture and interaction references.
