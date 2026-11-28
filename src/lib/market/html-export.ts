import type { Tape } from "./types";

export async function downloadStandaloneHtml(tape: Tape) {
  const res = await fetch("/liangneng.html");
  if (!res.ok) throw new Error("无法读取单文件模板");
  let html = await res.text();
  const payload = JSON.stringify(tape).replace(/</g, "\\u003c");
  if (!html.includes("/*__TAPE_JSON__*/null")) {
    throw new Error("模板占位符丢失");
  }
  html = html.replace("/*__TAPE_JSON__*/null", payload);
  const stamp = `${tape.tradeDate}-${tape.asOfLabel.replace(":", "")}`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `量能黄白线-${stamp}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
