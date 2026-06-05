import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test("production server serves health check and frontend entry", async () => {
  const port = String(18080 + Math.floor(Math.random() * 1000));
  const dataDir = await mkdtemp(join(tmpdir(), "marvis-smoke-"));
  const server = spawn(process.execPath, ["dist/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: port,
      NODE_ENV: "production",
      CORS_ORIGIN: "http://localhost:5173",
      OPENAI_API_KEY: "sk-test-secret-openai",
      OPENAI_TTS_API_KEY: "sk-test-secret-tts",
      OPENAI_TTS_BASE_URL: "https://api.openai.example/v1",
      AVATAR_RENDER_ENDPOINT: "https://avatar.example/generate",
      AVATAR_RENDER_PROVIDER: "sync",
      AVATAR_RENDER_API_KEY: "sk-test-secret-avatar",
      PUBLIC_BASE_URL: "https://marvis.example",
      DATA_DIR: dataDir
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  const stopServer = async () => {
    if (server.exitCode !== null) return;
    server.kill("SIGTERM");
    await Promise.race([
      once(server, "exit"),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
  };

  try {
    await waitForServer(`http://localhost:${port}/health`, server);

    const health = await fetch(`http://localhost:${port}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("content-type"), "application/json; charset=utf-8");
    const healthBody = await health.json() as { ok?: boolean; environment?: string; store_driver?: string };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.environment, "production");
    assert.equal(healthBody.store_driver, "file");

    const ready = await fetch(`http://localhost:${port}/ready`);
    assert.equal(ready.status, 200);
    const readyText = await ready.text();
    assert.doesNotMatch(readyText, /sk-test-secret/u);
    const readyBody = JSON.parse(readyText) as {
      ok?: boolean;
      service?: string;
      readiness?: { ready?: boolean; summary?: { title?: string; warning?: number; fail?: number } };
    };
    assert.equal(readyBody.ok, true);
    assert.equal(readyBody.service, "ai-video-pipeline");
    assert.equal(readyBody.readiness?.ready, false);
    assert.equal(readyBody.readiness?.summary?.title, "可内测，需注意");
    assert.equal(readyBody.readiness?.summary?.warning, 1);
    assert.equal(readyBody.readiness?.summary?.fail, 0);

    const cors = await fetch(`http://localhost:${port}/health`, {
      headers: { origin: "http://localhost:5173" }
    });
    assert.equal(cors.headers.get("access-control-allow-origin"), "http://localhost:5173");

    const capabilities = await fetch(`http://localhost:${port}/api/v1/capabilities`);
    assert.equal(capabilities.status, 200);
    const capabilitiesText = await capabilities.text();
    assert.doesNotMatch(capabilitiesText, /sk-test-secret/u);
    assert.match(capabilitiesText, /"configured":true/u);
    const capabilitiesBody = JSON.parse(capabilitiesText) as {
      data?: { production_readiness?: { checks?: unknown[]; ready?: boolean; summary?: { title?: string; warning?: number } } };
    };
    assert.equal(capabilitiesBody.data?.production_readiness?.ready, false);
    assert.equal(capabilitiesBody.data?.production_readiness?.summary?.title, "可内测，需注意");
    assert.equal(capabilitiesBody.data?.production_readiness?.summary?.warning, 1);
    assert.ok((capabilitiesBody.data?.production_readiness?.checks?.length || 0) >= 6);

    const root = await fetch(`http://localhost:${port}/`);
    assert.equal(root.status, 200);
    assert.match(root.headers.get("content-type") ?? "", /text\/html/u);
    assert.match(await root.text(), /<div id="root"/u);

    const code = await fetch(`http://localhost:${port}/code.html`);
    assert.equal(code.status, 200);
    assert.match(await code.text(), /Marvis Rewriter/u);

    const assetName = await findBuiltCodeAsset();
    const asset = await fetch(`http://localhost:${port}/assets/${assetName}`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type") ?? "", /javascript/u);
  } finally {
    await stopServer();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("production readiness can block startup when explicitly required", async () => {
  const port = String(19080 + Math.floor(Math.random() * 1000));
  const dataDir = await mkdtemp(join(tmpdir(), "marvis-blocked-"));
  const server = spawn(process.execPath, ["dist/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: port,
      NODE_ENV: "production",
      REQUIRE_PRODUCTION_READY: "true",
      OPENAI_API_KEY: "",
      AVATAR_RENDER_ENDPOINT: "",
      PUBLIC_BASE_URL: "http://localhost:8080",
      DATA_DIR: dataDir
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    const [code] = await once(server, "exit") as [number | null];
    assert.notEqual(code, 0);
  } finally {
    if (server.exitCode === null) server.kill("SIGTERM");
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("readiness endpoint returns 503 when required business config is missing", async () => {
  const port = String(20080 + Math.floor(Math.random() * 1000));
  const dataDir = await mkdtemp(join(tmpdir(), "marvis-not-ready-"));
  const server = spawn(process.execPath, ["dist/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: port,
      NODE_ENV: "production",
      REQUIRE_PRODUCTION_READY: "false",
      OPENAI_API_KEY: "",
      OPENAI_TTS_API_KEY: "",
      AVATAR_RENDER_ENDPOINT: "",
      PUBLIC_BASE_URL: "http://localhost:8080",
      DATA_DIR: dataDir
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  const stopServer = async () => {
    if (server.exitCode !== null) return;
    server.kill("SIGTERM");
    await Promise.race([
      once(server, "exit"),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]);
  };

  try {
    await waitForServer(`http://localhost:${port}/health`, server);

    const ready = await fetch(`http://localhost:${port}/ready`);
    assert.equal(ready.status, 503);
    const readyBody = await ready.json() as { ok?: boolean; readiness?: { summary?: { fail?: number } } };
    assert.equal(readyBody.ok, false);
    assert.ok((readyBody.readiness?.summary?.fail || 0) > 0);

    const health = await fetch(`http://localhost:${port}/health`);
    assert.equal(health.status, 200);
  } finally {
    await stopServer();
    await rm(dataDir, { recursive: true, force: true });
  }
});

async function waitForServer(url: string, server: ReturnType<typeof spawn>): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 10_000) {
    assert.equal(server.exitCode, null, "server exited before becoming ready");
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("server did not become ready in time");
}

async function findBuiltCodeAsset(): Promise<string> {
  const files = await readdir(join(process.cwd(), "dist", "public", "assets"));
  const asset = files.find((file) => /^code-.+\.js$/u.test(file));
  if (!asset) throw new Error("built frontend code asset was not found");
  return asset;
}
