import { createServer } from "node:http";
import { loadConfig } from "./config.js";
import { handleHttpError } from "./http.js";
import { OpenAiProvider } from "./providers/aiProvider.js";
import { DefaultMediaProvider } from "./providers/mediaProvider.js";
import { DefaultRenderProvider } from "./providers/renderProvider.js";
import { createRouter } from "./routes.js";
import { BillingService } from "./services/billingService.js";
import { TaskEventBus } from "./services/eventBus.js";
import { ParserService } from "./services/parserService.js";
import { RewriteService } from "./services/rewriteService.js";
import { TaskService } from "./services/taskService.js";
import { UserService } from "./services/userService.js";
import { ModelHealthService } from "./services/modelHealthService.js";
import { assertProductionReady } from "./services/productionReadiness.js";
import { createStore } from "./store/index.js";

const config = loadConfig();
assertProductionReady(config);
const store = createStore(config);
const eventBus = new TaskEventBus();
const billingService = new BillingService(store);
const mediaProvider = new DefaultMediaProvider(config);
const taskService = new TaskService(
  store,
  billingService,
  new DefaultRenderProvider(config),
  mediaProvider,
  eventBus,
  config
);

const router = createRouter({
  config,
  store,
  eventBus,
  userService: new UserService(store, config),
  parserService: new ParserService(store, mediaProvider),
  rewriteService: new RewriteService(new OpenAiProvider(config)),
  modelHealthService: new ModelHealthService(config),
  taskService
});

const server = createServer((req, res) => {
  void router.handle(req, res).catch((error) => handleHttpError(res, error, config));
});

server.headersTimeout = Math.max(60000, config.requestTimeoutMs + 5000);
server.requestTimeout = Math.max(60000, config.requestTimeoutMs + 5000);

server.listen(config.port, () => {
  console.log(`AI video pipeline listening on :${config.port}`);
  console.log(`Runtime: ${config.nodeEnv}; store=${config.storeDriver}; publicBaseUrl=${config.publicBaseUrl}`);
  console.log(`Models: text=${configured(config.openAiApiKey)}; tts=${configured(config.openAiTtsApiKey && config.openAiTtsBaseUrl)}; avatar=${configured(config.avatarRenderEndpoint && (config.avatarRenderProvider !== "sync" || config.avatarRenderApiKey))}`);
  void resumeUnfinishedTasks();
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});

async function resumeUnfinishedTasks(): Promise<void> {
  const tasks = await store.listTasks().catch((error) => {
    console.error("Failed to scan unfinished tasks", error);
    return [];
  });
  for (const task of tasks) {
    if (task.state !== "completed_url" && task.state !== "failed") {
      taskService.start(task.id);
    }
  }
}

function configured(value: unknown): "configured" | "missing" {
  return value ? "configured" : "missing";
}
