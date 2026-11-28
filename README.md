# CrazyGame

**纯本地的模拟持仓与 AI 诊股工具，Web 端。**

<p align="center">
  <img alt="Python 3.11" src="https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white">
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white">
  <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-yellow.svg">
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <a href="docs/README.en.md">English</a>
</p>

CrazyGame 把你“如果当时买了这只股票，现在赚了多少”的想法，变成一套可以每天查看的模拟持仓：记下买入和卖出，剩下的成本、现金、盈亏和收益曲线都由真实行情算出来。想不通的时候，把某只标的或一整个组合交给 AI 诊股，它会结合行情、持仓与成本给出结论和操作清单。

所有数据都保存在本机：没有账号、登录、注册，也没有云端服务器。SQLite 保存业务状态，模型配置与通知凭据加密存储。

> [!IMPORTANT]
> 行情来自公开网页接口，不是交易所正式授权行情，可能延迟、限流或改变格式；场外基金盘中值为估算，正式收益以基金净值为准。
>
> AI 生成内容仅供参考，不构成任何投资建议。

## 产品功能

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

### 组合：把想法变成一笔可以跟踪的模拟持仓

组合是产品的核心。一个组合就是一套模拟持仓——你告诉它“哪天、买了什么、投了多少钱”，它按调仓当日的收盘价成交，把真实的成本、现金和盈亏算给你看。

- **模拟持仓，而不是记账本**：每笔买入/卖出形成流水，持仓数量与移动加权成本自动推导；卖出超过当前持仓会被拒绝，删除历史流水也会先校验账本是否仍然成立。
- **收益曲线与真实持有口径一致**：按流水逐日重放，用时间加权方式计算收益，投入或赎回不会把曲线拉出假涨跌。
- **四个指标一眼看完**：市值、今日盈亏、累计盈亏、仓位；大屏幕上说明文字靠右，窄屏自动回到三行。
- **一次调仓多个标的**：填好一笔后点“继续调整下一个标的”暂存，继续挑下一只；最后“确认调仓”一次提交。还有未确认的暂存时关闭弹窗，会先提醒你。
- **标的可直接新增**：调仓下拉框优先列出当前持仓，其次是自选，最后是在线搜索结果——想买一只还没进自选的标的，直接搜、直接买。
- **交易额度、单位与日期**：金额/份额切换嵌在输入框内，单位随标的（元 / 股 / 份）变化，日期用主题化日历选择，不允许选未来。
- **每日 16:30 的组合日报**：A 股交易日收盘后，为每个订阅了日报的组合生成一份报告——纯数据部分始终生成（收益、排名、连涨天数、仓位），配置了 LLM 时再附上一段仓位解读与调仓建议；报告同时进入消息中心。
- **多组合并排管理**：左侧清单可拖拽排序（默认按创建时间倒序），支持改名、改描述、计划本金和删除，每个组合都带市场标签。

> 一个组合只装同一市场的标的：A 股与场内 ETF 共用沪深口径，港股、美股、场外基金各自独立。新建组合时不再询问市场，**第一笔调仓决定它的市场**，之后调仓只展示同一市场的标的，金额口径也就始终单一。

### AI 诊股：带着你的持仓去问

- **上下文可以是标的，也可以是整个组合**：左栏按“组合 / 标的”分组，点一下就切换；从自选卡片的“看详情”里点“AI 问股”，会自动把那只标的带过来。
- **结构化诊断报告**：围绕一只标的给出趋势、评分、支撑与压力、风险、催化剂、仓位建议和操作清单，报告会连同行情时间与数据质量说明一起展示。
- **对话会带上真实成本**：提问时会把行情、持仓与成本一并提供给模型，回答可以直接说“这套持仓现在风险在哪”。
- **没有配置 LLM 时**：AI 页会明确提示去哪里配置，并说明能做什么；所有模型配置只存本机，接口不会返回明文。

### 总览

