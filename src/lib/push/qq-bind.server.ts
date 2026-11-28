import { createDecipheriv, randomBytes } from "node:crypto";

type BindTask = { key: string; at: number };
const tasks = new Map<string, BindTask>();
const TASK_TTL_MS = 12 * 60 * 1000;

type TokenCache = { token: string; exp: number };
const tokens = new Map<string, TokenCache>();

function gc() {
  const now = Date.now();
  for (const [id, t] of tasks) {
    if (now - t.at > TASK_TTL_MS) tasks.delete(id);
  }
}

async function postJson<T>(url: string, body: unknown, timeoutMs = 10000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`);
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(t);
  }
}

function decryptSecret(encB64: string, keyB64: string): string {
  const key = Buffer.from(keyB64, "base64");
  const buf = Buffer.from(encB64, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const data = buf.subarray(12, buf.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export async function createQqBindTask(): Promise<{ taskId: string; qrUrl: string }> {
  gc();
  const key = randomBytes(32).toString("base64");
  const res = await postJson<{ retcode: number; msg?: string; data?: { task_id?: string } }>(
    "https://q.qq.com/lite/create_bind_task",
    { key },
  );
  if (res.retcode !== 0 || !res.data?.task_id) {
    throw new Error(res.msg || "创建 QQ 绑定任务失败");
  }
  const taskId = res.data.task_id;
  tasks.set(taskId, { key, at: Date.now() });
  const qrUrl = `https://q.qq.com/qqbot/openclaw/connect.html?task_id=${encodeURIComponent(taskId)}&source=${encodeURIComponent("liangneng")}&_wv=2`;
  return { taskId, qrUrl };
}

export type QqPoll =
  | { status: "waiting" }
  | { status: "expired" }
  | { status: "bound"; appId: string; appSecret: string; openid: string };

export async function pollQqBindTask(taskId: string): Promise<QqPoll> {
  const task = tasks.get(taskId);
  if (!task) return { status: "expired" };
  const res = await postJson<{
    retcode: number;
    msg?: string;
    data?: { status?: number; bot_appid?: string; bot_encrypt_secret?: string; user_openid?: string };
  }>("https://q.qq.com/lite/poll_bind_result", { task_id: taskId });
  if (res.retcode !== 0) throw new Error(res.msg || "查询绑定结果失败");
  const st = res.data?.status ?? 0;
  if (st === 3) {
    tasks.delete(taskId);
    return { status: "expired" };
  }
  if (st !== 2) return { status: "waiting" };
  const appId = String(res.data?.bot_appid ?? "");
  const enc = res.data?.bot_encrypt_secret ?? "";
  const openid = res.data?.user_openid ?? "";
  if (!appId || !enc) throw new Error("绑定成功但未返回机器人凭证");
  const appSecret = decryptSecret(enc, task.key);
  tasks.delete(taskId);
  return { status: "bound", appId, appSecret, openid };
}

async function qqAccessToken(appId: string, appSecret: string): Promise<string> {
  const hit = tokens.get(appId);
  if (hit && hit.exp > Date.now() + 30_000) return hit.token;
  const urls = ["https://bots.qq.com/app/getAppAccessToken", "https://api.bot.qq.com/app/getAppAccessToken"];
  let last = "获取 QQ AccessToken 失败";
  for (const url of urls) {
    try {
      const res = await postJson<{ access_token?: string; expires_in?: string | number; message?: string }>(url, {
        appId,
        clientSecret: appSecret,
      });
      if (res.access_token) {
        const sec = Number(res.expires_in) || 7200;
        tokens.set(appId, { token: res.access_token, exp: Date.now() + sec * 1000 });
        return res.access_token;
      }
      last = res.message || last;
    } catch (err) {
      last = err instanceof Error ? err.message : last;
    }
  }
  throw new Error(last);
}

export async function sendQqC2c(args: {
  appId: string;
  appSecret: string;
  openid: string;
  title: string;
  content: string;
}): Promise<{ ok: boolean; message: string }> {
  if (!args.openid) {
    return { ok: false, message: "尚未拿到 QQ openid，请先在 QQ 里给机器人发一句「盯盘」" };
  }
  const token = await qqAccessToken(args.appId, args.appSecret);
  const body = {
    content: `${args.title}\n${args.content}`.slice(0, 1800),
    msg_type: 0,
  };
  const urls = [
    `https://api.sgroup.qq.com/v2/users/${encodeURIComponent(args.openid)}/messages`,
    `https://api.bot.qq.com/v2/users/${encodeURIComponent(args.openid)}/messages`,
  ];
  let last = "QQ 发信失败";
  for (const url of urls) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `QQBot ${token}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      const text = await res.text();
      if (res.ok) return { ok: true, message: "已发送到 QQ 官方机器人" };
      last = text.slice(0, 180) || `HTTP ${res.status}`;
      if (text.includes("11255") || text.includes("11253")) {
        return {
          ok: false,
          message: "QQ 拒收主动消息。请在与机器人的聊天里打开「允许主动发送」，或先给机器人发一句「盯盘」",
        };
      }
    } catch (err) {
      last = err instanceof Error ? err.message : last;
    }
  }
  return { ok: false, message: `QQ 发信失败：${last}` };
}
