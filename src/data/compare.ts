import type { Lang } from './site';

export interface CompareRow {
  dimension: Record<Lang, string>;
  solen: Record<Lang, string>;
  idm: Record<Lang, string>;
  fdm: Record<Lang, string>;
  downie: Record<Lang, string>;
  re: Record<Lang, string>;
  qbit: Record<Lang, string>;
  motrixGopeed: Record<Lang, string>;
}

export interface BenchmarkRow {
  sample: Record<Lang, string>;
  hsM3u8: Record<Lang, string>;
  re: Record<Lang, string>;
  note: Record<Lang, string>;
}

export interface ToolProfile {
  name: string;
  version: string;
  scope: Record<Lang, string>;
  strengths: Record<Lang, string>;
  whenSolenFits: Record<Lang, string>;
}

export interface BoundaryItem {
  area: Record<Lang, string>;
  status: Record<Lang, string>;
  detail: Record<Lang, string>;
}

export const COMPARE_META = {
  auditDate: '2026-12-17',
  alignedDate: '2026-12-20',
  platform: 'macOS 27.0 ARM64 (Apple Silicon)',
  hsM3u8Ref: 'hs-m3u8 main 23083a4 · Rust Core 0.3.3',
  reRef: 'N_m3u8DL-RE v0.6.0-beta (build 20260628, osx-arm64)',
  sampleSha256: 'f5678ab4144bfdda2489481025757b1eb1fda333d31438b4c352a6b7b82ec2d4',
} as const;

