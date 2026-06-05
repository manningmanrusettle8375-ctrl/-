export function resolveTaskDiagnosis(taskOrError) {
  if (taskOrError?.error_diagnosis) return normalizeDiagnosis(taskOrError.error_diagnosis);
  if (taskOrError?.diagnosis) return normalizeDiagnosis(taskOrError.diagnosis);
  const message = typeof taskOrError === "string" ? taskOrError : taskOrError?.error || taskOrError?.error_log || "";
  return diagnoseErrorMessage(message);
}

export function modelConsoleTabForDiagnosis(diagnosis) {
  const code = diagnosis?.code || "";
  const title = diagnosis?.title || "";
  if (/tts|配音|音频/i.test(`${code} ${title}`)) return "tts";
  if (/avatar|sync|render|对口型|视频生成/i.test(`${code} ${title}`)) return "avatar";
  return "text";
}

function normalizeDiagnosis(diagnosis) {
  return {
    code: diagnosis.code || "unknown_failure",
    title: diagnosis.title || "任务失败，需要排查",
    message: diagnosis.message || "请检查模型配置、素材状态和公网访问。",
    reason: diagnosis.reason || "",
    fix_steps: Array.isArray(diagnosis.fix_steps) ? diagnosis.fix_steps.filter(Boolean) : [],
    action_label: diagnosis.action_label || "查看错误详情",
    action_target: diagnosis.action_target || "history",
    severity: diagnosis.severity === "warning" ? "warning" : "error"
  };
}

