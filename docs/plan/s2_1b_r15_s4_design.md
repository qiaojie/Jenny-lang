# R15 S4 设计：Surface / Core 分层（纯重构）

> **状态：** 📝 草案。先由 antigravity 独立评审（[`T-20261106-r15-s45-review`](../handoff/T-20261106-r15-s45-review.md)），再交用户确认（计划 §4：S4 开工前设计文档和检查清单要经用户确认）。
> **作者：** `claude-acceptance`，2026-11-06。
> **依据：**
> - [不收敛报告](../tests/2026-11-05_s2_1b_3_convergence_report.md) §9.1（裁定一，第一步）；
> - [R15 计划](./s2_1b_r15_structural_plan.md) §2 第 4、5、8 条，§3 Q1、Q6，§4 S4 行，§6 影响面，§7 S4 专用验证；
> - [S5 设计](./s2_1b_r15_s5_design.md)：S4 的接口要为 S5 留位置。
> - **开工条件：** 标签 `r15-s3-accepted`。比对基准就是这个标签的提交态。
> - **代码数字：** 都是 `r15-s0-accepted`（`8280a9e`）上的实测。S2、S3 落地后会有变化，开工时实施方按 G0 重测。

## 1. 目标与不做

**目标：**
1. 新 Core 成为中后端唯一的输入。`resolver`、`type_id`、`decl_check`、`predicates`、`type_wellformed`、`bounds_prover`、`effect_inferencer`、`gen` 都读新 Core，不再读 Surface。
2. 语法糖在一处去掉：括号、管道、字段简写、不变式块等只在 `core/lower.ts` 里处理，下游不再手写剥壳。
3. 旧 `hir/core_ast.ts`、`hir/desugar.ts` 收进 `verify/borrow_cfg/`，作为 `ownership_checker` 的内部借用控制流表示，输入改成新 Core。
4. **行为零差异：** 全部输入集上，诊断码、位置和 `jrt` 结论与 `r15-s3-accepted` 逐条相同（§5）。

**不做：**
- 不改任何语言规则、诊断文案、真值源和生成物。
- 不给 Core 节点加 `ty` 和 `coerce`（S5 的内容，见 S5 设计 §3）。
- 不动 `sema/types.ts`、`inferType`，不改 `ownership_checker` 的判定逻辑。
- 不修台账里的任何问题，台账见 [R15 已知问题台账](../tests/2026-11-06_r15_deferred_issues.md)。重构时发现的新问题也只登记、不修，修了就不是零差异。
- 不改 `jrt.ts`（运行时）。

## 2. 现状（`8280a9e` 实测）

**当前的数据流：** 一份 Surface AST 贯穿检查和生成。

```
lex → parse → Surface AST ──┬─→ featureGate（check_file）
                            ├─→ resolver → opaque
                            ├─→ decl_check ──→ sema_notes（WeakMap<ModuleFile>，键是 Surface 节点）
                            ├─→ desugar → 旧 Core → ownership_checker（自己用 sema/types 推类型）
                            ├─→ syntax_checker、type_wellformed、bounds_prover、effect_inferencer（pkg 级）
                            └─→ gen（读 sema_notes，自己用 exprDeclType 推类型）→ JS → jrt
```

**语法糖的手写处理**（`grep GroupExpr|PipeExpr`，Surface 三件套之外）：

| 文件 | 行数 | 说明 |
| :--- | --: | :--- |
| `verify/decl_check.ts` | 26 | 多数是剥括号；`containsIterCall`、`inferLiteralTargetType` 等；管道用伪造 `CallExpr` 求签名，再把注解从伪节点搬回 `PipeExpr`（`:4449`～`:4454`） |
| `backend/js/gen.ts` | 11 | 剥括号 6 处以上，管道单独发码（`:2348`） |
| `hir/desugar.ts` | 5 | 剥括号；`PipeExpr` 降为旧 Core 的 `pipe` |
| `verify/bounds_prover.ts` | 2 | |
| `resolve/resolver.ts`、`sema/type_id.ts`、`verify/effect_inferencer.ts` | 各 1 | |

**另外两个事实：**
- `sema_notes` 的 5 张表（`forIter`、`binopTy`、`callInst`、`ctorInst`、`dynSrc`）以 Surface 节点为键，`gen` 按同一份 AST 查表（`gen.ts:275`）。
- **对括号敏感的规则：** `for x in (v.iterate())` 要报 `E0349`（语料 `E0349-N5`），不加括号的 `for x in v.iterate()` 合法。现在能区分，靠的是 `GroupExpr` 让迭代源落到一般位置的检查。去糖以后这个区别就没了。

