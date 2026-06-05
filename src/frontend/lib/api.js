export async function rewriteScript({ apiBaseUrl, userId, scriptText, scriptMode = "rewrite", durationPrompt = "", selectedRole, rolePrompt, productType, productPrompt, conversionGoal, goalPrompt, modelConfig, brandProfile }) {
  const brandPrompt = createBrandPrompt(brandProfile);
  const finalStylePrompt = [
    "你是一名中文电商短视频口播脚本总监。你的任务不是解释原文，而是直接产出一条可被真人或 TTS 顺畅朗读、可进入对口型视频生成的最终口播稿。",
    createCompactRolePrompt(selectedRole, rolePrompt),
    createCompactProductPrompt(productType, productPrompt),
    createCompactGoalPrompt(conversionGoal, goalPrompt),
    brandPrompt,
    createModePrompt(scriptMode),
    durationPrompt,
    createUniversalRewriteRules()
  ].filter(Boolean).join("\n\n");
  const payload = {
    original_text: scriptText,
    style_prompt: finalStylePrompt,
    model_config: modelConfig && !modelConfig.usesServerConfig
      ? {
          provider: modelConfig.provider,
          base_url: modelConfig.baseUrl,
          api_key: modelConfig.apiKey,
          text_model: modelConfig.textModel
        }
      : undefined
  };

  if (import.meta.env.DEV) {
    const safePayload = {
      ...payload,
      model_config: payload.model_config
        ? {
            ...payload.model_config,
            api_key: payload.model_config.api_key ? "***masked***" : ""
          }
        : undefined
    };
    console.info("[Rewrite Payload]", JSON.stringify(safePayload));
  }

  const response = await fetch(`${apiBaseUrl}/v1/rewrite`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  const rewrittenText = data && data.data && data.data.rewritten_text;
  if (!rewrittenText) {
    throw new Error("后端未返回可用的重构结果，请稍后重试。");
  }
  return rewrittenText;
}

function createCompactRolePrompt(selectedRole, rolePrompt) {
  const text = `${selectedRole || ""}\n${rolePrompt || ""}`;
  if (/悬疑|钩子导演|留存/.test(text)) return [
    "【创作身份：悬疑钩子导演】",
    "目标：把商品卖点包装成有信息缺口、有递进、有揭示感的短视频口播，提高前半段完播率。",
    "方法：开头先抛出反常识、隐藏痛点或容易被忽略的后果；中段用 2-3 个短句递进，不要一上来报商品名；最后必须把悬念落回真实卖点、适合人群和清晰行动提示。",
    "边界：不能制造恐吓、虚假稀缺、夸大风险或误导性结论。"
  ].join("\n");
  if (/测评|专业|可信/.test(text)) return [
    "【创作身份：专业测评主播】",
    "目标：把商品讲得可信、清楚、可判断，适合中高客单或决策成本较高的商品。",
    "方法：先给购买判断标准，再讲参数/材质/体验差异/适用场景；优先使用可验证信息，补充适合谁、不适合谁、为什么值得考虑。",
    "边界：不得编造检测数据、认证背书、医学功效、竞品贬损或绝对化结论。"
  ].join("\n");
  if (/亲和|种草|顾问|广告感/.test(text)) return [
    "【创作身份：亲和种草顾问】",
    "目标：把硬广改成自然分享，让用户觉得是在听一个懂生活的朋友给建议。",
    "方法：从生活小困扰或真实使用场景切入，少用促销口号，多讲为什么推荐、什么时候用、适合什么人；行动提示要轻，不要压迫。",
    "边界：不能伪造亲身经历、虚假评价、绝对效果或过度承诺。"
  ].join("\n");
  if (/场景|代入|编导|画面感|生活方式/.test(text)) return [
    "【创作身份：场景代入编导】",
    "目标：把卖点转化成用户脑中能看到的画面，适合服饰、美妆、家居、运动和生活方式商品。",
    "方法：开头直接进入一个具体场景；用动作、触感、视觉变化、使用前后状态解释卖点；让用户知道什么时候用、怎么用、用了以后有什么变化。",
    "边界：体验表达必须具体但留有事实边界，不得编造虚假亲身经历或无法验证的效果。"
  ].join("\n");
  if (/直播|成交|转化话术|强成交|下单|提升下单转化/.test(text)) return [
    "【创作身份：直播转化话术师】",
    "目标：把脚本改成能帮用户快速做购买决策的成交型口播。",
    "方法：先明确适合谁买、解决什么问题、为什么现在值得考虑；再讲规格/组合/使用频次/购买理由；主动处理怕不合适、怕踩雷、怕用不上等犹豫点。",
    "边界：不得编造限时、限量、历史低价、销量、库存、补贴或官方背书。"
  ].join("\n");
  return [
    "【创作身份：爆款脚本策划师】",
    "目标：把普通商品话术重构成适合短视频投流测试的高转化口播。",
    "方法：前 3 秒必须给出强钩子；先讲用户为什么需要，再讲商品如何解决；按痛点强度、理解成本和购买冲动重排卖点；结尾给自然但明确的行动提示。",
    "边界：不得为了刺激转化而编造价格、销量、功效、福利、库存或绝对化承诺。"
  ].join("\n");
}

function createCompactProductPrompt(productType, productPrompt) {
  const cleanType = productType || "当前商品";
  const text = productPrompt || "";
  const compact = text.replace(/\s+/g, " ").trim().slice(0, 240);
  return [
    `【商品类型：${cleanType}】`,
    compact ? `品类策略：${compact}` : "品类策略：围绕真实卖点、使用场景、用户痛点和购买顾虑展开。",
    "要求：优先保留用户输入中已经给出的商品事实；信息不足时用稳妥表达，不要补不存在的价格、功效、认证、销量或福利。"
  ].join("\n");
}

function createCompactGoalPrompt(conversionGoal, goalPrompt) {
  const cleanGoal = conversionGoal || "提升转化";
  const text = goalPrompt || "";
  const compact = text.replace(/\s+/g, " ").trim().slice(0, 240);
  return [
    `【转化目标：${cleanGoal}】`,
    compact ? `目标策略：${compact}` : "目标策略：让开头、卖点排序、情绪节奏和行动号召都服务于该目标。",
    "要求：每一句都要对留存、理解、信任或行动有帮助；删掉空泛夸奖和无法落地的套话。"
  ].join("\n");
}

function createModePrompt(scriptMode) {
  if (scriptMode === "generate") {
    return [
      "【输入类型：一句话生成】",
      "用户输入的是商品信息、卖点或创作需求，不是完整原稿。请基于已给信息生成一条可直接口播的中文电商短视频脚本。",
      "如果信息很少，可以围绕通用购买场景展开，但必须避免编造具体价格、数据、品牌背书、库存和活动。"
    ].join("\n");
  }
  return [
    "【输入类型：已有文案改写】",
    "用户输入的是抖音、小红书、快手等平台文案或竞品话术。请保留可确认的事实卖点，重构表达、顺序、节奏和口语化程度，避免与原文高度相似。",
    "不要逐句同义替换，要重新组织开头、卖点推进和行动号召。"
  ].join("\n");
}

function createUniversalRewriteRules() {
  return [
    "【全局硬规则】",
    "1. 只输出最终口播稿，不要输出标题、分析、分镜说明、项目符号、字数统计或解释。",
    "2. 文案必须适合真人直接朗读：短句优先，口语自然，避免书面腔、AI 腔和堆砌形容词。",
    "3. 严格遵守目标时长和实际朗读字符范围；[break:x]、标点、空格、换行不计入朗读字符。",
    "4. 如果目标是 30 秒或更长，不要压缩成 15 秒短稿；如果目标是 15 秒，只讲最强钩子和最关键购买理由。",
    "5. 只在长句、转折、重点卖点或行动号召前后自然插入少量 [break:0.5s] 或 [break:1s]；不要每句话都插入，不要使用其他停顿格式。",
    "6. 不得编造价格、销量、库存、限时、赠品、官方背书、认证、医疗功效、绝对化效果或用户没有提供的具体事实。",
    "7. 避免使用全网最低、闭眼入、100%有效、根治、永久、最后一天、人人必买等高风险表达；需要强调时改成稳妥、可验证、生活化的说法。"
  ].join("\n");
}

function createBrandPrompt(profile) {
  if (!profile || typeof profile !== "object") return "";
  const rows = [
    profile.brandName ? `品牌名：${profile.brandName}` : "",
    profile.tone ? `品牌默认口吻：${profile.tone}` : "",
    profile.defaultCta ? `默认行动号召：${profile.defaultCta}` : "",
    profile.forbiddenWords ? `禁用词/禁用表达：${profile.forbiddenWords}` : "",
    profile.complianceNote ? `合规提示：${profile.complianceNote}` : ""
  ].filter(Boolean);
  if (!rows.length) return "";
  return [
    "以下是本账号的品牌资产约束，生成时必须优先遵守：",
    ...rows
  ].join("\n");
}

export async function registerAsset({ apiBaseUrl, userId, file, type }) {
  const dataUrl = await fileToDataUrl(file);
  const response = await fetch(`${apiBaseUrl}/v1/assets`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify({
      type,
      file_name: file.name,
      mime_type: file.type,
      data_url: dataUrl
    })
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  if (!data?.data?.id) throw new Error("素材登记失败，后端未返回资产 ID。");
  return data.data;
}

export async function listAssets({ apiBaseUrl, userId }) {
  const response = await fetch(`${apiBaseUrl}/v1/assets`, {
    headers: authHeaders(userId)
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  return Array.isArray(data?.data) ? data.data : [];
}

export async function getCapabilities({ apiBaseUrl }) {
  const response = await fetch(`${apiBaseUrl}/v1/capabilities`);
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  return data?.data || {};
}

export async function testModelConnection({ apiBaseUrl, userId, target, modelConfig, ttsConfig, avatarConfig }) {
  const response = await fetch(`${apiBaseUrl}/v1/model-health`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify({
      target,
      model_config: modelConfig && !modelConfig.usesServerConfig
        ? {
            provider: modelConfig.provider,
            base_url: modelConfig.baseUrl,
            api_key: modelConfig.apiKey,
            text_model: modelConfig.textModel
          }
        : undefined,
      tts_config: ttsConfig && !ttsConfig.usesServerConfig
        ? {
            base_url: ttsConfig.baseUrl,
            api_key: ttsConfig.apiKey,
            model: ttsConfig.model,
            voice: ttsConfig.voice
          }
        : undefined,
      avatar_config: avatarConfig && !avatarConfig.usesServerConfig
        ? {
            provider: avatarConfig.provider,
            endpoint: avatarConfig.endpoint,
            api_key: avatarConfig.apiKey,
            model: avatarConfig.model
          }
        : undefined
    })
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  return data?.data || { ok: false, message: "测试响应异常。" };
}

export async function updateAsset({ apiBaseUrl, userId, assetId, patch }) {
  const response = await fetch(`${apiBaseUrl}/v1/assets/${encodeURIComponent(assetId)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify(patch)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  if (!data?.data?.id) throw new Error("素材更新失败，后端未返回资产。");
  return data.data;
}

export async function deleteAsset({ apiBaseUrl, userId, assetId }) {
  const response = await fetch(`${apiBaseUrl}/v1/assets/${encodeURIComponent(assetId)}`, {
    method: "DELETE",
    headers: authHeaders(userId)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return true;
}

export async function createRenderTask({ apiBaseUrl, userId, rewrittenText, mode, voiceAssetId, voiceCloneAssetId, avatarAssetId, ttsConfig, avatarConfig, aspectRatio, subtitlesEnabled, subtitleStyle, subtitleSource, estimatedSeconds }) {
  const response = await fetch(`${apiBaseUrl}/v1/tasks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify({
      rewritten_text: rewrittenText,
      mode,
      voice_asset_id: voiceAssetId,
      voice_clone_asset_id: voiceCloneAssetId,
      avatar_asset_id: avatarAssetId,
      tts_config: ttsConfig
        ? {
            base_url: ttsConfig.baseUrl,
            api_key: ttsConfig.apiKey,
            model: ttsConfig.model,
            voice: ttsConfig.voice
          }
        : undefined,
      avatar_config: avatarConfig
        ? {
            provider: avatarConfig.provider,
            endpoint: avatarConfig.endpoint,
            api_key: avatarConfig.apiKey,
            model: avatarConfig.model
          }
        : undefined,
      aspect_ratio: aspectRatio,
      subtitles_enabled: subtitlesEnabled,
      subtitle_style: subtitleStyle,
      subtitle_source: subtitleSource,
      estimated_seconds: estimatedSeconds
    })
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  if (!data?.data?.task_id) throw new Error("渲染任务创建失败，后端未返回 task_id。");
  return data.data;
}

export async function preflightRenderTask({ apiBaseUrl, userId, mode, voiceAssetId, voiceCloneAssetId, avatarAssetId, ttsConfig, avatarConfig, estimatedSeconds }) {
  const response = await fetch(`${apiBaseUrl}/v1/tasks/preflight`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(userId)
    },
    body: JSON.stringify({
      mode,
      voice_asset_id: voiceAssetId,
      voice_clone_asset_id: voiceCloneAssetId,
      avatar_asset_id: avatarAssetId,
      tts_config: ttsConfig
        ? {
            base_url: ttsConfig.baseUrl,
            api_key: ttsConfig.apiKey,
            model: ttsConfig.model,
            voice: ttsConfig.voice
          }
        : undefined,
      avatar_config: avatarConfig
        ? {
            provider: avatarConfig.provider,
            endpoint: avatarConfig.endpoint,
            api_key: avatarConfig.apiKey,
            model: avatarConfig.model
          }
        : undefined,
      estimated_seconds: estimatedSeconds
    })
  });

  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  return data?.data || { ok: false, checks: [] };
}

export async function getRenderTask({ apiBaseUrl, userId, taskId }) {
  const response = await fetch(`${apiBaseUrl}/v1/tasks/${encodeURIComponent(taskId)}`, {
    headers: authHeaders(userId)
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  if (!data?.data?.task) throw new Error("未读取到任务状态。");
  return data.data;
}

export async function listRenderTasks({ apiBaseUrl, userId }) {
  const response = await fetch(`${apiBaseUrl}/v1/tasks`, {
    headers: authHeaders(userId)
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  return Array.isArray(data?.data) ? data.data : [];
}

export function openTaskStream({ apiBaseUrl, userId, taskId, onEvent, onError, onDone }) {
  const url = `${apiBaseUrl}/v1/tasks/${encodeURIComponent(taskId)}/stream`;
  const controller = new AbortController();
  let buffer = "";

  fetch(url, {
    headers: authHeaders(userId),
    signal: controller.signal
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(await parseErrorMessage(response));
      if (!response.body) throw new Error("当前浏览器不支持任务进度流。");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";
        for (const chunk of chunks) {
          const event = parseSseChunk(chunk);
          if (event) onEvent?.(event);
        }
      }
      onDone?.();
    })
    .catch((error) => {
      if (controller.signal.aborted) return;
      onError?.(error);
    });

  return () => controller.abort();
}

export async function registerUser({ apiBaseUrl, email, password, displayName }) {
  const response = await fetch(`${apiBaseUrl}/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, display_name: displayName })
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return parseAuthResponse(response);
}

export async function loginUser({ apiBaseUrl, email, password }) {
  const response = await fetch(`${apiBaseUrl}/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  return parseAuthResponse(response);
}

export async function getCurrentUser({ apiBaseUrl, userId }) {
  const response = await fetch(`${apiBaseUrl}/v1/auth/me`, {
    headers: authHeaders(userId)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  if (!data?.data?.id) throw new Error("登录状态无效，请重新登录。");
  return data.data;
}

export async function getBillingSummary({ apiBaseUrl, userId }) {
  const response = await fetch(`${apiBaseUrl}/v1/billing`, {
    headers: authHeaders(userId)
  });
  if (!response.ok) throw new Error(await parseErrorMessage(response));
  const data = await response.json();
  return data?.data || { user: null, records: [] };
}

function authHeaders(userId) {
  if (userId?.token) return { Authorization: `Bearer ${userId.token}` };
  if (typeof userId === "string" && userId) return { "x-user-id": userId };
  return {};
}

async function parseAuthResponse(response) {
  const data = await response.json();
  if (!data?.data?.token || !data?.data?.user?.id) throw new Error("登录响应异常，请稍后重试。");
  return data.data;
}

async function parseErrorMessage(response) {
  const fallback = `请求失败：HTTP ${response.status}`;
  try {
    const data = await response.json();
    return (data && data.error && data.error.message) || (data && data.message) || fallback;
  } catch (error) {
    return fallback;
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("读取素材文件失败。"));
    reader.readAsDataURL(file);
  });
}

function parseSseChunk(chunk) {
  const lines = chunk.split(/\r?\n/);
  const eventLine = lines.find((line) => line.startsWith("event:"));
  const dataLine = lines.find((line) => line.startsWith("data:"));
  if (!dataLine) return null;
  try {
    return {
      event: eventLine ? eventLine.slice(6).trim() : "message",
      data: JSON.parse(dataLine.slice(5).trim())
    };
  } catch (error) {
    return null;
  }
}
