import QRCode from "qrcode";

const CONFIG = window.__WISH_JAR_CONFIG__ || {};
const API_BASE = String(CONFIG.apiBase || "").replace(/\/$/, "");
const DB_KEY = "wish-jar-local-v1";
const GUEST_KEY = "wish-jar-guest-token";
const ADMIN_KEYS_KEY = "wish-jar-admin-keys";
const now = new Date();
const NEW_YEAR = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
const DEFAULT_TITLE = "来我的新年愿望罐，投一句祝福吧";
const palette = ["red", "gold", "mint", "blue"];
const colorHex = { red: "#f16a5d", gold: "#efc267", mint: "#76d2ba", blue: "#79b8ee" };
const colorRgb = { red: "241,95,84", gold: "244,199,109", mint: "118,212,188", blue: "120,185,240" };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getGuestToken() {
  let token = localStorage.getItem(GUEST_KEY);
  if (!token) {
    token = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(GUEST_KEY, token);
  }
  return token;
}

function adminKeys() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_KEYS_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveAdminKey(id, key) {
  const keys = adminKeys();
  keys[id] = key;
  localStorage.setItem(ADMIN_KEYS_KEY, JSON.stringify(keys));
}

function formatNumber(value) {
  return new Intl.NumberFormat("zh-CN").format(value);
}

