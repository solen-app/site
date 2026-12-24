const $ = (selector) => document.querySelector(selector);
const count = new Intl.NumberFormat("zh-CN");
const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Taipei", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hour12: false,
});
const platforms = {
  macos: "macOS · Apple 芯片",
  windows: "Windows · x64 安装版",
  "windows-portable": "Windows · x64 便携版",
  "windows-arm64": "Windows · ARM64 安装版",
  "windows-arm64-portable": "Windows · ARM64 便携版",
  linux: "Linux · x64 DEB",
  "linux-arm64": "Linux · ARM64 DEB",
  "linux-rpm": "Linux · x64 RPM",
  "linux-arm64-rpm": "Linux · ARM64 RPM",
  "linux-flatpak": "Linux · x64 Flatpak",
  "linux-arm64-flatpak": "Linux · ARM64 Flatpak",
};
const officialPlatforms = new Set(["macos", "windows", "windows-portable", "linux"]);

function node(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text != null) element.textContent = text;
  return element;
}

const format = (n) => n == null ? "—" : count.format(n);
const date = (day) => day.slice(5).replace("-", "/");
const sum = (values) => values.reduce((a, b) => a + b, 0);

function metric(label, value, note) {
  const card = node("div", "card metric");
  card.append(node("p", "", label), node("strong", "", format(value)), node("small", "", note));
  return card;
}

function group(cls, ...items) {
  const div = node("div", cls);
  div.append(...items);
  return div;
}

function panel(title, tag) {
  const section = node("section", "card panel");
  const top = group("panel-top", node("h2", "", title));
  if (tag) top.append(node("small", "", tag));
  section.append(top);
  return section;
}

function ranking(title, unit, rows, empty, limit) {
  const section = panel(title, unit);
  if (!rows.length) {
    section.append(node("p", "empty", empty));
    return section;
  }
  const list = node("ol", "ranking");
  rows.sort((a, b) => b[1] - a[1]);
  for (const [label, value] of rows.slice(0, limit)) {
    const item = node("li");
    const bar = node("div", "track");
    const fill = node("div");
    fill.style.width = (rows[0][1] ? value / rows[0][1] * 100 : 0) + "%";
    bar.append(fill);
    item.append(group("row", node("bdi", "", label), node("span", "", format(value))), bar);
    list.append(item);
  }
  section.append(list);
  return section;
}