## 3. 目标结构

```
lex → parse → Surface AST ─→ Surface 检查（featureGate、syntax_checker 的 Surface 部分）
                    │
                    └─→ core/lower.ts（一次，按 ModuleFile 缓存）→ Core AST
                                                 │
       resolver、type_id、decl_check（写 sema_notes，键是 Core 节点）、predicates、
       type_wellformed、bounds_prover、effect_inferencer、gen
                                                 │
                    verify/borrow_cfg/build.ts（原 desugar）：Core → 借用控制流图 → ownership_checker
```

**模块落点：**

| 新位置 | 来源 | 说明 |
| :--- | :--- | :--- |
| `compiler/src/core/ast.ts` | 新建 | Core 节点类型 |
| `compiler/src/core/lower.ts` | 新建 | Surface → Core，一次完成；`coreOf(file)` 按 `ModuleFile` 对象缓存 |
| `compiler/src/verify/borrow_cfg/ir.ts` | `hir/core_ast.ts` | 类型改名，`CoreExpr` 改为 `BcExpr` 等，避免和新 Core 重名 |
| `compiler/src/verify/borrow_cfg/build.ts` | `hir/desugar.ts` | 输入改成新 Core |
| `hir/` | — | 清空后删除目录 |

## 4. 设计要点

### 4.1 Core 节点类型怎么定义

- **采用：** `core/ast.ts` 单独声明全套接口，结构抄 Surface，删掉语法糖节点，子节点类型改为 Core。
  - 代价是和 `surface_ast.ts` 有一段重复，约 600 行。
  - 理由是 S5 要给 Core 加 `ty`、`coerce` 字段（S5 设计 §3），两层从 S5 起就分开演化了。
  - 用泛型参数复用 Surface 接口能省掉重复，但 S5 加字段时还得再拆一次。
- **不采用：** `Exclude<Expr, GroupExpr | PipeExpr>` 这种写法，它去不掉子节点里的 `Expr`。
- **字段名和 `kind` 名尽量与 Surface 相同。** 这样下游迁移基本上就是改 `import`，`switch` 里删掉语法糖分支。

### 4.2 去糖规则

| Surface | Core | 说明 |
| :--- | :--- | :--- |
| `GroupExpr(e)` | `e` | 递归剥除。只在对括号敏感的两个位置留标记，见 §4.3 |
| `PipeExpr x \|> f(a, _)` | `CallExpr`，加字段 `pipe: { leftIndex }` | 把 `left` 放进占位 `_` 的实参位，没有 `_` 时放首位，规则以 next/00 §6.3 为准。`pipe` 标记供模态合成（next/00 §6.3 第 2 条“`mut` 由检查器合成”）、`E0349` 流源判定和诊断落点使用。实参、`callee` 的 span 保持原样 |
| `FieldInit { x }`（`value: null`） | `FieldInit { x: IdentExpr(x) }` | 新 `IdentExpr` 的 span 取字段名的 span |
| `InvariantBlock { e1 … en }` | 等价的 `InvariantClause` 序列，或保留为合取列表 | 实施方 G1 先查下游怎么用，选零差异的那种 |
| 单元素分组类型 `(T)` | `T` | G1 先核实 `rd_parser.ts:695` 怎么表示 `(T)`：是一元素 `TypeTuple` 还是直接返回 `T`；空元组 `()` 保留 |
| `ErrorAny` `T!` | **G1 核实。** 只是写法别名就展开；参与语义（`E07xx` 判定）就保留为 Core 节点 | 不确定时保留，避免改变行为 |
| 其余节点 | 一一对应 | span 原样拷贝 |

**两条硬约束：**
1. **span 一律原样拷贝。** 诊断位置要零差异。
2. **去糖不能推类型，也不能查名字。** 去糖只看语法，凡是需要名字解析的事都留给 `resolver` 以后的阶段。

### 4.3 对括号敏感的规则

`E0349` 现在通过 `GroupExpr` 区分 `for … in (iter 调用)` 和 `for … in iter 调用`。判断一个调用是不是 `iter fn` 需要名字和类型，Surface 层做不到，所以计划 §2 第 5 条“移到 Surface 上检查”只能做一半：

