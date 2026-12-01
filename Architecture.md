# 課程作業平台架構設計

**最近同步**　2026-12-01 完成五項高優先專案優化並與最終程式碼及設定核對一致（修復 `C4Diagram`／`@xyflow/react` 與 `DesignHistory` 懶載入打包分割、SPA 卸載 `onPersisted`／`keepalive` 自動儲存與首頁同步、GitHub 分頁延遲同步與 `AbortSignal` 請求取消、工作區 `PUT` D1 前置查詢合併與冗餘分段略讀、三頁 `.server.ts` 伺服器預載搭配目錄摘要 `?summary=1` 及單一專案端點 `GET /api/projects/:id`），對應 `tests/` 31 檔、192 個具名案例。[測試清冊](Test.md)

課程作業平台（CAP）把教師發佈的作業與每個帳號的作答分開保存。管理員建立專案、上傳教材、設定截止時間。學生進入同一個專案，各自編寫 README、繪製 C4 模型、連結公開 GitHub 倉庫。首頁與管理員的學生清單都以「是否已有儲存版本」判定作業狀態。配分是題目的屬性，目前沒有批改分數或另外按鈕送出作業的流程。

本文依據 `pages/`、`routes/api/`、`src/`、`server/`、`db/` 與根目錄設定撰寫。本機的 `.test/作業成果-第16組/` 另收錄一份學生選課與成績預警系統的題目、設計說明與 C4 JSON，屬於課程交件資料。平台本身執行於瀏覽器與 Cloudflare Worker，使用 D1。各功能的測試見 [Test.md](Test.md)。

