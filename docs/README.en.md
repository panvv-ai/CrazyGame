# CrazyGame

**A local-first simulated-portfolio and AI review tool for web and Android.**

<p align="center">
  <img alt="Python 3.11" src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white">
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white">
  <img alt="Android 8.0+" src="https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white">
  <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-yellow.svg">
</p>

<p align="center">
  <a href="../README.md">简体中文</a> | <a href="README.en.md">English</a>
</p>

CrazyGame turns the question "what if I had bought this stock back then?" into a simulated holding you can check every day. Record your buys and sells and it works out cost, cash, P&L and a return curve from real quotes. When you need a second opinion, hand a single instrument or a whole portfolio to AI review and get a conclusion plus an action list grounded in your actual positions.

Everything stays on this machine: no account, no login, no cloud server. The web app keeps application state in SQLite and encrypts AI and notification credentials at rest. The Android app keeps portfolios, trades, reports, inbox and alerts entirely on the phone, encrypted with a key managed by Android Keystore. The two platforms are independent and do not sync automatically.

> [!IMPORTANT]
> Quotes come from public web endpoints, not licensed exchange feeds. Data may be delayed, rate-limited, or changed; intraday open-end fund values are estimates, and official NAV governs returns.
>
> AI-generated content is for reference only and is not investment advice.

## Features

### Portfolios: turn an idea into a holding you can track

Portfolios are the core of the product. One portfolio is one simulated holding: tell it when you bought, what you bought, and how much you put in, and it fills each trade at that day's close and works out cost, cash, and P&L.

- **A simulated holding, not a ledger**: each buy or sell becomes a trade; quantity and moving weighted cost are derived from the ledger. Overselling is rejected, and deleting a trade first checks that the ledger still balances.
- **A curve that matches real ownership**: the ledger is replayed day by day and returns are time-weighted, so deposits and withdrawals do not invent gains or losses.
- **Four numbers at a glance**: market value, today's P&L, total P&L, and position size, with the caption pulled to the right on wide screens and stacked on narrow ones.
- **Adjust several instruments in one go**: fill one entry, choose "Adjust the next instrument" to stage it, and keep going; "Confirm trade" submits everything. Closing the dialog with staged trades asks first.
- **Add instruments on the spot**: the picker lists current holdings first, then the watchlist, then live search results — so you can buy something that is not on your watchlist yet.
- **Amount, unit, and date**: the amount/share toggle sits inside the input, the unit follows the instrument (CNY / shares / units), and the date uses a themed calendar that refuses future dates. Leave the fill price empty to trade at the close.
- **A daily report at 16:30**: after the A-share close, every subscribed portfolio gets a report. The data section always exists (return, ranking, streak, position size; on Android it also includes structured health scoring, 60-day correlation/volatility deductions, and concrete rebalancing actions); when an LLM is configured, deeper position commentary is appended. Reports also land in the inbox and can be delivered on schedule via Feishu (including interactive cards) or local notifications.
- **Many portfolios**: reorder the rail by dragging on the web, or long-press and drag on Android; edit or delete with a swipe. Each portfolio has a market tag and can be renamed, described, given a planned capital, or removed.

> A portfolio holds one market only: A-shares and listed ETFs share the mainland clock, while Hong Kong, US, and open-end funds stay separate. Creating a portfolio no longer asks for a market — **the first trade sets it** — and later trades only offer instruments from the same market, so the currency stays unambiguous.

### AI review: ask with your positions attached

- **Context can be an instrument or a whole portfolio**: the rail or the mobile picker groups them under "Portfolios" and "Instruments". "Ask AI" on a watchlist card carries that instrument straight over.
- **A structured report**: trend, score, support and resistance, risks, catalysts, position guidance, and an action checklist — shown together with quote timing and data-quality notes.
- **Conversations see your cost basis**: quotes, positions, and costs travel with the question, so "where is the risk in this portfolio?" gets an answer about your actual book.
- **Unified news & market pulse**: free Eastmoney news, announcements, and 7×24 flash feeds are enabled by default, with optional Bocha or Tavily enhanced search in Settings — powering both daily reports and the mobile Overview Market Pulse. Tapping "Ask AI about the impact" from a hotspot sheet runs a concise 4-point market breakdown (Market Read, Sentiment & Impact, Affected Sectors, Actionable Stance) without repeating the headline or dumping unrelated portfolio snapshots.
- **Streaming, tool calls, and session history**: answers appear as they are generated, and mobile chats can call local quote, trend, news, and portfolio-health tools on demand; recent sessions can be revisited, swiped to delete, or reset with a new chat, and diagnosis reports also land in the inbox.
- **Without an LLM**: the AI page says what needs configuring and what the feature can do, and every credential stays local.

