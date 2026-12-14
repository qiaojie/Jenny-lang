// ============================================================================
// v0_2_friction_test —— T-20261209-v0-2-friction 流程摩擦收口单测
//   1 handoff_check：路径 / 诊断名 / --base origin/develop / 新建豁免 / 占位符 / 围栏代码块 / 本单产物
//   2 accept_rules：提案卷首“> **状态”与“- **状态”两种状态行都放行，正文仍拒
//   3 validateBatchWarnings：交接单自查预警、批次 fuzz_seeds.json 号段不一致、compiler 工作流实施 / 验收同模型族
//   4 提示词：验收收尾口径（两种状态行、只推进不关闭的台账条目、提案部分落地）
//   5 patch_census：R 列不再把规范卷代号（R01–R17、R03 §1.1）算作验收轮次标记
// 用法：node tools/tests/v0_2_friction_test.ts
// ============================================================================

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkHandoffText, parseDiagRegistry, repoPathExists, type HandoffCheckOptions } from "../lib/handoff_check.ts";
import { hasStructuredLedgerExemption } from "../preflight.ts";
import { ACCEPT_WRITE_RULES, checkAcceptanceChange } from "../orchestrator/accept_rules.ts";
import { promptAccepting, promptImplementing } from "../orchestrator/prompts.ts";
import { batchSeedRange, validateBatchWarnings } from "../orchestrator/store.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let failed = 0;
let passed = 0;
function expect(name: string, ok: boolean, detail = ""): void {
  if (ok) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name + (detail !== "" ? "\n       " + detail.slice(0, 600) : "")); }
}
function put(root: string, rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

const tmp = mkdtempSync(join(tmpdir(), "v02fr-"));
try {
  // ---------------------------------------------------------------------------
  console.log("\n[1] handoff_check");
  {
    put(tmp, "compiler/tools/regress.ts", "");
    put(tmp, "compiler/src/backend/js/corpus.ts", "");
    put(tmp, "docs/ledger/formal.md", "");
    put(tmp, "library/std/cmp/mod.jni", "");
    put(tmp, "docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md", "");
    put(tmp, "tools/preflight.ts", "");
    const reg = parseDiagRegistry([
      "export const DIAGNOSTICS = [",
      '  { code: "E0348", fullName: "E0348_INVALID_ASSIGN_TARGET", level: "E", status: "现行" },',
      "];",
      "export const VARIANT_NAMES = {",
      '  E0105_JN_PARSE_ERROR: "E0105",',
      "};",
      "export const RETIRED_NAMES = {",
      '  W0301_BOXED_OPTION_SUSPECT: "W0301",',
      "};",
    ].join("\n"));
    expect("parseDiagRegistry 读出现行全名、变体名与退役名",
      reg.current.has("E0348_INVALID_ASSIGN_TARGET") && reg.current.has("E0105_JN_PARSE_ERROR") && reg.retired.has("W0301_BOXED_OPTION_SUSPECT") && !reg.current.has("W0301_BOXED_OPTION_SUSPECT"));
    const opts: HandoffCheckOptions = { exists: repoPathExists(tmp), diag: reg, taskId: "T-20261209-demo" };
    const doc = [
      "# T-20261209-demo",                                                     // 1
      "1. 核查 `tools/corpus.ts` 的 `MEMORY_CODES`。",                      // 2 不存在
      "2. 实际文件 `compiler/src/backend/js/corpus.ts:12-30` 与 `tools/regress.ts`。", // 3 存在（行号后缀、compiler/ 基准）
      "3. 登记 `docs/ledger/formal_lags.md`。",                               // 4 不存在
      "4. 跑 `node tools/preflight.ts --task T-1 --base origin/develop`。",    // 5 base
      "5. 报 `E0348_INVALID_LVALUE`，现名 E0348_INVALID_ASSIGN_TARGET；变体 E0105_JN_PARSE_ERROR。", // 6 diag
      "6. 旧名 W0301_BOXED_OPTION_SUSPECT。",                                   // 7 retired
      "7. 新建 `docs/tests/2026-12-09_demo_acceptance.md` 与 `compiler/tests/new_case.ts`。", // 8 新建豁免
      "8. 模板 `docs/tests/<日期>_<短名>_probes/`、`compiler/tests/**/*.jn`。", // 9 占位符
      "9. 本单日志 `docs/log/tasks/T-20261209-demo.md`。",                    // 10 本单产物
      "10. 目标 `library/std/cmp/mod` 与 [`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)。", // 11 无扩展名 / 卷号
      "```bash",                                                              // 12
      "node tools/not_here.ts --base origin/develop",                          // 13 围栏里只查 base
      "E9999_NOT_REAL",                                                        // 14
      "```",                                                                  // 15
      "11. 缓存 `formal/.lake`。",                                             // 16 点目录
    ].join("\n");
    const fs = checkHandoffText(doc, opts);
    // 返工：围栏按 CommonMark 记完整长度——四反引号围栏里的三反引号行是内容；闭合须同字符、长度 >= 且无尾随文本
    const doc2 = [
      "````markdown",                          // 1 开四反引号围栏
      "```bash",                                // 2 内容
      "E9999_NOT_REAL",                           // 3 围栏内不查
      "```",                                    // 4 内容（短于开围栏，不闭合）
      "````",                                   // 5 闭合
      "正文 `tools/not_here_after_fence.ts` 与 E8888_NOT_REAL。", // 6 必须查到
      "~~~~",                                     // 7 开波浪线围栏
      "`tools/inside_tilde.ts`",                 // 8 围栏内不查
      "~~~~ 尾随文本",                             // 9 有尾随文本，不闭合
      "`````",                                  // 10 字符不同，不闭合
      "~~~~~",                                    // 11 同字符且更长，闭合
      "`tools/after_tilde.ts`",                  // 12 必须查到
    ].join("\n");
    const fs2 = checkHandoffText(doc2, opts);
    const at2 = (line: number, kind: string): boolean => fs2.some((f) => f.line === line && f.kind === kind);
    expect("四反引号围栏不被内部三反引号提前关闭，闭合后的正文照查（路径、诊断名）",
      at2(6, "path") && at2(6, "diag") && !fs2.some((f) => f.line === 3), JSON.stringify(fs2));
    expect("闭合行须同字符、长度 >= 开围栏且无尾随文本",
      !fs2.some((f) => f.line === 8) && at2(12, "path"), JSON.stringify(fs2));
    const at = (line: number, kind: string): boolean => fs.some((f) => f.line === line && f.kind === kind);
    expect("不存在的路径报 path（tools/corpus.ts、docs/ledger/formal_lags.md）", at(2, "path") && at(4, "path"), JSON.stringify(fs));
    expect("存在的路径不报（行号后缀、compiler/ 基准）", !fs.some((f) => f.line === 3), JSON.stringify(fs));
    expect("--base origin/develop 报 base（正文与围栏代码块里都查）", at(5, "base") && at(13, "base"), JSON.stringify(fs));
    expect("注册表外诊断全名报 diag，现行名与变体名不报", at(6, "diag") && fs.filter((f) => f.line === 6 && f.kind === "diag").length === 1, JSON.stringify(fs));
    expect("退役诊断名报 retired-diag", at(7, "retired-diag"), JSON.stringify(fs));
    expect("同一行写“新建”的路径不报；占位符路径不报；本单任务 ID 路径不报",
      !fs.some((f) => f.line === 8 || f.line === 9 || f.line === 10), JSON.stringify(fs));
    expect("无扩展名模块路径与 runtime/04 卷号简写按补全规则判存在", !fs.some((f) => f.line === 11), JSON.stringify(fs));
    expect("围栏代码块里不查路径与诊断名", !at(13, "path") && !at(14, "diag"), JSON.stringify(fs));
    expect("点目录（本地构建缓存）不查", !fs.some((f) => f.line === 16), JSON.stringify(fs));
    const cli = spawnSync(process.execPath, [join(REPO, "tools", "handoff_check.ts"), join(REPO, "docs", "handoff", "T-20261202-s2-8-2-next05-closeout.md")], { encoding: "utf8" });
    expect("真实 CLI：历史交接单 T-20261202-s2-8-2 报出 E0348_INVALID_LVALUE，退出码 1",
      cli.status === 1 && cli.stdout.includes("E0348_INVALID_LVALUE"), cli.stdout + cli.stderr);
    const cliUsage = spawnSync(process.execPath, [join(REPO, "tools", "handoff_check.ts")], { encoding: "utf8" });
    expect("真实 CLI：无参数退出码 2", cliUsage.status === 2, String(cliUsage.status));
  }

  // ---------------------------------------------------------------------------
  console.log("\n[2] accept_rules 提案状态行");
  {
    const ctx = { handoffRel: "docs/handoff/T-20261209-demo.md" };
    const p = "docs/design/specs/proposal/demo_proposal.md";
    const oldList = "# P-99\n\n- **状态（2026-12-09 实施完成）**：实施单自检通过，待独立验收\n- **状态**：已拍板\n\n## 1. 正文\n\n规则甲。\n";
    const newList = oldList.replace("待独立验收\n", "待独立验收 → **已验收（报告 r.md）**\n");
    expect("卷首“- **状态”列表格式的状态行追加已验收：放行", checkAcceptanceChange(p, oldList, newList, ctx) === null, String(checkAcceptanceChange(p, oldList, newList, ctx)));
    const oldQuote = "# P-98\n\n> **状态**：已拍板\n\n规则乙。\n";
    const newQuote = oldQuote.replace("已拍板", "已拍板 → **已验收（报告 r.md）**");
    expect("卷首“> **状态”引用格式：照旧放行", checkAcceptanceChange(p, oldQuote, newQuote, ctx) === null);
    const badBody = oldList.replace("规则甲。", "规则甲（改）。");
    expect("提案正文改动：照旧拒绝", checkAcceptanceChange(p, oldList, badBody, ctx) !== null);
    const badList = oldList.replace("## 1. 正文", "## 1. 正文\n- 新增要点");
    expect("新增非状态列表项：拒绝", checkAcceptanceChange(p, oldList, badList, ctx) !== null);
    const rule = ACCEPT_WRITE_RULES.find((r) => r.id === "proposal");
    expect("可写范围说明（提示词与钩子共用）写明两种状态行", rule !== undefined && rule.how.includes("> **状态") && rule.how.includes("- **状态"), rule?.how ?? "");
    // #1: docs/design/specs/proposal/README.md 带字母后缀编号（P-23b / P-29b）状态行更新放行
    const pr = "docs/design/specs/proposal/README.md";
    const oldReadme = [
      "# 活跃提案总索引",
      "",
      "| 编号 | 提案 | 状态 |",
      "| :--- | :--- | :--- |",
      "| **P-23b** | 用户 `iter fn` | 已拍板 |",
      "| **P-29b** | 用户变参 | 已拍板 |",
      "",
      "普通说明行。",
    ].join("\n");
    const newReadmeOk = oldReadme
      .replace("| **P-23b** | 用户 `iter fn` | 已拍板 |", "| **P-23b** | 用户 `iter fn` | ✅ 已验收（2026-12-14） |")
      .replace("| **P-29b** | 用户变参 | 已拍板 |", "| **P-29b** | 用户变参 | 实施自检通过，待验收 |");
    expect("提案总表 README.md 带字母后缀提案号（P-23b / P-29b）状态行更新：放行",
      checkAcceptanceChange(pr, oldReadme, newReadmeOk, ctx) === null, String(checkAcceptanceChange(pr, oldReadme, newReadmeOk, ctx)));
    const newReadmeBad = oldReadme.replace("普通说明行。", "普通说明行（改）。");
    expect("提案总表 README.md 非提案行改动：照旧拒绝", checkAcceptanceChange(pr, oldReadme, newReadmeBad, ctx) !== null);
  }

  // ---------------------------------------------------------------------------
  console.log("\n[3] validateBatchWarnings 新预警");
  {
    const bid = "B-20261209-fr";
    const bdir = "docs/orchestrator/batches/" + bid;
    const spec = {
      batch_id: bid, base_branch: "develop", mode: "serial", auto_push_develop: false,
      defaults: { impl_cli: "agy", impl_agent_id: "agy-code", impl_model: "gemini-4-neon-high", accept_cli: "agy", accept_agent_id: "agy-acceptance", accept_model: "gemini-4-carbon" },
      tasks: [{ id: "T-20261209-fr", title: "fr", handoff_path: "docs/handoff/T-20261209-fr.md", step0_required: false, depends_on: [] }],
    };
    put(tmp, bdir + "/batch.json", JSON.stringify(spec, null, 2));
    put(tmp, bdir + "/plan.md", "## 2. 任务\n| T-20261209-fr | 待开工 |\n");
    put(tmp, "docs/handoff/T-20261209-fr.md", "# T-20261209-fr\n\n- 核查 `tools/corpus.ts`。\n\n## 4. 验收标准与门禁要求\n- 跑 `node tools/preflight.ts --task T-20261209-fr --base origin/develop`\n- 必须跑 `node compiler/tools/regress.ts --full`\n");
    const [lo, hi] = batchSeedRange(bid);
    put(tmp, bdir + "/fuzz_seeds.json", JSON.stringify({ schema_version: 1, batch_id: bid, seed_range: [lo + 7000, hi + 7000], allocations: [] }));
    const w = validateBatchWarnings(tmp, bid);
    expect("交接单自查发现进 validate 预警（路径、--base origin/develop）",
      w.some((x) => x.includes("T-20261209-fr") && x.includes("tools/corpus.ts")) && w.some((x) => x.includes("--base origin/develop")), JSON.stringify(w));
    expect("批次 fuzz_seeds.json 的 seed_range 与 seed_range.ts 不一致：预警", w.some((x) => x.includes("seed_range")), JSON.stringify(w));
    expect("compiler 工作流实施线与验收线同模型族：预警（不阻塞）", w.some((x) => x.includes("同一模型族（gemini）")), JSON.stringify(w));
    expect("交接单“## 4. 验收标准与门禁要求”未附 SOP §5 例外要求 regress --full：预警", w.some((x) => x.includes("regress --full")), JSON.stringify(w));
    // #6: 旧格式 fuzz_seeds.json（缺 schema_version / allocations 或含 used/entries）预警
    put(tmp, bdir + "/fuzz_seeds.json", JSON.stringify({ batch_id: bid, seed_range: [lo, hi], used: [] }));
    const wSchema = validateBatchWarnings(tmp, bid);
    expect("fuzz_seeds.json 缺 schema_version/allocations 或用旧键 used：预警",
      wSchema.some((x) => x.includes("schema_version") && x.includes("allocations") && x.includes("used")), JSON.stringify(wSchema));
    // 对照：号段一致、schema 合规、异构、交接单干净 → 不报这几类
    put(tmp, bdir + "/fuzz_seeds.json", JSON.stringify({ schema_version: 1, batch_id: bid, seed_range: [lo, hi], allocations: [] }));
    put(tmp, bdir + "/batch.json", JSON.stringify({ ...spec, defaults: { ...spec.defaults, accept_cli: "claude", accept_agent_id: "claude-acceptance", accept_model: "opus-high" } }, null, 2));
    put(tmp, "docs/handoff/T-20261209-fr.md", "# T-20261209-fr\n\n## 完成标准\n- 跑 `node tools/preflight.ts --task T-20261209-fr --base develop`\n");
    const w2 = validateBatchWarnings(tmp, bid);
    expect("对照组：号段一致、schema 合规、异构模型、交接单干净时上述预警都不出现",
      !w2.some((x) => x.includes("seed_range") || x.includes("同一模型族") || x.includes("交接单自查") || x.includes("regress --full") || x.includes("schema_version")), JSON.stringify(w2));
  }

  // ---------------------------------------------------------------------------
  console.log("\n[4] 验收与返工提示词口径 + hasStructuredLedgerExemption");
  {
    const H = "docs/handoff/T-20261209-fr.md";
    const pc = {
      batchId: "B-20261209-fr", task: { id: "T-20261209-fr", title: "fr", handoff_path: H, step0_required: false, depends_on: [] },
      handoffPath: H, logPath: "docs/log/tasks/T-20261209-fr.md", branch: "orch/T-20261209-fr", baseRef: "develop", agentId: "claude-acceptance",
    };
    const pa = promptAccepting(pc, { workDir: "/tmp/acc", accBranch: "orch/T-20261209-fr-acc", accTip: "abc", facts: "F", rework: false, reportName: "r.md" });
    expect("提案卷首状态行两种格式都写明", pa.includes("“> **状态”或“- **状态”开头"), pa.slice(0, 200));
    expect("台账只对交接单写明由本单关闭的条目追加已验收；只推进的条目写“本单范围已验收”、不改总览状态",
      pa.includes("由本单关闭") && pa.includes("本单范围已验收") && pa.includes("条目仍开放"));
    expect("提案部分落地口径：追加“本单部分已验收”", pa.includes("本单部分已验收"));
    const prw = promptImplementing(pc, { rework: true });
    expect("返工提示词明确要求“## 完成情况汇总（返工）”追加在既有“## 验收结论”之后",
      prw.includes("## 完成情况汇总（返工）") && prw.includes("验收结论”之后"), prw.slice(0, 600));
    // #3a: hasStructuredLedgerExemption 兼容加粗前缀与中文圆括号说明，仍拦引号/元说明/围栏/REPORT_ISSUE
    expect("hasStructuredLedgerExemption：接受加粗前缀 + 中文圆括号说明（- **台账与提案更新说明**：无需更新台账（...））",
      hasStructuredLedgerExemption("## 没做 / 交接\n- **台账与提案更新说明**：无需更新台账（本单属新模块落地，无对应缺陷台账）\n"));
    expect("hasStructuredLedgerExemption：接受标准冒号写法（- **台账**：无需更新台账：纯新增特性）",
      hasStructuredLedgerExemption("- **台账**：无需更新台账：纯新增特性\n"));
    expect("hasStructuredLedgerExemption：仍拒绝引号/代码围栏/元说明/REPORT_ISSUE",
      !hasStructuredLedgerExemption("- 日志里如果没改台账要写“无需更新台账”（按规则）\n") &&
      !hasStructuredLedgerExemption("```\n- 无需更新台账：在围栏里\n```\n") &&
      !hasStructuredLedgerExemption("- REPORT_ISSUE：无需更新台账（异常）\n"));
  }

  // ---------------------------------------------------------------------------
  console.log("\n[5] patch_census R 列不计规范卷代号");
  {
    const cur = join(tmp, "pc_cur");
    const base = join(tmp, "pc_base");
    put(cur, "src/resolve/resolver.ts", [
      "// R03 §1.1（台账 G-38）：卷号引用",
      "/** 全部 17 份正式语言参考章（R01–R17）清单 */",
      "// 新版卷限定引用：R08 §3.1、R10 §2",
      "// R4-B4：递归位相同性（验收轮次标记，照计）",
      "// R11：这些码出现即算未通过（验收轮次标记，照计）",
      "// 修法——R5-B8/Q2：全角破折号后的轮次标记（照计；返工：首版把 —— 当区间符号误排除）",
      "",
    ].join("\n"));
    put(base, "src/resolve/resolver.ts", "\n");
    const r = spawnSync("python3", [join(REPO, "docs", "tests", "patch_census.py"), cur, base], { encoding: "utf8" });
    const sum = r.stdout.split("\n").find((l) => l.startsWith("| **合计**")) ?? "";
    const cells = sum.split("|").map((s) => s.trim()).filter((s) => s !== "");
    const rCell = cells[4] ?? "";
    expect("R 列只计真正的验收轮次标记（3 行，含全角破折号后的 R5-B8），不计 R01–R17 / R03 § / R08 § 卷号", /^3(（\+3）)?$/.test(rCell), sum + r.stderr);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log("\n" + passed + " passed, " + failed + " failed (v0_2_friction)");
if (failed > 0) process.exit(1);
