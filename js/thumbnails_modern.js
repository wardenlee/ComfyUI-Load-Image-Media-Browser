import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const EXT_NAME = "comfyui.load-image-media-browser";
const SETTINGS = {
  thumbs: "Load Image Media Browser.Show Thumbnails",
  names: "Load Image Media Browser.Show File Names",
  size: "Load Image Media Browser.Thumbnail Size",
  columns: "Load Image Media Browser.Grid Columns",
  deleteEnabled: "Load Image Media Browser.Enable Delete",
  fit: "Load Image Media Browser.Preview Fit",
  previewHeight: "Load Image Media Browser.Preview Height",
  autoResizeNode: "Load Image Media Browser.Auto Resize Node To Media",
  autoRefreshFolder: "Load Image Media Browser.Auto Refresh Folder",
  autoplayVideos: "Load Image Media Browser.Autoplay Video Previews",
  sortMode: "Load Image Media Browser.Sort Mode",
};

let styleInjected = false;
let dialog = null;
let currentNode = null;
let currentData = null;
let currentFolder = ".";
let currentRoot = "input";
let currentSearch = "";
let currentShowImages = true;
let currentShowVideos = true;
let multiSelect = false;
const selectedSet = new Set();
// cut/paste (move) state: [{root, relpath}]
let cutBuffer = [];
const cutSet = new Set();
let refreshTimer = null;
const REFRESH_INTERVAL_MS = 5000;
// 可写根：只有 ComfyUI 原生 input；output 只读（不接收上传）
const WRITE_ROOTS = ["input"];
// 删除：output 也允许（后端 DELETE_ROOTS 同口径；「删除文件夹」本来就是全根可用）
const DELETE_ROOTS = ["input", "output"];
const STORAGE_KEY_LAST_FOLDER = "thumbnailsModern.lastFolder";
const STORAGE_KEY_LAST_ROOT = "thumbnailsModern.lastRoot";
const DEFAULT_ROOT_ID = "input"; // 默认显示原生 input 目录
// 缩略图宽度档位：按卡片显示尺寸向上取档，避免为每张图生成多份缓存
const THUMB_WIDTHS = [256, 384, 512, 768, 1024];
// 网格分批渲染：首批 RENDER_BATCH 张，滚到接近底部再追加
const RENDER_BATCH = 60;
let gridState = { images: [], rendered: 0 };
let focusedIndex = -1; // 键盘/工具栏当前高亮的卡片（索引针对 filteredImages() 结果）
let rangeAnchor = -1; // Shift 连选锚点
let lazyObserver = null; // 卡片缩略图懒加载
let contextMenu = null; // 卡片右键菜单
// 聚合视图（虚拟文件夹，纯前端，跨目录）
const RECENT_UPLOAD_ID = "__recent_upload__";
const RECENT_USED_ID = "__recent_used__";
const RECENT_LIMIT = 200;
const STORAGE_KEY_RECENT_USED = "thumbnailsModern.recentUsed";
// 批跑状态：{ items, index, done, total, repeat, stop }；items 按当前网格顺序，逐张提交、前一张完成再提交下一张
let batchRun = null;
let batchStatusText = "";
let batchRepeat = 1; // 每张图连续跑几次（1–99）
// 侧栏文件夹多选 / 剪切（批量删除、批量移动）
const folderSelection = new Set();
let folderAnchor = null;
const cutFolderSet = new Set();

function getSettingValue(id, fallback) {
  try {
    const value = app.ui?.settings?.getSettingValue?.(id);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

// ---- 界面语言：跟随 ComfyUI 的语言设置（中 / 英），探测多个来源，兜底英文 ----
// 只覆盖面板自身的按钮 / 标签 / 提示；节点名、根目录名（input/output…）来自后端，不在此处翻译。
const I18N = {
  zh: {
    images: "图片",
    videos: "视频",
    sortDateDesc: "时间 ↓",
    sortDateAsc: "时间 ↑",
    sortNameAsc: "名称 A–Z",
    sortNameDesc: "名称 Z–A",
    batch: "▶ 批跑",
    batchWithCount: (n) => `▶ 批跑 (${n})`,
    batchWithCountRepeat: (n, repeat) => `▶ 批跑 (${n} 张 × ${repeat} 次)`,
    stopWithCount: (i, n) => `■ 停止 (${i}/${n})`,
    batchTip: "按顺序逐张填入节点并排队：前一张跑完才提交下一张；未勾选时批跑当前视图的全部图片",
    repeatTip: "每张图连续跑几次（1–99）；工作流内部自带的 batch_size 照常生效，所以总数 = 选图 × 次数 × 内部 batch",
    batchRepeatDetail: (r, repeat) => `（第 ${r}/${repeat} 次）`,
    batchAddTip: "批跑运行中：把当前勾选的图片追加到队尾，并可单独指定这一批的次数",
    batchAddSelectLabel: "＋ 追加选中…",
    batchAddOption: (n) => `追加选中 ×${n}`,
    batchAddCustom: "自定义次数…",
    batchAddPrompt: (n) => `这一批每张跑几次？（1–99，默认 ${n}）`,
    batchAppended: (n, queued, total) => `已追加 ${n} 张（队列 ${queued} 张 / 共 ${total} 次）`,
    batchAddEmpty: "当前视图没有勾选可追加的图片。",
    batchQueueInfo: (queued, total) => `队列 ${queued} 张 / ${total} 次`,
    menuBatchAdd: (n) => `加入批跑队列（×${n}）`,
    menuBatchAddCustom: "加入批跑队列（自定义次数）…",
    repeatTipRunning: "批跑运行中：这里改的是「追加那一批」的次数，不影响正在跑的",
    stopTip: "停止：当前这张跑完就不再提交下一张",
    multi: "多选",
    multiTip: "切换多选模式（勾选多张后按「删除」）",
    upload: "上传",
    uploadTip: "上传多个文件到当前文件夹",
    cut: "剪切",
    cutTip: "剪切选中的图片，切到目标文件夹后按「粘贴」",
    paste: "粘贴",
    pasteTip: "把剪切的图片移动到当前文件夹",
    delete: "删除",
    deleteTip: "删除选中的图片",
    deleteWithCount: (n) => `删除 (${n})`,
    deleteFoldersConfirm: (n, list) => `删除选中的 ${n} 个文件夹及其全部内容？\n${list}`,
    moveResult: (ok, failedCount, list) => failedCount ? `已移动 ${ok} 项，${failedCount} 项失败：\n${list}` : `已移动 ${ok} 项`,
    folderMultiHint: "点击=单选（再点=取消）；开「多选」或按 Ctrl 才逐个累积；Shift 连选区间；选中后可下载 / 删除 / 剪切",
    deleteFolderConfirm: (label, count) => `删除文件夹「${label}」${count ? `及其内部 ${count} 个文件` : ""}？\n此操作不可撤销。`,
    refresh: "刷新",
    close: "关闭",
    mediaRoot: "媒体根目录",
    rootLabel_input: "输入",
    rootLabel_output: "输出",
    zoomPrev: "上一张",
    zoomNext: "下一张",
    search: "搜索文件或文件夹",
    uploadFolder: "上传文件夹",
    uploadFolderTip: "上传整个文件夹（保留子目录结构）",
    download: "下载",
    downloadWithCount: (n) => `下载 (${n})`,
    downloadSelectionTip: (n) => `下载选中的 ${n} 项（文件夹自动打包成 zip）`,
    downloadTip: "下载选中的文件（多选自动打包成 zip；未勾选则下载节点当前图）",
    downloadFolder: "下载文件夹",
    downloadFolderWithCount: (n) => `下载文件夹 (${n})`,
    downloadFolderSelectionTip: (n) => `下载选中的 ${n} 个文件夹（打包成一个 zip）`,
    downloadFolderTip: "把当前文件夹整体打包成 zip 下载",
    downloadNothing: "先勾选要下载的文件，或在节点里选中这个根里的某张图。",
    downloadVirtualFolder: "「最近上传 / 最近使用」是聚合视图，不能整目录下载；请先切到真实文件夹，或勾选要下载的图片。",
    copyPath: "复制路径",
    copyPathTip: "复制所选文件夹的绝对路径",
    copyMoreTip: "更多复制选项：当前文件夹 / 全部文件夹路径",
    copyCurrentFolder: "复制当前文件夹路径",
    copyAllFolders: (root) => `复制「${root}」下全部文件夹路径`,
    copyAllEmpty: "没有可复制的文件夹。",
    copyAllDone: (n) => `已复制 ${n} 条路径`,
    copyAllPrompt: (n) => `已生成 ${n} 条路径，请手动复制：`,
    copyAllTruncated: (n) => `文件夹过多，只复制了前 ${n} 条。`,
    deleteFolder: "删除文件夹",
    deleteFolderTip: "删除所选文件夹及其全部内容",
    deleteFolderWithCount: (n) => `删除文件夹 (${n})`,
    deleteFoldersTip: (n) => `删除选中的 ${n} 个文件夹及其全部内容`,
    recentUpload: "🕒 最近上传",
    recentUsed: "⭐ 最近使用",
    view: "查看",
    loadMore: "载入更多",
    loadedOf: (rendered, total) => `已加载 ${rendered} / ${total} 张（滚动自动加载更多；缩略图按需生成并缓存）`,
    countOf: (n) => `${n} 张`,
    hintCurrent: (index) => `（当前图在列表第 ${index} 张，继续向下滚动或点「载入更多」）`,
    browseMedia: "浏览媒体",
    menuPick: "设为节点图片（Enter）",
    menuPreview: "预览（Space）",
    menuCopyName: "复制文件名",
    menuCopyRel: "复制相对路径",
    menuCopyAbs: "复制绝对路径",
    menuCut: "剪切（C）",
    menuDelete: "删除",
    batchFill: (i, n, name, detail = "") => `批跑 ${i}/${n}${detail}：填入 ${name} …`,
    batchSubmitted: (i, n, detail = "") => `批跑 ${i}/${n}${detail}：已提交，等待该任务完成 …`,
    batchDone: (n) => `批跑完成 ${n}/${n}`,
    batchStopped: (done, total) => `批跑已停止（已跑 ${done}/${total}）`,
    batchFailed: (done, total) => `批跑中断（已跑 ${done}/${total}）`,
    batchNoItems: "当前视图没有可批跑的图片。",
    batchConfirmAll: (n) => `未勾选任何图片：按顺序批跑当前视图的全部 ${n} 张？\n（前一张跑完才提交下一张）`,
    batchInterrupted: (message) => `批跑中断：${message}`,
    noSupported: "没有可上传的媒体文件。",
    readOnlyRoot: "当前根目录是只读的（output），请先切到 input 再拖入。",
    uploadSummary: (ok, skipped, failed, landing) => `上传完成：成功 ${ok}，跳过（已存在）${skipped}，失败 ${failed}\n写入目录：${landing}`,
    virtualDelete: "「最近上传 / 最近使用」是聚合视图，不能整体删除；请先切到真实文件夹。",
    noMatch: "这个文件夹里没有符合条件的媒体。",
    cutWithCount: (n) => `剪切 (${n})`,
    pasteWithCount: (n) => `粘贴 (${n})`,
    copied: "已复制",
    cutNoSelection: "先勾选要剪切的文件/文件夹（多选卡片，或 Ctrl/Shift 点侧栏文件夹），或先在节点里选中一张属于当前目录的图片。",
    copyPathPrompt: "复制文件夹路径：",
    copyAbsPrompt: "复制绝对路径：",
    deleteFileConfirm: (rel) => `删除这个文件？\n${rel}`,
    deleteSelectedConfirm: (n, list) => `删除选中的 ${n} 个文件？\n${list}`,
    moveConfirm: (n, label) => `把 ${n} 个文件移动进「${label}」？`,
    deleteResult: (ok, failedCount, list) => failedCount
      ? `已删除 ${ok} 个文件，${failedCount} 个失败：\n${list}`
      : `已删除 ${ok} 个文件`,
    actionFailed: (label, message) => `${label}失败：${message}`,
    writeRootOnlyTip: "仅 input 根可上传",
    folderDeleteDisabledTip: "先选一个真实文件夹（媒体根目录与聚合视图都不能删）",
  },
  en: {
    images: "Images",
    videos: "Videos",
    sortDateDesc: "Time ↓",
    sortDateAsc: "Time ↑",
    sortNameAsc: "Name A–Z",
    sortNameDesc: "Name Z–A",
    batch: "▶ Batch",
    batchWithCount: (n) => `▶ Batch (${n})`,
    batchWithCountRepeat: (n, repeat) => `▶ Batch (${n} × ${repeat})`,
    stopWithCount: (i, n) => `■ Stop (${i}/${n})`,
    batchTip: "Fill the node and queue one image at a time: the next one is submitted only after the previous job finished; with nothing checked it runs everything currently shown",
    repeatTip: "How many times each image runs (1–99); the workflow's own batch size still applies, so the total is images × runs × internal batch",
    batchRepeatDetail: (r, repeat) => ` (run ${r}/${repeat})`,
    batchAddTip: "While a batch is running: append the checked images to the tail of the queue, with their own run count",
    batchAddSelectLabel: "＋ Append checked…",
    batchAddOption: (n) => `Append checked ×${n}`,
    batchAddCustom: "Custom count…",
    batchAddPrompt: (n) => `How many times should each image in this batch run? (1–99, default ${n})`,
    batchAppended: (n, queued, total) => `Appended ${n} image(s) — queue ${queued} / ${total} runs`,
    batchAddEmpty: "Nothing checked in the current view to append.",
    batchQueueInfo: (queued, total) => `queue ${queued} / ${total} runs`,
    menuBatchAdd: (n) => `Append to batch queue (×${n})`,
    menuBatchAddCustom: "Append to batch queue (custom count)…",
    repeatTipRunning: "Batch running: this sets the run count for the appended batch only",
    stopTip: "Stop: the current image finishes, no further one is submitted",
    multi: "Multi",
    multiTip: "Toggle multi-select mode (check several files, then press Delete)",
    upload: "Upload",
    uploadTip: "Upload multiple files into the current folder",
    cut: "Cut",
    cutTip: "Cut the checked files, open a target folder, then paste",
    paste: "Paste",
    pasteTip: "Move the cut files into the current folder",
    delete: "Delete",
    deleteTip: "Delete the checked files",
    deleteWithCount: (n) => `Delete (${n})`,
    deleteFoldersConfirm: (n, list) => `Delete ${n} selected folder(s) and everything inside them?\n${list}`,
    moveResult: (ok, failedCount, list) => failedCount ? `Moved ${ok}, ${failedCount} failed:\n${list}` : `Moved ${ok}`,
    folderMultiHint: "Click selects one folder, click again deselects; with Multi on (or Ctrl held) clicks accumulate, Shift selects a range; the selection feeds Download / Delete / Cut",
    deleteFolderConfirm: (label, count) => `Delete folder "${label}"${count ? ` and all ${count} file(s) inside` : ""}?\nThis cannot be undone.`,
    refresh: "Refresh",
    close: "Close",
    mediaRoot: "Media root",
    rootLabel_input: "input",
    rootLabel_output: "output",
    zoomPrev: "Previous",
    zoomNext: "Next",
    search: "Search file or folder",
    uploadFolder: "Upload folder",
    uploadFolderTip: "Upload an entire folder (subfolders preserved)",
    download: "Download",
    downloadWithCount: (n) => `Download (${n})`,
    downloadSelectionTip: (n) => `Download the ${n} checked item(s) — folders are zipped`,
    downloadTip: "Download the checked files (several are zipped; without a selection the node's current image is downloaded)",
    downloadFolder: "Download folder",
    downloadFolderWithCount: (n) => `Download folder (${n})`,
    downloadFolderSelectionTip: (n) => `Download the ${n} selected folder(s) as one zip`,
    downloadFolderTip: "Download the whole current folder as one zip",
    downloadNothing: "Check the files to download first, or pick one from this root in the node.",
    downloadVirtualFolder: "「Recently uploaded / Recently used」 are aggregated views — switch to a real folder, or check the images you want.",
    copyPath: "Copy path",
    copyPathTip: "Copy the absolute path of the selected folder",
    copyMoreTip: "More copy options: current folder / every folder path",
    copyCurrentFolder: "Copy current folder path",
    copyAllFolders: (root) => `Copy every folder path under ${root}`,
    copyAllEmpty: "There is no folder to copy.",
    copyAllDone: (n) => `Copied ${n} path(s)`,
    copyAllPrompt: (n) => `${n} path(s) generated — copy them manually:`,
    copyAllTruncated: (n) => `Too many folders: only the first ${n} were copied.`,
    deleteFolder: "Delete folder",
    deleteFolderTip: "Delete the selected folder and everything inside it",
    deleteFolderWithCount: (n) => `Delete folder (${n})`,
    deleteFoldersTip: (n) => `Delete the ${n} selected folders and everything inside them`,
    recentUpload: "🕒 Recently uploaded",
    recentUsed: "⭐ Recently used",
    view: "View",
    loadMore: "Load more",
    loadedOf: (rendered, total) => `${rendered} / ${total} loaded — scroll for more; thumbnails are generated on demand and cached`,
    countOf: (n) => `${n} items`,
    hintCurrent: (index) => `(the current image is #${index} in the list — scroll down or press "load more")`,
    browseMedia: "Browse Media",
    menuPick: "Pick into node (Enter)",
    menuPreview: "Preview (Space)",
    menuCopyName: "Copy file name",
    menuCopyRel: "Copy relative path",
    menuCopyAbs: "Copy absolute path",
    menuCut: "Cut (C)",
    menuDelete: "Delete",
    batchFill: (i, n, name, detail = "") => `Batch ${i}/${n}${detail}: filling ${name} …`,
    batchSubmitted: (i, n, detail = "") => `Batch ${i}/${n}${detail}: submitted, waiting for that job to finish …`,
    batchDone: (n) => `Batch finished ${n}/${n}`,
    batchStopped: (done, total) => `Batch stopped (${done}/${total} done)`,
    batchFailed: (done, total) => `Batch aborted (${done}/${total} done)`,
    batchNoItems: "Nothing to batch run in the current view.",
    batchConfirmAll: (n) => `Nothing is checked: run all ${n} images currently shown, one at a time?\n(the next one starts only after the previous job finished)`,
    batchInterrupted: (message) => `Batch run aborted: ${message}`,
    noSupported: "No supported media files.",
    readOnlyRoot: "This root is read-only (output) — switch to input before dropping.",
    uploadSummary: (ok, skipped, failed, landing) => `Upload finished: ${ok} ok, ${skipped} skipped (already exists), ${failed} failed\nWritten to: ${landing}`,
    virtualDelete: "「Recently uploaded / Recently used」 are aggregated views and cannot be deleted as a folder — switch to a real folder first.",
    noMatch: "No matching media found in this folder.",
    cutWithCount: (n) => `Cut (${n})`,
    pasteWithCount: (n) => `Paste (${n})`,
    copied: "Copied",
    cutNoSelection: "Check the files/folders to cut first (multi-select cards, or Ctrl/Shift click sidebar folders), or pick one from this folder in the node.",
    copyPathPrompt: "Copy the folder path:",
    copyAbsPrompt: "Copy the absolute path:",
    deleteFileConfirm: (rel) => `Delete file?\n${rel}`,
    deleteSelectedConfirm: (n, list) => `Delete ${n} selected file(s)?\n${list}`,
    moveConfirm: (n, label) => `Move ${n} file(s) into "${label}"?`,
    deleteResult: (ok, failedCount, list) => failedCount
      ? `Deleted ${ok} file(s), ${failedCount} failed:\n${list}`
      : `Deleted ${ok} file(s)`,
    actionFailed: (label, message) => `${label} failed: ${message}`,
    writeRootOnlyTip: "Only available in the input root",
    folderDeleteDisabledTip: "Select a real folder first (the media root and the aggregated views cannot be deleted)",
  },
};

let uiLocale = null;

function detectLocale() {
  const candidates = [];
  try {
    candidates.push(app?.ui?.settings?.getSettingValue?.("Comfy.Locale"));
    candidates.push(app?.ui?.settings?.settingsValues?.["Comfy.Locale"]);
    candidates.push(app?.ui?.settings?.settings?.["Comfy.Locale"]?.value);
    candidates.push(app?.extensionManager?.setting?.get?.("Comfy.Locale"));
  } catch {}
  try {
    for (const key of Object.keys(localStorage)) {
      if (!/locale/i.test(key)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        candidates.push(typeof parsed === "string" ? parsed : parsed && parsed.value);
      } catch {
        candidates.push(raw);
      }
    }
  } catch {}
  candidates.push(document.documentElement?.getAttribute?.("lang"));
  candidates.push(navigator.language);
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate) continue;
    if (/^zh|chinese|中文/i.test(candidate)) return "zh";
    if (/^en/i.test(candidate)) return "en";
  }
  return "en";
}