五个数字看今天：组合合计的市值、今日盈亏、累计盈亏、投入本金与仓位；旁边是组合排行（累计收益 / 今日涨幅）、订阅日报里的今日仓位解读、未读消息，以及自选里今天涨跌最大的四只标的。每张卡片独立请求、独立失败，一个接口出错不会拖垮整个页面。

### 自选

一个输入框搜遍 A 股、港股、美股、场内 ETF 与场外基金，结果直接标明市场与类型；支持混合和分组两种视图，分组内可拖拽排序；搜索框与筛选条在滚动时吸顶，添加新标的不会打断你正在浏览的位置。卡片上可以看详情、建提醒、移除，详情弹窗里可以一键跳转 AI 问股。

### 提醒

价格与涨跌幅提醒支持每天一次、每 30 分钟、每小时或每 6 小时检查，可限定交易时段，并通过应用内、飞书或短信投递。组合日报的订阅也在这里管理，未订阅的组合不会生成日报。

### 设置

界面语言（默认简体中文）、LLM 配置与能力自检、每日组合日报总开关、推送渠道、关于与隐私声明都在一页完成。LLM Key 与通知凭据在本机加密存储，任何接口都不会返回明文。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 后端 API | Python 3.11、FastAPI、Pydantic、SQLAlchemy |
| 调度与存储 | APScheduler、SQLite、WAL |
| 行情层 | Tencent、Sina、Eastmoney、Stooq |
| 场外基金 | 天天基金估值、东方财富净值 |
| 前端 | React 18、TypeScript、Vite、i18next |
| 图表 | lightweight-charts |
| AI | OpenAI 兼容 Chat Completions、Tool Calls、流式输出、图片输入 |
| 通知 | 飞书自定义机器人、阿里云短信 |
| 部署 | Docker Compose |

## 快速开始

```bash
git clone https://github.com/panvv-ai/CrazyGame.git
cd CrazyGame
./docker-start.sh v2
```

脚本会自动构建并启动容器，完成后访问 <http://127.0.0.1:8000>。

## 配置

CrazyGame 不需要环境配置文件。语言、LLM、新闻检索、通知渠道和日报开关都在设置页完成。

- 填写服务商提供的 Base URL、API Key 和模型 ID；视觉模型可留空继承主模型。先运行能力测试，通过后再保存。
- 未配置 LLM 时，组合日报只生成纯数据版，AI 诊股页会显示配置引导。
- 每日组合日报是全局开关：关闭后即使组合订阅了也不会生成；单个组合的订阅在“提醒”页切换。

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
│   ├── src/crazygame/    # React 页面、组件、i18n 和设计系统
│   └── public/
├── marketdata/           # 可复用股票/ETF 行情包
├── docs/                 # 架构、设计语言和英文 README
├── docker-start.sh       # 一键构建与部署
├── compose.yaml
├── Dockerfile
└── Makefile
```

更详细的数据流和模块职责见 [架构文档](docs/architecture.md)，视觉规则见 [设计语言](docs/design-language.md)。

## 移动端

Android 版本使用 `frontend/mobile` 的独立移动端界面，由 Kotlin `WebView` 承载，功能与 Web 对齐；组合、调仓、总览、日报、收件箱与提醒均在本地离线运行，数据不与 Web 自动同步。构建：`make android-debug` / `make android-release`。

## 数据与隐私

CrazyGame 是纯本地、纯个人的项目：没有云端服务器，也没有远端数据存储。SQLite 数据库、配置和加密密钥都保存在本机；自选、组合、调仓流水、提醒规则和设置不会被上传。使用 AI 或新闻功能时，请求会按你的配置发送至相应第三方服务。

## 免责声明

本项目仅供学习和研究使用，不构成任何投资建议。股市有风险，投资需谨慎。作者不对使用本项目产生的任何损失负责。

## 开源协议

Copyright © 2026 CrazyGame contributors.

本项目采用 [MIT License](LICENSE)。

参考项目的架构与交互设计归属见 [第三方声明](docs/third-party-notices.md)。
