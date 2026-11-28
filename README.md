# AStockTradeVolSpy-web

A股分市场量能与黄白线盯盘网页。对照 [ashare-volpulse](https://github.com/LostMoonkin/ashare-volpulse) 补了全天成交预估和个股监控。

桌面免安装端：[AStockTradeVolSpy-desktop](https://github.com/Xiaochourentou/AStockTradeVolSpy-desktop)

```bash
npm install
npm run dev
```

同花顺 Key 不进仓库。在页面「个股监控」里保存，或在本机 `.env.local` 写 `FUYAO_API_KEY=`。没有 Key 时仍用腾讯分时和新浪分钟额。
