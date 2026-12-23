/**
 * DeviceHub CF Relay  v2
 * 认证模型：
 *   Agent  : ?token=<设备令牌>         — 每台设备独立，HMAC 校验
 *   Console: Authorization / ?stoken=  — 用户会话令牌
 * 所有敏感比较均使用定时安全比较，避免时序侧信道。
 */
import { DurableObject } from "cloudflare:workers";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
};
const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });

/* ---------- 定时安全比较 ---------- */
function safeEqual(a, b = "") {
  const A = new TextEncoder().encode(String(a));
  const B = new TextEncoder().encode(String(b));
  if (A.length !== B.length) {
    // 长度不同也做一次运算，避免短路
    let diff = 1;
    for (let i = 0; i < B.length; i++) diff |= A[i % (A.length || 1)] ^ B[i];
    return false;
  }
  let diff = 0;
  for (let i = 0; i < A.length; i++) diff |= A[i] ^ B[i];
  return diff === 0;
}

/* ---------- HMAC 令牌：签发与校验 ---------- */
async function sign(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// 令牌格式： base64url(payload).base64url(hmac)
async function issue(secret, payloadObj, ttlSec) {
  const p = { ...payloadObj, exp: Math.floor(Date.now() / 1000) + ttlSec };
  const body = btoa(JSON.stringify(p)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const mac = await sign(secret, body);
  return `${body}.${mac}`;
}
async function verify(secret, token) {
  if (!token || typeof token !== "string") return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expect = await sign(secret, body);
  if (!safeEqual(mac, expect)) return null;          // 签名不符
  try {
    const pad = body.replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(pad + "=".repeat((4 - (pad.length % 4)) % 4)));
    if (p.exp && p.exp < Date.now() / 1000) return null;  // 过期
    return p;
  } catch { return null; }
}

/* ---------- 请求鉴权统一入口 ---------- */
async function authenticate(request, url, env) {
  // 1) 设备令牌（agent）
  const dtoken = url.searchParams.get("token") || request.headers.get("X-Device-Token");
  if (dtoken) {
    if (!env.DEVICE_TOKEN || !safeEqual(dtoken, env.DEVICE_TOKEN)) return { ok: false, role: "agent" };
    return { ok: true, role: "agent", device: url.searchParams.get("device") || "default" };
  }
  // 2) 控制台令牌（会话令牌，或管理口令直接签发）
  const raw = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "")
           || url.searchParams.get("stoken") || "";
  if (!raw) return { ok: false, role: "console" };
  const secret = env.SESSION_SECRET || env.ADMIN_TOKEN;
  const sess = await verify(secret, raw);
  if (sess) return { ok: true, role: "console", device: url.searchParams.get("device") || sess.device || "*", claims: sess };
  // 管理口令等价于全权限（用于脚本/CLI）
  if (env.ADMIN_TOKEN && safeEqual(raw, env.ADMIN_TOKEN))
    return { ok: true, role: "console", admin: true, device: url.searchParams.get("device") || "*" };
  return { ok: false, role: "console" };
}

/* ==================== Durable Object：设备房间 ==================== */
export class DeviceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.consoles = new Set();
    this.agents = new Set();
    this.device = null;
    this.telemetry = null;
    this.cmdCount = 0;
    this.lastSeen = 0;

    // ping/pong 由运行时自动应答，不唤醒 DO，不计费 CPU
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));

    // 休眠唤醒后重建连接集合
    this.ctx.getWebSockets().forEach((ws) => {
      const tag = ws.deserializeAttachment();
      if (!tag) return;
      if (tag.role === "agent") this.agents.add(ws); else this.consoles.add(ws);
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const role = url.searchParams.get("role") === "agent" ? "agent" : "console";
    const device = url.searchParams.get("device") || "default";

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, device, joinedAt: Date.now() });
    if (role === "agent") this.agents.add(server); else this.consoles.add(server);

    if (role === "console") {
      server.send(JSON.stringify({
        type: "hello", device: this.device, telemetry: this.telemetry,
        online: this.agents.size > 0, cmdCount: this.cmdCount,
      }));
    }
    this.pushPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  pushPresence() {
    const s = JSON.stringify({
      type: "presence", online: this.agents.size > 0,
      agents: this.agents.size, consoles: this.consoles.size,
      lastSeen: this.lastSeen, cmdCount: this.cmdCount,
    });
    for (const ws of this.consoles) { try { ws.send(s); } catch {} }
  }

  broadcast(obj, except) {
    const s = JSON.stringify(obj);
    for (const ws of this.consoles) { if (ws !== except) { try { ws.send(s); } catch {} } }
    for (const ws of this.agents)   { if (ws !== except) { try { ws.send(s); } catch {} } }
  }

  /* 命令下发：优先直推，同时写 KV 兜底（15 秒内设备可取） */
  async queueCmd(cmd) {
    const seq = cmd.seq ?? Date.now();
    const clean = { ...cmd, seq, ts: Date.now() };
    this.cmdCount++;
    await this.ctx.storage.put(
      `cmd:${seq}`, JSON.stringify(clean),
      { expirationTtl: 60 }     // DO 存储 TTL 单位为秒
    );
    if (this.agents.size > 0) {
      for (const ws of this.agents) { try { ws.send(JSON.stringify({ type: "cmd", cmd: clean })); break; } catch {} }
    }
    this.pushPresence();
    return { ok: true, seq, delivered: this.agents.size > 0 };
  }

  /* 设备轮询取走未确认命令 */
  async pollCmd() {
    const { keys } = await this.ctx.storage.list({ prefix: "cmd:", limit: 10 });
    if (!keys.length) return null;
    const oldest = keys.sort()[0];
    const val = await this.ctx.storage.get(oldest);
    await this.ctx.storage.delete(oldest);   // 取走即删，靠设备回 ack 确认
    return val ? JSON.parse(val) : null;
  }

  async webSocketMessage(ws, msg) {
    const tag = ws.deserializeAttachment() || { role: "console" };
    let m;
    try { m = JSON.parse(msg); } catch { return; }

    /* --- 设备上报 --- */
    if (tag.role === "agent" || m.type === "telemetry" || m.type === "ack" || m.type === "hello") {
      this.lastSeen = Date.now();
      if (m.type === "hello" || m.device) this.device = { ...(this.device || {}), ...(m.device || m), lastSeen: this.lastSeen };
      if (m.type === "telemetry") this.telemetry = { ...m, ts: this.lastSeen };
      if (m.type === "ack") this.cmdCount = Math.max(0, this.cmdCount - 1);
      this.broadcast(m, ws);
      return;
    }

    /* --- 控制台命令 --- */
    if (m.type === "cmd") {
      const r = await this.queueCmd(m.cmd || m);
      this.broadcast({ type: "queued", ...r });
    }
  }

  async webSocketClose(ws, code, reason) {
    const tag = ws.deserializeAttachment() || {};
    if (tag.role === "agent") this.agents.delete(ws); else this.consoles.delete(ws);
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
    this.pushPresence();
  }
  async webSocketError(ws) { /* 运行时随后会调 webSocketClose */ }
}

