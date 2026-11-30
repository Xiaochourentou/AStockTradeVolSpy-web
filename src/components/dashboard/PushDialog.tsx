import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { dispatchAlert, hasAnyChannel } from "@/lib/push/dispatch";
import { readPermission, requestBrowserPermission } from "@/lib/push/browser";
import { OfficialBind } from "@/components/dashboard/OfficialBind";
import { MARKET_TAB_LIST } from "@/lib/market/scopes";
import { useSettings } from "@/lib/store";
import type { Tape } from "@/lib/market/types";

function permLabel(perm: ReturnType<typeof readPermission>) {
  if (perm === "granted") return "已允许系统通知";
  if (perm === "denied") return "已被浏览器拒绝，请在地址栏锁图标中允许通知";
  if (perm === "unsupported") return "当前环境不支持系统通知，将改为页内提示";
  return "尚未授权，点击「请求权限」或「发送测试」";
}

export function PushDialog({
  open,
  onOpenChange,
  tape,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  tape: Tape | null;
}) {
  const { push, rules, setPush, setPushplus, setServerchan, setQmsg, setWebhook, setRules } =
    useSettings();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [perm, setPerm] = useState<ReturnType<typeof readPermission>>("unsupported");

  useEffect(() => {
    if (!open) return;
    setPerm(readPermission());
  }, [open]);

  async function askPermission() {
    const next = await requestBrowserPermission();
    setPerm(next);
    if (next === "granted") toast.success("已允许浏览器系统通知");
    else if (next === "denied") toast.error("浏览器拒绝了通知权限");
    else if (next === "unsupported") toast.message("当前页无法弹出系统通知，将使用页内提示");
    else toast.message("请在弹出的提示中选择允许");
    return next;
  }

  async function test() {
    setResult(null);
    if (!hasAnyChannel(push)) {
      const msg = "请先扫码绑定微信 / QQ 官方 Bot，或开启浏览器通知";
      setResult(msg);
      toast.error(msg);
      return;
    }

    const title = tape ? `量能黄白线 ${tape.headline}` : "量能黄白线 测试";
    const content = tape
      ? [
          `${tape.tradeDateLabel} ${tape.asOfLabel}`,
          tape.headlineDetail,
          `上证 ${tape.white.toFixed(2)}  黄线 ${tape.yellow.toFixed(2)}  黄白差 ${tape.spread.toFixed(2)}`,
          `沪深成交 ${tape.totalAmountYi.toFixed(0)}亿  缺口 ${tape.gapYi >= 0 ? "+" : ""}${tape.gapYi.toFixed(0)}亿`,
        ].join("\n")
      : "这是一条测试通知。盯盘预警将以同样方式送达。";

    setSending(true);
    try {
      if (push.browser && readPermission() === "default") {
        await askPermission();
      }
      const { messages } = await dispatchAlert({
        title,
        content,
        push,
        includeBrowser: true,
      });
      const text = messages.join("；") || "已发出测试";
      setResult(text);
      setPerm(readPermission());
      toast.success(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "推送失败";
      setResult(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="预警推送">
        <p className="mb-4 text-xs leading-relaxed text-ink-soft">
          拐点、缺口和黄白线交叉可推送到微信 / QQ 官方会话，或浏览器系统通知。仅在交易时段发送（含集合竞价与收盘前摘要），周末、午休和收盘后不推送。官方扫码凭证只保存在本机。
        </p>

        <OfficialBind active={open} />

        <Separator className="my-5" />

        <h4 className="mb-3 text-sm font-medium">其他通道</h4>

        <div className="space-y-4">
          <Row
            title="浏览器系统通知"
            hint={permLabel(perm)}
            checked={push.browser}
            onChecked={async (v) => {
              setPush({ browser: v });
              if (v) await askPermission();
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void askPermission()}>
                请求通知权限
              </Button>
              <span className="text-2xs text-muted">
                {perm === "granted" ? "授权成功后，预警会从系统通知栏弹出" : "嵌入预览可能拦权限，页内仍会弹出提示"}
              </span>
            </div>
          </Row>

          <Row
            title="PushPlus 微信"
            hint="pushplus.plus 注册后复制 token，走微信公众号"
            checked={push.pushplus.enabled}
            onChecked={(v) => setPushplus({ enabled: v })}
          >
            <Field
              label="Token"
              value={push.pushplus.token}
              onChange={(v) => setPushplus({ token: v })}
              placeholder="PushPlus token"
            />
          </Row>

          <Row
            title="Server酱 微信"
            hint="sct.ftqq.com 的 SendKey，适合微信扫码推送"
            checked={push.serverchan.enabled}
            onChecked={(v) => setServerchan({ enabled: v })}
          >
            <Field
              label="SendKey"
              value={push.serverchan.sendkey}
              onChange={(v) => setServerchan({ sendkey: v })}
              placeholder="SCTxxxxxxxx"
            />
          </Row>

          <Row
            title="Qmsg酱 QQ"
            hint="qmsg.zendee.cn 绑定 QQ 后复制 key"
            checked={push.qmsg.enabled}
            onChecked={(v) => setQmsg({ enabled: v })}
          >
            <Field
              label="Key"
              value={push.qmsg.key}
              onChange={(v) => setQmsg({ key: v })}
              placeholder="Qmsg key"
            />
          </Row>

          <Row
            title="自定义 Webhook"
            hint="HTTPS POST JSON：title / content，可用于企业微信等"
            checked={push.webhook.enabled}
            onChecked={(v) => setWebhook({ enabled: v })}
          >
            <Field
              label="URL"
              value={push.webhook.url}
              onChange={(v) => setWebhook({ url: v })}
              placeholder="https://..."
              type="url"
            />
          </Row>
        </div>

        <Separator className="my-5" />

        <h4 className="mb-3 text-sm font-medium">预警规则</h4>
        <div className="mb-4 rounded-md bg-paper/80 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-medium">仅推送重要通知</div>
              <p className="text-2xs text-muted">
                打开后，浏览器、微信、QQ 只收到大幅转折、放量滞涨、缩量止跌。一般拐点、缺口和黄白交叉不再推送。
              </p>
            </div>
            <Switch checked={rules.importantOnly !== false} onCheckedChange={(v) => setRules({ importantOnly: v })} />
          </div>
        </div>
        <div className="mb-4 rounded-md bg-paper/80 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-medium">推送个股异动</div>
              <p className="text-2xs text-muted">
                监控列表里的个股出现快速涨跌、放量滞涨、缩量止跌或量能转折时推送。每只股票可以单独关闭。
              </p>
            </div>
            <Switch checked={rules.stockAlerts !== false} onCheckedChange={(v) => setRules({ stockAlerts: v })} />
          </div>
        </div>
        <p className="mb-3 text-2xs text-muted">重要变化单独推送；其余为一般通知。标题和正文都会带上指数或个股名称。</p>
        <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">
          {MARKET_TAB_LIST.map((def) => (
            <label key={def.id} className="inline-flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--color-ink)]"
                checked={rules.alertMarkets?.[def.id] !== false}
                onChange={(e) =>
                  setRules({
                    alertMarkets: {
                      ...(rules.alertMarkets ?? {
                        overview: true,
                        hs: true,
                        cyb: true,
                        star: true,
                        bse: true,
                      }),
                      [def.id]: e.target.checked,
                    },
                  })
                }
              />
              {def.label}
              <span className="text-2xs text-muted">{def.indexLabel}</span>
            </label>
          ))}
        </div>
        <div className="space-y-3">
          <Rule
            label="重要变化 · 大幅缩量转放量 / 放量转缩量"
            checked={rules.major !== false}
            onChecked={(v) => setRules({ major: v })}
          />
          <Rule
            label="一般 · 细小量能拐点"
            checked={rules.inflection}
            onChecked={(v) => setRules({ inflection: v })}
          />
          <Rule
            label={`累计缺口超过 ${rules.gapYi} 亿`}
            checked={rules.gapThreshold}
            onChecked={(v) => setRules({ gapThreshold: v })}
          >
            <Input
              type="number"
              className="h-8 w-24"
              value={rules.gapYi}
              onChange={(e) => setRules({ gapYi: Number(e.target.value) || 0 })}
            />
          </Rule>
          <Rule
            label="黄白线金叉 / 死叉"
            checked={rules.ywCross}
            onChecked={(v) => setRules({ ywCross: v })}
          />
          <Rule
            label={`黄白差绝对值超过 ${rules.spreadPts} 点`}
            checked={rules.ywSpread}
            onChecked={(v) => setRules({ ywSpread: v })}
          >
            <Input
              type="number"
              className="h-8 w-24"
              value={rules.spreadPts}
              onChange={(e) => setRules({ spreadPts: Number(e.target.value) || 0 })}
            />
          </Rule>
          <Rule
            label="重要提示 · 放量滞涨（近20分钟放量但指数未涨）"
            checked={rules.stall}
            onChecked={(v) => setRules({ stall: v })}
          />
          <Rule
            label="重要提示 · 缩量止跌（近20分钟缩量且指数止跌）"
            checked={rules.stabilize}
            onChecked={(v) => setRules({ stabilize: v })}
          />
          <Rule
            label="收盘摘要（约 15:00，仍在交易时段内）"
            checked={rules.closeSummary}
            onChecked={(v) => setRules({ closeSummary: v })}
          />
        </div>

        {result ? (
          <p className="mt-4 rounded-md bg-paper px-3 py-2 text-xs leading-relaxed text-ink-soft">{result}</p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button onClick={() => void test()} disabled={sending}>
            {sending ? "发送中…" : "发送测试"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  title,
  hint,
  checked,
  onChecked,
  children,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChecked: (v: boolean) => void | Promise<void>;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-md bg-paper/80 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium">{title}</div>
          <p className="text-2xs text-muted">{hint}</p>
        </div>
        <Switch checked={checked} onCheckedChange={(v) => void onChecked(v)} />
      </div>
      {checked && children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "password",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        type={type}
      />
    </div>
  );
}

function Rule({
  label,
  checked,
  onChecked,
  children,
}: {
  label: string;
  checked: boolean;
  onChecked: (v: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-sm">
        <Switch checked={checked} onCheckedChange={onChecked} />
        <span>{label}</span>
      </div>
      {children}
    </div>
  );
}