function t(key, ...args) {
  if (!uiLocale) uiLocale = detectLocale();
  const table = I18N[uiLocale] || I18N.en;
  const entry = table[key] ?? I18N.en[key];
  if (typeof entry === "function") return entry(...args);
  return entry != null ? entry : key;
}

function widgetForNode(node) {
  const preferred = mediaModeForNode(node) === "video" ? ["video", "file"] : ["image", "file"];
  for (const name of preferred) {
    const found = node?.widgets?.find((w) => w.name === name);
    if (found) return found;
  }
  return node?.widgets?.find((w) => ["image", "video", "file"].includes(w.name));
}

function mediaModeForNode(node) {
  return node?.comfyClass === "LoadVideo" ? "video" : "image";
}

function normalizeFolder(value) {
  return value && value !== "" ? value : ".";
}

// ComfyUI's mask editor / painter use "<file> [input]"; this browser also writes
// "<file> [<root>]" for the output root, and the backend resolves any browse root.
const ANNOTATION_SUFFIX_RE = /\s*\[([A-Za-z0-9_]+)\]\s*$/;

function stripAnnotation(value) {
  return String(value || "").replace(ANNOTATION_SUFFIX_RE, "");
}

function hasAnnotation(value) {
  return ANNOTATION_SUFFIX_RE.test(String(value || "").trim());
}

function annotationOf(value) {
  const match = String(value || "").match(ANNOTATION_SUFFIX_RE);
  return match ? match[1].toLowerCase() : null;
}

// Widget value for an item: files outside the input root carry the root
// annotation suffix ("<file> [output]").
function itemValue(item) {
  const rel = String(item?.relpath || "");
  const root = item?.root || "input";
  return root === "input" ? rel : `${rel} [${root}]`;
}

function splitRelpath(relpath) {
  const v = stripAnnotation(relpath).replace(/\\/g, "/");
  const m = v.match(/^(input|r\d+):/);
  if (m) return { root: m[1], rel: v.slice(m[0].length) };
  return { root: "input", rel: v };
}

function folderFromRelpath(relpath) {
  const { rel } = splitRelpath(relpath);
  const normalized = String(rel || "").replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(0, idx) : ".";
}

function getRememberedFolder(node) {
  const nodeFolder = normalizeFolder(node?.properties?.tmCurrentFolder);
  if (nodeFolder) return nodeFolder;
  try {
    return normalizeFolder(localStorage.getItem(STORAGE_KEY_LAST_FOLDER) || ".");
  } catch {
    return ".";
  }
}

function hasExplicitRememberedFolder(node) {
  return typeof node?.properties?.tmCurrentFolder === "string" && node.properties.tmCurrentFolder.length >= 0;
}

function rememberFolder(node, folder) {
  const normalized = normalizeFolder(folder);
  if (node) {
    node.properties = node.properties || {};
    node.properties.tmCurrentFolder = normalized;
  }
  try {
    localStorage.setItem(STORAGE_KEY_LAST_FOLDER, normalized);
  } catch {}
}

// ---- 记住「最近一次浏览的根目录」（默认 input） ----
function getRememberedRoot(node) {
  const nodeRoot = node?.properties?.tmCurrentRoot;
  if (typeof nodeRoot === "string" && nodeRoot) return nodeRoot;
  try {
    return localStorage.getItem(STORAGE_KEY_LAST_ROOT) || "";
  } catch {
    return "";
  }
}

function rememberRoot(node, rootId) {
  if (!rootId) return;
  if (node) {
    node.properties = node.properties || {};
    node.properties.tmCurrentRoot = rootId;
  }
  try {
    localStorage.setItem(STORAGE_KEY_LAST_ROOT, rootId);
  } catch {}
}

function listImagesForFolder(data, folder, node = currentNode, rootId = currentRoot) {
  const normalized = normalizeFolder(folder);
  const virtual = virtualFolderItems(data, normalized, rootId);
  if (virtual) return virtual.filter((item) => canSelectItem(item, node));
  return (data?.images || []).filter((item) => item.folder === normalized && (!item.root || item.root === rootId) && canSelectItem(item, node));
}

// ---- 聚合视图：跨目录的「最近上传 / 最近使用」（不改后端，纯前端合成） ----
function isVirtualFolder(folder) {
  const value = String(folder || "");
  return value === RECENT_UPLOAD_ID || value === RECENT_USED_ID;
}

function readRecentUsed(rootId) {
  try {
    const raw = JSON.parse(localStorage.getItem(`${STORAGE_KEY_RECENT_USED}.${rootId}`) || "[]");
    return Array.isArray(raw) ? raw.filter((entry) => entry && typeof entry.rel === "string") : [];
  } catch {
    return [];
  }
}

// 「最近使用」= 这张图最近被写进节点的时刻（localStorage 记录，最多 RECENT_LIMIT 条）
function rememberUsage(item) {
  if (!item || !item.relpath) return;
  const rootId = item.root || "input";
  const key = `${STORAGE_KEY_RECENT_USED}.${rootId}`;
  try {
    const list = readRecentUsed(rootId).filter((entry) => entry.rel !== item.relpath);
    list.unshift({ rel: item.relpath, ts: Date.now() });
    localStorage.setItem(key, JSON.stringify(list.slice(0, RECENT_LIMIT)));
  } catch {}
}

function virtualFolderItems(data, folder, rootId = currentRoot) {
  if (!isVirtualFolder(folder) || !data) return null;
  const all = (data.images || []).filter((item) => !item.root || item.root === rootId);
  if (folder === RECENT_UPLOAD_ID) {
    return all
      .slice()
      .sort((a, b) => Number(b.mtime_ns || 0) - Number(a.mtime_ns || 0) || String(b.name).localeCompare(String(a.name)))
      .slice(0, RECENT_LIMIT);
  }
  const byRel = new Map(all.map((item) => [item.relpath, item]));
  return readRecentUsed(rootId).map((entry) => byRel.get(entry.rel)).filter(Boolean).slice(0, RECENT_LIMIT);
}

function virtualFolderLabel(folder) {
  if (folder === RECENT_UPLOAD_ID) return t("recentUpload");
  if (folder === RECENT_USED_ID) return t("recentUsed");
  return String(folder || ".");
}

function updateWidgetChoicesForFolder(node, folder, data = currentData, opts = {}) {
  const rootId = opts.root || currentRoot || "input";
  const widget = widgetForNode(node);
  if (!widget || !data) return;
  const items = listImagesForFolder(data, folder, node, rootId);
  const values = items.map((item) => itemValue(item));
  const currentValue = widget.value;
  const keepValue = typeof opts.keepValue === "string" && opts.keepValue ? opts.keepValue : "";
  widget.options = widget.options || {};
  if (!values.length) {
    if (keepValue) widget.options.values = [keepValue, ...(widget.options.values || [])];
    return;
  }
  // Keep annotated values ("<file> [input]", written by the mask editor and the
  // painter after saving an edit) and freshly uploaded values instead of
  // replacing them with the first file of the folder.
  const annotated = hasAnnotation(currentValue);
  const preserve = annotated || (keepValue && currentValue === keepValue);
  if (preserve) {
    widget.options.values = values.includes(currentValue) ? values : values.concat([currentValue]);
  } else {
    widget.options.values = values;
    if (currentValue && !values.includes(currentValue)) {
      widget.value = values[0];
    }
  }
}

// 原生上传/外部改值后：先把新值放进下拉选项（不覆盖），再强制刷新列表补齐
function keepWidgetChoice(node, value) {
  const widget = widgetForNode(node);
  if (!widget || !value) return;
  widget.options = widget.options || {};
  const values = Array.isArray(widget.options.values) ? widget.options.values.slice() : [];
  if (!values.includes(value)) widget.options.values = [value, ...values];
}

async function refreshChoicesAfterValueChange(node, value) {
  try {
    const valueRoot = annotationOf(value) || "input";
    const plain = stripAnnotation(value);
    updateWidgetChoicesForFolder(node, folderFromRelpath(value), currentData, { keepValue: value, root: valueRoot });
    keepWidgetChoice(node, value);
    // 新值还不在缓存里（刚上传/刚粘贴）才强制重扫，避免每次选择都重扫目录
    const known = (currentData?.images || []).some((item) => item.relpath === plain && (item.root || "input") === valueRoot);
    if (known) return;
    const data = await fetchListing(true);
    currentData = data;
    updateWidgetChoicesForFolder(node, folderFromRelpath(value), data, { keepValue: value, root: valueRoot });
    keepWidgetChoice(node, value);
  } catch (err) {
    console.warn("Media Browser: refresh after value change failed", err);
  }
}

function syncNodeFolderFromValue(node, data = currentData) {
  const widget = widgetForNode(node);
  const value = widget?.value;
  if (!value) return;
  const folder = folderFromRelpath(value);
  rememberFolder(node, folder);
  updateWidgetChoicesForFolder(node, folder, data);
}

