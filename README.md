# SUPER Web 萬用入口網站

個人用的入口網站，目前有五個功能，加上一個外部網站入口：

- ✈️ **便宜機票**：追蹤航線價格（固定日期或彈性月份），每天自動查價，達到目標價時寄 Email 提醒
- 📈 **股市新聞**：台股、美股焦點新聞每 15 分鐘自動更新，自選股相關新聞優先標示，可用下拉選單只看某一檔自選股
- 📖 **英文閱讀**：每天一篇英文文章（The Conversation），點單字查意思並存進單字庫；單字庫可手動新增，並提供字卡複習與測驗
- 🗣️ **台語用字**：教育部台語推薦用字 700 字隨機出題，看華語與挖空的用例填入用字（可切換選擇作答）；連續答對 5 次就熟記不再出現，答錯一次連續次數歸零
- 🇯🇵 **日文學習**：零基礎日文課程，依「平假名 → 片假名 → 生活單字 → 入門文法」四個階段學習；每天新學幾個加上到期的複習（間隔複習），附裝置內建的日文發音，另有五十音表、單字表、文法課
- 🧳 **旅遊行程**：連到獨立的 easytrip 網站（https://alanclyan.github.io/easytrip/），另開分頁

網址：https://alanclyan.github.io/superWeb/

---

## 一、整體架構

```
┌──────────────────────┐      寫入       ┌───────────────────────┐      讀寫      ┌──────────────────────┐
│ GitHub Actions 排程   │ ─────────────▶ │ Google 試算表（資料庫） │ ◀───────────▶ │ 網站（GitHub Pages）  │
│ scripts/*.mjs        │                │ 透過 Apps Script 存取   │               │ index.html + js/     │
└──────────────────────┘                └───────────────────────┘               └──────────────────────┘
  機票：每天 06:17                         routes / prices / history               你在手機、電腦上看資料
  新聞：08:13～23:58 每 15 分鐘             watchlist / news / meta                 新增航線、自選股
  英文文章：每天 06:37                       articles / vocab                        查單字、複習、測驗
```

| 角色 | 放在哪裡 | 費用 |
|---|---|---|
| 網站 | GitHub Pages（這個儲存庫） | 免費 |
| 資料庫 | Google 試算表「superWeb 資料庫」＋ Apps Script | 免費 |
| 自動抓取 | GitHub Actions | 公開儲存庫免費 |
| 機票價格 | SerpApi（Google 航班） | 免費每月 250 次 |
| 新聞 | Yahoo股市 RSS、Google 新聞 RSS | 免費 |
| 英文文章 | The Conversation（CC BY-ND 4.0，可轉載全文，需標明作者並連回原文） | 免費 |
| 查單字 | Free Dictionary API（英英，備援 Wiktionary）；中文翻譯用 Apps Script 內建的 Google 翻譯（備援 MyMemory）；發音用瀏覽器內建語音 | 免費 |

---

## 二、檔案結構

```
superWeb/
├─ index.html                 網站入口（新增功能時要在這裡加一行 <script>）
├─ favicon.svg, favicon.png   瀏覽器分頁圖示（翻牌字卡「S」）
├─ icon-180.png               iPhone「加入主畫面」圖示
├─ css/style.css              所有樣式（自動支援深色模式）
├─ js/
│  ├─ data.js                 資料層：所有讀寫試算表的動作都在這裡（Apps Script 網址也在這）
│  ├─ app.js                  核心：導覽列、首頁、頁面切換（一般不用改）
│  ├─ data/taigi700.json      台語推薦用字 700 字資料（由教育部字表 PDF 整理）
│  ├─ data/japanese.json      日文學習內容（假名、單字、文法課與練習題）
│  └─ modules/                ★ 每個功能一個檔案
│     ├─ flights.js           便宜機票
│     ├─ stocks.js            股市新聞
│     ├─ english.js           英文閱讀（閱讀查字、單字庫、複習、測驗）
│     ├─ taigi.js             台語用字 700 字複習
│     ├─ japanese.js          日文學習
│     ├─ links.js             外部網站入口（目前有 easytrip）
│     └─ _template.js         新功能範本（不會載入）
├─ scripts/                   自動抓取程式（由 GitHub Actions 執行）
│  ├─ fetch-flights.mjs
│  ├─ fetch-news.mjs
│  ├─ fetch-english.mjs       每日英文文章
│  ├─ lib/sheet.mjs           共用：讀寫試算表（暫時性錯誤自動重試 3 次）
│  └─ _template-fetch.mjs     抓取程式範本
├─ apps-script/Code.gs        Apps Script 程式備份（密碼已移除）
└─ .github/workflows/         排程設定
   ├─ fetch-flights.yml
   ├─ fetch-news.yml
   └─ fetch-english.yml
```