function showToast(message) {
  const toast = $("#toast");
  $("#toastText").textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function relativeTime(timestamp) {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function formatDateTime(value) {
  if (!value) return "立即公开";
  const date = new Date(value);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${y} 年 ${m} 月 ${d} 日 ${h}:${min}`;
}

function toLocalInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/* ---------- 本地演示适配器：不配置云端时使用同一套业务接口 ---------- */
function demoMessages() {
  const t = Date.now();
  return [
    { id: "d1", name: "晚风", text: "愿新的一年，所有认真生活的人都被温柔以待。", color: "red", createdAt: t - 43 * 60000, guestId: "demo-a" },
    { id: "d2", name: "小满", text: "希望 2027 的我们，比今年更自由、更勇敢。", color: "gold", createdAt: t - 36 * 60000, guestId: "demo-b" },
    { id: "d3", name: "阿栀", text: "家人平安健康，想见的人都能见到。", color: "mint", createdAt: t - 29 * 60000, guestId: "demo-c" },
    { id: "d4", name: "北极星", text: "去更远的地方，看更大的世界。", color: "blue", createdAt: t - 22 * 60000, guestId: "demo-d" },
    { id: "d5", name: "七喜", text: "今年存下的不只是钱，还有好多闪闪发光的瞬间。", color: "gold", createdAt: t - 17 * 60000, guestId: "demo-e" },
    { id: "d6", name: "山茶", text: "世界和平，猫猫都有小鱼干。", color: "mint", createdAt: t - 12 * 60000, guestId: "demo-f" },
    { id: "d7", name: "小鹿", text: "希望我们明年今天，还是彼此。", color: "red", createdAt: t - 8 * 60000, guestId: "demo-g" },
    { id: "d8", name: "可乐", text: "少一点失眠，多一点快乐和勇气。", color: "blue", createdAt: t - 3 * 60000, guestId: "demo-h" },
  ];
}

function freshLocalDb() {
  return {
    jars: {
      "demo-2027": {
        id: "demo-2027",
        title: DEFAULT_TITLE,
        creator: "岁岁罐",
        createdAt: Date.now(),
        revealMode: "immediate",
        revealAt: null,
        adminKey: "demo-only",
        messages: demoMessages(),
      },
    },
    order: ["demo-2027"],
  };
}

function readLocalDb() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DB_KEY) || "null");
    if (parsed?.jars) return parsed;
  } catch {
    // Ignore malformed local demo data and recreate it.
  }
  const db = freshLocalDb();
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  return db;
}

function writeLocalDb(db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function isRevealed(jar) {
  return jar.revealMode === "immediate" || !jar.revealAt || Date.now() >= new Date(jar.revealAt).getTime();
}

function publicJar(jar, guestToken, includeAdmin = false) {
  const revealed = isRevealed(jar);
  const messages = [...(jar.messages || [])].sort((a, b) => a.createdAt - b.createdAt);
  return {
    id: jar.id,
    title: jar.title,
    creator: jar.creator,
    createdAt: jar.createdAt,
    revealMode: jar.revealMode,
    revealAt: jar.revealAt,
    revealed,
    count: messages.length,
    hasSubmitted: messages.some((message) => message.guestId === guestToken),
    messages: includeAdmin || revealed
      ? messages.map(({ guestId, ...message }) => message)
      : [],
  };
}

const localApi = {
  async createJar(payload) {
    const db = readLocalDb();
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
    const adminKey = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    db.jars[id] = {
      id,
      title: payload.title,
      creator: payload.creator,
      createdAt: Date.now(),
      revealMode: payload.revealMode,
      revealAt: payload.revealAt,
      adminKey,
      messages: [],
    };
    db.order.unshift(id);
    writeLocalDb(db);
    return { jar: publicJar(db.jars[id], getGuestToken()), adminKey };
  },
  async getJar(id, options = {}) {
    await sleep(100);
    const db = readLocalDb();
    const jar = db.jars[id];
    if (!jar) throw new ApiError(404, "没有找到这只新年愿望罐，可能已经被发起人删除。");
    const includeAdmin = Boolean(options.adminKey);
    if (includeAdmin && options.adminKey !== jar.adminKey) throw new ApiError(403, "管理凭证无效。");
    return publicJar(jar, getGuestToken(), includeAdmin);
  },
  async addMessage(id, payload) {
    await sleep(280);
    const db = readLocalDb();
    const jar = db.jars[id];
    if (!jar) throw new ApiError(404, "新年愿望罐不存在。");
    const guestId = getGuestToken();
    if (jar.messages.some((message) => message.guestId === guestId)) {
      throw new ApiError(409, "你已经往这只罐子里投过一条祝福啦。");
    }
    jar.messages.push({
      id: `m-${Date.now().toString(36)}`,
      name: payload.name,
      text: payload.text,
      color: payload.color,
      createdAt: Date.now(),
      guestId,
    });
    writeLocalDb(db);
    return publicJar(jar, guestId);
  },
  async revealJar(id, adminKey) {
    await sleep(180);
    const db = readLocalDb();
    const jar = db.jars[id];
    if (!jar) throw new ApiError(404, "新年愿望罐不存在。");
    if (jar.adminKey !== adminKey) throw new ApiError(403, "管理凭证无效。");
    jar.revealMode = "immediate";
    jar.revealAt = null;
    writeLocalDb(db);
    return publicJar(jar, getGuestToken(), true);
  },
  async deleteJar(id, adminKey) {
    await sleep(180);
    const db = readLocalDb();
    const jar = db.jars[id];
    if (!jar) throw new ApiError(404, "新年愿望罐不存在。");
    if (jar.adminKey !== adminKey) throw new ApiError(403, "管理凭证无效。");
    delete db.jars[id];
    db.order = db.order.filter((item) => item !== id);
    writeLocalDb(db);
  },
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function cloudRequest(path, options = {}) {
  const headers = { "Content-Type": "application/json", "X-Guest-Token": getGuestToken(), ...(options.headers || {}) };
  if (options.adminKey) headers["X-Admin-Key"] = options.adminKey;
  const requestInit = {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
  };
  const requestOnce = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      return await fetch(`${API_BASE}${path}`, { ...requestInit, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  };
  let response;
  try {
    response = await requestOnce();
  } catch {
    if (requestInit.method === "GET") {
      try {
        response = await requestOnce();
      } catch {
        throw new ApiError(0, "云端连接超时，请点“重新连接”再试一次。");
      }
    } else {
      throw new ApiError(0, "云端暂时连接不上，请稍后再试。");
    }
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || "请求没有成功，请稍后再试。");
  return data;
}

const cloudApi = {
  async createJar(payload) {
    return cloudRequest("/api/jars", { method: "POST", body: payload });
  },
  async getJar(id, options = {}) {
    return cloudRequest(`/api/jars/${encodeURIComponent(id)}${options.adminKey ? "?admin=1" : ""}`, { adminKey: options.adminKey });
  },
  async addMessage(id, payload) {
    return cloudRequest(`/api/jars/${encodeURIComponent(id)}/messages`, { method: "POST", body: payload });
  },
  async revealJar(id, adminKey) {
    return cloudRequest(`/api/jars/${encodeURIComponent(id)}`, { method: "PATCH", adminKey, body: { action: "reveal" } });
  },
  async deleteJar(id, adminKey) {
    const result = await cloudRequest(`/api/jars/${encodeURIComponent(id)}`, { method: "DELETE", adminKey });
    return result;
  },
};

const api = API_BASE ? cloudApi : localApi;

/* ---------- 圣诞树已退场：新年愿望罐插画 ---------- */
const jarPositions = [
  [230, 529, -11], [286, 534, 6], [343, 528, -7], [400, 533, 12],
  [191, 490, 8], [249, 492, -12], [309, 488, 8], [369, 493, -8], [430, 489, 11], [456, 470, 16],
  [224, 449, -10], [283, 451, 8], [343, 446, -8], [402, 452, 10],
  [251, 407, 9], [310, 411, -8], [369, 407, 9],
  [287, 366, -7], [346, 367, 8], [316, 327, -5],
];

function decorativeMessages() {
  return jarPositions.slice(0, 18).map((_, i) => ({ color: palette[i % palette.length] }));
}

let jarSvgSequence = 0;

function buildJarSvg(messages, options = {}) {
  const { revealed = false, decorative = false, dropLast = false } = options;
  const count = messages.length;
  const notes = decorative ? decorativeMessages() : messages.slice(-18);
  const visible = decorative ? notes : notes.slice(0, Math.min(18, count === 0 ? 0 : Math.max(5, Math.ceil(count * 1.7))));
  const pieces = visible.map((message, index) => {
    const [x, y, rot] = jarPositions[index % jarPositions.length];
    const color = palette.includes(message.color) ? message.color : palette[index % palette.length];
    const dropping = dropLast && index === visible.length - 1 ? " note-piece--dropping" : "";
    return `<g class="note-piece${dropping}" transform="translate(${x} ${y}) rotate(${rot})">
      <g class="note-drop">
        <rect x="-23" y="-31" width="46" height="62" rx="4" fill="url(#note-${color})" stroke="rgba(255,255,255,.35)" stroke-width=".8"/>
        <path d="M-15 -17h30M-15 -8h22M-15 1h26" stroke="rgba(74,48,30,.34)" stroke-width="1.3" stroke-linecap="round"/>
        <circle cx="9" cy="14" r="7" fill="rgba(255,255,255,.25)"/><path d="m9 9 1.5 3.4 3.6.3-2.8 2.3.9 3.6-3.2-2-3.2 2 .9-3.6-2.8-2.3 3.6-.3L9 9Z" fill="#7d3d2b" opacity=".68"/>
      </g>
    </g>`;
  }).join("");
  const stars = Array.from({ length: 10 }, (_, i) => {
    const x = 190 + ((i * 53) % 240);
    const y = 215 + ((i * 71) % 300);
    return `<circle class="firefly" cx="${x}" cy="${y}" r="${1.2 + (i % 3) * .7}" fill="#ffe7a8" style="--delay:-${(i * .43).toFixed(1)}s" filter="url(#tinyGlow)"/>`;
  }).join("");
  let markup = `<svg viewBox="0 0 620 728" role="img" aria-label="装着 ${count} 张新年祝福签的玻璃新年愿望罐">
    <defs>
      <linearGradient id="glassBody" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9f5ff" stop-opacity=".25"/><stop offset=".42" stop-color="#5a9cc4" stop-opacity=".08"/><stop offset="1" stop-color="#071a38" stop-opacity=".55"/></linearGradient>
      <linearGradient id="lidGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9b0"/><stop offset=".35" stop-color="#e9b65c"/><stop offset=".72" stop-color="#b87932"/><stop offset="1" stop-color="#70421d"/></linearGradient>
      <linearGradient id="note-red" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb0a2"/><stop offset="1" stop-color="#e75c53"/></linearGradient>
      <linearGradient id="note-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0b8"/><stop offset="1" stop-color="#e5ae4d"/></linearGradient>
      <linearGradient id="note-mint" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#c9f4e7"/><stop offset="1" stop-color="#53bba4"/></linearGradient>
      <linearGradient id="note-blue" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d5ecff"/><stop offset="1" stop-color="#5c99dc"/></linearGradient>
      <radialGradient id="jarLight"><stop stop-color="#ffd985" stop-opacity=".25"/><stop offset="1" stop-color="#ffd985" stop-opacity="0"/></radialGradient>
      <clipPath id="jarClip"><path d="M204 195h212c0 34 12 51 36 83 22 30 31 67 31 112v216c0 55-41 83-95 83H232c-54 0-95-28-95-83V390c0-45 9-82 31-112 24-32 36-49 36-83Z"/></clipPath>
      <filter id="softGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="18"/></filter>
      <filter id="tinyGlow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <ellipse cx="310" cy="681" rx="220" ry="27" fill="#020b1e" opacity=".55" filter="url(#softGlow)"/>
    <circle cx="310" cy="425" r="190" fill="url(#jarLight)" filter="url(#softGlow)"/>
    <g class="jar-lid">
      <path d="M216 135c3-35 27-52 52-39 22-27 66-25 85 0 29-14 54 6 55 39v22H216v-22Z" fill="none" stroke="#e6675d" stroke-width="13" stroke-linejoin="round"/>
      <path d="M263 113c-28-41-64-22-50 6 9 18 34 18 50-6Zm95 0c28-41 64-22 50 6-9 18-34 18-50-6Z" fill="#c94343" stroke="#ff9182" stroke-width="3"/>
      <rect x="178" y="136" width="264" height="65" rx="22" fill="url(#lidGold)" stroke="#ffe8ad" stroke-opacity=".55" stroke-width="2"/>
      <path d="M201 150v36M224 150v36M247 150v36M270 150v36M293 150v36M316 150v36M339 150v36M362 150v36M385 150v36M408 150v36" stroke="#74451e" stroke-opacity=".3" stroke-width="3" stroke-linecap="round"/>
      <path d="M194 144h232" stroke="#fff3c7" stroke-opacity=".45" stroke-width="3" stroke-linecap="round"/>
      <rect x="187" y="195" width="246" height="16" rx="6" fill="#b83d3f"/>
      <path d="M202 201h216" stroke="#ff9a87" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>
    </g>
    <path d="M204 195h212c0 34 12 51 36 83 22 30 31 67 31 112v216c0 55-41 83-95 83H232c-54 0-95-28-95-83V390c0-45 9-82 31-112 24-32 36-49 36-83Z" fill="url(#glassBody)" stroke="#bfe8f7" stroke-opacity=".56" stroke-width="3"/>
    <g clip-path="url(#jarClip)">
      <ellipse cx="310" cy="641" rx="150" ry="30" fill="#e7a947" opacity=".18" filter="url(#softGlow)"/>
      ${stars}
      ${pieces}
      <path d="M146 394c0-35 9-63 25-85" fill="none" stroke="#e9faff" stroke-opacity=".26" stroke-width="12" stroke-linecap="round"/>
      <path d="M466 419v145" fill="none" stroke="#d5f4ff" stroke-opacity=".17" stroke-width="8" stroke-linecap="round"/>
    </g>
    <rect x="193" y="547" width="234" height="80" rx="16" fill="#fff1d2" stroke="#e4bc76" stroke-width="2"/>
    <path d="M209 560h202" stroke="#fff" stroke-opacity=".7" stroke-width="2" stroke-linecap="round"/>
    <text x="310" y="581" text-anchor="middle" fill="#a0642a" font-family="Georgia,serif" font-size="15" font-weight="700" letter-spacing="5">2027</text>
    <text x="310" y="609" text-anchor="middle" fill="#233b62" font-family="'Noto Serif SC','Songti SC','SimSun',serif" font-size="22" font-weight="700" letter-spacing="3">新年愿望罐</text>
    <g fill="#ffe4a5">
      <path d="m159 332 3.2 8.2 8.8.6-6.8 5.5 2.3 8.4-7.5-5-7.5 5 2.3-8.4-6.8-5.5 8.8-.6L159 332Z" opacity=".72"/>
      <path d="m458 286 2.2 5.8 6.2.4-4.8 3.9 1.6 5.9-5.2-3.5-5.2 3.5 1.6-5.9-4.8-3.9 6.2-.4 2.2-5.8Z" opacity=".54"/>
    </g>
    <path d="M180 224c-17 28-24 54-24 82" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="5" stroke-linecap="round"/>
    <circle cx="325" cy="151" r="5" fill="#fff7d5" opacity=".7"/>
  </svg>`;
  const prefix = `jar${++jarSvgSequence}`;
  for (const id of ["glassBody", "lidGold", "note-red", "note-gold", "note-mint", "note-blue", "jarLight", "jarClip", "softGlow", "tinyGlow"]) {
    markup = markup.replaceAll(`id="${id}"`, `id="${prefix}-${id}"`).replaceAll(`url(#${id})`, `url(#${prefix}-${id})`);
  }
  return markup;
}

function renderJarArt(element, messages, options) {
  if (element) element.innerHTML = buildJarSvg(messages, options);
}

function renderStaticJars() {
  renderJarArt($("[data-decorative-jar]"), [], { decorative: true });
  renderJarArt($("#asideJarArt"), [], { decorative: true });
}

/* ---------- 复古剪纸拼贴：雪镇、邮票、旧明信片与灯串 ---------- */
function collageMarkup() {
  return `<div class="collage-scene" aria-hidden="true">
    <svg viewBox="0 0 390 664" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="collageSky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3a192d"/><stop offset=".48" stop-color="#6f303c"/><stop offset="1" stop-color="#b35c4c"/></linearGradient>
        <linearGradient id="collageSnow" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff0d5"/><stop offset="1" stop-color="#d8a987"/></linearGradient>
        <pattern id="paperDots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#8f413d" opacity=".32"/><circle cx="8" cy="8" r=".8" fill="#d98b55" opacity=".3"/></pattern>
      </defs>
      <rect width="390" height="760" fill="url(#collageSky)"/>
      <circle cx="302" cy="116" r="88" fill="#ffd28b" opacity=".08"/>
      <circle cx="302" cy="116" r="64" fill="#ffd28b" opacity=".16"/>
      <circle cx="302" cy="116" r="45" fill="#ffe2a1" opacity=".8"/>
      <path d="M-18 148C56 193 125 153 181 144c64-10 113 34 226-4" fill="none" stroke="#482231" stroke-width="2.4"/>
      <g fill="#ffd078" stroke="#6e382f" stroke-width="1.2">
        <circle cx="19" cy="165" r="5"/><circle cx="63" cy="173" r="5"/><circle cx="111" cy="168" r="5"/><circle cx="163" cy="153" r="5"/><circle cx="216" cy="153" r="5"/><circle cx="272" cy="166" r="5"/><circle cx="326" cy="167" r="5"/><circle cx="373" cy="151" r="5"/>
      </g>
      <g transform="translate(18 235) rotate(-7)" opacity=".92">
        <rect width="84" height="110" rx="3" fill="url(#paperDots)" stroke="#f0c27e" stroke-width="1.4"/>
        <rect x="6" y="6" width="72" height="98" rx="2" fill="none" stroke="#f0c27e" stroke-opacity=".55" stroke-dasharray="3 3"/>
        <text x="42" y="46" text-anchor="middle" fill="#ffe0a3" font-family="Georgia,serif" font-size="13" letter-spacing="2">2027</text>
        <path d="M18 61h48M24 70h36M31 79h22" stroke="#f4c98c" stroke-width="1.1" opacity=".7"/>
        <circle cx="42" cy="94" r="6" fill="#e96857"/>
        <path d="M24 0h36v10H24z" fill="#eab15e" opacity=".78"/>
      </g>
      <g transform="translate(300 240) rotate(8)" opacity=".9">
        <rect width="72" height="88" rx="3" fill="#a84d46" stroke="#ffd49a" stroke-width="1.5"/>
        <rect x="6" y="6" width="60" height="76" fill="none" stroke="#ffd49a" stroke-opacity=".55" stroke-dasharray="2 4"/>
        <path d="m36 19 4.7 12.2 13 .7-10 8 3.2 12.6L36 45l-10.9 7.5 3.2-12.6-10-8 13-.7L36 19Z" fill="#ffda91"/>
        <text x="36" y="68" text-anchor="middle" fill="#ffe7b8" font-family="Georgia,serif" font-size="9" letter-spacing="1.5">HAPPY NEW YEAR</text>
        <path d="M15 0h44v9H15z" fill="#f3d6ad" opacity=".58"/>
      </g>
      <path d="M-18 316 55 290l49 29 26-16 60 31" fill="none" stroke="#f4c27a" stroke-width="2" opacity=".38"/>
      <g fill="#ffe2a1">
        <path d="m82 191 2.5 6.4 6.8.5-5.2 4.2 1.8 6.6-5.9-3.8-5.8 3.8 1.7-6.6-5.2-4.2 6.8-.5L82 191Z" opacity=".85"/>
        <path d="m337 205 2.1 5.4 5.7.4-4.3 3.5 1.5 5.5-5-3.2-4.9 3.2 1.5-5.5-4.4-3.5 5.8-.4 2-5.4Z" opacity=".7"/>
      </g>
      <g fill="none" stroke="#fff1d8" stroke-linecap="round" opacity=".68">
        <g transform="translate(42 272)"><path d="M0-7V7M-6-4 6 4M6-4-6 4"/><circle r="2"/></g>
        <g transform="translate(320 352) scale(.8)"><path d="M0-7V7M-6-4 6 4M6-4-6 4"/><circle r="2"/></g>
        <g transform="translate(55 405) scale(.65)"><path d="M0-7V7M-6-4 6 4M6-4-6 4"/></g>
      </g>
      <path d="M-20 548c70-44 130-38 185-6 64-35 137-32 243 10v208H-20V548Z" fill="#8a3f43" opacity=".86"/>
      <path d="M-20 586c70-29 137-25 200 9 65-27 139-21 230 12v153H-20V586Z" fill="url(#collageSnow)"/>
      <path d="M42 593c21-15 43-15 66 1M272 605c31-14 58-10 84 5" fill="none" stroke="#fff8e8" stroke-width="4" stroke-linecap="round" opacity=".75"/>
      <g transform="translate(-18 472)">
        <rect x="0" y="48" width="90" height="102" fill="#5c2c37"/>
        <path d="M-8 50 43 4l55 46Z" fill="#361c2a"/><path d="M-2 49 43 9l48 40" fill="none" stroke="#ffe4b5" stroke-width="5" stroke-linecap="round"/>
        <rect x="20" y="77" width="20" height="25" fill="#ffd17a"/><rect x="52" y="77" width="20" height="25" fill="#ffd17a"/>
        <path d="M30 77v25M20 89h20M62 77v25M52 89h20" stroke="#6a3032" stroke-width="2"/>
        <rect x="36" y="116" width="20" height="34" rx="11" fill="#301825"/>
        <rect x="10" y="64" width="72" height="8" rx="4" fill="#fff0d3"/>
      </g>
      <g transform="translate(305 448)">
        <rect x="12" y="76" width="92" height="127" fill="#73313a"/>
        <path d="M2 78 57 26l62 52Z" fill="#3a1d2b"/><path d="M8 78 57 31l55 46" fill="none" stroke="#ffe4b5" stroke-width="5" stroke-linecap="round"/>
        <rect x="27" y="101" width="21" height="28" fill="#ffd17a"/><rect x="68" y="101" width="21" height="28" fill="#ffd17a"/>
        <path d="M37.5 101v28M27 115h21M78.5 101v28M68 115h21" stroke="#763238" stroke-width="2"/>
        <rect x="1" y="90" width="112" height="9" rx="4.5" fill="#fff0d3"/>
      </g>
      <g fill="#4c2a34">
        <path d="m30 628-24 64h48L30 628Zm0 25-29 79h58L30 653Z"/><path d="m69 655-17 51h34l-17-51Zm0 21-22 63h44l-22-63Z"/><path d="m351 623-26 70h52l-26-70Zm0 29-32 85h64l-32-85Z"/><path d="m310 662-18 50h36l-18-50Zm0 19-24 62h48l-24-62Z"/>
      </g>
      <g fill="#ffe1a1">
        <circle cx="11" cy="564" r="2.2"/><circle cx="32" cy="588" r="2"/><circle cx="65" cy="570" r="2.4"/><circle cx="338" cy="561" r="2.3"/><circle cx="365" cy="594" r="2"/><circle cx="297" cy="575" r="2.2"/>
      </g>
      <g fill="#fff4dd" opacity=".8"><circle cx="28" cy="67" r="1.6"/><circle cx="100" cy="105" r="1.2"/><circle cx="145" cy="55" r="1.8"/><circle cx="238" cy="83" r="1.3"/><circle cx="360" cy="72" r="1.8"/><circle cx="374" cy="126" r="1.1"/><circle cx="166" cy="214" r="1.4"/><circle cx="283" cy="376" r="1.5"/><circle cx="31" cy="436" r="1.3"/><circle cx="365" cy="418" r="1.4"/></g>
    </svg>
  </div>`;
}

/* ---------- 页面路由与视图 ---------- */
let currentJar = null;
let currentAdminKey = null;
let countdownTimer = null;
let currentPosterCandidate = null;
let wasRevealed = false;

function parseRoute() {
  const params = new URLSearchParams(location.search);
  if (params.has("admin")) return { mode: "admin", id: params.get("admin") };
  if (params.has("jar")) return { mode: "invite", id: params.get("jar") };
  return { mode: "landing" };
}

function showView(name) {
  $("#landingView").hidden = name !== "landing";
  $("#inviteView").hidden = name !== "invite";
  $("#adminView").hidden = name !== "admin";
  clearInterval(countdownTimer);
  countdownTimer = null;
  window.scrollTo({ top: 0, behavior: "auto" });
}

async function route() {
  const route = parseRoute();
  if (route.mode === "invite") {
    await openInvite(route.id);
  } else if (route.mode === "admin") {
    const hashKey = new URLSearchParams(location.hash.slice(1)).get("key");
    const key = hashKey || adminKeys()[route.id];
    await openAdmin(route.id, key);
  } else {
    currentJar = null;
    showView("landing");
    document.title = "岁岁罐 · 2027 新年愿望罐";
  }
}

async function openInvite(id) {
  showView("invite");
  $("#revealState").hidden = true;
  $("#inviteTitle").textContent = "正在打开新年愿望罐…";
  $("#inviteLead").textContent = "正在连接云端，请稍等一下。";
  $("#writeWishBtn").disabled = true;
  $("#writeWishBtn span").textContent = "正在连接云端…";
  $("#writeWishBtn").dataset.retry = id;
  try {
    currentJar = await api.getJar(id);
    wasRevealed = currentJar.revealed;
    renderInvite();
    document.title = `${currentJar.creator} 的新年愿望罐`;
    document.body.dataset.route = "invite";
  } catch (error) {
    currentJar = null;
    $("#inviteTitle").textContent = "刚才没连上，再试一次吧。";
    $("#inviteLead").textContent = error.message || "云端刚才响应超时了。";
    $("#revealState").hidden = true;
    $("#writeWishBtn").disabled = false;
    $("#writeWishBtn span").textContent = "重新连接";
    $("#ownWishNote").hidden = true;
    $("#inviteJarArt").replaceChildren();
    showToast("云端暂时响应超时，可以点“重新连接”");
  }
}

function inviteUrl(id) {
  return `${location.origin}${location.pathname}?jar=${encodeURIComponent(id)}`;
}

function renderInvite(options = {}) {
  const jar = currentJar;
  if (!jar) return;
  $("#revealState").hidden = false;
  delete $("#writeWishBtn").dataset.retry;
  $("#ownerName").textContent = jar.creator;
  $("#ownerAvatar").textContent = jar.creator.slice(0, 1);
  $("#inviteTitle").innerHTML = "";
  const firstBreak = jar.title.indexOf("，");
  if (firstBreak > 0 && firstBreak < jar.title.length - 4) {
    $("#inviteTitle").append(document.createTextNode(jar.title.slice(0, firstBreak + 1)), document.createElement("br"), document.createTextNode(jar.title.slice(firstBreak + 1)));
  } else {
    $("#inviteTitle").textContent = jar.title;
  }
  $("#inviteLead").textContent = "把想说的话留在罐子里，等新年的钟声响起，我们再一起打开。";
  $("#jarMessageCount").textContent = String(jar.count);
  renderJarArt($("#inviteJarArt"), jar.messages, { revealed: jar.revealed, dropLast: Boolean(options.dropLast) });
  $("#inviteJarArt").classList.toggle("is-open", jar.revealed);
  const button = $("#writeWishBtn");
  button.disabled = jar.hasSubmitted;
  $("span", button).textContent = jar.hasSubmitted ? "你已经投过祝福" : "往罐子里投一句祝福";
  $("#ownWishNote").hidden = !jar.hasSubmitted;
  updateInviteRevealState();
  renderMessageCards();
}

function timeParts(jar) {
  if (jar.revealed) return null;
  const remaining = Math.max(0, new Date(jar.revealAt).getTime() - Date.now());
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining % 86400000) / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return { remaining, text: `${String(days).padStart(2, "0")} 天 ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}` };
}

function updateInviteRevealState() {
  const jar = currentJar;
  if (!jar) return;
  const state = $("#revealState");
  state.classList.toggle("is-open", jar.revealed);
  if (jar.revealed) {
    $("#revealStateLabel").textContent = "新年愿望罐已经打开";
    $("#countdown").textContent = `共收到 ${jar.count} 条新年祝福`;
    $("#jarLiveStatus").textContent = "祝福已经全部出现";
  } else {
    const parts = timeParts(jar);
    $("#revealStateLabel").textContent = "封存中 · 到点一起拆开";
    $("#countdown").textContent = `距离拆开还有 ${parts ? parts.text : "00 天 00:00:00"}`;
    $("#vaultTimer").textContent = `距离拆开还有 ${parts ? parts.text : "00 天 00:00:00"}`;
    $("#jarLiveStatus").textContent = "正在收集祝福";
  }
}

function renderMessageCards(freshId = null) {
  const jar = currentJar;
  const cards = $("#messageCards");
  const vault = $("#sealedVault");
  const revealed = jar.revealed;
  vault.hidden = revealed;
  cards.hidden = !revealed;
  $("#messagesHint").textContent = revealed
    ? "所有祝福都已经拆开。慢慢看，每一条都是朋友认真写下的。"
    : "时间到了以后，所有祝福签会在这里出现。";
  if (!revealed) {
    cards.replaceChildren();
    return;
  }
  if (!jar.messages.length) {
    vault.hidden = false;
    cards.hidden = true;
    $(".vault-lock", vault).style.display = "none";
    $("h3", vault).textContent = "罐子还是空的";
    $("p", vault).textContent = "把邀请链接发给朋友，等第一条祝福落进来吧。";
    $("#vaultTimer").textContent = "还没有人投下祝福";
    return;
  }
  $(".vault-lock", vault).style.display = "";
  const fragment = document.createDocumentFragment();
  jar.messages.forEach((message, index) => {
    const card = document.createElement("article");
    card.className = `message-card message-card--${message.color || "gold"}${message.id === freshId ? " message-card--fresh" : ""}`;
    const top = document.createElement("div");
    top.className = "message-card__top";
    const number = document.createElement("span");
    number.innerHTML = `<i></i>NO. ${String(index + 1).padStart(3, "0")}`;
    const time = document.createElement("span");
    time.textContent = relativeTime(message.createdAt);
    top.append(number, time);
    const text = document.createElement("p");
    text.textContent = message.text;
    const foot = document.createElement("div");
    foot.className = "message-card__foot";
    const avatar = document.createElement("span");
    avatar.className = "message-card__avatar";
    avatar.textContent = message.name.slice(0, 1);
    const copy = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = message.name;
    const sub = document.createElement("small");
    sub.textContent = "投进了一只新年愿望罐";
    copy.append(name, sub);
    foot.append(avatar, copy);
    card.append(top, text, foot);
    fragment.append(card);
  });
  cards.replaceChildren(fragment);
}

async function refreshInvite() {
  try {
    const before = currentJar?.revealed;
    currentJar = await api.getJar(currentJar.id);
    if (before !== currentJar.revealed) {
      renderInvite();
      if (!wasRevealed && currentJar.revealed) {
        wasRevealed = true;
        burstAt(innerWidth * 0.7, innerHeight * 0.38, 65);
        showToast("时间到了，新年愿望罐已经打开");
      }
    } else {
      updateInviteRevealState();
    }
  } catch {
    // Keep the current view if a background refresh temporarily fails.
  }
}

/* ---------- 创建 ---------- */
const createDialog = $("#createDialog");
const createForm = $("#createForm");
const revealAtInput = $("#revealAtInput");

function syncModalState() {
  document.body.classList.toggle("modal-open", $$("dialog[open]").length > 0);
}

function prepareCreate() {
  if (parseRoute().mode !== "landing") {
    history.pushState({}, "", location.pathname);
    showView("landing");
  }
  const defaultReveal = new Date(NEW_YEAR, 0, 1, 0, 0, 0);
  if (defaultReveal.getTime() <= Date.now()) defaultReveal.setDate(defaultReveal.getDate() + 1);
  revealAtInput.min = toLocalInput(new Date(Date.now() + 5 * 60000));
  revealAtInput.value = toLocalInput(defaultReveal);
  createDialog.showModal();
  syncModalState();
  setTimeout(() => $("#creatorInput").focus(), 100);
}

$$("#createJarBtn, #headerCreateBtn, #closingCreateBtn").forEach((button) => button.addEventListener("click", prepareCreate));

$$('input[name="revealMode"]', createForm).forEach((radio) => {
  radio.addEventListener("change", () => {
    $("#scheduledTimeRow").hidden = new FormData(createForm).get("revealMode") !== "scheduled";
  });
});

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(createForm);
  const creator = String(data.get("creator") || "").trim();
  const title = String(data.get("title") || "").trim() || DEFAULT_TITLE;
  const mode = String(data.get("revealMode") || "scheduled");
  if (!creator) {
    $("#creatorInput").focus();
    return;
  }
  let revealAt = null;
  if (mode === "scheduled") {
    const chosen = new Date(revealAtInput.value);
    if (!revealAtInput.value || Number.isNaN(chosen.getTime())) {
      showToast("请选择一个拆开时间");
      revealAtInput.focus();
      return;
    }
    if (chosen.getTime() <= Date.now() + 60000) {
      showToast("拆开时间需要晚于现在");
      revealAtInput.focus();
      return;
    }
    revealAt = chosen.toISOString();
  }
  const submit = $("#createSubmitBtn");
  const label = $("span", submit);
  const original = label.textContent;
  submit.disabled = true;
  label.textContent = "正在封好新年愿望罐…";
  try {
    const result = await api.createJar({ creator, title, revealMode: mode, revealAt });
    saveAdminKey(result.jar.id, result.adminKey);
    createDialog.close();
    syncModalState();
    createForm.reset();
    $("#scheduledTimeRow").hidden = false;
    history.pushState({}, "", `${location.pathname}?admin=${encodeURIComponent(result.jar.id)}#key=${encodeURIComponent(result.adminKey)}`);
    await openAdmin(result.jar.id, result.adminKey);
    showToast("新年愿望罐做好了，快把邀请发给朋友吧");
  } catch (error) {
    showToast(error.message || "创建失败，请稍后再试");
  } finally {
    submit.disabled = false;
    label.textContent = original;
  }
});