export const COMPARE_MATRIX: CompareRow[] = [
  {
    dimension: {
      en: 'Platforms & UI stack',
      zh: '支持平台与界面架构',
      'zh-hant': '支援平台與介面架構',
    },
    solen: {
      en: 'macOS, Windows, Linux · Native Rust + GPUI (MIT)',
      zh: 'macOS / Windows / Linux · 原生 Rust + GPUI（MIT 开源）',
      'zh-hant': 'macOS / Windows / Linux · 原生 Rust + GPUI（MIT 開源）',
    },
    idm: {
      en: 'Windows only · Native Win32 (Paid)',
      zh: '仅 Windows · 原生 Win32（付费闭源）',
      'zh-hant': '僅 Windows · 原生 Win32（付費閉源）',
    },
    fdm: {
      en: 'Windows, macOS, Linux, Android · Qt (Freeware)',
      zh: 'Win / macOS / Linux / Android · Qt（免费闭源）',
      'zh-hant': 'Win / macOS / Linux / Android · Qt（免費閉源）',
    },
    downie: {
      en: 'macOS only · Native AppKit (Paid)',
      zh: '仅 macOS · 原生 AppKit（付费闭源）',
      'zh-hant': '僅 macOS · 原生 AppKit（付費閉源）',
    },
    re: {
      en: 'Win, macOS, Linux · .NET CLI (MIT)',
      zh: 'Win / macOS / Linux · .NET 命令行（MIT）',
      'zh-hant': 'Win / macOS / Linux · .NET 命令列（MIT）',
    },
    qbit: {
      en: 'Win, macOS, Linux · C++ / Qt (GPLv2)',
      zh: 'Win / macOS / Linux · C++ / Qt（GPLv2）',
      'zh-hant': 'Win / macOS / Linux · C++ / Qt（GPLv2）',
    },
    motrixGopeed: {
      en: 'Cross-platform · Motrix 2 (Electron/Rust) / Gopeed 2 (Flutter/Go)',
      zh: '跨平台 · Motrix 2（独立核心）/ Gopeed 2（Flutter + Go）',
      'zh-hant': '跨平台 · Motrix 2（獨立核心）／ Gopeed 2（Flutter + Go）',
    },
  },
  {
    dimension: {
      en: 'Web video, HLS/DASH & trailer isolation',
      zh: '网页视频、HLS/DASH 与正片识别',
      'zh-hant': '網頁影片、HLS/DASH 與正片辨識',
    },
    solen: {
      en: 'Built-in browser + extension + hs-m3u8 engine; separates trailers, pairs split A/V, remuxes MP4/MKV',
      zh: '内置网页 + 扩展 + hs-m3u8 引擎；剥离独立预告、配对分离音画、无损封装 MP4/MKV',
      'zh-hant': '內建網頁 + 擴充功能 + hs-m3u8 引擎；分離獨立預告、配對分離影音、無損封裝 MP4/MKV',
    },
    idm: {
      en: 'Browser video grabber; strong on Windows HTTP/HLS capture',
      zh: '成熟浏览器嗅探悬浮条，Windows 下网页流捕获覆盖广',
      'zh-hant': '成熟瀏覽器嗅探懸浮列，Windows 網頁串流擷取涵蓋廣',
    },
    fdm: {
      en: 'Basic video URL support via add-ons; less focused on split HLS/DASH tracks',
      zh: '依赖附加组件支持基础视频下载，不做深度分轨控制',
      'zh-hant': '透過附加元件支援基本影片下載，不著重深度分軌控制',
    },
    downie: {
      en: 'Strong macOS video UX, User-Guided Extraction, multi-subtitle & FLV live',
      zh: 'macOS 视频体验标杆，支持用户引导提取、多字幕与 FLV 直播',
      'zh-hant': 'macOS 影片體驗標竿，支援使用者引導擷取、多字幕與 FLV 直播',
    },
    re: {
      en: 'Specialist CLI for complex HLS/DASH/MSS track selection, multi-Period & muxing',
      zh: '专业流媒体 CLI 基准，复杂选轨、多 Period 与外部混流能力强',
      'zh-hant': '專業串流 CLI 基準，複雜選軌、多 Period 與外部混流能力強',
    },
    qbit: {
      en: 'Not designed for web video',
      zh: '不面向网页视频场景',
      'zh-hant': '不面向網頁影片情境',
    },
    motrixGopeed: {
      en: 'Gopeed 2 adds FFmpeg muxing via extensions; Motrix focuses on HTTP/BT',
      zh: 'Gopeed 2 借扩展支持 FFmpeg 合并；Motrix 主攻 HTTP/BT',
      'zh-hant': 'Gopeed 2 透過擴充支援 FFmpeg 合併；Motrix 主攻 HTTP/BT',
    },
  },
  {
    dimension: {
      en: 'Expired link refresh & resume safety',
      zh: '签名直链过期换源与防串文件',
      'zh-hant': '簽章連結過期換源與防錯檔',
    },
    solen: {
      en: 'In-place URL/cURL rebind with length, boundary & sampled checks; hard-rejects mismatched files',
      zh: '原任务直接换址/贴 cURL，经体积与边界核验后原地续传；内容不符硬拒绝保护旧进度',
      'zh-hant': '原任務直接換址／貼上 cURL，經容量與邊界驗證後原地續傳；內容不符嚴格拒絕以保護原進度',
    },
    idm: {
      en: 'Mature “Refresh Download Address” workflow returning to source page',
      zh: '经典的「刷新下载地址」回原站续传体验',
      'zh-hant': '經典的「重新整理下載位址」回原站續傳流程',
    },
    fdm: {
      en: 'Supports updating download URL manually',
      zh: '支持手动修改任务下载地址后继续',
      'zh-hant': '支援手動修改任務下載網址後繼續',
    },
    downie: {
      en: 'Re-extracts from video page; not a general large-file manager',
      zh: '针对视频页重新解析；不面向通用大文件换源',
      'zh-hant': '針對影片頁面重新解析；不面向一般大型檔案換源',
    },
    re: {
      en: 'Segment-level resume via fixed save-name; CLI re-run',
      zh: '固定输出名可复用已下分片，需命令行重跑',
      'zh-hant': '固定輸出檔名可沿用已下載分段，需重新執行指令',
    },
    qbit: {
      en: 'Piece-level SHA-1/SHA-256 verification inherent to BitTorrent',
      zh: 'BitTorrent 协议原生分块哈希校验',
      'zh-hant': 'BitTorrent 協定原生區塊雜湊驗證',
    },
    motrixGopeed: {
      en: 'Standard HTTP range resume; extension-defined refresh in Gopeed',
      zh: '标准 HTTP 断点续传；Gopeed 可由扩展定制刷新',
      'zh-hant': '標準 HTTP 斷點續傳；Gopeed 可由擴充自訂更新邏輯',
    },
  },
  {
    dimension: {
      en: 'Plugin ecosystem & OS sandboxing',
      zh: '插件生态与 OS 沙盒隔离',
      'zh-hant': '外掛生態與 OS 沙箱隔離',
    },
    solen: {
      en: 'Protocol v2 native UI (GitHub, Hugging Face, Telegram, yt-dlp); Seatbelt / Landlock / Restricted Token',
      zh: '协议 v2 原生界面（GitHub / Hugging Face / Telegram / yt-dlp）；三端 OS 沙盒隔离',
      'zh-hant': '協定 v2 原生介面（GitHub / Hugging Face / Telegram / yt-dlp）；三平台 OS 沙箱隔離',
    },
    idm: {
      en: 'No third-party plugin SDK',
      zh: '无开放插件生态',
      'zh-hant': '無開放外掛生態',
    },
    fdm: {
      en: 'Closed add-on model',
      zh: '封闭附加组件体系',
      'zh-hant': '封閉附加元件架構',
    },
    downie: {
      en: 'Built-in site extractors maintained by developer',
      zh: '由作者集中维护内置站点解析器',
      'zh-hant': '由開發者集中維護內建網站解析器',
    },
    re: {
      en: 'CLI tool composed by external scripts',
      zh: '纯命令行工具，由外部脚本组合调用',
      'zh-hant': '純命令列工具，由外部腳本組合呼叫',
    },
    qbit: {
      en: 'Python search plugins (unsandboxed)',
      zh: 'Python 搜索插件（无 OS 沙盒）',
      'zh-hant': 'Python 搜尋外掛（無 OS 沙箱）',
    },
    motrixGopeed: {
      en: 'Gopeed JS extension SDK with WebView session; Motrix 2 plugin isolation',
      zh: 'Gopeed 提供 JS 扩展与独立 WebView；Motrix 2 引入插件隔离',
      'zh-hant': 'Gopeed 提供 JS 擴充與獨立 WebView；Motrix 2 導入外掛隔離',
    },
  },
  {
    dimension: {
      en: 'BitTorrent & seeding controls',
      zh: 'BitTorrent 与高级做种管理',
      'zh-hant': 'BitTorrent 與進階做種管理',
    },
    solen: {
      en: 'File picker, diagnostics, ratio/time seeding limits; long-tail tracker/RSS rules not yet in scope',
      zh: '支持选文件、连接诊断与分享率/时长停种；长尾高级做种与 RSS 订阅非当前重点',
      'zh-hant': '支援選取檔案、連線診斷與分享率／時間停種；長尾進階做種與 RSS 訂閱非目前重點',
    },
    idm: {
      en: 'No BitTorrent support',
      zh: '不支持 BitTorrent',
      'zh-hant': '不支援 BitTorrent',
    },
    fdm: {
      en: 'Built-in BitTorrent support',
      zh: '内置基础 BitTorrent 支持',
      'zh-hant': '內建基本 BitTorrent 支援',
    },
    downie: {
      en: 'No BitTorrent support',
      zh: '不支持 BitTorrent',
      'zh-hant': '不支援 BitTorrent',
    },
    re: {
      en: 'No BitTorrent support',
      zh: '不支持 BitTorrent',
      'zh-hant': '不支援 BitTorrent',
    },
    qbit: {
      en: 'Industry benchmark: sequential, first/last piece, force recheck, RSS, tags, WebUI API',
      zh: '行业标杆：顺序下载、首尾块优先、强制复核、RSS 规则、分类标签与完整 WebUI',
      'zh-hant': '業界標竿：順序下載、首尾區塊優先、強制重檢、RSS 規則、分類標籤與完整 WebUI',
    },
    motrixGopeed: {
      en: 'Built-in BT support in both; Motrix offers Server image',
      zh: '均内置 BT 下载；Motrix 另提供 Server 镜像',
      'zh-hant': '皆內建 BT 下載；Motrix 另提供 Server 映像檔',
    },
  },
  {
    dimension: {
      en: 'Browser extension & automation',
      zh: '浏览器扩展与脚本自动化',
      'zh-hant': '瀏覽器擴充功能與腳本自動化',
    },
    solen: {
      en: 'Chrome/Edge/Firefox extension (Native Messaging) + local WebSocket JSON-RPC',
      zh: 'Chrome / Edge / Firefox 扩展（Native Messaging）+ 本机 WebSocket JSON-RPC',
      'zh-hant': 'Chrome / Edge / Firefox 擴充功能（Native Messaging）+ 本機 WebSocket JSON-RPC',
    },
    idm: {
      en: 'Store extensions + Windows COM/CLI; mature multi-queue scheduler',
      zh: '全商店扩展 + 多队列定时调度，开箱即用',
      'zh-hant': '全商店擴充功能 + 多佇列排程，開箱即用',
    },
    fdm: {
      en: 'Store extensions + remote control & scheduler',
      zh: '商店扩展 + 定时限速与远程控制',
      'zh-hant': '商店擴充功能 + 排程限速與遠端控制',
    },
    downie: {
      en: 'Safari/Chrome/Firefox extensions + AppleScript/URL scheme',
      zh: 'Safari / Chrome / Firefox 扩展 + macOS 自动化',
      'zh-hant': 'Safari / Chrome / Firefox 擴充功能 + macOS 自動化',
    },
    re: {
      en: 'Scriptable CLI by design; no browser extension',
      zh: '天生适合脚本编排；无浏览器扩展',
      'zh-hant': '天生適合腳本編排；無瀏覽器擴充功能',
    },
    qbit: {
      en: 'Rich WebUI REST API + community browser extensions',
      zh: '成熟 WebUI API + 社区浏览器扩展',
      'zh-hant': '成熟 WebUI API + 社群瀏覽器擴充功能',
    },
    motrixGopeed: {
      en: 'Gopeed REST API & Webhook; Motrix MDXP control & Server',
      zh: 'Gopeed 提供 API 与 Webhook；Motrix 提供 MDXP 控制协议',
      'zh-hant': 'Gopeed 提供 API 與 Webhook；Motrix 提供 MDXP 控制協定',
    },
  },
];

