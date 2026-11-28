
// 留出探针 H01–H30：findUnconfirmedPreRunMarkers 边界与全仓交接单普查（claude-acceptance，2026-11-28）
// 运行：在仓库根或导出副本根执行 node docs/tests/2026-11-28_orch_wave1_friction_probes/probe_markers.ts
import { findUnconfirmedPreRunMarkers as f } from "../../../tools/orchestrator/store.ts";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
import { readFileSync, readdirSync, existsSync } from "node:fs";
const F = "```";
const cases = [
 ["H01 注释标记独立行", "# t\n<!-- NEED_USER_CONFIRM -->\n", 1],
 ["H02 反引号围栏内", "a\n"+F+"md\n<!-- NEED_USER_CONFIRM -->\n"+F+"\n", 0],
 ["H03 波浪号围栏内", "~~~\n<!-- NEED_USER_CONFIRM -->\n~~~\n", 0],
 ["H04 行内代码内", "写 `<!-- NEED_USER_CONFIRM -->` 即可\n", 0],
 ["H05 双反引号行内代码", "写 `` <!-- NEED_USER_CONFIRM --> `` 即可\n", 0],
 ["H06 行内代码+真标记同行", "`x` <!-- NEED_USER_CONFIRM -->\n", 1],
 ["H07 无空格注释", "<!--NEED_USER_CONFIRM-->\n", 1],
 ["H08 开跑前节未勾选", "## 开跑前待用户确认\n- [ ] 选 A\n", 1],
 ["H09 已勾选 x/X", "## 开跑前待用户确认\n- [x] 选 A\n- [X] 选 B\n", 0],
 ["H10 节被同级标题结束", "## 待用户确认\n- [x] a\n## 其他\n- [ ] b\n", 0],
 ["H11 ### 节被 ## 结束", "## 背景\n### 待用户确认\n- [x] a\n## 下节\n- [ ] b\n", 0],
 ["H12 ### 节内 #### 子标题仍在节内", "### 待用户确认\n#### 细节\n- [ ] a\n", 1],
 ["H13 ## 节内 ### 子标题仍在节内", "## 待用户确认\n### 细节\n- [ ] a\n", 1],
 ["H14 用户已定节不误报", "## 用户已定\n- [ ] foo\n", 0],
 ["H15 围栏内的节标题与空框", F+"\n## 待用户确认\n- [ ] x\n"+F+"\n- [ ] y\n", 0],
 ["H16 节内围栏示例", "## 待用户确认\n"+F+"\n- [ ] x\n"+F+"\n- [x] y\n", 0],
 ["H17 四反引号围栏包三反引号", "````\n"+F+"\n<!-- NEED_USER_CONFIRM -->\n"+F+"\n````\n", 0],
 ["H18 CRLF", "## 开跑前待用户确认\r\n- [ ] a\r\n", 1],
 ["H19 未闭合围栏按正文（失败关闭）", F+"\n<!-- NEED_USER_CONFIRM -->\n", 1],
 ["H20 缩进子项 / 数字列表 / * + 列表", "## 待用户确认\n  - [ ] a\n1. [ ] b\n* [ ] c\n+ [ ] d\n", 4],
 ["H21 标题尾注（…）", "## 开跑前待用户确认（2026-11-28）\n- [ ] a\n", 1],
 ["H22 标题尾注：…", "### 待用户确认：B1 方案\n- [ ] a\n", 1],
 ["H23 #### 级不算", "#### 待用户确认\n- [ ] a\n", 0],
 ["H24 近似标题不算（待用户确认项）", "## 待用户确认项\n- [ ] a\n", 0],
 ["H25 节外空框不算", "## 计划\n- [ ] 写代码\n", 0],
 ["H26 空文本", "", 0],
 ["H27 行尾注释标记", "这里有一行 <!-- NEED_USER_CONFIRM -->\n", 1],
 ["H28 节内既空框又注释同一行只报一次", "## 待用户确认\n- [ ] a <!-- NEED_USER_CONFIRM -->\n", 1],
 ["H29 波浪号围栏不被反引号关", "~~~\n"+F+"\n<!-- NEED_USER_CONFIRM -->\n~~~\n", 0],
 ["H30 引用块里的空框", "## 待用户确认\n> - [ ] a\n", -1],
];
const res = [];
for (const [n, s, want] of cases) { const got = f(s); res.push((want < 0 ? "INFO" : got.length === want ? "ok  " : "FAIL") + " " + n + " → " + got.length + (want>=0 ? "（期望 " + want + "）" : "（记录）")); }
// 全仓交接单普查
const hits = [];
const hd = ROOT + "docs/handoff";
for (const fn of readdirSync(hd)) if (fn.endsWith(".md")) { const m = f(readFileSync(hd + "/" + fn, "utf8")); if (m.length) hits.push(fn + ": " + m.join(" | ")); }
// 批次交接单
const bd = ROOT + "docs/orchestrator/batches"; let nb = 0, nbh = 0;
for (const b of readdirSync(bd)) { const p = bd + "/" + b + "/batch.json"; if (!existsSync(p)) continue; const j = JSON.parse(readFileSync(p, "utf8")); for (const t of j.tasks) { nb++; const hp = ROOT + t.handoff_path; if (existsSync(hp) && f(readFileSync(hp, "utf8")).length) nbh++; } }
console.log(res.join("\n")); console.log("全部 handoff 命中：", hits.length, hits.join("\n")); console.log("批次任务", nb, "命中", nbh);
if (res.some((l) => l.startsWith("FAIL")) || nbh > 0) process.exitCode = 1;