/* ---------- 投递祝福 ---------- */
const messageDialog = $("#messageDialog");
const messageForm = $("#messageForm");
const wishTextInput = $("#wishTextInput");
const wishError = $("#wishError");

$("#writeWishBtn").addEventListener("click", () => {
  if (!currentJar) {
    const retryId = $("#writeWishBtn").dataset.retry || parseRoute().id;
    if (retryId) openInvite(retryId);
    return;
  }
  if (currentJar.hasSubmitted) return;
  messageDialog.showModal();
  syncModalState();
  setTimeout(() => $("#wishNameInput").focus(), 100);
});

wishTextInput.addEventListener("input", () => {
  if (wishTextInput.value.trim()) {
    wishTextInput.style.borderColor = "";
    wishError.textContent = "";
  }
});

messageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(messageForm);
  const name = String(data.get("name") || "").trim();
  const text = String(data.get("text") || "").trim();
  const color = palette.includes(data.get("color")) ? data.get("color") : "red";
  if (!name) {
    $("#wishNameInput").focus();
    wishError.textContent = "先告诉朋友怎么称呼你吧。";
    return;
  }
  if (!text) {
    wishTextInput.style.borderColor = "rgba(255,133,116,.7)";
    wishError.textContent = "还没有写下祝福呢。";
    wishTextInput.focus();
    return;
  }
  const submit = $("#wishSubmitBtn");
  const label = $("span", submit);
  const original = label.textContent;
  submit.disabled = true;
  label.textContent = "正在把祝福折好…";
  try {
    await api.addMessage(currentJar.id, { name: name.slice(0, 20), text: text.slice(0, 2000), color });
    await sleep(180);
    currentJar = await api.getJar(currentJar.id);
    messageDialog.close();
    syncModalState();
    messageForm.reset();
    renderInvite({ dropLast: true });
    burstAt(innerWidth > 880 ? innerWidth * 0.72 : innerWidth * 0.5, innerHeight * 0.48, 38, ["#f4c76d", "#f16a5d", "#76d2ba", "#fff3cf"]);
    showToast(currentJar.revealed ? "祝福已经投进罐子，也出现在祝福墙上了" : "祝福已经封进新年愿望罐，到点才会被看见");
  } catch (error) {
    wishError.textContent = error.message || "祝福没有投进去，请再试一次。";
    if (error.status === 409) {
      messageDialog.close();
      syncModalState();
      currentJar = await api.getJar(currentJar.id).catch(() => currentJar);
      renderInvite();
    }
  } finally {
    submit.disabled = false;
    label.textContent = original;
  }
});