- **Surface → Core 时只做标记：** `ForStmt` 的迭代源，以及 `pipe` 调用的流源，如果被括号包着，就在 Core 节点上记 `grouped: true`。
- **`decl_check` 判定：** `grouped` 而且是 `iter fn` 调用时报 `E0349`，这和现在的 `GroupExpr` 路径等价。
- **其他位置不需要标记。** `iter fn` 调用出现在非迭代源的位置，不管有没有括号都报 `E0349`。
- **G1 要求：** 实施方要全量列出 `decl_check` 那 26 处 `GroupExpr`，把每一处归为两类：“纯剥壳”（删掉）或“对括号敏感”（改读 `grouped`）。后一类除 `E0349` 以外还有的话，写进日志并补上标记。

> 这一条和计划 §2 第 5 条的字面写法不同，**请用户确认**（§9 第 1 项）。

### 4.4 节点身份与缓存

- **`coreOf(file)` 按 `ModuleFile` 对象缓存**，同一份 Surface 只去糖一次。`check.ts`、`corpus.ts`、`run.ts`（`gen`）、`package.ts`（依赖模块）都经过它。这样检查写下的 `sema_notes`（键是 Core 节点）和 `gen` 查表用的是同一批节点。
- **`sema_notes` 改按 `CoreModule` 挂账，键改成 Core 节点。** 管道的伪造 `CallExpr`、搬注解的代码（`decl_check.ts:4449`～`:4454`）删除：管道去糖后本来就是一个真 `CallExpr`。
- **依赖模块：** `check.ts` 里依赖模块单独 `resolveModule`、`desugarModule`。改成 `coreOf(dep.implFile)` 后，`borrow_cfg` 从 Core 构造。
- **`ast_printer`、`fuzz` 仍在 Surface 上变异、打印。** 打印出来再解析，再走 `coreOf`，不受影响。

### 4.5 旧 Core 收编为 `borrow_cfg`

- **只搬家、改名、换输入，不改判定。** `build.ts` 的输入从 Surface 换成 Core 后，里面剥括号、处理管道的分支：
  - 剥括号的分支删除；
  - 管道改为从 `CallExpr.pipe` 构造原来的 `pipe` 节点，保证 `ownership_checker.checkPipe` 的输入不变。
- **S0 加的 `fieldNames`、`variant` 两个可选字段保留，** 由 `build.ts` 从 Core 填写。
- **旧 Core 的其他使用方一并改 `import`：** `flow_summary`、`decl_check`（只用 `CoreType`）、`sema/types`、`sema/check`、`sema/builtins`、`syntax/feature`，以及测试 `type_tests`、`m2_gate`、`flow_summary_tests`（计划 §6）。
  - `CoreType` 是这些模块共用的类型表示，S4 就近放进 `core/types.ts`，避免 `sema` 反过来依赖 `verify/borrow_cfg`。
  - S5 会把它定为唯一的类型表示，见 S5 设计 §3.2。

### 4.6 诊断次序

`check.ts` 拼接诊断的次序不变，诊断码和位置都要和基准一致。比对时按“码 + 位置”的多重集比较（§5），所以次序本身不计差异；但 `checkerVerdict` 的去重如果依赖次序，就要保持次序不变。

## 5. 零差异比对

**工具：** `compiler/tools/zero_diff.ts`，S4 的第一个提交（G2），先在“基准对基准”上跑出 0。

- **两份编译器：** `git archive r15-s3-accepted` 的导出副本，以及当前工作树的导出副本。
- **比对项：**

| 输入集 | 比较内容 |
| :--- | :--- |
| 规范语料（`tests/spec_corpus/`，约 492 条）、`corpus35`、`seed10` | 每条的诊断码多重集（码 + 文件 + 行列）；正例的 `jrt` 结论（`outcome.kind`）和返回值 |
| `library/`、`benchmarks/` 全部 `.jn` / `.jni` | 诊断码多重集 |
| 矩阵 E27、E28、E29 | 逐格的 `status`、`codes`、`detail` |
| 回测目录 `--catalog` 的全部条目 | 同上 |
| 探针：`r13`、`r14`、`r15`、`p25_review`、`r15_s0_holdout`，以及 S2、S3 新增的探针 | 结论、码、`jrt` 结论和返回值 |
| 网格 v2（验收线 A2 交付） | 同上 |
| fuzz 固定种子 `20261106`，`--n 3000` | 每个变异体的检查结论、码和 `jrt` 结论 |