### Overview

Overview puts the day's essentials on the first screen, with every section fetching and failing independently:

- **Web**: the top card shows aggregate market value, today's P&L, total P&L, invested capital, and position size, followed by the portfolio ranking (total return or today's move), the latest subscribed report's read, unread messages, and the four largest watchlist movers.
- **Android**: streamlines the first screen into Portfolio ranking, Today's position read, and a horizontal swipe strip of **Top 5 Market Pulse** highlights — prioritizing events tied to your watchlist and simulated portfolios and backfilling remaining slots with broader market catalysts. Tapping any card opens a detail sheet with sentiment/sector tags, source timestamp, and one-tap concise AI impact analysis.

### Watchlist

One box searches A-shares, Hong Kong, US stocks, listed ETFs, and open-end funds, with every result labelled by market and type. You can also pick a market screenshot from the album and let the vision model extract codes and names for confirmation before adding. Switch between mixed and grouped views, drag cards within a group, and keep the search and filters pinned while scrolling. Cards offer details, alerts, and removal; the detail modal links straight into AI review.

### Alerts

Price and daily-change rules check once a day, every 30 minutes, hourly, every six hours, or at a custom interval, optionally only during market hours, and deliver in-app, through Feishu, or by SMS. Portfolio report subscriptions live here too; unsubscribed portfolios get no report. The message center filters alerts, reports, and system notices, with mark-all-read and batch delete. On Android, a background worker checks rules and posts local notifications even when the app is closed.

### Settings and local data

Interface language (Simplified Chinese by default), the dark theme, LLM configuration and connection tests, the vision model, news & market-pulse feeds (free Eastmoney default plus optional Bocha / Tavily search with connectivity testing), and delivery channels all live on one page. The LLM key, news API key, and notification credentials are encrypted locally and never returned by any endpoint; the Android app additionally encrypts its whole local state with Android Keystore.

## Web

Open it in a desktop browser: navigation sits on the left and the current page on the right. As the window narrows, dialogs and cards reflow. The web app is the roomier place to organize portfolios, compare positions, and read full reports.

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

## Android

The Android client uses a dedicated mobile UI (`frontend/mobile`) rather than squeezing the web app into a phone. The five main tabs are Overview, Watchlist, Portfolios, AI review, and Alerts, with Settings behind the top-right button. Overview includes horizontal **Top 5 Market Pulse** cards with one-tap concise AI impact analysis; portfolios support long-press drag reordering, swipe edit/delete, and structured daily report sheets; trades support multi-leg staging, and alerts support batch actions.

Android keeps its data on the phone: portfolios, trades, overview data, daily reports, inbox, alert rules, AI and news-source settings are not uploaded and are not synced with the web app. A background worker checks alerts on schedule and prompts you at 16:30 on A-share trading days to open the daily reports; opening the app catches up on reports that have not yet been generated.

<p align="center">
  <a href="https://github.com/panvv-ai/CrazyGame/releases/download/mobile-v1.6.0/CrazyGame-v1.6.0.apk">
    <img alt="Download Android APK v1.6.0" src="https://img.shields.io/badge/Download-Android%20APK%20v1.6.0-3DDC84?logo=android&logoColor=white">
  </a>
</p>

