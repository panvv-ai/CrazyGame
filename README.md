# CrazyGame

**纯本地的模拟持仓与 AI 诊股工具，Web 与 Android 双端。**

<p align="center">
  <img alt="Python 3.11" src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white">
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white">
  <img alt="Android 8.0+" src="https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white">
  <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-yellow.svg">
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <a href="docs/README.en.md">English</a>
</p>

CrazyGame 把你“如果当时买了这只股票，现在赚了多少”的想法，变成一套可以每天查看的模拟持仓：记下买入和卖出，剩下的成本、现金、盈亏和收益曲线都由真实行情算出来。想不通的时候，把某只标的或一整个组合交给 AI 诊股，它会结合行情、持仓与成本给出结论和操作清单。

所有数据都保存在本机：没有账号、登录、注册，也没有云端服务器。Web 端用 SQLite 保存业务状态，模型配置与通知凭据加密存储；Android 端把组合、调仓、日报、收件箱和提醒全部保存在手机本地，并用 Android Keystore 托管的密钥加密。两端数据相互独立，不做自动同步。

> [!IMPORTANT]
> 行情来自公开网页接口，不是交易所正式授权行情，可能延迟、限流或改变格式；场外基金盘中值为估算，正式收益以基金净值为准。
>
> AI 生成内容仅供参考，不构成任何投资建议。

## 产品功能

### 组合：把想法变成一笔可以跟踪的模拟持仓

组合是产品的核心。一个组合就是一套模拟持仓——你告诉它“哪天、买了什么、投了多少钱”，它按调仓当日的收盘价成交，把真实的成本、现金和盈亏算给你看。

- **模拟持仓，而不是记账本**：每笔买入/卖出形成流水，持仓数量与移动加权成本自动推导；卖出超过当前持仓会被拒绝，删除历史流水也会先校验账本是否仍然成立。
- **收益曲线与真实持有口径一致**：按流水逐日重放，用时间加权方式计算收益，投入或赎回不会把曲线拉出假涨跌。
- **四个指标一眼看完**：市值、今日盈亏、累计盈亏、仓位；大屏幕上说明文字靠右，窄屏自动回到多行。
- **一次调仓多个标的**：填好一笔后点“继续调整下一个标的”暂存，继续挑下一只；最后“确认调仓”一次提交。还有未确认的暂存时关闭弹窗，会先提醒你。
- **标的可直接新增**：调仓下拉框优先列出当前持仓，其次是自选，最后是在线搜索结果——想买一只还没进自选的标的，直接搜、直接买。
- **交易额度、单位与日期**：金额/份额切换嵌在输入框内，单位随标的（元 / 股 / 份）变化，日期用主题化日历选择，不允许选未来；成交价可以留空，按当日收盘价成交。
- **每日 16:30 的组合日报**：A 股交易日收盘后，为每个订阅了日报的组合生成一份报告——纯数据部分始终生成（收益、排名、连涨天数、仓位，移动端还提供结构化的持仓健康度评分、60 日相关性/波动率扣分与具体调仓建议），配置了 LLM 时再附上深度仓位解读；报告同时进入消息中心，并支持按频率推送至飞书（含交互卡片）或本地通知。
- **多组合管理**：Web 端左侧清单可拖拽排序，移动端长按拖拽排序、左滑编辑或删除；每个组合都带市场标签，支持改名、改描述、计划本金和删除。

> 一个组合只装同一市场的标的：A 股与场内 ETF 共用沪深口径，港股、美股、场外基金各自独立。新建组合时不再询问市场，**第一笔调仓决定它的市场**，之后调仓只展示同一市场的标的，金额口径也就始终单一。

### AI 诊股：带着你的持仓去问