/* ---------- 管理页与海报 ---------- */
let adminJar = null;

async function openAdmin(id, key) {
  showView("admin");
  if (!key) {
    showView("landing");
    showToast("这条管理链接缺少凭证，无法管理新年愿望罐");
    return;
  }
  try {
    adminJar = await api.getJar(id, { adminKey: key });
    currentAdminKey = key;
    $("#adminOpenNowBtn").hidden = adminJar.revealed;
    $("#adminStatusTitle").textContent = adminJar.revealed ? "新年愿望罐已经打开" : "正在收集祝福";
    $("#adminStatusDetail").textContent = `已收到 ${adminJar.count} 条祝福`;
    $("#adminStatusPill").textContent = adminJar.revealed ? "已开启" : "封存中";
    $("#adminRevealMode").textContent = adminJar.revealMode === "immediate" ? "立即公开" : "定时开启";
    $("#adminRevealTime").textContent = adminJar.revealMode === "immediate" ? "已公开" : formatDateTime(adminJar.revealAt);
    const link = inviteUrl(adminJar.id);
    $("#inviteLinkInput").value = link;
    currentPosterCandidate = { jar: adminJar, url: link };
    await renderPoster($("#posterPreview"), adminJar, link);
    document.title = `管理 · ${adminJar.creator} 的新年愿望罐`;
  } catch (error) {
    showView("landing");
    history.replaceState({}, "", location.pathname);
    showToast(error.message || "无法打开管理页面");
  }
}