function ensureStyles() {
  if (styleInjected) return;
  styleInjected = true;
  const style = document.createElement("style");
  style.textContent = `
    .tm-overlay{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:10000;display:flex;align-items:flex-end;justify-content:center;font-family:inherit}
    .tm-dialog{width:80vw;height:94vh;background:var(--comfy-menu-bg, #1f1f1f);color:var(--input-text, #f2f2f2);border:1px solid var(--border-color, #444);border-radius:16px 16px 0 0;display:flex;overflow:hidden;box-shadow:0 24px 80px rgba(0,0,0,.45);position:relative}
    .tm-dialog.tm-dragover{border-color:#4a9eff;box-shadow:0 0 0 2px rgba(74,158,255,.55),0 24px 80px rgba(0,0,0,.45)}
    .tm-sidebar{width:280px;border-right:1px solid var(--border-color, #444);display:flex;flex-direction:column;background:rgba(255,255,255,.02)}
    .tm-main{flex:1;display:flex;flex-direction:column;min-width:0}
    .tm-head{display:flex;gap:8px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--border-color, #444);flex-wrap:wrap}
    .tm-btn{border:1px solid var(--border-color, #555);background:var(--comfy-input-bg, #2c2c2c);color:inherit;border-radius:10px;padding:8px 12px;cursor:pointer}
    .tm-btn:hover{filter:brightness(1.08)}
    .tm-search{width:100%;box-sizing:border-box;border:1px solid var(--border-color, #555);background:var(--comfy-input-bg, #2c2c2c);color:inherit;border-radius:10px;padding:8px 10px}
    .tm-sidebar-top{display:flex;flex-direction:column;gap:8px;padding:10px 8px;border-bottom:1px solid var(--border-color, #444)}
    .tm-folder-list{overflow:auto;padding:8px;flex:1;min-height:0}
    .tm-sidebar-footer{display:flex;gap:8px;padding:10px;border-top:1px solid var(--border-color, #444)}
    .tm-sidebar-footer .tm-btn{flex:1 1 30%;padding:5px 4px;font-size:11px;line-height:1.2;text-align:center;white-space:normal}
    .tm-copy-split{display:flex;flex:1 1 30%;min-width:0}
    .tm-copy-split .tm-btn{flex:1 1 auto;min-width:0}
    .tm-copy-split .tm-copy-path{border-radius:10px 0 0 10px}
    .tm-copy-split .tm-copy-more{flex:0 0 22px;padding:5px 0;border-radius:0 10px 10px 0;border-left:0}
    .tm-menu-up{box-shadow:0 -12px 40px rgba(0,0,0,.5)}
    .tm-btn:disabled{opacity:.45;cursor:not-allowed}
    .tm-btn:disabled:hover{filter:none}
    .tm-root-switch{display:flex;gap:6px}
    .tm-root-switch .tm-btn{flex:1 1 0;padding:7px 6px;font-size:12px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .tm-folder{display:flex;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:10px;cursor:pointer}
    .tm-folder:hover,.tm-folder.active{background:rgba(255,255,255,.08)}
    .tm-grid{padding:14px;overflow:auto;display:grid;gap:12px;grid-template-columns:repeat(var(--tm-cols, 4), minmax(0,1fr))}
    .tm-card{display:flex;flex-direction:column;gap:8px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:14px;padding:10px;cursor:pointer;min-width:0}
    .tm-card:hover{background:rgba(255,255,255,.06)}
    .tm-card.tm-selected{border-color:#4a9eff;background:rgba(74,158,255,.10);box-shadow:0 0 0 1px rgba(74,158,255,.45)}
    .tm-card.tm-current{outline:2px solid #f0b45a;outline-offset:1px}
    .tm-card.tm-cut{opacity:.45;outline:1px dashed #d9a441;outline-offset:1px}
    .tm-card.tm-focused{outline:2px dashed #4a9eff;outline-offset:2px}
    .tm-grid-status{padding:6px 14px;font-size:12px;opacity:.75;border-top:1px solid var(--border-color, #444);display:flex;gap:10px;align-items:center;min-height:20px}
    .tm-grid-status .tm-btn{padding:4px 8px;font-size:11px}
    .tm-grid-status .tm-batch-status{opacity:1;color:#8fc7ff}
    .tm-repeat{display:inline-flex;align-items:center;gap:2px}
    .tm-repeat .tm-btn{padding:4px 8px;line-height:1}
    .tm-repeat-input{width:46px;box-sizing:border-box;text-align:center;border:1px solid var(--border-color, #555);background:var(--comfy-input-bg, #2c2c2c);color:inherit;border-radius:8px;padding:5px 4px;appearance:textfield;-moz-appearance:textfield}
    /* 前后已有 − / + 按钮：隐去数字框自带的上下箭头，避免功能重复 */
    .tm-repeat-input::-webkit-outer-spin-button,.tm-repeat-input::-webkit-inner-spin-button{-webkit-appearance:none;appearance:none;margin:0}
    .tm-batch-add{max-width:190px;padding:4px 8px;font-size:12px}
.tm-folder.tm-selected{background:rgba(74,158,255,.16);box-shadow:inset 0 0 0 1px rgba(74,158,255,.55)}
    .tm-folder.tm-drop-target{background:rgba(74,158,255,.28);outline:1px solid #4a9eff;outline-offset:-1px}
    .tm-btn.active{border-color:#4a9eff;background:rgba(74,158,255,.18)}
    .tm-menu{position:fixed;z-index:10020;min-width:200px;background:var(--comfy-menu-bg, #1f1f1f);border:1px solid var(--border-color, #555);border-radius:10px;padding:4px;box-shadow:0 12px 40px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:2px}
    .tm-menu-item{text-align:left;border:0;background:transparent;color:inherit;border-radius:8px;padding:8px 10px;font-size:13px;cursor:pointer}
    .tm-menu-item:hover{background:rgba(255,255,255,.10)}
    .tm-menu-item.tm-danger{color:#ff9d9d}
    .tm-menu-sep{height:1px;background:var(--border-color, #444);margin:4px 6px}
    .tm-selmark{position:absolute;top:8px;left:8px;width:24px;height:24px;border-radius:50%;background:#4a9eff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;line-height:1;z-index:2}
    .tm-multi.active{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.28)}
    .tm-preview{position:relative;width:100%;height:var(--tm-preview-height, 160px);border-radius:10px;background:#111;overflow:hidden;display:flex;align-items:center;justify-content:center}
    .tm-preview img,.tm-preview video{width:100%;height:100%;object-fit:var(--tm-fit, contain);border-radius:10px;background:#111}
    .tm-badge{position:absolute;top:8px;right:8px;font-size:11px;padding:4px 8px;border-radius:999px;background:rgba(0,0,0,.65);border:1px solid rgba(255,255,255,.14)}
    .tm-card.not-selectable{cursor:default;opacity:.95}
    .tm-meta{font-size:12px;opacity:.8;display:flex;justify-content:space-between;gap:8px}
    .tm-meta span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .tm-name{font-size:12px;line-height:1.35;word-break:break-word}
    .tm-empty{padding:20px;opacity:.75}
    .tm-actions{display:flex;gap:8px;justify-content:flex-start}
    .tm-danger{border-color:#8f3d3d}
    .tm-toggle.active{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.28)}
    .tm-toggle.inactive{opacity:.65}
    .tm-spacer{flex:1}
    /* large preview: fills the whole dialog, nav arrows sit in the gutters next to the panel edges */
    .tm-zoom{position:absolute;inset:0;z-index:6;background:rgba(8,8,8,.96);display:none;align-items:center;justify-content:center;padding:12px 56px}
    .tm-zoom.open{display:flex}
    .tm-zoom-media{width:100%;height:100%;display:flex;align-items:center;justify-content:center;min-width:0}
    .tm-zoom-media img,.tm-zoom-media video{max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;background:#000}
    .tm-zoom-nav{position:absolute;top:50%;transform:translateY(-50%);width:48px;height:48px;padding:0;font-size:22px;line-height:1;border-radius:50%;z-index:2}
    .tm-zoom-nav.prev{left:16px}
    .tm-zoom-nav.next{right:16px}
    .tm-zoom-bar{position:absolute;top:12px;right:16px;display:flex;gap:10px;align-items:center;z-index:2}
    .tm-zoom-count{font-size:12px;opacity:.85}
    .tm-zoom-close{width:34px;height:34px;padding:0;border-radius:50%}
  `;
  document.head.appendChild(style);
}

function ensureDialog() {
  ensureStyles();
  if (dialog) return dialog;

  const overlay = document.createElement("div");
  overlay.className = "tm-overlay";
  overlay.style.display = "none";
  overlay.innerHTML = `
    <div class="tm-dialog" role="dialog" aria-modal="true">
      <div class="tm-sidebar">
        <div class="tm-sidebar-top">
          <div class="tm-root-switch" role="group" title="${t("mediaRoot")}"></div>
          <input class="tm-search" type="search" placeholder="${t("search")}" />
        </div>
        <div class="tm-folder-list"></div>
        <div class="tm-sidebar-footer">
          <button class="tm-btn tm-upload-folder" title="${t("uploadFolderTip")}">${t("uploadFolder")}</button>
          <span class="tm-copy-split">
            <button class="tm-btn tm-copy-path" title="${t("copyPathTip")}">${t("copyPath")}</button>
            <button class="tm-btn tm-copy-more" type="button" title="${t("copyMoreTip")}" aria-haspopup="menu">▾</button>
          </span>
          <button class="tm-btn tm-danger tm-folder-delete" title="${t("deleteFolderTip")}">${t("deleteFolder")}</button>
        </div>
      </div>
      <div class="tm-main">
        <div class="tm-head">
          <button class="tm-btn tm-toggle tm-toggle-images active" type="button">${t("images")}</button>
          <button class="tm-btn tm-toggle tm-toggle-videos active" type="button">${t("videos")}</button>
          <select class="tm-btn tm-sort">
            <option value="date_desc">${t("sortDateDesc")}</option>
            <option value="date_asc">${t("sortDateAsc")}</option>
            <option value="name_asc">${t("sortNameAsc")}</option>
            <option value="name_desc">${t("sortNameDesc")}</option>
          </select>
          <button class="tm-btn tm-batch" type="button" title="${t("batchTip")}">${t("batch")}</button>
          <span class="tm-repeat" title="${t("repeatTip")}">
            <button class="tm-btn tm-repeat-dec" type="button">−</button>
            <input class="tm-repeat-input" type="number" min="1" max="99" step="1" value="1" />
            <button class="tm-btn tm-repeat-inc" type="button">+</button>
          </span>
          <select class="tm-btn tm-batch-add" title="${t("batchAddTip")}" hidden></select>
          <button class="tm-btn tm-multi" title="${t("multiTip")}">${t("multi")}</button>
          <button class="tm-btn tm-upload" title="${t("uploadTip")}">${t("upload")}</button>
          <button class="tm-btn tm-cut" title="${t("cutTip")}">${t("cut")}</button>
          <button class="tm-btn tm-paste" disabled title="${t("pasteTip")}">${t("paste")}</button>
          <button class="tm-btn tm-danger tm-delete" disabled title="${t("deleteTip")}">${t("delete")}</button>
          <button class="tm-btn tm-refresh">${t("refresh")}</button>
          <button class="tm-btn tm-close">${t("close")}</button>
        </div>
        <div class="tm-grid"></div>
        <div class="tm-grid-status"></div>
      </div>
      <div class="tm-zoom">
        <div class="tm-zoom-media"></div>
        <button class="tm-btn tm-zoom-nav prev" type="button" title="${t("zoomPrev")}">‹</button>
        <button class="tm-btn tm-zoom-nav next" type="button" title="${t("zoomNext")}">›</button>
        <div class="tm-zoom-bar"><span class="tm-zoom-count"></span><button class="tm-btn tm-zoom-close" type="button" title="${t("close")}">✕</button></div>
      </div>
    </div>
  `;

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closeDialog();
  });
  overlay.querySelector(".tm-close").addEventListener("click", closeDialog);
  overlay.querySelector(".tm-refresh").addEventListener("click", () => openDialog(currentNode, true));
  overlay.querySelector(".tm-upload").addEventListener("click", () => {
    if (WRITE_ROOTS.includes(currentRoot || "input")) triggerUpload();
    else downloadSelection();
  });
  overlay.querySelector(".tm-upload-folder").addEventListener("click", () => {
    if (WRITE_ROOTS.includes(currentRoot || "input")) uploadFolder();
    else downloadCurrentFolder();
  });
  overlay.querySelector(".tm-multi").addEventListener("click", toggleMultiSelect);
  overlay.querySelector(".tm-cut").addEventListener("click", cutFiles);
  overlay.querySelector(".tm-paste").addEventListener("click", pasteCutFiles);
  overlay.querySelector(".tm-delete").addEventListener("click", deleteSelected);
  overlay.querySelector(".tm-folder-delete").addEventListener("click", deleteCurrentFolder);
  overlay.querySelector(".tm-copy-path").addEventListener("click", copyCurrentFolderPath);
  overlay.querySelector(".tm-copy-more").addEventListener("click", (event) => {
    event.stopPropagation();
    openCopyMenu(event.currentTarget);
  });
  overlay.querySelector(".tm-zoom-nav.prev").addEventListener("click", () => stepZoom(-1));
  overlay.querySelector(".tm-zoom-nav.next").addEventListener("click", () => stepZoom(1));
  overlay.querySelector(".tm-zoom-close").addEventListener("click", closeZoom);
  overlay.querySelector(".tm-batch").addEventListener("click", () => { startBatchRun(); });
  // 批跑运行中出现：把勾选的图片追加到队尾，次数独立于正在跑的那批
  const batchAddSelect = overlay.querySelector(".tm-batch-add");
  if (batchAddSelect) {
    refreshBatchAddOptions(batchAddSelect);
    batchAddSelect.addEventListener("change", () => {
      const raw = batchAddSelect.value;
      batchAddSelect.value = "";
      if (!raw) return;
      let repeat = normalizeBatchRepeat(batchRepeat);
      if (raw === "custom") {
        const input = window.prompt(t("batchAddPrompt", repeat), String(repeat));
        if (input === null) return;
        repeat = normalizeBatchRepeat(input);
      } else {
        repeat = normalizeBatchRepeat(raw);
      }
      addItemsToBatch(batchQueueItems(), repeat);
    });
  }
  // 批跑次数：− / + 与输入框（1–99）
  const repeatInput = overlay.querySelector(".tm-repeat-input");
  const clampRepeat = (value) => {
    const parsed = Math.round(Number(value));
    return Number.isFinite(parsed) ? Math.max(1, Math.min(99, parsed)) : 1;
  };
  repeatInput.value = String(batchRepeat);
  const setRepeat = (value) => {
    batchRepeat = clampRepeat(value);
    repeatInput.value = String(batchRepeat);
    updateBatchButton();
    if (batchAddSelect && !batchAddSelect.hidden) refreshBatchAddOptions(batchAddSelect);
  };
  overlay.querySelector(".tm-repeat-dec").addEventListener("click", () => setRepeat(batchRepeat - 1));
  overlay.querySelector(".tm-repeat-inc").addEventListener("click", () => setRepeat(batchRepeat + 1));
  repeatInput.addEventListener("change", () => setRepeat(repeatInput.value));
  repeatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") setRepeat(repeatInput.value);
  });
  // 面板外点击/右键：关掉右键菜单
  overlay.addEventListener("mousedown", (event) => {
    if (contextMenu && !contextMenu.contains(event.target)) closeContextMenu();
  });
  for (const sel of [".tm-upload", ".tm-upload-folder"]) {
    const btn = overlay.querySelector(sel);
    if (btn) btn.dataset.tip = btn.title;
  }
  enableDragDrop(overlay);
  overlay.querySelector(".tm-root-switch").addEventListener("click", (event) => {
    const btn = event.target.closest?.(".tm-root-btn");
    if (btn) switchRoot(btn.dataset.root);
  });
  overlay.querySelector(".tm-search").addEventListener("input", (event) => {
    currentSearch = event.target.value?.toLowerCase?.() || "";
    renderGrid();
  });
  overlay.querySelector(".tm-sort").addEventListener("change", (event) => {
    try {
      app.ui?.settings?.setSettingValue?.(SETTINGS.sortMode, event.target.value);
    } catch {}
    renderGrid();
  });
  overlay.querySelector(".tm-toggle-images").addEventListener("click", () => {
    currentShowImages = !currentShowImages;
    renderGrid();
  });
  overlay.querySelector(".tm-toggle-videos").addEventListener("click", () => {
    currentShowVideos = !currentShowVideos;
    renderGrid();
  });
  document.body.appendChild(overlay);
  dialog = overlay;
  updateCutButtons();
  return dialog;
}

function stopAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function onDialogKeydown(event) {
  if (isZoomOpen()) {
    if (event.key === "Escape") { closeZoom(); return; }
    if (event.key === "ArrowLeft") { event.preventDefault?.(); stepZoom(-1); return; }
    if (event.key === "ArrowRight") { event.preventDefault?.(); stepZoom(1); return; }
    return;
  }
  if (event.key === "Escape") {
    if (contextMenu) { closeContextMenu(); return; }
    closeDialog();
    return;
  }
  const target = event.target;
  const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
  if (typing) return;

  const columns = Math.max(1, Number(getSettingValue(SETTINGS.columns, 5)) || 5);
  if (event.ctrlKey && (event.key === "a" || event.key === "A")) { event.preventDefault?.(); selectAllVisible(); return; }
  if (event.key === "Enter") {
    event.preventDefault?.();
    const item = focusedItem();
    if (item && canSelectItem(item)) {
      setNodeMedia(currentNode, item);
      closeDialog();
    }
    return;
  }
  if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault?.(); deleteSelected(); return; }
  if (event.key === "ArrowLeft") { event.preventDefault?.(); stepFocused(-1); return; }
  if (event.key === "ArrowRight") { event.preventDefault?.(); stepFocused(1); return; }
  if (event.key === "ArrowUp") { event.preventDefault?.(); stepFocused(-columns); return; }
  if (event.key === "ArrowDown") { event.preventDefault?.(); stepFocused(columns); return; }
  if (event.key === " " || event.key === "Spacebar") {
    event.preventDefault?.();
    const item = focusedItem();
    if (item) openZoom(item);
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return; // 别抢 Ctrl+C / Ctrl+V / Ctrl+R 这类浏览器组合键
  if (event.key === "r" || event.key === "R") { jumpRandom(); return; }
  if (event.key === "c" || event.key === "C") { cutFiles(); return; }
  if (event.key === "v" || event.key === "V") { pasteCutFiles(); return; }
  if (event.key === "/") { event.preventDefault?.(); dialog?.querySelector(".tm-search")?.focus(); return; }
}

