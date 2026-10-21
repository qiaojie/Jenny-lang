# 编译器重构立项：表驱动架构 + 完整 EBNF 门禁解析（M1 前置计划）

> **状态**：v0.1（2026-10-21 创建）
> **输入依据**：
> - 用户裁定（2026-10-21 对话）："先用完整的 EBNF 来解析，deferred 特性先不实现；按 14 卷的架构方案迭代编译器；原有编译器代码已归档，按新架构重新实现"
> - 旧 14 卷 [`docs/design/archive/v2.0/specs/14_compiler_architecture_and_design.md`](../design/archive/v2.0/specs/14_compiler_architecture_and_design.md)（表驱动语法真值源 + Surface/Core 双层 AST 架构）
> - 完整文法：[`docs/design/next/specs/00_syntax_and_control_flow.md`](../design/next/specs/00_syntax_and_control_flow.md) 附录 A（ISO EBNF，deferred 产生式带徽章）
> - [MVP 计划](./mvp_minimal_verifiable_plan.md)（M1–M4 里程碑、准出指标、§7 风险表）

---

## 1. 评估结论：14 卷方案可行，需三处按 MVP 裁定改写

**结论：可以按该方案迭代编译器。** 四大架构法则（语法真值表驱动 / Surface→Core 双层 AST / `.jni`+`.jn` 统一解析 + Printer 双向 / 判别联合 + `assertNever` 穷尽锁）正是为"语法高频演进、编译器秒级同步"设计的，与当前"规范先走、编译器跟随、数据驱动迭代"的路线完全契合。归档的 TypeScript 原型停留在 Phase C0（行级正则转译），参考价值在于模块划分与既有测试语料，**代码全部新写**。

但 14 卷写于 v2.0 旧模型下，三处必须改写：

| 旧设计 | MVP 裁定后的新设计 |
| :--- | :--- |
| 语法表 `jenny_grammar.spec.ts` 是真值源，规范文档靠 `spec_sync` 对齐 | **方向反转**：vNext 00 附录 A 的 ISO EBNF 是唯一真值源；`ebnf_sync.ts` 机械解析 EBNF 文本，**生成/校验**语法表（关键字表、优先级表、产生式清单）——顺带收口结论报告 Q9（单一真值源生成机制） |
| `effect_checker.ts` 按签名 `effects [...]` 声明集校验（11 维） | 改为**推导器**：全量推导效果集，检查点仅模块边界 `allow_effects`，推导结果写入编译产物元数据；标签集 6 个；死锁检查从硬错误改为三层诊断架构（编译期层保留 E0705/E0706，锁序降级 W0708） |
| 准出基线 = 89 模块零退化 | 基线已随归档失效。新基线 = **`benchmarks/seed_10/` 十模块 + MVP 规范各卷附录的 E-code 规范性正反例语料**（对接 MVP 计划 §5 准出指标 1/4） |

## 2. 核心机制：完整 EBNF 解析 + 产生式级特性门禁（Feature Gate）

用户裁定"完整 EBNF 解析、deferred 不实现"的落地方式：

1. **文法层全量**：Lexer/Parser 按附录 A 完整 EBNF 实现，`^T{...}`、`.await`、`iter fn`、`dyn`、`delegate`、`*fn`/`^fn` 等 deferred 构造**全部可解析为 Surface AST 节点**（保证文法演进时前端零返工，且 `migrate-syntax`/`spec-sync` 能处理全量语料）；
2. **门禁层单点**：每条产生式/构造在语法表中携带 `tier: "mvp" | "vnext"` 标记；独立的 `feature_gate.ts` Pass 在 desugar 前遍历 Surface AST，遇 `vnext` 节点报 **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**（码号待裁定，见 §6），`fix_recipe` 指明替代写法或 deferred 状态；
3. **数据驱动升级**：一个特性从 deferred 毕业 = ① 语法表翻 `tier` 标记 ② 实现对应 desugar/sema/backend 分支（`assertNever` 穷尽锁自动标出所有待补 `case`）③ 补充正反例语料。规范演进 → EBNF 修订 → `ebnf_sync` 标出语法表漂移 → 单行修复。

## 3. 技术栈与目录

- **语言/运行时**：TypeScript（判别联合 + `assertNever` 是法则四的载体）on Node `v24.15.0` 原生 TS 执行，零外部依赖（延续归档原型技术栈，降低工具链风险）；
- **新代码落盘 `compiler/src/`**（归档原型在 `compiler/archive/`，只读参考）：
  - `grammar/`：`jenny_grammar.spec.ts`（关键字/算符/门禁 tier 表）+ `ebnf_sync.ts`（EBNF 真值源解析与漂移校验）；
  - `frontend/`：`span.ts` / `fence_extractor.ts` / `lexer.ts`（含 ASI 状态机）/ `surface_ast.ts` / `rd_parser.ts`（递归下降 + 表驱动 Pratt）/ `ast_printer.ts` / `feature_gate.ts`；
  - `hir/`：`core_ast.ts` / `desugar.ts`（`@spin` 扩展器 deferred 至 M3 后评审）；
  - `sema/`：`symbol_table.ts` / `typecheck.ts`（双向推导 + 无损拓宽格）；
  - `verify/`：`ownership_checker.ts` / `view_origin_checker.ts` / `effect_inferencer.ts` / `bounds_prover.ts`（朴素区间代数，不上 SMT）；
  - `mir/`：`raii_weaver.ts`（LIFO 织入）；`monomorphize.ts`（单态化，字典传递 deferred）；
  - `backend/`：`c99_types.ts` / `c99_codegen.ts` / `harness_codegen.ts`；
  - `spindle/` 包管理轨 **deferred**（MVP 不含包管理，`allow_effects` 暂以模块旁注文件承载，M3 前裁定）。