async function renderPoster(canvas, jar, url) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#321726");
  bg.addColorStop(0.5, "#79343e");
  bg.addColorStop(1, "#291321");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(360, 680, 20, 360, 680, 370);
  glow.addColorStop(0, "rgba(244,190,90,.24)");
  glow.addColorStop(0.6, "rgba(244,190,90,.055)");
  glow.addColorStop(1, "rgba(244,190,90,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  let seed = 20270101;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 90; i += 1) {
    ctx.globalAlpha = 0.15 + random() * 0.62;
    ctx.fillStyle = i % 6 === 0 ? "#f4c76d" : "#eef6ff";
    ctx.beginPath();
    ctx.arc(random() * W, random() * H, 0.8 + random() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 烟花与城市
  drawFirework(ctx, 118, 335, 76, "#f4c76d", 0.72);
  drawFirework(ctx, 596, 382, 58, "#f17a68", 0.58);
  ctx.fillStyle = "#2c1627";
  for (let x = 0; x < W; x += 45) {
    const h = 45 + random() * 105;
    ctx.fillRect(x, 940 - h, 42, h);
    for (let wy = 962 - h; wy < 930; wy += 24) {
      for (let wx = x + 9; wx < x + 37; wx += 15) {
        if (random() > 0.38) {
          ctx.fillStyle = random() > 0.5 ? "rgba(255,205,110,.66)" : "rgba(255,130,114,.55)";
          ctx.fillRect(wx, wy, 5, 8);
        }
      }
    }
    ctx.fillStyle = "#2c1627";
  }
  const ground = ctx.createLinearGradient(0, 930, 0, H);
  ground.addColorStop(0, "#5c2b3a");
  ground.addColorStop(1, "#2a1424");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 930, W, H - 930);

  ctx.strokeStyle = "rgba(244,199,109,.45)";
  ctx.lineWidth = 1.5;
  roundedRect(ctx, 25, 25, W - 50, H - 50, 10);
  ctx.stroke();
  ctx.strokeStyle = "rgba(244,199,109,.13)";
  roundedRect(ctx, 34, 34, W - 68, H - 68, 6);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f4c76d";
  drawStar(ctx, 360, 70, 12, "#f4c76d", 1);
  ctx.fillStyle = "#fff4dd";
  ctx.font = '600 25px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.fillText("岁岁罐", 360, 108);
  ctx.fillStyle = "rgba(255,244,221,.44)";
  ctx.font = '10px Georgia,serif';
  ctx.fillText("2 0 2 7   N E W   Y E A R   W I S H   J A R", 360, 137);

  ctx.fillStyle = "#fff4dd";
  ctx.font = '700 48px "Noto Serif SC","Songti SC","SimSun",serif';
  const titleLines = wrapText(ctx, jar.title, 590, 2);
  titleLines.forEach((line, index) => ctx.fillText(line, 360, 210 + index * 62));
  const titleBottom = 210 + (titleLines.length - 1) * 62;
  ctx.fillStyle = "#f4c76d";
  ctx.font = '500 24px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.fillText(`${jar.creator} 邀请你，把一句祝福留在新年里`, 360, titleBottom + 58);

  drawPosterJar(ctx, 360, 536, jar.revealed);

  // 开启时间
  const timeText = jar.revealed ? "新年愿望罐已经打开" : `${formatDateTime(jar.revealAt)} 一起拆开`;
  ctx.fillStyle = "rgba(59,24,40,.8)";
  roundedRect(ctx, 153, 816, 414, 48, 24);
  ctx.fill();
  ctx.strokeStyle = "rgba(244,199,109,.3)";
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = "#ffe4a5";
  ctx.font = '500 19px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.fillText(`✦  ${timeText}  ✦`, 360, 841);

  // 二维码卡片
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.35)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 15;
  roundedRect(ctx, 58, 1017, 604, 190, 34);
  ctx.fillStyle = "#fff3d8";
  ctx.fill();
  ctx.restore();

  const qrCanvas = document.createElement("canvas");
  await QRCode.toCanvas(qrCanvas, url, {
    width: 152,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#351927", light: "#fff3d8" },
  });
  const qrX = 84;
  const qrY = 1036;
  ctx.fillStyle = "#fff3d8";
  ctx.fillRect(qrX - 4, qrY - 4, 160, 160);
  ctx.drawImage(qrCanvas, qrX, qrY, 152, 152);
  ctx.fillStyle = "#4b2431";
  ctx.textAlign = "left";
  ctx.font = '700 31px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.fillText("长按识别二维码", 270, 1083);
  ctx.fillText("给我投一句祝福", 270, 1125);
  ctx.fillStyle = "rgba(75,36,49,.63)";
  ctx.font = '500 18px "Noto Sans SC","Microsoft YaHei",sans-serif';
  ctx.fillText("不用登录 · 每人一条 · 到点拆开", 270, 1166);
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawStar(ctx, x, y, radius, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const d = i % 2 === 0 ? radius : radius * 0.28;
    const px = Math.cos(angle) * d;
    const py = Math.sin(angle) * d;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFirework(ctx, x, y, radius, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i += 1) {
    const angle = (Math.PI * 2 * i) / 16;
    const inner = radius * (i % 2 === 0 ? 0.3 : 0.44);
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    ctx.stroke();
  }
  ctx.restore();
}

