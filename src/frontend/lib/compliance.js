const COMMON_RULES = [
  {
    id: "absolute_claim",
    category: "绝对化承诺",
    severity: "high",
    terms: ["全网最低", "全国最低", "行业第一", "销量第一", "第一", "最好", "最佳", "永久", "100%", "百分百", "必然", "保证", "绝对", "唯一"],
    suggestion: "改成可验证、留有余地的表达，例如“更适合多数日常场景”“近期反馈不错”“性价比有优势”。"
  },
  {
    id: "medical_effect",
    category: "医疗/功效化",
    severity: "high",
    terms: ["治疗", "根治", "消炎", "抗癌", "药效", "药用", "修复敏感肌", "改善疾病", "治愈", "疗效"],
    suggestion: "避免医疗功效承诺，改成体验感或使用场景，例如“使用后感觉更舒服”“适合日常护理”。"
  },
  {
    id: "false_scarcity",
    category: "虚假稀缺/强迫",
    severity: "medium",
    terms: ["最后一波", "不买就亏", "马上抢光", "仅此一次", "错过再等一年", "必须买", "闭眼入"],
    suggestion: "改成温和行动提示，例如“感兴趣可以先领券看看”“适合的人可以重点关注”。"
  },
  {
    id: "proof_risk",
    category: "数据/认证风险",
    severity: "medium",
    terms: ["官方认证", "临床验证", "国家级", "专利", "检测报告", "权威认证", "全网爆卖", "百万销量"],
    suggestion: "如果没有真实证明材料，改成“有相关说明可查看”“以页面资质和实物信息为准”。"
  },
  {
    id: "food_health",
    category: "食品健康夸大",
    severity: "high",
    terms: ["降血糖", "降血脂", "减肥必备", "排毒", "治便秘", "清宿便", "改善三高", "增强免疫"],
    suggestion: "食品类文案应回到口味、配料、食用场景和个人体验，不承诺疾病或身体指标变化。"
  }
];

export function scanScriptCompliance(text, brandProfile) {
  const content = String(text || "");
  const issues = [];

  COMMON_RULES.forEach((rule) => {
    rule.terms.forEach((term) => {
      if (content.includes(term)) {
        issues.push({
          id: `${rule.id}:${term}`,
          category: rule.category,
          severity: rule.severity,
          term,
          suggestion: rule.suggestion
        });
      }
    });
  });

  parseForbiddenWords(brandProfile?.forbiddenWords).forEach((term) => {
    if (term && content.includes(term)) {
      issues.push({
        id: `brand_forbidden:${term}`,
        category: "品牌禁用表达",
        severity: "high",
        term,
        suggestion: "这是品牌资产中配置的禁用词，建议替换为品牌允许的话术后再生成视频。"
      });
    }
  });

  const uniqueIssues = Array.from(new Map(issues.map((issue) => [issue.id, issue])).values());
  const highCount = uniqueIssues.filter((issue) => issue.severity === "high").length;
  const mediumCount = uniqueIssues.filter((issue) => issue.severity === "medium").length;
  const level = highCount > 0 ? "high" : mediumCount > 0 ? "medium" : "low";

  return {
    level,
    label: level === "high" ? "高风险" : level === "medium" ? "需注意" : "低风险",
    issues: uniqueIssues,
    highCount,
    mediumCount
  };
}

export function createComplianceAdvice(scan) {
  if (!scan?.issues?.length) return "低风险：未发现常见广告法敏感表达或品牌禁用词。";
  return scan.issues
    .map((issue, index) => `${index + 1}. 【${issue.category}】“${issue.term}”：${issue.suggestion}`)
    .join("\n");
}

function parseForbiddenWords(value) {
  return String(value || "")
    .split(/[\s,，、/|；;]+/g)
    .map((item) => item.trim())
    .filter(Boolean);
}
