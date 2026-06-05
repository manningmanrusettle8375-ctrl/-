# 正式部署指南

## 推荐方案

当前项目已经支持后端托管前端构建产物，所以正式给团队使用时，推荐先用一体化部署：

- GitHub：托管代码
- Cloud Run：部署后端 API，并直接托管前端页面
- Firestore：持久化用户、素材、任务和历史记录
- Cloud Run 环境变量/Secret Manager：保存模型密钥

这样团队访问一个公网 HTTPS 地址即可打开工作台，也能让第三方对口型平台访问素材地址。

## 本地部署前检查

```bash
npm test
```

通过后确认：

- `.env` 不提交到 GitHub
- `data/` 不提交到 GitHub
- `logs/` 不提交到 GitHub
- `node_modules/`、`dist/` 不提交到 GitHub

## GitHub

```bash
git init
git add .
git commit -m "Initial production-ready app"
git branch -M main
git remote add origin https://github.com/YOUR_ORG/YOUR_REPO.git
git push -u origin main
```

不要提交真实 API Key。配置请参考 `.env.example`。

## Cloud Run

先安装 Google Cloud CLI 并登录：

```bash
gcloud auth login
gcloud auth application-default login
```

设置项目：

```bash
$env:GOOGLE_CLOUD_PROJECT="your-project-id"
$env:CLOUD_RUN_REGION="asia-east1"
$env:CLOUD_RUN_SERVICE="marvis-studio"
```

部署：

```bash
.\scripts\deploy-cloud-run.ps1
```

部署完成后，在 Cloud Run 控制台补齐环境变量：

- `PUBLIC_BASE_URL`
- `CORS_ORIGIN`
- `OPENAI_BASE_URL`
- `OPENAI_API_KEY`
- `OPENAI_TEXT_MODEL`
- `OPENAI_TTS_BASE_URL`
- `OPENAI_TTS_API_KEY`
- `OPENAI_TTS_MODEL`
- `OPENAI_TTS_VOICE`
- `AVATAR_RENDER_PROVIDER`
- `AVATAR_RENDER_ENDPOINT`
- `AVATAR_RENDER_API_KEY`
- `AVATAR_RENDER_MODEL`
- `STORE_DRIVER=firestore`

建议所有 API Key 用 Secret Manager，不要写进代码仓库。

## 上线验证

打开：

```text
https://your-service.run.app/code.html
```

检查：

```text
https://your-service.run.app/health
https://your-service.run.app/ready
```

`/health` 表示服务活着。

`/ready` 表示文案模型、TTS、对口型模型、公网素材地址、CORS、存储等关键配置是否就绪。

当 `/ready` 没有阻断项后，再把：

```env
REQUIRE_PRODUCTION_READY=true
```

打开。

## Vercel 前端方案

也可以把前端放 Vercel、后端放 Cloud Run，但这需要额外配置：

- Vercel 设置 `VITE_API_BASE_URL=https://your-service.run.app/api`
- Cloud Run 设置 `CORS_ORIGIN=https://your-vercel-domain.vercel.app`
- 后端 `PUBLIC_BASE_URL` 仍然必须是 Cloud Run 的公网 HTTPS 地址

为了尽快正式给团队使用，建议第一版先用 Cloud Run 一体化部署。