function wrapText(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let line = "";
  for (const char of text) {
    if (ctx.measureText(line + char).width > maxWidth && line) {
      lines.push(line);
      line = char;
      if (lines.length === maxLines - 1) {
        const used = lines.join("").length;
        let rest = text.slice(used);
        while (ctx.measureText(rest + "…").width > maxWidth && rest.length) rest = rest.slice(0, -1);
        lines.push(rest + (rest.length < text.slice(used).length ? "…" : ""));
        return lines;
      }
    } else {
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function drawPosterJar(ctx, cx, top, opened) {
  ctx.save();
  ctx.translate(cx, top);
  const body = ctx.createLinearGradient(-170, 0, 170, 330);
  body.addColorStop(0, "rgba(205,241,255,.24)");
  body.addColorStop(0.45, "rgba(88,155,205,.08)");
  body.addColorStop(1, "rgba(6,23,52,.58)");
  ctx.fillStyle = body;
  ctx.strokeStyle = "rgba(185,231,247,.62)";
  ctx.lineWidth = 3;
  roundedRect(ctx, -142, 15, 284, 316, 87);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  roundedRect(ctx, -140, 18, 280, 310, 85);
  ctx.clip();
  const notes = [
    [-78, 270, -14, "#f16a5d"], [-38, 280, 7, "#efc267"], [4, 272, -5, "#76d2ba"], [48, 280, 14, "#79b8ee"], [86, 264, -9, "#f16a5d"],
    [-92, 226, 9, "#efc267"], [-50, 233, -10, "#76d2ba"], [-8, 225, 8, "#f16a5d"], [34, 234, -9, "#efc267"], [76, 222, 12, "#79b8ee"],
    [-65, 184, -6, "#79b8ee"], [-20, 190, 9, "#f16a5d"], [24, 184, -7, "#efc267"], [66, 192, 6, "#76d2ba"],
    [-38, 143, -10, "#efc267"], [8, 148, 7, "#76d2ba"], [48, 141, -5, "#f16a5d"],
  ];
  notes.forEach(([x, y, rot, color]) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rot * Math.PI) / 180);
    roundedRect(ctx, -17, -23, 34, 46, 3);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.36)";
    ctx.fillRect(-9, -10, 18, 2);
    ctx.fillRect(-9, -4, 12, 2);
    ctx.restore();
  });
  ctx.restore();

  ctx.save();
  if (opened) {
    ctx.translate(62, -49);
    ctx.rotate(0.15);
  }
  const lid = ctx.createLinearGradient(0, -35, 0, 17);
  lid.addColorStop(0, "#ffe8ae");
  lid.addColorStop(0.35, "#e6ad50");
  lid.addColorStop(1, "#8f5928");
  roundedRect(ctx, -142, -35, 284, 55, 19);
  ctx.fillStyle = lid;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,238,184,.62)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#c74a45";
  roundedRect(ctx, -145, 12, 290, 14, 5);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#fff1d2";
  roundedRect(ctx, -96, 230, 192, 67, 14);
  ctx.fill();
  ctx.fillStyle = "#a0642a";
  ctx.font = '700 13px Georgia,serif';
  ctx.textAlign = "center";
  ctx.fillText("2 0 2 7", 0, 252);
  ctx.fillStyle = "#20395f";
  ctx.font = '700 19px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.fillText("新年愿望罐", 0, 279);
  ctx.fillStyle = "rgba(255,255,255,.55)";
  roundedRect(ctx, -118, 52, 9, 93, 5);
  ctx.fill();
  ctx.restore();
}