function closeDialog() {
  stopAutoRefresh();
  closeZoom();
  closeContextMenu();
  document.removeEventListener("keydown", onDialogKeydown);
  if (dialog) dialog.style.display = "none";
}

async function fetchListing(refresh = false) {
  const query = refresh ? "?refresh=1" : "";
  const response = await api.fetchApi(`/thumbnails-modern/list${query}`);
  if (response.status === 304) {
    // 中间层可能替我们发了 If-None-Match：304 表示列表没变，直接用现有数据
    return currentData || { images: [], folders: [], roots: [] };
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// ---- 上传：统一走插件自己的 /thumbnails-modern/upload（确定性目录 + 重名跳过） ----
const UPLOAD_ACCEPT = ".png,.jpg,.jpeg,.webp,.gif,.bmp,.mp4,.webm,.mov,.m4v,.mkv,.avi";

// 落点规则（修「同一文件夹的图散到两个不同文件夹」）：
// - 带相对路径的条目（上传文件夹 / 拖入文件夹）→ 直接用 rel 的目录部分：
//   顶层目录 = 源文件夹名，固定落在当前根下，**不再叠加当前浏览的文件夹**
// - 单个文件（多选上传 / 拖入文件）→ 仍落在当前浏览的文件夹，保持原有手感
function uploadSubfolderFor(rel, base = null) {
  const relDir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  if (base === null || base === undefined) {
    // 经典口径：文件夹树落在当前根下（顶层=源文件夹名），单个文件落在当前浏览的文件夹
    if (relDir) return relDir;
    return currentFolder === "." ? "" : normalizeFolder(currentFolder);
  }
  // 明确落点（例如拖到侧栏某个文件夹行上）：整棵树挂在该文件夹下
  const baseFolder = normalizeFolder(base);
  if (relDir) return baseFolder === "." ? relDir : `${baseFolder}/${relDir}`;
  return baseFolder === "." ? "" : baseFolder;
}

function uploadTopFolder(subfolder) {
  const rel = String(subfolder || "").replace(/^\/+|\/+$/g, "");
  return rel ? rel.split("/")[0] : ".";
}

async function uploadOneFile(file, subfolder, idx, total, progressBtn) {
  const rootId = currentRoot || "input";
  const formData = new FormData();
  formData.append("image", file);
  if (progressBtn) progressBtn.textContent = total > 1 ? `Uploading ${idx + 1}/${total}` : "Uploading…";
  try {
    const qs = new URLSearchParams({ root: rootId, subfolder: subfolder || "" });
    const response = await api.fetchApi(`/thumbnails-modern/upload?${qs.toString()}`, { method: "POST", body: formData });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data && data.error) || `HTTP ${response.status}`);
    if (data && data.skipped) return { skipped: true, name: file.name };
    if (!data || !data.ok) throw new Error((data && data.error) || "upload failed");
    return { ok: true, name: file.name };
  } catch (err) {
    console.warn("Thumbnails Modern: upload failed:", file.name, err);
    return { ok: false, name: file.name, error: err.message || err };
  }
}

// ---- 按「相对路径」批量写入当前根（文件、文件夹、拖拽共用） ----
async function uploadFileEntries(picked, buttonSelector = ".tm-upload", targetFolder = null) {
  const total = picked.length;
  if (!total) return { ok: 0, skipped: 0, failed: 0, tops: [] };
  const btn = dialog?.querySelector(buttonSelector);
  const originalText = btn ? btn.textContent : "Upload";
  let okCount = 0;
  let failCount = 0;
  let skipCount = 0;
  const tops = new Set();
  for (let i = 0; i < total; i++) {
    const { rel, file } = picked[i];
    const carriesRelativeDir = rel.includes("/"); // 文件夹上传 / 拖入文件夹才有相对路径
    const subfolder = uploadSubfolderFor(rel, targetFolder);
    const result = await uploadOneFile(file, subfolder, i, total, btn);
    if (result.ok) okCount++;
    else if (result.skipped) skipCount++;
    else failCount++;
    if ((result.ok || result.skipped) && carriesRelativeDir) tops.add(uploadTopFolder(subfolder));
  }
  if (btn) btn.textContent = originalText;
  const rootId = currentRoot || "input";
  const topsList = [...tops].filter((top) => top && top !== ".").sort();
  const landingFolder = targetFolder === null || targetFolder === undefined ? currentFolder : targetFolder;
  const landing = topsList.length
    ? topsList.map((top) => `${rootId}/${top}/`).join(" , ")
    : `${rootId}${normalizeFolder(landingFolder) === "." ? "/" : `/${normalizeFolder(landingFolder)}/`}`;
  alert(t("uploadSummary", okCount, skipCount, failCount, landing));
  // 文件夹上传后把面板切到刚写入的顶层目录（仅限"拖到面板"这种未指定落点的情况）：
  // 否则用户看不到新图，再传一次就会叠成 <目录>/<目录>/
  if ((targetFolder === null || targetFolder === undefined) && topsList.length === 1 && normalizeFolder(currentFolder) !== topsList[0]) {
    currentFolder = topsList[0];
    rememberFolder(currentNode, currentFolder);
  }
  if (okCount > 0 || skipCount > 0) await refreshListingInPlace(true);
  return { ok: okCount, skipped: skipCount, failed: failCount, tops: topsList };
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  await uploadFileEntries(files.map((file) => ({ rel: file.name, file })), ".tm-upload");
}

// ---- Folder upload: File System Access API (preserves subfolder tree), fallback webkitdirectory ----
async function pickFolderFiles() {
  if (window.showDirectoryPicker) {
    try {
      const dir = await window.showDirectoryPicker();
      if (!dir) return [];
      const out = [];
      async function walk(handle, prefix) {
        for await (const [name, child] of handle.entries()) {
          if (child.kind === "file") {
            const ext = "." + name.slice(name.lastIndexOf(".") + 1).toLowerCase();
            if (UPLOAD_ACCEPT.includes(ext)) {
              const file = await child.getFile();
              out.push({ rel: prefix ? `${prefix}/${name}` : name, file });
            }
          } else if (child.kind === "directory") {
            await walk(child, prefix ? `${prefix}/${name}` : name);
          }
        }
      }
      await walk(dir, dir.name); // keep the picked folder's own name so the tree is preserved
      return out;
    } catch (err) {
      if (err && err.name === "AbortError") return [];
      console.warn("Thumbnails Modern: folder pick failed:", err);
      return [];
    }
  }
  // Fallback: webkitdirectory input (Firefox / older browsers)
  return await new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.webkitdirectory = true;
    input.style.display = "none";
    input.addEventListener("change", () => {
      const files = Array.from(input.files || []);
      const out = files.map((f) => ({ rel: f.webkitRelativePath || f.name, file: f }));
      input.value = "";
      resolve(out);
    });
    document.body.appendChild(input);
    input.click();
  });
}

async function uploadFolder() {
  const picked = await pickFolderFiles();
  if (!picked || !picked.length) {
    alert("No supported media files found in the selected folder.");
    return;
  }
  await uploadFileEntries(picked, ".tm-upload-folder");
}

// ---- Drag & drop files / folders onto the dialog ----
function entryAsFile(entry) {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

function readAllEntries(reader) {
  return new Promise((resolve, reject) => {
    const out = [];
    const next = () => {
      reader.readEntries((batch) => {
        if (!batch.length) return resolve(out);
        out.push(...batch);
        next();
      }, reject);
    };
    next();
  });
}

async function walkDroppedEntry(entry, prefix, out) {
  if (!entry) return;
  if (entry.isFile) {
    try {
      const file = await entryAsFile(entry);
      out.push({ rel: prefix ? `${prefix}/${entry.name}` : entry.name, file });
    } catch (err) {
      console.warn("Media Browser: dropped file unreadable:", entry.name, err);
    }
    return;
  }
  if (entry.isDirectory) {
    try {
      const reader = entry.createReader();
      const children = await readAllEntries(reader);
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      for (const child of children) await walkDroppedEntry(child, nextPrefix, out);
    } catch (err) {
      console.warn("Media Browser: dropped folder unreadable:", entry.name, err);
    }
  }
}

function enableDragDrop(overlayEl) {
  let dragDepth = 0;
  const setDragActive = (on) => {
    const dialogEl = overlayEl.querySelector(".tm-dialog");
    if (dialogEl) dialogEl.classList.toggle("tm-dragover", on);
  };
  const onDragOver = (event) => {
    if (!overlayEl.querySelector(".tm-dialog")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const onDragEnter = (event) => {
    if (!overlayEl.querySelector(".tm-dialog")) return;
    event.preventDefault();
    dragDepth += 1;
    setDragActive(true);
  };
  const onDragLeave = () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDragActive(false);
  };
  const onDrop = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth = 0;
    setDragActive(false);
    await handleDroppedTransfer(event.dataTransfer, null);
  };
  overlayEl.addEventListener("dragover", onDragOver);
  overlayEl.addEventListener("dragenter", onDragEnter);
  overlayEl.addEventListener("dragleave", onDragLeave);
  overlayEl.addEventListener("drop", onDrop);
}

// 从拖拽数据里取出可上传的媒体条目（文件夹递归、保留相对路径）
async function collectDroppedMedia(dt) {
  const allowed = UPLOAD_ACCEPT.split(",");
  const entries = [];
  for (const item of Array.from(dt.items || [])) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  let picked = [];
  if (entries.length) {
    for (const entry of entries) await walkDroppedEntry(entry, "", picked);
  } else {
    picked = Array.from(dt.files || []).map((file) => ({ rel: file.name, file }));
  }
  return picked.filter(({ rel }) => {
    const dot = rel.lastIndexOf(".");
    if (dot < 0) return false;
    return allowed.includes(rel.slice(dot).toLowerCase());
  });
}

// 拖入上传的统一入口。targetFolder 明确时（拖到侧栏某个文件夹行上）整棵树落在该文件夹下；
// 否则沿用面板口径：文件夹树落在当前根下、单个文件落在当前浏览的文件夹。
async function handleDroppedTransfer(dt, targetFolder = null) {
  if (!dt) return;
  if (!WRITE_ROOTS.includes(currentRoot || "input")) {
    alert(t("readOnlyRoot"));
    return;
  }
  const picked = await collectDroppedMedia(dt);
  if (!picked.length) {
    alert(t("noSupported"));
    return;
  }
  await uploadFileEntries(picked, ".tm-upload", targetFolder);
}

// ---- 下载：单文件直下；多文件/多文件夹/整目录由后端打包成 zip（只读根上替代「上传」按钮） ----
function downloadTargets() {
  const rootId = currentRoot || "input";
  // 文件夹多选与文件多选互斥，但两者都指"选中项"；后端收到目录会自动递归打包
  const picked = [...folderSelection, ...selectedSet];
  if (picked.length) return picked;
  const value = widgetForNode(currentNode)?.value || "";
  const plain = stripAnnotation(value);
  const valueRoot = annotationOf(value) || "input";
  if (plain && valueRoot === rootId) return [plain];
  const item = focusedItem();
  return item && (item.root || "input") === rootId ? [item.relpath] : [];
}

// 只读根上「下载 / 下载文件夹」两个按钮的文案：带上选中数量，让人一眼看到这次会下载什么
function updateDownloadButton() {
  if (WRITE_ROOTS.includes(currentRoot || "input")) return; // 可写根那两个位置是「上传」，由 updateRootActions 管
  const btn = dialog?.querySelector(".tm-upload");
  if (btn) {
    const count = downloadTargets().length;
    btn.textContent = count ? t("downloadWithCount", count) : t("download");
    btn.title = count ? t("downloadSelectionTip", count) : t("downloadTip");
  }
  const folderBtn = dialog?.querySelector(".tm-upload-folder");
  if (folderBtn) {
    const picked = selectionTargets().length;
    folderBtn.textContent = picked ? t("downloadFolderWithCount", picked) : t("downloadFolder");
    folderBtn.title = picked ? t("downloadFolderSelectionTip", picked) : t("downloadFolderTip");
  }
}

function startBrowserDownload(url) {
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noopener";
  link.download = "";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => link.remove(), 2000);
}

// 只取"选中项"（文件 + 文件夹），不做"节点当前图"回落——给侧栏「下载文件夹」用
function selectionTargets() {
  return [...folderSelection, ...selectedSet];
}

function downloadSelectedPaths(targets) {
  const qs = new URLSearchParams({ root: currentRoot || "input" });
  for (const relpath of targets) qs.append("relpath", relpath);
  startBrowserDownload(api.apiURL(`/thumbnails-modern/download?${qs.toString()}`));
}

function downloadSelection() {
  const targets = downloadTargets();
  if (!targets.length) {
    alert(t("downloadNothing"));
    return;
  }
  downloadSelectedPaths(targets);
}

// 侧栏「下载文件夹」：有选中项就下载**全部选中项**（与顶部按钮、删除按钮同口径），
// 否则才下载当前浏览的文件夹。此前只认 currentFolder，导致多选后只下到最后一个点选的文件夹。
function downloadCurrentFolder() {
  const targets = selectionTargets();
  if (targets.length) {
    downloadSelectedPaths(targets);
    return;
  }
  if (isVirtualFolder(currentFolder)) {
    alert(t("downloadVirtualFolder"));
    return;
  }
  const qs = new URLSearchParams({ root: currentRoot || "input", folder: currentFolder === "." ? "" : currentFolder });
  startBrowserDownload(api.apiURL(`/thumbnails-modern/download?${qs.toString()}`));
}

// ---- Multi-select delete ----
function toggleMultiSelect(force) {
  multiSelect = typeof force === "boolean" ? force : !multiSelect;
  if (!multiSelect) selectedSet.clear();
  // 注意：不清 folderSelection —— 开多选时，已选中的那个文件夹正好是"第一个"，从这里继续加选
  rangeAnchor = -1;
  const multiBtn = dialog?.querySelector(".tm-multi");
  if (multiBtn) multiBtn.classList.toggle("active", multiSelect);
  updateDeleteButton();
  renderGrid();
}

function updateDeleteButton() {
  const btn = dialog?.querySelector(".tm-delete");
  if (btn) {
    const fileCount = multiSelect && DELETE_ROOTS.includes((currentRoot || "input")) ? selectedSet.size : 0;
    const count = folderSelection.size || fileCount;
    btn.disabled = count === 0;
    btn.textContent = count > 0 ? t("deleteWithCount", count) : t("delete");
  }
  updateBatchButton(); // 勾选数量变化时同步「批跑(N)」标签
  updateDownloadButton(); // 只读根上的「下载(N)」也要跟着选中数量走
}