| 查閱目的                       | 對應章節                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 瞭解使用者、入口與程式分工     | [系統邊界](#system)、[頁面與導覽](#pages)、[模組依賴](#modules)                                                                                            |
| 追蹤一項功能從操作到儲存的行為 | [登入與帳號](#accounts)、[專案與教材](#assignments)、[工作區與繳交狀態](#workspaces)、[C4 與 README](#design)、[GitHub](#repository)、[設定](#preferences) |
| 對照程式契約與實體資料         | [HTTP 介面](#http)、[D1 資料關係](#data)、[建置與部署](#build)                                                                                             |

<a id="system"></a>

## 1. 系統邊界與執行位置

```mermaid
flowchart LR
    S["學生"] --> B["瀏覽器 · React 19"]
    A["管理員"] --> B
    B -->|"語言、模式、配色"| L[("localStorage")]
    B -->|"頁面與同源 HTTP 請求，附工作階段 Cookie"| W["Cloudflare Worker · Void"]
    W --> P["Pages loader 與 API handlers"]
    W --> BA["Better Auth"]
    P --> D["server 業務服務"]
    BA --> DB[("Cloudflare D1")]
    D --> DB
    D -->|"使用伺服器 GITHUB_TOKEN"| GH["GitHub REST API"]
    B -->|"匯入及匯出 C4 JSON"| F["本機檔案"]
```

三個頁面都宣告 `ssr = false`，React 在瀏覽器繪製內容。Void 依檔名解析網址、於每次頁面 GET 與 SPA 導覽執行伺服器 loader（送出 `Cache-Control: private, no-store` 並透過 `shared` 注入工作階段與初始目錄）並提供同源 API。Better Auth 和業務服務共用 D1。工作區完整內容以 D1 的最近一次成功版本為準。瀏覽器記憶體另外保存尚未寫入的變更、畫布互動、復原歷史、目前分頁及 GitHub 查詢結果。

| 使用者         | 可執行的操作及資料範圍                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 訪客           | 首頁顯示登入表單。直接開啟專案或管理頁會導向首頁。首頁 loader 預設透過 `shared.sessionUser` 注入 `null`，必要時亦可由 `GET /api/session` 判斷。 |
| 學生 `user`    | 瀏覽所有有效專案、下載教材、在截止前編輯自己的工作區、瀏覽公開倉庫，以及編輯自己的姓名、信箱和密碼。                                            |
| 管理員 `admin` | 具備自己的工作區，可於截止後繼續編輯自己的內容。管理全站專案及帳號，並可依專案查看學生名單及唯讀作業。管理員檢視學生時仍以自己的身分讀取資料。  |

<a id="pages"></a>

## 2. 頁面、導覽與狀態

| 頁面                                          | 進入條件與載入內容                                                                                                                                                                                                                                                                                             | 操作結果                                                                                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                           | `pages/index.server.ts` 先在伺服器注入 `sessionUser`（已登入者一併注入經 `listCatalogSummary` 省略題目長文 Markdown 的摘要目錄）；`pages/layout.tsx` 依序建立 Theme、I18n、Auth（省略首屏 `/api/session` 瀑布）及 Settings Provider，於未登入或用戶端剛登入時按需要從 `/api/projects?summary=1` 補抓摘要目錄。 | `HomeDashboard` 顯示歡迎訊息、專案數、標題與台北截止時間。學生可見尚未開始、已儲存、最後更新與期限提示。管理員另有管理入口與每個專案的「學生專案」。首頁提供設定與登出。 |
| `/admin`                                      | `pages/admin.server.ts` 要求登入及管理員身分（一般帳號回 403），並於 `shared.initialCatalog` 預載含完整 `content` Markdown 的目錄（用戶端無預載時改取 `GET /api/projects`）；`AdminPage` 預設專案管理，可切換帳號管理。                                                                                        | 兩個清單各自維護搜尋、對話框、等待及回饋狀態，可操作後返回清單或首頁。                                                                                                   |
| `/projects/:id`                               | `pages/projects/[id].server.ts` 驗證有效登入帳號（已刪除帳號導回 `/`）並透過 `getProjectById` 直接回傳單一有效專案完整資料（不存在或已刪除回 404）；`ProjectCatalogProvider` 採非阻斷 `deferFetch` 模式，首屏即掛載 `PersonalProject` 並讀取工作區。                                                           | `PersonalProject` 預設自己的「作業說明」，另有「設計架構」及「Repo」。載入時顯示進度，失敗可重試；若離開前觸發 SPA 卸載自動存檔，成功後會更新首頁目錄的最後儲存時間。    |
| `/projects/:id?students=1` 與 `?student=<id>` | 同一頁的管理員名單與檢視模式，`usePageNavigation` 解析 query。一般帳號的畫面固定為個人模式，API 另行檢查權限。                                                                                                                                                                                                 | 管理員選學生後預設開啟「設計架構／README」。可回名單或依順序查看上一位、下一位。切換學生以 `replace` 更新網址，保留畫面狀態與捲動位置。                                  |

`SettingsDialog` 位於 `AuthGate` 外，依帳號識別重新掛載。工作區外層以「登入者／專案」為 key，實際編輯器以「專案／正在檢視的帳號」為 key，切換對象會取得新的草稿、儲存版本與編輯器狀態。`useAsyncLoad` 以請求 key、`AbortController`、載入及重試狀態避免舊回應覆蓋目前畫面。

<a id="modules"></a>

## 3. 模組分工與依賴

下圖顯示頁面組裝以及作業、編輯器、倉庫三者的主要呼叫關係。表中列出各模組直接引用的其他功能模組，含型別匯入。程式內 `@modules/<名稱>` 指向對應目錄的 `index.ts`。

```mermaid
flowchart TD
    pages["pages 與 app 導覽"] --> auth["auth"]
    pages --> catalog["catalog"]
    pages --> admin["admin"]
    pages --> ws["workspace"]
    admin --> catalog
    admin --> acc["accounts"]
    catalog --> set["settings"]
    set --> acc
    set --> theme["theme"]
    catalog --> proj["projects"]
    ws --> proj
    ws --> ed["c4-editor"]
    ws --> model["c4-model"]
    ed --> model
    ws --> repo["repository"]
    ws -->|"草稿及學生名單"| wapi["工作區 API"]
    ws -->|"開啟設計歷程"| compare["歷程分頁（儀表板與雙卡對比）"]
    compare -->|"編輯階段摘要（含各作品起訖與初末版號）與選定版本"| hapi["教師設計歷程 API"]
    compare -->|"首末版作品與階段資料"| metrics["progressMetrics 指標與熱力圖資料"]
    metrics -->|"活躍節奏、README 與 C4 成長"| dashboard["HistoryDashboard 儀表板"]
    metrics -->|"每日活躍熱力圖矩陣"| heatmap["ContributionGraph"]
    compare -->|"兩版 README 原文"| textdiff["diff 計算文字範圍"]
    textdiff -->|"差異範圍"| readmeCompare["ReadmeComparison"]
    compare -->|"各版 README"| readmeCompare
    readmeCompare -->|"原文與差異標記"| markdown["共用 MarkdownContent"]
    ed -->|"DesignDocument 閱讀模式"| markdown
    compare -->|"兩版節點及關係"| modeldiff["按 ID 比較欄位與子樹統計"]
    compare -->|"缺失層級共用麵包屑與差異圖例"| ed
    modeldiff -->|"變動與子層角標"| ed
    modeldiff -->|"前後欄位差異與子層跳轉清單"| summary["各卡目前層級的語意變更表"]
    textdiff -->|"職責說明行內差異"| summary
    ed -->|"當層節點、關係與共用變更徽章"| summary
    hapi --> hist[("D1 設計版本與分段")]
    wapi -->|"同批追加設計修改"| hist
    repo -->|"倉庫、分支、提交"| gapi["GitHub API 代理"]
```

| `src/modules/`                                | 職責及主要入口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 直接引用的其他功能模組                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| [auth](src/modules/auth/index.ts)             | `AuthProvider`（支援由頁面 `shared` 注入 `initialUser` 略過首屏請求）、`AuthGate` 管理 session 與登入狀態。`useLoginForm` 處理顯示密碼、重複送出、必填與錯誤提示。`serverAuthService` 呼叫 Void 用戶端登入／登出，再讀取平台身分。                                                                                                                                                                                                                                                                                                                                    | i18n                                            |
| [accounts](src/modules/accounts/index.ts)     | `AccountFields`、`AccountProfileFields` 共用欄位。`EditAccountDialog` 與 `ChangeAccountPassword` 分開送出個資、密碼。`useAccountUpdate` 解析錯誤及 `signedOut`。                                                                                                                                                                                                                                                                                                                                                                                                      | i18n                                            |
| [admin](src/modules/admin/index.ts)           | `AdminPage`、`ProjectList`、`AccountList`、建立表單與刪除確認。hooks 各自執行查詢、排序、提交和對話框切換。專案異動更新共用目錄，帳號異動重新讀取清單。                                                                                                                                                                                                                                                                                                                                                                                                               | accounts、catalog、i18n、projects               |
| [projects](src/modules/projects/index.ts)     | `Project`、附件中繼資料、個人作業狀態、專案欄位與附件限制。`parseProjectInput`、`deadline.ts` 封裝輸入正規化及 UTC+8 時間規則，供前後端共用。                                                                                                                                                                                                                                                                                                                                                                                                                         | 無                                              |
| [catalog](src/modules/catalog/index.ts)       | `useCatalogState` 整合伺服器注入的 `InitialCatalogSnapshot`、摘要（`?summary=1`）／完整雙模式、`deferFetch` 非阻斷延遲載入，並於跨頁導覽保留較新的本地 `markWorkspaceSaved` 時間。`ProjectCatalogProvider` 對子頁面提供增修、移除、整批替換及標記已儲存。`HomeDashboard` 呈現目錄。                                                                                                                                                                                                                                                                                   | auth、i18n、projects、settings                  |
| [workspace](src/modules/workspace/index.ts)   | `PersonalProject` 決定本人／名單／唯讀學生模式並保留切換學生時的歷程與分頁狀態。`ProjectWorkspace` 組裝教材、README、圖、倉庫與歷程頁首（以 `React.lazy`＋`Suspense` 動態載入 `DesignHistory` 與 `diff` 分塊，頁首復用 `DesignTabs`）。`useProjectDraft`、`useProjectWorkspace`（以 `shouldAutoSyncRepo` 延遲 GitHub 初次同步至切換至 `Repo` 分頁）與 `saveQueue`（分離 `onSaved` 與不受卸載阻擋的 `onPersisted`，卸載／隱藏時套用 `keepalive`）負責群組合併與存檔。`DesignHistory`、`HistoryDashboard` 與 `ContributionGraph` 提供預設「儀表板」分頁及雙卡比對檢視。 | c4-editor、c4-model、i18n、projects、repository |
| [c4-model](src/modules/c4-model/index.ts)     | 純 TypeScript 模型，`c4.ts` 計算階層、建立／刪除及幾何，`c4File.ts` 定義版本化格式、剖析、驗證與序列化。供匯入、匯出、伺服器讀寫共用。                                                                                                                                                                                                                                                                                                                                                                                                                                | 無                                              |
| [c4-editor](src/modules/c4-editor/index.ts)   | `C4Architect` 動態懶載入 [C4Diagram](src/modules/c4-editor/ui/C4Diagram.tsx)（連同 `@xyflow/react` 執行期與專屬樣式獨立分割成非同步 chunk），[C4Breadcrumb](src/modules/c4-editor/ui/C4Breadcrumb.tsx)、`DesignTabs`、`DesignDocument`、`C4Canvas`、`C4ChangeBadge`、`C4SubtreePills` 與 `C4Inspector` 呈現設計分頁與歷程對比共用元件；`flowElements.ts` 與 `useC4Editor.ts` 僅使用型別而不含執行期 `@xyflow/react` 依賴。                                                                                                                                            | c4-model、i18n                                  |
| [repository](src/modules/repository/index.ts) | `RepositoryConnection` 與 `GitHubRepoDashboard` 顯示連線、統計、分支、語言、檔案樹、提交及差異。`useRepository` 透過 `createLatestRequestRunner` 協調同步與分支切換並在被新請求取代或元件卸載時中止 `AbortController`，`useRepoDashboard` 管理分頁和展開，`services/github.ts` 封裝平台 API 並支援 `AbortSignal`。                                                                                                                                                                                                                                                    | i18n                                            |
| [settings](src/modules/settings/index.ts)     | `SettingsButton`、`SettingsProvider`、`SettingsDialog` 管理視窗及單一展開區塊，提供語言、主題、配色與目前帳號編輯。                                                                                                                                                                                                                                                                                                                                                                                                                                                   | accounts、i18n、theme                           |
| [i18n](src/modules/i18n/index.ts)             | `I18nProvider` 偵測／切換語言，`messages.ts` 提供型別化 key 與插值，`en/`、`zh-TW/` 各分 UI 及執行期訊息。                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 無                                              |
| [theme](src/modules/theme/index.ts)           | `ThemeProvider`、`model.ts` 管理模式、系統深淺色監聽、色票與文件根元素樣式。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 無                                              |

**共用層。** `src/shared/` 提供帳號、密碼、工作區文字與 Repo URL 規則，`http/readLimitedText.ts` 以標頭和實際串流位元組限制輸入。`shared/ui` 提供按鈕、連結、卡片、徽章、表單、表格、對話框、選單、分段控制、工具提示、Markdown 與載入／錯誤回饋。`useTransientNotice` 以 3.5 秒顯示短暫結果，成功及警告用 `status`，錯誤用 `alert`。`src/app/styles/` 集中字體、設計變數、元件、捲軸與 C4 樣式。

**伺服器層。** `routes/api/` 處理 HTTP 與授權，`server/access.ts` 共用 `SessionUser` 投影、角色、同源檢查與 Void `shared` 型別。[server/accounts](server/accounts/index.ts) 管理帳號寫入，[server/projects](server/projects/index.ts) 管理完整／摘要目錄（`listCatalogSummary` 與 `getProjectById`）與附件，[server/workspaces](server/workspaces/index.ts) 使用 projects 的有效性與期限規則搭配工作區分段儲存與單查詢前置寫入上下文，[server/github](server/github/index.ts) 封裝上游、快取與限流。`server/errors.ts` 辨識包在 `Error.cause` 中的唯一性錯誤。`db/schema.ts` 引用專案的資料型別與 Void 產生的驗證資料表。

**邊界如何維持。** 路由、伺服器及瀏覽器功能透過公開入口跨模組引用，模組內可直接用相對路徑。`src/shared` 僅依賴共用層及外部套件。用戶端不能匯入 D1、伺服器路由或伺服器驗證程式，Void `SharedContext` 與 `useRouter` 只於 `pages/layout.tsx` 讀取並以 props 傳入功能模組。領域模型不依賴 React、hooks、服務或 UI，C4 畫布轉換層可使用 React Flow，且 `tests/architecture.test.tsx` 同時檢查 `C4Diagram`／執行期 `@xyflow/react` 與 `DesignHistory` 的靜態匯入隔離，以及檔案與功能模組無循環。

## 4. 使用者功能與業務規則

<a id="accounts"></a>

### 4.1 登入、帳號與管理保護

1. **建立身分與登入。** 系統停用公開註冊。第一個管理員由 `scripts/prepare-admin.mjs` 以互動、命令列參數或單獨的 `--env` 接收資料，預設名稱為 Administrator。它以 Better Auth 雜湊密碼，產生 `.void/bootstrap-admin.sql`，由操作者另行套用。其餘帳號由管理員在介面建立。名稱去除首尾空白且上限 100，信箱上限 254、去空白並轉小寫，角色限 `user` 或 `admin`，密碼長度 8–16。建立 API 僅接收 `name/email/password/role`。
2. **工作階段。** 登入只需電子郵件與密碼，`studentId` 在此平台對應信箱。登入後用 HttpOnly Cookie 代表 session，`/api/session` 將有效身分投影成 `id/studentId/name/role`。頁面重新整理時取回身分。登出撤銷工作階段，已軟刪除的帳號無法建立新 session。
3. **個資與密碼。** 學生可修改自己的姓名與信箱。管理員可編輯其他帳號的角色。改自己的密碼或另一位管理員的密碼須驗證目標帳號的舊密碼。管理員重設其他學生的密碼時只接收新密碼。資料與密碼由不同 PATCH 處理，夾帶未允許的欄位會被拒絕。更新信箱會清除其驗證狀態，更新個資或密碼均撤銷目標帳號的 session。本人修改成功後回首頁重新登入。
4. **帳號清單與刪除。** 依建立時間由新到舊，支援姓名／信箱搜尋、新增、編輯與具名確認刪除。清單僅提供 ID、姓名、信箱、角色及停權狀態。刪除時在同一批次撤銷 session、將 `user.deleted` 設為真，保留 credential、工作區及內容。刪除後信箱仍受唯一索引約束。
5. **並行與角色保護。** 禁止自我刪除與自我降權。管理寫入在 SQL 條件重查操作者仍為有效管理員，刪除／降權等操作另查尚有其他可用管理員。改密碼時 batch 重新比對已驗證的雜湊，學生免舊密碼流程也重查目標身分，避免同時修改覆蓋。`auth.ts` 停用內建的個資、密碼、刪除、角色、停權、冒用與工作階段管理等替代端點，管理員建帳保留 Better Auth 的 `admin/create-user`。

<a id="assignments"></a>

### 4.2 專案發佈、排序與教材

- **發佈與編修。** 管理員從專案清單開啟表單，可輸入標題（必填，上限 120）、選填台北截止日期／分鐘、整數配分 0–10,000 與 Markdown 內容（上限 40,000）。文字內容保留縮排與尾端換行。後端產生 UUID、建立時間與建立者，新增排序取有效專案最大序號加一。修改沿用原 ID，更新題目與附件不影響學生答案。
- **教材附件。** 表單可同時保留舊附件 ID、加入新檔及移除舊檔。合計最多 8 件、5 MiB，multipart 整體限制再預留 256 KiB 給文字與表頭。新檔名非空、最多 255，禁止路徑分隔及控制字元。保留的 ID 必須屬於原專案且不可重複。JSON 編輯省略 `attachments` 時保留舊檔。專案、附件異動與回讀放在同一個 D1 batch。
- **清單與排序。** 管理清單可依序號或名稱搜尋。多筆且未搜尋、未等待寫入／刪除時可拖曳排序。用戶端先顯示新順序，若儲存失敗則回復原序。`PUT /api/projects` 驗證有效 ID 的完整集合。後端批次先清為 0，再依序寫入 1…N，避開有效正序號的唯一索引。刪除前顯示確認，軟刪除後重編其餘項目，原專案和各帳號作業保留，舊深層連結及附件下載回 404。
- **閱讀作業。** 個人工作區先顯示題目 Markdown、配分、台北期限與附件下載。空說明、無附件、無截止時間各有對應顯示。截止前 48 小時（含）顯示即將截止，時間等於截止點仍可寫入，超過才逾期。首頁以截止狀態及個人儲存狀態呈現，配分在作業說明中顯示。

<a id="workspaces"></a>

### 4.3 工作區、自動儲存與檢視學生

每份 `PersonalWorkspace` 有 `designDoc`、`model`、`repoUrl`。`WorkspaceSnapshot` 額外帶 `accountId`、`revision`、`updatedAt`。有效專案中的新帳號得到三個 null（草稿、版本、時間），介面由此初始化空 README、空模型與空 Repo。對同一專案，教材屬於專案，三項作答內容屬於「帳號 × 專案」。

```mermaid
sequenceDiagram
    participant U as 個人工作區
    participant Q as 瀏覽器儲存佇列
    participant H as workspace API
    participant D as D1
    U->>H: GET 工作區
    H->>D: 按帳號與專案讀取，依 part 組合
    H-->>U: draft、revision、updatedAt
    U->>Q: README、模型或合法 Repo 網址有變
    Q->>H: 變更排程或卸載／隱藏時（<= 60 KiB 啟用 keepalive）PUT
    H->>H: 驗證帳號標頭與同源
    H->>D: loadWorkspaceWriteContext 單次查詢期限、帳號、工作區中繼與最新歷程版號
    H->>H: 先攔截 404、逾期、writeId 冪等與 409 衝突
    H->>D: 讀歷程末版；history_version 一致且模型完好時略過舊草稿分段
    H->>D: 同一交易追加歷程與分段，再寫入攜帶末版版號的新工作區
    alt 同一前版已被另一請求取代
        H-->>Q: 409 conflict
        Q-->>U: 顯示衝突並停止後續寫入
    else 寫入成功
        H-->>Q: 新 revision 及 updatedAt
        Q-->>U: 更新狀態並透過 onPersisted 同步首頁最後儲存時間
    end
```

- **自動儲存。** `useProjectDraft` 將實際變更的 README、C4 或 Repo 與編輯時間排入記憶體佇列。閒置、重複輸入原文、傳入內容相同的模型副本都不會定時寫入。同一個編輯群組（C4 縮放手勢與屬性面板連續輸入共用 `editGroup`，README 在 3 秒內少於 200 字元的連續輸入共用文字群組）會在佇列中原地合併，停頓 1.5 秒後送出且連續編輯最多每 5 秒強制送出一次；離散操作（建立／刪除／連線、復原／重做、整篇清空與大段貼上）保留獨立版本，從首筆待存修改起約一秒後開始分批送出，每批最多 12 筆，前一批成功後繼續送出等待中的編輯。頁面隱藏（`visibilitychange`）、關閉前（`beforeunload`）及元件卸載（`unmount`）時以 `keepalive: true`（請求本文 `<= 60 KiB`）立即 flush；即使已切回首頁導致元件卸載，寫入成功後仍透過 `onPersisted` 更新 `ProjectCatalogProvider`（不再因 `mounted === false` 漏掉目錄同步），仍有待存資料時也會觸發離頁提醒。網路例外或 5xx 在頁面開啟時約五秒後重試。衝突、身分變更及逾期會停止寫入。
- **每批儲存的成本。** 每批上傳最終完整草稿及中間修改。後端以 `loadWorkspaceWriteContext` 合併前置查詢，在讀取任何草稿分段前先完成存在性、期限、`writeId` 冪等與 `revision` 樂觀鎖比對；寫入時透過 `commitWorkspace` 從最近快照重播歷程末版，正常情況下（`history_version === latestVersion` 且末版模型完好）完全跳過讀取與解析 `personal_workspace_part`，再於同一 D1 batch 更替完整草稿及寫入設計歷程（一般自動儲存只需 2–3 次 D1 往返）。[傳輸格式](src/modules/workspace/services/workspaceApi.ts) · [資料庫寫入](server/workspaces/store.ts)
- **歷程基準。** 每次儲存於 `latestVersion > 0` 時讀取並驗證歷程末版 `head.modelText`；只有在舊工作區（`history_version IS NULL`）、版號落差或末版模型驗證損壞時，才透過 `loadWorkspaceDraftByRevision` 補讀舊草稿並按原 `updated_at` 補為完整修復快照，再以此快照記錄新修改。[歷程寫入與重播](server/workspaces/history.ts)
- **比較版本。** 每次開啟一份學生工作區會取得一個獨立的 `editingSession`，同一次開啟的各個儲存批次及重送共用此識別。依學生、專案及原始版號順序分組，重新開啟工作區或相鄰兩筆設計修改間隔達 10 分鐘即另開階段，每個作品在階段內各自記錄首版 `firstVersion`、末版 `version`、修改次數 `count` 及該作品自身的起訖時間 `startedAt`／`endedAt`。README 與 C4 交錯編輯都會延續同一階段。舊版用戶端與既有資料缺少識別時依編輯時間分組，若時間倒退則另起階段。最新階段立即可讀，過程中的每一筆仍保有原始版號。[分組規則](src/modules/workspace/model/designSession.ts)
- **一致性。** 首次寫入傳 `revision: null`，後續傳上次成功的 revision 與 `X-Workspace-Account`。同一 D1 batch 先追加歷程，再寫工作區。資料庫觸發器要求新工作區的 `history_version` 等於該帳號與專案的歷程末版，空歷程填 0。舊程式略過欄位或同一版本競寫失敗時，整批回滾。每批有固定 `writeId`，同一帳號、專案、前版與批次重送可取得原收據。首頁與學生名單繼續以工作區最新成功儲存時間判定狀態。
- **輸入限制。** README 上限 100,000 個 JavaScript 字串長度單位，Repo 欄位上限 300，可空白或為可剖析的 GitHub 網址／簡寫，模型套用完整 C4 驗證。工作區 HTTP body 限 6 MiB，超過回 413。前端輸入半個網址時保留上一個有效值供自動儲存，明確清空可移除綁定。
- **逾期鎖定。** 學生頁面依台北截止時間安排計時，也會採用伺服器回傳的 `deadlinePassed` 鎖定。此時仍可閱讀、查詢已有 Repo、匯出 C4，畫面顯示截止與最後儲存時間。伺服器在每次 PUT 重新讀專案期限。管理員自己的作業可繼續寫入。
- **學生名單。** 管理員讀取有效非管理員帳號，再以專案 LEFT JOIN 工作區，未作答者也會出列。有 revision 即列已繳交，連空白快照只要成功儲存也算。先排已繳交者，再按姓名、信箱。可搜尋姓名／信箱或篩選全部、已繳、未繳、逾期。逾期篩選涵蓋逾時仍未繳及最後儲存晚於期限兩種情況。
- **唯讀檢視。** 頁首顯示學生姓名、時間及目前位置。上一位／下一位依篩選結果移動，若直接開啟的學生不在篩選內則採完整名單。可檢視 README 原始碼／閱讀版、C4 層級與倉庫資料，匯出模型。檢視模式停用儲存佇列。讀取其他學生是管理員權限，PUT 的寫入對象一律來自登入 session。

<a id="design"></a>

### 4.4 README 與 C4 編輯器

| 操作                   | 模型與畫面的對應                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 編輯設計文件           | `DesignDocument` 可在原始碼和 GFM Markdown 閱讀模式間切換。空白個人文件預設開啟編輯，有既存內容或唯讀時預設閱讀。每次內容變化進入設計歷程。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 回看設計歷程           | 管理員在學生的「設計架構」開啟歷程後，上方保留學生姓名、最後更新與上一位／下一位學生導覽並可於切換學生時維持歷程與目前分頁，右上角 `×` 按鈕直接退出歷程模式回到學生設計頁；頁首工具列左側復用 `DesignTabs`（透過 `leadingOptions` 加入「儀表板」分頁並設定 `panelId`）提供 `儀表板`、`README.md` 與 `C4 Model` 三個分頁，對比分頁時右側緊接以共用 `C4ChangeBadge` 展示差異圖例（`+ 新增`、`Δ 修改`、`− 移除` 或相同／純排版提示）與「標示差異」、C4「包含位置與大小」及「同步層級」開關，第三列並將單行不換行的版本比較區間（`VersionRangeBar`）直接整合在同一張 `PageHeaderCard` 內，讀取失敗畫面則復用 `FeedbackBanner` 內建重試按鈕。預設開啟的「儀表板」分頁（[HistoryDashboard](src/modules/workspace/ui/HistoryDashboard.tsx)）於上方呈現活躍天數、編輯階段、累計修改數、逾時標示及 GitHub 風格每日活躍熱力圖（[ContributionGraph](src/modules/workspace/ui/ContributionGraph.tsx)，依台北 `UTC+8` 對齊週日～週六、標示截止日與逾時格子並顯示五階熱度與單日詳情），下方並排展示 README 與 C4 兩張精簡成果卡（主力規模指標、結構與完整度進度條及「查看對比」跳轉）。`README.md` 與 `C4 Model` 對比頁上方兩側僅簡潔顯示 `第 X 版 (修改 Y 次)` 與逾期徽章，軌道上的各版本節點以懸停／鍵盤焦點 Tooltip 顯示完整台北時間範圍（`UTC+8`），不再將時間與標題重複顯示於卡片內；多階段時中間為雙端點區間拖拉條（維持左端 `<` 右端），單階段含多次修改時（`firstVersion < version`）於兩點軌道顯示初版與末版比對，僅有一筆紀錄時右卡提示需要下一個階段。C4 對比畫布（`hideMiniMap`、`hideHelp`）隱藏右下角縮圖與操作說明，只保留麵包屑與層級內容。 |
| 探索階層               | C1 Context、C2 Container、C3 Component、C4 Code 最多四層。根層顯示 `parentId=null` 的節點，雙擊可展開節點進入其直接子層，麵包屑可返回上層。程式依父鏈深度判定層級，`code` 是葉節點。僅兩端都在當前可見集合內的關係才畫出。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 建立節點               | 進入建立模式後，在空畫布或邊界內按左鍵採預設大小（280 × 230），拖出矩形可指定大小（最小 120 × 100）。座標轉成目前範圍的模型座標。建立根節點預設 system，system 下為 container、container 下為 component、component 下為 code，person 下為 component。新增後打開屬性面板。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 編輯節點與連線         | 右鍵節點或邊可編輯／刪除。節點有名稱與職責，C2、C3 額外顯示技術。連線由來源拉至目的端，禁止自連及重複同向連線，建好即開啟關係描述欄。面板顯示來源 → 目標。檔案格式另外保存關係的 technology。刪除節點遞迴刪掉後代和相連的邊。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 平移、縮放、框線與幾何 | 畫布有控制列、縮圖（歷程對比除外）與說明（歷程對比除外），並於所有 C4 畫布隱藏右下角 React Flow 浮水印連結。虛線框代表上層元素，框本身不能連線。拖動時帶走手勢開始當下與框相交的可見節點，僅觸邊的節點留在原位。調整框大小保留節點位置。拖到框外仍保留原本 `parentId`。選取與自動量測只在畫布本地更新，使用者調整尺寸及拖曳完成的位置才進入模型。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 復原與重做             | `modelHistory` 以 `past / present / future` 保存圖的快照，上限 100 個過去步驟。一次手勢或同一編輯群組可合併成一步。有效新編輯清除 redo，未變更保留 redo。復原刪除會連同子樹與邊一起回復。每次實際更動的結果，包括匯入、復原、重做與清空，都另外存入持久設計歷程。只切換檢視或修改 Repo 不增版。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 匯入與匯出             | 只有 C4 分頁顯示檔案動作。匯入上限 5 MiB，`parseC4File` 支援 UTF-8 BOM。整張圖驗證通過才替換，切到圖表並重設當前選取／層級，替換本身可復原。失敗時保留當前圖並顯示原因類別。匯出先驗證再產生 `c4-model.json`。唯讀與逾期模式均保留匯出。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

交換格式為 `{ format: "cap-c4", version: 1, nodes, relationships }`。節點種類限 person、system、container、component、code。最多 500 節點、1,000 關係，ID 在各自集合內唯一，節點不得使用保留 ID `__c4_boundary__`。父節點及連線端點必須存在，父鏈無環，code 不得有子節點。座標須為有限數，選填尺寸與框線的寬高必須為正。節點 ID／名稱／分類／職責／技術的上限依序為 128／200／64／2,000／200，關係 ID／描述／技術為 128／200／200。驗證後只輸出契約欄位，畫布的暫態資料不進入檔案。

<a id="repository"></a>

**README 差異。** 一般工作區的閱讀模式和歷程雙卡都由同一個元件處理 GFM 排版及空白提示。歷程另外提供差異標記與異動行號。[共用閱讀元件](src/shared/ui/MarkdownContent.tsx) · [工作區 README](src/modules/c4-editor/ui/DesignDocument.tsx)

左卡以刪除線標示移除文字，右卡以下畫線標示新增文字。先用行比對定位（上限 2,048），再以字元比對（上限 512）或保留空白的詞彙比對（上限 1,024）細分，大片改寫超過比對上限則以整段標記。色彩套用在 GFM 排版後的內容上，連結網址、程式碼區塊等變動也能展開檢查帶行號的原始行。[文字比對](src/modules/workspace/model/readmeDiff.ts) · [Markdown 標記](src/modules/workspace/ui/ReadmeComparison.tsx)

**C4 差異。** 一般工作區與歷程共用 [C4Architect](src/modules/c4-editor/ui/C4Architect.tsx)（唯讀模式可直接傳入 `model`，無須建立編輯歷史與空回呼）、[C4Diagram](src/modules/c4-editor/ui/C4Diagram.tsx)、[C4Breadcrumb](src/modules/c4-editor/ui/C4Breadcrumb.tsx)、[C4Canvas](src/modules/c4-editor/ui/C4Canvas.tsx) 與 [C4ChangeBadge／C4SubtreePills](src/modules/c4-editor/ui/C4ChangeBadges.tsx)。歷程以 `importRevision` 取代重新掛載並透過受控 `scopeId` 與 `onNavigate` 支援跨版維持與同步層級；若某版尚未建立目前檢視的子層級，該側透過 `MissingScopeView` 與共用 `C4Breadcrumb` 顯示麵包屑及缺失層級提示以便返回。預設僅比對語意欄位（`label`、`kind`、`category`、`description`、`technology`、`parentId`）及連線端點／描述／技術，開啟「包含位置與大小」才納入 `x`、`y`、`width`、`height`，僅有位置或尺寸變動時上方顯示純排版提示。修改語意統一使用 `--warning` 標示外框、連線與徽章。內層節點及兩端同屬該子層的連線變動會累計至各上層節點的 `subtrees`，於卡片底部與摘要共用 `C4SubtreePills` 顯示 `+ / Δ / −` 內層角標。[ModelSummary](src/modules/workspace/ui/ModelSummary.tsx) 另共用 `C4ChangeBadge` 與 `.c4-node-tech`，以結構化列表呈現新增／移除元素的技術與說明、修改欄位的「舊值 → 新值」（含職責說明行內差異與跨版節點名稱解析）以及可點擊跳轉下層的元件清單；存放於父節點的內層畫布邊界仍排除於節點欄位比較之外。該版本在當層無標記時顯示提示，關閉標記則可瀏覽該層所有項目。[指標計算](src/modules/workspace/model/progressMetrics.ts) · [模型比對](src/modules/workspace/model/c4Diff.ts) · [畫布投影](src/modules/c4-editor/model/flowElements.ts) · [欄位清單](src/modules/workspace/ui/ModelSummary.tsx)

### 4.5 GitHub 倉庫、分支、檔案與提交

工作區持久化的 GitHub 資料只有 Repo 網址。管理員日後開啟學生作業時，README 與 C4 取自 D1 的已存版本，分支、檔案樹與提交則由該網址重新同步。因此即使工作區已截止，倉庫之後的提交仍可能出現在審閱畫面。[工作區資料契約](src/modules/workspace/model/personalWorkspace.ts) · [還原與同步邏輯](src/modules/workspace/hooks/useProjectWorkspace.ts)

1. **連結或還原倉庫。** 學生輸入 `owner/repo` 或 GitHub URL，支援 `.git` 與倉庫下的路徑。服務擷取 owner、repo 並編碼查詢。空白查詢、缺少 repo、query／fragment 或不合法名稱會被拒絕。開啟既存工作區會載入已存網址，但預設延遲自動同步：停留在「作業說明」、「設計架構」或唯讀「設計歷程」模式均不觸發網路同步，僅當首次進入 `Repo`（`github`）分頁且非歷程模式時才自動同步已存網址（由 `shouldAutoSyncRepo` 判定）。修改網址與啟動同步是兩個操作。所有前端 GitHub 載入器皆支援 `AbortSignal`，`useRepository` 透過 `createLatestRequestRunner` 於新請求取代舊請求或元件卸載（如快速切換學生）時主動中止前一個 `AbortController` 並忽略中止錯誤，只有最新有效請求的結果會套用到畫面，避免撞上 Worker 並行上限 `429`。
2. **完整同步。** Worker 以伺服器的 `GITHUB_TOKEN` 向 `api.github.com` 讀取 metadata，過濾回應欄位。遇 `private=true` 或 visibility 非 public 回 404。接著並行查語言、分支、tag 數、開啟中 PR 的數量、指定或預設分支的提交及遞迴檔案樹。GitHub 的 open issues 統計含 PR，取得精確的開啟中 PR 數時才扣除。前端顯示 issues、PR、forks、stars、分支與 tag 數。語言按位元組數遞減，百分比顯示至小數一位，細色帶的最小可視寬度獨立計算。
3. **分支與檔案樹。** 分支選單支援鍵盤移動、目前選擇與載入更多，每頁 30 筆。切換分支只重新讀該分支的提交與樹，兩者成功後一起換頁。語言與倉庫指標沿用。平坦路徑組為目錄樹，目錄優先、同類按名稱排序，檔案可顯示大小。搜尋忽略大小寫及首尾空白，自動展開命中路徑。
4. **提交歷史與差異。** 歷史每頁 10 筆。有下一頁時可用 `per_page=1` 與 `Link` 推算精確總數，計數失敗保留首頁並以現有資訊估計。使用者展開提交才讀取 stats、變動檔案與 patch，每頁最多 100 個檔案。更多提交依 SHA 去重、更多檔案依檔名去重。檔案可個別展開，Unified 顯示原始增刪行，Split 依 hunk 對齊舊／新行、補空列及保留無結尾換行標記。無文字 patch、無變動與讀取失敗各有提示。
5. **負載與錯誤。** 初次預設分支同步遇部分次要端點失敗可回傳空區段，明確指定或切換分支時樹／提交失敗會回報錯誤。缺少 token 回 503，達配額回 429，主查詢失敗對應 404 或 502。僅跟隨 GitHub API 同源重新導向。快取的不可公開判定會套用於後續子查詢。程式另依上游 OAuth scope 標頭決定是否補查可見性，部署以限讀公開倉庫的 token 為前提。

| 位置                                   | 快取或限制策略                                                                                                                                           | 對使用者的影響                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 瀏覽器 `repository/services/github.ts` | 最多 500 組成功的提交詳情，依倉庫、SHA、頁碼索引。畫面另保留已合併的檔案。                                                                               | 重複展開可直接顯示，錯誤可重試。                                                  |
| Worker `server/github/cache.ts`        | 依 fetch 實例與 token 身分隔離。ETag 快取最多 1,000 筆、1 小時，本文長度上限 2 × 1024² 字元。304 沿用舊內容，合併新標頭。相同在途 URL 共用一次上游請求。 | 重複同步仍能更新配額資訊及保留分頁連結。                                          |
| Worker 的提交與可見性                  | 完整 40 位十六進位 SHA 的成功詳情依頁快取 6 小時，最多 500 筆，patch 合計逾 1,000,000 字元略過快取。可見性最多 1,000 筆、10 分鐘。                       | 同一伺服器 token 下的公開詳情可被不同登入者重用。                                 |
| Worker `server/github/rateLimit.ts`    | 每使用者 60 秒 30 次、同時最多 6 筆，最多保留 5,000 個使用者桶。拒絕時提供 `Retry-After`，處理結束釋放並行額度。                                         | 限流及快取位於 Worker 執行個體記憶體。GitHub 路由對瀏覽器送 `private, no-store`。 |

<a id="preferences"></a>

### 4.6 語言、主題與全站設定

首頁的設定按鈕可開啟語言、外觀、配色三個區塊，一次展開一個。登入時可從同一視窗進入目前帳號編輯，關閉設定會收合區塊。設定元件亦支援無帳號時只顯示一般偏好。

| 偏好                     | 選項、解析規則與作用                                                                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cap.languagePreference` | 自動、English、繁體中文。自動依瀏覽器語言清單取第一個英文或中文，無支援項目採英文。監聽 `languagechange`，同步頁面標題及 HTML `lang`。兩語系使用一致的語意 key 及參數，插值只展開一次。學生自行撰寫的 README、C4 與網址保持原文。 |
| `cap.themeMode`          | system、light、dark。system 監聽 `prefers-color-scheme`，更新根元素的 `dark` class 及 `colorScheme`。                                                                                                                             |
| `cap.themePalette`       | blue（預設）、lavender、sage、slate。色票含明／暗主色及底色，根元素 `data-theme-palette` 對應 CSS 變數。                                                                                                                          |

三項設定以 `useStoredPreference` 寫入本機瀏覽器。無法取用儲存空間時仍以記憶體狀態運作。

<a id="http"></a>

## 5. HTTP 介面與資料流

`:id` 為專案或管理對象 ID。下表的「同源」指自訂寫入 handler 驗證 `Origin` 必須等於請求網址的 origin。Better Auth 的驗證路由由框架掛載。

| 方法與路徑                                                                             | 權限／輸入                                                                                                                                                                             | 成功回應與主要例外                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/session`                                                                     | 訪客或登入者                                                                                                                                                                           | `{user}` 或 `{user:null}`，軟刪除帳號亦為 null。                                                                                                                                                                                                                                                                                                  |
| `POST /api/auth/sign-in/email`、`GET /api/auth/get-session`、`POST /api/auth/sign-out` | Better Auth 電郵登入、讀取／撤銷 session                                                                                                                                               | 登入發 Cookie，登出後舊 session 失效。`/api/auth/sign-up/email` 停用公開註冊。                                                                                                                                                                                                                                                                    |
| `POST /api/auth/admin/create-user`                                                     | 管理員，白名單欄位經 `auth.ts` 前置 hook 正規化                                                                                                                                        | 建立 user 及 credential。資料錯誤 400，未登入／非管理員由驗證層拒絕。                                                                                                                                                                                                                                                                             |
| `PATCH /api/account`、`PATCH /api/account/password`                                    | 本人、同源。分別送姓名與信箱，或舊／新密碼                                                                                                                                             | `{success,signedOut}`。資料或舊密碼錯 400、衝突 409。                                                                                                                                                                                                                                                                                             |
| `GET /api/admin/accounts`                                                              | 管理員                                                                                                                                                                                 | `{users,currentUserId}`，排除已刪除帳號。                                                                                                                                                                                                                                                                                                         |
| `PATCH /api/admin/accounts/:id`、`PATCH /api/admin/accounts/:id/password`              | 管理員、同源。前者送姓名、信箱、角色，後者依目標身分送密碼                                                                                                                             | 成功回 `{success,signedOut}`。找不到 404，重複信箱、受保護身分或並行衝突 409。                                                                                                                                                                                                                                                                    |
| `DELETE /api/admin/accounts/:id`                                                       | 管理員、同源                                                                                                                                                                           | 撤銷目標 session 並軟刪除。成功回 `{success:true}`，不存在 404，受保護或自刪 409。                                                                                                                                                                                                                                                                |
| `GET /api/projects`                                                                    | 已登入、有效帳號；可帶 `?summary=1` 索取輕量摘要目錄                                                                                                                                   | 預設回完整 `{projects,workspaceStatuses}`，帶 `?summary=1` 以 `json_extract` 省略 `content` Markdown（回空字串），目錄按序且只含附件中繼資料。已存狀態以當前帳號與可見專案為限。                                                                                                                                                                  |
| `GET /api/projects/:id`                                                                | 已登入、有效帳號                                                                                                                                                                       | 依主鍵與附件涵蓋索引回傳單一有效專案 `{project}`（含完整 `content` 與附件中繼資料）；不存在或已軟刪回 404。                                                                                                                                                                                                                                       |
| `POST /api/projects`、`PATCH /api/projects/:id`                                        | 管理員、同源，接受 multipart 或 JSON                                                                                                                                                   | 建立 201／修改 200 並回 `{project}`（編修先由 `getProjectById` 查原專案與附件）。無效欄位或附件 400，編輯已刪專案 404。                                                                                                                                                                                                                           |
| `PUT /api/projects`                                                                    | 管理員、同源，body 僅 `orderedIds`，最大 64 KiB、1,000 個不重複 ID                                                                                                                     | 回 `{projects}`。格式錯 400，集合與有效專案不符或唯一條件衝突 409。                                                                                                                                                                                                                                                                               |
| `DELETE /api/projects/:id`                                                             | 管理員、同源                                                                                                                                                                           | 軟刪除並重編序號，回 `{success:true}` 或 404。                                                                                                                                                                                                                                                                                                    |
| `GET /api/projects/:id/attachments/:attachmentId`                                      | 已登入，專案及附件皆有效                                                                                                                                                               | `application/octet-stream`，UTF-8 檔名、`nosniff`、`private, no-store`。找不到回 404。                                                                                                                                                                                                                                                            |
| `GET /api/projects/:id/workspace`                                                      | 預設本人。管理員可帶 `?userId=` 查指定學生，或 `?list=students` 列學生                                                                                                                 | 本人或學生回 `WorkspaceSnapshot`，名單回 `{students}`。越權 403，無有效專案／目標 404。                                                                                                                                                                                                                                                           |
| `PUT /api/projects/:id/workspace`                                                      | 本人、同源，`X-Workspace-Account` 與 session 相符。送 `{revision,draft}`，可附 `writeId`、`editedAt` 及 `earlier`。較早狀態依新到舊列出變更的設計欄位，後端還原編輯順序並驗證每一版    | 回 `{revision,updatedAt}`。帳號不符或學生逾期 403，輸入錯 400，專案消失 404，版本衝突 409，過大 413。                                                                                                                                                                                                                                             |
| `GET /api/projects/:id/design-history?userId=…`                                        | 管理員、有效專案及有效學生。`version` 是正整數，`changesAfter`、`sessionsAfter` 是非負整數，三種查詢互斥。                                                                             | 預設 `{total}` 計原始版本。`version` 讀回一筆完整內容，`changesAfter` 回各分頁逐筆版號及游標。`sessionsAfter` 回 `{sessions,next}`，每段含編輯識別、階段起訖時間及各作品的 `firstVersion`、`version`、`count` 與作品自身的 `startedAt`／`endedAt`。各頁以原始版號續讀，前端合併跨頁的同一階段。學生回 403，參數錯回 400，目標或版本不存在回 404。 |
| `GET /api/github/repository`                                                           | 已登入，必填 `repo`。可帶 `branch` 讀完整資料，`scope=branch&branch=…` 讀分支快照，`scope=branches&page=N` 讀分支頁，`branch=…&page=N` 讀提交頁，`commit=…` 及選填 `page=N` 讀變動檔案 | 各分支回 `RepoBundle`、`RepoBranchSnapshot`、`RepoBranchesPage`、`RepoCommitsPage` 或 `RepoCommitDetails`。頁碼從 1 起，參數錯 400。提交細節取得失敗也可能回含 `diffError` 的結果。                                                                                                                                                               |

<a id="data"></a>

## 6. D1 資料關係與儲存策略

實線是 migration 宣告的外鍵，虛線是應用程式按 ID 維護的關聯。`verification` 獨立依 identifier 查找。圖中的一對多表示資料表層級。同一帳號對同一專案另有唯一約束。

```mermaid
erDiagram
    user ||--o{ account : "登入憑證"
    user ||--o{ session : "登入工作階段"
    user ||--o{ personal_workspace : "擁有"
    user ||..o{ course_project : "created_by"
    course_project ||..o{ personal_workspace : "project_id"
    course_project ||--o{ project_attachment : "教材附件"
    project_attachment ||--o{ project_attachment_part : "二進位分段"
    personal_workspace ||--o{ personal_workspace_part : "JSON 分段"
    user ||--o{ design_version : "設計作者"
    course_project ||--o{ design_version : "作業歷程"
    design_version ||--o{ design_version_part : "完整內容或差異分段"
    verification {
        text id PK
        text identifier
        integer expiresAt
    }
```

| 資料表                    | 識別、內容及主要存取方式                                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`                    | `id` 主鍵、email 唯一。姓名、驗證狀態、角色、停權、建立／更新時間及 `deleted`。`(deleted,createdAt)` 支援帳號列表，`(deleted,role,banned)` 支援有效管理員條件。                                                                                   |
| `account`                 | `id` 主鍵，以 `userId` 外鍵／索引連回 user。`providerId=credential` 的 password 欄保存雜湊。框架亦定義 provider 識別及 token 等欄。                                                                                                               |
| `session`                 | `id` 主鍵，token 唯一，`userId` 外鍵並有索引，含到期／建立／更新時間及連線相關欄位。支援依帳號批次撤銷。                                                                                                                                          |
| `verification`            | 框架驗證記錄，含 identifier、value、到期及時間戳，identifier 有索引。                                                                                                                                                                             |
| `course_project`          | `id` 主鍵，`data` JSON 保存 id、title、dueDate、points、content。`project_index` 獨立排序，另有 created_by、created_at、deleted。僅有效且序號大於零時強制序號唯一。`(deleted,project_index,id)` 支援清單。                                        |
| `project_attachment`      | `(project_id,attachment_id)` 複合主鍵，name、size、deleted。`(deleted,project_id,name,attachment_id,size)` 索引涵蓋目錄所需欄位，可直接依專案、檔名、ID 列出。                                                                                    |
| `project_attachment_part` | 主鍵為 `(project_id,attachment_id,part)`。上傳位元組每 384 KiB 切段後轉 Base64 存 content，空檔僅需中繼資料。下載以 LEFT JOIN 按 part 重組，確保空檔也可取回。                                                                                    |
| `personal_workspace`      | `revision` 為 UUID 主鍵，`(project_id,user_id)` 唯一，另有 `updated_at`、`history_version` 與單欄 user_id 索引。升級前的舊列可為 null，下一次成功寫入時核對並填入歷程版號。工作區與專案的有效性由查詢條件檢查。每次成功寫入以新版本取代舊版。     |
| `personal_workspace_part` | `(revision,part)` 複合主鍵，content 保存 JSON 字串片段。每段最多 384 KiB，以 UTF-8 位元組計算且不切斷代理對。依 part 串接解析後再次驗證 C4。                                                                                                      |
| `design_version`          | 每個帳號與專案的全域 `version` 自 1 連續編號。記錄編輯時間、可空白的工作區開啟識別 `editing_session`、快照標記和 `changed_fields`（1 為 README、2 為 C4、3 為兩者）。內容以相鄰狀態比對，復原、重做和清空均保留，只改時間或 Repo 不增加設計版本。 |
| `design_version_part`     | 以 `(id,part)` 保存 UTF-8 分段。補存舊草稿、第 1、33、65… 版或差異 JSON 超過 32,768 個 UTF-16 單位時寫完整設計。其餘只記錄 README／模型 JSON 的替換位置、刪除長度及插入文字。讀取任一版從最近完整快照依序套用最多 31 次差異。                     |

附件的專案外鍵、附件分段的複合外鍵，以及帳號／工作區／分段的外鍵均設 `ON DELETE CASCADE`。管理介面的軟刪除採 UPDATE，故不觸發實體刪除的級聯。工作區的版本更替則真的刪除舊 revision，連帶移除舊分段，整批寫入失敗會回滾。[業務 schema](db/schema.ts) · [含驗證資料表及索引的 migration](db/migrations/20261125030959_futuristic_reptil.sql)

上線前依序套用 migration，並一起更新工作區寫入服務。歷程版號檢查啟用後，舊版服務的草稿寫入會失敗。歷程 migration 按原儲存時間與原分段建立既有作業的第 1 版。新建且尚無儲存紀錄的工作區在首次設計變動後才有版本。修改類型 migration 從既有差異回填標記。舊完整快照在讀取清單時與前版比對，空白初始快照不列入分頁版數。原始版號、內容與時間保留。舊制度下已遭覆寫的中間草稿，需要當時的獨立備份才能核實。[設計歷程 migration](db/migrations/20261126111819_cynical_luke_cage.sql) · [修改類型 migration](db/migrations/20261127165852_giant_morlun.sql) · [工作區歷程版號檢查](db/migrations/20261128030852_overrated_crystal.sql) · [編輯階段欄位](db/migrations/20261128053849_goofy_the_stranger.sql) · [儲存與回讀實作](server/workspaces/history.ts)

<a id="build"></a>

## 7. 建置、部署與查證入口

| 環節          | 專案中的實作                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 工具鏈        | `package.json` 宣告 Node `^26.13.1` 與 pnpm `^12.23.0`。`pnpm-workspace.yaml` 的 catalog 對齊 Vite 與 Vite+，`pnpm-lock.yaml` 鎖定安裝版本。`tsconfig.json` 開啟 strict 並定義前後端共用的路徑別名。                                                         |
| 開發及建置    | `pnpm run Prepare` 執行 Vite+ 設定及 `void prepare`，產生 `.void/` 型別與 Better Auth schema。`pnpm exec void db migrate` 套用本機資料表。`pnpm run Dev` 啟動，`pnpm run Build` 先檢查型別再建置，`pnpm run Preview` 預覽。                                  |
| 前端與 Worker | `vite.config.ts` 延遲載入 Void、Void React、React Compiler 與 Tailwind CSS 4 外掛。`void.config.ts` 設定 HTML、favicon 與 Cloudflare 目標，Worker 名為 `cap`。產物包括用戶端資產與 Worker 輸出。`pnpm run Deploy` 呼叫 `void deploy --platform cloudflare`。 |
| 環境與初始化  | `env.ts` 宣告選填的伺服器端 `GITHUB_TOKEN`。未配置時影響 Repo 同步，其餘工作區存取獨立運作。本機與遠端 D1 分別套用 migration 及初始管理員 SQL。`Admin:prepare` 只產生 SQL，`Admin:apply` 對指定的本機 SQL 執行套用。                                         |
| 品質檢查      | `pnpm run Check` 整合格式、lint 與型別檢查，另有 `Fmt`、`Lint`、`Typecheck`。`.vite-hooks/pre-commit` 執行 `vp staged`。`pnpm run Test` 與 `Test:watch` 使用 Node 測試環境。另外兩支整合腳本直接連本機服務。詳見 [測試清冊與執行條件](Test.md)。             |