function diagnoseErrorMessage(errorLog) {
  const text = String(errorLog || "");
  if (/sync_duration_limit|Audio exceeds duration limit|duration limit of 20 seconds|20 seconds|20 秒以内/i.test(text)) {
    return {
      code: "sync_duration_limit",
      title: "对口型音频超过当前套餐限制",
      message: "当前 Sync 对口型套餐只支持 20 秒以内的音频。你的脚本或上传音频太长，所以平台拒绝生成。",
      reason: "这不是素材丢失，也不是系统卡住；是服务商套餐限制。今天跑 demo 建议把口播控制在 15-18 秒。",
      fix_steps: ["把口播时长切到 15 秒，重新生成一版短稿。", "如果用了上传音频，请换成 20 秒以内的音频。", "以后正式上线时，接入支持 30 秒以上的对口型服务商。"],
      action_label: "去缩短脚本",
      action_target: "rewrite",
      severity: "warning"
    };
  }
  if (/localhost|127\.0\.0\.1|PUBLIC_BASE_URL|ngrok|cloudflared|公网/i.test(text)) {
    return {
      code: "asset_public_url_required",
      title: "公网素材地址不可用",
      message: "对口型平台在云端运行，现在访问不到本机暴露出去的音频或视频地址。",
      reason: "Sync 需要直接下载音频和视频。当前 PUBLIC_BASE_URL 对应的 cloudflared/ngrok 地址失效、过期或无法解析，所以平台无法读取音频元数据。",
      fix_steps: ["重启 cloudflared 或 ngrok，拿到新的 HTTPS 公网地址。", "把 PUBLIC_BASE_URL 改成这个公网地址并重启后端。", "回到生成页重新提交任务；素材不需要重新上传，系统会用新公网地址映射旧素材。"],
      action_label: "检查公网地址",
      action_target: "account",
      severity: "error"
    };
  }
  if (/used all .*free generations|free generations|upgrade to a paid plan|billing\/subscription|statusCode["']?:402|402\b|quota|额度不足|余额不足/i.test(text)) {
    return {
      code: "provider_quota_exhausted",
      title: "对口型平台额度用完",
      message: "Sync 已拒绝本次生成，因为当前账号的免费次数或套餐额度不够。",
      reason: "这不是素材或代码问题。服务商返回了额度/付费限制，需要换可用账号、升级套餐，或接入别的对口型服务。",
      fix_steps: ["检查 Sync 后台的剩余次数和套餐状态。", "换一个还有额度的 Sync API Key 后，在模型控制台保存并测试。", "如果今天只看流程，可以先用“现有视频配音”模式生成无对口型版本。"],
      action_label: "检查模型密钥",
      action_target: "model_console",
      severity: "error"
    };
  }
  if (/TTS|OPENAI_TTS|配音|音频|默认口播/i.test(text)) {
    return {
      code: "tts_config_unavailable",
      title: "默认配音没有配置好",
      message: "做视频一定需要音频。系统本来会自动按文案合成口播，但当前默认配音模型不可用。",
      reason: "通常是 OPENAI_TTS_BASE_URL、OPENAI_TTS_API_KEY、OPENAI_TTS_MODEL 或音色没有配置完整；也可能是把 DeepSeek 文案模型误当成了 TTS。",
      fix_steps: ["在模型控制台打开配音/TTS 配置。", "填写支持音频生成的 TTS 服务，不要使用 DeepSeek 文案接口作为 TTS。", "保存并测试连接，或临时选择一段已上传音频替代默认配音。"],
      action_label: "配置默认配音",
      action_target: "model_console",
      severity: "error"
    };
  }
  if (/Unable to retrieve audio metadata|audio metadata|audio is not corrupt|Unprocessable Entity/i.test(text)) {
    return {
      code: "audio_metadata_unreadable",
      title: "音频文件无法被平台读取",
      message: "口播音频已经生成，但第三方平台读取音频元数据失败。",
      reason: "常见原因是平台无法下载音频、音频格式/编码不被支持，或平台对生成音频的封装信息要求更严格。",
      fix_steps: ["先试听音频链接，确认浏览器能播放。", "如果使用对口型模式，换成上传的 mp3/wav 音频再试。", "如果不需要对口型，改用现有视频配音模式，本地合成不需要第三方读取音频。"],
      action_label: "更换生成模式",
      action_target: "rewrite",
      severity: "error"
    };
  }
  if (/AVATAR_RENDER|对口型模型|视频生成配置|sync_api_key_missing|sync_endpoint_missing|vidu_api_key_missing|vidu_endpoint_missing|avatar_renderer_unconfigured/i.test(text)) {
    return {
      code: "avatar_renderer_unconfigured",
      title: "对口型模型未配置",
      message: "数字人口播需要把音频和人物视频交给对口型平台处理，但当前没有可用的视频生成配置。",
      reason: "常见原因是 Sync API Key、Endpoint 或模型名为空，或者服务端 AVATAR_RENDER_* 环境变量没有配置。",
      fix_steps: ["打开模型控制台的视频生成配置。", "选择 Sync，并填写 Endpoint、API Key 和模型名。", "先点测试连接，通过后再回到这条任务重试。"],
      action_label: "配置视频生成模型",
      action_target: "model_console",
      severity: "error"
    };
  }
  if (/401\b|403\b|API Key|api_key|unauthorized|forbidden|鉴权/i.test(text)) {
    return {
      code: "model_auth_failed",
      title: "模型鉴权失败",
      message: "服务商拒绝了本次请求，说明密钥、额度或模型权限有问题。",
      reason: "API Key 可能填错、过期、余额不足，或者当前账号没有开通 TTS/Sync 这类模型权限。",
      fix_steps: ["重新复制服务商后台的 API Key，确认没有多余空格。", "检查服务商账号余额和模型权限。", "在模型控制台测试对应的 TTS 或视频生成连接。"],
      action_label: "检查模型密钥",
      action_target: "model_console",
      severity: "error"
    };
  }
  if (/timeout|timed out|504|超时/i.test(text)) {
    return {
      code: "provider_timeout",
      title: "平台响应超时",
      message: "第三方平台或网络在限定时间内没有返回结果。",
      reason: "可能是服务商排队、网络波动、素材下载慢，或者视频太长导致对口型处理超过了当前等待时间。",
      fix_steps: ["先直接重试一次。", "如果连续失败，换 15-20 秒以内的短视频素材。", "检查服务商状态页或稍后再试。"],
      action_label: "重试生成",
      action_target: "rewrite",
      severity: "warning"
    };
  }
  if (/asset|素材|avatar_required|unverified|not_found|type_mismatch/i.test(text)) {
    return {
      code: "asset_state_invalid",
      title: "素材状态异常",
      message: "这条任务选中的音频或视频素材当前不可用。",
      reason: "可能是素材被删除、类型选错、上传失败，或者还没有进入 Ready 状态。",
      fix_steps: ["进入素材库，确认视频素材和音频素材都显示为可用。", "如果素材显示失败，删除后重新上传。", "回到历史任务点击“修复后重试”。"],
      action_label: "查看素材库",
      action_target: "assets",
      severity: "error"
    };
  }
  if (/generation_failed|vidu_generation_failed|rejected|cancelled|canceled|unsupported|format|too short|too long|生成失败/i.test(text)) {
    return {
      code: "provider_generation_failed",
      title: "服务商生成失败",
      message: "对口型平台已经接收任务，但最终判定这组素材无法生成。",
      reason: "常见原因是人物视频不够正脸、嘴部被遮挡、视频太短或太长、音频和视频时长差距太大，或者素材格式不被支持。",
      fix_steps: ["换一段 15-20 秒、正脸清晰、嘴部无遮挡的人物视频。", "保持音频时长和视频时长接近。", "优先使用 mp4 视频和 mp3/wav 音频重新生成。"],
      action_label: "更换素材",
      action_target: "assets",
      severity: "error"
    };
  }
  return {
    code: "unknown_failure",
    title: "任务失败，需要排查",
    message: "系统没有识别出明确原因，但可以按最常见链路逐项排查。",
    reason: "未知错误通常出现在第三方平台返回了非标准错误、网络中断，或素材/模型配置同时存在多个问题。",
    fix_steps: ["先检查模型控制台：默认配音和视频生成都能测试通过。", "再检查素材库：视频和音频素材都是 Ready，并且链接可公网访问。", "如果仍失败，把原始错误展开后定位具体服务商返回内容。"],
    action_label: "查看错误详情",
    action_target: "history",
    severity: "error"
  };
}