- **上下文可以是标的，也可以是整个组合**：左栏或移动端弹层按“组合 / 标的”分组，点一下就切换；从自选卡片的“看详情”里点“AI 问股”，会自动把那只标的带过来。
- **结构化诊断报告**：围绕一只标的给出趋势、评分、支撑与压力、风险、催化剂、仓位建议和操作清单，报告会连同行情时间与数据质量说明一起展示。
- **对话会带上真实成本**：提问时会把行情、持仓与成本一并提供给模型，回答可以直接说“这套持仓现在风险在哪”。
- **新闻与热点联动**：默认零配置接入东财公开新闻、公司公告与 7×24 快讯，并可在设置中选配 Bocha（博查）或 Tavily 增强搜索，同时服务于组合日报与移动端总览「情绪与热点」；从热点详情点「问 AI 这件事的影响」时，AI 会以精炼模式直出“市场解读 / 情绪与影响 / 波及板块 / 操作建议”四点结论，不复读原文、不混入无关账户快照。
- **流式输出、工具调用与会话历史**：回答边生成边显示，移动端对话支持按需调用本地行情、趋势、资讯与组合健康度工具；最近的会话可随时回看、左滑删除或一键开启新对话，诊断报告还会同步进入消息中心。
- **没有配置 LLM 时**：AI 页会明确提示去哪里配置，并说明能做什么；所有模型配置只存本机，接口不会返回明文。

### 总览

总览把今天最需要看的东西放在第一屏，每张卡片独立请求、独立失败，单个接口出错不会拖垮整个页面：

- **Web 端**：顶部展示组合合计（市值、今日盈亏、累计盈亏、投入本金与仓位），下方依次为组合排行（累计收益 / 今日涨幅）、订阅日报里的今日仓位解读、未读消息与自选异动。
- **移动端**：首屏聚焦「组合排行」「今日仓位解读」以及横向卡片滑动的「情绪与热点 · Top 5」——优先匹配你自选与模拟组合相关的市场热点，不足 5 条自动补全全市场大事件；点击任意卡片可查看情绪/板块标签、来源时间与摘要，并一键交给 AI 做四点精炼解读。

### 自选

一个输入框搜遍 A 股、港股、美股、场内 ETF 与场外基金，结果直接标明市场与类型；也可以从相册选一张行情截图，让视觉模型识别出代码和名称，确认后再加入自选。支持混合和分组两种视图，分组内可拖拽排序；搜索框与筛选条在滚动时吸顶，添加新标的不会打断你正在浏览的位置。卡片上可以看详情、建提醒、移除，详情弹窗里可以一键跳转 AI 问股。

### 提醒

价格与涨跌幅提醒支持每天一次、每 30 分钟、每小时、每 6 小时或自定义间隔检查，可限定交易时段，并通过应用内、飞书或短信投递。组合日报的订阅也在这里管理，未订阅的组合不会生成日报。消息中心可按提醒、日报、系统分组筛选，支持全部已读和批量删除；Android 端由系统后台任务检查规则并发出本地通知，App 没有打开也能收到。

### 设置与本地数据

界面语言（默认简体中文）、深色主题、LLM 配置与连接测试、视觉模型、新闻与热点源（东财免费源 + 可选 Bocha / Tavily 增强检索与连通性测试）以及推送渠道都在设置页完成。LLM Key、资讯 API Key 与通知凭据在本机加密存储，任何接口都不会返回明文；移动端还使用 Android Keystore 加密整个本地状态。

## Web 端

在桌面浏览器打开后，左侧是导航，右侧是当前页面；窗口变窄时，弹窗和卡片会自动重排。Web 端适合坐下来整理组合、对比持仓和阅读完整日报。

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/overview.jpg" alt="总览：组合合计、排行、今日解读" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/watchlist.jpg" alt="自选：统一检索与分组视图" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">总览：组合合计、排行与今日解读</td>
    <td align="center">自选：统一检索与分组视图</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/portfolio.jpg" alt="组合：模拟持仓、收益曲线与持仓明细" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/trade.jpg" alt="调仓：方向、交易额度与暂存" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">组合：模拟持仓、收益曲线与持仓明细</td>
    <td align="center">调仓：方向、交易额度与多笔暂存</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/ai.jpg" alt="AI 诊股：选择标的或组合作为上下文" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/alerts.jpg" alt="提醒：价格提醒与组合日报订阅" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">AI 诊股：以标的或组合为上下文</td>
    <td align="center">提醒：价格提醒与组合日报订阅</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/settings.jpg" alt="设置：LLM 配置、语言与通知" width="100%">
    </td>
    <td width="50%"></td>
  </tr>
  <tr>
    <td align="center">设置：LLM 配置、语言与通知</td>
    <td></td>
  </tr>