---

## 三、新增一個功能模組

以「記事本」為例。範本 `js/modules/_template.js` 就是一個完整可用的記事本，可以照著改。

### 步驟 1：決定要存哪些資料（不需要存資料可跳過）

打開試算表 → **擴充功能 → Apps Script**，在 `SCHEMA` 裡加一個工作表與欄位：

```js
const SCHEMA = {
  routes: [...],
  // ...原本的不要動...
  notes: ['id', 'text', 'createdAt']   // ← 新增這行，第一個欄位一定要是 id
};
```

- 欄位如果是數字，把欄位名稱加進 `NUMBER_FIELDS`，讀出來才會是數字
- 已經有資料的工作表要加欄位時，**一律加在最後面**，舊資料才不會錯位

接著：
1. 儲存，函式選 **setup** → ▶ 執行（會自動建立新的工作表）
2. **部署 → 管理部署作業 → ✏️ 編輯 → 版本選「新版本」→ 部署**（網址不變）

> 只改程式不重新部署，網站會繼續使用舊版本。

### 步驟 2：建立模組檔

複製 `js/modules/_template.js`，改名為 `js/modules/notes.js`，修改標 ★ 的地方：

```js
Portal.register({
  id: 'notes',          // 網址代號 → #/notes
  name: '記事本',
  icon: '📝',
  description: '隨手記下想法',
  async summary() { ... },   // 選填：首頁卡片上的一行摘要
  async render(root) { ... } // 必填：畫出頁面
});
```

在 `render` 裡可以使用：

| 寫法 | 用途 |
|---|---|
| `await DataStore.get('notes')` | 讀取整個工作表，回傳陣列 |
| `await DataStore.add('notes', { text: '…' })` | 新增一列（id 自動產生，第一次會要求輸入寫入密碼） |
| `await DataStore.remove('notes', id)` | 刪除一列 |
| `Portal.esc(文字)` | 顯示資料前一定要用，避免特殊符號破壞網頁 |
| `Portal.timeAgo(時間)` | 轉成「3 小時前」 |
| `Portal.action(async () => {...})` | 包住按鈕動作，失敗時自動跳出提示 |

可直接使用的樣式：`card`、`grid`、`btn`、`tag`、`tag-good`、`muted`、`small`、`form-row`、`tabs`／`tab`、`chip`、`news-list`／`news-item`。

### 步驟 3：加進網站

在 `index.html` 的模組區多加一行：

```html
<script src="js/modules/flights.js"></script>
<script src="js/modules/stocks.js"></script>
<script src="js/modules/notes.js"></script>   <!-- ← 新增 -->
```

順序就是導覽列和首頁卡片的順序。上傳後 1～2 分鐘，導覽列和首頁就會出現新功能。

### 步驟 4（選用）：需要定時自動抓資料

1. 複製 `scripts/_template-fetch.mjs`，改名為例如 `scripts/fetch-notes.mjs`，在 `collect()` 裡寫抓資料的方式
2. 用 **Add file → Create new file** 建立 `.github/workflows/fetch-notes.yml`：

```yaml
name: 抓取記事資料

on:
  schedule:
    - cron: '7 0 * * *'     # UTC 時間；台灣 = UTC+8，這行是台灣 08:07
  workflow_dispatch:

jobs:
  fetch:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: node scripts/fetch-notes.mjs
        env:
          SHEET_API_URL: ${{ secrets.SHEET_API_URL }}
          WRITE_KEY: ${{ secrets.WRITE_KEY }}
          # 需要其他 API 金鑰時：先在 Settings → Secrets 新增，再加在這裡
          # MY_API_KEY: ${{ secrets.MY_API_KEY }}
```

3. 到 **Actions** 手動執行一次確認成功

> cron 小技巧：避開整點與 :00、:15、:30、:45，GitHub 比較準時。時間換算：台灣時間減 8 小時。

---

## 四、加一個外部網站的入口

不需要寫頁面，打開 `js/modules/links.js` 複製一段、改內容即可：

