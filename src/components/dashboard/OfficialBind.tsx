import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pollQqBind, startQqBind } from "@/lib/push/functions";
import { useSettings } from "@/lib/store";

function qrSrc(data: string) {
  return `/api/bind/qr?data=${encodeURIComponent(data)}`;
}

export function OfficialBind({ active }: { active: boolean }) {
  const { push, setWechatBot, setQqBot } = useSettings();
  const [sptDraft, setSptDraft] = useState(push.wechatBot.spt);
  const [qqQr, setQqQr] = useState<string | null>(null);
  const [qqTask, setQqTask] = useState<string | null>(null);
  const [qqHint, setQqHint] = useState("点击生成二维码，用手机 QQ 扫码绑定官方机器人");
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);

  useEffect(() => {
    stop.current = !active;
    if (!active) {
      setQqQr(null);
      setQqTask(null);
    }
  }, [active]);

  useEffect(() => {
    if (!active || !qqTask || push.qqBot.appId) return;
    stop.current = false;
    let timer = 0;
    const tick = async () => {
      if (stop.current) return;
      const res = await pollQqBind({ data: { taskId: qqTask } });
      if (stop.current) return;
      if (!res.ok) {
        setQqHint(res.message);
        timer = window.setTimeout(() => void tick(), 2500);
        return;
      }
      if (res.status === "bound") {
        setQqBot({
          enabled: true,
          appId: res.appId,
          appSecret: res.appSecret,
          openid: res.openid,
        });
        setQqQr(null);
        setQqTask(null);
        setQqHint("已绑定 QQ 官方机器人");
        toast.success(res.openid ? "QQ 官方机器人已绑定" : "已绑定。请在 QQ 里给机器人发一句「盯盘」以接收主动消息");
        return;
      }
      if (res.status === "expired") {
        setQqHint("二维码已过期，正在刷新…");
        void refreshQq();
        return;
      }
      timer = window.setTimeout(() => void tick(), 2000);
    };
    timer = window.setTimeout(() => void tick(), 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active, qqTask, push.qqBot.appId, setQqBot]);

  async function refreshQq() {
    setBusy(true);
    setQqHint("正在生成官方绑定二维码…");
    try {
      const res = await startQqBind();
      if (!res.ok) {
        setQqHint(res.message);
        toast.error(res.message);
        return;
      }
      setQqTask(res.taskId);
      setQqQr(res.qrUrl);
      setQqHint("请用手机 QQ 扫码，确认绑定官方机器人");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "生成二维码失败";
      setQqHint(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  function bindWechat() {
    const spt = sptDraft.trim();
    if (!spt.startsWith("SPT_")) {
      toast.error("请粘贴微信里收到的 SPT_ 开头令牌");
      return;
    }
    setWechatBot({ enabled: true, spt });
    toast.success("微信官方公众号已绑定");
  }

  const wechatOn = push.wechatBot.enabled && Boolean(push.wechatBot.spt);
  const qqOn = push.qqBot.enabled && Boolean(push.qqBot.appId);

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-medium">官方 Bot 扫码绑定</h4>
      <p className="text-2xs leading-relaxed text-muted">
        用手机微信 / QQ 扫描下方二维码，绑定后预警直接发到官方会话。凭证只存在本机。
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md bg-paper/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-medium">微信官方</div>
            {wechatOn ? (
              <span className="inline-flex items-center gap-1 text-2xs text-up">
                <Check className="size-3" />
                已绑定
              </span>
            ) : (
              <span className="text-2xs text-muted">待扫码</span>
            )}
          </div>
          <p className="mt-1 text-2xs text-muted">微信扫码关注公众号，把收到的 SPT 贴到下面</p>
          {wechatOn ? (
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="truncate font-mono text-2xs text-ink-soft">{push.wechatBot.spt.slice(0, 18)}…</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setWechatBot({ enabled: false, spt: "" });
                  setSptDraft("");
                  toast.message("已解除微信绑定");
                }}
              >
                解除
              </Button>
            </div>
          ) : (
            <>
              <img
                src="/api/bind/wechat-qr"
                alt="微信官方绑定二维码"
                width={160}
                height={160}
                className="mx-auto mt-3 size-40 rounded-sm bg-surface p-1 shadow-[var(--shadow-border)]"
              />
              <Input
                className="mt-3"
                value={sptDraft}
                onChange={(e) => setSptDraft(e.target.value)}
                placeholder="粘贴 SPT_ 开头的令牌"
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="button" className="mt-2 w-full" size="sm" onClick={bindWechat}>
                确认绑定
              </Button>
            </>
          )}
        </div>

        <div className="rounded-md bg-paper/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-medium">QQ 官方机器人</div>
            {qqOn ? (
              <span className="inline-flex items-center gap-1 text-2xs text-up">
                <Check className="size-3" />
                已绑定
              </span>
            ) : (
              <span className="text-2xs text-muted">待扫码</span>
            )}
          </div>
          <p className="mt-1 text-2xs text-muted">{qqOn ? "已连接 QQ 开放平台官方机器人" : qqHint}</p>
          {qqOn ? (
            <div className="mt-3 space-y-2">
              <div className="truncate font-mono text-2xs text-ink-soft">AppID {push.qqBot.appId}</div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQqBot({ enabled: false, appId: "", appSecret: "", openid: "" });
                  setQqQr(null);
                  setQqTask(null);
                  setQqHint("点击生成二维码，用手机 QQ 扫码绑定官方机器人");
                  toast.message("已解除 QQ 绑定");
                }}
              >
                解除
              </Button>
            </div>
          ) : (
            <>
              {qqQr ? (
                <img
                  src={qrSrc(qqQr)}
                  alt="QQ 官方绑定二维码"
                  width={160}
                  height={160}
                  className="mx-auto mt-3 size-40 rounded-sm bg-surface p-1 shadow-[var(--shadow-border)]"
                />
              ) : (
                <div className="mx-auto mt-3 flex size-40 items-center justify-center rounded-sm bg-surface shadow-[var(--shadow-border)]">
                  <QrCode className="size-10 text-muted" />
                </div>
              )}
              <Button
                type="button"
                className="mt-3 w-full"
                size="sm"
                disabled={busy}
                onClick={() => void refreshQq()}
              >
                {busy ? "生成中…" : qqQr ? "刷新二维码" : "生成绑定二维码"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