> **[Download CrazyGame v1.6.0 APK](https://github.com/panvv-ai/CrazyGame/releases/download/mobile-v1.6.0/CrazyGame-v1.6.0.apk)** (about 3.6 MB, Android 8.0 or later)
>
> Older versions are available on [Releases](https://github.com/panvv-ai/CrazyGame/releases).

<table>
  <tr>
    <td width="50%">
      <img src="images/mobile-overview.jpg" alt="Android overview: ranking, daily read, and Top 5 market pulse" width="100%">
    </td>
    <td width="50%">
      <img src="images/mobile-new-detail.jpg" alt="Android hotspot detail: sentiment tags, source timestamp, and one-tap Ask AI" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Overview: ranking, daily read, and Top 5 market pulse</td>
    <td align="center">Hotspot detail: sentiment tags, timestamp, and one-tap Ask AI</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/mobile-watchlist.jpg" alt="Android watchlist: cross-market search, groups, and screenshot recognition" width="100%">
    </td>
    <td width="50%">
      <img src="images/mobile-portfolio.jpg" alt="Android portfolio detail: metrics, curve, and positions" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Watchlist: cross-market search, groups, and screenshot recognition</td>
    <td align="center">Portfolio detail: metrics, curve, and positions</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/mobile-trade.jpg" alt="Android trade sheet: direction, amount, fill price, and multi-leg staging" width="100%">
    </td>
    <td width="50%">
      <img src="images/mobile-daily-report-detail.jpg" alt="Android daily report detail: health score, correlation deductions, and rebalance advice" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Trade sheet: direction, amount, fill price, and multi-leg staging</td>
    <td align="center">Daily report detail: health score, deductions, and rebalance advice</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/mobile-ai.jpg" alt="Android AI review: portfolio/instrument chat and concise 4-point hotspot breakdown" width="100%">
    </td>
    <td width="50%">
      <img src="images/mobile-alerts.jpg" alt="Android alerts: rules, subscriptions, and message center" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">AI review: context chat and concise hotspot breakdown</td>
    <td align="center">Alerts: rules, subscriptions, and message center</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="images/mobile-settings.jpg" alt="Android settings: language, AI service, news feeds, and delivery channels" width="100%">
    </td>
    <td width="50%">
      <img src="images/mobile-llm.jpg" alt="Android AI service: base URL, model, and key stored on device" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">Settings: language, AI service, news feeds, and channels</td>
    <td align="center">AI service: endpoint, model, and key stay on device</td>
  </tr>
</table>

Build from source with `make android-debug` or `make android-release`, or run `./release-android.sh <version>` to output signed APK and AAB artifacts into `android/build/dist/`.

## Stack

| Layer | Technology |
| --- | --- |
| Backend API | Python 3.11, FastAPI, Pydantic, SQLAlchemy |
| Scheduling and storage | APScheduler, SQLite, WAL |
| Market data | Tencent, Sina, Eastmoney, Stooq |
| Open-end funds | Eastmoney fund estimates and NAV |
| Web frontend | React 18, TypeScript, Vite, i18next |
| Mobile | Kotlin WebView, React 18, WorkManager, Android Keystore |
| Charts | lightweight-charts |
| News & pulse | Eastmoney 7×24 flash/news, Bocha, Tavily (optional) |
| AI | OpenAI-compatible Chat Completions, Tool Calls, streaming, and image input |
| Notifications | Feishu bot, Alibaba Cloud SMS, Android local notifications |
| Deployment | Docker Compose |

## Quick start (Web)

```bash
git clone https://github.com/panvv-ai/CrazyGame.git
cd CrazyGame
./docker-start.sh v2
```

The script builds and starts the container. Open <http://127.0.0.1:8000> when it completes.

Android needs no local backend: install the APK linked above.

## Configuration

CrazyGame does not require an environment file. Language, LLM, and notification channels are configured in Settings.

- Enter the provider Base URL, API Key, and model ID; leave the vision model empty to inherit the main model. Running the connection test before saving is recommended.
- Without an LLM, portfolio reports contain the data section only and the AI page explains what to configure.
- Report delivery is per portfolio: toggle it on the portfolio detail or under Alerts; unsubscribed portfolios get no report.
- News and market-pulse feeds default to free Eastmoney sources and power both Overview Market Pulse and daily reports; toggle them or add a Bocha / Tavily API key under Settings → News & Intel (or set `NEWS_ENABLED=false` in the web runtime environment).
- On Android, AI and news-feed settings live under Settings → AI service / News & Intel, and every key stays on the phone.

## Project layout

```text
.
├── backend/
│   ├── main.py
│   ├── requirements.txt
│   └── src/crazygame/   # API, domain, core, providers, and services
├── frontend/
│   ├── src/crazygame/   # Web UI, components, i18n, and visual system
│   └── mobile/          # Android mobile UI (separate entry)
├── android/             # Kotlin WebView shell, native bridge, and workers
├── marketdata/          # Reusable quote and daily-line package
├── docs/                # English README and screenshots
├── docker-start.sh      # One-command web build and deployment
├── release-android.sh   # Signed Android release build and publish
├── compose.yaml
├── Dockerfile
└── Makefile
```

The backend is layered as `api / domain / services`; the frontend has separate web and mobile entries. See the code in each directory for details.

## Data and privacy

CrazyGame is a local, personal project with no cloud server and no remote data storage.

- Web: the SQLite database, configuration, and encryption key stay on this machine; watchlists, portfolios, trades, alert rules, and settings are never uploaded.
- Android: local state is encrypted with a key managed by Android Keystore before being written to SQLite, with a local backup; check your own backups before switching phones or uninstalling.
- The two platforms do not share data and do not sync automatically.
- When AI or news features are used, requests go to the third-party services you configure.

## Disclaimer

This project is for learning and research only and does not constitute investment advice. Markets carry risk, and investment decisions require caution. The author is not responsible for any loss arising from use of this project.

## License

Copyright © 2026 CrazyGame contributors.

Licensed under the [MIT License](../LICENSE).