```js
Portal.register({
  id: 'easytrip',                 // 英文代號，不能和其他模組重複
  name: '旅遊行程',
  icon: '🧳',
  description: '和旅伴一起排每日行程、記住宿交通、勾行前清單。',
  url: 'https://alanclyan.github.io/easytrip/'   // 有 url 就是入口卡片，點了另開分頁
});
```

首頁卡片和導覽列會自動出現，並加上「↗」表示另開網站。

## 五、Logo

頁首 Logo 是寫在 `index.html` 裡的向量圖（翻牌字卡 SUPER＋藍色 Web），文字已轉成線條，任何裝置顯示都一樣。顏色在 `css/style.css` 的 `--logo-tile`、`--logo-tile-low`、`--logo-seam`，「Web」使用網站主色 `--accent`，深色模式會自動切換。

## 六、英文閱讀怎麼運作

- **文章**：每天 06:37 從 The Conversation 挑一篇 450～1600 字、還沒收錄過的最新文章，存進 `articles` 工作表，保留 30 天。想換分類，可以在排程檔加上環境變數 `ENGLISH_FEEDS`（例如 `https://theconversation.com/us/technology/articles.atom`）。想多讀一篇，就到 Actions 手動執行。
- **授權**：閱讀頁會標示作者、原文連結與 CC BY-ND 4.0 授權，內容不做改寫，並保留 The Conversation 的瀏覽計數。
- **單字庫**（`vocab` 工作表）：在文章中點單字加入，或在「單字庫」分頁手動新增（來源標為「生活」）。中文意思可以隨時修改。
- **詞性與例句**：查單字時會列出每個詞性的意思（中英文解釋）、字典例句（附中文翻譯）與同義字，存在 `vocab` 的 `senses` 欄位。舊單字可以在單字庫按「補上詞性與例句」。
- **複習**：每個單字有熟練度 0～6。按「記得」會升一級，下次複習間隔依序為 1、2、4、7、15、30 天；按「不記得」或測驗答錯，會回到第 1 級，明天再複習。
- **測驗**：最多 10 題，題型有「選中文」「選英文」「拼字」，優先出不熟的單字。需要至少 4 個有中文意思的單字。

## 七、台語用字怎麼運作

- **資料**：`js/data/taigi700.json`，欄位為編號、建議用字、音讀、又音、對應華語、用例、異用字，整理自教育部〈臺灣台語推薦用字 700 字表〉（113 年 8 月修正）。其中 2 個異用字沒有標準字碼，以字形結構表示（`⿰勿愛`、`⿰月席`）。
- **出題**：從還沒熟記的字詞中隨機出題，最近 8 題不重複；從用例中挑最長、含建議用字的一句，把用字挖空。題目顯示「對應華語」與挖空句子，作答後才顯示建議用字、音讀（含又音）、編號、完整用例與異用字。
- **作答方式**：「輸入作答」時，建議用字的括號代表可打可不打，例如「敏豆（仔）」打「敏豆」或「敏豆仔」都算對；有斜線的（如「尾蝶（仔）/（尾）蝶仔」）任一種寫法都算對。罕用字不好打時可切換「選擇作答」。兩種方式都計入進度。
- **進度**（`taigi` 工作表）：每個字詞記錄連續答對次數、總答對、總答錯。連續答對 5 次就熟記，不再出題；答錯或按「不會」連續次數歸零。在「字表」可以搜尋、篩選，並把已熟記的字重新加入練習。

## 八、日文學習怎麼運作

- **課程內容**（`js/data/japanese.json`，共 441 個學習項目）：
  - 階段一 平假名（第 1–2 週）：清音 46 個、濁音・半濁音 25 個、拗音 33 個，以及促音・長音・拗音的聽辨（10 組）。每個假名附字源（由哪個漢字演變而來）與發音、字形提示。
  - 階段二 片假名（第 3–4 週）：同樣的分組，最後用 16 個常見外來語練習長音「ー」。
  - 階段三 生活單字（第 5–7 週）：招呼語、數字與價錢、人與家人、時間與日期、食物與飲料、旅遊與交通、地點與方位、常用動詞、常用形容詞、購物與點餐用語，共 171 個。
  - 階段四 入門文法（第 8–9 週）：14 課（「A は B です」、疑問、否定、の、こそあど、どこ、も、をください、動詞ます形、へ／で、たい、あります／います、形容詞、邀約），每課有說明、例句與練習題。學完大約是 JLPT N5 的入門範圍。
