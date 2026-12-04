# 任务日志：T-20261111-s2-1-retro-draft —— S2.1 + S2.1b 全周期复盘与流程/规范改进草案（起草与评审修订 v2）

- **任务 ID**：`T-20261111-s2-1-retro-draft`
- **日期**：2026-11-11
- **执行 Agent**：`antigravity`
- **分支**：`develop`
- **核心产出**：[`docs/plan/archive/s2_1_retrospective_and_improvement_draft.md`](../../plan/archive/s2_1_retrospective_and_improvement_draft.md)（v1 `3ee3dfd9` → 评审 `b6d2c77a` → v2 `0251ca66`）
- **当前状态**：自检通过，待用户拍板 §6 决策单（拍板前未修改 `docs/rules/*` 与现行语言规范）

---

## 1. 任务目标与背景

1. 对 `S2.1`（`new stack`）至 `S2.1b` 阶段复验完成合回 `develop`（`3343a82d`）的全周期多轮返工做全景复盘，总结语言规范与工作流程经验教训，形成后续改进草案 [`docs/plan/archive/s2_1_retrospective_and_improvement_draft.md`](../../plan/archive/s2_1_retrospective_and_improvement_draft.md)（v1 由 `3ee3dfd9` 提交）。
2. 独立验收线（`claude-acceptance`）在 `b6d2c77a` 出具评审意见（草案[附录 R](../../plan/archive/s2_1_retrospective_and_improvement_draft.md#附录-r独立评审2026-11-11claude-code)，有条件通过：3 Blocker / 8 Major / 7 Minor）。用户指示根据评审完成 v2 修订并提交。

---

## 2. `b6d2c77a` 实测核查记录（回应 M1、B1～B3）

在临时隔离包目录（含 `Tapestry.toml`，执行完毕已清理，未污染工作区）对未关闭台账项与登记项调用 `node compiler/src/jenny.ts check` / `run --fn main` 逐项实测：

| 条目 | 实测输入摘要 | `b6d2c77a` 实得结果 |
| :--- | :--- | :--- |
| **`m2-b`** | ① `val y: i64 = id`；② `val k = ge(id)`；③ `val g: fn(i64) -> i64 = ge(id)` 与 `ge<fn(i64) -> i64>(id)` 及 `BoxFn<fn(i64) -> i64> { f: id }`；④ 借用捕获闭包 `return ge(c)` | ① `E0345`；② `E0311`；③ `check` 零诊断且 `run --fn main` `pass`；④ `E0205`（已符合 `next/00` §6.3–§6.4） |
| **`D60`** | 同包 `src/a1.jn` 与 `src/a2.jn` 同写 `module demo.a` | `check` `EXIT=0` 零诊断（静默覆盖） |
| **`D61`** | `demo.a`（`.jni`+`.jn`）声明 `pub struct S { x: i64 }`，`demo.main` 执行 `S { x: 42 }` 与 `s.x` | `check` `EXIT=0` 零诊断 |
| **`D63`** | `fn f() -> i64 ! Nope`；`sizeof<Nope>()` | 前者 `EXIT=0` 零诊断（`resolver.ts:319-345` 置 `muted = true`）；后者报 `E0345`+`E0340`，未报 `E0347` |
| **`D64 ①`** | `enum A` vs `enum B` 下 `if a is B.X` 与 `match a { B.X -> 1; _ -> 0 }`；`error EA` vs `EB` 下 `catch e { if e is EB.X … }` | 全部 `EXIT=0` 零诊断 |
| **`D64 ②`** | `fn f() -> i64 ! EA { raise EB.X }`、`fn dst() -> i64 ! EB { return src()? }`；以及无 `!` 的 `fn f() -> i64 { raise EA.X }` 与 `{ return src()? }` | 全部 `EXIT=0` 零诊断；`! AnyError` 下 `raise EA.X` 与 `src()?` 亦零诊断 |
| **`m3` / `D54`** | `return p?.m()` 与 `1 + (p?.m() ?? 0)`（`p: S?`） | 均报 `E0348_TYPE_NOT_PROVABLE` |
| **`m4`** | `fn f<T>(x: T)` 内：① `if x is some(v)`；② `if x is null`；③ `if x == null` | ① 已报 `E0345`；② 与 ③ 均 `EXIT=0` 零诊断 |
| **`D70`** | `return a` 之后写 `val x: i64 = true` vs 写第二次 `consume(own v)` | 前者报 `E0345`；后者 `EXIT=0` 零诊断（可达位置报 `E0201`） |
| **`D71` / `D69`** | `fn f(s: []u8) -> []u8? { return s }`；`if p != null { p.die() } else { return 0 }` | 前者报 `E0345`；后者报 `E0339` + `E0336` |
| **`D59` / `D52` / `D53`** | `val x: i64 = true` 跑 `run`；块内同名 `val x = x + 1` 跑 `run`；闭包形参同名 `fn(x: i64)` 跑 `check` | `D59` 打印 `illtyped` 但 `EXIT=0`；`D52` 报 TDZ `unrunnable` 且 `EXIT=0`；`D53` 误报 `E0212` |

---

## 3. v2 修订要点汇总

1. **解决 3 项 Blocker（`B1`～`B3`）**：
   - `B1`（`D60`）：对照 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §4.2–§4.3 与 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.5，撤回“跨包禁止同短模块名”的冲突建议，归入 §5.1 编译器修复（同包重名报错 + 跨包 `pkg_id` 隔离）。
   - `B2`（`D61`）：撤回表格一行拍板字段可见性，单列 §5.4 要求走独立 A 级提案（覆盖语料/`library`/`benchmarks` 影响面与 `surface/02` §1 `.jni` 无修饰符禁令配合方案）。
   - `B3`（`R5` 拆分）：将 §5 与 §6 拆分为已有条文修复（`D60`/`D63`/`D64 ①`）、确认关闭（`m2-b`）、4 项独立单选 B 级微缺口（`R5a`–`R5d`，消除 `D70` 的“或”与 `D64` 的表述矛盾）、以及 A 级提案立项（`R5f`）。
2. **解决 8 项 Major（`M1`～`M8`）与 7 项 Minor（`m1`～`m7`）**：
   - 补齐 `D41` 余量与 `D46`（`M2`）；新增 §4.1.0 回填 `implementation_sop.md` §8 试行度量表并删并 §0/§1/§4.1 冗余负担（`M3`）；补入验收线第 2 轮强制叫停权与“真结构方案须消除平行实现”硬判据（`M4`）；收窄设计卡触发面并按 `D56` 证据改为默认由实施线起草、验收线评审，`antigravity` 职责单列 `R3b`（`M5`）；完整恢复 `R15` 台账轨用户特批前提与 4 条不可放行红线（`M6`）；对齐 `S2.2` 计划与 `P-20` 拍板前微矩阵时点，单列 `R4b` 确认 `E34` 扩围（`M7`）；补入生成式验收与盲测留出探针（`M8`）；逐项修正 `m1`～`m7`。
3. **保留附录 R 原文并完整填写 `R.5 修订对账表`**。

---

## 4. 自检与未做边界

- **链接与格式检查**：运行 `node compiler/tools/docs_links.ts` 校验仓库文档相对链接无断链；全文未改动 `附录 R`（`R.1`～`R.4`）评审原文。
- **范围边界（未做项，按铁律 3 留待拍板后执行）**：未修改 `docs/rules/*`、`docs/design/specs/*`、`MEMORY.md` 或 `compiler/*` 代码，待用户拍板 §6 `R1a`～`R6` 后按结论分批落盘。