$("#adminOpenNowBtn").addEventListener("click", async () => {
  if (!adminJar || adminJar.revealed) return;
  if (!confirm("现在打开后，朋友会立即看到罐子里的全部祝福。确定现在打开吗？")) return;
  const button = $("#adminOpenNowBtn");
  button.disabled = true;
  try {
    await api.revealJar(adminJar.id, currentAdminKey);
    adminJar = await api.getJar(adminJar.id, { adminKey: currentAdminKey });
    await openAdmin(adminJar.id, currentAdminKey);
    showToast("新年愿望罐已经打开，朋友们现在可以读到所有祝福了");
  } catch (error) {
    showToast(error.message || "打开失败，请稍后再试");
  } finally {
    button.disabled = false;
  }
});

$("#adminPreviewBtn").addEventListener("click", () => {
  if (!adminJar) return;
  history.pushState({}, "", `?jar=${encodeURIComponent(adminJar.id)}`);
  openInvite(adminJar.id);
});

$("#deleteJarBtn").addEventListener("click", async () => {
  if (!adminJar) return;
  if (!confirm("确定删除这只新年愿望罐吗？里面的全部祝福也会一起删除，且无法恢复。")) return;
  try {
    await api.deleteJar(adminJar.id, currentAdminKey);
    const keys = adminKeys();
    delete keys[adminJar.id];
    localStorage.setItem(ADMIN_KEYS_KEY, JSON.stringify(keys));
    history.replaceState({}, "", location.pathname);
    showView("landing");
    showToast("新年愿望罐已经删除");
  } catch (error) {
    showToast(error.message || "删除失败，请稍后再试");
  }
});

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const input = document.createElement("textarea");
    input.value = text;
    input.style.cssText = "position:fixed;opacity:0";
    document.body.append(input);
    input.select();
    document.execCommand("copy");
    input.remove();
  }
  showToast(successMessage || "链接已经复制好了");
}

$("#copyInviteBtn").addEventListener("click", () => copyText($("#inviteLinkInput").value, "邀请链接已经复制好了"));
$("#posterCopyBtn").addEventListener("click", () => {
  if (currentPosterCandidate) copyText(currentPosterCandidate.url, "邀请链接已经复制好了");
});

function openPosterDialog() {
  if (!currentPosterCandidate) return;
  const dialog = $("#posterDialog");
  renderPoster($("#posterCanvas"), currentPosterCandidate.jar, currentPosterCandidate.url).then(() => {
    dialog.showModal();
    syncModalState();
  });
}

$("#posterPreview").addEventListener("click", openPosterDialog);

function downloadCanvas(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) {
      showToast("海报生成失败，请再试一次");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("邀请海报已经保存到你的设备");
  }, "image/png");
}

$("#downloadPosterBtn").addEventListener("click", () => downloadCanvas($("#posterCanvas"), `岁岁罐-${adminJar?.creator || "新年"}-邀请海报.png`));
$("#posterDownloadTop").addEventListener("click", () => downloadCanvas($("#posterPreview"), `岁岁罐-${adminJar?.creator || "新年"}-邀请海报.png`));

/* ---------- 弹窗和路由事件 ---------- */
$$("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
$$("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", syncModalState);
});

$("#demoJarBtn").addEventListener("click", () => {
  history.pushState({}, "", `${location.pathname}?jar=demo-2027`);
  openInvite("demo-2027");
});

window.addEventListener("popstate", route);

/* ---------- 原创八音盒新年旋律：浏览器内实时合成，无外部音频文件 ---------- */
let musicContext = null;
let musicMaster = null;
let musicNoiseBuffer = null;
let musicPlaying = false;
let musicTimer = null;
let musicStep = 0;
let musicNextTime = 0;
const musicStepDuration = 60 / 76 / 2;
const musicChords = [
  [53, 57, 60, 64],
  [52, 55, 60, 64],
  [50, 53, 57, 60],
  [46, 50, 53, 57],
  [53, 57, 60, 64],
  [48, 52, 55, 59],
  [46, 50, 53, 57],
  [48, 52, 55, 58],
];
const musicMelody = new Array(64).fill(null);
Object.assign(musicMelody, {
  0: 72, 2: 69, 4: 72, 6: 76,
  8: 74, 10: 72, 12: 67,
  16: 65, 18: 69, 20: 72, 22: 74,
  24: 76, 26: 74, 28: 72,
  32: 72, 34: 69, 36: 72, 38: 77,
  40: 76, 42: 74, 44: 71, 46: 67,
  48: 69, 50: 72, 52: 74, 54: 77,
  56: 76, 58: 74, 60: 72,
});

function midiFrequency(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

function prepareMusic() {
  if (musicContext) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  musicContext = new AudioContextClass();
  musicMaster = musicContext.createGain();
  musicMaster.gain.value = 0.0001;
  const compressor = musicContext.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 20;
  compressor.ratio.value = 4;
  musicMaster.connect(compressor).connect(musicContext.destination);

  musicNoiseBuffer = musicContext.createBuffer(1, musicContext.sampleRate, musicContext.sampleRate);
  const noise = musicNoiseBuffer.getChannelData(0);
  for (let i = 0; i < noise.length; i += 1) noise[i] = Math.random() * 2 - 1;
}

function scheduleMusicVoice(note, start, duration, type, volume, attack = 0.012) {
  const oscillator = musicContext.createOscillator();
  const gain = musicContext.createGain();
  oscillator.type = type;
  oscillator.frequency.value = midiFrequency(note);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(musicMaster);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.05);
}

function scheduleSleighTick(start, volume = 0.014) {
  const source = musicContext.createBufferSource();
  const highpass = musicContext.createBiquadFilter();
  const gain = musicContext.createGain();
  source.buffer = musicNoiseBuffer;
  highpass.type = "highpass";
  highpass.frequency.value = 5200;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
  source.connect(highpass).connect(gain).connect(musicMaster);
  source.start(start);
  source.stop(start + 0.09);
}

function scheduleMusicStep(step, time) {
  const beatInBar = step % 8;
  const bar = Math.floor(step / 8);
  const chord = musicChords[bar];

  if (beatInBar === 0) {
    chord.forEach((note, index) => {
      scheduleMusicVoice(note, time + index * 0.018, musicStepDuration * 8.2, "triangle", 0.021, 0.32);
    });
    scheduleMusicVoice(chord[0] - 12, time, musicStepDuration * 3.4, "sine", 0.052, 0.04);
    scheduleMusicVoice(chord[0] - 12, time + musicStepDuration * 4, musicStepDuration * 3.4, "sine", 0.04, 0.04);
  }

  if (beatInBar % 2 === 0) {
    const arpNote = chord[(beatInBar / 2) % chord.length] + 12;
    scheduleMusicVoice(arpNote, time + 0.012, 0.72, "triangle", 0.017, 0.018);
  }

  const melodyNote = musicMelody[step];
  if (melodyNote) {
    scheduleMusicVoice(melodyNote, time, 1.55, "sine", 0.083, 0.012);
    scheduleMusicVoice(melodyNote + 12, time, 0.72, "sine", 0.018, 0.008);
  }

  if (beatInBar === 2 || beatInBar === 6) scheduleSleighTick(time, beatInBar === 2 ? 0.012 : 0.008);
}

function runMusicScheduler() {
  if (!musicPlaying || !musicContext) return;
  if (musicNextTime < musicContext.currentTime - 0.25) musicNextTime = musicContext.currentTime + 0.06;
  while (musicNextTime < musicContext.currentTime + 0.24) {
    scheduleMusicStep(musicStep, musicNextTime);
    musicNextTime += musicStepDuration;
    musicStep = (musicStep + 1) % 64;
  }
}

