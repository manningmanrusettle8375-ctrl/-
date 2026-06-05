# AI Video Pipeline Backend

基于 `ARCHITECTURE.md` 约束实现的 TypeScript 后端服务，覆盖解析缓存、AI 洗稿、TTS/视频异步任务、SSE 状态流和扣费冻结/结算生命周期。

## 快速启动

```bash
npm install
npm run dev
```

默认监听 `http://localhost:8080`，健康检查：

```bash
curl http://localhost:8080/health
```

业务就绪检查：

```bash
curl http://localhost:8080/ready
```

`/health` 只表示进程正在运行；`/ready` 会检查文案模型、公网素材地址、TTS、对口型模型、存储和 CORS 等上线关键项。存在阻断失败项时会返回 `503`，适合作为部署前检查或 Cloud Run 启动后验证。

前端开发环境：

```bash
npm run dev:frontend
```

生产构建后，后端会直接托管前端页面：

```bash
npm run build
npm run build:frontend
npm start
```

打开：

- `http://localhost:8080/`
- `http://localhost:8080/code.html`

## 核心路由

- `GET /health`
- `GET /ready`
- `POST /api/v1/parse`
- `POST /api/v1/rewrite`
- `POST /api/v1/tasks`
- `GET /api/v1/tasks/:id/stream`

所有写接口默认读取 `x-user-id` 请求头。开发模式下第一次访问会自动创建测试用户并赠送 `DEV_INITIAL_CREDITS` 点数。

## 关键环境变量

- `PORT`：默认 `8080`
- `NODE_ENV`：生产环境建议设置为 `production`
- `REQUIRE_PRODUCTION_READY`：默认 `false`。设为 `true` 后，生产环境缺少关键配置会阻止服务启动，适合正式上线前使用。
- `STORE_DRIVER`：`file` 或 `firestore`，默认 `file`
- `DATA_DIR`：文件存储目录，默认 `./data`
- `CORS_ORIGIN`：允许访问 API 的前端来源。开发可用 `*`，生产建议填部署域名，例如 `https://your-service.run.app`
- `OPENAI_API_KEY`：用于 Moderation / Rewrite / TTS / ASR 的 OpenAI Key
- `OPENAI_BASE_URL`：文案模型 OpenAI Compatible Base URL，例如 DeepSeek 可填 `https://api.deepseek.com`
- `OPENAI_TEXT_MODEL`：默认 `gpt-4.1-mini`
- `OPENAI_TTS_BASE_URL`：系统 TTS 专用 Base URL。文案模型使用 DeepSeek 时，需要单独配置支持 `/audio/speech` 的 TTS 服务。
- `OPENAI_TTS_API_KEY`：系统 TTS 专用 API Key。不配置时，视频生成必须选择已上传的音频素材。
- `OPENAI_TTS_MODEL`：默认 `gpt-4o-mini-tts`
- `OPENAI_TTS_VOICE`：默认 `alloy`
- `SYSTEM_TTS_ENABLED`：是否启用系统 TTS，默认会在检测到可用 TTS Base URL 与 Key 时开启。
- `MEDIA_RESOLVER_ENDPOINT`：去水印/媒体解析服务
- `AVATAR_RENDER_PROVIDER`：数字人渲染服务提供商，使用 Sync 时填 `sync`
- `AVATAR_RENDER_ENDPOINT`：数字人渲染服务。Sync 使用 `https://api.sync.so/v2/generate`
- `AVATAR_RENDER_API_KEY`：数字人渲染服务 API Key
- `AVATAR_RENDER_MODEL`：Sync 模型名，默认 `lipsync-2`
- `PUBLIC_BASE_URL`：后端静态素材公网地址。接 Sync 时必须是公网可访问 HTTPS，不能是 `localhost`
- `CDN_BASE_URL`：无外部渲染服务时返回的模拟 CDN 地址前缀

上线前建议打开账号管理页里的“生产部署检查”，确认：

- `PUBLIC_BASE_URL` 是公网 HTTPS
- 文案模型已配置
- TTS 已配置，或用户会上传现成音频
- 视频生成/对口型模型已配置
- 生产环境不要继续依赖本地临时文件存储
- CORS 已限制到正式域名

## Sync 对口型接入

本地开发时，Sync 云端无法访问 `http://localhost:8080/static/...`。需要先把后端暴露成公网 HTTPS：

```bash
cloudflared tunnel --url http://localhost:8080
```

或使用 ngrok：

```bash
ngrok http 8080
```

拿到公网地址后，在 `.env` 中配置：

```env
PUBLIC_BASE_URL=https://your-tunnel.example
AVATAR_RENDER_PROVIDER=sync
AVATAR_RENDER_ENDPOINT=https://api.sync.so/v2/generate
AVATAR_RENDER_API_KEY=你的 Sync API Key
AVATAR_RENDER_MODEL=lipsync-2
```

修改 `.env` 后需要重启后端：

```bash
npm run dev
```

## Cloud Run

```bash
docker build -t ai-video-pipeline .
docker run -p 8080:8080 --env-file .env ai-video-pipeline
```

生产环境建议设置：

```env
NODE_ENV=production
STORE_DRIVER=firestore
PUBLIC_BASE_URL=https://your-service.run.app
CORS_ORIGIN=https://your-service.run.app
REQUIRE_PRODUCTION_READY=true
```

并为 Cloud Run 服务账号授予 Firestore 读写权限。若继续使用 `STORE_DRIVER=file`，Cloud Run 实例重建后账号、历史任务和上传素材记录都有丢失风险。

如果只是跑 demo 或内测，可以先不启用 `REQUIRE_PRODUCTION_READY`。服务会继续启动，但会在日志和账号管理页里提示缺失项。
