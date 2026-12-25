# 搓手对战 · 联机版 v1.4.3

双人在线对战网页游戏：注册账户后创建房间 / 输入房间码加入，服务端裁决，每回合 10 秒。

## 运行

```bash
cd /root/workspace
npm install
npm start        # 默认 http://localhost:3000
npm test
```

环境变量（都有默认值）：`PORT=3000`、`ROUND_MS=10000`、`RECONNECT_MS=120000`、`ROOM_IDLE_MS=1800000`、`DATA_DIR=./data`。

### 账号持久化（Neon / Postgres）

设置环境变量 `DATABASE_URL`（Neon 的连接串，带 `?sslmode=require`）后，账户、头像、战绩、登录 token 会存到 Postgres 的 `cuoshou_accounts` 表，Render 免费实例休眠/重启也不会丢；第一次启动会自动建表。

不设 `DATABASE_URL` 时回退到本地 `data/users.json` + `data/avatars/` 文件存储；连不上数据库时也会自动回退并打印警告，网站不会挂。

## v1.4.3 更新（偷规则 + AI）

- 「偷」改为：趁对方出攒气偷到时，自己 +2 气，对方本次攒气 +0 气（不再照常 +1）；其余情况偷到 0 气；被剁时偷不到
- AI 同步新规则：偷的收益/攒气被偷的惩罚重新加权，搓区对爱攒气者更爱偷、对爱偷者更爱剁且少硬攒
- 更新公告、规则说明与单测同步

## v1.4.2 更新（账号）

- 注册改为邮箱必填（不区分大小写，唯一），登录支持邮箱
- 班级和姓名改为选填：要么都填，要么都不填；同时填写时才校验「班级+姓名」唯一
- 新增匿名游玩：不保存任何数据，可匿名创建 / 加入联机房间

## v1.4.1 更新（AI）

- 难度菜单改名：菜狗 / 入门 / 搓区
- 搓区 AI 学会骗招：3 气逼栅栏、大波碎盾、趁攒气偷到 +2 气、对常偷者出剁反制、对波陷阱、重复惩罚
- 搓区改用混合策略（按期望加权抽样），不再每回合选同一个最优招；对手候选剪枝 + 终局深度修正，单步约 25ms
- 菜狗仍是纯随机，入门算法未改

## v1.4 更新

- 删除所有特殊事件（罗田 / 杨姐 / 国洪）
- 「偷」改为：只能在对方攒气时获得 2 气，其余情况获得 0 气（v1.4.3 起对方本次不再 +1）
- 新增账户注册 / 登录：账户名称 + 密码 + 班级 + 真实姓名，一个班级姓名只能注册一次
- 头像上传（PNG/JPG/WebP/GIF，≤512KB）或使用默认头像
- 对战时在昵称下方显示对方班级姓名小字
- 底部悬浮操作栏（对战 / 联机 / 信息 / 账户），移除旧的单人对战-联机对战切换按钮
- 信息页：作者、GitHub、仓库、联系方式
- 账户页：修改昵称、班级姓名、密码、头像；战绩统计与 9 级称号（菜狗 → 搓宗）
- 页面底部更新公告（v1.4）

## PWA / 安装到手机桌面

- 网页支持安装为独立 App：`public/manifest.webmanifest`（standalone、竖屏、图标 192/512 + maskable）、`public/sw.js`（离线壳缓存，只缓存静态资源，不缓存 `/api/`、`/avatars/`、`/healthz`）和 `public/icons/` 图标。
- 手机 Chrome：菜单 →「添加到主屏幕 / 安装应用」；也可以打开页面 → 信息页 →「安装到桌面」（支持时显示）。
- 桌面 Chrome/Edge 地址栏会出现安装图标；iOS Safari 用「分享 → 添加到主屏幕」。
- Service Worker 必须走 HTTPS 或 localhost 才会注册；Render 的 `https://…onrender.com` 满足条件。

## 文件

- `server.js` 静态服务 + WebSocket 房间结算 + 账户 API（`/api/register`、`/api/login`、`/api/me`、`/api/account`、`/api/avatar`、`/api/stats/ai`）
- `public/rules.js` 规则引擎
- `public/index.html`、`app.js`、`style.css` 页面
- `public/manifest.webmanifest`、`public/sw.js`、`public/icons/`、`public/favicon.ico` PWA 配置与图标
- `test/` 规则测试与联机集成测试
- `data/` 账户与头像存储（运行时生成，已加入 .gitignore）

## Render 部署

1. 把本目录推到 GitHub（不要上传 `node_modules/` 和 `data/`）。
2. Render → New → Web Service → 选择仓库。
3. Runtime: Node；Build: `npm install`；Start: `npm start`；Health Check Path: `/healthz`。
4. 部署完成后把 `https://你的服务.onrender.com` 发给朋友。

注意：房间数据在内存里；账户与头像存在 `data/`，Render 免费实例的磁盘是临时的，重启会清空。如需长期保留，可挂载 Render 持久磁盘并把 `DATA_DIR` 指过去，或改用外部数据库。