function updateFolderDeleteButton() {
  const btn = dialog?.querySelector(".tm-folder-delete");
  if (!btn) return;
  const picked = folderSelection.size;
  if (picked) {
    // 多选文件夹时：这个按钮改为删除全部选中项，并显示数量
    btn.disabled = false;
    btn.textContent = t("deleteFolderWithCount", picked);
    btn.title = t("deleteFoldersTip", picked);
    return;
  }
  const isRoot = normalizeFolder(currentFolder) === ".";
  const isVirtual = isVirtualFolder(currentFolder);
  btn.disabled = isRoot || isVirtual;
  btn.textContent = t("deleteFolder");
  const rootId = currentRoot || "input";
  btn.title = isRoot || isVirtual
    ? t("folderDeleteDisabledTip")
    : `${t("deleteFolderTip")} (${rootId})`;
}

// ---- 媒体根：两个按钮（输入 / 输出），替代原来的下拉框 ----
function rootButtonLabel(root) {
  if (!uiLocale) uiLocale = detectLocale();
  const key = `rootLabel_${root.id}`;
  const table = I18N[uiLocale] || I18N.en;
  const entry = table[key] ?? I18N.en[key];
  return entry != null ? entry : root.label;
}

function renderRootButtons() {
  const wrap = dialog?.querySelector(".tm-root-switch");
  if (!wrap) return;
  const roots = currentData?.roots || [{ id: "input", label: "input" }];
  wrap.innerHTML = "";
  for (const root of roots) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tm-btn tm-root-btn" + (root.id === currentRoot ? " active" : "");
    btn.dataset.root = root.id;
    btn.textContent = rootButtonLabel(root);
    btn.title = root.label;
    wrap.appendChild(btn);
  }
}

// 切根：与旧下拉框 change 完全同语义（清空选择、记住根、重渲染）
function switchRoot(rootId) {
  if (!rootId || rootId === currentRoot) return;
  currentRoot = rootId;
  currentFolder = ".";
  // 文件夹/文件选择都是"根内相对路径"，换根必须清空，否则会指向错的目录
  folderSelection.clear();
  folderAnchor = null;
  selectedSet.clear();
  rememberRoot(currentNode, currentRoot);
  rememberFolder(currentNode, currentFolder);
  updateRootActions();
  renderFolders();
  renderGrid();
  renderRootButtons();
}

function updateRootActions() {
  const isWritable = WRITE_ROOTS.includes((currentRoot || "input"));
  // 只读根（output）：这两个按钮变成「下载」，而不是灰掉
  const uploadBtn = dialog?.querySelector(".tm-upload");
  if (uploadBtn) {
    uploadBtn.disabled = false;
    uploadBtn.textContent = isWritable ? t("upload") : t("download");
    uploadBtn.title = isWritable ? t("uploadTip") : t("downloadTip");
  }
  const folderBtn = dialog?.querySelector(".tm-upload-folder");
  if (folderBtn) {
    folderBtn.disabled = false;
    folderBtn.textContent = isWritable ? t("uploadFolder") : t("downloadFolder");
    folderBtn.title = isWritable ? t("uploadFolderTip") : t("downloadFolderTip");
  }
  updateFolderDeleteButton();
  updateDeleteButton();
  updateCutButtons();
  updateDownloadButton();
}

// ---- Cut / paste (move files or whole folders between folders / roots) ----
function cutCandidates() {
  const rootId = currentRoot || "input";
  // 侧栏多选的文件夹优先（可整目录搬走）
  if (folderSelection.size) return [...folderSelection].map((relpath) => ({ root: rootId, relpath, folder: true }));
  if (selectedSet.size) return [...selectedSet].map((relpath) => ({ root: rootId, relpath }));
  const value = widgetForNode(currentNode)?.value || "";
  const plain = stripAnnotation(value);
  const valueRoot = annotationOf(value) || "input";
  if (plain && valueRoot === rootId) return [{ root: rootId, relpath: plain }];
  return [];
}

function updateCutButtons() {
  const cut = dialog?.querySelector(".tm-cut");
  const paste = dialog?.querySelector(".tm-paste");
  if (cut) cut.textContent = cutBuffer.length ? t("cutWithCount", cutBuffer.length) : t("cut");
  if (paste) {
    paste.disabled = cutBuffer.length === 0;
    paste.textContent = cutBuffer.length ? t("pasteWithCount", cutBuffer.length) : t("paste");
  }
}

function cutFiles() {
  const targets = cutCandidates();
  if (!targets.length) {
    alert(t("cutNoSelection"));
    return;
  }
  cutBuffer = targets;
  cutSet.clear();
  cutFolderSet.clear();
  for (const target of targets) {
    if (target.folder) cutFolderSet.add(target.relpath);
    else cutSet.add(`${target.root}:${target.relpath}`);
  }
  updateCutButtons();
  renderFolders();
  renderGrid();
}

async function pasteCutFiles() {
  if (!cutBuffer.length) return;
  const toRoot = currentRoot || "input";
  const toFolder = normalizeFolder(currentFolder);
  const label = `${toRoot}${toFolder === "." ? "" : "/" + toFolder}`;
  if (!confirm(t("moveConfirm", cutBuffer.length, label))) return;

  const groups = new Map();
  for (const item of cutBuffer) {
    if (!groups.has(item.root)) groups.set(item.root, []);
    groups.get(item.root).push(item.relpath);
  }
  let moved = 0;
  const failed = [];
  try {
    for (const [fromRoot, relpaths] of groups) {
      const response = await api.fetchApi("/thumbnails-modern/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from_root: fromRoot, relpaths, to_root: toRoot, to_folder: toFolder }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      moved += (payload.moved || []).length;
      failed.push(...(payload.failed || []));
    }
    cutBuffer = [];
    cutSet.clear();
    cutFolderSet.clear();
    folderSelection.clear();
    updateCutButtons();
    renderFolders();
    await refreshListingInPlace(true);
    if (failed.length) alert(t("moveResult", moved, failed.length, failed.join("\n")));
    else if (moved) alert(t("moveResult", moved, 0, ""));
  } catch (err) {
    alert(t("actionFailed", t("paste"), err.message || err));
  }
}

async function deleteMany(relpaths, root = "input") {
  const ok = [];
  const failed = [];
  for (const relpath of relpaths) {
    try {
      await deleteImage(relpath, root);
      ok.push(relpath);
    } catch (err) {
      failed.push(`${relpath} (${err.message || err})`);
    }
  }
  return { ok, failed };
}

async function deleteSelectedFolders() {
  const rootId = (currentRoot || "input").toLowerCase();
  const folders = [...folderSelection].sort();
  if (!confirm(t("deleteFoldersConfirm", folders.length, folders.join("\n")))) return;
  let ok = 0;
  const failed = [];
  for (const folder of folders) {
    try {
      const response = await api.fetchApi("/thumbnails-modern/delete_folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ relpath: folder, root: rootId }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      ok += 1;
    } catch (err) {
      failed.push(`${folder} (${err.message || err})`);
    }
  }
  folderSelection.clear();
  folderAnchor = null;
  await refreshListingInPlace(true);
  // 刷新后（currentData 已是新列表）再判断当前浏览的文件夹是否还在
  if (normalizeFolder(currentFolder) !== "." && !(currentData?.folders || []).some((folder) => folder.path === currentFolder)) {
    currentFolder = ".";
    rememberFolder(currentNode, currentFolder);
    renderFolders();
    renderGrid();
  }
  alert(t("deleteResult", ok, failed.length, failed.join("\n")));
}

async function deleteSelected() {
  if (folderSelection.size) {
    await deleteSelectedFolders();
    return;
  }
  if (!selectedSet.size) return;
  const rootId = currentRoot || "input";
  const targets = Array.from(selectedSet);
  if (!confirm(t("deleteSelectedConfirm", targets.length, targets.join("\n")))) return;
  const { ok, failed } = await deleteMany(targets, rootId);
  for (const rel of ok) selectedSet.delete(rel);
  updateDeleteButton();
  await refreshListingInPlace(true);
  const msg = t("deleteResult", ok.length, failed.length, failed.join("\n"));
  alert(msg);
}

// ---- Delete the whole selected folder (sidebar bottom button) ----
async function deleteCurrentFolder() {
  // 有选中的文件夹时，「删除文件夹」= 删除**全部选中项**（与顶部「删除」同口径）
  if (folderSelection.size) {
    await deleteSelectedFolders();
    return;
  }
  const folder = normalizeFolder(currentFolder);
  if (folder === ".") return;
  if (isVirtualFolder(folder)) {
    alert(t("virtualDelete"));
    return;
  }
  const rootId = (currentRoot || "input").toLowerCase();
  const count = (currentData?.images || []).filter((item) => item.folder === folder || String(item.folder || "").startsWith(folder + "/")).length;
  const label = rootId === "input" ? folder : `${rootId}/${folder}`;
  if (!confirm(t("deleteFolderConfirm", label, count))) return;

  const btn = dialog?.querySelector(".tm-folder-delete");
  if (btn) btn.disabled = true;
  try {
    const response = await api.fetchApi("/thumbnails-modern/delete_folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ relpath: folder, root: rootId }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.ok) throw new Error(payload.error || `HTTP ${response.status}`);

    const parent = folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : ".";
    multiSelect = false;
    selectedSet.clear();
    const multiBtn = dialog?.querySelector(".tm-multi");
    if (multiBtn) multiBtn.classList.remove("active");

    currentFolder = parent;
    rememberFolder(currentNode, currentFolder);
    await refreshListingInPlace(true);
    const parentExists = (currentData?.folders || []).some((item) => item.path === currentFolder);
    if (!parentExists) currentFolder = ".";
    rememberFolder(currentNode, currentFolder);
    updateWidgetChoicesForFolder(currentNode, currentFolder, currentData);
    renderFolders();
    renderGrid();
    updateDeleteButton();
    const extra = payload.files != null ? ` (${payload.files} file(s))` : "";
    alert(`Deleted folder "${label}"${extra}`);
  } catch (err) {
    alert(t("actionFailed", t("deleteFolder"), err.message || err));
  } finally {
    updateFolderDeleteButton();
  }
}

// ---- Refresh in place (keeps search/folder/selection) ----
async function refreshListingInPlace(force = false) {
  try {
    const data = await fetchListing(force);
    currentData = data;
    renderFolders();
    renderGrid();
  } catch (err) {
    console.warn("Thumbnails Modern: refresh failed", err);
  }
}

function triggerUpload() {
  if (dialog.__tmUploadInput) {
    dialog.__tmUploadInput.remove();
    dialog.__tmUploadInput = null;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = UPLOAD_ACCEPT;
  input.style.display = "none";
  input.addEventListener("change", () => {
    uploadFiles(input.files);
    input.value = "";
  });
  document.body.appendChild(input);
  dialog.__tmUploadInput = input;
  input.click();
}

function canSelectItem(item, node = currentNode) {
  // 两个根（input / output）的图都能直接选进节点：
  // 非 input 根会写成 "<file> [<root>]"，由后端 _resolve_input_file 解析
  const mode = mediaModeForNode(node);
  if (mode === "video") return item?.media_type === "video";
  return item?.media_type === "image" && item?.selectable !== false;
}


function inferMediaTypeFromPath(relpath) {
  const value = String(relpath || "").toLowerCase();
  if (/\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(value)) return "video";
  return "image";
}

function resizeNodeForAspect(node, width, height) {
  const mediaWidth = Math.max(1, Number(width || 1));
  const mediaHeight = Math.max(1, Number(height || 1));
  const aspect = Math.max(0.05, mediaWidth / mediaHeight);

  const currentWidth = Math.max(320, Math.round(node?.size?.[0] || 320));
  const chromeWidth = 56;
  const chromeHeight = 170;

  const is169 = Math.abs(aspect - 16 / 9) < 0.12;
  const is916 = Math.abs(aspect - 9 / 16) < 0.08;
  const is11 = Math.abs(aspect - 1) < 0.08;
  const is43 = Math.abs(aspect - 4 / 3) < 0.08;
  const is34 = Math.abs(aspect - 3 / 4) < 0.08;

  let targetPreviewWidth;
  let targetPreviewHeight;

  if (is169) {
    targetPreviewWidth = 820;
    targetPreviewHeight = Math.round(targetPreviewWidth * 9 / 16);
  } else if (is916) {
    targetPreviewHeight = 640;
    targetPreviewWidth = Math.round(targetPreviewHeight * 9 / 16);
  } else if (is11) {
    targetPreviewWidth = 620;
    targetPreviewHeight = 620;
  } else if (is43) {
    targetPreviewWidth = 760;
    targetPreviewHeight = Math.round(targetPreviewWidth * 3 / 4);
  } else if (is34) {
    targetPreviewHeight = 620;
    targetPreviewWidth = Math.round(targetPreviewHeight * 3 / 4);
  } else if (aspect >= 1) {
    targetPreviewWidth = Math.max(620, Math.min(980, Math.round(mediaWidth * 0.42)));
    targetPreviewHeight = Math.round(targetPreviewWidth / aspect);
  } else {
    targetPreviewHeight = Math.max(360, Math.min(760, Math.round(mediaHeight * 0.42)));
    targetPreviewWidth = Math.round(targetPreviewHeight * aspect);
  }

  targetPreviewWidth = Math.max(280, Math.min(980, targetPreviewWidth));
  targetPreviewHeight = Math.max(180, Math.min(760, targetPreviewHeight));

  let targetWidth = Math.max(currentWidth, targetPreviewWidth + chromeWidth);
  let targetHeight = targetPreviewHeight + chromeHeight;

  if (aspect >= 1 && targetWidth < 760) {
    targetWidth = 760;
    targetPreviewWidth = targetWidth - chromeWidth;
    targetPreviewHeight = Math.max(180, Math.min(760, Math.round(targetPreviewWidth / aspect)));
    targetHeight = targetPreviewHeight + chromeHeight;
  }

  if (aspect < 1 && targetWidth < 420) {
    targetWidth = 420;
  }

  node.setSize?.([Math.round(targetWidth), Math.round(targetHeight)]);
  node.setDirtyCanvas?.(true, true);
}

async function fitNodePreviewToMedia(node, relpath, explicitType = null) {
  if (!node || !relpath) return;
  const autoResizeNode = getSettingValue(SETTINGS.autoResizeNode, false);
  if (!autoResizeNode) {
    node.setDirtyCanvas?.(true, true);
    return;
  }
  const mediaType = explicitType || inferMediaTypeFromPath(relpath);
  const url = mediaUrl(relpath);
  try {
    if (mediaType === "video") {
      await new Promise((resolve, reject) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.muted = true;
        video.playsInline = true;
        video.onloadedmetadata = () => {
          resizeNodeForAspect(node, video.videoWidth || 16, video.videoHeight || 9);
          resolve();
        };
        video.onerror = () => reject(new Error("video metadata could not be loaded"));
        video.src = url;
      });
      return;
    }
    await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        resizeNodeForAspect(node, img.naturalWidth || 1, img.naturalHeight || 1);
        resolve();
      };
      img.onerror = () => reject(new Error("image size could not be loaded"));
      img.src = url;
    });
  } catch (err) {
    console.warn("Media Browser: preview aspect resize failed", err);
  }
}

async function setNodeMedia(node, item, keepOpen = false) {
  const widget = widgetForNode(node);
  if (!widget) return;
  const isItem = item && typeof item === "object";
  const relpath = isItem ? item.relpath : String(item || "");
  const value = isItem ? itemValue(item) : String(item || "");
  const folder = isItem ? (item.folder || ".") : folderFromRelpath(relpath);
  if (isItem) rememberUsage(item); // 「最近使用」聚合视图的数据源
  rememberFolder(node, folder);
  updateWidgetChoicesForFolder(node, folder, currentData);
  widget.value = value;
  if (Array.isArray(widget.options?.values) && !widget.options.values.includes(value)) {
    widget.options.values.unshift(value);
  }
  await fitNodePreviewToMedia(node, value);
  widget.callback?.(widget.value);
  node.setDirtyCanvas?.(true, true);
  if (!keepOpen) closeDialog();
}

async function deleteImage(relpath, root = "input") {
  const response = await api.fetchApi("/thumbnails-modern/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ relpath, root }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || `HTTP ${response.status}`);
  }
  currentData.images = currentData.images.filter((item) => !(item.relpath === relpath && (item.root || "input") === root));
  renderFolders();
  renderGrid();
}

