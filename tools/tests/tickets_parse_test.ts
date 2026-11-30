// ============================================================================
// tickets_parse_test —— tools/tickets.ts 交接单解析的纯函数单测（T-20261130-tickets-parse-fix）
//
// 用法：node tools/tests/tickets_parse_test.ts      （退出码 0 = 全过）
// 覆盖：结论 / 汇总小节标题的识别（含“返工验收结论”“最终完成情况汇总”“验收退回”）、
//       结论节缺“- **结论：**”行时的判读、汇总里“⏹ / 已取代 / 作废”的判读、“来自 / 交给”取执行方。
// ============================================================================

import { executorOf, sectionsOf, stateOf } from "../tickets.ts";

let passed = 0;
const failures: string[] = [];
function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log("  ok    " + name); return; }
  failures.push(name);
  console.log("  FAIL  " + name + (detail === "" ? "" : "\n        " + detail));
}

/** 取最后一节判状态（与 tickets.ts 主流程同口径：无未合入分支、无已合入实施提交、无锁） */
function stateOfDoc(doc: string): string {
  const secs = sectionsOf(doc);
  return stateOf(secs[secs.length - 1], false, false, false).state;
}

const head = "# T-1：x\n\n- **来自 / 交给：** a → b\n\n## 要做什么\n\n略\n\n";

console.log("[1] 小节标题识别");
{
  const doc = head + "## 验收结论\n\n- **结论：** 部分通过，要返工。\n\n## 返工（v）\n\n略\n\n## 返工完成情况汇总\n\n- **状态：** 🔎 自检通过，待独立验收\n\n## 返工验收结论\n\n- **结论：** 通过。\n";
  const secs = sectionsOf(doc);
  expect("“## 返工验收结论”被识别为结论节，且是最后一节", secs.length === 3 && secs[2]!.kind === "结论" && secs[2]!.heading.includes("返工验收结论"), JSON.stringify(secs.map((s) => s.heading)));
  expect("返工验收通过 → 已验收/已关闭（旧实现停在前一节判退回返工）", stateOfDoc(doc) === "已验收/已关闭", stateOfDoc(doc));
  expect("“## 返工完成情况汇总”被识别为汇总节", secs[1]?.kind === "汇总", JSON.stringify(secs[1]));
  const doc2 = head + "## 完成情况汇总\n\n- **状态：** 🔎 自检通过\n\n## 验收结论\n\n- **结论：** 通过\n\n## 最终完成情况汇总\n\n- **状态：** 🔎 自检通过，待独立验收\n";
  expect("“## 最终完成情况汇总”被识别为汇总节 → 待验收", stateOfDoc(doc2) === "待验收", stateOfDoc(doc2));
  const doc3 = head + "## 完成情况汇总\n\n- **状态：** 🔎 自检通过\n\n## 验收退回（第一次，2026-11-06，claude-acceptance）\n\n发现 S0-B1，见报告。\n";
  expect("“## 验收退回（…）”被识别为结论节 → 退回返工", stateOfDoc(doc3) === "退回返工", stateOfDoc(doc3));
  const doc4 = head + "## 补充：验收结论的写法说明\n\n略\n";
  expect("标题只是提到“验收结论”的说明节不误认（须以关键词开头或以“返工 / 最终 / 第 N 轮”等修饰词开头）", sectionsOf(doc4).length === 0, JSON.stringify(sectionsOf(doc4)));
}

console.log("[2] 结论节缺“- **结论：**”行");
{
  const doc = head + "## 验收结论（2026-11-06，claude-acceptance，用户裁定后）\n\n用户裁定“不要卡门禁了”。**S0 已验收（带已知项）**，标签 `r15-s0-accepted`。上一节“验收退回（第二次）”的返工**取消**。本任务关闭。\n";
  expect("按首个加粗短语判读，引号里的“验收退回”不算 → 已验收/已关闭", stateOfDoc(doc) === "已验收/已关闭", stateOfDoc(doc));
  const doc2 = head + "## 复核结论\n\n复核发现上一轮的“通过”有误，退回返工。\n";
  expect("无加粗时按去掉引号内容的正文判读 → 退回返工", stateOfDoc(doc2) === "退回返工", stateOfDoc(doc2));
}

console.log("[3] 汇总里的“已取代 / 作废”");
{
  const doc = head + "## 完成情况汇总\n\n- **状态：** ⏹ 未开工即被替代，不要执行本文档\n";
  expect("⏹ 被替代 → 已验收/已关闭", stateOfDoc(doc) === "已验收/已关闭", stateOfDoc(doc));
  const doc2 = head + "## 完成情况汇总\n\n- **状态：** ⏸ 已取代（未派发）\n";
  expect("⏸ 已取代 → 已验收/已关闭（不是暂停）", stateOfDoc(doc2) === "已验收/已关闭", stateOfDoc(doc2));
  const doc3 = head + "## 完成情况汇总\n\n- **状态：** ⏸ 暂停，等用户裁定\n";
  expect("⏸ 暂停仍判暂停", stateOfDoc(doc3) === "暂停", stateOfDoc(doc3));
}

console.log("[4] 执行方");
{
  const ex = (s: string): string => executorOf("# T-1：x\n\n- **来自 / 交给：** " + s + "\n");
  expect("两段 A → B 取 B", ex("claude-acceptance → devin-code") === "devin-code", ex("claude-acceptance → devin-code"));
  expect("三段 起草 → 实施 → 验收 取实施方", ex("claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）") === "agy-code", ex("claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）"));
  expect("三段且验收方无括注时也不取验收方", ex("agy-design（起草）→ agy-code → claude-acceptance") === "agy-code", ex("agy-design（起草）→ agy-code → claude-acceptance"));
  expect("显式标注“实施”的一段优先", ex("claude-acceptance → claude-acceptance（复核） → claude-code（实施）") === "claude-code", ex("claude-acceptance → claude-acceptance（复核） → claude-code（实施）"));
  expect("验收段括注里提到“实施 SOP”不算显式标注", ex("claude-acceptance（起草）→ agy-code → claude-acceptance（\`opus-high\`，按[实施 SOP](../rules/x.md) §4.2 评审）") === "agy-code", ex("claude-acceptance（起草）→ agy-code → claude-acceptance（\`opus-high\`，按[实施 SOP](../rules/x.md) §4.2 评审）"));
  expect("缺“来自 / 交给”行 → —", executorOf("# T-1：x\n") === "—");
}

console.log("\n" + passed + " 通过，" + failures.length + " 失败");
if (failures.length > 0) { console.log(failures.map((f) => "  - " + f).join("\n")); process.exit(1); }
