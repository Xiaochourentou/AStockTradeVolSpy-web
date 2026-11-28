export type NotifyMode = "os" | "inpage" | "denied" | "unsupported";

export type NotifyResult = {
  mode: NotifyMode;
  permission: NotificationPermission | "unsupported";
  message: string;
};

export function notificationSupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && "Notification" in window;
}

export function readPermission(): NotificationPermission | "unsupported" {
  if (!notificationSupported()) return "unsupported";
  return Notification.permission;
}

export async function requestBrowserPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!notificationSupported()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    const raced = await Promise.race([
      Notification.requestPermission(),
      new Promise<NotificationPermission>((resolve) => {
        window.setTimeout(() => resolve(Notification.permission), 3500);
      }),
    ]);
    return raced;
  } catch {
    return Notification.permission;
  }
}

export async function notifyUser(title: string, body: string): Promise<NotifyResult> {
  const perm = await requestBrowserPermission();
  if (perm === "granted") {
    try {
      const note = new Notification(title, {
        body,
        lang: "zh-CN",
        tag: "liangneng-huangbai",
        requireInteraction: false,
      });
      note.onclick = () => {
        window.focus();
        note.close();
      };
      return { mode: "os", permission: "granted", message: "已弹出浏览器系统通知" };
    } catch {
      return {
        mode: "inpage",
        permission: "granted",
        message: "系统通知被当前页面拦截，已写入右上角消息历史",
      };
    }
  }

  if (perm === "denied") {
    return {
      mode: "denied",
      permission: "denied",
      message: "浏览器拒绝了系统通知，已写入右上角消息历史。可在地址栏锁图标里允许通知",
    };
  }
  if (perm === "unsupported") {
    return {
      mode: "unsupported",
      permission: "unsupported",
      message: "当前环境不支持系统通知，已写入右上角消息历史",
    };
  }
  return {
    mode: "inpage",
    permission: perm,
    message: "尚未授权系统通知，已写入右上角消息历史",
  };
}