function filteredImages() {
  if (!currentData) return [];
  const sortMode = getSettingValue(SETTINGS.sortMode, "date_desc");
  const virtual = virtualFolderItems(currentData, normalizeFolder(currentFolder), currentRoot);
  const items = (virtual || currentData.images).filter((item) => {
    const inRoot = !item.root || item.root === currentRoot;
    if (!inRoot) return false;
    if (!virtual) {
      const inFolder = item.folder === currentFolder;
      if (!inFolder) return false;
    }
    if (item.media_type === "image" && !currentShowImages) return false;
    if (item.media_type === "video" && !currentShowVideos) return false;
    if (!currentSearch) return true;
    const hay = `${item.name} ${item.relpath} ${item.folder}`.toLowerCase();
    return hay.includes(currentSearch);
  });

  // 聚合视图自带顺序（最近上传按时间、最近使用按使用次序），不再套 sortMode
  if (virtual) return items;

  items.sort((a, b) => {
    if (sortMode === "name_asc") return String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: "base" });
    if (sortMode === "name_desc") return String(b.name).localeCompare(String(a.name), undefined, { numeric: true, sensitivity: "base" });
    const am = Number(a.mtime_ns || 0);
    const bm = Number(b.mtime_ns || 0);
    if (sortMode === "date_asc") return am - bm || String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: "base" });
    return bm - am || String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: "base" });
  });

  return items;
}

function mediaUrl(relpath, rootHint) {
  const { root, rel } = splitRelpath(relpath);
  const effectiveRoot = rootHint || annotationOf(relpath) || root;
  if (effectiveRoot !== "input") {
    const params = new URLSearchParams({ root: effectiveRoot, relpath: rel });
    return api.apiURL(`/thumbnails-modern/media?${params.toString()}`);
  }
  const normalized = String(rel || "").replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  const filename = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  const subfolder = idx >= 0 ? normalized.slice(0, idx) : "";
  const params = new URLSearchParams({ filename, type: "input" });
  if (subfolder) params.set("subfolder", subfolder);
  return api.apiURL(`/view?${params.toString()}`);
}

// ---- 缩略图（后端生成 + 磁盘缓存；失败自动回落原图） ----
// 后端给的是 st_mtime_ns（纳秒）：上传/移动到 input、或工作流输出到 output 的时间
function formatMtime(ns) {
  const value = Number(ns || 0);
  if (!value) return "";
  const date = new Date(value / 1e6);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function thumbWidthFor(thumbSize) {
  const wanted = Math.max(64, Number(thumbSize || 120) * 2);
  for (const width of THUMB_WIDTHS) if (wanted <= width) return width;
  return THUMB_WIDTHS[THUMB_WIDTHS.length - 1];
}

function thumbUrl(relpath, rootHint, width) {
  const { root, rel } = splitRelpath(relpath);
  const effectiveRoot = rootHint || annotationOf(relpath) || root;
  const params = new URLSearchParams({ root: effectiveRoot, relpath: rel, w: String(width || 256) });
  return api.apiURL(`/thumbnails-modern/thumb?${params.toString()}`);
}

function ensureLazyObserver() {
  if (lazyObserver) return lazyObserver;
  if (typeof IntersectionObserver !== "function") return null;
  const grid = dialog?.querySelector(".tm-grid") || null;
  lazyObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      lazyObserver.unobserve(entry.target);
      const img = entry.target;
      if (!img.dataset || !img.dataset.src) continue;
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
  }, { root: grid, rootMargin: "400px 0px" });
  return lazyObserver;
}

// 卡片预览图：可视区才真正请求缩略图；缩略图 404/解码失败时回落原图
function observeCardMedia(card) {
  const img = card.querySelector("img[data-src]");
  if (!img) return;
  img.addEventListener("error", () => {
    if (img.dataset.fallback) return;
    img.dataset.fallback = "1";
    if (img.dataset.full) img.src = img.dataset.full;
  });
  const load = () => {
    if (!img.dataset.src) return;
    img.src = img.dataset.src;
    delete img.dataset.src;
  };
  const observer = ensureLazyObserver();
  if (!observer) { load(); return; }
  observer.observe(img);
}

// 分批渲染：滚到接近底部时再追加，避免一次建几千个 DOM 节点
let gridAppendMore = null;

function ensureGridScrollHook(grid) {
  if (grid.__tmScrollHook) return;
  grid.__tmScrollHook = true;
  grid.addEventListener("scroll", () => {
    closeContextMenu(); // 菜单是 position:fixed，滚动后位置会失真
    if (!gridAppendMore) return;
    if (gridState.rendered >= gridState.images.length) return;
    if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 400) gridAppendMore();
  });
}

function updateGridStatus() {
  const status = dialog?.querySelector(".tm-grid-status");
  if (!status) return;
  status.innerHTML = "";
  delete status.dataset.hint; // 每次重建状态栏都允许重新提示「当前图还有多远」
  const total = gridState.images.length;
  if (!total) return;
  const label = document.createElement("span");
  label.textContent = gridState.rendered < total ? t("loadedOf", gridState.rendered, total) : t("countOf", total);
  status.appendChild(label);
  if (gridState.rendered < total && typeof gridAppendMore === "function") {
    const more = document.createElement("button");
    more.className = "tm-btn";
    more.textContent = t("loadMore");
    more.addEventListener("click", () => gridAppendMore && gridAppendMore());
    status.appendChild(more);
  }
  // 批跑进度（跨 renderGrid 保留，直到跑完/停止 8 秒后自动消失）
  if (batchStatusText) {
    const batch = document.createElement("span");
    batch.className = "tm-batch-status";
    batch.textContent = batchStatusText;
    status.appendChild(batch);
    if (batchRun) {
      const info = document.createElement("span");
      info.className = "tm-batch-status";
      info.textContent = t("batchQueueInfo", batchRun.queue.length, batchRun.total);
      status.appendChild(info);
      const stop = document.createElement("button");
      stop.className = "tm-btn tm-batch-stop";
      stop.textContent = "停止";
      stop.addEventListener("click", () => {
        if (batchRun) {
          batchRun.stop = true;
          updateBatchButton();
        }
      });
      status.appendChild(stop);
    }
  }
}

function renderFolders() {
  const list = dialog.querySelector(".tm-folder-list");
  list.innerHTML = "";
  const folders = currentData?.folders || [];
  const realFolderPaths = folders.filter((folder) => !folder.root || folder.root === currentRoot).map((folder) => folder.path);
  const selectFolder = (path) => {
    currentFolder = path;
    rememberFolder(currentNode, currentFolder);
    updateWidgetChoicesForFolder(currentNode, currentFolder, currentData);
    renderFolders();
    renderGrid();
  };
  const addRow = (path, label, count) => {
    const virtual = isVirtualFolder(path);
    const el = document.createElement("div");
    el.className = `tm-folder ${path === currentFolder ? "active" : ""}`;
    if (!virtual && folderSelection.has(path)) el.classList.add("tm-selected");
    if (!virtual && cutFolderSet.has(path)) el.classList.add("tm-cut");
    if (!virtual) el.title = t("folderMultiHint");
    const name = document.createElement("span");
    name.textContent = label;
    const num = document.createElement("span");
    num.textContent = String(count ?? "");
    el.append(name, num);
    el.addEventListener("click", (event) => {
      selectedSet.clear(); // 文件与文件夹的选择互斥，Delete/剪切/下载 只作用于当前聚焦的那一类
      if (virtual) {
        folderSelection.clear();
        folderAnchor = null;
        selectFolder(path);
        return;
      }
      if (event.shiftKey && folderAnchor && realFolderPaths.includes(folderAnchor)) {
        const from = realFolderPaths.indexOf(folderAnchor);
        const to = realFolderPaths.indexOf(path);
        if (from >= 0 && to >= 0) {
          for (let i = Math.min(from, to); i <= Math.max(from, to); i++) folderSelection.add(realFolderPaths[i]);
        }
        folderAnchor = path;
        selectFolder(path);
        return;
      }
      // 多选只在「开了多选模式」或「按了 Ctrl/⌘/Shift（快捷键）」时生效；
      // 平点是单选：点别的文件夹会替换当前选择，点已选中的那个则取消选中。
      const multiOn = multiSelect || event.ctrlKey || event.metaKey;
      if (multiOn) {
        if (folderSelection.has(path)) folderSelection.delete(path);
        else folderSelection.add(path);
      } else if (folderSelection.size === 1 && folderSelection.has(path)) {
        folderSelection.clear();
      } else {
        folderSelection.clear();
        folderSelection.add(path);
      }
      folderAnchor = path;
      selectFolder(path);
    });
    // 拖到某一行上 = 上传进这个文件夹（整棵树挂在该文件夹下）
    if (!virtual) {
      el.addEventListener("dragenter", (event) => {
        event.preventDefault();
        event.stopPropagation();
        el.classList.add("tm-drop-target");
      });
      el.addEventListener("dragover", (event) => {
        event.preventDefault();
        event.stopPropagation();
        el.classList.add("tm-drop-target");
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      });
      el.addEventListener("dragleave", () => el.classList.remove("tm-drop-target"));
      el.addEventListener("drop", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        el.classList.remove("tm-drop-target");
        await handleDroppedTransfer(event.dataTransfer, path);
      });
    }
    list.appendChild(el);
  };
  // 聚合视图（跨目录，纯前端合成）：最近上传按 mtime、最近使用按写入节点的次序
  addRow(RECENT_UPLOAD_ID, virtualFolderLabel(RECENT_UPLOAD_ID), (virtualFolderItems(currentData, RECENT_UPLOAD_ID, currentRoot) || []).length);
  addRow(RECENT_USED_ID, virtualFolderLabel(RECENT_USED_ID), (virtualFolderItems(currentData, RECENT_USED_ID, currentRoot) || []).length);
  for (const folder of folders) {
    if (folder.root && folder.root !== currentRoot) continue;
    addRow(folder.path, folder.label, folder.count);
  }
  // 目录被外部删掉时清掉残留选择
  for (const path of [...folderSelection]) if (!realFolderPaths.includes(path)) folderSelection.delete(path);
  updateFolderDeleteButton();
  updateDeleteButton();
  updateCutButtons();
}

function renderGrid() {
  const grid = dialog.querySelector(".tm-grid");
  const showThumbs = getSettingValue(SETTINGS.thumbs, true);
  const showNames = getSettingValue(SETTINGS.names, true);
  const thumbSize = getSettingValue(SETTINGS.size, 120);
  const columns = getSettingValue(SETTINGS.columns, 5);
  const canDelete = getSettingValue(SETTINGS.deleteEnabled, true);
  const fitMode = getSettingValue(SETTINGS.fit, "contain");
  const previewHeight = getSettingValue(SETTINGS.previewHeight, 160);
  const autoplayVideos = getSettingValue(SETTINGS.autoplayVideos, true);
  const currentNodeValue = widgetForNode(currentNode)?.value || "";
  const currentNodeRel = stripAnnotation(currentNodeValue);
  const currentNodeRoot = annotationOf(currentNodeValue) || "input";
  const imagesToggle = dialog.querySelector(".tm-toggle-images");
  const videosToggle = dialog.querySelector(".tm-toggle-videos");
  if (imagesToggle) imagesToggle.className = `tm-btn tm-toggle tm-toggle-images ${currentShowImages ? "active" : "inactive"}`;
  if (videosToggle) videosToggle.className = `tm-btn tm-toggle tm-toggle-videos ${currentShowVideos ? "active" : "inactive"}`;
  const sortSelect = dialog.querySelector(".tm-sort");
  if (sortSelect) sortSelect.value = getSettingValue(SETTINGS.sortMode, "date_desc");
  grid.style.setProperty("--tm-thumb-size", `${thumbSize}px`);
  grid.style.setProperty("--tm-cols", String(columns));
  grid.style.setProperty("--tm-fit", fitMode === "cover" ? "cover" : "contain");
  grid.style.setProperty("--tm-preview-height", `${previewHeight + 45}px`); // 卡片信息从 4 行减到 2 行, 省出的 45px 让给预览图
  if (lazyObserver) lazyObserver.disconnect();
  grid.innerHTML = "";
  closeContextMenu();
  gridState = { images: [], rendered: 0 };
  gridAppendMore = null;
  focusedIndex = -1;
  rangeAnchor = -1;

  const images = filteredImages();
  if (!images.length) {
    grid.innerHTML = `<div class="tm-empty">${t("noMatch")}</div>`;
    updateGridStatus();
    return;
  }
  gridState = { images, rendered: 0 };

  const buildCard = (item, index) => {
    const card = document.createElement("div");
    card.dataset.index = String(index);
    const isSelected = selectedSet.has(item.relpath);
    card.className = "tm-card" + (isSelected ? " tm-selected" : "");
    if (currentNodeRel && item.relpath === currentNodeRel && (item.root || "input") === currentNodeRoot) {
      card.classList.add("tm-current");
    }
    if (cutSet.has(`${item.root || "input"}:${item.relpath}`)) card.classList.add("tm-cut");
    const escapedName = item.name.replace(/[<>&"]/g, (m) => ({"<":"&lt;",">":"&gt;","&":"&amp;","\"":"&quot;"}[m]));
    let mediaHtml = "";
    if (showThumbs) {
      if (item.media_type === "video") {
        const autoplay = autoplayVideos ? "autoplay muted loop playsinline" : "controls muted playsinline";
        mediaHtml = `<div class="tm-preview"><video loading="lazy" src="${mediaUrl(item.relpath, item.root)}" ${autoplay}></video><div class="tm-badge">VIDEO</div></div>`;
      } else {
        mediaHtml = `<div class="tm-preview"><img loading="lazy" decoding="async" data-src="${thumbUrl(item.relpath, item.root, thumbWidthFor(thumbSize))}" data-full="${mediaUrl(item.relpath, item.root)}" alt="${escapedName}" /><span class="tm-selmark"${isSelected ? "" : " style=\"display:none\""}>✓</span></div>`;
      }
    } else {
      mediaHtml = `<div class="tm-preview"><span class="tm-selmark"${isSelected ? "" : " style=\"display:none\""}>✓</span></div>`;
    }
    const nameHtml = showNames ? `<div class="tm-name">${escapedName}</div>` : "";
    const usableInNode = canSelectItem(item);
    // 只有两行信息：文件名 + 「上传/生成时间 · 大小」（路径、类型、Selectable 均已取消）
    const stamp = formatMtime(item.mtime_ns);
    card.innerHTML = `${mediaHtml}${nameHtml}<div class="tm-meta"><span title="${stamp}">${stamp || "—"}</span><span>${Math.round(item.size / 1024)} KB</span></div>`;
    if (!usableInNode) card.classList.add("not-selectable");

    // 点击：多选模式切换勾选；Shift+点击 = 连选两点之间全部；普通模式 = 写入节点
    card.addEventListener("click", (event) => handleCardClick(item, index, event));
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        handleCardClick(item, index, { shiftKey: true, stopPropagation: () => {} });
        return;
      }
      openContextMenu(event, item);
    });

    if (!multiSelect) {
      const actions = document.createElement("div");
      actions.className = "tm-actions";
      const view = document.createElement("button");
      view.className = "tm-btn tm-view";
      view.textContent = t("view");
      view.title = "Open the large preview";
      view.addEventListener("click", (event) => {
        event.stopPropagation();
        openZoom(item);
      });
      actions.appendChild(view);
      if (canDelete && DELETE_ROOTS.includes(item.root || "input")) {
        const del = document.createElement("button");
        del.className = "tm-btn tm-danger";
        del.textContent = t("delete");
        del.addEventListener("click", async (event) => {
          event.stopPropagation();
          if (!confirm(t("deleteFileConfirm", item.relpath))) return;
          try {
            await deleteImage(item.relpath, item.root || "input");
          } catch (err) {
            alert(t("actionFailed", t("delete"), err.message || err));
          }
        });
        actions.appendChild(del);
      }
      card.appendChild(actions);
    }

    observeCardMedia(card);
    return card;
  };

  const appendBatch = () => {
    if (gridState.rendered >= images.length) return;
    const end = Math.min(images.length, gridState.rendered + RENDER_BATCH);
    const frag = document.createDocumentFragment();
    for (let i = gridState.rendered; i < end; i++) frag.appendChild(buildCard(images[i], i));
    grid.appendChild(frag);
    gridState.rendered = end;
    updateGridStatus();
  };
  gridAppendMore = appendBatch;
  appendBatch();
  ensureGridScrollHook(grid);
}