export const STREAMING_BENCHMARKS: BenchmarkRow[] = [
  {
    sample: {
      en: 'Standard HLS (12s, 25 fps)',
      zh: '普通 HLS（12 秒，25 fps）',
      'zh-hant': '一般 HLS（12 秒，25 fps）',
    },
    hsM3u8: {
      en: '300 frames (exact)',
      zh: '300 帧（完整一致）',
      'zh-hant': '300 幀（完整一致）',
    },
    re: {
      en: '300 frames (exact)',
      zh: '300 帧（完整一致）',
      'zh-hant': '300 幀（完整一致）',
    },
    note: {
      en: 'Tie across all 3 runs.',
      zh: '三轮实测持平。',
      'zh-hant': '三輪實測持平。',
    },
  },
  {
    sample: {
      en: 'DASH with two separate audio tracks',
      zh: 'DASH 独立双音轨',
      'zh-hant': 'DASH 獨立雙音軌',
    },
    hsM3u8: {
      en: '400 Hz & 800 Hz tracks preserved',
      zh: '400 Hz、800 Hz 双音轨完整保留',
      'zh-hant': '400 Hz、800 Hz 雙音軌完整保留',
    },
    re: {
      en: '400 Hz & 800 Hz tracks preserved',
      zh: '400 Hz、800 Hz 双音轨完整保留',
      'zh-hant': '400 Hz、800 Hz 雙音軌完整保留',
    },
    note: {
      en: 'Tie across all 3 runs.',
      zh: '三轮实测持平。',
      'zh-hant': '三輪實測持平。',
    },
  },
  {
    sample: {
      en: 'Two audio tracks muxed inside one TS',
      zh: '同一 TS 内双音轨',
      'zh-hant': '同一 TS 內雙音軌',
    },
    hsM3u8: {
      en: '400 Hz only in Core 0.3.3 main (second track listed unused)',
      zh: 'Core 0.3.3 主干仅合入 400 Hz（另一路列入 unused）',
      'zh-hant': 'Core 0.3.3 主幹僅併入 400 Hz（另一軌列為 unused）',
    },
    re: {
      en: 'Both 400 Hz & 800 Hz preserved',
      zh: '400 Hz、800 Hz 双轨均保留',
      'zh-hant': '400 Hz、800 Hz 雙軌皆保留',
    },
    note: {
      en: 'Gap in Core 0.3.3 main; fixed in track-selection dev branch and scheduled for desktop 0.8.0.',
      zh: 'Core 0.3.3 主干差距项；选轨开发分支已修复，排入桌面端 0.8.0 整合验收。',
      'zh-hant': 'Core 0.3.3 主幹差距項；選軌開發分支已修復，排入桌面端 0.8.0 整合驗收。',
    },
  },
  {
    sample: {
      en: 'Clip range 3s – 7s (keyframe aligned)',
      zh: '截取 3 至 7 秒（关键帧对齐）',
      'zh-hant': '擷取 3 至 7 秒（關鍵影格對齊）',
    },
    hsM3u8: {
      en: 'Frames 75–174 (exact requested window)',
      zh: '第 75–174 帧（与请求区间一致）',
      'zh-hant': '第 75–174 幀（與請求區間一致）',
    },
    re: {
      en: 'Frames 100–199 (shifted 1 second late)',
      zh: '第 100–199 帧（整体晚 1 秒）',
      'zh-hant': '第 100–199 幀（整體晚 1 秒）',
    },
    note: {
      en: 'RE selects ranges at segment granularity; engine-level test only (desktop clip UI slated for 0.8.0).',
      zh: 'RE 按分片粒度选区间；此处为引擎层复测（桌面端裁切界面排入 0.8.0）。',
      'zh-hant': 'RE 以分段粒度選取區間；此處僅為引擎層複測（桌面端裁切介面排入 0.8.0）。',
    },
  },
  {
    sample: {
      en: 'Segment #3 truncated mid-packet',
      zh: '第三片按包内截断',
      'zh-hant': '第三段於封包內截斷',
    },
    hsM3u8: {
      en: 'Retries segment #3 only · 300 frames',
      zh: '仅重取第三片 · 完整 300 帧',
      'zh-hant': '僅重抓第三段 · 完整 300 幀',
    },
    re: {
      en: 'Exit code 0 · 275 frames delivered',
      zh: '退出码 0 · 实得 275 帧（缺 25 帧）',
      'zh-hant': '結束碼 0 · 實得 275 幀（缺 25 幀）',
    },
    note: {
      en: 'Both reported 12.032s container duration; frame-level verification caught the missing 25 frames.',
      zh: '成品元数据均显示 12.032 秒，逐帧核对才检出缺失 25 帧。',
      'zh-hant': '成品中繼資料皆顯示 12.032 秒，逐幀比對才檢出缺失 25 幀。',
    },
  },
  {
    sample: {
      en: 'Segment #3 truncated at TS packet boundary',
      zh: '第三片按包边界截断',
      'zh-hant': '第三段於 TS 封包邊界截斷',
    },
    hsM3u8: {
      en: 'Retries segment #3 only · 300 frames',
      zh: '仅重取第三片 · 完整 300 帧',
      'zh-hant': '僅重抓第三段 · 完整 300 幀',
    },
    re: {
      en: 'Exit code 0 · 275 frames delivered',
      zh: '退出码 0 · 实得 275 帧（缺 25 帧）',
      'zh-hant': '結束碼 0 · 實得 275 幀（缺 25 幀）',
    },
    note: {
      en: 'Consistent across all 3 runs on loopback HTTP (concurrency 6, MKV).',
      zh: '本机回环 HTTP（并发 6、MKV）三轮结果完全一致。',
      'zh-hant': '本機迴路 HTTP（並行 6、MKV）三輪結果完全一致。',
    },
  },
  {
    sample: {
      en: 'Segment #3 returns an HTML error page',
      zh: '第三片返回 HTML 错误页',
      'zh-hant': '第三段回傳 HTML 錯誤頁',
    },
    hsM3u8: {
      en: 'Raises IntegrityError · refuses to deliver broken file',
      zh: '报 IntegrityError · 拒绝交付损坏成品',
      'zh-hant': '回報 IntegrityError · 拒絕輸出損毀成品',
    },
    re: {
      en: 'Logs corruption warning, exit code 0 · 250 frames',
      zh: '日志提示损坏但退出码 0 · 实得 250 帧',
      'zh-hant': '日誌提示損毀但結束碼 0 · 實得 250 幀',
    },
    note: {
      en: 'Strict failure prevents silent corruption in unattended batches.',
      zh: '严格失败机制可防止无人值守批次静默产出残片。',
      'zh-hant': '嚴格失敗機制可避免無人值守批次靜默產出缺損檔案。',
    },
  },
];