</table>

## 移动端

Android 客户端使用独立的移动端界面（`frontend/mobile`），不是把 Web 页面直接塞进手机。五个主 Tab 是总览、自选、组合、AI 诊股和提醒，设置从右上角进入；总览底部提供可横向滑动的「情绪与热点 · Top 5」卡片并支持一键问 AI，组合支持长按拖拽排序、左滑编辑或删除与结构化日报详情，调仓支持多笔暂存，提醒支持批量处理。

移动端的数据留在手机本地：组合、调仓、总览、日报、收件箱、提醒规则、AI 与新闻源配置都不会上传，也不与 Web 自动同步。系统后台任务会定时检查提醒，并在 A 股交易日 16:30 提醒查看组合日报；打开 App 时会补生成当天尚未生成的日报。

<p align="center">
  <a href="https://github.com/panvv-ai/CrazyGame/releases/download/mobile-v1.6.0/CrazyGame-v1.6.0.apk">
    <img alt="下载 Android APK v1.6.0" src="https://img.shields.io/badge/Download-Android%20APK%20v1.6.0-3DDC84?logo=android&logoColor=white">
  </a>
</p>

> **[下载 CrazyGame v1.6.0 APK](https://github.com/panvv-ai/CrazyGame/releases/download/mobile-v1.6.0/CrazyGame-v1.6.0.apk)**（约 3.6 MB，Android 8.0 及以上）
>
> 历史版本见 [Releases](https://github.com/panvv-ai/CrazyGame/releases)。

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/mobile-overview.jpg" alt="移动端总览：组合排行、今日仓位解读与情绪热点 Top 5" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/mobile-new-detail.jpg" alt="移动端热点详情：情绪/板块标签、来源时间与一键问 AI" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">总览：组合排行、今日仓位解读与情绪热点 Top 5</td>
    <td align="center">热点详情：情绪/板块标签、来源时间与一键问 AI</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/mobile-watchlist.jpg" alt="移动端自选：跨市场检索、分组与截图识别" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/mobile-portfolio.jpg" alt="移动端组合详情：四项指标、收益曲线与持仓" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">自选：跨市场检索、分组与截图识别</td>
    <td align="center">组合详情：四项指标、收益曲线与持仓</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/mobile-trade.jpg" alt="移动端调仓：方向、额度、成交价与多笔暂存" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/mobile-daily-report-detail.jpg" alt="移动端日报详情：持仓健康度评分、相关性扣分与调仓建议" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">调仓：方向、额度、成交价与多笔暂存</td>
    <td align="center">日报详情：持仓健康度评分、相关性扣分与调仓建议</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/mobile-ai.jpg" alt="移动端 AI 诊股：组合/标的诊股与热点四点精炼解读" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/mobile-alerts.jpg" alt="移动端提醒：标的规则、订阅与消息中心" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">AI 诊股：组合/标的诊股与热点精炼解读</td>
    <td align="center">提醒：标的规则、订阅与消息中心</td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/mobile-settings.jpg" alt="移动端设置：语言、AI 服务、新闻与热点源及推送渠道" width="100%">
    </td>
    <td width="50%">
      <img src="docs/images/mobile-llm.jpg" alt="移动端 AI 服务：Base URL、模型与密钥仅存本机" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center">设置：语言、AI 服务、新闻热点源与推送渠道</td>
    <td align="center">AI 服务：地址、模型与密钥仅存本机</td>
  </tr>
</table>

从源码构建：`make android-debug` 或 `make android-release`，发版脚本 `./release-android.sh <版本>` 会将签名 APK 与 AAB 输出至 `android/build/dist/`。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 后端 API | Python 3.11、FastAPI、Pydantic、SQLAlchemy |
| 调度与存储 | APScheduler、SQLite、WAL |
| 行情层 | Tencent、Sina、Eastmoney、Stooq |
| 场外基金 | 天天基金估值、东方财富净值 |
| Web 前端 | React 18、TypeScript、Vite、i18next |
| 移动端 | Kotlin WebView、React 18、WorkManager、Android Keystore |
| 图表 | lightweight-charts |
| 资讯与热点 | 东方财富 7×24 快讯/资讯、Bocha（博查）、Tavily（可选） |
| AI | OpenAI 兼容 Chat Completions、Tool Calls、流式输出、图片输入 |
| 通知 | 飞书自定义机器人、阿里云短信、Android 本地通知 |
| 部署 | Docker Compose |

## 快速开始（Web）

```bash
git clone https://github.com/panvv-ai/CrazyGame.git
cd CrazyGame
./docker-start.sh v2
```

脚本会自动构建并启动容器，完成后访问 <http://127.0.0.1:8000>。

Android 端不需要本地后端，直接下载上面的 APK 安装即可。

## 配置

CrazyGame 不需要环境配置文件。语言、LLM 和通知渠道都在设置页完成。

- 填写服务商提供的 Base URL、API Key 和模型 ID；视觉模型可留空继承主模型。建议先运行连接测试，再保存。
- 未配置 LLM 时，组合日报只生成纯数据版，AI 诊股页会显示配置引导。
- 组合日报按组合订阅：在组合详情或“提醒”页切换，未订阅的组合不会生成。
- 新闻与热点检索默认使用免费东财公开源，同时服务于总览「情绪与热点」与组合日报；可在“设置 → 新闻与热点”切换开启状态或选配 Bocha（博查）/ Tavily 密钥（Web 端也可在启动环境中设置 `NEWS_ENABLED=false` 关闭）。
- Android 端的 AI 与新闻源配置入口在“设置 → AI 服务 / 新闻与热点”，所有密钥均保存在手机本地。

## 项目结构

```text
.
├── backend/
│   ├── main.py
│   ├── requirements.txt
│   └── src/crazygame/
│       ├── api/          # FastAPI、依赖和路由
│       ├── core/         # 配置、数据库、密钥、日历
│       ├── domain/       # ORM、schema 和确定性业务规则
│       ├── providers/    # 场外基金数据适配
│       └── services/     # 行情、提醒、通知、AI、组合与调度
├── frontend/
│   ├── src/crazygame/    # Web 页面、组件、i18n 和设计系统
│   └── mobile/           # Android 移动端界面（独立入口）
├── android/              # Kotlin WebView 壳、原生桥与后台任务
├── marketdata/           # 可复用股票/ETF 行情包
├── docs/
│   ├── README.en.md
│   └── images/
├── docker-start.sh       # Web 端一键构建与部署
├── release-android.sh    # Android 签名构建、打包与发版
├── compose.yaml
├── Dockerfile
└── Makefile
```

后端按 `api / domain / services` 分层，前端分 Web 与 mobile 两套入口，具体职责见对应目录中的代码。

## 数据与隐私

CrazyGame 是纯本地、纯个人的项目：没有云端服务器，也没有远端数据存储。

- Web 端：SQLite 数据库、配置和加密密钥都保存在本机；自选、组合、调仓流水、提醒规则和设置不会被上传。
- Android 端：本地状态由 Android Keystore 托管密钥加密后写入 SQLite，并保留本地备份；换机或卸载前请自行确认数据。
- 两端数据不互通，也不做自动同步。
- 使用 AI 或新闻功能时，请求会按你的配置发送至相应第三方服务。

## 免责声明

本项目仅供学习和研究使用，不构成任何投资建议。股市有风险，投资需谨慎。作者不对使用本项目产生的任何损失负责。

## 开源协议

Copyright © 2026 CrazyGame contributors.

本项目采用 [MIT License](LICENSE)。