// ---- 卡片交互（点击 / Shift 连选 / 键盘高亮 / 工具栏翻页 / 右键菜单） ----
function gridCardAt(index) {
  return dialog?.querySelector(`.tm-grid .tm-card[data-index="${index}"]`) || null;
}

function focusedItem() {
  return gridState.images[focusedIndex] || null;
}

function setFocused(index, scroll = false) {
  focusedIndex = index;
  const grid = dialog?.querySelector(".tm-grid");
  if (!grid) return;
  for (const card of grid.querySelectorAll(".tm-card")) {
    card.classList.toggle("tm-focused", Number(card.dataset.index) === index);
  }
  if (!scroll) return;
  while (index >= gridState.rendered && gridState.rendered < gridState.images.length) {
    if (typeof gridAppendMore === "function") gridAppendMore();
    else break;
  }
  const card = gridCardAt(index);
  if (card && typeof card.scrollIntoView === "function") card.scrollIntoView({ block: "nearest" });
}

function handleCardClick(item, index, event) {
  event?.stopPropagation?.();
  if (folderSelection.size) {
    folderSelection.clear();
    folderAnchor = null;
    renderFolders();
  }
  setFocused(index, false);
  const images = gridState.images;
  // Shift+点击：#1 进入多选并选中该卡（设为锚点），#2 起选中锚点与当前卡之间全部
  if (event?.shiftKey && images.length) {
    const anchor = rangeAnchor >= 0 && rangeAnchor < images.length ? rangeAnchor : index;
    if (!multiSelect) toggleMultiSelect(true); // 注意：它会把 rangeAnchor 清成 -1，所以先取本地副本
    const from = Math.min(anchor, index);
    const to = Math.max(anchor, index);
    for (let i = from; i <= to; i++) selectedSet.add(images[i].relpath);
    renderGrid();
    // 必须在 renderGrid 之后设锚点：renderGrid 会把 rangeAnchor 复位成 -1
    rangeAnchor = index;
    setFocused(index, false);
    updateDeleteButton();
    return;
  }
  if (multiSelect) {
    if (selectedSet.has(item.relpath)) selectedSet.delete(item.relpath);
    else selectedSet.add(item.relpath);
    rangeAnchor = index;
    const card = gridCardAt(index);
    if (card) {
      const mark = card.querySelector(".tm-selmark");
      if (mark) mark.style.display = selectedSet.has(item.relpath) ? "" : "none";
      card.classList.toggle("tm-selected", selectedSet.has(item.relpath));
    }
  } else if (canSelectItem(item)) {
    rangeAnchor = index;
    setNodeMedia(currentNode, item);
  }
  updateDeleteButton();
}

function selectAllVisible() {
  const images = gridState.images;
  if (!images.length) return;
  const keepFocus = focusedIndex;
  if (!multiSelect) toggleMultiSelect(true);
  folderSelection.clear(); // Ctrl+A 是"选全部文件"，与文件夹选择互斥
  folderAnchor = null;
  for (const item of images) selectedSet.add(item.relpath);
  renderGrid();
  if (keepFocus >= 0) setFocused(keepFocus, false);
  updateDeleteButton();
}

function refreshCurrentCardMark() {
  const grid = dialog?.querySelector(".tm-grid");
  if (!grid) return;
  const value = widgetForNode(currentNode)?.value || "";
  const rel = stripAnnotation(value);
  const root = annotationOf(value) || "input";
  for (const card of grid.querySelectorAll(".tm-card")) {
    const item = gridState.images[Number(card.dataset.index)];
    card.classList.toggle("tm-current", !!item && item.relpath === rel && (item.root || "input") === root);
  }
}

// 打开面板时把「节点当前图」带进视野：必要时追加批次，但最多追加 20 批（1200 张），
// 免得为了滚到第 9000 张又把整棵树渲染回来；没追到时在状态栏里说明。
function revealCurrentCard() {
  const value = widgetForNode(currentNode)?.value || "";
  const rel = stripAnnotation(value);
  if (!rel) return;
  const root = annotationOf(value) || "input";
  const index = gridState.images.findIndex((item) => item.relpath === rel && (item.root || "input") === root);
  if (index < 0) return;
  let guard = 0;
  while (index >= gridState.rendered && gridState.rendered < gridState.images.length && guard < 5) {
    if (typeof gridAppendMore !== "function") break;
    gridAppendMore();
    guard += 1;
  }
  const card = gridCardAt(index);
  if (card && typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ block: "nearest" });
  } else {
    const status = dialog?.querySelector(".tm-grid-status");
    if (status && !status.dataset.hint) {
      status.dataset.hint = "1";
      const hint = document.createElement("span");
      hint.textContent = t("hintCurrent", index + 1);
      status.appendChild(hint);
    }
  }
}

function stepFocused(delta, applyToNode = false) {
  const images = gridState.images;
  if (!images.length) return;
  const base = focusedIndex < 0 ? (delta > 0 ? -1 : images.length) : focusedIndex;
  const next = ((base + delta) % images.length + images.length) % images.length;
  setFocused(next, true);
  const item = images[next];
  if (applyToNode && item && canSelectItem(item)) {
    // 工具栏「上一张/下一张」：写入节点但**不关面板**，方便连续翻
    setNodeMedia(currentNode, item, true).then(() => {
      refreshCurrentCardMark();
      setFocused(next, false);
    }).catch(() => {});
  }
}

function jumpRandom() {
  const images = gridState.images.filter((item) => canSelectItem(item));
  if (!images.length) return;
  const pick = images[Math.floor(Math.random() * images.length)];
  const index = gridState.images.indexOf(pick);
  if (index >= 0) setFocused(index, true);
  setNodeMedia(currentNode, pick, true).then(() => {
    refreshCurrentCardMark();
    if (index >= 0) setFocused(index, false);
  }).catch(() => {});
}

// ---- 批跑：按顺序逐张填入节点并排队，**前一张真正跑完才提交下一张**（防多图同时吃显存） ----
const BATCH_POLL_MS = 1500;
const BATCH_GAP_MS = 600; // 上一张结束后到提交下一张之间的缓冲，给显存回收留时间
const BATCH_SUBMIT_GRACE_MS = 400;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function batchQueueItems() {
  return filteredImages().filter((item) => selectedSet.has(item.relpath) && canSelectItem(item));
}