export const TOOL_PROFILES: ToolProfile[] = [
  {
    name: 'IDM',
    version: '6.43 Build 20',
    scope: {
      en: 'Direct competitor · Windows',
      zh: '直接竞品 · Windows',
      'zh-hant': '直接競品 · Windows',
    },
    strengths: {
      en: 'Decades-refined Windows browser integration, mature Refresh Download Address workflow, and multi-queue scheduling.',
      zh: 'Windows 浏览器接管与悬浮嗅探极成熟，「刷新下载地址」与多队列定时调度历经多年打磨。',
      'zh-hant': 'Windows 瀏覽器接管與懸浮嗅探極為成熟，「重新整理下載位址」與多佇列排程歷經多年打磨。',
    },
    whenSolenFits: {
      en: 'Choose Solen if you want open-source MIT software across macOS/Windows/Linux, BitTorrent in the same queue, or sandboxed GitHub/Hugging Face/Telegram plugins.',
      zh: '需要跨 macOS / Windows / Linux 开源方案、与 BT 共用同一队列，或使用沙盒插件原生浏览 GitHub / Hugging Face / Telegram 时更适合 Solen。',
      'zh-hant': '需要跨 macOS / Windows / Linux 開源方案、與 BT 共用同一佇列，或透過沙箱外掛原生瀏覽 GitHub / Hugging Face / Telegram 時更適合 Solen。',
    },
  },
  {
    name: 'FDM',
    version: '6.37.0.7199',
    scope: {
      en: 'Direct competitor · Everyday cross-platform',
      zh: '直接竞品 · 日常跨平台',
      'zh-hant': '直接競品 · 日常跨平台',
    },
    strengths: {
      en: 'Broad everyday feature set including Android app, built-in scheduler, traffic profiles, and remote control.',
      zh: '日常功能全面，涵盖 Android 客户端、定时与流量模式、媒体预览及远程控制。',
      'zh-hant': '日常功能完整，涵蓋 Android 用戶端、排程與流量模式、媒體預覽及遠端控制。',
    },
    whenSolenFits: {
      en: 'Choose Solen when you want fully open-source code, strict HLS/DASH segment integrity checks, and OS-sandboxed site plugins.',
      zh: '看重完全开源、无闭源附加组件、更严格的 HLS/DASH 抗损封装以及 OS 沙盒插件生态时更适合 Solen。',
      'zh-hant': '重視完全開源、無閉源附加元件、更嚴格的 HLS/DASH 抗損封裝及 OS 沙箱外掛生態時更適合 Solen。',
    },
  },
  {
    name: 'Downie 4',
    version: '4.13.9',
    scope: {
      en: 'Video UX benchmark · macOS',
      zh: '视频体验标杆 · macOS',
      'zh-hant': '影片體驗標竿 · macOS',
    },
    strengths: {
      en: 'Best-in-class macOS video polish, User-Guided Extraction, multi-subtitle label matching, and HTTP-FLV live support.',
      zh: 'macOS 视频下载体验标杆，用户引导提取、多字幕标签匹配与 HTTP-FLV 直播支持非常省心。',
      'zh-hant': 'macOS 影片下載體驗標竿，使用者引導擷取、多字幕標籤比對與 HTTP-FLV 直播支援相當省心。',
    },
    whenSolenFits: {
      en: 'Choose Solen if you also download large files, models, and torrents across platforms, or prefer free open-source tooling.',
      zh: '需要同时管理大文件、AI 模型、BT 种子，或在 Windows / Linux 与 macOS 间保持统一工作流时更适合 Solen。',
      'zh-hant': '需要同時管理大型檔案、AI 模型、BT 種子，或在 Windows / Linux 與 macOS 間維持一致工作流程時更適合 Solen。',
    },
  },
  {
    name: 'N_m3u8DL-RE',
    version: 'v0.6.0-beta (20260628)',
    scope: {
      en: 'Streaming CLI benchmark',
      zh: '专业流媒体 CLI 基准',
      'zh-hant': '專業串流 CLI 基準',
    },
    strengths: {
      en: 'Deep command-line control over complex multi-Period DASH, external track muxing, and live recording automation.',
      zh: '复杂多 Period DASH、外部轨道混流与命令行直播自动化领域的专业标杆。',
      'zh-hant': '複雜多 Period DASH、外部軌道混流與命令列直播自動化領域的專業標竿。',
    },
    whenSolenFits: {
      en: 'Choose Solen for a visual desktop workflow with built-in browser detection and strict segment truncation recovery; keep RE if you need CLI multi-Period scripts today.',
      zh: '需要图形界面选片、浏览器扩展交接与更严格的分片截断重取时适合 Solen；当前需复杂多 Period 命令行脚本仍推荐 RE。',
      'zh-hant': '需要圖形介面選片、瀏覽器擴充接管與更嚴格的分段截斷重抓時適合 Solen；目前需要複雜多 Period 命令列腳本仍建議使用 RE。',
    },
  },
  {
    name: 'qBittorrent',
    version: '5.3.1',
    scope: {
      en: 'BitTorrent specialist',
      zh: 'BT 与磁力专项标杆',
      'zh-hant': 'BT 與磁力專項標竿',
    },
    strengths: {
      en: 'Unmatched BitTorrent depth: sequential & first/last piece priority, force recheck, RSS auto-download, tags, and mature WebUI API.',
      zh: 'BT 领域无可替代的深度：顺序与首尾块优先、强制复核、RSS 追种、分类标签与完整 WebUI API。',
      'zh-hant': 'BT 領域無可取代的深度：順序與首尾區塊優先、強制重檢、RSS 自動訂閱、分類標籤與完整 WebUI API。',
    },
    whenSolenFits: {
      en: 'Solen covers everyday torrent file picking and diagnostics in the same queue as web videos and HTTP files; keep qBittorrent for heavy PT seeding or RSS farms.',
      zh: '日常磁力选文件与 HTTP/视频统一排队可用 Solen；重度 PT 保种、数百任务长期做种与复杂 RSS 规则仍应使用 qBittorrent。',
      'zh-hant': '日常磁力選檔與 HTTP／影片統一排隊可使用 Solen；重度 PT 保種、數百任務長期做種與複雜 RSS 規則仍應使用 qBittorrent。',
    },
  },
  {
    name: 'Motrix / Gopeed',
    version: 'Motrix 2.6.1 · Gopeed 2.0.0',
    scope: {
      en: 'Open-source modern downloaders',
      zh: '现代开源下载器',
      'zh-hant': '現代開源下載器',
    },
    strengths: {
      en: 'Motrix 2 brings Server deployment and v1 migration; Gopeed 2 offers a lightweight JS extension SDK, REST API, and Webhook.',
      zh: 'Motrix 2 提供独立核心与 Server 镜像；Gopeed 2 具备轻量的 JS 扩展体系、REST API 与 Webhook。',
      'zh-hant': 'Motrix 2 提供獨立核心與 Server 映像檔；Gopeed 2 具備輕量 JS 擴充架構、REST API 與 Webhook。',
    },
    whenSolenFits: {
      en: 'Choose Solen for native Rust/GPUI rendering, deep HLS/DASH stream selection with built-in browser fallback, and OS-level Seatbelt/Landlock/Restricted Token plugin sandboxing.',
      zh: '需要原生 Rust/GPUI 界面、内置网页与流媒体深度选轨，以及 OS 级沙盒隔离的声明式原生插件体验时更适合 Solen。',
      'zh-hant': '需要原生 Rust/GPUI 介面、內建網頁與串流深度選軌，以及 OS 層級沙箱隔離的宣告式原生外掛體驗時更適合 Solen。',
    },
  },
];

