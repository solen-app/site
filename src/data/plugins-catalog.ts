import type { Lang } from './site';

export interface OfficialPluginItem {
  id: string;
  name: string;
  status: 'available' | 'upcoming';
  versionLabel: Record<Lang, string>;
  sandboxed: boolean;
  sandboxBadge: Record<Lang, string>;
  permissionsLabel: Record<Lang, string>;
  protocolLabel: string;
  minHostVersion: string;
  summary: Record<Lang, string>;
  highlights: Record<Lang, string[]>;
  href: (basePluginsPath: string, repoUrl: string) => string;
  external: boolean;
  actionLabel: Record<Lang, string>;
}

export const OFFICIAL_PLUGINS: OfficialPluginItem[] = [
  {
    id: 'yt-dlp',
    name: 'yt-dlp',
    status: 'available',
    versionLabel: {
      en: 'Available · Follows upstream (stable / nightly)',
      zh: '已上架 · 自动跟进上游（stable / nightly）',
      'zh-hant': '已上架 · 自動跟進上游（stable / nightly）',
    },
    sandboxed: false,
    sandboxBadge: {
      en: 'Unsandboxed · browser-cookies declared',
      zh: '未启用文件沙盒 · 声明 browser-cookies',
      'zh-hant': '未啟用檔案沙箱 · 宣告 browser-cookies',
    },
    permissionsLabel: {
      en: 'Permissions: browser-cookies, any-host',
      zh: '权限：browser-cookies · any-host',
      'zh-hant': '權限：browser-cookies · any-host',
    },
    protocolLabel: 'Protocol v1 · Python + QuickJS',
    minHostVersion: '0.6.0+',
    summary: {
      en: 'Resolve multi-quality video formats, separate audio tracks, subtitles, and live streams across supported media sites with independent channel rollback.',
      zh: '解析主流音视频站点的多档清晰度、独立音轨、字幕与直播流，支持独立于桌面端的更新渠道切换与旧版回退。',
      'zh-hant': '解析主流影音網站的多檔畫質、獨立音軌、字幕與直播串流，支援獨立於桌面端的更新頻道切換與舊版回溯。',
    },
    highlights: {
      en: ['1,000+ media sites', 'Browser profile reading off by default', 'One-click previous version rollback'],
      zh: ['覆盖千余音视频站点', '默认关闭本机浏览器资料读取', '站点改版可一键换回上一版'],
      'zh-hant': ['支援千餘影音網站', '預設關閉本機瀏覽器設定檔讀取', '網站改版可一鍵切換回上一版'],
    },
    href: (base) => `${base}/yt-dlp`,
    external: false,
    actionLabel: {
      en: 'Setup & permissions',
      zh: '安装与权限说明',
      'zh-hant': '安裝與權限說明',
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    status: 'available',
    versionLabel: {
      en: 'Available · v0.1.0',
      zh: '已上架 · v0.1.0',
      'zh-hant': '已上架 · v0.1.0',
    },
    sandboxed: true,
    sandboxBadge: {
      en: 'OS Sandboxed · Seatbelt / Landlock / Restricted Token',
      zh: 'OS 沙盒隔离 · Seatbelt / Landlock / 受限令牌',
      'zh-hant': 'OS 沙箱隔離 · Seatbelt / Landlock / 受限權杖',
    },
    permissionsLabel: {
      en: 'Permissions: None (network only)',
      zh: '权限：无额外系统权限（仅联网）',
      'zh-hant': '權限：無額外系統權限（僅連線）',
    },
    protocolLabel: 'Protocol v2 · Native UI v2 · Stdlib Python',
    minHostVersion: '0.7.2+',
    summary: {
      en: 'Browse repository Releases across versions, filter installers by OS and CPU architecture, download branch/tag archives or Git LFS files, and auto-fill SHA-256 digests.',
      zh: '跨版本浏览仓库 Releases 并按系统与芯片架构筛选安装包，支持分支/标签源码归档、单文件与 Git LFS 直下，自动带入 SHA-256 校验值。',
      'zh-hant': '跨版本瀏覽儲存庫 Releases 並依作業系統與晶片架構篩選安裝檔，支援分支／標籤原始碼封存、單檔與 Git LFS 直接下載，自動帶入 SHA-256 雜湊值。',
    },
    highlights: {
      en: ['OS & CPU arch asset filter', 'Auto Release digest & LFS SHA-256', 'Anonymous public download or optional PAT'],
      zh: ['按操作系统与芯片架构筛包', '自动带入 Release / LFS SHA-256', '公开仓免登录，可选 PAT 提额'],
      'zh-hant': ['依作業系統與晶片架構篩選檔案', '自動帶入 Release / LFS SHA-256', '公開儲存庫免登入，可選 PAT 提升配額'],
    },
    href: (_base, repo) => `${repo}/tree/main/plugins/github`,
    external: true,
    actionLabel: {
      en: 'Source & manifest',
      zh: '查看清单与源码',
      'zh-hant': '檢視清單與原始碼',
    },
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    status: 'available',
    versionLabel: {
      en: 'Available · v0.1.0',
      zh: '已上架 · v0.1.0',
      'zh-hant': '已上架 · v0.1.0',
    },
    sandboxed: true,
    sandboxBadge: {
      en: 'OS Sandboxed · Seatbelt / Landlock / Restricted Token',
      zh: 'OS 沙盒隔离 · Seatbelt / Landlock / 受限令牌',
      'zh-hant': 'OS 沙箱隔離 · Seatbelt / Landlock / 受限權杖',
    },
    permissionsLabel: {
      en: 'Permissions: None (network only)',
      zh: '权限：无额外系统权限（仅联网）',
      'zh-hant': '權限：無額外系統權限（僅連線）',
    },
    protocolLabel: 'Protocol v2 · Native UI v2 · Stdlib Python',
    minHostVersion: '0.7.2+',
    summary: {
      en: 'Browse open-source models and datasets, filter GGUF weights by quantization (Q4_K_M, Q8_0), pin 40-char commit revisions, and resume multi-GB LFS files with SHA-256 verification.',
      zh: '浏览开源模型与数据集文件树，按 GGUF 量化精度（Q4_K_M、Q8_0 等）筛选多选，锁定 40 位提交修订号，支持数十 GB 权重满速断点续传、LFS SHA-256 校验与自定义镜像端点。',
      'zh-hant': '瀏覽開源模型與資料集檔案樹，依 GGUF 量化精度（Q4_K_M、Q8_0 等）篩選多選，鎖定 40 字元提交修訂號，支援數十 GB 權重滿速斷點續傳、LFS SHA-256 驗證與自訂鏡像端點。',
    },
    highlights: {
      en: ['GGUF quantization filter', 'Pinned 40-char commit SHA & LFS SHA-256', 'Supports hf-mirror.com & gated tokens'],
      zh: ['GGUF 量化精度即时筛选', '锁定 40 位提交 SHA 与 LFS 摘要', '支持 hf-mirror.com 镜像与受限模型授权'],
      'zh-hant': ['GGUF 量化精度即時篩選', '鎖定 40 字元提交 SHA 與 LFS 摘要', '支援 hf-mirror.com 鏡像與受限模型授權'],
    },
    href: (_base, repo) => `${repo}/tree/main/plugins/huggingface`,
    external: true,
    actionLabel: {
      en: 'Source & manifest',
      zh: '查看清单与源码',
      'zh-hant': '檢視清單與原始碼',
    },
  },
  {
    id: 'telegram',
    name: 'Telegram',
    status: 'available',
    versionLabel: {
      en: 'Available · v0.1.3',
      zh: '已上架 · v0.1.3',
      'zh-hant': '已上架 · v0.1.3',
    },
    sandboxed: true,
    sandboxBadge: {
      en: 'OS Sandboxed · Seatbelt / Landlock / Restricted Token',
      zh: 'OS 沙盒隔离 · Seatbelt / Landlock / 受限令牌',
      'zh-hant': 'OS 沙箱隔離 · Seatbelt / Landlock / 受限權杖',
    },
    permissionsLabel: {
      en: 'Permissions: None (account-scoped multiplex)',
      zh: '权限：无额外系统权限（按账号多路复用）',
      'zh-hant': '權限：無額外系統權限（依帳號多工複用）',
    },
    protocolLabel: 'Protocol v2 · Native UI v2 · solen-tdjson',
    minHostVersion: '0.7.2+',
    summary: {
      en: 'Navigate chats by folder, filter media inside group topics and Saved Messages, batch-select attachments into Solen preview, or resolve direct message links with resume support.',
      zh: '按文件夹浏览频道、群组话题与「已保存的消息」，按媒体类型或关键词筛选并多选进入宿主批量预览，支持消息直链与跨重启断点续传。',
      'zh-hant': '依資料夾瀏覽頻道、群組主題與「已儲存的訊息」，按媒體類型或關鍵字篩選並多選進入主程式批次預覽，支援訊息連結與跨重啟斷點續傳。',
    },
    highlights: {
      en: ['Folder & group topic browser', 'Multi-select batch preview', 'Resumable across app restarts'],
      zh: ['文件夹与群组话题分层浏览', '多选附件统一进批量预览', '独占会话多路复用与跨重启续传'],
      'zh-hant': ['資料夾與群組主題分層瀏覽', '多選附件統一進入批次預覽', '獨佔工作階段多工複用與跨重啟續傳'],
    },
    href: (base) => `${base}#telegram`,
    external: false,
    actionLabel: {
      en: 'Usage & sign-in notes',
      zh: '登录与使用说明',
      'zh-hant': '登入與使用說明',
    },
  },
  {
    id: 'webdav',
    name: 'WebDAV / OpenList',
    status: 'upcoming',
    versionLabel: {
      en: 'In rollout · Wave 2 (Protocol v2 ready)',
      zh: '即将上架 · Wave 2（基于现行协议 v2）',
      'zh-hant': '即將上架 · Wave 2（基於現行協定 v2）',
    },
    sandboxed: true,
    sandboxBadge: {
      en: 'OS Sandboxed · Read-only connector',
      zh: 'OS 沙盒隔离 · 只读连接器',
      'zh-hant': 'OS 沙箱隔離 · 唯讀連接器',
    },
    permissionsLabel: {
      en: 'Permissions: None (no remote write/delete)',
      zh: '权限：无额外系统权限（禁远端写入/删除）',
      'zh-hant': '權限：無額外系統權限（禁止遠端寫入／刪除）',
    },
    protocolLabel: 'Protocol v2 · Native UI v2 · Read-only tree',
    minHostVersion: '0.7.2+',
    summary: {
      en: 'Connect self-hosted OpenList, AList, Nextcloud, or Synology WebDAV servers. Multi-select across read-only directory trees and refresh expiring download links automatically.',
      zh: '直连用户自建的 OpenList、AList、Nextcloud 或群晖标准 WebDAV 服务，支持跨目录只读文件树多选导入与短期签名直链过期自动刷新续传。',
      'zh-hant': '直連使用者自建的 OpenList、AList、Nextcloud 或 Synology 標準 WebDAV 服務，支援跨目錄唯讀檔案樹多選匯入，以及短期簽章連結過期自動更新續傳。',
    },
    highlights: {
      en: ['Self-hosted NAS & OpenList', 'Cross-folder read-only multi-select', 'Automatic link refresh on expiry'],
      zh: ['直连自有 NAS 与 OpenList', '跨目录只读树多选导入', '短期直链过期自动刷新续传'],
      'zh-hant': ['直連自有 NAS 與 OpenList', '跨目錄唯讀檔案樹多選匯入', '短期簽章連結過期自動更新續傳'],
    },
    href: (_base, repo) => `${repo}`,
    external: true,
    actionLabel: {
      en: 'Follow catalog repository',
      zh: '关注官方插件仓',
      'zh-hant': '追蹤官方外掛儲存庫',
    },
  },
  {
    id: 'gallery-feeds',
    name: 'Gallery & Feeds',
    status: 'upcoming',
    versionLabel: {
      en: 'In rollout · Wave 2 (Protocol v2 ready)',
      zh: '即将上架 · Wave 2（基于现行协议 v2）',
      'zh-hant': '即將上架 · Wave 2（基於現行協定 v2）',
    },
    sandboxed: true,
    sandboxBadge: {
      en: 'OS Sandboxed · Seatbelt / Landlock / Restricted Token',
      zh: 'OS 沙盒隔离 · Seatbelt / Landlock / 受限令牌',
      'zh-hant': 'OS 沙箱隔離 · Seatbelt / Landlock / 受限權杖',
    },
    permissionsLabel: {
      en: 'Permissions: None (network only)',
      zh: '权限：无额外系统权限（仅联网）',
      'zh-hant': '權限：無額外系統權限（僅連線）',
    },
    protocolLabel: 'Protocol v2 · Native UI v2 · Batch entries',
    minHostVersion: '0.7.2+',
    summary: {
      en: 'Expand multi-file image collections and podcast RSS feeds into numbered folder templates, re-verifying selections across filter changes and retrying only failed items.',
      zh: '将图文合集与播客 RSS 订阅源展开为多文件批次，配合宿主按子目录与序号模板落盘，部分失败时仅重试失败条目、零重复下载已完成文件。',
      'zh-hant': '將圖文合輯與 Podcast RSS 訂閱來源展開為多檔案批次，搭配主程式依子目錄與序號範本儲存，部分失敗時僅重試失敗項目，不重複下載已完成檔案。',
    },
    highlights: {
      en: ['Image albums & podcast RSS', 'Subfolder & index naming rules', 'Retry failed items without re-downloading'],
      zh: ['图文画廊与播客 RSS 展开', '配合宿主子目录与序号命名规则', '部分失败仅补下失败项'],
      'zh-hant': ['圖文相簿與 Podcast RSS 展開', '搭配主程式子目錄與序號命名規則', '部分失敗時僅補下載失敗項目'],
    },
    href: (_base, repo) => `${repo}`,
    external: true,
    actionLabel: {
      en: 'Follow catalog repository',
      zh: '关注官方插件仓',
      'zh-hant': '追蹤官方外掛儲存庫',
    },
  },
];