- **不比较的：**
  - 生成的 JS 文本：允许变，只比运行结论。
  - 诊断文案：文案来自注册表，S4 不改。如果文案里拼接了节点信息，就要比较，G1 时列出这类文案。
  - 耗时。
- **判定：** 任何一项不同都算差异。差异必须为 0，S4 没有“已知差异”。

## 6. 分步

每步一个提交，每步跑 `zero_diff` 和 `regress --full`，差异为 0 才进下一步。顺序按依赖排：

| 步 | 内容 | 本步之后的状态 |
| :-: | :--- | :--- |
| **S4a** | `zero_diff.ts`；`core/ast.ts`、`core/lower.ts`、`coreOf`；去糖的单元测试，逐条覆盖 §4.2 每一行 | 没人用 Core，零差异是平凡的 |
| **S4b** | `CoreType` 迁到 `core/types.ts`，旧 Core 改名、搬进 `verify/borrow_cfg/`，只改 `import` 和类型名 | 纯搬家 |
| **S4c** | 叶子消费方迁到 Core：`resolver`、`type_id`、`predicates`、`type_wellformed`、`bounds_prover` | 每迁一个跑一次 |
| **S4d** | `decl_check` 迁到 Core：`sema_notes` 改键；删除管道伪造调用；26 处 `GroupExpr` 按 §4.3 分类处理；`grouped` 标记 | 最大的一步，可以按函数分批提交 |
| **S4e** | `gen` 迁到 Core（读同一个 `coreOf`）；`effect_inferencer` 迁到 Core；`borrow_cfg/build.ts` 的输入换成 Core | 至此 Surface 只剩前端在用 |
| **S4f** | 收尾：删除 `hir/`；下游的 `GroupExpr`、`PipeExpr` 引用清零（grep 门禁）；回测目录登记 `zero_diff` | 准出 |

## 7. 检查清单

- [ ] G0：在 `r15-s3-accepted` 上重测 §2 的数字（`GroupExpr`、`PipeExpr` 的分布，旧 Core 的使用方），写进日志。
- [ ] G1：
  - 26 处 `decl_check` `GroupExpr` 的分类表；
  - §4.2 里 `InvariantBlock`、`(T)`、`ErrorAny` 三项的核实结论；
  - 文案里拼接节点信息的诊断清单。
- [ ] G2：`zero_diff.ts` 在“基准对基准”上为 0；§5 列出的输入集全部到位。网格 v2 由验收线提供，到位之前先不计入这一项。
- [ ] S4a～S4f 每步的 `zero_diff` 输出都附在日志里。
- [ ] `decl_check`、`gen`、`bounds_prover`、`effect_inferencer`、`resolver`、`type_id` 里 `GroupExpr`、`PipeExpr` 的出现次数为 0（计划 §4 S4 行）。
- [ ] `E0349` 的语料保持原判定，包括 `E0349-N5` 的分组格。
- [ ] `hir/` 目录删除；`tests/sema/*` 的 `import` 已更新；E19（`tsc`）0 错误。
- [ ] `regress --full`、`--catalog` 全过。
- [ ] 回测目录登记 `zero_diff`（S6 进入正式门禁之前，作为 S4 的一次性证据）。

## 8. 准出

1. `zero_diff` 在 §5 全部输入集上差异为 0（提交态导出副本实测）。
2. §7 检查清单全部勾上。
3. 验收线另做留出：用新种子 fuzz，加手写的括号、管道、字段简写边界例，在两个版本上比对。
4. **按 2026-11-06 用户裁定：** 验收发现的问题记入台账，不退回。但 S4 的零差异是 S5 能开工的前提，**`zero_diff` 有差异不属于可以登记放行的那一类**，要先查明原因：
   - 是 S4 改出来的，就在 S4 里改回来；
   - 是基准本身不确定（比如遍历次序依赖 `Map` 插入顺序），写明原因，交用户决定。

## 9. 待用户确认

1. **`E0349` 括号规则的落点（§4.3）：** 去糖时在 Core 上记 `grouped` 标记，由 `decl_check` 判定；不是计划 §2 第 5 条写的“在 Surface 上检查”。原因是要判断调用是不是 `iter fn`，必须先做名字解析。
2. **Core 类型单独声明（§4.1）：** 和 Surface 重复约 600 行，换来的是 S5 能直接加字段。
3. **S4 的零差异不适用“先登记”的规则（§8 第 4 条）。**