export const HONEST_BOUNDARIES: BoundaryItem[] = [
  {
    area: {
      en: 'Advanced HLS/DASH clip UI, same-TS dual audio & track backfill',
      zh: '桌面端片段裁切、同 TS 双音轨与按轨补下',
      'zh-hant': '桌面端片段裁切、同 TS 雙音軌與按軌補下',
    },
    status: {
      en: 'Roadmap · v0.8.0',
      zh: '规划中 · v0.8.0',
      'zh-hant': '規劃中 · v0.8.0',
    },
    detail: {
      en: 'Core 0.3.3 main still drops the second audio track inside a single TS container (fixed in the engine dev branch). Desktop clip selection and subtitle/audio backfill without re-fetching video are scheduled for 0.8.0.',
      zh: 'Core 0.3.3 主干对同一 TS 内双音轨仅合入一路（引擎开发分支已修复）；桌面端可视化裁切与不重下视频的按轨补字幕排入 0.8.0。',
      'zh-hant': 'Core 0.3.3 主幹對同一 TS 內雙音軌僅併入一軌（引擎開發分支已修復）；桌面端視覺化裁切與不重下影片的按軌補字幕排入 0.8.0。',
    },
  },
  {
    area: {
      en: 'HTTP-FLV long live recording & standalone transcoding queue',
      zh: 'HTTP-FLV 长直播与独立转码压缩队列',
      'zh-hant': 'HTTP-FLV 長直播與獨立轉碼壓縮佇列',
    },
    status: {
      en: 'Roadmap · v0.8.x',
      zh: '规划中 · v0.8.x',
      'zh-hant': '規劃中 · v0.8.x',
    },
    detail: {
      en: 'Current releases focus on HLS/DASH live recording and lossless MP4/MKV remuxing. HTTP-FLV streams and optional lossy compression presets are planned for 0.8.x.',
      zh: '当前正式版专注 HLS/DASH 直播与无损 MP4/MKV 封装；HTTP-FLV 直播与可选转码压缩预设排入 0.8.x。',
      'zh-hant': '目前正式版專注於 HLS/DASH 直播與無損 MP4/MKV 封裝；HTTP-FLV 直播與可選轉碼壓縮預設排入 0.8.x。',
    },
  },
  {
    area: {
      en: 'Browser extension store listings & Safari / Linux distribution',
      zh: '浏览器扩展商店上架、Safari 与 Linux 分发',
      'zh-hant': '瀏覽器擴充商店上架、Safari 與 Linux 分發',
    },
    status: {
      en: 'Chrome, Edge & Firefox live',
      zh: 'Chrome / Edge / Firefox 三家商店已上架',
      'zh-hant': 'Chrome / Edge / Firefox 三家商店已上架',
    },
    detail: {
      en: 'Chrome Web Store, Microsoft Edge Add-ons, and Firefox Add-ons (AMO) are all live with official one-click install and auto-updates, with signed offline packages also available; Safari extension and broader Linux packaging are scheduled for 0.7.10.',
      zh: 'Chrome 应用商店、Microsoft Edge 官方商店与 Firefox Add-ons（AMO）均已正式上架并支持自动更新，同时保留离线包与签名 XPI 备用；Safari 扩展与更多 Linux 分发渠道排入 0.7.10。',
      'zh-hant': 'Chrome 線上應用程式商店、Microsoft Edge 官方商店與 Firefox Add-ons（AMO）皆已正式上架並支援自動更新，同時保留離線套件與簽署 XPI 備用；Safari 擴充功能與更多 Linux 分發管道排入 0.7.10。',
    },
  },
  {
    area: {
      en: 'Windows Authenticode code signing',
      zh: 'Windows Authenticode 代码签名',
      'zh-hant': 'Windows Authenticode 程式碼簽章',
    },
    status: {
      en: 'Deferred until community threshold',
      zh: '暂未签名 · 附 SHA256SUMS + minisign',
      'zh-hant': '暫未簽署 · 附 SHA256SUMS + minisign',
    },
    detail: {
      en: 'macOS builds are signed and notarized with Apple Developer ID. Windows builds currently rely on SHA256SUMS + minisign offline verification until open-source SignPath eligibility is met.',
      zh: 'macOS 正式包已接入 Apple Developer ID 签名公证；Windows 暂未签 Authenticode，提供完整 SHA256SUMS 与 minisign 离线核验。',
      'zh-hant': 'macOS 正式版已接入 Apple Developer ID 簽章與公證；Windows 暫未簽署 Authenticode，提供完整 SHA256SUMS 與 minisign 離線驗證。',
    },
  },
  {
    area: {
      en: 'Out of current scope: FTP, native mobile apps, cloud write/sync, DRM',
      zh: '不在当前范围：FTP、手机原生应用、网盘写入与 DRM',
      'zh-hant': '不在目前範圍：FTP、手機原生 App、雲端寫入與 DRM',
    },
    status: {
      en: 'Not planned / Out of scope',
      zh: '明确范围外',
      'zh-hant': '明確範圍外',
    },
    detail: {
      en: 'Solen does not bypass DRM, does not write or delete remote WebDAV/cloud files, and has no native iOS/Android client (remote submission to desktop/NAS is planned for 0.10.0).',
      zh: 'Solen 不支持绕过 DRM、不执行远端网盘写入/删除，亦无手机原生下载客户端（手机扫码远程提交至桌面/NAS 排入 0.10.0）。',
      'zh-hant': 'Solen 不支援繞過 DRM、不執行遠端雲端硬碟寫入／刪除，亦無手機原生下載 App（手機掃碼遠端提交至桌面／NAS 排入 0.10.0）。',
    },
  },
];
