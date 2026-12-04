# 编译器重构立项：表驱动架构 + 完整 EBNF 门禁解析（M1 前置计划）

> **状态**：v0.7（2026-10-28 M2 计划裁定采纳：C3 开工；后端从 C3 拆出为 C3b / M2b，见 §4）
> **输入依据**：
> - 用户裁定（2026-10-21 对话）："先用完整的 EBNF 来解析，deferred 特性先不实现；按 14 卷的架构方案迭代编译器；原有编译器代码已归档，按新架构重新实现"
> - 旧 14 卷 [`docs/design/archive/v2.0/specs/14_compiler_architecture_and_design.md`](../../design/archive/v2.0/specs/14_compiler_architecture_and_design.md)（表驱动语法真值源 + Surface/Core 双层 AST 架构）
> - 完整文法：[`docs/design/next/specs/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A（ISO EBNF，deferred 产生式带徽章）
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
  - `grammar/`：`jenny_grammar.spec.ts`（关键字/算符/门禁 tier 表）+ `ebnf_sync.ts`（EBNF 真值源解析与漂移校验 + 清单/注册表生成，见 §3.1）；
  - `syntax/`：**可插拔语法特性目录**（见 §3.2）——每个特性一个子目录，导出统一 `SyntaxFeature` 接口对象；`index.gen.ts` 为生成式注册表（由 `ebnf_sync` 重新生成，禁止手改）；
  - `frontend/`：`span.ts` / `fence_extractor.ts` / `lexer.ts`（含 ASI 状态机）/ `surface_ast.ts` / `rd_parser.ts`（递归下降 + 表驱动 Pratt，**骨架只消费 `syntax/` 注册表，无特性硬编码**）/ `ast_printer.ts` / `feature_gate.ts`；
  - `hir/`：`core_ast.ts` / `desugar.ts`（`@spin` 扩展器 deferred 至 M3 后评审）；
  - `sema/`：`symbol_table.ts` / `typecheck.ts`（双向推导 + 无损拓宽格）；
  - `verify/`：`ownership_checker.ts` / `view_origin_checker.ts` / `effect_inferencer.ts` / `bounds_prover.ts`（朴素区间代数，不上 SMT）；
  - `mir/`：`raii_weaver.ts`（LIFO 织入）；`monomorphize.ts`（单态化，字典传递 deferred）；
  - `backend/`：`c99_types.ts` / `c99_codegen.ts` / `harness_codegen.ts`；
  - `spindle/` 包管理轨 **deferred**（MVP 不含包管理，`allow_effects` 暂以模块旁注文件承载，M3 前裁定）。

### 3.1 语法清单生成（`compiler/GRAMMAR_CHECKLIST.md`，用户裁定 2026-10-21）

语法表是唯一数据源，`ebnf_sync` 附带生成 **`compiler/GRAMMAR_CHECKLIST.md`**——每特性一行，直观展示实现状态（与 `library/std/CHECKLIST.md` 四阶闭环纪律同构）：

| 列 | 内容 |
| :--- | :--- |
| 特性 / 产生式 | EBNF 产生式名 ↔ 语法表条目双向对齐（漂移即标红） |
| `tier` | `mvp` / `vnext`（门禁状态） |
| 实现状态列 | Lexer / Parser / Printer / Desugar / TypeCheck / Ownership / Codegen / 正反例语料，逐列 ✅/⬜ |
| 验证 | 关联的正反例语料文件与最近通过状态 |

配套命令 `node compiler/src/jenny.ts grammar-check`：重新生成清单并与现文件比对，漂移或状态倒退即非零退出（纳入 C5 门禁）。清单是**生成物**，禁止手改。

### 3.2 可插拔语法特性架构（生成式注册表，用户裁定 2026-10-21）

**目标**：新增/修改语法特性不改编译器骨架，只往 `syntax/` 目录插入新 TS 文件。

**设计权衡**：运行时动态 `import()` 插件会击穿法则四（判别联合 + `assertNever` 编译期穷尽锁）——动态注册使 TypeScript 无法在编译期发现未处理的 `kind`。故采用**生成式注册表**：文件级动态（插文件即生效）、类型级静态（类型安全与穷尽检查全保留）。

- **特性模块契约**：`syntax/<feature>/index.ts` 导出统一 `SyntaxFeature` 对象：

```ts
export interface SyntaxFeature {
  readonly name: string;                    // 与语法表条目一一对应
  readonly tier: "mvp" | "vnext";           // 门禁标记（feature_gate 的数据源）
  readonly tokens?: TokenSpec[];            // 词法层贡献（新关键字/符号）
  readonly prattHooks?: {                   // 表达式层：Pratt nud/led 钩子
    readonly nud?: Record<string, NudHandler>;
    readonly led?: Record<string, LedHandler>;
  };
  readonly declParser?: DeclParseHandler;   // 顶层声明解析（按首关键字分发）
  readonly stmtParser?: StmtParseHandler;   // 语句解析
  readonly desugar?: DesugarHandler;        // Surface → Core 映射
  readonly typecheck?: TypeCheckHandler;    // sema 分支
  readonly ownership?: OwnershipHandler;    // verify 分支
  readonly codegen?: CodegenHandler;        // backend 分支
  readonly corpusDir?: string;              // 正反例语料目录
}
```

- **骨架零硬编码**：`rd_parser.ts` 的表达式层是纯 Pratt 查表（按 token 查注册表 nud/led）；声明/语句层按首关键字分发到特性模块；sema/verify/backend 各 Pass 同样按节点 `kind` 查注册表分发；骨架中**不允许出现任何 `if (kw === "match")` 式特性硬编码**；
- **注册表生成**：`ebnf_sync` 扫描 `syntax/*/index.ts` 重新生成 `syntax/index.gen.ts`（静态 `import` 列表 + 特性总表 + tier 门禁表 + `GRAMMAR_CHECKLIST.md`），新增特性 = 建目录 + 跑生成器，骨架 0 行改动；
- **穷尽性兜底**：特性模块内对自有节点类型的 `switch` 尾部仍放 `assertNever`；注册表生成时校验每个特性的 `name` 与语法表/EBNF 产生式一一对应，孤儿特性或缺失实现列在清单上直接可见。

**明确的非目标**：不做运行时热插拔（编辑器/LSP 场景暂无需求）；特性模块间禁止互相 import（依赖只能通过 Core AST 节点类型传递）。

## 4. 里程碑映射（对齐 MVP 计划 §4，细化编译器侧）

| 阶段 | 内容 | 准出红线 |
| :--- | :--- | :--- |
| **C1 前端**（M1 前置） | `grammar/` + `frontend/` 全部；完整 EBNF 可解析；`feature_gate` 门禁生效 | ① `seed_10` 十模块 `.jni`/`.jn` 100% 解析为 Surface AST；② `parse(print(ast)) ≡ ast` 往返恒等；③ `ebnf_sync` 校验语法表与附录 A 零漂移；④ deferred 构造正反例（用 `^T{...}` 等写反例，100% 拦截） |
| **C2 语义底座**（M1 主体） | `hir/` + `sema/` + `verify/ownership_checker.ts`；三态参数/状态机/RAII | M1 准出：E0101–E0108、E0201/E0211/E0214 正反例 100% 拦截 / 0 误报 |
| **C3 视图检查**（M2） | `view_origin_checker` + K-1 两层摘要 | M2 准出按 [M2 计划](./m2_view_borrow_plan.md) §1（E0202/03/07 + §4.6 三场景正反例 + K-1 语料） |
| **C3b 后端**（M2b） | `backend/` C99 生成 + `bounds_prover` 雏形 | M2b 准出：seed_10 子集端到端编译运行（2026-10-28 M2 计划 Q1 拆出；35 号 A2-P3、A8-P2） |
| **C4 错误与副作用**（M3） | Tier-1 错误通道 + `effect_inferencer` + 产物元数据 + `uncheck`/BoundsProver | M3 准出：E0106/E0204/E0711 正反例；Tier-1 冒烟 |
| **C5 门禁与基准**（M4） | `--fuzz`/故障变异注入/`--ai-json` 诊断输出 + seed_10 六指标实测 | M4 准出按 MVP 计划 §5 |
| **M5 / M6**（vNext，MVP 之后） | 内存模型底座与异步执行域的承担组件 K-2 至 K-7（K-1 属 M2 / C3 后续切片），见 §8 | 见 §8.1；不得绕过 K5 与 M1–M4 门禁 |

## 5. 开工顺序

C1 拆四个递增切片，每片可独立验收：

1. **C1.1** `grammar/` 语法表 + `ebnf_sync.ts`（先建真值源闭环：解析附录 A EBNF → 生成关键字/算符表 → 校验一致 → 生成 `GRAMMAR_CHECKLIST.md` 与 `syntax/index.gen.ts` 注册表骨架）；
2. **C1.2** `lexer.ts` + `span.ts` + `fence_extractor.ts`（ASI 状态机 + `.jni` 围栏提取行号映射；token 流由注册表聚合各特性 `tokens` 贡献）；
3. **C1.3** `rd_parser.ts` + `surface_ast.ts` + `syntax/` 首批特性模块（骨架只消费注册表；全量 EBNF → Surface AST）；
4. **C1.4** `ast_printer.ts` + `feature_gate.ts` + C1 准出验收（往返恒等 + 门禁正反例 + seed_10 全解析 + `grammar-check` 零漂移）。

C2 准出红线不变（E0101–E0108、E0201、E0211、E0214 正反例 100% 拦截 / 0 误报）。内部分四个递增切片。**C2.1、C2.2、C2.3、C2.4 已落地（2026-10-22）**，日志见 [`../log/2026-10-22_c2_1_ownership_slice.md`](../../log/2026-10-22_c2_1_ownership_slice.md)、[`../log/2026-10-22_c2_2_syntax_diagnostics.md`](../../log/2026-10-22_c2_2_syntax_diagnostics.md)、[`../log/2026-10-22_c2_3_cfg_raii.md`](../../log/2026-10-22_c2_3_cfg_raii.md)、[`../log/2026-10-22_c2_4_m1_gate.md`](../../log/2026-10-22_c2_4_m1_gate.md)。C2 准出红线达成。不开工 C3–C5：

1. **C2.1 调用点三态进文法 + 直线所有权**（已落地）。附录 A 回填 `f(mut x)` / `f(own x)` / `val y = own x`（内联进既有 `Arg` 与 `UnaryExpr`，产生式总数保持 106）。Surface 增加 `CallArg.mode` 与 `OwnExpr`。`hir/desugar.ts` 集中做 M1 子集脱糖；`SyntaxFeature` 的 desugar/typecheck/ownership 钩子本片仍是 `unknown`（特性模块与 `hir/` 若在种类未稳定时互指，会和注册表形成环）。钩子拆回另定；C2.2 不拆。`verify/ownership_checker.ts` 做符号表与直线状态：E0106 / E0201 / E0211 / E0214。验收是直线正反例语料，外加 seed_10 冒烟（检查器不抛；诊断只计数，不要求为零）。
2. **C2.2 禁用语法与 ensures**（已落地）。E0101–E0105、E0107、E0108。E0106 仍是 C2.1 的只读修改检查。不新造诊断码。
3. **C2.3 CFG 汇合、覆写三步、LIFO RAII**（已落地）。`if` / `match` 的移交汇合到分支之后；`while` / `for` 的回边消费报 E0201。覆写先算右值。块出口、`return` 按声明逆序静默析构仍 Alive 的 NeedsDrop。§4 借用绑定、视图与 E0207 留 C3。
4. **C2.4 seed_10 收成 M1 准出**（已落地）。不改检查器算法，不改文法，不改 seed 源。门禁在 `compiler/tests/sema/m1_gate.ts`。
5. **C2.5 独立评审修复切片**（第一档 + 第二档，已落地 2026-10-22）。依据 [`../tests/2026-10-22_c2_independent_review.md`](../../tests/2026-10-22_c2_independent_review.md)：修 B1 判空崩溃；裁定并修复发散边/短路建模（M1–M3）；修四类漏报（M4 FnSig 返回类型 / M5 标号 / M6 管道 / M7 枚举负载）；测试加固。配对键缺陷（M8/M9）与 Minor 体验项留 C3。

**C2.5 实现口径（写死，避免和评审报告及 C2.1–C2.4 口径打架）**：

- **B1**：`ownership_checker.ts` 的 `lookup()` 判空统一为 `=== null`，全文件审查同类判空。对未声明绑定赋值不崩溃、不产生所有权诊断（符号解析归 C3 前的既有分工）。未声明标识符负例进 `m1_gate`（断言：检查器不抛）。
- **发散边**（废除 C2.3 口径"`?` 与 `?? return` 不单建失败边"）：`raise e` 消费 `e`（同 `return` 的消费语义）后该路径发散——从内到外静默析构仍 Alive 的 owned NeedsDrop（同 `return`），不参与汇合投票。`?? return e` / `?? break [:label]` / `?? continue [:label]` 建模为条件发散边：失败边消费 `e` 后发散或按标号跳转（参与对应汇合/回边规则），成功边不消费右侧、直接继续。
- **短路**（废除 C2.1 起 `BinaryExpr` 一律 `seq` 的线性化）：`&&` / `||` 的右操作数在克隆态求值，与"右操作数未求值"的落空边按无 `else` 的 `if` 同规则汇合；条件位置的真/假出边分别携带"右侧已求值/未求值"状态进 `then` / `else` 分支。汇合规则不变（任一未发散路径 Moved → 汇合 Moved）。
- **M4**：`FnSig` 补返回类型；`inferType` 吃已知被调的返回类型（含方法调用）。未知被调 / 推导不出的仍按 TrivialCopy（C2.1 防误报口径不变）。
- **M5**：脱糖保留 `break` / `continue` 标号；`jumpLoop` 按标号解析目标循环，无标号取最内层（现状不变）；标号未匹配任何外层循环标签按 E0105 语法诊断，不新造码。
- **M6**：管道 `|>` 的左操作数按被调函数第一个参数的 mode 消费（首参 `own` → 移交、`mut` → 要求可变绑定、只读 → 借用）；被调未知跳过（不误报）；其余管道实参照旧检查。
- **M7**：`desugarModule` 登记 `EnumDecl` / `ErrorDecl`；`classify` 递归穿透变体负载（负载含 `*T` 或 UniqueMove → 枚举按 UniqueMove，含 NeedsDrop → NeedsDrop）；递归类型用 visited 集合防死循环；查不到的名字仍 TrivialCopy。
- **测试加固**：删两处恒真断言（`m1_gate.ts:76` / `syntax_tests.ts:52`）；未配对 E0108 从只打印改为断言 `> 0`；补岛语义（`mask` / `uncheck` / 闭包）、`catch` 臂汇合、词法级 E0105 路径的锁定测试；每个修复项补正反例。
- **准出**：原 12 码正反例一条不退化；新增正反例全过；seed_10 配对诊断仍为 0、未配对 E0108 仍 > 0；检查器对全语料不抛。
- **不做**：M8/M9 配对键收口（留 C3 签名对账）；Minor 体验项（E0201 三要素诊断、E0108 span 锚定、`while let` 引导、`defer` 收码）；泛型字段实参替换；字段级 `own` 二次移交。不新造诊断码（标号未匹配走 E0105）。不改文法、不改 seed 源，产生式总数保持 106。不开工 C3–C5。

**C2.5 实施裁定（2026-10-22 落锤）**：评审 M3 探针（`if flag && take(own p) {}` 后 `use(p)`）经复核**不构成误报**——在 C2.3 写死汇合规则（任一未发散路径 Moved → 汇合 Moved，已有锁定测试）下，条件移交后在汇合点使用必须报 E0201，与 `if flag { take(own p) }` 同语义（同 Rust 条件 move）；评审的"误报"定性假设了路径敏感的存活性，与本语言刻意的保守汇合（soundness 入 L0、completeness 入 L2）冲突。短路分支建模仍按口径落地（正确处理右操作数含发散边的形态，如 `a && (b ?? return x)`），但该探针形态照报 E0201 并锁为门禁行为。

**C2.1 实现口径（写死，避免下一片重开）**：

- 复用解析器对附录 B.2 第 6、7 条的保守消歧，不另写一套。
- 只读形参 / 只读 `self`：`owned = false`。对它写 `own` 报 E0211；UniqueMove 的 `val y = x` 报 E0211 且不把源标成 Moved；SharedValue 的复制是 retain，源保持 Alive；赋值报 E0106。
- `mut` 形参 / `mut self`：可以赋值。不能 `own`（E0211）。自由函数的 `mut` 实参必须是可变绑定；`*T` 上的 `mut self` 改的是 pointee，壳不必是 `var`（core/02 §2.5）。
- `own` 形参 / `own self` / 合法接到值的本地绑定：`owned = true`。对 UniqueMove 或 SharedValue 写 `own` 标 Moved；TrivialCopy 的 `own` 是复制，不标 Moved。
- 自由调用：缺 `mut`、多写 `mut` 报 E0106；缺 `own`、把 `own` 传给非 `own` 形参报 E0211。解析不到的被调跳过模式检查（不误报）。方法调用 `v.m()` / `p.m()` 的接收者模态来自 `self` 声明，调用点不再写 `own` / `mut`。
- `return` 一个 NeedsDrop 且调用方真正拥有的绑定会消费它，不必写 `own`。已 Moved 再使用只报 E0201，不叠加 E0211。
- 自定义 `drop(own self)` 的结构体：字段全是平凡值时它仍是 NeedsDrop。本片把它判成 UniqueMove，使 `val y = x` 走 E0211，避免复制后双析构。非 drop 结构的字段级 `own` 不追踪、不报错；drop 结构在 drop 体外 `own x.field` 报 E0214，drop 体内允许。
- `if` / `while` / `for` / `guard` / `mask` / `uncheck` / `match` 的体内用克隆的作用域栈：里面的移交不外溢。这是 C2.3 之前的下近似，单分支移交后汇合点的使用本片抓不到。直线语料上检查器是可靠的。循环前已经移交的绑定，循环体内能看见。
- 未解析的具名类型按 TrivialCopy，避免对 seed 里尚未建全的名字误报 E0211。`*T` 即使 pointee 未声明也是 UniqueMove。`Vec` / `String` 按类型名归类。`str` / `[]T` 本片按描述符的 TrivialCopy 处理（E0207 留 C3）。
- 不实现 E0216、视图来源、效果推导、C99、`@spin`。不新造 E0110/E0111 之类的码。

**C2.2 实现口径（写死，避免和 C2.1 / 论文口径打架）**：

- 不新造诊断码。E0106 仍是 C2.1 的只读修改检查。形式化表里相邻的 `E0106_MISSING_TRY_OPERATOR` 是旧原型的可失败调用检查，本片不实现。
- 禁用形不回填成合法产生式。`&` 仍是按位与，产生式总数保持 106。`a & b` 与 `&&` 不报 E0101。
- **E0101_FORBIDDEN_REF_SYNTAX**：类型位置、形参位置、表达式前缀上的 `&` / `&mut`，覆盖 `&T`、`&mut T`、`&self`、`&mut self`、`&*T`、`&^T`、`&expr`。命中后剥掉 `&` 和紧跟的 `mut` 再继续解析，避免连锁语法错误。按位 `&` 走既有中缀，不进这条。
- **E0102_FORBIDDEN_LET_BINDING**：语句开头的 `let`（含 `let mut`）和 `if let`。按 `val` 与普通 `if` 条件恢复。不把别的标识符当成 `let`。
- **E0103_FORBIDDEN_RUST_CAST_AS**：表达式中缀 `x as T`。不报 `import c "..." as name`，不报 `.as<T>()` / `.try_as<T>()`。恢复成既有 `CastExpr`。
- **E0104_MISSING_FUNCTION_IMPLEMENTATION**：同目录同茎的 `.jni` 与 `.jn` 都解析成功时才配对。`jenny_decl` 与单块 `jenny` 里的 `pub fn` / `pkg fn`，在 `.jn` 没有同键函数体则报。键是 `Owner.name`（`impl` 目标路径末段；`impl Trait for T` 用 `T`）或自由函数名。trait 方法不要求本模块给出函数体。`jenny_test` 不参与配对。没有兄弟文件的片段不报。
- **E0105_JNI_PARSE_ERROR / E0105_JN_PARSE_ERROR**：词法与语法诊断按路径后缀打码，原文保留。E0109 仍是 E0109。带 E0105 的段不跑语义。
- **E0107_FORBIDDEN_RUST_OPTION_RESULT**：类型位置的类型名最后一段恰好是 `Option` 或 `Result`。不报 `EvalResult` 这类更长的名字，不报 `ok(...)` / `some(...)` / `err(...)`。
- **E0108_MISSING_ENSURES_FIELD_MUTATION**：按形式化 §6.1 第 3 条与诊断表，不按论文 §3.3 的反向检查。`pub fn` 且形参为 `mut self`，函数体里对 `self` 的字段或下标做赋值或复合赋值，并且该函数自己和配对蓝图都没有任何 `ensures`，才报。私有函数、`pkg fn`、只读 `self`、没有这类赋值的，不报。有任意一条 `ensures` 即通过：不检查它是否点名被改字段，也不做全路径覆盖。论文口径（有 `ensures` 但某分支没赋值）和只经 `self.method()` 间接改字段，本片不报。不做 SMT / `QF_LIA`。
- `view struct`、生命周期、三元、`#if` 不单独立码。`loop` / `defer` 今天不是关键字，`loop { }` 会按结构体字面量解析，本片不把它收成新的诊断。`++` / `--` 这类非法记号仍走 E0105。
- 诊断放在 `verify/syntax_checker.ts`。`SyntaxFeature` 钩子保持 `unknown`。不实现 E0216、视图、效果推导、C99、`@spin`。不开工 C2.3。
- seed_10 冒烟：解析仍须零诊断；E0107 必须为零。E0104 与 E0108 只计数。配对时蓝图上的 `ensures` 算数；只看 `.jn` 时契约在蓝图上，E0108 会响，这不是误报。本片计数不是 C2 准出。

**C2.3 实现口径（写死，避免和 C2.1 的岛式下近似打架）**：

- 不新造诊断码。汇合与回边只报已有的 E0201；织入的 `drop` 不报诊断。
- **分支汇合**：`if` / `match` / `guard` / `catch` / `@spin if` 的每条臂在克隆栈上检查。`return` 的臂不参与汇合。没有 `else` 的 `if`、`guard`、`catch` 有一条隐式落空路径，状态等于进入分支时。有 `else` 的 `if` 和 `match` 没有这条隐式路径。任一未发散路径末是 Moved，汇合后就是 Moved（Alive 的那条路径在末尾被静默 drop）。全部 Alive 则汇合后 Alive。
- **循环回边**：`while` / `for` 体正常落到回边，或 `continue`，若把进入循环时仍 Alive 的外层 NeedsDrop 留成 Moved，在循环处报 E0201，并把该绑定标成 Moved。`break` 不是回边；它和零次迭代做同样的汇合，不另报一条回边诊断。循环后的使用若踩到这个 Moved，再报 E0201。
- **`return` 不穿出循环**。循环可以零次执行，`return` 只结束那一条路径。两臂都 `return` 时，分支之后的代码不再检查。
- **覆写三步**：根赋值先求值右值。右值用 `own` 把左值消费掉时，不再析构旧值，然后把左值标回 Alive（`s = f(own s)`）。进入赋值前已经 Moved、右值又撞上它并报了错的，不复活。字段赋值不复活根绑定。
- **LIFO**：块退出、`break`、`continue` 时，该块里仍 Alive 的 owned NeedsDrop 按声明逆序标成 Moved。`return` 先消费返回值，再从内到外对所有层做同样的静默析构。已经 Moved 的跳过，避免和显式 `x.drop()` / `own` 双重释放。平凡值、非 owned 的借用形参不析构。用户 `drop` 体内的字段第二阶段仍不追踪字段状态，E0214 规则不变。
- `mask` / `uncheck` / 闭包仍是 island，体内移交不外溢。`for` 的元素绑定不建（借用绑定留 C3）。`for own` 的容器在循环前按 cond 上的 `own` 移交。`?` 与 `?? return` 不单建失败边。循环外的 `break` / `continue` 忽略。
- 不实现视图、FrozenByView、E0202、E0207、E0216。seed_10 冒烟仍只要求检查器不抛、解析零诊断；所有权诊断只计数。

**C2.4 实现口径（写死，避免把未配对 E0108 或 C3 诊断算进准出）**：

- 不新造诊断码，不改 `ownership_checker` / `syntax_checker` / 文法。产生式总数保持 106。`SyntaxFeature` 钩子保持 `unknown`。不改 `benchmarks/seed_10/` 源文件。不开工 C3–C5。
- 准出码是 E0101、E0102、E0103、E0104、E0105_JN、E0105_JNI、E0106、E0107、E0108、E0201、E0211、E0214。每个码一条反例必须含该码，一条近邻正例必须不含该码。正例可以含另一条正确诊断（只读 `self` 改字段是 E0106，不是 E0108）。
- 两条已知非目标继续不报，并写进门禁当正例：有 `ensures` 但单分支没赋值；只经 `self.method()` 改字段。E0216、E0202、视图、FrozenByView、E0207 不在本准出。
- seed_10 按 `jenny check` 的同目录同茎配对。20 个文件必须退出码 0（解析零诊断、E0109 为零、配对后准出码为零）。只喂 `.jn`、不带蓝图时的 E0108 继续打印，不要求为零，不算误报。
- 既有正反例一条不放宽。`syntax_tests` 里已经数出来的配对 E0104 / E0108 从“只打印”改成必须为零。

**seed_10 迁移预判（C1.2 后实扫，20 个 `.jn`/`.jni` 文件）**：现行语法漂移三类——`usize` 9 文件（MVP 已统一 `i64`）、`invariant { }` 块形式 10 文件、`pub enum XxxError` 11 文件（MVP 铁律：错误类型必须 `pub error`）。**已裁定（2026-10-21，C1.4 前置落锤）**：`invariant` 块形式高频出现（10/20），证明它是自然创作形态——附录 A 已增补 `InvariantBlock = "invariant" , "{" , { Expr } , "}"` 表面糖（语义 = 各表达式合取，产生式总数 105→106），不迁移该形态；`usize`/`pub error` 两类按 MVP 裁定迁移源文件（C1.4 借 `ast_printer` 验证迁移后往返恒等）。

## 6. 待裁定项

1. ~~vNext 00 卷两个 `【待裁定】`~~ **已裁定落锤（2026-10-21）**：优先级层级矛盾按 EBNF 分层（`&&` 紧于 `||`、`??` 紧于 `|>`，§1.5 表已修订为 14 级）；`match` 臂分隔符 = `->`（与 MVP core/02 一致，与闭包单行体 `=>` 区分）。两项已回填 [`next/specs/00`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.5/§5.2/附录 B；
2. ~~**E0109 码号**~~ **已裁定（2026-10-21）**：deferred 门禁诊断 = **`E0109_DEFERRED_FEATURE_NOT_IN_MVP`**，`fix_recipe` 指明替代写法或 deferred 状态；
3. **`@spin` 扩展器排期**：MVP 计划保留现有 `format` 等扩展，但新编译器无任何 `@spin` 实现积累；建议 C4 后单独评审（本计划不含）。

## 7. 风险

| 风险 | 缓解 |
| :--- | :--- |
| 附录 A EBNF 标注"待推演"，实现中暴露文法摩擦 | 按两阶段迭代纪律：发现即回填规范（追认流程），`ebnf_sync` 保证同步；C1 准出④的往返恒等是最强回归网 |
| 可插拔架构过度工程化（特性模块接口过早固化，真实需求出现时返工） | `SyntaxFeature` 接口在 C1 只实现 tokens/prattHooks/declParser/stmtParser 四个钩子，desugar/typecheck/codegen 钩子随 C2/C3 按需加入接口（接口本身也是数据驱动演进的） |
| 注册表生成器自身成为单点故障（生成错误静默扩散） | `grammar-check` 双向校验（EBNF ↔ 语法表 ↔ 注册表 ↔ 清单四方一致），纳入 C5 门禁 |
| `fence_extractor` 行号映射与 Markdown 围栏变体（` ```jenny ` 兼容）边界情况多 | C1.2 切片内建 fuzz 语料（畸形围栏/嵌套反引号/CRLF） |
| ASI 状态机与 Pratt 解析在 `??`/`|>` 低优先级右操作数上的交互（`a ?? b \|> f()`） | 依赖 §6 裁定 1 落锤后在语法表中固化优先级，附专項正反例 |
| TypeScript 判别联合在大型联合类型上 `switch` 性能/编辑器体验 | 节点 kind 用字符串字面量 + `const` 断言，必要时按层拆分联合（Surface/Core 本就分层） |

## 8. vNext 内存模型承担组件（K0 C5 判据 (d)，2026-10-28）

> **依据**：[K0 C5 落地映射计划](./k0_c5_landing_plan.md) §4、§8.3 裁定；公理见 [K0 第 4 版](../../design/memory/k0_memory_axioms.md) §5。正反例在 [35 号语料](../../design/specs/tests/35_k0_axiom_examples.md)。
> **记号**：本节的“C5”指 K0 §1 的完备性判据第 5 条（公理映射闭合），与 §4 的编译器阶段“C5 门禁与基准”无关。
> **约束**：M5 / M6 只是排期名称，不能绕过 K5 联合核对与 M1–M4 的 MVP 门禁提前开工。组件的诊断码按 C5 计划 §8.2 在 K5 后登记，本节写的是草案号（D-1 至 D-10）或现行码。

### 8.1 里程碑

| 里程碑 | 内容 | 前置 | 准出（实现验证） |
| :--- | :--- | :--- | :--- |
| **M2 / C3 后续切片** | K-1 两层视图流摘要，紧跟 §4 的 `view_origin_checker` | C3 视图检查器 | 35 号 §5.1“M2 / K-1”一栏 4 条：A4-P2、A4-N3 实跑；A4-P3 → A4-N4 两次构建比对得 D-4（登记后） |
| **M5 vNext 内存模型底座** | K-2、K-4、K-5、K-6：`gc` / arena / 句柄 / `shared` 回归所需的类型谓词、守卫、计数与运行时 | M4 准出；K5；next/03 卷首回归前置条件 ① | 35 号 §5.1“M5”一栏 13 条语料实跑 + 8 条运行时用例（A13-R2、R3、R5、R6、R7、R9、R10、R11）通过；K-6 原型通过 next/03 卷首前置条件 ②。不含任何 `async`、`FiberLocal`、`@tls` 语料，M5 可独立收口 |
| **M6 vNext 异步与执行域** | K-3、K-7：`async` / `Fiber` / `fiber.scope` 与 `FiberLocal` / `ThreadLocal` 回归 | M5 准出（K-2、K-4、K-6） | 35 号 §5.1“M6”一栏 23 条语料实跑 + 5 条运行时用例（A13-R1、R4、R8、R12、R13）通过 |

### 8.2 组件

| # | 组件 | 承担公理 | 里程碑 | 依赖 | 输入 | 输出 | 35 号语料 |
| :-: | :--- | :--- | :-: | :--- | :--- | :--- | :--- |
| K-1 | 两层视图流摘要（`FlowImpl`） | A4、A6、A12 | M2 | C3 `view_origin_checker` | 函数体内的 `Origin` 计算结果；签名契约（`In` / `Place` 令牌，K1） | 每函数的 `FlowImpl` 摘要（构建产物）、缓存依赖键、发布时“实现不超出契约”的校验；经 `dyn` / 函数值 / 类型形参约束调用时改用 `FlowContract` 并在诊断中注明；D-4 告警（上游 `FlowImpl` 扩大） | A4-P2、A4-N3、A4-P3、A4-N4 |
| K-2 | 类型良构谓词与禁钩子检查 | A6、A10、A12、A14 | M5 | C2 类型分类（`classify`）；`hir/` 类型声明 | 类型声明与字段类型的结构归纳；next/01 封闭表；存储构造器；非树宿主检查点以 K0 第 4 版 §5.3 A12 受限宿主表为准（M-K5-03） | 每类型谓词表 `IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop`，供 C3、K-3、K-4、K-5、K-7 查询；诊断 `E0213`、`E0327`、`E0335`（D-6 改口径）、D-1 | A6-N3、A10-N1、A12-N1 |
| K-3 | 异步降级 | A3、A7、A13 | M6 | K-1、K-2；C3 借用区间与 C3b 后端 | `async fn` HIR；借用区间与视图 Live（C3）；`FrameBorrows`（K-1） | `async mut` 原地借用的区间（打包入帧起，到持有 `Fiber` 被消费止，含 `own` 移交后的新持有者）；帧布局与打包；出借帧固定计数的插桩（M-H1-01）；经 `gc` 路径的借用实参在 `FrameBorrows` 中记调用方见证锚定根 `{w}`（M-K5-05）；取消协议 (a′) 的展开表；诊断 `E0106`（区间内访问出借位置）、`E0712`（D-7 扩到一切地址引用）、`E0222`、`E0224`、`E0706` | A3-N8、A3-N9、A3-P3、A3-P4、A7-N1、A7-N2、A7-P1、A9-N4、A9-N5、A9-P3、A12-N2、A12-P1、A13-N1、A13-P1、A13-R1、A13-R12 |
| K-4 | 隐式守卫生成、guard 释放织入与静态消除 | A9、A10、A11、A15 | M5 | K-2；C2 σ 自动机（guard 的析构点）；C3 路径分类；K-6 的见证 ABI | 借用路径分类（全所有权 / 视图 / 共享）；各卡片第 8 行的消除条件；F-4 白盒足迹登记（卡片 §5.3）；σ 给出的 guard 析构点（`return`、`?`、`raise`、`break` / `continue`、分支汇合、`own` 易主、`rcheck` 围栏出口） | KA / KB / KR 守卫与写检查点的插桩；在每个运行析构的出口恰好一次释放 guard（A10）；E-1 至 E-3 消除；arena 直接访问证明；诊断 `E0215`、`E0322`、`E0323`–`E0325`、`E0329` | A9-N1、A9-P1、A10-P1、A11-N1、A15-N1、A15-P1 |
| K-5 | 引用计数织入与根登记 | A16 | M5 | K-2；C2 σ 自动机（`own` 易主）；C3b 后端 | `MayContainStrongGc` / `NeedsDrop`；σ 状态转移；安全点位置 | `retain` / `release` 插桩（`own` 零计数易主）；影子帧与复合根登记；`trace_fn` / `detach_fn` 描述符 | A16-P1、A16-N1 |
| K-6 | 运行时库（C99） | A11、A13、A16 | M5 | K-4、K-5 的插桩 ABI；挂接 next/03 卷首“阶段 2：C99 运行时原型” | 守卫、计数、根登记的调用约定 | 托管堆与后备追踪；arena 表、句柄表与代际退役；域结束七步与 K7 三层续点；故障 `RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、D-8（`REFCOUNT_OVERFLOW`）、`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS`；错误 `ArenaError`、`HandleError` | A10-P1、A11-P1、A11-N2、A15-P1、A16-N1；A13-R2、R3、R5、R6、R7、R9、R10、R11（M5）；A9-N3、A13-R1、R4、R8、R12、R13 随 M6 验证 |
| K-7 | 可变全局根访问 | A9、A14 | M6 | K-2（`DomainBound`）；K-3（投递入口）；K-6（槽状态） | `FiberLocal` / `ThreadLocal` 键与访问闭包；访问摘要（访问 API §9.3） | 槽状态检查（E-1′）与登记省略（E-2′）；同键重入可判即拒（E-3′，D-2）；`AccessDomainLocal` 推导事实（M-CD-01）；擦除点并入域局部推导事实、`heap fn` / `heap dyn` 的 `Send` 构造点证明加查（M-K5-06，推导集部分由 C4 `effect_inferencer` 承担）；`@tls` 与 `FiberLocal` 的封闭与逆序析构；诊断 `E0704`（D-9 变体）、`E0713`、D-2 | A9-N2、A9-P2、A9-N3、A14-N2、A14-N3、A14-N4、A14-P2、A13-R4、A13-R8、A13-R13；`FiberLocal` 门禁见 35 号 F-3 |

核心层（A1–A8）的承担组件是 §4 的 C2、C3、C4，不在本表；A2 构造事务与 A8 默认下标检查的运行级用例由 C3b 后端（M2b）承接（35 号 A2-P3、A8-P2）。A10 的“σ 跟踪的持有者、每个运行析构的出口恰好释放一次”由 C2 σ 自动机（析构点）与 K-4（释放织入）共同承担，K-2 只承担 `TreeOnly` 宿主限制（`E0335`），K-6 只维护表项计数。各里程碑的语料归属以 [35 号](../../design/specs/tests/35_k0_axiom_examples.md) §5.1 为唯一出处。
