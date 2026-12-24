const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      const url = new URL(request.url);
      if (!url.pathname.startsWith("/api/jars")) throw new HttpError(404, "接口不存在");
      let response;
      if (url.pathname === "/api/jars" && request.method === "POST") {
        response = await createJar(request, env);
      } else {
        const match = url.pathname.match(/^\/api\/jars\/([a-zA-Z0-9_-]{6,40})(\/messages)?$/);
        if (!match) throw new HttpError(404, "接口不存在");
        const [, id, messageRoute] = match;
        if (messageRoute && request.method === "POST") {
          response = await addMessage(request, env, id);
        } else if (!messageRoute && request.method === "GET") {
          response = await getJar(request, env, id, url.searchParams.get("admin") === "1");
        } else if (!messageRoute && request.method === "PATCH") {
          response = await revealJar(request, env, id);
        } else if (!messageRoute && request.method === "DELETE") {
          response = await deleteJar(request, env, id);
        } else {
          throw new HttpError(405, "不支持这个请求");
        }
      }
      return json(response, 200, cors);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : "云端暂时开小差了，请稍后再试";
      return json({ error: message }, status, cors);
    }
  },
};

function corsHeaders(origin, env) {
  const allowed = env.ALLOWED_ORIGIN || "*";
  return {
    "Access-Control-Allow-Origin": allowed === "*" ? "*" : origin === allowed ? origin : allowed,
    "Access-Control-Allow-Headers": "Content-Type, X-Guest-Token, X-Admin-Key",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function requireEnv(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    throw new HttpError(503, "云端尚未配置 GitHub 仓库");
  }
  return {
    token: env.GITHUB_TOKEN,
    repo: env.GITHUB_REPO,
    branch: env.GITHUB_BRANCH || "main",
  };
}

async function github(request, env, path, init = {}) {
  const config = requireEnv(env);
  const response = await fetch(`https://api.github.com/repos/${config.repo}/${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${config.token}`,
      "User-Agent": "wish-jar-worker",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {}),
    },
  });
  if (response.status === 404) return { response, data: null };
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if ([409, 422].includes(response.status)) throw new HttpError(409, "同时写入的人有点多，请再试一次");
    throw new HttpError(502, "GitHub 写入失败，请稍后再试");
  }
  return { response, data };
}

function toBase64(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function readJar(env, id) {
  const config = requireEnv(env);
  const path = `contents/jars/${id}.json?ref=${encodeURIComponent(config.branch)}`;
  const { data } = await github(null, env, path);
  if (!data) return null;
  return { jar: fromBase64(data.content), sha: data.sha };
}

async function writeJar(env, id, jar, sha, message) {
  const config = requireEnv(env);
  const body = {
    message,
    content: toBase64(jar),
    branch: config.branch,
    ...(sha ? { sha } : {}),
  };
  await github(null, env, `contents/jars/${id}.json`, { method: "PUT", body: JSON.stringify(body) });
}

async function randomHex(bytes = 16) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return [...values].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cleanText(value, max, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.trim().replace(/\s+/g, " ").slice(0, max) || fallback;
}

function guestHash(request) {
  const token = request.headers.get("X-Guest-Token") || "";
  if (token.length < 8 || token.length > 160) throw new HttpError(400, "访客标识无效");
  return sha256(token);
}

function isRevealed(jar) {
  return jar.revealMode === "immediate" || !jar.revealAt || Date.now() >= new Date(jar.revealAt).getTime();
}

function publicJar(jar, visitorHash, includeAll = false) {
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
    hasSubmitted: messages.some((message) => message.guestHash === visitorHash),
    messages: includeAll || revealed
      ? messages.map(({ guestHash: _, ...message }) => message)
      : [],
  };
}

async function requireAdmin(request, jar) {
  const key = request.headers.get("X-Admin-Key") || "";
  if (!key || (await sha256(key)) !== jar.adminHash) throw new HttpError(403, "管理凭证无效");
}

async function createJar(request, env) {
  await guestHash(request);
  const body = await request.json().catch(() => ({}));
  const creator = cleanText(body.creator, 16);
  const title = cleanText(body.title, 30, "来我的新年愿望罐，投一句祝福吧");
  if (!creator) throw new HttpError(400, "请填写你的称呼");
  const revealMode = body.revealMode === "immediate" ? "immediate" : "scheduled";
  let revealAt = null;
  if (revealMode === "scheduled") {
    const timestamp = new Date(body.revealAt).getTime();
    if (!Number.isFinite(timestamp) || timestamp <= Date.now()) throw new HttpError(400, "拆开时间需要晚于现在");
    revealAt = new Date(timestamp).toISOString();
  }
  const id = (await randomHex(5)).slice(0, 10);
  const adminKey = await randomHex(32);
  const jar = {
    id,
    title,
    creator,
    createdAt: Date.now(),
    revealMode,
    revealAt,
    adminHash: await sha256(adminKey),
    messages: [],
  };
  await writeJar(env, id, jar, null, `create jar ${id}`);
  return { jar: publicJar(jar, await guestHash(request)), adminKey };
}

async function getJar(request, env, id, admin) {
  const found = await readJar(env, id);
  if (!found) throw new HttpError(404, "没有找到这只新年愿望罐");
  if (admin) await requireAdmin(request, found.jar);
  return publicJar(found.jar, await guestHash(request), admin);
}

async function addMessage(request, env, id) {
  const visitor = await guestHash(request);
  const body = await request.json().catch(() => ({}));
  const name = cleanText(body.name, 20);
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 2000) : "";
  const color = ["red", "gold", "mint", "blue"].includes(body.color) ? body.color : "red";
  if (!name || !text) throw new HttpError(400, "昵称和祝福都需要填写");

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const found = await readJar(env, id);
    if (!found) throw new HttpError(404, "新年愿望罐不存在");
    if (found.jar.messages.some((message) => message.guestHash === visitor)) {
      throw new HttpError(409, "你已经往这只罐子里投过一条祝福啦");
    }
    found.jar.messages.push({
      id: `m-${Date.now().toString(36)}-${(await randomHex(3)).slice(0, 6)}`,
      name,
      text,
      color,
      createdAt: Date.now(),
      guestHash: visitor,
    });
    try {
      await writeJar(env, id, found.jar, found.sha, `wish in jar ${id}`);
      return publicJar(found.jar, visitor);
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409 || attempt === 3) throw error;
    }
  }
}

async function revealJar(request, env, id) {
  const found = await readJar(env, id);
  if (!found) throw new HttpError(404, "新年愿望罐不存在");
  await requireAdmin(request, found.jar);
  found.jar.revealMode = "immediate";
  found.jar.revealAt = null;
  await writeJar(env, id, found.jar, found.sha, `open jar ${id}`);
  return publicJar(found.jar, await guestHash(request), true);
}

async function deleteJar(request, env, id) {
  const found = await readJar(env, id);
  if (!found) throw new HttpError(404, "新年愿望罐不存在");
  await requireAdmin(request, found.jar);
  const config = requireEnv(env);
  await github(null, env, `contents/jars/${id}.json`, {
    method: "DELETE",
    body: JSON.stringify({ message: `delete jar ${id}`, sha: found.sha, branch: config.branch }),
  });
  return { ok: true };
}