function svg(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function plot(days, values, label) {
  const container = node("div", "chart");
  const reading = node("p", "reading");
  const grid = node("div", "grid");
  const graph = node("div", "graph");
  container.append(reading, grid);
  grid.append(graph);

  const raw = Math.max(4, ...values) / 4;
  const step = 10 ** Math.floor(Math.log10(raw));
  const high = Math.ceil(raw / step) * step * 4;
  for (let i = 0; i <= 4; i++) {
    const tick = node("span", "tick", format(high / 4 * (4 - i)));
    tick.style.top = i * 25 + "%";
    grid.append(tick);
  }
  const image = svg("svg", { viewBox: "0 0 1000 100", preserveAspectRatio: "none", "aria-hidden": "true" });
  const gradient = svg("linearGradient", { id: "fade", x2: 0, y2: 1 });
  gradient.append(svg("stop", { offset: 0, "stop-opacity": .28 }), svg("stop", { offset: 1, "stop-opacity": .01 }));
  image.append(gradient);
  graph.append(image);
  const x = i => 100 * i / (days.length - 1);
  const y = i => 100 * (1 - values[i] / high);
  const labels = days.length === 7 ? [0, 2, 4, 6] : [0, 7, 14, 21, 29];
  let path = "";
  let start = 0;
  for (let i = 0; i < days.length; i++) {
    if (labels.includes(i)) {
      const tick = node("span", "date", date(days[i]));
      tick.style.left = x(i) + "%";
      grid.append(tick);
    }
    if (values[i] == null) continue;
    if (!path) start = i;
    path += (path ? " L" : "M") + x(i) * 10 + " " + y(i);
    if (values[i + 1] == null) {
      image.append(
        svg("path", { d: path + " V100 H" + x(start) * 10 + " Z", fill: "url(#fade)" }),
        svg("path", { d: path, class: "line", "vector-effect": "non-scaling-stroke" })
      );
      path = "";
    }
    const dot = node("i", "dot");
    dot.style.left = x(i) + "%";
    dot.style.top = y(i) + "%";
    graph.append(dot);
  }

  graph.tabIndex = 0;
  graph.setAttribute("role", "slider");
  graph.setAttribute("aria-label", label + "，用方向键按日查看");
  graph.setAttribute("aria-valuemin", "1");
  graph.setAttribute("aria-valuemax", days.length);
  const cursor = node("i", "cursor");
  const marker = node("i", "marker");
  cursor.append(marker);
  graph.append(cursor);
  let index;
  function selectDay(next) {
    index = Math.max(0, Math.min(next, days.length - 1));
    const value = values[index];
    const text = date(days[index]) + "  " + (value == null ? "暂无数据" : format(value) + " 次");
    graph.setAttribute("aria-valuenow", index + 1);
    graph.setAttribute("aria-valuetext", text);
    reading.textContent = text;
    cursor.style.left = x(index) + "%";
    marker.hidden = value == null;
    marker.style.top = y(index) + "%";
  }
  selectDay(days.length - 1);
  graph.onpointerdown = graph.onpointermove = event => {
    const rect = graph.getBoundingClientRect();
    selectDay(Math.round((event.clientX - rect.left) / rect.width * (days.length - 1)));
  };
  graph.onkeydown = event => {
    const keys = {
      ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index - 1, ArrowUp: index + 1,
      Home: 0, End: days.length - 1,
    };
    if (Object.hasOwn(keys, event.key)) {
      event.preventDefault();
      selectDay(keys[event.key]);
    }
  };
  return container;
}

function trend(title, days, series) {
  const section = panel(title);
  const options = node("div", "options");
  const body = node("div", "chart-body");
  section.append(body);
  function show(label) {
    for (const button of options.children) button.setAttribute("aria-pressed", button.textContent === label);
    const values = series[label];
    body.replaceChildren(values.every(n => n == null)
      ? node("p", "empty", "所选日期暂无数据")
      : plot(days, values, label));
  }
  const labels = Object.keys(series);
  if (labels.length > 1) {
    section.firstChild.append(options);
    for (const label of labels) {
      const button = node("button", "", label);
      button.onclick = () => show(label);
      options.append(button);
    }
  }
  show(labels.find(label => series[label].some(n => n != null)) ?? labels[0]);
  return section;
}

function packages(data, tracked) {
  const last = data.snapshotAt && clock.format(new Date(data.snapshotAt));
  const comparable = data.snapshotStartAt && last && data.releases.some(row => row.delta != null);
  const period = comparable ? clock.format(new Date(data.snapshotStartAt)) + " — " + last : last;
  const section = panel("各版本安装包", period ? "GitHub 快照 " + period : "暂无 GitHub 快照");
  const rows = new Map();
  function rowFor({ version, platform }) {
    const key = version + "/" + platform;
    if (!rows.has(key)) rows.set(key, { version, platform, starts: tracked ? 0 : null, snapshots: [] });
    return rows.get(key);
  }
  for (const release of data.releases) rowFor(release).snapshots.push(release);
  for (const download of data.downloads) {
    const row = rowFor(download);
    if (tracked && download.kind === "start") row.starts += download.total;
  }
  if (!rows.size) {
    section.append(node("p", "empty", "暂无安装包数据"));
    return section;
  }
  const table = node("table");
  table.setAttribute("aria-label", "安装包请求和 GitHub 下载量");
  const header = table.createTHead().insertRow();
  for (const label of ["版本与平台", "官网发起", "GitHub 增量", "GitHub 累计"]) header.append(node("th", "", label));
  const body = table.createTBody();
  const ordered = [...rows.values()].sort((a, b) =>
    b.version.localeCompare(a.version, "en", { numeric: true }) || a.platform.localeCompare(b.platform));
  for (const { version, platform, starts, snapshots } of ordered) {
    const tr = body.insertRow();
    const asset = node("th", "", platforms[platform] ?? platform);
    asset.scope = "row";
    asset.prepend(node("small", "", "v" + version));
    tr.append(asset);
    const delta = snapshots.length && snapshots.every(s => s.delta != null) ? sum(snapshots.map(s => s.delta)) : null;
    const total = snapshots.length ? sum(snapshots.map(s => s.downloads)) : null;
    for (const value of [starts, delta, total]) tr.insertCell().textContent = format(value);
  }
  section.append(group("scroll", table),
    node("p", "note", "GitHub 增量取首日和末日两次采样的差值，缺少可比数据时显示「—」。官网请求和 GitHub 下载可能重叠，请勿相加。"));
  return section;
}

function report(data, view) {
  const days = [];
  for (let d = Date.parse(data.start); d <= Date.parse(data.today); d += 86400000) {
    days.push(new Date(d).toISOString().slice(0, 10));
  }
  const daily = new Map(data.traffic.map(row => [row.day, row]));
  const visits = days.map(day => daily.get(day)?.visits ?? null);
  const views = days.map(day => daily.get(day)?.views ?? null);
  const starts = data.downloads.filter(row => row.kind === "start");
  const tracked = data.trackingSince && data.trackingSince <= data.today;
  const requestCount = rows => tracked ? sum(rows.map(row => row.total)) : null;
  const downloads = days.map(day => tracked && day >= data.trackingSince
    ? requestCount(starts.filter(row => row.day === day)) : null);
  const coverage = values => values.filter(n => n != null).length;
  const total = values => coverage(values) ? sum(values.filter(n => n != null)) : null;
  const scope = values => "有数据 " + coverage(values) + " / " + days.length + " 天";
  const traffic = () => metric("官网访问次数", total(visits), scope(visits));
  const pageViews = () => metric("页面浏览量", total(views), scope(views));
  const requests = () => metric("官网发起下载", total(downloads), tracked ? "已启用 " + coverage(downloads) + " / " + days.length + " 天" : "尚未接入");
  const platformChart = () => ranking("各平台下载", "官网发起次数", tracked
    ? Object.entries(platforms)
        .map(([key, label]) => [key, label, requestCount(starts.filter(row => row.platform === key))])
        .filter(([key, , value]) => officialPlatforms.has(key) || value > 0)
        .map(([, label, value]) => [label, value])
    : [], "官网尚无下载统计");
  const sources = limit => ranking("访问来源", "访问次数", data.sources
    .map(s => [s.host, s.visits]), "暂无来源数据", limit);
  const pages = limit => ranking("热门页面", "浏览量", data.pages
    .map(p => [p.path, p.views]), "暂无页面数据", limit);
  const items = [];
  const notes = [];

  if (view === "overview") {
    const github = data.releases.length ? sum(data.releases.map(row => row.downloads)) : null;
    items.push(
      group("metrics", traffic(), pageViews(), requests(),
        metric("GitHub 累计下载", github, data.snapshotAt ? "截至 " + clock.format(new Date(data.snapshotAt)) : "尚无快照")),
      group("split", trend("每日趋势", days, { 访问: visits, 浏览: views, 下载: downloads }), platformChart()),
      group("pair", sources(5), pages(5))
    );
    notes.push("官网请求和 GitHub 下载可能重叠，两项均无法推算安装人数。");
  }
  if (view === "downloads") {
    const result = kind => requestCount(data.downloads.filter(row => row.kind === kind));
    items.push(
      group("metrics", requests(),
        metric("分段请求", result("partial"), "非首段，含断点续传"),
        metric("范围错误", result("range_error"), "请求区间无效"),
        metric("请求失败", result("failed"), "服务器错误（5xx）")),
      group("split", trend("官网每日发起下载", days, { 下载: downloads }), platformChart()),
      packages(data, tracked)
    );
    notes.push("官网发起下载统计完整响应和从首字节开始的分段响应，排除单字节探测。统计写入中断时可能少计，无法确认下载完成或安装。");
  }
  if (view === "promotion") {
    items.push(
      group("metrics three", traffic(), pageViews(), requests()),
      group("pair", sources(), pages())
    );
    notes.push("来源按访问次数排名，未记录每次下载对应的来源。");
  }
  if (view === "plugins") {
    const plugins = data.pages.filter(page => /^\/(zh\/)?plugins(\/|$)/.test(page.path));
    const zh = plugins.filter(page => page.path.startsWith("/zh/"));
    const en = plugins.filter(page => !page.path.startsWith("/zh/"));
    const viewsFor = rows => rows.length ? sum(rows.map(row => row.views)) : null;
    const paths = (title, rows) => ranking(title, "浏览量", rows.map(p => [p.path, p.views]), "暂无浏览数据");
    items.push(
      group("metrics three",
        metric("插件页浏览量", viewsFor(plugins), "含目录和开发文档"),
        metric("中文页面", viewsFor(zh), "/zh/plugins"),
        metric("英文页面", viewsFor(en), "/plugins")),
      group("pair", paths("中文页面明细", zh), paths("英文页面明细", en))
    );
    notes.push("插件页浏览量仅反映官网访问，未统计客户端中的插件安装或使用情况。");
  }
  if (view !== "downloads") notes.push("Cloudflare Web Analytics 记录访问次数和浏览量，无法据此推算活跃用户数。");
  if (view !== "plugins" && tracked && data.trackingSince > data.start) notes.push("官网从 " + data.trackingSince + " 开始统计下载。");
  if (view !== "plugins" && view !== "downloads" && (coverage(visits) < days.length || coverage(views) < days.length)) {
    notes.push("部分日期缺少访问数据，合计仅含有数据的日期。");
  }
  return [...items, node("p", "notes", notes.join(" "))];
}

let data;
function render() {
  const links = [...document.querySelectorAll("nav a")];
  const current = links.find(link => link.hash === location.hash) || links[0];
  for (const link of links) {
    if (link === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("h1").textContent = current.textContent;
  document.title = current.textContent + " · Solen 统计";
  if (!data) return;
  $("#period").replaceChildren(
    node("span", "", data.start + " — " + data.today),
    node("span", "", "台北时间 " + clock.format(new Date(data.updatedAt)) + " 更新")
  );
  $("#status").replaceChildren(...data.issues.map(issue => node("p", "alert", issue)));
  $("#report").replaceChildren(...report(data, current.hash.slice(1)));
}

async function load() {
  const select = $("#days");
  select.disabled = $("#refresh").disabled = true;
  data = null;
  $("#period").textContent = "";
  $("#report").replaceChildren();
  $("#status").textContent = "正在读取统计数据…";
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 20000);
  try {
    const response = await fetch("/api/report?days=" + select.value, {
      cache: "no-store", redirect: "manual", signal: abort.signal,
    });
    if (response.type === "opaqueredirect" || [401, 403].includes(response.status)) {
      $("#status").replaceChildren(node("p", "alert", "登录已过期或暂无访问权限，请重新加载页面并登录。"));
      return;
    }
    const result = await response.json();
    if (!response.ok) {
      $("#status").replaceChildren(node("p", "alert", result.error || "请求失败，请稍后刷新。"));
      return;
    }
    data = result;
    render();
  } catch (error) {
    data = null;
    const message = abort.signal.aborted ? "请求超时" : "无法读取统计数据";
    $("#status").replaceChildren(node("p", "alert", message + "，请稍后刷新。"));
    console.error(error);
  } finally {
    clearTimeout(timeout);
    select.disabled = $("#refresh").disabled = false;
  }
}

$(".skip").onclick = event => {
  event.preventDefault();
  $("#report").focus();
};
window.addEventListener("hashchange", render);
$("#days").onchange = $("#refresh").onclick = load;
render();
load();