function updateMusicButton() {
  const button = $("#musicToggle");
  button.classList.toggle("is-playing", musicPlaying);
  button.setAttribute("aria-pressed", String(musicPlaying));
  button.setAttribute("aria-label", musicPlaying ? "关闭背景音乐" : "播放背景音乐");
  $(".music-toggle__label", button).textContent = musicPlaying ? "播放中" : "音乐";
}

async function startMusic(announce = true) {
  prepareMusic();
  try {
    if (musicContext.state === "suspended") await musicContext.resume();
  } catch {
    return false;
  }
  if (musicContext.state !== "running") return false;
  if (musicPlaying) return true;
  musicPlaying = true;
  const nowTime = musicContext.currentTime;
  musicMaster.gain.cancelScheduledValues(nowTime);
  musicStep = 0;
  musicNextTime = nowTime + 0.08;
  musicMaster.gain.setValueAtTime(Math.max(0.0001, musicMaster.gain.value), nowTime);
  musicMaster.gain.exponentialRampToValueAtTime(0.48, nowTime + 0.45);
  runMusicScheduler();
  clearInterval(musicTimer);
  musicTimer = setInterval(runMusicScheduler, 80);
  if (announce) showToast("八音盒新年旋律已经开始播放");
  updateMusicButton();
  return true;
}

function stopMusic(announce = true) {
  if (!musicPlaying || !musicContext) return;
  musicPlaying = false;
  const nowTime = musicContext.currentTime;
  musicMaster.gain.cancelScheduledValues(nowTime);
  musicMaster.gain.setValueAtTime(Math.max(0.0001, musicMaster.gain.value), nowTime);
  musicMaster.gain.exponentialRampToValueAtTime(0.0001, nowTime + 0.28);
  clearInterval(musicTimer);
  musicTimer = null;
  if (announce) showToast("背景音乐已关闭");
  updateMusicButton();
}

async function toggleMusic() {
  if (musicPlaying) {
    stopMusic(true);
    return;
  }
  const started = await startMusic(true);
  if (!started) showToast("当前浏览器要求先轻点页面，再播放音乐");
}

$("#musicToggle")?.addEventListener("click", toggleMusic);

async function tryAutoStartMusic() {
  if (musicPlaying) return;
  await startMusic(false);
}

function startMusicFromGesture(event) {
  if (event.target?.closest?.("#musicToggle")) return;
  tryAutoStartMusic();
}

document.addEventListener("touchstart", startMusicFromGesture, { capture: true, passive: true });
document.addEventListener("pointerdown", startMusicFromGesture, { capture: true });
document.addEventListener("WeixinJSBridgeReady", () => {
  if (window.WeixinJSBridge?.invoke) {
    window.WeixinJSBridge.invoke("getNetworkType", {}, () => tryAutoStartMusic());
  } else {
    tryAutoStartMusic();
  }
});

window.addEventListener("load", () => {
  window.setTimeout(() => {
    if (window.WeixinJSBridge?.invoke) {
      window.WeixinJSBridge.invoke("getNetworkType", {}, () => tryAutoStartMusic());
    } else {
      tryAutoStartMusic();
    }
  }, 260);
}, { once: true });

document.addEventListener("visibilitychange", async () => {
  if (!musicContext || !musicPlaying) return;
  if (document.hidden) {
    clearInterval(musicTimer);
    musicTimer = null;
    if (musicContext.state === "running") await musicContext.suspend();
    return;
  }
  if (musicContext.state === "suspended") {
    try {
      await musicContext.resume();
      musicNextTime = musicContext.currentTime + 0.08;
      runMusicScheduler();
      musicTimer = setInterval(runMusicScheduler, 80);
    } catch {
      musicPlaying = false;
      updateMusicButton();
    }
  }
});

/* ---------- 雪与少量金星粒子 ---------- */
const snowCanvas = $("#snowCanvas");
const snowCtx = snowCanvas.getContext("2d");
let snowflakes = [];
let particles = [];
let canvasW = innerWidth;
let canvasH = innerHeight;
let lastFrame = performance.now();

function resizeCanvas() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvasW = innerWidth;
  canvasH = innerHeight;
  snowCanvas.width = Math.round(canvasW * dpr);
  snowCanvas.height = Math.round(canvasH * dpr);
  snowCanvas.style.width = `${canvasW}px`;
  snowCanvas.style.height = `${canvasH}px`;
  snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const count = reducedMotion ? 24 : Math.max(36, Math.min(85, Math.round(canvasW / 17)));
  snowflakes = Array.from({ length: count }, () => makeFlake(true));
}

function makeFlake(randomY = false) {
  const depth = Math.random();
  return { x: Math.random() * canvasW, y: randomY ? Math.random() * canvasH : -10, r: .6 + depth * 2.1, speed: 12 + depth * 31, drift: 5 + depth * 13, phase: Math.random() * 7, alpha: .13 + depth * .45 };
}

function burstAt(x, y, count = 30, colors = ["#f4c76d", "#ffe8a8", "#f16a5d", "#79b8ee"]) {
  if (reducedMotion) return;
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1 + Math.random() * 4.1;
    const life = 34 + Math.random() * 36;
    particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.1, life, max: life, size: 3.5 + Math.random() * 7, color: colors[i % colors.length], rot: Math.random() * 6, vr: (Math.random() - .5) * .18, star: i % 3 !== 0 });
  }
}

function drawSnow(time) {
  const delta = Math.min(34, time - lastFrame) / 16.667;
  lastFrame = time;
  snowCtx.clearRect(0, 0, canvasW, canvasH);
  snowCtx.fillStyle = "#f4f7ff";
  for (const flake of snowflakes) {
    if (!reducedMotion) {
      flake.y += flake.speed * delta * .055;
      flake.phase += .012 * delta;
      flake.x += Math.sin(flake.phase) * flake.drift * .008 * delta;
      if (flake.y > canvasH + 8 || flake.x < -15 || flake.x > canvasW + 15) Object.assign(flake, makeFlake(false));
    }
    snowCtx.globalAlpha = flake.alpha;
    snowCtx.beginPath();
    snowCtx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
    snowCtx.fill();
  }
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= delta;
    p.x += p.vx * delta;
    p.y += p.vy * delta;
    p.vy += .055 * delta;
    p.vx *= .992;
    p.rot += p.vr * delta;
    const alpha = Math.max(0, p.life / p.max);
    if (p.star) {
      drawStar(snowCtx, p.x, p.y, p.size, p.color, alpha);
    } else {
      snowCtx.save();
      snowCtx.globalAlpha = alpha;
      snowCtx.translate(p.x, p.y);
      snowCtx.rotate(p.rot);
      snowCtx.fillStyle = p.color;
      snowCtx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * .66);
      snowCtx.restore();
    }
    if (p.life <= 0) particles.splice(i, 1);
  }
  snowCtx.globalAlpha = 1;
  requestAnimationFrame(drawSnow);
}

/* ---------- 启动 ---------- */
function observeReveals() {
  const observer = new IntersectionObserver((entries, obs) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      obs.unobserve(entry.target);
    });
  }, { threshold: .08, rootMargin: "0px 0px -25px" });
  $$(".reveal").forEach((element) => observer.observe(element));
}

async function boot() {
  if ($("#footerYear")) $("#footerYear").textContent = String(NEW_YEAR);
  for (const hero of $$(".hero")) hero.insertAdjacentHTML("afterbegin", collageMarkup());
  $("#adminView")?.insertAdjacentHTML("afterbegin", collageMarkup());
  renderStaticJars();
  observeReveals();
  resizeCanvas();
  requestAnimationFrame(drawSnow);
  await route();
  countdownTimer = setInterval(() => {
    if (!$("#inviteView").hidden && currentJar) {
      if (!currentJar.revealed) {
        updateInviteRevealState();
        if (Date.now() >= new Date(currentJar.revealAt).getTime()) refreshInvite();
      }
    }
  }, 1000);
}

addEventListener("resize", resizeCanvas);
addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const open = $("dialog[open]");
  if (open) open.close();
});

boot();