## 4. 里程碑映射（对齐 MVP 计划 §4，细化编译器侧）

| 阶段 | 内容 | 准出红线 |
| :--- | :--- | :--- |
| **C1 前端**（M1 前置） | `grammar/` + `frontend/` 全部；完整 EBNF 可解析；`feature_gate` 门禁生效 | ① `seed_10` 十模块 `.jni`/`.jn` 100% 解析为 Surface AST；② `parse(print(ast)) ≡ ast` 往返恒等；③ `ebnf_sync` 校验语法表与附录 A 零漂移；④ deferred 构造正反例（用 `^T{...}` 等写反例，100% 拦截） |
| **C2 语义底座**（M1 主体） | `hir/` + `sema/` + `verify/ownership_checker.ts`；三态参数/状态机/RAII | M1 准出：E0101–E0108、E0201/E0211/E0214 正反例 100% 拦截 / 0 误报 |
| **C3 视图与后端**（M2） | `view_origin_checker` + `backend/` C99 生成 + `bounds_prover` 雏形 | M2 准出：E0202/03/07 + §4.6 三场景正反例；seed_10 子集端到端编译运行 |
| **C4 错误与副作用**（M3） | Tier-1 错误通道 + `effect_inferencer` + 产物元数据 + `uncheck`/BoundsProver | M3 准出：E0106/E0204/E0711 正反例；Tier-1 冒烟 |
| **C5 门禁与基准**（M4） | `--fuzz`/故障变异注入/`--ai-json` 诊断输出 + seed_10 六指标实测 | M4 准出按 MVP 计划 §5 |

## 5. 开工顺序

C1 拆四个递增切片，每片可独立验收：

1. **C1.1** `grammar/` 语法表 + `ebnf_sync.ts`（先建真值源闭环：解析附录 A EBNF → 生成关键字/算符表 → 校验一致）；
2. **C1.2** `lexer.ts` + `span.ts` + `fence_extractor.ts`（ASI 状态机 + `.jni` 围栏提取行号映射）；
3. **C1.3** `rd_parser.ts` + `surface_ast.ts`（全量 EBNF → Surface AST）；
4. **C1.4** `ast_printer.ts` + `feature_gate.ts` + C1 准出验收（往返恒等 + 门禁正反例 + seed_10 全解析）。

## 6. 待裁定项

1. ~~vNext 00 卷两个 `【待裁定】`~~ **已裁定落锤（2026-10-21）**：优先级层级矛盾按 EBNF 分层（`&&` 紧于 `||`、`??` 紧于 `|>`，§1.5 表已修订为 14 级）；`match` 臂分隔符 = `->`（与 MVP core/02 一致，与闭包单行体 `=>` 区分）。两项已回填 [`next/specs/00`](../design/next/specs/00_syntax_and_control_flow.md) §1.5/§5.2/附录 B；
2. **E0109 码号**：deferred 门禁诊断的码号与措辞（`E0109_DEFERRED_FEATURE_NOT_IN_MVP` 提议，C1.4 前落锤）；
3. **`@spin` 扩展器排期**：MVP 计划保留现有 `format` 等扩展，但新编译器无任何 `@spin` 实现积累；建议 C4 后单独评审（本计划不含）。

## 7. 风险

| 风险 | 缓解 |
| :--- | :--- |
| 附录 A EBNF 标注"待推演"，实现中暴露文法摩擦 | 按两阶段迭代纪律：发现即回填规范（追认流程），`ebnf_sync` 保证同步；C1 准出④的往返恒等是最强回归网 |
| `fence_extractor` 行号映射与 Markdown 围栏变体（` ```jenny ` 兼容）边界情况多 | C1.2 切片内建 fuzz 语料（畸形围栏/嵌套反引号/CRLF） |
| ASI 状态机与 Pratt 解析在 `??`/`|>` 低优先级右操作数上的交互（`a ?? b \|> f()`） | 依赖 §6 裁定 1 落锤后在语法表中固化优先级，附专項正反例 |
| TypeScript 判别联合在大型联合类型上 `switch` 性能/编辑器体验 | 节点 kind 用字符串字面量 + `const` 断言，必要时按层拆分联合（Surface/Core 本就分层） |
