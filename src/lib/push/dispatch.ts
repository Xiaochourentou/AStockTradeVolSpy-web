import { sendPush } from "./functions";
import { notifyUser, type NotifyResult } from "./browser";
import { useSettings, type PushSettings } from "@/lib/store";
import type { PushChannelId } from "@/lib/market/board";

function timed<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error(`${label}超时`)), ms);
    promise.then(
      (v) => {
        window.clearTimeout(id);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(id);
        reject(e);
      },
    );
  });
}

export async function dispatchAlert(args: {
  title: string;
  content: string;
  push: PushSettings;
  includeBrowser: boolean;
  kind?: string;
  importance?: "important" | "normal";
  indexLabel?: string;
  marketLabel?: string;
  channels?: Partial<Record<PushChannelId, boolean>>;
}): Promise<{ messages: string[]; browser?: NotifyResult }> {
  const messages: string[] = [];
  let browser: NotifyResult | undefined;
  const allow = (id: PushChannelId) => args.channels?.[id] !== false;

  useSettings.getState().pushInbox({
    title: args.title,
    body: args.content,
    kind: args.kind,
    importance: args.importance,
    indexLabel: args.indexLabel,
    marketLabel: args.marketLabel,
  });

  if (args.includeBrowser && args.push.browser && allow("browser")) {
    browser = await notifyUser(args.title, args.content);
    messages.push(browser.message);
  }

  const jobs: Promise<string>[] = [];
  if (allow("wechat") && args.push.wechatBot.enabled && args.push.wechatBot.spt) {
    jobs.push(
      timed(
        sendPush({
          data: { channel: "wechat_spt", token: args.push.wechatBot.spt, title: args.title, content: args.content },
        }),
        10000,
        "微信官方",
      ).then((r) => r.message),
    );
  }
  if (allow("qq") && args.push.qqBot.enabled && args.push.qqBot.appId && args.push.qqBot.appSecret) {
    jobs.push(
      timed(
        sendPush({
          data: {
            channel: "qqbot",
            token: args.push.qqBot.appId,
            secret: args.push.qqBot.appSecret,
            openid: args.push.qqBot.openid || undefined,
            title: args.title,
            content: args.content,
          },
        }),
        12000,
        "QQ官方",
      ).then((r) => r.message),
    );
  }
  if (allow("pushplus") && args.push.pushplus.enabled && args.push.pushplus.token) {
    jobs.push(
      timed(
        sendPush({
          data: { channel: "pushplus", token: args.push.pushplus.token, title: args.title, content: args.content },
        }),
        10000,
        "PushPlus",
      ).then((r) => r.message),
    );
  }
  if (allow("serverchan") && args.push.serverchan.enabled && args.push.serverchan.sendkey) {
    jobs.push(
      timed(
        sendPush({
          data: {
            channel: "serverchan",
            token: args.push.serverchan.sendkey,
            title: args.title,
            content: args.content,
          },
        }),
        10000,
        "Server酱",
      ).then((r) => r.message),
    );
  }
  if (allow("qmsg") && args.push.qmsg.enabled && args.push.qmsg.key) {
    jobs.push(
      timed(
        sendPush({
          data: { channel: "qmsg", token: args.push.qmsg.key, title: args.title, content: args.content },
        }),
        10000,
        "Qmsg",
      ).then((r) => r.message),
    );
  }
  if (allow("webhook") && args.push.webhook.enabled && args.push.webhook.url) {
    jobs.push(
      timed(
        sendPush({
          data: { channel: "webhook", token: args.push.webhook.url, title: args.title, content: args.content },
        }),
        10000,
        "Webhook",
      ).then((r) => r.message),
    );
  }

  if (jobs.length) {
    const settled = await Promise.allSettled(jobs);
    for (const item of settled) {
      messages.push(item.status === "fulfilled" ? item.value : item.reason instanceof Error ? item.reason.message : "发送失败");
    }
  }

  return { messages, browser };
}

export function hasAnyChannel(push: PushSettings): boolean {
  if (push.browser) return true;
  if (push.wechatBot.enabled && push.wechatBot.spt) return true;
  if (push.qqBot.enabled && push.qqBot.appId && push.qqBot.appSecret) return true;
  if (push.pushplus.enabled && push.pushplus.token) return true;
  if (push.serverchan.enabled && push.serverchan.sendkey) return true;
  if (push.qmsg.enabled && push.qmsg.key) return true;
  if (push.webhook.enabled && push.webhook.url) return true;
  return false;
}
