# 岁岁罐 · 2027 新年愿望罐

手机优先的元旦留言 H5。发起人创建一只新年愿望罐，把独立链接或邀请海报发给朋友；朋友无需登录，每人投一条祝福。到发起人设定的时间后统一打开。

## 当前线上地址

- 网站：https://yaner0911.github.io/new-year-wish-jar/
- 云端投递接口：https://wish-jar-api.sedate-toothpaste.workers.dev
- 私有留言仓库：`yaner0911/new-year-wish-jar-data`
- 公开源码仓库：`yaner0911/new-year-wish-jar`

Cloudflare 临时账号需要在 60 分钟内通过部署时输出的认领链接登录并确认，之后同一个 Worker 会保留在正式账号下。

## 本地运行

```bash
npm install
npm run dev
```

默认使用浏览器本地存储，可以直接体验创建、邀请、倒计时保密、开罐、一人一条和海报下载。示例罐地址：`/?jar=demo-2027`。

## GitHub 云端存储

留言正文实际保存在 GitHub 仓库的 `jars/<id>.json` 文件中。`worker/` 是唯一必要的轻量投递接口，用来保管 GitHub 写入令牌并执行“一人一条”、限时保密和管理凭证检查；它不另建数据库。

1. 数据仓库已经建立为私有仓库 `yaner0911/new-year-wish-jar-data`。
2. 创建仅对该仓库有 **Contents: Read and write** 权限的 fine-grained token。
3. `worker/wrangler.toml` 已指向 `yaner0911/new-year-wish-jar-data`。
4. 登录 Cloudflare：`npx wrangler login`。
5. 写入令牌：`npx wrangler secret put GITHUB_TOKEN`。
6. 部署接口：`cd worker && npx wrangler deploy`。
7. 把 Worker 地址写入 `public/config.js` 的 `apiBase`。
8. 执行 `npm run build`，将 `dist/` 部署到 GitHub Pages、Netlify 或 Cloudflare Pages。

不设自动过期；只有发起人通过管理链接才能删除整只新年愿望罐。清除浏览器数据或更换浏览器可以绕过“一人一条”，不登录时无法做到跨设备绝对识别。
