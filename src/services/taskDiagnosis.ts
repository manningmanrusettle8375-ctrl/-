import type { TaskFailureDiagnosis } from "../domain.js";

interface DiagnosisRule {
  code: string;
  patterns: RegExp[];
  title: string;
  message: string;
  reason: string;
  fix_steps: string[];
  action_label: string;
  action_target: TaskFailureDiagnosis["action_target"];
  severity?: TaskFailureDiagnosis["severity"];
}

const rules: DiagnosisRule[] = [
  {
    code: "aliyun_tts_voice_config_invalid",
    patterns: [/Aliyun voice design failed/i, /aliyun_voice_design/i, /InvalidParameter/i, /url error/i, /error-url/i, /qwen-voice-design/i],
    title: "阿里配音音色配置有问题",
    message: "任务卡在“合成口播音频”，不是视频素材的问题。阿里百炼返回参数错误，通常是音色 ID 或声音描述没有按它的 TTS 接口格式提交。",
    reason: "阿里 TTS 如果填写的是自然语言声音描述，需要先走声音设计接口生成 voice ID；如果填写的是现成音色 ID，则要确认这个音色属于当前 TTS 模型。",
    fix_steps: ["在模型控制台打开“系统配音”。", "如果已经有阿里返回的 voice ID，直接填 voice ID；如果填自然语言描述，保存后重新生成。", "确认 TTS Base URL 是 https://dashscope.aliyuncs.com，模型名是 qwen3-tts-vd-2026-01-26。"],
    action_label: "检查系统配音",
    action_target: "model_console"
  },
  {
    code: "sync_duration_limit",
    patterns: [/sync_duration_limit/i, /Audio exceeds duration limit/i, /duration limit of 20 seconds/i, /20 seconds/i, /20 秒以内/i],
    title: "对口型音频超过当前套餐限制",
    message: "当前 Sync 对口型套餐只支持 20 秒以内的音频。你的脚本或上传音频太长，所以平台拒绝生成。",
    reason: "这不是素材丢失，也不是系统卡住；是服务商套餐限制。今天跑 demo 建议把口播控制在 15-18 秒。",
    fix_steps: ["把口播时长切到 15 秒，重新生成一版短稿。", "如果用了上传音频，请换成 20 秒以内的音频。", "以后正式上线时，接入支持 30 秒以上的对口型服务商。"],
    action_label: "去缩短脚本",
    action_target: "rewrite",
    severity: "warning"
  },
  {
    code: "asset_public_url_required",
    patterns: [/public_url_required/i, /public_url_unreachable/i, /localhost/i, /127\.0\.0\.1/i, /PUBLIC_BASE_URL/i, /ngrok/i, /cloudflared/i, /公网/i, /ENOTFOUND/i, /Could not resolve host/i],
    title: "公网素材地址不可用",
    message: "对口型平台在云端运行，现在访问不到本机暴露出去的音频或视频地址。",
    reason: "Sync 需要直接下载音频和视频。当前 PUBLIC_BASE_URL 对应的 cloudflared/ngrok 地址失效、过期或无法解析，所以平台无法读取音频元数据。",
    fix_steps: ["重启 cloudflared 或 ngrok，拿到新的 HTTPS 公网地址。", "把 PUBLIC_BASE_URL 改成这个公网地址并重启后端。", "回到生成页重新提交任务；素材不需要重新上传，系统会用新公网地址映射旧素材。"],
    action_label: "去素材库重新上传",
    action_target: "assets"
  },
  {
    code: "provider_quota_exhausted",
    patterns: [/used all .*free generations/i, /free generations/i, /upgrade to a paid plan/i, /billing\/subscription/i, /statusCode["']?:402/i, /402\b/i, /quota/i, /余额不足/i, /额度不足/i],
    title: "对口型平台额度用完",
    message: "Sync 已拒绝本次生成，因为当前账号的免费次数或套餐额度不够。",
    reason: "这不是素材或代码问题。服务商返回了额度/付费限制，需要换可用账号、升级套餐，或接入别的对口型服务。",
    fix_steps: ["检查 Sync 后台的剩余次数和套餐状态。", "换一个还有额度的 Sync API Key 后，在模型控制台保存并测试。", "如果今天只看流程，可以先用“现有视频配音”模式生成无对口型版本。"],
    action_label: "检查模型密钥",
    action_target: "model_console"
  },
  {
    code: "tts_config_unavailable",
    patterns: [/system_tts_disabled/i, /tts_config_missing/i, /invalid_tts_config/i, /OPENAI_TTS/i, /TTS/i, /配音配置/i, /系统 TTS/i, /默认口播/i],
    title: "默认配音没有配置好",
    message: "做视频一定需要音频。系统本来会自动按文案合成口播，但当前默认配音模型不可用。",
    reason: "通常是 OPENAI_TTS_BASE_URL、OPENAI_TTS_API_KEY、OPENAI_TTS_MODEL 或音色没有配置完整；也可能是把 DeepSeek 文案模型误当成了 TTS。",
    fix_steps: ["在模型控制台打开“配音/TTS”配置。", "填写支持音频生成的 TTS 服务，不要使用 DeepSeek 文案接口作为 TTS。", "保存并测试连接，或临时选择一段已上传音频替代默认配音。"],
    action_label: "配置默认配音",
    action_target: "model_console"
  },
  {
    code: "audio_metadata_unreadable",
    patterns: [/Unable to retrieve audio metadata/i, /audio metadata/i, /audio is not corrupt/i, /Unprocessable Entity/i],
    title: "音频文件无法被平台读取",
    message: "口播音频已经生成，但第三方平台读取音频元数据失败。",
    reason: "常见原因是平台无法下载音频、音频格式/编码不被支持，或平台对生成音频的封装信息要求更严格。",
    fix_steps: ["先试听音频链接，确认浏览器能播放。", "如果使用对口型模式，换成上传的 mp3/wav 音频再试。", "如果不需要对口型，改用“现有视频配音”模式，本地合成不需要第三方读取音频。"],
    action_label: "更换生成模式",
    action_target: "rewrite"
  },
  {
    code: "avatar_renderer_unconfigured",
    patterns: [/avatar_renderer_unconfigured/i, /invalid_avatar_config/i, /sync_api_key_missing/i, /sync_endpoint_missing/i, /aliyun_s2v_api_key_missing/i, /aliyun_s2v_endpoint_missing/i, /AVATAR_RENDER/i, /对口型模型/i, /视频生成配置/i],
    title: "对口型模型未配置",
    message: "数字人口播需要把音频和人物视频交给对口型平台处理，但当前没有可用的视频生成配置。",
    reason: "常见原因是 Sync API Key、Endpoint 或模型名为空，或者服务端 AVATAR_RENDER_* 环境变量没有配置。",
    fix_steps: ["打开模型控制台的视频生成配置。", "选择 Sync，并填写 Endpoint、API Key 和模型名。", "先点测试连接，通过后再回到这条任务重试。"],
    action_label: "配置视频生成模型",
    action_target: "model_console"
  },
  {
    code: "model_auth_failed",
    patterns: [/avatar_auth_failed/i, /401\b/i, /403\b/i, /unauthorized/i, /forbidden/i, /invalid api key/i, /API Key/i, /api_key/i, /鉴权/i],
    title: "模型鉴权失败",
    message: "服务商拒绝了本次请求，说明密钥、额度或模型权限有问题。",
    reason: "API Key 可能填错、过期、余额不足，或者当前账号没有开通 TTS/Sync 这类模型权限。",
    fix_steps: ["重新复制服务商后台的 API Key，确认没有多余空格。", "检查服务商账号余额和模型权限。", "在模型控制台测试对应的 TTS 或视频生成连接。"],
    action_label: "检查模型密钥",
    action_target: "model_console"
  },
  {
    code: "provider_timeout",
    patterns: [/timeout/i, /timed out/i, /ETIMEDOUT/i, /ECONNRESET/i, /ECONNREFUSED/i, /ENOTFOUND/i, /504\b/i, /502\b/i, /503\b/i, /超时/i, /响应超时/i],
    title: "平台响应超时",
    message: "第三方平台或网络在限定时间内没有返回结果。",
    reason: "可能是服务商排队、网络波动、素材下载慢，或者视频太长导致对口型处理超过了当前等待时间。",
    fix_steps: ["先直接重试一次。", "如果连续失败，换 15-20 秒以内的短视频素材。", "检查服务商状态页或稍后再试。"],
    action_label: "重试生成",
    action_target: "rewrite",
    severity: "warning"
  },
  {
    code: "asset_state_invalid",
    patterns: [/asset_unverified/i, /asset_not_found/i, /asset_type_mismatch/i, /avatar_required/i, /voice_asset_unverified/i, /avatar_unverified/i, /数字资产/i, /视频分身资产/i, /素材状态/i],
    title: "素材状态异常",
    message: "这条任务选中的音频或视频素材当前不可用。",
    reason: "可能是素材被删除、类型选错、上传失败，或者还没有进入 Ready 状态。",
    fix_steps: ["进入素材库，确认视频素材和音频素材都显示为可用。", "如果素材显示失败，删除后重新上传。", "回到历史任务点击“修复后重试”。"],
    action_label: "查看素材库",
    action_target: "assets"
  },
  {
    code: "insufficient_credits",
    patterns: [/insufficient/i, /credits/i, /算力点数/i, /余额/i],
    title: "算力点数不足",
    message: "当前账户可用点数不够冻结本次视频生成费用。",
    reason: "数字人口播会按预计时长预冻结算力点数，余额不足时任务不会继续消耗模型。",
    fix_steps: ["缩短口播时长，优先测试 15 秒脚本。", "先用无脸模式验证文案，再生成数字人口播。", "到账户页查看额度。"],
    action_label: "查看账户",
    action_target: "account",
    severity: "warning"
  },
  {
    code: "tts_generation_failed",
    patterns: [/tts_failed/i, /audio\/speech/i, /audio speech/i, /音频为空/i, /TTS 合成失败/i],
    title: "默认配音生成失败",
    message: "系统已经尝试按文案合成口播音频，但 TTS 服务没有成功返回音频。",
    reason: "常见原因是 TTS 模型名或音色不支持、Base URL 不兼容、账号权限不足，或者文案里包含服务商不支持的格式。",
    fix_steps: ["在模型控制台测试 TTS 连接。", "确认 TTS 模型和音色来自同一家服务商。", "如果急着出片，可以先选择一段上传音频替代默认配音。"],
    action_label: "检查默认配音",
    action_target: "model_console"
  },
  {
    code: "sync_invalid_response",
    patterns: [/sync_invalid_create_response/i, /vidu_invalid_create_response/i, /vidu_invalid_status_response/i, /aliyun_s2v_invalid_create_response/i, /avatar_renderer_invalid_response/i, /未返回任务 ID/i, /未返回视频 URL/i, /没有返回可下载的视频 URL/i],
    title: "视频平台返回异常",
    message: "对口型平台有响应，但返回内容不像一个有效的视频生成任务。",
    reason: "通常是 Endpoint 填错、模型名不匹配，或者当前接口版本和系统期望的 Sync 接口不一致。",
    fix_steps: ["确认 Endpoint 是创建对口型任务的接口地址。", "检查模型名是否为当前账号可用模型。", "在模型控制台重新测试视频生成配置。"],
    action_label: "检查视频接口",
    action_target: "model_console"
  },
  {
    code: "provider_generation_failed",
    patterns: [/generation_failed/i, /aliyun_s2v_generation_failed/i, /render failed/i, /任务失败/i, /生成失败/i, /rejected/i, /cancelled/i, /canceled/i, /unsupported/i, /format/i, /too short/i, /too long/i],
    title: "服务商生成失败",
    message: "对口型平台已经接收任务，但最终判定这组素材无法生成。",
    reason: "常见原因是人物视频不够正脸、嘴部被遮挡、视频太短或太长、音频和视频时长差距太大，或者素材格式不被支持。",
    fix_steps: ["换一段 15-20 秒、正脸清晰、嘴部无遮挡的人物视频。", "保持音频时长和视频时长接近。", "优先使用 mp4 视频和 mp3/wav 音频重新生成。"],
    action_label: "更换素材",
    action_target: "assets"
  }
];

export function diagnoseTaskFailure(errorMessage: string): TaskFailureDiagnosis {
  const normalized = String(errorMessage || "").trim();
  const matched = rules.find((rule) => rule.patterns.some((pattern) => pattern.test(normalized)));
  if (matched) {
    return {
      code: matched.code,
      title: matched.title,
      message: matched.message,
      reason: matched.reason,
      fix_steps: matched.fix_steps,
      action_label: matched.action_label,
      action_target: matched.action_target,
      severity: matched.severity || "error"
    };
  }

  return {
    code: "unknown_failure",
    title: "任务失败，需要人工排查",
    message: "系统没有识别出明确原因，但可以按最常见链路逐项排查。",
    reason: "未知错误通常出现在第三方平台返回了非标准错误、网络中断，或素材/模型配置同时存在多个问题。",
    fix_steps: ["先检查模型控制台：默认配音和视频生成都能测试通过。", "再检查素材库：视频和音频素材都是 Ready，并且链接可公网访问。", "如果仍失败，把原始错误展开后定位具体服务商返回内容。"],
    action_label: "查看错误详情",
    action_target: "history",
    severity: "error"
  };
}