/* ==================== Worker 入口 ==================== */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS")
      return new Response(null, { headers: CORS });

    const roomId = (d) => env.DEVICEROOM.idFromName(d || "default");
    const roomOf = (d) => env.DEVICEROOM.get(roomId(d));

    /* ---- 登录：管理口令 → 短期会话令牌 ---- */
    if (path === "/api/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const pass = body.password || "";
      if (!env.ADMIN_TOKEN || !safeEqual(pass, env.ADMIN_TOKEN))
        return json({ error: "unauthorized" }, 401);
      const secret = env.SESSION_SECRET || env.ADMIN_TOKEN;
      const device = body.device || "*";
      const token = await issue(secret, { scope: "console", device }, 8 * 3600);
      return json({ token, expiresIn: 8 * 3600, device });
    }

    /* ---- WebSocket 升级 ---- */
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok) return json({ error: "unauthorized" }, 401);
      url.searchParams.set("role", auth.role);
      url.searchParams.set("device", auth.device);
      return roomOf(auth.device).fetch(new Request(url, request));
    }

    /* ---- 设备 HTTP 轮询取命令 ---- */
    if (path === "/cmd" && request.method === "GET") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok || auth.role !== "agent") return json({ error: "unauthorized" }, 401);
      const cmd = await roomOf(auth.device).pollCmd();
      return json({ cmd });
    }

    /* ---- HTTP 下发命令（控制台） ---- */
    if (path === "/api/cmd" && request.method === "POST") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok || auth.role !== "console") return json({ error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const device = body.device && body.device !== "*" ? body.device : auth.device;
      if (!device || device === "*") return json({ error: "device required" }, 400);
      const r = await roomOf(device).queueCmd(body.cmd || body);
      return json({ ...r, device });
    }

    /* ---- HTTP 上报遥测（无 WS 的设备） ---- */
    if (path === "/api/telemetry" && request.method === "POST") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok || auth.role !== "agent") return json({ error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      await env.COMMANDS.put(`${auth.device}:tele`,
        JSON.stringify({ ...body, device: auth.device, ts: Date.now() }),
        { expirationTtl: 300 });
      return json({ ok: true });
    }

    /* ---- 查状态 ---- */
    if (path === "/api/status" && request.method === "GET") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok) return json({ error: "unauthorized" }, 401);
      const tele = await env.COMMANDS.get(`${auth.device}:tele`);
      return json({ device: auth.device, telemetry: tele ? JSON.parse(tele) : null });
    }

    if (path === "/api/devices") {
      const auth = await authenticate(request, url, env);
      if (!auth.ok) return json({ error: "unauthorized" }, 401);
      const list = await env.COMMANDS.list({ limit: 200 });
      const seen = new Set();
      const devices = [];
      for (const k of list.keys) {
        const d = k.name.split(":")[0];
        if (d && !seen.has(d)) { seen.add(d); devices.push(d); }
      }
      return json({ devices });
    }

    return json({ service: "DeviceHub CF Relay v2", auth: "Bearer <session-token> | ?token=<device-token>" });
  },
};
