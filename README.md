# 修仙五域 · 3D 实时联机修仙爽游

> 一款打开浏览器就能玩的联机修仙游戏：打怪爆装备 → 开箱抽词缀 → 炼丹养法器 → 抓灵宠 → 九层渡劫 → **悟道三选一**改流派。

## 在线试玩

👉 **https://xiuxian-wuyu.app.workbuddy.host/?sharecode=H2WKFJOA5H** （需带完整 sharecode 参数，首次访问会写入 Cookie）

> 代码仓库：[GitHub](https://github.com/d1v1l/xiuxian-wuyu) · [Gitee 镜像](https://gitee.com/ysc12345/xiuxian-wuyu) 
> 落地页：[xiuxian-wuyu.app.workbuddy.host/landing.html?sharecode=H2WKFJOA5H](https://xiuxian-wuyu.app.workbuddy.host/landing.html?sharecode=H2WKFJOA5H) · [GitHub Pages 备份](https://d1v1l.github.io/xiuxian-wuyu/)

> 支持 PC 与手机横屏；WASD / 触屏摇杆移动，自动战斗，大境突破三选一悟道。

## 一键部署（免费托管，0 备案，当天可玩）

| 平台 | 步骤 | 备注 |
|---|---|---|
| **Render**（推荐，最省事） | 推到 GitHub → Render → New → Web Service → 选仓库 → Runtime `Node` → Build `npm install` → Start `npm start` | `render.yaml` 已配好，直接识别；免费实例 15 分钟无访问会休眠，冷启动约 30s |
| **Railway** | 选仓库即可，自动识别 `package.json` | 需在 Variables 里加 `HOST=0.0.0.0`（不设也会自动监听 0.0.0.0，见下） |
| **Fly.io** | `fly volumes create data --size 1` → `fly deploy` | `fly.toml` / `Dockerfile` 已配好；挂 volume 才能保住存档 |
| 本地 | `npm start` | 默认 `http://127.0.0.1:17866` |

> 服务端监听逻辑：有 `PORT` 环境变量时自动绑 `0.0.0.0`，没有时仍绑 `127.0.0.1`，本机调试与云端部署互不影响。

## 技术栈

- 服务端：**零第三方依赖**的 Node.js（原生 HTTP 静态服务 + 自实现 RFC6455 WebSocket），10Hz 权威 tick，AOI 1500px 视野裁剪。
- 客户端：Three.js（ESM）+ GLB 骨骼动画混合 + 蒙皮网格按材质合批 + 静态物 InstancedMesh。
- 音效：Web Audio 实时合成 12 类音效与循环 BGM，无外部音频文件。
- 存档：服务端 JSON 原子写（断线即存 + 5s 定时），客户端 token 自动恢复；联机重连。

## 目录

```
server/server.mjs      服务端（游戏循环 / 战斗 / 掉落 / 任务 / 存档 / 埋点）
server/config.json     全部数值配置
public/game3d.html     客户端主页面（UI + 渲染 + 输入）
public/models-glb.js   GLB 角色接入层（加载/合并/动画/染色/降级）
public/models3d.js     程序化 3D（灵宠东方龙 / 宝箱 / 世界地标 / 渡劫）
public/audio.js        Web Audio 合成音效
public/tribulation.js  渡劫特效
public/assets/original/  角色模型（KayKit CC0）与分享图
docs/DEPLOY-TRIAL.md   公网测试版部署与数据观测说明
```

## 埋点

`GET /api/stats` 返回聚合数据（无个人身份信息）：会话数、独立玩家、平均时长与时长分布、漏斗（动过/击杀过/开过箱/渡过劫/到筑基）、境界分布、在线峰值。
上线后直接打开看 JSON 即可判断是否值得继续投入。

## 素材授权

- 角色/怪物模型：**KayKit Character Pack: Adventurers 1.0 / Skeletons 1.0**（Kay Lousberg，**CC0 1.0**，可商用可修改）。
  已裁剪为每个模型 6 段动画，详见 `public/assets/original/models/CREDITS.txt`。
- 其余（东方龙、宝箱、地标、渡劫特效、音效、分享图）：本项目原创程序化实现。

## 说明

本仓库为**公网测试版**：未做 ICP 备案 / 小游戏备案，不接支付与广告，仅用于验证玩法与收集反馈。