- **每天的流程**：「今日學習」會先排到期的複習，再依學習路徑順序新學幾個（預設每天 10 個，可在首頁改成 5／10／15／20；文法題比較花時間，一題算 3 個名額）。新單元會先出現說明頁；新字先看字卡、聽發音，每 5 個一組做小測驗。也可以點任何單元直接學那個單元。
- **題型**：依熟練度自動變化。假名：看字選拼音 → 看拼音選字、聽音選字 → 輸入拼音（si／shi、tu／tsu、hu／fu 等寫法都算對）。單字：看日文選中文 → 看中文選日文、聽音選中文。聽辨與文法題為選擇題。答錯的題目會在幾題後再出一次。
- **間隔複習**（`japanese` 工作表）：每個項目有熟練度 0～6，答對升一級，下次複習分別在 1、2、4、7、15、30 天後；答錯回到 0，明天再複習。熟練度到 5 就算「熟記」。`L:` 開頭的列代表看過該單元的說明頁。進度每答幾題整批寫入試算表，離開頁面時也會自動送出。
- **發音**：使用瀏覽器內建的日文語音（Web Speech API），不需要金鑰。iPhone 若沒有聲音，到「設定 → 輔助使用 → 朗讀內容 → 聲音 → 日文」下載語音；裝置完全沒有日文語音時，聽力題會自動略過。
- **修改課程內容**：直接編輯 `japanese.json`。項目的 `id`（例如 `h:あ`、`w:w6-01`）是進度的對應鍵，**不要改已經存在的 id**；新增單字請用新的編號。

## 九、日常維護

| 情況 | 怎麼做 |
|---|---|
| 想換寫入密碼 | Apps Script 改 `WRITE_KEY` → 部署新版本；GitHub Secrets 的 `WRITE_KEY` 也要改；網站下次寫入時輸入新密碼 |
| 換了一台裝置 | 第一次新增或刪除資料時會要求輸入寫入密碼，輸入一次就會記住 |
| 機票額度不夠 | 網站機票頁會顯示「本月剩餘查詢次數」；每天最多查 8 條（`fetch-flights.mjs` 的 `MAX_CALLS_PER_RUN`） |
| 想手動更新 | GitHub → Actions → 選排程 → **Run workflow** |
| 排程被暫停 | 公開儲存庫 60 天沒有任何更新，GitHub 會暫停排程（會先寄信）。到 Actions 頁面按 **Enable workflow** 即可 |
| 修改 Apps Script 後網站沒變 | 一定要「部署 → 管理部署作業 → 編輯 → 新版本」 |
| 上傳後網站沒變 | 等 1～2 分鐘，用無痕視窗或強制重新整理（Mac：Cmd+Shift+R）。更新了 js／css 時，記得把 `index.html` 裡所有 `?v=日期` 改成新日期，瀏覽器才不會混用新舊檔案 |

### GitHub Secrets 一覽

| 名稱 | 內容 | 用在 |
|---|---|---|
| `SHEET_API_URL` | Apps Script 網址（`/exec` 結尾） | 所有抓取程式 |
| `WRITE_KEY` | 寫入密碼 | 所有抓取程式 |
| `SERPAPI_KEY` | SerpApi 金鑰 | 機票 |

---

## 十、疑難排解

- **網站顯示「載入失敗」**：打開 `你的 Apps Script 網址?sheet=routes`，應該看到一串資料。看到登入頁 → 部署時「誰可以存取」要選「所有人」
- **新增資料時顯示「寫入密碼不正確」**：密碼和 Apps Script 第 13 行不一致；輸入錯誤時會自動再問一次
- **Actions 出現紅色叉叉**：點進 **fetch** → 展開「抓取…」步驟，看最後幾行的錯誤訊息
  - 新聞排程遇到暫時性問題（網路、Apps Script 忙碌、新聞網站暫時擋掉）不會顯示失敗，下次會自動再試；只有設定錯誤才會出現紅色叉叉
  - 機票每天只跑一次，任何錯誤都會顯示失敗並寄信，方便你知道當天沒有更新
  - `寫入密碼不正確` → 檢查 Secrets 的 `WRITE_KEY`
  - `缺少設定 …` → 對應的 Secret 沒有設定
  - `Invalid API key` → 檢查 `SERPAPI_KEY`
- **某條航線一直查無航班**：機場代碼是否正確；彈性月份只能查未來 6 個月內