async function queueCurrentWorkflow() {
  if (typeof app?.graphToPrompt !== "function") {
    throw new Error("当前 ComfyUI 前端没有 graphToPrompt，无法序列化工作流");
  }
  const serialized = await app.graphToPrompt();
  if (!serialized || !serialized.output) throw new Error("工作流序列化失败");
  const clientId = api.clientId || globalThis.crypto?.randomUUID?.() || `tm-${Date.now()}`;
  const payload = { prompt: serialized.output, client_id: clientId };
  if (serialized.workflow) payload.extra_data = { extra_pnginfo: { workflow: serialized.workflow } };
  const response = await api.fetchApi("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.prompt_id) {
    const detail = data?.error?.message || data?.error || data?.node_errors || `HTTP ${response.status}`;
    throw new Error(`提交队列失败：${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
  return data.prompt_id;
}

function executionErrorMessage(status) {
  for (const entry of status?.messages || []) {
    if (Array.isArray(entry) && entry[0] === "execution_error" && entry[1]) {
      return entry[1].exception_message || entry[1].exception_type || "execution error";
    }
  }
  return status?.status_str === "error" ? "execution error" : "";
}

// 等这张图的任务**真正结束**（历史里出现且 completed）；不是等它被排进队列
async function waitForPromptResult(promptId) {
  let idleStreak = 0;
  for (;;) {
    let entry = null;
    try {
      const response = await api.fetchApi(`/history/${promptId}`);
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        entry = data && data[promptId];
      }
    } catch (err) {
      console.warn("Thumbnails Modern: history poll failed", err);
    }
    if (entry) {
      const status = entry.status || {};
      const failure = executionErrorMessage(status);
      if (failure) throw new Error(failure);
      if (status.completed || status.status_str === "success") return entry;
    }
    let queued = true;
    try {
      const qr = await api.fetchApi("/queue");
      const queue = qr.ok ? await qr.json().catch(() => ({})) : {};
      const rows = [...(queue.queue_running || []), ...(queue.queue_pending || [])];
      queued = rows.some((row) => Array.isArray(row) && row[1] === promptId);
    } catch (err) {
      console.warn("Thumbnails Modern: queue poll failed", err);
    }
    idleStreak = queued ? 0 : idleStreak + 1;
    if (!queued && idleStreak >= 3) throw new Error("任务既不在队列也没有历史记录（可能被拒绝或中断）");
    await sleep(BATCH_POLL_MS);
  }
}

function setBatchStatus(text) {
  batchStatusText = text || "";
  updateGridStatus();
}

function normalizeBatchRepeat(value) {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) ? Math.max(1, Math.min(99, parsed)) : 1;
}

function batchQueueTotal(queue) {
  return (queue || []).reduce((sum, entry) => sum + normalizeBatchRepeat(entry.repeat), 0);
}

// 追加到正在跑的队列尾部（同一张允许重复加入）；返回追加的张数
function appendToBatchRun(items, repeat) {
  if (!batchRun || !Array.isArray(items) || !items.length) return 0;
  const reps = normalizeBatchRepeat(repeat);
  for (const item of items) {
    batchRun.queue.push({ item, repeat: reps });
    batchRun.total += reps;
  }
  return items.length;
}

function refreshBatchAddOptions(select) {
  if (!select) return;
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = t("batchAddSelectLabel");
  placeholder.disabled = true;
  placeholder.selected = true;
  select.appendChild(placeholder);
  const current = normalizeBatchRepeat(batchRepeat);
  const counts = [current, 1, 2, 3, 5].filter((n, i, arr) => arr.indexOf(n) === i);
  for (const n of counts) {
    const opt = document.createElement("option");
    opt.value = String(n);
    opt.textContent = t("batchAddOption", n);
    select.appendChild(opt);
  }
  const custom = document.createElement("option");
  custom.value = "custom";
  custom.textContent = t("batchAddCustom");
  select.appendChild(custom);
  select.value = "";
}

function updateBatchButton() {
  const btn = dialog?.querySelector(".tm-batch");
  if (!btn) return;
  const running = !!batchRun;
  // 运行中次数框仍可用：只作用于「追加的那一批」，不改变正在跑的
  const repeatInput = dialog?.querySelector(".tm-repeat-input");
  if (repeatInput) repeatInput.title = running ? t("repeatTipRunning") : t("repeatTip");
  const addSelect = dialog?.querySelector(".tm-batch-add");
  if (addSelect) {
    const wasHidden = addSelect.hidden;
    addSelect.hidden = !running;
    if (running && wasHidden) refreshBatchAddOptions(addSelect);
  }
  if (running) {
    btn.classList.add("active");
    btn.textContent = t("stopWithCount", Math.min(batchRun.done || 0, batchRun.total || 1), batchRun.total || 1);
    btn.title = t("stopTip");
    return;
  }
  btn.classList.remove("active");
  const count = batchQueueItems().length;
  const repeat = normalizeBatchRepeat(batchRepeat);
  btn.textContent = !count ? t("batch") : repeat > 1 ? t("batchWithCountRepeat", count, repeat) : t("batchWithCount", count);
  btn.title = t("batchTip");
}

function addItemsToBatch(items, repeat) {
  if (!Array.isArray(items) || !items.length) {
    alert(t("batchAddEmpty"));
    return;
  }
  if (!batchRun) {
    // 没在跑：直接按这批次数起一轮
    void launchBatchRun(items, repeat);
    return;
  }
  const added = appendToBatchRun(items, repeat);
  updateBatchButton();
  setBatchStatus(t("batchAppended", added, batchRun.queue.length, batchRun.total));
}

async function startBatchRun() {
  if (batchRun) {
    batchRun.stop = true;
    updateBatchButton();
    return;
  }
  let items = batchQueueItems();
  if (!items.length) {
    const all = filteredImages().filter((item) => canSelectItem(item));
    if (!all.length) {
      alert(t("batchNoItems"));
      return;
    }
    if (!confirm(t("batchConfirmAll", all.length))) return;
    items = all;
  }
  void launchBatchRun(items, batchRepeat);
}

// 队列可增长：跑的过程中 appendToBatchRun() 往尾部追加，total 随之变大，
// 进度分母与「停止 (done/total)」标签都读实时值。每项自带走几次。
async function launchBatchRun(items, repeat) {
  if (batchRun || !Array.isArray(items) || !items.length) return;
  const reps = normalizeBatchRepeat(repeat);
  const queue = items.map((item) => ({ item, repeat: reps }));
  batchRun = { queue, cursor: 0, done: 0, total: batchQueueTotal(queue), stop: false };
  updateBatchButton();
  let failure = null;
  try {
    for (;;) {
      if (batchRun.stop) break;
      if (batchRun.cursor >= batchRun.queue.length) break;
      const entry = batchRun.queue[batchRun.cursor];
      const item = entry.item;
      const itemRepeat = normalizeBatchRepeat(entry.repeat);
      for (let r = 0; r < itemRepeat; r++) {
        if (batchRun.stop) break;
        const detail = itemRepeat > 1 ? t("batchRepeatDetail", r + 1, itemRepeat) : "";
        const position = batchRun.done + 1;
        setBatchStatus(t("batchFill", position, batchRun.total, item.name, detail));
        if (r === 0) {
          // 同一张图重复跑时不必重复写节点值
          await setNodeMedia(currentNode, item, true);
          await sleep(BATCH_SUBMIT_GRACE_MS);
        }
        if (batchRun.stop) break;
        setBatchStatus(t("batchSubmitted", position, batchRun.total, detail));
        const promptId = await queueCurrentWorkflow();
        await waitForPromptResult(promptId);
        batchRun.done += 1;
        updateBatchButton();
        if (batchRun.done < batchRun.total) await sleep(BATCH_GAP_MS);
      }
      if (batchRun.stop) break;
      batchRun.cursor += 1;
    }
  } catch (err) {
    failure = err;
    alert(t("batchInterrupted", err.message || err));
  } finally {
    const stopped = !!(batchRun && batchRun.stop);
    const doneCount = batchRun ? batchRun.done : 0;
    const finalTotal = batchRun ? batchRun.total : 0;
    batchRun = null;
    updateBatchButton();
    setBatchStatus(failure
      ? t("batchFailed", doneCount, finalTotal)
      : stopped
        ? t("batchStopped", doneCount, finalTotal)
        : t("batchDone", finalTotal));
    setTimeout(() => {
      if (!batchRun) {
        batchStatusText = "";
        updateGridStatus();
      }
    }, 8000);
  }
}


// ---- 卡片右键菜单 ----
function closeContextMenu() {
  if (!contextMenu) return;
  contextMenu.remove();
  contextMenu = null;
}

async function copyItemAbsolutePath(item) {
  const params = new URLSearchParams({ root: item.root || "input", folder: item.folder === "." ? "" : item.folder });
  const response = await api.fetchApi(`/thumbnails-modern/folder_path?${params.toString()}`);
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
  const sep = String(data.path).includes("\\") ? "\\" : "/";
  const full = String(data.path).endsWith(sep) ? `${data.path}${item.name}` : `${data.path}${sep}${item.name}`;
  if (!(await copyTextToClipboard(full))) window.prompt(t("copyAbsPrompt"), full);
}

function openContextMenu(event, item) {
  closeContextMenu();
  const rootId = item.root || "input";
  const menu = document.createElement("div");
  menu.className = "tm-menu";
  const addItem = (label, handler, opts = {}) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tm-menu-item" + (opts.danger ? " tm-danger" : "");
    btn.textContent = label;
    btn.addEventListener("click", async (clickEvent) => {
      clickEvent.stopPropagation();
      closeContextMenu();
      try {
        await handler();
      } catch (err) {
        alert(t("actionFailed", label, err.message || err));
      }
    });
    menu.appendChild(btn);
  };
  const addSeparator = () => {
    const line = document.createElement("div");
    line.className = "tm-menu-sep";
    menu.appendChild(line);
  };

  if (canSelectItem(item)) {
    addItem(t("menuPick"), () => setNodeMedia(currentNode, item));
    addItem(t("menuBatchAdd", normalizeBatchRepeat(batchRepeat)), () => addItemsToBatch([item], batchRepeat));
    addItem(t("menuBatchAddCustom"), async () => {
      const input = window.prompt(t("batchAddPrompt", batchRepeat), String(batchRepeat));
      if (input === null) return;
      await addItemsToBatch([item], normalizeBatchRepeat(input));
    });
  }
  addItem(t("menuPreview"), () => openZoom(item));
  addSeparator();
  addItem(t("menuCopyName"), async () => { if (!(await copyTextToClipboard(item.name))) window.prompt("Copy file name:", item.name); });
  addItem(t("menuCopyRel"), async () => { if (!(await copyTextToClipboard(item.relpath))) window.prompt("Copy relative path:", item.relpath); });
  addItem(t("menuCopyAbs"), () => copyItemAbsolutePath(item));
  addSeparator();
  addItem(t("menuCut"), () => {
    cutBuffer = [{ root: rootId, relpath: item.relpath }];
    cutSet.clear();
    cutSet.add(`${rootId}:${item.relpath}`);
    updateCutButtons();
    renderGrid();
  });
  if (getSettingValue(SETTINGS.deleteEnabled, true) && DELETE_ROOTS.includes(rootId)) {
    addItem(t("menuDelete"), async () => {
      if (!confirm(t("deleteFileConfirm", item.relpath))) return;
      await deleteImage(item.relpath, rootId);
      await refreshListingInPlace(true);
    }, { danger: true });
  }

  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  contextMenu = menu;
}

// ---- Copy the absolute path of the selected folder (sidebar footer button) ----
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand && document.execCommand("copy");
    area.remove();
    return !!ok;
  } catch {
    return false;
  }
}

function flashButtonLabel(btn, text, fallback) {
  if (!btn) return;
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.textContent = text;
  setTimeout(() => {
    btn.textContent = btn.dataset.label || fallback;
  }, 1400);
}

// ---- Copy every folder path under the current root (upward menu) ----
function currentRootLabel() {
  const roots = currentData?.roots || [{ id: "input", label: "input" }];
  const found = roots.find((root) => root.id === currentRoot) || roots[0];
  return rootButtonLabel(found || { id: "input", label: "input" });
}

async function copyAllFolderPaths() {
  const btn = dialog?.querySelector(".tm-copy-path");
  const rootId = (currentRoot || "input").toLowerCase();
  try {
    const response = await api.fetchApi(
      `/thumbnails-modern/folder_paths?root=${encodeURIComponent(rootId)}`
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
    const paths = Array.isArray(data.paths) ? data.paths : [];
    if (!paths.length) {
      alert(t("copyAllEmpty"));
      return;
    }
    const text = paths.join("\n");
    if (await copyTextToClipboard(text)) {
      flashButtonLabel(btn, t("copyAllDone", paths.length), t("copyPath"));
      if (data.truncated) alert(t("copyAllTruncated", paths.length));
    } else {
      window.prompt(t("copyAllPrompt", paths.length), text);
    }
  } catch (err) {
    alert(t("actionFailed", t("copyAllFolders", currentRootLabel()), err.message || err));
  }
}

// 侧栏底部贴着窗口底边：菜单向上展开
function openCopyMenu(anchor) {
  if (!anchor) return;
  closeContextMenu();
  const menu = document.createElement("div");
  menu.className = "tm-menu tm-menu-up";
  const addItem = (label, handler) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tm-menu-item";
    btn.textContent = label;
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      closeContextMenu();
      try {
        await handler();
      } catch (err) {
        alert(t("actionFailed", label, err.message || err));
      }
    });
    menu.appendChild(btn);
  };
  addItem(t("copyCurrentFolder"), () => copyCurrentFolderPath());
  addItem(t("copyAllFolders", currentRootLabel()), () => copyAllFolderPaths());
  document.body.appendChild(menu);
  const rect = anchor.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - box.width - 8));
  const top = Math.max(8, rect.top - box.height - 6);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  contextMenu = menu;
}

async function copyCurrentFolderPath() {
  const btn = dialog?.querySelector(".tm-copy-path");
  const rootId = (currentRoot || "input").toLowerCase();
  const folder = normalizeFolder(currentFolder);
  try {
    const params = new URLSearchParams({ root: rootId, folder: folder === "." ? "" : folder });
    const response = await api.fetchApi(`/thumbnails-modern/folder_path?${params.toString()}`);
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
    if (await copyTextToClipboard(data.path)) {
      flashButtonLabel(btn, t("copied"), t("copyPath"));
    } else {
      window.prompt(t("copyPathPrompt"), data.path);
    }
  } catch (err) {
    alert(t("actionFailed", t("copyPath"), err.message || err));
  }
}

// ---- Large preview (panel-sized, arrows in the gutters) ----
let zoomItems = [];
let zoomIndex = 0;

function renderZoom() {
  const media = dialog?.querySelector(".tm-zoom-media");
  if (!media) return;
  const item = zoomItems[zoomIndex];
  media.innerHTML = "";
  if (!item) return;
  const url = mediaUrl(item.relpath, item.root);
  if (item.media_type === "video") {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    media.appendChild(video);
  } else {
    const img = document.createElement("img");
    img.src = url;
    img.alt = item.name || "";
    media.appendChild(img);
  }
  const count = dialog?.querySelector(".tm-zoom-count");
  if (count) count.textContent = `${zoomIndex + 1} / ${zoomItems.length}`;
  const solo = zoomItems.length < 2;
  for (const sel of [".tm-zoom-nav.prev", ".tm-zoom-nav.next"]) {
    const nav = dialog?.querySelector(sel);
    if (nav) nav.style.display = solo ? "none" : "";
  }
}

function openZoom(item) {
  zoomItems = filteredImages();
  const wantedRoot = item?.root || "input";
  const found = zoomItems.findIndex((entry) => entry.relpath === item?.relpath && (entry.root || "input") === wantedRoot);
  if (found < 0 || !zoomItems.length) return;
  zoomIndex = found;
  dialog?.querySelector(".tm-zoom")?.classList.add("open");
  renderZoom();
}

function closeZoom() {
  dialog?.querySelector(".tm-zoom")?.classList.remove("open");
  const media = dialog?.querySelector(".tm-zoom-media");
  if (media) media.innerHTML = "";
}

function stepZoom(delta) {
  if (!zoomItems.length) return;
  zoomIndex = ((zoomIndex + delta) % zoomItems.length + zoomItems.length) % zoomItems.length;
  renderZoom();
}

function isZoomOpen() {
  return !!dialog?.querySelector(".tm-zoom.open");
}

async function openDialog(node, refresh = false) {
  // Check global setting: Auto Refresh Folder
  if (refresh === false) {
    refresh = getSettingValue(SETTINGS.autoRefreshFolder, false);
  }
  ensureDialog();
  currentNode = node;
  currentData = await fetchListing(refresh);

  // 最近上传/编辑的文件可能还没进缓存：节点当前值若不在列表里，强制重扫一次
  const nodeValue = widgetForNode(node)?.value || "";
  const nodePlain = stripAnnotation(nodeValue);
  const nodeRoot = annotationOf(nodeValue) || splitRelpath(nodeValue).root || "input";
  if (nodePlain && !(currentData?.images || []).some((item) => item.relpath === nodePlain && (item.root || "input") === nodeRoot)) {
    try {
      currentData = await fetchListing(true);
    } catch (err) {
      console.warn("Media Browser: forced refresh failed", err);
    }
  }

  const roots = currentData?.roots || [{ id: "input", label: "input" }];
  const widgetValue = widgetForNode(node)?.value || "";
  const widgetValueRoot = annotationOf(widgetValue) || splitRelpath(widgetValue).root;
  // 首次默认 input；之后每次进入面板都回到上一次浏览的根目录
  const rememberedRoot = getRememberedRoot(node);
  const preferredRoot = rememberedRoot || DEFAULT_ROOT_ID;
  currentRoot = roots.some((r) => r.id === preferredRoot)
    ? preferredRoot
    : (roots.some((r) => r.id === widgetValueRoot) ? widgetValueRoot : roots[0].id);
  renderRootButtons();
  rememberRoot(node, currentRoot);

  // Important: keep the last browsed folder when reopening the browser.
  // Only fall back to the image value's folder when the node has not remembered one yet.
  if (!hasExplicitRememberedFolder(node)) {
    syncNodeFolderFromValue(node, currentData);
  }

  currentFolder = getRememberedFolder(node);
  const folderInCurrentRoot = (folder) => !folder.root || folder.root === currentRoot;
  if (!isVirtualFolder(currentFolder)) {
    const hasFolder = (currentData?.folders || []).some((folder) => folder.path === currentFolder && folderInCurrentRoot(folder));
    if (!hasFolder) {
      currentFolder = folderFromRelpath(widgetForNode(node)?.value || ".") || ".";
    }
    const fallbackExists = (currentData?.folders || []).some((folder) => folder.path === currentFolder && folderInCurrentRoot(folder));
    if (!fallbackExists) currentFolder = ".";
  }
  rememberFolder(node, currentFolder);
  updateWidgetChoicesForFolder(node, currentFolder, currentData);
  currentSearch = "";
  currentShowImages = true;
  currentShowVideos = true;
  multiSelect = false;
  selectedSet.clear();
  folderSelection.clear();
  folderAnchor = null;
  cutFolderSet.clear();
  const multiBtn = dialog.querySelector(".tm-multi");
  if (multiBtn) multiBtn.classList.remove("active");
  updateDeleteButton();
  updateFolderDeleteButton();
  dialog.querySelector(".tm-search").value = "";
  closeZoom();
  renderFolders();
  renderGrid();
  updateRootActions();
  updateBatchButton();
  dialog.style.display = "flex";
  revealCurrentCard();
  // Auto refresh while dialog is open (keeps new uploads visible without manual Refresh)
  stopAutoRefresh();
  if (getSettingValue(SETTINGS.autoRefreshFolder, false)) {
    refreshTimer = setInterval(async () => {
      try {
        await refreshListingInPlace(true);
      } catch (err) {
        console.warn("Thumbnails Modern: auto-refresh failed", err);
      }
    }, REFRESH_INTERVAL_MS);
  }
  document.addEventListener("keydown", onDialogKeydown);
}

function addBrowserButton(node) {
  if (node.__tmBrowserButton) return;
  node.__tmBrowserButton = true;
  if (!hasExplicitRememberedFolder(node)) {
    syncNodeFolderFromValue(node);
  }
  const imageWidget = widgetForNode(node);
  if (imageWidget && !imageWidget.__tmWrappedCallback) {
    const originalCallback = imageWidget.callback;
    imageWidget.callback = function (value, ...args) {
      const folder = folderFromRelpath(value);
      rememberFolder(node, folder);
      // 原生「选择文件上传」/其他扩展改值：先把新值保住并补进下拉，再强制刷新列表，
      // 避免用旧缓存把它覆盖成文件夹里的第一张（否则上传完看不到最新文件）。
      keepWidgetChoice(node, value);
      refreshChoicesAfterValueChange(node, value);
      fitNodePreviewToMedia(node, value, mediaModeForNode(node));
      return typeof originalCallback === "function" ? originalCallback.call(this, value, ...args) : undefined;
    };
    imageWidget.__tmWrappedCallback = true;
  }
  const widget = node.addWidget?.("button", t("browseMedia"), null, async () => {
    try {
      await openDialog(node, false);
    } catch (err) {
      alert(`Media browser could not be opened: ${err.message || err}`);
    }
  });
  if (widget) widget.serialize = false;
}


async function refreshNodeFolderChoices(node, force = false) {
  try {
    let data = await fetchListing(force);
    const widgetValue = widgetForNode(node)?.value || "";
    const widgetRoot = annotationOf(widgetValue) || splitRelpath(widgetValue).root || "input";
    // 当前值（刚上传/刚选中的文件）若不在缓存列表里，先强制重扫，避免被下拉重建时改掉
    const plain = stripAnnotation(widgetValue);
    const known = (data?.images || []).some((item) => item.relpath === plain && (item.root || "input") === widgetRoot);
    if (plain && !known) {
      try {
        data = await fetchListing(true);
      } catch (err) {
        console.warn("Thumbnails Modern: forced refresh failed", err);
      }
    }
    const folder = getRememberedFolder(node);
    const exists = (data?.folders || []).some((item) => item.path === folder && (!item.root || item.root === widgetRoot));
    const targetFolder = exists ? folder : folderFromRelpath(widgetValue || ".") || ".";
    rememberFolder(node, targetFolder);
    updateWidgetChoicesForFolder(node, targetFolder, data, { keepValue: widgetValue, root: widgetRoot });
    const currentValue = widgetForNode(node)?.value;
    if (currentValue) fitNodePreviewToMedia(node, currentValue, mediaModeForNode(node));
  } catch (err) {
    console.warn("Thumbnails Modern: could not refresh folder choices", err);
  }
}

app.registerExtension({
  name: EXT_NAME,
  settings: [
    { id: SETTINGS.thumbs, name: "Show thumbnails", type: "boolean", defaultValue: true },
    { id: SETTINGS.names, name: "Show file names", type: "boolean", defaultValue: true },
    { id: SETTINGS.size, name: "Thumbnail size", type: "slider", defaultValue: 120, attrs: { min: 72, max: 320, step: 8 } },
    { id: SETTINGS.previewHeight, name: "Preview height", type: "slider", defaultValue: 160, attrs: { min: 96, max: 360, step: 8 } },
    { id: SETTINGS.columns, name: "Grid columns", type: "slider", defaultValue: 5, attrs: { min: 2, max: 10, step: 1 } },
    { id: SETTINGS.fit, name: "Preview fit", type: "combo", options: ["contain", "cover"], defaultValue: "contain" },
    { id: SETTINGS.autoResizeNode, name: "Auto resize node to media", type: "boolean", defaultValue: false },
    { id: SETTINGS.autoRefreshFolder, name: "Auto refresh folder", type: "boolean", defaultValue: true },
    { id: SETTINGS.autoplayVideos, name: "Autoplay video previews", type: "boolean", defaultValue: true },
    { id: SETTINGS.deleteEnabled, name: "Enable delete button", type: "boolean", defaultValue: true },
    { id: SETTINGS.sortMode, name: "Sort mode", type: "combo", options: ["date_desc", "date_asc", "name_asc", "name_desc"], defaultValue: "date_desc" },
  ],
  async nodeCreated(node) {
    if (!["LoadImage", "LoadVideo"].includes(node.comfyClass)) return;
    addBrowserButton(node);
    refreshNodeFolderChoices(node, false);
  },
  async loadedGraphNode(node) {
    if (!["LoadImage", "LoadVideo"].includes(node.comfyClass)) return;
    addBrowserButton(node);
    refreshNodeFolderChoices(node, false);
  },
});
