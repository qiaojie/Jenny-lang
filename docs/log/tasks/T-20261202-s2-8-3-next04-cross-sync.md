# 任务日志：T-20261202-s2-8-3-next04-cross-sync

- **任务**：`S2.8` 第 3 片 —— `next/04` 陈旧条文与示例清零 + `core/00`、`core/05`、`next/00`、`next/01` 跨卷一致性对齐（`G-36` / `G-52` / `G-46`）
- **批次**：`B-20261202-s2-8-prep`（第 3 单，依赖 `T-20261202-s2-8-2-next05-closeout`，带第 0 步）
- **执行者**：`agy-code`（实施线）
- **日期**：2026-12-03
- **工作分支**：`orch/T-20261202-s2-8-3-next04-cross-sync`
- **对照基准 `HEAD`**：`53701647`（基于 `develop` `316700f8`，干净工作树）
- **交接单**：[`docs/handoff/T-20261202-s2-8-3-next04-cross-sync.md`](../../handoff/T-20261202-s2-8-3-next04-cross-sync.md)
- **所属计划**：[`docs/plan/archive/s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) §2.3、§2.5、§3.2 `S2.8-3`、§4.1（`Q5 = A`）与 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-36` / `G-52` / `G-46` / `G-05`
- **规范变更级别**：B 级跨卷滞后与矛盾纠正（全部依据已拍板落地的 `P-07 §3.3`、`P-35`、`G-04`、`P-33 §9`、`Q5=A` 及 `G-46` 追认，零编译器行为变更）
- **状态**：🔎 自检通过，待独立验收（实现提交 `1b584505`）

---

## 0. 第 0 步设计卡

### 0.1 基准 `HEAD` 与实测现状（`53701647`）

1. **四大真值源检查与 `spec_audit.ts` 基线实测**：
   - `grammar-check`：通过（四方一致，零漂移）；
   - `diag-check`：通过（`144 码 / 28 别名 / 26 panic 名`，零漂移）；
   - `attr-check`：通过（`11 个属性`，零漂移）；
   - `builtin-check`：通过（`56 类 / 3 错误 / 50 常量 / 511 方法`，零漂移）；
   - `cd compiler && node tools/spec_audit.ts --json`：退出码 `0`，全库 **204 条**（`D1=20, D2=0, D3=19, D3f=28, D4=68, D5=69`）；受控卷 `next/07` 与 `next/05` 均满足 `D1=D2=D3=D3f=D5=0`。
   - **五卷目标现状（实测非 `D4` 明细）**：
     - **`docs/design/specs/next/04_arena.md`（非 `D4` 共 19 条：`D1=0, D2=0, D3=6, D3f=1, D5=12`）**：
       - `D3 = 6`：段#0 `L190`（`E0347`×7 + `W0307`）、段#2 `L332`（`E0347` + `E0311`）、段#4 `L444`（`E0347`×2 + `E0322`）、段#6 `L535`（`L540 W0307`）、段#7 `L574`（`L601 E0311` + `L582 W0307`）、段#8 `L615`（`L619 W0306`）；
       - `D3f = 1`：段#5 `L459`（`E0347`×9）；
       - `D5 = 12`：`L18`、`L52`、`L117`、`L306`、`L672`、`L684`、`L691`、`L704`、`L706`、`L724`、`L727`、`L784`；
       - 另存在 `D4 = 12`（历史史证 `reset()` / `*in(...)`，不在 `ZERO_DEBT_DIMS` 硬门禁内，保留）。
     - **`docs/design/specs/core/00_memory_model.md`（非 `D4` 共 9 条：`D1=2, D5=7`）**：
       - 拟清理滞后项位于 `§1 L22`、`§3.2 L92`、`§4.1 L113–L115/L117/L119/L127–L128/L131/L133`、`§7.2 L182`、`§11.3 A14 L503`、`§12.1 L580` 及附录 B `#3 (L654)` / `#8 (L662)`（注：`core/00` 的 `D5=7` 属阶段 4 `raw T` / 跨域迁移 `next/06` 合法留存，不删）。
     - **`docs/design/specs/core/05_storage_classes.md`（非 `D4` 共 1 条：`D5=1`）**：
       - `L152` Arena 卡片第 16 行（`ArenaStorable` 泛型检查“待用户裁定”）→ 随本单清理后 `core/05` 达成 `D5 = 0`。
     - **`docs/design/specs/next/00_syntax_and_control_flow.md`（非 `D4` 共 11 条）**：
       - `§6.1 L432` 命中 `D5`（`arena fn（🔬 闭包 × Arena 语义单独立项，命名提案 §4.5）`）→ 随本单 `Q5 = A` 清理后 `next/00` `D5 -1`。
     - **`docs/design/specs/next/01_traits_and_generics.md`（非 `D4` 共 11 条）**：
       - `§3.3 L454–L458` 补写 `G-46` 追认规则，不新增任何 `D1`/`D2`/`D3`/`D3f`/`D5`。

2. **关键工具链事实核查：`next/00 §6.1` 修改必然触发 `grammar-sync` 刷新 3 份生成物头部 `sha256`**：
   - 核查 [`compiler/src/grammar/ebnf_sync.ts`](../../../compiler/src/grammar/ebnf_sync.ts#L488) 与 [`checkArtifacts`](../../../compiler/src/grammar/ebnf_sync.ts#L1012-L1036)：`analyzeSpec(doc)` 对**整份** `docs/design/specs/next/00_syntax_and_control_flow.md` 计算 SHA-256 前 12 位（`specHash`）写入 3 份生成物头部注释（`compiler/src/grammar/jenny_grammar.spec.ts:3`、`compiler/GRAMMAR_CHECKLIST.md:3`、`compiler/src/syntax/index.gen.ts:3`），且 `grammar-check` 做全文件字节级精确比对。
   - 因此，改动 `next/00 §6.1 L432` 后必须运行 `cd compiler && node src/jenny.ts grammar-sync` 仅刷新上述 3 份生成物第 3 行的 12 位 `sha256` 注释（关键字表 / 优先级表 / EBNF 产生式 / 特性注册表 0 变更），否则 `grammar-check` 与 `regress` 必报生成物漂移。此做法与 [`docs/rules/git_commit.md`](../../rules/git_commit.md#L119) §7（“只改规范、生成物仅 sha 变化时，跟 `docs(spec)` 走，见 `f49e50f`。这三份文件不手改”）一致，详见“## 请验收线确认项 #1”与“## 流程摩擦”。

3. **逐段核对 `next/04` 全部 9 个代码块并经 `spec_audit.ts --check-file --zero-debt` 预演实测**：
   - 在临时夹具中完整验证全部 9 段修订方案（拆分段#8 后共 10 个代码块：`9 × jenny` + `1 × jenny_decl`），执行 `cd compiler && node tools/spec_audit.ts --check-file <tmp.md> --zero-debt --json`，实测 **`D1=0, D2=0, D3=0, D3f=0, D5=0`，退出码 `0`**。逐段映射如下：

| 原段号与行号 | 原状态 | 拟改动方案 | 预演实测结果 |
| :--- | :--- | :--- | :--- |
| 段#0（L189–L201） | `jenny fragment`（`D3`: `E0347`×7 + `W0307`） | 删去 L190 过时 `@safe`；补最小桩 `pub struct AstNode { kind: i64 }`、`pub error ParseError { Bad }`、`fn count_nodes(root: arena AstNode) -> i64 { return 1 }`；升格为正式 `jenny` | 0 诊断 |
| 段#1（L318–L323） | `jenny_decl fragment`（已 0 诊断） | 去掉多余 `fragment`，升格为正式 `jenny_decl` | 0 诊断 |
| 段#2（L331–L339） | `jenny fragment`（`D3`: `E0347` + `E0311`） | 补 `struct Node { kind: i64, next: arena Node }`；L333 补齐局部类型标注 `val n: Node = node.get()?`；升格为正式 `jenny` | 0 诊断 |
| 段#3（L373–L384） | `jenny`（已 0 诊断） | 保持不变 | 0 诊断 |
| 段#4（L443–L448） | `jenny`（`D3`: `E0347`×2 + `E0322`） | 补 `struct Node { kind: i64 }`；围栏标为 `jenny expect=E0322` | 0 违例（精确命中 `E0322`） |
| 段#5（L458–L476） | `jenny fragment`（`D3f`: `E0347`×9） | 补最小桩 `pub struct AstNode { kind: i64 }`、`impl AstNode { pub fn title(self) -> str { return "node" } }`、`pub error ParseError { Bad }`、`pub struct HashMap<K: NonView, V: NonView>`（`new()`/`insert(mut self, k: K, v: V)`，保留原文 `HashMap<String, arena AstNode>` 与调用形态，避免 `W0203`）；升格为正式 `jenny` | 0 诊断 |
| 段#6（L534–L545） | `jenny`（`D3`: `L540 W0307`） | 删去 L540 过时 `@safe` | 0 诊断 |
| 段#7（L573–L612） | `jenny fragment`（`D3`: `L582 W0307` + `L601 E0311`） | 删去 L582 过时 `@safe`；L601 补齐局部类型标注 `val node: AstNode = p.get()?`；升格为正式 `jenny` | 0 诊断 |
| 段#8（L614–L621） | `jenny fragment` 混写块（`D3`: `L619 W0306`） | 拆为 2 个正式块：① `jenny` 正例 `demo_stmt_safe_ok`（语句级 `@safe` 消除 `W0306`）；② `jenny expect=W0306` 反例 `demo_stmt_safe_warn`（未贴 `@safe` 窄化触发 `W0306`） | 2 块均 0 违例 |

4. **`G-46`（`<T: A | B>` 字段访问）现行编译器与 `spec_corpus` 全量核实**：
   - **编译器唯一实现处**：[`compiler/src/verify/decl_check/call_sig.ts:1228–1278`](../../../compiler/src/verify/decl_check/call_sig.ts#L1228-L1278)（`unifyTypeSetSlot` + `resolveTypeSetField`）与 [`compiler/src/verify/decl_check/member_access.ts:405–427`](../../../compiler/src/verify/decl_check/member_access.ts#L405-L427)（`checkFieldAccess`）。
   - **真实 CLI 实测（`53701647`）**：
     - 全候选含同名可见同型字段（`v.x`、`v?.x`、`inc(mut v.x)`、以及按 `T` 还原后的自指字段 `next: heap? A` vs `heap? B`）：全部退出码 `0`（零诊断）；
     - 任一候选缺失字段（`T: A | B`，`B` 无 `x`）或含非结构体候选（`T: A | i64`）：均退出码 `1`，精确单报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**；
     - 候选字段类型不一致（`i64` vs `bool`，或 `heap? A` vs `i64`）：均退出码 `1`，报 **`E0345_TYPE_MISMATCH`**；
     - 任一候选字段不可见：已有 `E0519-N38`/`N39`/`N40` 报 **`E0519_FIELD_NOT_VISIBLE`**。
   - **既有 `spec_corpus` 覆盖核查与缺口**：
     - 已有正例：`E0339-P40.jn`（`W<i64> | V2` 泛型实参代入）、`E0345-P99.jn`（方法与字段组合）、`E0519-P5/case.jn`（跨模块 `pub` 字段）；
     - 已有反例：`E0345-N368.jn`（字段类型不一致 `E0345`）、`E0519-N38`/`N39`/`N40`（字段不可见 `E0519`）；
     - **实测缺口**：`compiler/tests/spec_corpus/E0339/`（当前最大编号 `E0339-N198`、`E0339-P57`）**缺少**类型集形参 `<T: A | B>` 任一候选缺失字段 `x` 报 `E0339` 的独立单分支反例！按交接单要求，本单补齐 1 对正反例：`E0339-N199.jn`（候选缺失字段 `E0339`）与 `E0339-P58.jn`（全候选具同名可见字段，含非泛型入口 `good()` 在 `jrt` 实跑断言返回 `42`）。
   - **扫描新照出的基线既有 Minor（已领号登记 `D365`，本单不改编译器）**：
     - 实测 `fn set_x<T: A | B>(mut v: T, n: i64) -> void { v.x = n }` 在 `check.ts:2231–2234` 与 `call_sig.ts:1012–1015` 未接入 `resolveTypeSetField`，误报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（而同字段经 `inc(mut v.x)` 零诊断通过）。已按实施 SOP §4.3 经 `node tools/ledger_seq.ts alloc D 1 --task T-20261202-s2-8-3-next04-cross-sync` 领号登记至 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d365)（`D365`），不在本单扩单修改编译器；`next/01 §3.3` 精准表述为“表达式位置直接访问字段 `x.f`（含 `x?.f` 与 `mut x.f` 实参）”并注明左值直接赋值 `x.f = v` 尚未接入（`D365`），确保规范与编译器 100% 严丝合缝。

---

### 0.2 触点扫描与全仓核查（确认零平行状态表）

实际检索目录、文件与关键词/正则（供验收线同口径复核）：
- 检索目标卷：
  - `docs/design/specs/next/04_arena.md`
  - `docs/design/specs/core/00_memory_model.md`
  - `docs/design/specs/core/05_storage_classes.md`
  - `docs/design/specs/next/00_syntax_and_control_flow.md`
  - `docs/design/specs/next/01_traits_and_generics.md`
  - `docs/design/specs/next/08_diagnostics_registry.md`、`docs/design/specs/surface/02_modules_and_blueprint.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/ledger/spec_gap_ledger.md`
- 检索正则：
  - `D5` 扩口：`/🔬|待拍板|待裁定|待\s*dry-run|待用户裁定|待定/`
  - 陈旧措辞：`/MVP 准出前|全卷草案|独立评审重开|留 \`?S2\.3|待评审复核/`
  - 退役 `W0204` / 逃逸 `@safe`：`/W0204|逃逸须 \`@safe\`|逃逸出当前函数须|按 §4\.7 走 \`@safe\`|next\/04\s*§\s*4\.7/`
  - 冻结 `Vec` / 非平凡对象 / L0 免检残留：`/非平凡 arena 对象|冻结的只读|冻结只读|冻结.*Vec|须满足 §4\.1 免检/`
  - 退役 `E0706` / 幽灵 `arena fn` / `ArenaStorable` 未决：`/E0706/`、`/arena fn/`、`/ArenaStorable.*待|待用户裁定/`
- 编译器与语料检索目录：`compiler/src/verify/decl_check/`、`compiler/src/grammar/ebnf_sync.ts`、`compiler/src/diagnostics/registry_sync.ts`、`compiler/tools/spec_audit.ts`、`compiler/tests/surface/spec_audit_tests.ts`、`compiler/tests/spec_corpus/{E0339,E0345,E0519}/`。
- **确认零平行状态表 / 零模块级可变状态新增**：本单不修改任何编译器检查器/运行时源码，不新增任何模块级缓存或状态表（`E37` `state_guard.ts` 零增量）。

| 文件 | 角色与改动概要 |
| :--- | :--- |
| [`docs/design/specs/next/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) | 清理 4 处实质滞后条文（§1.1 L163/L168、§4.2 L390、§6.3 L526、§6.6 L568 `G-36`）、12 处 `D5` 标记与卷首/附录旧注记（含 L2 目标值与 `E41` 覆验注记）；规范化全部 9 个代码块（拆段#8 为 2 块，共 10 块），达成 **`D1=D2=D3=D3f=D5=0`**；成熟度保留“候选（同步条款已闭环，待 `S2.8-Z` 正式升格现行）”。 |
| [`docs/design/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) | 对齐 `P-07 §3.3`、`P-35`、`G-04`：更新 §1 L22、§3.2 L92、§4.1 L113–L115/L117/L119/L127–L128/L131/L133（删冻结 `Vec`、删 `W0204`、将 `arena T`/`arena str` 长寿宿主格由 `⚠️` 翻 `✅` 并注 `E0322`），清理 §7.2 L182、§11.3 A14 L503、§12.1 L580 的退役 `E0706`，更新附录 B #3 (L654) / #8 (L662) 落地注记。 |
| [`docs/design/specs/core/05_storage_classes.md`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) | 更新 Arena 卡片第 16 行（L152），将 `ArenaStorable`“待用户裁定”更新为已于 `P-33 §9` / `S2.3-1a` 关闭（`core/05` `D5` 清零）。 |
| [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) | 仅改 §6.1 L432（`Q5 = A`）：删去与 §1.7.1 `arena × fn = ❌ E0304` 矛盾的 `arena fn（🔬…）`（严禁触碰 §1.2、§1.5 与附录 A）。 |
| `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts` | 运行 `cd compiler && node src/jenny.ts grammar-sync` 自动刷新头部注释的 12 位 `sha256`（禁止手改；文法表/清单/注册表正文零字节变化；详见请验收线确认项 #1）。 |
| [`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) | §3.3 第 3 条补写 `G-46` 追认规则（`<T: A \| B>` 表达式位字段访问存在性 `E0339`、按 `T` 还原后类型一致 `E0345`、全候选可见性 `E0519`）。 |
| [`compiler/tests/spec_corpus/E0339/`](../../../compiler/tests/spec_corpus/E0339/) | 新增 `E0339-N199.jn`（类型集任一候选缺字段报 `E0339`）与 `E0339-P58.jn`（类型集全候选含可见同型字段，含 `good()` 实跑断言返回 `42`）。 |
| [`compiler/tools/spec_audit.ts`](../../../compiler/tools/spec_audit.ts) | `ZERO_DEBT_VOLUMES` 追加 `"docs/design/specs/next/04_arena.md"`。 |
| [`compiler/tests/surface/spec_audit_tests.ts`](../../../compiler/tests/surface/spec_audit_tests.ts) | 真实仓库零债自检用例补充断言 `next/04` 受控五维全 `0`（与 `next/07`、`next/05` 并列）。 |
| [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) | 将 `G-36`、`G-52`、`G-46` 更新为“已修，待验收”；`G-05` 追加 `S2.8-3` `next/04` 清零进展注记（仍待落地至 `S2.8-4` 关闭）。 |
| [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md) | §1 同步 `E15`（及 `E12`/`E16` 若增量变动）提交态实测基线。 |

---

### 0.3 改什么 / 不改什么

#### 改什么（逐文件清理清单）

1. **`docs/design/specs/next/04_arena.md` 逐行清理清单**：
   - **L3**：成熟度保留“候选”，改注 `候选（同步条款已闭环，待 S2.8-Z 正式升格现行；2026-10-25 第七轮批量裁定、08 号增量推演 0 🔴 后由草案升级；目录不代表成熟度，汇总见总索引 §2；2026-11-22 S2.3-0 合入 P-07 §3.3/§3.4 与 P-21 乙；2026-11-24 S2.3-1b/S2.3-1d 合入 P-35 全量落地）`（保留原相对链接指向 `docs/design/specs/README.md`）；
   - **L4 / L5 / L7 / L8 / L84 / L112 / L123**：将“留 `S2.3-1d`”过时注记统一更新为“已随 `S2.3-1d` 落地”（L5 同步加注 `W0204` 已由 `P-35` `S2.3-1d` 退役）；
   - **L9**：删去“**MVP 准出前编译器不实现本卷任何特性。本卷是评审与纸面推演对象，不是实现依据。**”，改写为同步条款已随 `S2.3-0`～`S2.3-3` 放开门禁并落地实现（待 `S2.8-Z` 正式升格现行）；
   - **L10**：删去“**全卷草案**”、“独立评审重开本卷条目”及“升现行前须完成全量纸面推演”，写明阶段 2b / W1–W8 / 36–37 号 / 39 号 / `P-35` 与 `S2.3` 实现均已闭环、仅待 `S2.8-Z` 正式升格现行，保留 L2 性能数字“目标值（待实测）”纪律；
   - **L18（`D5` #1）**：去掉残留 `🔬`，改写为回归前置条件均已随第七/八/九轮拍板与对端同步完成；
   - **L28 / L454**：去掉过时的“待评审复核” / “待评审复核与 dry-run 场景覆盖”；
   - **L52（`D5` #2）**：删去 `🔬 粒度待拍板，建议域级起步（附录第 6 条）。`，改注原粒度议题已由第七轮第 27/32 条及第八轮第 36 条关闭（附录 B 第 6 条）；
   - **L117（`D5` #3）**：删去末尾 `🔬`，改为“附录 D.7 / D.10 的多品牌议题已于第十二轮关闭（后随第十三轮 `P-35` 整体废止）”；
   - **L163 & L168（实质滞后 ①）**：删去“指针逃逸出当前函数须 `@safe` 申明（§4.7）”与“向上返回按 §4.7 走 `@safe` 协议”，改为“可自由跨函数返回与存储（`W0204` 已随 `P-35` 退役；局部必死域逃逸报 `E0322`，§4.7）”；
   - **L189–L201（段#0）**：删去过时 `@safe`、补最小桩（`AstNode`、`ParseError`、`count_nodes`）并升格为正式 `jenny`；
   - **L306（`D5` #4）**：删去 `🔬`，改写为“原‘头号对抗场景（`mut` 词法互斥边界）’议题已由第三轮裁定解决（附录 A）”；
   - **L318–L323（段#1）**：升格为正式 `jenny_decl`；
   - **L331–L339（段#2）**：补 `struct Node` 桩、L333 补齐 `: Node` 类型标注，升格为正式 `jenny`；
   - **L390（实质滞后 ②）**：删去“从非平凡 arena 对象派生的借用——视图（`val s: str = n.name`）……”，改为对齐 §4.2 现行口径的“从 `arena` 胖指针派生的借用——四类只读借用入口（`p.m(...)`/`(*p).m(...)`、`foo(*p)`/`foo(p.get()?)`/`p.get()?.m(...)`、局部只读绑定 `val r: T = p.get()?`、`arena str`/`arena []T`/`arena(mut) []T` 经 `*s`/`for x in s`/`s.get()?` 派生的只读视图）与 `get_mut()` 产出的局部可写借用——在其存活区间内持有域读者计数 `KR`；单次字段读取与整值复制槽位不持续持有；读者之间不冲突”；
   - **L443–L448（段#4）**：补 `struct Node { kind: i64 }`，标 `jenny expect=E0322`；
   - **L458–L476（段#5）**：补 `AstNode`（含 `title` 方法）、`ParseError`、`HashMap<K: NonView, V: NonView>` 最小桩，升格为正式 `jenny`；
   - **L526（实质滞后 ③）**：删去“（第八轮第 37 条：arena 内只有冻结的只读 `Vec`，§8.2）”，改为“（原第八轮冻结 `Vec` 已随 `P-07 §3.3.3` 裁撤，`Vec<U>` 统一按 `NeedsDrop` 报 `E0327`，§6.2/§8.2；arena 内动态列表改用 `arena []T` / `arena(mut) []T`，§6.6）”；
   - **L534–L545（段#6）**：删去 L540 过时 `@safe`；
   - **L568（实质滞后 ④，`G-36`）**：将“`s[i]` / `for x in s` 按位复制（须满足 §4.1 免检条件，否则 `E0329`）”改为“`s[i]` / `for x in s` 须在合法 `@safe("非空理由")` 覆盖下（否则报 `E0329`，§4.1；无前端 L0 免检）：`s[i]` 校验后按位复制元素，`for x in s` 登记 `active_slice_reads` 并持 `KR`、每趟按位复制元素（`P-35` Q3 / Q8）”；
   - **L573–L612（段#7）**：删去 L582 过时 `@safe`，L601 补齐 `: AstNode` 类型标注，升格为正式 `jenny`；
   - **L614–L621（段#8）**：拆分为 `jenny` 正例 `demo_stmt_safe_ok`（语句级 `@safe` 消警）与 `jenny expect=W0306` 反例 `demo_stmt_safe_warn`；
   - **L672（`D5` #5）**：删去 `🔬 消除率待实测`，改为“后端消除无误性已由 `E41`（`arena_elide_diff.ts`）覆验；消除率属 L2 目标值（待实测）”；
   - **L684（`D5` #6）**：标题 `不再待拍板` → `历史归档`；
   - **L691（`D5` #7）**：`（第二轮 🔬）` → `（第二轮议题）`；
   - **L704 & L706（`D5` #8、#9）**：标题 `### B. 待拍板（🔬 存续…）` → `### B. 历史议题与 L2 实测档清单（同步条款已全部关闭，编号稳定不重排）`，表头 `待拍板项` → `议题与收口状态`；
   - **L712（附录 B #5）**：L2 消除率指标标明“目标值（待实测）”，删去已随 `P-35` 过时的品牌标注校验义务表述，注明两类后端消除前提的无误性已由 `E41`（`arena_elide_diff.ts`）覆验；
   - **L724（`D5` #10）**：`API 形态与内部复用策略待拍板` → `原提案涉及 API 形态与内部复用策略（已关闭）`；
   - **L725（附录 B #22）**：`AST 节点复制成本留 S2.3 实测回填` → `AST 节点复制成本为 L2 目标值（待实测）`；
   - **L727（`D5` #11）**：`### C. 迁至 07 卷的 🔬` → `### C. 迁至 07 卷的历史议题`；
   - **L784（`D5` #12）**：`原 🔬 第 18 条` → `原议题第 18 条`（并注已随第十三轮 `P-35` 废止）。
2. **`docs/design/specs/core/00_memory_model.md`**：
   - §1 L22、§3.2 L92：删去 `W0204` 逃逸告警与“L0 静态分析只用于检查消除”旧措辞，对齐 `P-35`（`W0204` 退役、局部必死域 `E0322`、无 `@safe` 直访 `E0329`、`@safe` 直访 `ARENA_STALE_ACCESS`/`RUNTIME_BORROW_VIOLATION`、默认轨 `ArenaError.Invalid`/`ArenaError.Borrowed`、后端消除纯属优化）；
   - §4.1 L115：去掉“`Vec` 冻结只读”，改为 `❌ E0327`（均需析构；文本用 `arena str`，动态列表用 `arena []T` / `arena(mut) []T`，`P-07 §3.3.3` 裁撤冻结 `Vec`）；
   - §4.1 L113/L114/L117/L119（主矩阵 `arena T` 列）与 L127/L128/L131/L133（补充列 `arena str`）：将 `⚠️` 统一改为 `✅`（注明 `W0204` 已随 `P-35` 退役、自由存储，局部必死域逃逸报 `E0322`，见 `next/04 §4.7`）；
   - §7.2 L182、§11.3 A14 L503、§12.1 L580：清理已随 `G-04` 退役的 `E0706` 引用（L182/L503 移出现行码列举，L580 参照 L567/L583 改为退役划线行）；
   - 附录 B #3 (L654) 与 #8 (L662)：补齐 `S2.1`–`S2.3` / `P-35` / `P-20` 已落地注记（L654 删去“不带品牌逃逸须申明”）。
3. **`docs/design/specs/core/05_storage_classes.md` L152**：
   - 将 Arena 卡片第 16 行末尾“`ArenaStorable` 泛型检查是否转为签名标记特征待用户裁定”更新为已于 `P-33 §9` / `S2.3-1a`（2026-11-23）拍板为自动标记约束并落地，无剩余同步未决项。
4. **`docs/design/specs/next/00_syntax_and_control_flow.md` §6.1 L432 + `grammar-sync`（仅刷 sha256 头）**：
   - 删去 `arena fn（🔬 闭包 × Arena 语义单独立项，命名提案 §4.5）`，统一对齐 §1.7.1 `arena × fn = ❌ E0304`；
   - 运行 `cd compiler && node src/jenny.ts grammar-sync` 仅刷新 `jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts` 三份生成物第 3 行的 12 位 `sha256` 注释（验证正文 diff 为空）。
5. **`docs/design/specs/next/01_traits_and_generics.md` §3.3 + `spec_corpus/E0339/`**：
   - §3.3 第 3 条补写 `G-46` 追认规则（表达式位置 `<T: A | B>` 字段访问存在性 `E0339`、按 `T` 还原后类型逐位一致 `E0345`、全候选可见性 `E0519`；并注明赋值左值 `x.f = v` 尚未接入见 `D365`）；
   - 新增 `compiler/tests/spec_corpus/E0339/E0339-N199.jn`（候选缺字段报 `E0339`）与 `E0339-P58.jn`（全候选含可见同型字段，含 `good()` 在 `jrt` 实跑断言返回 `42`）。
6. **`compiler/tools/spec_audit.ts`、`compiler/tests/surface/spec_audit_tests.ts`、`docs/ledger/spec_gap_ledger.md`、`docs/design/specs/tests/regression_catalog.md`**：
   - `ZERO_DEBT_VOLUMES` 追加 `docs/design/specs/next/04_arena.md`；
   - `spec_audit_tests.ts` 真实仓库自检补充断言 `next/04` 五维全 `0`；
   - `spec_gap_ledger.md` 将 `G-36`、`G-52`、`G-46` 更新为“已修，待验收”，`G-05` 追加 `S2.8-3` 进展注记；
   - `regression_catalog.md` §1 同步提交态实测基线。

#### 不改什么

- 不修改任何编译器前端/后端/运行时源码（`compiler/src/frontend/`、`compiler/src/verify/`、`compiler/src/sema/`、`compiler/src/backend/`、`compiler/runtime/`）；
- 不触碰 `next/00` 的 §1.2 关键字表、§1.5 优先级表与附录 A EBNF 机读文法区；
- 不在本单修复基线既有 Minor [`D365`](../../ledger/compiler.md#d365)（`<T: A | B>` 赋值语句左值 `v.x = n` 未接入 `resolveTypeSetField`）；
- 不提前把 `next/04` 卷首成熟度改为“现行”，不翻转 `next/08` 诊断码状态列，不修改 `docs/design/specs/README.md`（留 `S2.8-Z`）；
- 不修改 `core/00` 中属于阶段 4 `raw T` / `next/06` 的合法 `D5` 留存项，不修改 `core/00` §2.2/§4.2 与本单无关的 `D1`（L55/L145）；
- 不修改 `next/07`、`next/05`、`next/03`。

---

### 0.4 必做失败关闭防线清单（Fail-Closed Checklist）

按规范真值源同步、交叉引用、示例代码断言、未决扫描、零债硬门禁与 `G-46` 语料消费点系统清点：

| 编号 | 触点 / 消费点 | 失败关闭动作（不静默放行） |
| :---: | :--- | :--- |
| **FC-1** | `next/00` → `ebnf_sync.ts`（`grammar-check` / `E1`） | 仅改 `next/00 §6.1 L432`（不碰 §1.2 / §1.5 / 附录 A），经 `grammar-sync` 同步后验证 `git diff` 在 3 份生成物中**仅包含第 3 行 12 位 `sha256` 注释变化**，49 关键字 / 14 优先级 / 142 产生式 / 特性注册表零漂移，`grammar-check` 退出码 `0`。 |
| **FC-2** | `next/08` / `next/09` / `library/builtin/`（`diag-check`、`attr-check`、`builtin-check`、`spec_audit:d2`） | 四项 `*-check` 全部退出码 `0`；改写 `next/04`、`core/00`、`core/05`、`next/00`、`next/01` 引用的所有诊断码与全名均通过 `D2` 校验，不引入未登记名或已退役现行误用。 |
| **FC-3** | `spec_audit.ts:d1`（全库交叉引用） | 保留 `next/04`、`core/00`、`core/05`、`next/00`、`next/01` 所有章节编号不变，全库 `D1` 严格 ≤ 基线 `20`（零新增），`next/04` `D1 = 0`。 |
| **FC-4** | `spec_audit.ts:d3`（`next/04` 全部 10 个代码块） | 全部 10 个代码块无一残留 `fragment` 规避检查：8 个正例块（含 `jenny_decl` 段#1 与段#8a）零诊断；段#4 标 `expect=E0322`、段#8b 标 `expect=W0306`，严格集合匹配（缺码/多码/错码即报 `D3`）；`next/04` 达成 `D3 = 0, D3f = 0`。 |
| **FC-5** | `spec_audit.ts:d5`（扩口未决扫描） | `next/04` 全文（原 `12` 条）、`core/05` 全文（原 `1` 条）对 `/🔬\|待拍板\|待裁定\|待\s*dry-run\|待用户裁定/` 命中数全部归 `0`；`next/00 §6.1 L432` 不再命中 `D5`。 |
| **FC-6** | `spec_audit.ts:ZERO_DEBT_VOLUMES` 硬门禁 + `spec_audit_tests.ts`（`E12`/`E15`） | `docs/design/specs/next/04_arena.md` 纳入 `ZERO_DEBT_VOLUMES`，无参及 `--json` 入口对 `next/07`/`next/05`/`next/04` 三卷任一受控维度（`D1/D2/D3/D3f/D5`）> 0 必以退出码 `1` 失败关闭；`spec_audit_tests.ts` 同步断言三卷全 `0`。 |
| **FC-7** | `spec_corpus/E0339/`（`G-46` 单分支语料锁，`E16`） | 新增单分支反例 `E0339-N199.jn`（任一候选缺字段精确单报 `E0339`）与近邻正例 `E0339-P58.jn`（全候选具同名可见字段，`// exec: driver` 配非泛型入口 `good()` 实跑断言 `get_x(a) + get_x(b) == 42`），与既有 `E0345-N368`/`E0519-N38..N40` 构成 `G-46` 三分流闭环。 |

---

### 0.5 探针维度与撤回变异计划（实施期 G2 / G4 执行）

1. **`spec_audit` 零债维度（`E12` / `E15`）**：
   - 真实仓库无参与 `--json` 运行 `node tools/spec_audit.ts`，断言退出码 `0`、`next/07` / `next/05` / `next/04` 三卷全部 `D1=D2=D3=D3f=D5=0`、`core/05` `D5=0`、全库 `D1 <= 20`（预期全库 `D3 19→13`、`D3f 28→27`、`D5 69→55`）。
2. **`G-46` 语料覆盖维度（`E16`）**：
   - `E0339-N199.jn`（候选缺字段 → `E0339`）、`E0339-P58.jn`（全候选同名可见同型字段 → 零诊断 + `jrt` 返回 `42`），叠加既有 `E0339-P40`（泛型实参代入）、`E0345-N368`（字段类型不一致 → `E0345`）、`E0345-P99`、`E0519-N38..N40`/`P5`（可见性 → `E0519`）。
3. **撤回变异（导出副本上做，每刀必红）**：
   - **M1（交接单完成标准 #3）**：在导出副本恢复 `next/04` 任一过时 `@safe`（如段#6 L540，触发 `W0307`），确认 `cd compiler && node tools/spec_audit.ts` 退出码 `1` 且 stderr 输出 `[ZERO_DEBT]`（`E15` 变红）；
   - **M2**：在导出副本把 `next/04` 段#8b 的 `expect=W0306` 改错为 `expect=E0322`（或向 `next/04` 恢复一条 `🔬` 标记），确认 `node tools/spec_audit.ts` 退出码 `1`（`E15` 变红）；
   - **M3**：在导出副本篡改 `next/00` §6.1 后不跑 `grammar-sync`，确认 `node src/jenny.ts grammar-check` 退出码 `1`（`E1` 变红）。

---

### 0.6 影响面预测（`impact-predict`）

本单不修改任何编译器检查器代码，仅新增 2 条 `spec_corpus/E0339` 语料文件，既有语料诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

1. **改 `next/00 §6.1 L432` 同步运行 `grammar-sync` 刷新 3 份生成物头部 `sha256` 注释**：
   - **依据**：交接单“用户已定 #3”要求删除 `docs/design/specs/next/00_syntax_and_control_flow.md` §6.1 L432 的 `arena fn（🔬…）`，“完成标准 #2”要求四个 `*-check` 全部退出码 `0`；但 `compiler/src/grammar/ebnf_sync.ts:488 & 1014–1031` 对整份 `next/00` 计算 SHA-256 前 12 位并做全文件精确比对，因此改动 §6.1 后不跑 `grammar-sync` 则 `grammar-check` 必挂。按 [`docs/rules/git_commit.md`](../../rules/git_commit.md#L119) §7（“只改规范、生成物仅 sha 变化时，跟 `docs(spec)` 走，见 `f49e50f`。这三份文件不手改”），拟在实施期运行 `grammar-sync` 仅刷新 `jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts` 三份文件第 3 行的 12 位 `sha256` 注释（确认正文零变更），请核对线确认此工程口径覆盖交接单 §2 的字面限制。
2. **`next/08` `E0345` 判定列是否顺手补半句 `G-46` 索引**：
   - **依据**：[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-46` 待论证要点曾提“并同步 `next/08` `E0345`”，而交接单“用户已定 #3”与“§1 要做什么”仅点名改 `next/01 §3.3`、未列 `next/08`。实查 `registry_sync.ts:173–217` 确认 `next/08` 第 6 列（判定）不进入 `registry.gen.ts`（`diag-sync` 生成物零字节变化），且 `E0345` 定义处已含 `next/01 §3.3`。请核对线确认：默认严守交接单清单不触碰 `next/08`，还是允许顺手在 `E0345` 判定列末尾将“各候选签名不一致”扩写为“各候选同名方法 / 关联函数签名或同名字段类型不一致（`next/01 §3.3`，`D298` / `G-46`）”？

---

## 需留意事项（告知）

1. **新登记基线既有 Minor 台账 `D365`**：第 0 步核查 `G-46` 现行编译器行为时实测发现，类型集泛型形参 `<T: A | B>` 上所有候选均含同名可见同型字段时，表达式位 `v.x` / `v?.x` / `inc(mut v.x)`（走 `member_access.ts:407` `resolveTypeSetField`）均零诊断，但赋值语句左值 `v.x = n` 在 `check.ts:2231` 与 `call_sig.ts:1013` 未接入 `resolveTypeSetField` 而误报 `E0339`。已按实施 SOP §4.3 经 `ledger_seq.ts` 领号登记至 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d365)（`D365`），本单不修改编译器源码；`next/01 §3.3` 已按第 0 步核对补充 #3 写为第 1 条的例外（限定表达式位 `x.f` / `x?.f` / `mut x.f` 实参），并用中性措辞注明赋值左值 `x.f = v` 现行仍按第 1 条报 `E0339`、是否放开另由 `D365` 跟踪。
2. **按第 0 步核对补充 #2 与实施 SOP §4.3 完成 1 项同触点连带修复**：在 [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md#L126) `E0345` 行第 6 列（判定说明）末尾补半句 `G-46` / `next/01 §3.3` 字段类型不一致索引，不动码号、全名、级别、状态列，不动 `E0339` 行；`compiler/src/diagnostics/registry.gen.ts` 零字节变化，`diag-check` 退出码 `0`。
3. **改 `next/00 §6.1` 后经 `grammar-sync` 仅刷新 3 份生成物头部 sha256 注释（按核对补充 #1 放行）**：实测 `git diff 8a5626f4..1b584505` 对三份生成物各仅 1 行增 / 1 行删（`compiler/GRAMMAR_CHECKLIST.md:4`、`compiler/src/grammar/jenny_grammar.spec.ts:3`、`compiler/src/syntax/index.gen.ts:3`，均为 `516835907524` → `76c39adf0626`），正文零字节变化。
4. **`G-46` `spec_corpus` 缺口已补齐**：新增 `compiler/tests/spec_corpus/E0339/E0339-N199.jn`（类型集候选 `B` 缺字段 `x` 精确单报 `E0339`）与 `E0339-P58.jn`（全候选同名可见同型字段 `v.x`/`v?.x`/`mut v.x` 实参，`good()` 实跑断言 `42`），与既有 `E0345-N368`/`P99`、`E0519-N38..N40`/`P5` 构成三码闭环。
5. **`G-05` 阶段推进不关闭**：本单将 `next/04` 清零并纳入 `ZERO_DEBT_VOLUMES` 后，`G-05` 保持“待落地”状态（仅追加 `S2.8-3` 进展注记），留待 `S2.8-4` 清零 `next/03` 后统一关闭。

---

## 流程摩擦

1. **交接单 §2“不改四个 `*-sync` 生成物”与“改 `next/00 §6.1` 且 `grammar-check` 退出码 0”存在工具链口径冲突**（已于第 0 步上报，实施期按核对补充 #1 放行口径完成，本轮不重复上报）：`ebnf_sync.ts` 对整份 `next/00` 计算 sha256 写入三份生成物头部注释，已通过 `grammar-sync` 仅刷新头部 sha 注释解决。

---

## 1. 实施记录（遵循第 0 步设计卡与核对补充 #1～#6）

### 1.1 提交清单

| 提交短哈希 | 类型 | 内容概要 |
| :---: | :--- | :--- |
| `8f490071` | `docs(tasks)` | 第 0 步设计卡落盘 + 新登基线既有 Minor [`D365`](../../ledger/compiler.md#d365) |
| `1b584505` | `docs(spec)` | 主变更实现：`next/04` 清理与 9 段规范化（拆段#8 为 2 块）+ `ZERO_DEBT_VOLUMES` 与 `spec_audit_tests.ts` 锁死 + `core/00`/`core/05`/`next/00 §6.1`/`next/01 §3.3`/`next/08 E0345` 跨卷对齐 + `grammar-sync` 仅刷 sha256 头 + `E0339-N199/P58` 语料 + `spec_gap_ledger.md` 与 `regression_catalog.md` 更新 |

### 1.2 第 0 步核对补充落实逐条核对

1. **核对补充 #1（`grammar-sync` 仅刷新三份生成物头部 sha256 注释）**：
   - 仅修改 `docs/design/specs/next/00_syntax_and_control_flow.md` §6.1 L432（未碰 §1.2、§1.5、附录 A）；
   - 运行 `cd compiler && node src/jenny.ts grammar-sync`，实测三份生成物 diff 行数：
     - `compiler/GRAMMAR_CHECKLIST.md`：`+1 / -1`（仅第 4 行 `516835907524` → `76c39adf0626`）；
     - `compiler/src/grammar/jenny_grammar.spec.ts`：`+1 / -1`（仅第 3 行 `516835907524` → `76c39adf0626`）；
     - `compiler/src/syntax/index.gen.ts`：`+1 / -1`（仅第 3 行 `516835907524` → `76c39adf0626`）；
   - 合计 `+3 / -3` 行，正文零字节变化，`grammar-check` 退出码 `0`。
2. **核对补充 #2（SOP §4.3 连带修复 `next/08` `E0345` 判定列）**：
   - 仅修改 `docs/design/specs/next/08_diagnostics_registry.md:126` `E0345` 行第 6 列末尾，追加“或表达式位置直接访问同名字段各候选字段类型不一致（`next/01 §3.3`，`D298` / `G-46`，2026-11-28 / 2026-12-02）”；不动码号、全名、级别、状态列，不动 `E0339` 行；`registry.gen.ts` 零变更，`diag-check` 退出码 `0`。
3. **核对补充 #3（`next/01 §3.3` 措辞防矛盾与中性表述）**：
   - 第 1 条加回指“（类型集约束形参 `<T: A | B>` 的表达式位字段投影例外见本节第 3 条）”；
   - 第 3 条明确写成“本节第 1 条的例外”，限定表达式位 `x.f`、`x?.f`、`mut x.f` 实参，并对左值赋值 `x.f = v` 采用中性措辞“现行仍按本节第 1 条报 `E0339_UNKNOWN_MEMBER_OR_METHOD`，是否放开另由编译器台账 `D365` 跟踪”，零 `D5` 关键词。
4. **核对补充 #4（`next/04 §6.6` `G-36` 补齐写入情形）**：
   - 明确覆盖：① 直接对 `arena []T` / `arena(mut) []T` 的 `s[i]`、`for x in s`、`s[i] = v`、`s[i].f = v` 及单元素 `mut` 借用均须合法 `@safe("非空理由")`（否则 `E0329`，无前端 L0 免检），`for x in s` 登记 `active_slice_reads` 并持 `KR`；② 经 `s.get_mut()?` 得到的局部绑定 `m` 上 `m[i] = v` / `m[i].f = v` 及单元素 `mut` 借用走默认轨无需 `@safe`。
5. **核对补充 #5（`core/00` `E0706` 退役注记与矩阵提示）**：
   - L182、L503 移出 `E0706` 并注明原 `E0706` 已随 2026-11-22 `G-04` 退役、由 `E0709`（非 async 访问闭包返回禁视图）与 `E0704` 完整覆盖；L580 参照 L567/L583 改为退役划线行并注明码号不复用；
   - §4.1 矩阵 `arena T` / `arena str` 各格翻 `✅` 时均保留“访问须 `get()?` 或 `@safe` 直访（next/04 §4.1）”提示；未动 `heap T` 行 `guard borrow T` 列 `⚠️` 及表头图例。
6. **核对补充 #6（撤回变异 M2 定死）**：已按要求将段#8b（拆分后段#9）`expect=W0306` 改为 `expect=E0322` 并实测退出码 `1`，详见 §3.3。

---

## 2. 必做失败关闭防线清单落点对照（G4）

| 编号 | 落点（文件:行号） | G4 提交态验证结论 |
| :---: | :--- | :--- |
| **FC-1** | `docs/design/specs/next/00_syntax_and_control_flow.md:432`；`compiler/GRAMMAR_CHECKLIST.md:4`、`compiler/src/grammar/jenny_grammar.spec.ts:3`、`compiler/src/syntax/index.gen.ts:3` | 三份生成物仅头部 sha 注释行各 `+1/-1`；`E1 grammar-check` 退出码 `0`（零漂移）；M3 撤回变异退出码 `1`。 |
| **FC-2** | `docs/design/specs/next/08_diagnostics_registry.md:126` 及 5 卷规范 | `E2 diag-check`、`E3 attr-check`、`E26 builtin-check`、`E15 D2` 全为 `0` 违例。 |
| **FC-3** | 5 卷规范全部章节号保持不变 | `E15 D1 = 20`（与基线 `20` 严格相等，零新增）；`next/04` `D1 = 0`。 |
| **FC-4** | `docs/design/specs/next/04_arena.md` 全部 10 个代码块（段#0–#9，零 `fragment`） | 8 个正例块零诊断，段#4 `expect=E0322`、段#9 `expect=W0306` 严格匹配；`next/04` `D3 = 0, D3f = 0`；M1 / M2 撤回变异均退出码 `1`。 |
| **FC-5** | `docs/design/specs/next/04_arena.md` 全文、`docs/design/specs/core/05_storage_classes.md:152`、`docs/design/specs/next/00_syntax_and_control_flow.md:432` | `next/04` `D5 = 0`（原 12）、`core/05` `D5 = 0`（原 1）、`next/00` §6.1 不再命中 `D5`（全库 `D5 69 → 55`）。 |
| **FC-6** | `compiler/tools/spec_audit.ts:30-34`、`compiler/tests/surface/spec_audit_tests.ts:251-265` | `ZERO_DEBT_VOLUMES` 锁死 `next/07`/`next/05`/`next/04` 三卷；无参 & `--json` 均退出码 `0`；`E12` 31/31 全过。 |
| **FC-7** | `compiler/tests/spec_corpus/E0339/E0339-N199.jn`、`compiler/tests/spec_corpus/E0339/E0339-P58.jn` | `E16 spec_corpus --strict` 2939 条（run `2917/2917` 通过）；`E0339-P58.jn` `jenny run --fn good` 实跑 `pass`。 |

---

## 3. 验证实测记录

### 3.1 G2 先红实测（实现前加入零债门禁与语料）

- `cd compiler && node tools/spec_audit.ts`：退出码 **`1`**，精准报告 `docs/design/specs/next/04_arena.md` **19 条** `[ZERO_DEBT]` 违例（`D3=6, D3f=1, D5=12`）；
- `cd compiler && node tests/surface/run_tests.ts`：退出码 **`1`**（30/31 通过，第 31 项真实仓库零债自检按预期失败）；
- `cd compiler && node tools/spec_corpus.ts --only E0339`：255 条命中，run `254/254` 通过；`node src/jenny.ts run tests/spec_corpus/E0339/E0339-P58.jn --fn good`：`✓ good：pass`。

### 3.2 G4 提交态导出副本全量回归（提交 `1b584505`）

在 `git archive HEAD` 干净导出副本执行 `(cd "$D/compiler" && node tools/regress.ts && node tools/regress.ts --catalog)`：

- **全量 `regress.ts`**：**45 / 45 项全部通过**（总耗时 280.8 秒）：
  - `E1` 文法真值源：`grammar-check` 通过，零漂移；
  - `E2` 诊断登记：`diag-check` 通过（144 码 / 28 别名 / 26 panic 名）；
  - `E3` 属性登记：`attr-check` 通过（11 属性）；
  - `E12` 表面基线：**31 / 31** 通过；
  - `E15` 规范审计：退出码 `0`，**183 条**（`D1 20、D2 0、D3 13、D3f 27、D4 68、D5 55`；`next/07`、`next/05`、`next/04` 三卷全部 `D1=D2=D3=D3f=D5=0`）；
  - `E16` 规范语料：**2939 条**（run `2917/2917` 通过，gap 18，known 4，128/128 码覆盖）；
  - `E19` 类型检查：`tsc 0 错误`；
  - `E23` 参考执行·差分：接受且干净 617，健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`；
  - `E24` 差分模糊：健全性缺陷 `0（内存）/ 0（类型）`，审计缺陷 `0`；
  - `E26` 内建登记：`builtin-check` 通过（56 类 / 3 错误 / 50 常量 / 511 方法）；
  - `E37` 模块级状态守卫：16/16 一致；`E41` Arena 检查消除差分对抗：75 例分歧 0；`E42` 形式化预言机差分：`predicate 120/120, matrix 198/198 (formal_lags=0)`。
- **`regress.ts --catalog`**：出处 310 个 ID，清单 310 个 ID，一致。

### 3.3 G4 撤回变异实测（提交 `1b584505` 导出副本，3/3 全红）

| 编号 | 变异动作（在 `git archive HEAD` 副本上执行） | 验证命令 | 实测退出码与摘要 |
| :-: | :--- | :--- | :--- |
| **M1** | 在 `next/04` 段#6 `fn intern_ident` 前恢复过时 `@safe("返回的 arena str 属于调用方持有的 arena")` | `cd "$D/compiler" && node tools/spec_audit.ts` | 退出码 **`1`**（`[ZERO_DEBT] docs/design/specs/next/04_arena.md:561 [D3] 段#6 干净解析但语义诊断 1 :: L566 W0307_UNUSED_SAFE_ATTR`） |
| **M2** | 将 `next/04` 段#8b（拆分后段#9）围栏 `expect=W0306` 改为 `expect=E0322` | `cd "$D/compiler" && node tools/spec_audit.ts` | 退出码 **`1`**（`[ZERO_DEBT] docs/design/specs/next/04_arena.md:651 [D3] 段#9 expect 断言不符 :: 期望=[E0322] 实得=[W0306_ARENA_MUT_SLICE_NARROWING]`） |
| **M3** | 篡改 `next/00 §6.1` L432 后不运行 `grammar-sync` | `cd "$D/compiler" && node src/jenny.ts grammar-check` | 退出码 **`1`**（报 3 份生成物头部 sha256 漂移：`jenny_grammar.spec.ts`、`index.gen.ts`、`GRAMMAR_CHECKLIST.md`） |

---

## 4. 修法性质汇总与没做 / 交接

- **实现提交**：`1b584505`（第 0 步设计卡 + `D365` 登记：`8f490071`）
- **声称关闭的台账与达成项**：
  - `G-36`、`G-52`、`G-46`：已更新为“已修，待验收”（待验收线独立验收后标“已验收”）；
  - `G-05`：已追加 `S2.8-3` `next/04` 清零进展注记，仍保持“待落地”至 `S2.8-4` 四卷全清后关闭；
  - `next/04` 全部 15 处类①旧标与实质滞后条文清理、全部 9 段（拆分后 10 段）规范化并纳入 `ZERO_DEBT_VOLUMES`（受控五维全 `0`）；`core/00`、`core/05`、`next/00 §6.1`、`next/01 §3.3`、`next/08 E0345` 跨卷同步与 `E0339-N199/P58` 补齐。
- **修法性质汇总**：
  - **根本**：全部（5 项：直接修正各规范卷真值源条文与示例、由 `ZERO_DEBT_VOLUMES` 硬门禁锁死零回退、`grammar-sync` 自动同步真值源 sha、`E0339` 独立单分支语料锁死）；
  - **补丁**：0 项；**临时措施**：0 项（无新增/退役临时措施）；
  - **补丁指标**：本单未修改 `compiler/src/` 语义、降级或后端通道源码，按实施 SOP §4.1 第 4 条不适用 `patch_census.py`。
- **已知未做的内容（按交接单 §2 边界）**：
  - 未修改编译器源码，基线既有 Minor `D365`（类型集字段赋值左值 `v.x = n`）留后续排期；
  - 未提前翻转 `next/04` 卷首成熟度为“现行”或翻转 `next/08` 诊断码状态列（留 `S2.8-Z`）。
- **结论**：🔎 **自检通过，待独立验收**。
