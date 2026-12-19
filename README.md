[Uploading README.md…]()
# 搓手对战 · 联机版

双人在线对战网页游戏：创建房间 / 输入房间码加入，服务端裁决，每回合 10 秒。

## 运行

```bash
cd /root/workspace
npm install
npm start        # 默认 http://localhost:3000
npm test         # 27 个测试
```

环境变量（都有默认值）：`PORT=3000`、`ROUND_MS=10000`、`RECONNECT_MS=120000`、`ROOM_IDLE_MS=1800000`。

## 文件

- `server.js` 静态服务 + WebSocket 房间与结算
- `public/rules.js` 规则引擎（单机/联机共用）
- `public/index.html`、`app.js`、`style.css` 页面
- `test/` 规则测试与联机集成测试

## Render 部署

1. 把本目录推到 GitHub（不要上传 `node_modules/`）。
2. Render → New → Web Service → 选择仓库。
3. Runtime: Node；Build: `npm install`；Start: `npm start`；Instance: Free；Health Check Path: `/healthz`。
4. 部署完成后把 `https://你的服务.onrender.com` 发给朋友。

房间数据在内存里，服务重启会清空；免费实例闲置会休眠，首次打开较慢。
