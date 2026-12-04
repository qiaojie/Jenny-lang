# R15 S4 设计：Surface / Core 分层（纯重构）

> **归档（2026-11-10，验收线）**：✅ 已验收（R15 S4，[R15 验收报告](../../tests/2026-11-06_r15_acceptance.md) §6）。
> **状态：** ✅ 用户已确认（2026-11-06，见 §9）。开工条件不变：`r15-s3-accepted`。
> - antigravity 独立评审见文末附录 R，本线回复见附录 S。正文已按回复修订。
> - 评审期间暂存的“修法性质与补丁指标”一项已经并入 §7、§8。
> **作者：** `claude-acceptance`，2026-11-06。
> **依据：**
> - [不收敛报告](../../tests/2026-11-05_s2_1b_3_convergence_report.md) §9.1（裁定一，第一步）；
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
- 不修台账里的任何问题，台账见 [R15 已知问题台账](../../tests/2026-11-06_r15_deferred_issues.md)。重构时发现的新问题也只登记、不修，修了就不是零差异。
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
| `verify/decl_check.ts` | 26（`GroupExpr` 18，`PipeExpr` 8） | 多数是剥括号；`containsIterCall`、`inferLiteralTargetType` 等；管道用伪造 `CallExpr` 求签名，再把注解从伪节点搬回 `PipeExpr`（`:4449`～`:4454`） |
| `backend/js/gen.ts` | 11 | 剥括号 6 处以上，管道单独发码（`:2348`） |
| `hir/desugar.ts` | 5 | 剥括号；`PipeExpr` 降为旧 Core 的 `pipe` |
| `verify/bounds_prover.ts` | 2 | |
| `resolve/resolver.ts`、`sema/type_id.ts`、`verify/effect_inferencer.ts` | 各 1 | |

**另外两个事实：**
- `sema_notes` 的 5 张表（`forIter`、`binopTy`、`callInst`、`ctorInst`、`dynSrc`）以 Surface 节点为键，`gen` 按同一份 AST 查表（`gen.ts:275`）。
- **对括号敏感的地方有 10 处**（原稿只写了第 1 处；第 2～7 处由附录 R S4-R2、S4-R3 指出；第 8～10 处由 S5 定点复核附录 T 问题 10 指出，2026-11-06 用户确认扩表）。第 1～6 处本线在 `f9cab00` 的导出副本上用探针复现；第 7 处是警告，探针显示不出来，核对的是代码（`type_wellformed.ts:51`～`:55`）。去糖以后这些区别就没了：

| # | 写法 | 不加括号 | 加括号 | 现在靠什么区分 | 规范怎么说 |
| :-: | :-- | :-- | :-- | :-- | :-- |
| 1 | `for x in v.iterate()` | 合法 | `E0349`（语料 `E0349-N5`） | 迭代源不剥括号 | next/00 §7.2：`iter fn` 调用只能直接作迭代源 |
| 2 | `v.iterate() \|> f()` | `E0109`（流管道未解禁） | `E0349` | `decl_check.ts:6927` | next/00 §8 |
| 3 | `val x = Pt { a: 1 }` | 接受 | `E0311` | `isNominal` 不剥括号 | next/00 §2.1 规则一只列了构造的写法，**没说括号** |
| 4 | `val x: i8 = -128` | 接受 | `-(128)` 报 `E0313` | 负号的操作数不剥括号 | core/01 §1.1：负号“直接作用于整数字面量”，**条文支持现状** |
| 5 | `for i in 0..3` | 接受，返回 3 | `E0312` | 只认顶层区间（`decl_check.ts:7166`） | **没说括号** |
| 6 | `while true { return 1 }` | 接受 | `E0336` | 发散判定只认字面量（`:4905`） | **没说括号** |
| 7 | 类型 `heap T?` | `W0301` 警告 | `heap (T?)` 免报 | 单元素 `TypeTuple`（`rd_parser.ts:695`） | `W0301` 的文案明写“确实要装 Option 写 `heap (T?)` 消除本警告” |
| 8 | `new stack [n]i64 { fill: 7 }` | 接受 | `new stack ([n]i64 { … })` 报 `E0309` 等 | 只认直接操作数是数组构造（`decl_check.ts:4309`、`:6757`） | **没说括号** |
| 9 | `1 << -1` | `E0313` | `1 << (-1)` 接受，运行时移位溢出 | 只认右操作数直接是一元负号（`:6408`） | **没说括号**；加括号是漏检 |
| 10 | `val h = new heap fn[k]() -> i64 => k` | `E0205` | 加括号后报 `E0311` | 只认操作数直接是闭包（`:6783`） | **没说括号**；两版都拒绝，诊断码不同 |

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
  - **类型也要一起降低**（附录 R S4-R1）：类型里内嵌了表达式。`TypeConstArg.expr`（`surface_ast.ts:122`）、`TypeArray.lenExpr`（`:127`）、`ArrayHead.len`（`:375`）都是 `Expr`，而且文法规定算术常量实参必须加括号（`SmallBuf<i32, (2 + 2)>`），所以这里一定会出现 `GroupExpr`。Core 的类型节点里这些字段改为 `CoreExpr`，`lower.ts` 对所有类型注解递归降低。
  - **不含表达式子节点的叶子类型**（`Visibility`、`ParamMode`、`AssignOp`、`Attribute`、`SourceSpan` 等）直接从 `surface_ast.ts` 重导出，不重复声明。这样重复部分大约是 350～450 行（附录 R 问题 10 的估计）。
  - 理由是 S5 要给 Core 加 `ty`、`coerce` 字段（S5 设计 §3），两层从 S5 起就分开演化了。
  - 用泛型参数复用 Surface 接口能省掉重复，但 S5 加字段时还得再拆一次。
- **不采用：** `Exclude<Expr, GroupExpr | PipeExpr>` 这种写法，它去不掉子节点里的 `Expr`。
- **字段名和 `kind` 名尽量与 Surface 相同。** 这样下游迁移基本上就是改 `import`，`switch` 里删掉语法糖分支。

### 4.2 去糖规则

| Surface | Core | 说明 |
| :--- | :--- | :--- |
| `GroupExpr(e)` | `e`，并记 `grouped: true` | 递归剥除；标记写在剥出来的节点上，只有 §4.3 列出的位置可以读 |
| `PipeExpr x \|> f(a, _)` | `CallExpr`，加字段 `pipe: { leftIndex }` | 把 `left` 放进占位 `_` 的实参位，没有 `_` 时放首位，其余实参的顺序和名字不变（next/00 §8.1；`_` 至多一个，`lower` 遇到第二个就断言失败）。实参、`callee` 的 span 保持原样。`pipe` 标记有四个用处（附录 R S4-R3）：① 流源未加括号的 `iter fn` 调用先报 `E0109`，并跳过该实参上的 `E0349`；② `E0518` 的落点取整个调用的 span（`decl_check.ts:7671`）；③ 泛型函数作值的扫描跳过 `callee`（`:7690`）；④ `gen` 按 `leftIndex` 保留左端模态的合成（`gen.ts:2358`～`:2363`，供 `argDemoted` 区分 `own` 和 `mut dyn`）。`borrow_cfg` 也按 `leftIndex` 还原原来的 `pipe` 节点 |
| `FieldInit { x }`（`value: null`） | `FieldInit { x: IdentExpr(x) }` | 新 `IdentExpr` 的 span 取字段名的 span |
| `InvariantBlock { e1 … en }` | 保留为 Core 节点，内部表达式递归降低 | 附录 R S4-R3：它是结构体成员，不是表达式糖。G1 复核 |
| 单元素分组类型 `(T)` | `T`，并在类型节点上记 `grouped: true` | 本线已核实：`rd_parser.ts:695` 把 `(T)` 解析为一元素 `TypeTuple`。`W0301` 靠它区分 `heap T?` 和 `heap (T?)`（§2 表第 7 行）。空元组 `()` 保留 |
| `ErrorAny` `T!` | 保留为 Core 节点 | 附录 R S4-R3：它是错误规格，不是表达式糖。G1 复核 |
| 类型里内嵌的表达式 | 递归降低为 `CoreExpr` | 见 §4.1 |
| 其余节点 | 一一对应 | span 原样拷贝 |

**两条硬约束：**
1. **span 一律原样拷贝。** 诊断位置要零差异。
2. **去糖不能推类型，也不能查名字。** 去糖只看语法，凡是需要名字解析的事都留给 `resolver` 以后的阶段。

### 4.3 对括号敏感的规则

§2 表里的 10 处，在去糖以后靠 `grouped` 标记保持原判定。

- **标记放在哪里：** `CoreExprBase` 和 `CoreTypeBase` 上都有可选字段 `grouped?: true`（附录 R S4-R2）。`lower` 每剥一层括号就在剥出来的节点上置位，单元素 `TypeTuple` 同理。
- **谁可以读：** 只有 §2 表里那 10 处判定能读 `grouped`。G1 时实施方列出读取点的代码位置，S4f 用 grep 核对，读取点不能超出这个范围。
  - 这样限制，是因为一个“到处都能读”的括号标记，等于又开了一个按形状写特判的口子（[实施 SOP](../../rules/implementation_sop.md) §4.1）。
- **10 处的性质不一样：**
  - **第 1、2、4、7 处是规范要求的行为，** 读 `grouped` 就是规则本身，不算补丁。
  - **第 3、5、6、8、9、10 处规范没有写括号是否透明。** 现在的行为更像是代码碰巧形成的：比如 `for i in (0..3)` 报 `E0312`，`while (true)` 不算发散。S4 照样保持（零差异），但读取点登记为临时措施 T4，问题登记为台账 D12。用户已裁定括号一律透明，S5 按裁定改判，改动属于语义变更；第 9 处的漏检会因此顺带修好。
- **`decl_check` 的 26 处：** 附录 R 问题 4 逐处核对过，18 处 `GroupExpr` 全部是透明穿透，可以直接删除；对括号敏感的地方，恰恰是代码里没写 `case "GroupExpr"` 的那几处。G1 时实施方复核一遍。

> 第 1 处的落点和计划 §2 第 5 条的字面写法不同，**请用户确认**（§9 第 1 项）。

### 4.4 节点身份与缓存

- **`coreOf(file)` 按 `ModuleFile` 对象缓存**，同一份 Surface 只去糖一次。`check.ts`、`corpus.ts`、`run.ts`（`gen`）、`package.ts`（依赖模块）都经过它。这样检查写下的 `sema_notes`（键是 Core 节点）和 `gen` 查表用的是同一批节点。
- **`sema_notes` 改按 `CoreModule` 挂账，键改成 Core 节点。** 管道的伪造 `CallExpr`、搬注解的代码（`decl_check.ts:4449`～`:4454`）删除：管道去糖后本来就是一个真 `CallExpr`。
- **依赖模块：** `check.ts` 里依赖模块单独 `resolveModule`、`desugarModule`。改成 `coreOf(dep.implFile)` 后，`borrow_cfg` 从 Core 构造。
- **`ast_printer`、`fuzz` 仍在 Surface 上变异、打印。** 打印出来再解析，再走 `coreOf`，不受影响。

### 4.5 旧 Core 收编为 `borrow_cfg`

- **只搬家、改名、换输入，不改判定。** `build.ts` 的输入从 Surface 换成 Core 后，里面剥括号、处理管道的分支：
  - 剥括号的分支删除；
  - 管道改为从 `CallExpr.pipe` 构造原来的 `pipe` 节点，保证 `ownership_checker.checkPipe` 的输入不变。
- **S0 加的 `fieldNames`、`variant` 两个可选字段保留，** 由 `build.ts` 从 Core 填写（台账临时措施 T2）。
- **`narrowSeq` 归零**（附录 R S4-R4）：`desugar.ts:415` 的模块级计数器跨调用不归零，同一进程里第二次去糖时 `__narrow_<n>` 的编号会变（实测 492 条语料里有 3 条）。外部诊断和 `jrt` 结论不受影响，但会让 `borrow_cfg` 的快照比对出现假差异。迁入 `build.ts` 时改为每次构造时的局部计数器。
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
| 规范语料（`tests/spec_corpus/`，约 492 条）、`corpus35`、`seed10` | 每条诊断的多重集（码 + 文案 + 文件 + 行列）；正例的 `jrt` 结论（`outcome.kind`）和返回值 |
| `library/`、`benchmarks/` 全部 `.jn` / `.jni` | 诊断码多重集 |
| 矩阵 E27、E28、E29 | 逐格的 `status`、`codes`、`detail` |
| 回测目录 `--catalog` 的全部条目 | 同上 |
| 探针：`r13`、`r14`、`r15`、`p25_review`、`r15_s0_holdout`，以及 S2、S3 新增的探针 | 结论、码、`jrt` 结论和返回值 |
| 网格 v2（验收线 A2 交付） | 同上 |
| fuzz 固定种子 `20261106`，`--n 3000` | 每个变异体的检查结论、码和 `jrt` 结论 |

- **不比较的：**
  - 生成的 JS 文本：允许变，只比运行结论。
  - 耗时。
- **诊断文案也比较：** 附录 R 实测，同一版本连续跑两次、正序和倒序各跑一次，`码 + 文案 + 位置` 都完全相同，所以直接比较这三项，不再单独盘点哪些文案拼接了节点信息。
- **判定：** 任何一项不同都算差异。差异必须为 0，S4 没有“已知差异”。

## 6. 分步

每步一个提交，每步跑 `zero_diff` 和 `regress --full`，差异为 0 才进下一步。顺序按依赖排：

| 步 | 内容 | 本步之后的状态 |
| :-: | :--- | :--- |
| **S4a** | `zero_diff.ts`；`core/ast.ts`、`core/lower.ts`、`coreOf`；去糖的单元测试，逐条覆盖 §4.2 每一行 | 没人用 Core，零差异是平凡的 |
| **S4b** | `CoreType` 迁到 `core/types.ts`，旧 Core 改名、搬进 `verify/borrow_cfg/`，只改 `import` 和类型名 | 纯搬家 |
| **S4c** | 叶子消费方迁到 Core：`resolver`、`type_id`、`predicates`、`type_wellformed`、`bounds_prover` | 每迁一个跑一次 |
| **S4d** | `decl_check` 迁到 Core：`sema_notes` 改键；删除管道伪造调用；18 处 `GroupExpr`、8 处 `PipeExpr` 按 §4.3 处理；7 处括号敏感点改读 `grouped` | 最大的一步，可以按函数分批提交 |
| **S4e** | `gen` 迁到 Core（读同一个 `coreOf`）；`effect_inferencer` 迁到 Core；`borrow_cfg/build.ts` 的输入换成 Core | 至此 Surface 只剩前端在用 |
| **S4f** | 收尾：删除 `hir/`；下游的 `GroupExpr`、`PipeExpr` 引用清零（grep 门禁）；回测目录登记 `zero_diff` | 准出 |

## 7. 检查清单

- [x] G0：在 `r15-s3-accepted` 上重测 §2 的数字（`GroupExpr`、`PipeExpr` 的分布，旧 Core 的使用方），写进日志。
- [x] G1：
  - 复核附录 R 对 26 处的分类：`GroupExpr` 18 处、`PipeExpr` 8 处；
  - `grouped` 的读取点清单，不超出 §2 表的 10 处；*（S4 实施注：读取点落在 9 条规则上，第 7 处在基准上已不敏感、不读；括号变异发现基准在表外还有敏感写法，2026-11-06 用户裁定按括号透明处理，见任务日志 §5）*
  - `InvariantBlock`、`ErrorAny` 保留为 Core 节点的复核；
  - 类型里内嵌表达式的全部位置（§4.1）。
- [x] G2：`zero_diff.ts` 在“基准对基准”上为 0；§5 列出的输入集全部到位。网格 v2 由验收线提供，到位之前先不计入这一项。
- [x] S4a～S4f 每步的 `zero_diff` 输出都附在日志里。
- [x] `decl_check`、`gen`、`bounds_prover`、`effect_inferencer`、`resolver`、`type_id` 里 `GroupExpr`、`PipeExpr` 的出现次数为 0（计划 §4 S4 行）。
- [x] `E0349` 的语料保持原判定，包括 `E0349-N5` 的分组格。*（S4 实施注：`E0349-N5` 在仓库与 git 历史里都不存在；分组迭代源由语法糖边界探针 `S4-R1b` 覆盖，判定不变。见任务日志 §6）*
- [x] `hir/` 目录删除；`tests/sema/*` 的 `import` 已更新；E19（`tsc`）0 错误。
- [x] `regress --full`、`--catalog` 全过。
- [x] 回测目录登记 `zero_diff`（S6 进入正式门禁之前，作为 S4 的一次性证据）。
- [x] 补丁指标（[实施 SOP](../../rules/implementation_sop.md) §4.1）：每步跑 `patch_census.py`，与 `r15-s3-accepted` 比较，增减写进日志。
- [x] 台账登记：T4（`grouped` 的第 3、5、6、8、9、10 处读取点，代码处标 `// TEMP(T4)`）、D12（这 6 处按裁定在 S5 改为括号透明）。

## 8. 准出

1. `zero_diff` 在 §5 全部输入集上差异为 0（提交态导出副本实测）。
2. §7 检查清单全部勾上。
3. 验收线另做留出：用新种子 fuzz，加手写的括号、管道、字段简写边界例，在两个版本上比对。
4. **补丁指标：** S（按形状分派的行）和 F（分派散落的函数数）只减不增。去掉下游的 `GroupExpr`、`PipeExpr` 剥壳以后，这两项应当明显下降。
5. **按 2026-11-06 用户裁定：** 验收发现的问题记入台账，不退回。但 S4 的零差异是 S5 能开工的前提，**`zero_diff` 有差异不属于可以登记放行的那一类**，要先查明原因：
   - 是 S4 改出来的，就在 S4 里改回来；
   - 是基准本身不确定（比如遍历次序依赖 `Map` 插入顺序），写明原因，交用户决定。

## 9. 待用户确认

> **2026-11-06 用户确认：** 4 项都按建议执行。第 4 项（D12）裁定为括号一律透明。S4 仍然保持原判定（零差异），由 S5 按裁定修改，见 S5 设计 §6。
> **2026-11-06 补充确认：** 括号敏感点由 7 处扩为 10 处（§2 表第 8～10 行，S5 定点复核附录 T 问题 10 指出，本线用探针复现）。新增 3 处同样读 `grouped` 保持原判定，归入 T4、D12。复核同时提到 `a[(0..3)]`、`new heap (own p)` 两处，探针没有复现，不列入。

1. **括号规则的落点（§4.3）：** 去糖时在 Core 上记 `grouped` 标记，由 `decl_check` 判定；不是计划 §2 第 5 条写的“在 Surface 上检查”。原因是要判断调用是不是 `iter fn`，必须先做名字解析。按评审意见，标记推广到全部表达式和类型节点，但只允许 §2 表里列出的位置读取（2026-11-06 起为 10 处）。
2. **Core 类型单独声明（§4.1）：** 和 Surface 重复约 600 行，换来的是 S5 能直接加字段。
3. **S4 的零差异不适用“先登记”的规则（§8 第 5 条）。**
4. **括号是否透明（台账 D12）：** `val x = (Pt { a: 1 })`、`for i in (0..3)`、`while (true)` 现在加括号以后判定会变，规范没写括号是否透明。S4 照原样保持。
   - **本线建议：** 这 3 处括号一律透明，也就是去掉括号以后判定不变。
   - **理由：** 括号只管优先级；“加一层括号就从合法变成报错”既违反直觉，也不在条文里。
   - **裁定之后：** S5 按裁定修改，属于语义变更。`-(128)`、`heap (T?)` 这两处条文明确写了，不在此列。

---

## 附录 R：独立评审（antigravity，2026-11-06）

> **评审任务：** [`T-20261106-r15-s45-review`](../../handoff/T-20261106-r15-s45-review.md)
> **评审基线：** 分支 `S2.1b-r15` HEAD `cf2b22a`（代码基线 `8280a9e` / `6f68988`），实测数据在 `git archive cf2b22a` 导出副本上采集。
> **评审结论：** **改后再交**（发现 **2 项 Blocker、1 项 Major、2 项 Minor**；修完下表 `S4-R1`～`S4-R3` 的设计增补后即可交用户确认并进入实施）。

### R.1 发现表

| 编号 | 级别 | 位置 | 问题 | 依据（`文件:行` 或实测） | 建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `S4-R1` | **Blocker** | §4.1、§4.2 | **`TypeExpr` 与 `ConstructHead` 内嵌 `Expr` 子节点，去糖若不递归降低 `TypeExpr` 会直接破坏编译期常量求值与 `typeid`**：`TypeArray.lenExpr?: Expr`、`TypeConstArg.expr: Expr`、`ArrayHead.len: Expr` 均内嵌表达式；尤其文法规定泛型算术常量实参必须带括号 `ConstArgExpr = Literal \| "(" , Expr , ")"`（如 `SmallBuf<i32, (2 + 2)>`），解析结果必然是 `TypeConstArg.expr = GroupExpr(BinaryExpr)`。S4c/S4d/S4e 删除 `type_id.ts:258`、`decl_check.ts:1721`（`evalConstVal`）、`decl_check.ts:3998`（`evalArrayLenExpr`）、`gen.ts:776`（`evalConstExpr`）的 `case "GroupExpr"` 后，若 `core/lower.ts` 未递归降低 `TypeExpr` 内的 `Expr`，`SmallBuf<T, (2 + 2)>` 与 `[(1 + 2)]i32` 会残存 `GroupExpr` 并报 `E0344` 或崩溃。 | [`compiler/src/frontend/surface_ast.ts:157,182,279`](../../../compiler/src/frontend/surface_ast.ts#L157)、[`docs/design/specs/next/00_syntax_and_control_flow.md:621`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L621)、[`compiler/src/sema/type_id.ts:258`](../../../compiler/src/sema/type_id.ts#L258)、[`compiler/src/verify/decl_check.ts:1721,3998`](../../../compiler/src/verify/decl_check.ts#L1721)、[`compiler/src/backend/js/gen.ts:776`](../../../compiler/src/backend/js/gen.ts#L776) | 在 `core/ast.ts` 中将 `CoreTypeArray.lenExpr`、`CoreTypeConstArg.expr`、`CoreArrayHead.len` 的类型定为 `CoreExpr`，并在 `core/lower.ts` 中提供 `lowerTypeExpr`，对所有声明、语句和表达式上的类型注解递归执行去糖。 |
| `S4-R2` | **Blocker** | §4.2、§4.3 | **对括号敏感的规则不止 `E0349` 一处，现行代码另有 4 处因“不剥 `GroupExpr`”而改变语义或分支，直接剥除会打破 `zero_diff`**：<br>1. **`E0311` 未标注 `val`/`var` 的名义初值判定（`isNominal`）**：`isNominal` 不剥 `GroupExpr`，`val x = (Point { a: 1 })` 或 `val x = (i64 { 42 })` 现行报 `E0311`，剥括号后变为合法 `ConstructExpr`；<br>2. **`E0313` 一元负号直接作用于整数字面量**：规范要求“一元负号**直接**作用于整数字面量”，`val x: i8 = -(128)` 因内层是 `GroupExpr` 现行按正数 `128` 越界报 `E0313`，剥括号后变成 `-128` 放行；<br>3. **`ForStmt.iter` 语法区间 `for i in (0..10)`**：`decl_check.ts:7166` 与 `desugar.ts:857` 仅在顶层 `iter.kind === "BinaryExpr"` 时走语法区间分支，`(0..10)` 现行走 `Range` 容器值分支；<br>4. **`WhileStmt` 死循环发散判定 `while (true)`（`E0336`）**：`decl_check.ts:4905` 检查 `s.cond.kind === "LiteralExpr"`，不剥 `GroupExpr`。 | [`compiler/src/verify/decl_check.ts:4905,4927-4954,6198,7166`](../../../compiler/src/verify/decl_check.ts#L4905)、[`compiler/src/hir/desugar.ts:857`](../../../compiler/src/hir/desugar.ts#L857)、[`compiler/src/backend/js/gen.ts:1982`](../../../compiler/src/backend/js/gen.ts#L1982)、[`docs/design/specs/next/00_syntax_and_control_flow.md:193-201`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L193)、[`docs/design/specs/core/01_types.md:45`](../../design/archive/v0.2-working-specs/specs/core/01_types.md#L45) | 将 `grouped?: boolean` 统一放到 `CoreExprBase`（`lowerExpr` 遇到 `GroupExpr` 时递归剥壳并在返回的 `CoreExpr` 上置 `grouped: true`）。这样无需按位置特判，且 `E0349`、`E0311`（`isNominal`）、`E0313`（`-(128)`）、`for (a..b)`、`while (true)` 只需检查 `!e.grouped` 即可保持 100% 零差异。 |
| `S4-R3` | **Major** | §4.2 | **`PipeExpr` 降为 `CallExpr` 的 3 个零差异细节需在 §4.2 写明，且 §4.2 待 G1 核实的 3 项（`(T)`、`InvariantBlock`、`ErrorAny`）已有明确代码结论**：<br>1. **流源 `E0109` 与 `E0349` 分界**：`decl_check.ts:6927-6932` 对未加括号的 `v.iterate() \|> f()` 报 `E0109`（惰性流管道未解禁），而对加括号的 `(v.iterate()) \|> f()` 落入实参 `checkLit` 报 `E0349`。降为 `CallExpr` 后须在 `e.pipe !== undefined` 时先对 `!leftArg.grouped && iterCallInfo(leftArg) !== null` 报 `E0109` 并跳过该实参的 `E0349`；<br>2. **`gen.ts` 管道左端模式合成**：`gen.ts:2358-2363` 对 `IdentExpr` 被调函数按形参声明合成 `insMode = d?.params[insAt]?.mode ?? null`，供 `argDemoted`（`:3290-3294`）区分 `own` / `mut dyn`。S4 阶段 `gen.ts` 在 `e.pipe !== undefined` 时仍须保留该合成；<br>3. **单元素分组类型 `(T)` 与 `W0301`**：`rd_parser.ts:695-709` 将 `(T)` 解析为 `items.length === 1` 的 `TypeTuple`，`type_wellformed.ts:145-166` 借此区分 `heap T?`（报 `W0301`）与 `heap (T?)`（免报）。若 `lower` 直接剥掉单元素 `TypeTuple` 且 `type_wellformed` 迁到 Core，`heap (T?)` 会误报 `W0301`！ | [`compiler/src/verify/decl_check.ts:6927-6932`](../../../compiler/src/verify/decl_check.ts#L6927)、[`compiler/src/backend/js/gen.ts:2358-2363,3290-3302`](../../../compiler/src/backend/js/gen.ts#L2358)、[`compiler/src/frontend/rd_parser.ts:695-709`](../../../compiler/src/frontend/rd_parser.ts#L695)、[`compiler/src/verify/type_wellformed.ts:141-168`](../../../compiler/src/verify/type_wellformed.ts#L141) | 1. 在 §4.2 补入 `e.pipe` 的 `E0109` 优先判定与 `gen.ts` `insMode` 合成要求；<br>2. 在 `CoreTypeBase` 上保留 `grouped?: boolean`（单元素 `TypeTuple` 去糖为内层 `T` 并置 `grouped: true`），供 `type_wellformed` 的 `W0301` 判定 `heap (T?)`；<br>3. `InvariantBlock`（结构体成员 `surface_ast.ts:127`）与 `ErrorAny`（错误规范 `surface_ast.ts:116`）均非表达式糖，直接保留为 Core 节点并递归降低其内部表达式。 |
| `S4-R4` | **Minor** | §4.5、§5 | **`hir/desugar.ts:415` 存在模块级递增计数器 `let narrowSeq = 0`，跨调用不归零**：外部诊断和 `jrt` 结果虽不漂移，但同一进程连续两次调用 `desugarModule` 时，`spec_corpus` 中有 `3 / 492` 个单元（`E0345-P2`、`E0345-P3`、`E0345-P9`）生成的 `__narrow_${n}` 绑定名发生漂移。 | `cf2b22a` 导出副本实测（见下 §R.2 问题 3）及 [`compiler/src/hir/desugar.ts:415`](../../../compiler/src/hir/desugar.ts#L415) | S4b/S4e 将 `desugar.ts` 迁为 `verify/borrow_cfg/build.ts` 时，在 `desugarModule`（`buildBorrowCfg`）入口将 `narrowSeq = 0` 归零（或改为上下文局部计数器）。 |
| `S4-R5` | **Minor** | §2、§4.2、§5 | **规范章节号与矩阵名称引用笔误**：<br>1. §2 表中写 `decl_check.ts` 含 `GroupExpr\|PipeExpr` 26 处，实测 `GroupExpr` 18 处 + `PipeExpr` 8 处 = 26 处，但 §4.3 与 §6 S4d 把“26 处”全写成了 `GroupExpr`；<br>2. §4.2 引用“next/00 §6.3”，实际管道操作符在 [`next/00_syntax_and_control_flow.md` §8（§8.1）](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L482)（§6.3 为闭包）；<br>3. E29 矩阵参数名为 `--matrix=rule`（[`compiler/tools/regress.ts:123`](../../../compiler/tools/regress.ts#L123)），非 `trait`。 | [`compiler/src/verify/decl_check.ts`](../../../compiler/src/verify/decl_check.ts)、[`docs/design/specs/next/00_syntax_and_control_flow.md:482`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md#L482)、[`compiler/tools/regress.ts:121-123`](../../../compiler/tools/regress.ts#L121) | 修订相应章节号、计数说明与矩阵名。 |

---

### R.2 交接问题逐条回答（S4 相关：问题 3、4、10，及问题 8 的 S4 部分）

#### 问题 3：S4 `zero_diff` 门禁的可行性与完备性（S4 §5 / §6.1）

**结论：可行且外部输出 100% 确定性可复现，但发现 1 处内部 IR 计数器漂移（`desugar.ts:415`）。**

在 `git archive cf2b22a` 导出副本上编写并运行复现审计脚本，对全量输入集连续执行两次（Run 1 vs Run 2）并做正序/倒序对比（Forward vs Reverse），实测结果如下：

| 审计项 | 规模 | Run 1 vs Run 2 差异 | 正序 vs 倒序差异 | 实测摘要 |
| :--- | --: | --: | --: | :--- |
| `spec_corpus` 进程内诊断（`code + message + span`）与结论 | 492 单元 | **0 / 492** | **0 / 492** | 全量诊断码、文案、行列号逐字一致 |
| `library/` + `benchmarks/` `checkFile` 诊断（`code + message + span`） | 71 文件 | **0 / 71** | **0 / 71** | 全量诊断逐字一致 |
| `tools/spec_corpus.ts --strict`（含 `jrt` 执行） | 492 单元 | **0（字节级一致）** | — | `run 430/430 通过；gap 62 条` |
| `tools/ref_exec.ts`（参考执行差分） | 207 接受单元 | **0（字节级一致）** | — | `接受且干净 163；接受但未验证 44；健全性缺陷 0/0` |
| `tools/soundness_matrix.ts`（`view` / `type` / `rule`） | 3 张矩阵 | **0（字节级一致）** | — | E27（1155 格）、E28、E29 两次输出完全相同 |
| `tools/fuzz.ts --seed 20261106 --n 3000 --show 0` | 3000 变异体 | **0（字节级一致）** | — | `接受 501（干净 416，未验证 85，缺陷 0/0）；拒绝 1852；疑似误拒率 58.6%（234/399）` |
| `desugarModule()` 旧 Core AST 序列化快照 | 492 单元 | **3 / 492 漂移** | **漂移** | `E0345-P2.jn`、`E0345-P3.jn`、`E0345-P9.jn` 的 `__narrow_${n}` 序号随调用次数递增 |

- **根因定位：** [`compiler/src/hir/desugar.ts:415`](../../../compiler/src/hir/desugar.ts#L415) 定义了模块级可变全局变量 `let narrowSeq = 0;`，在 `isBindStmts` 生成窄化临时绑定 `__narrow_${narrowSeq++}` 时递增，但 `desugarModule()` 入口未归零。虽然不影响外部诊断和 `jrt` 结论，但若测试比对 `borrow_cfg` 快照会因调用顺序产生伪差异，应在 S4b/S4e 顺手归零（见 `S4-R4`）。
- **门禁完备性补充：** S4 §5 表中除了比较 `code + span` 多重集外，建议将 `message` 一并纳入 `zero_diff.ts` 比对（S4 不改任何诊断文案，实测 `message` 也是 100% 确定性的，直接比对 `code + message + span` 无需人工盘点哪些文案拼接了节点信息）。

#### 问题 4：`GroupExpr` 剥除与 `PipeExpr` 脱糖的纯度（S4 §4.2、§4.3）

**结论：直接按草案 §4.2/§4.3 剥除并不纯粹，存在 `S4-R1`、`S4-R2`、`S4-R3` 三处破坏零差异或规范规则的边界，需按建议修补。**

1. **`decl_check.ts` 中 `GroupExpr` 与 `PipeExpr` 的精确分布（全库 `compiler/src/` 非前端共 47 处）**：
   - `verify/decl_check.ts` 共 **26 处**（其中 **`GroupExpr` 18 处**：`:194, 1721, 3608, 3947, 3998, 4085, 4655, 4668, 5336, 5520, 5534, 5557, 5589, 5666, 5914, 6022, 6052, 6244`；**`PipeExpr` 8 处**：`:3949, 4442, 4695, 5365, 6265, 6924, 6925, 7690`）。
   - `backend/js/gen.ts` 共 **11 处**（`GroupExpr` 10 处：`:776, 1303, 1941, 1982, 2231, 2248, 2269, 2746, 2796, 2828`；`PipeExpr` 1 处：`:2348`）。
   - `hir/desugar.ts` 共 **5 处**（`GroupExpr` 4 处：`:259, 439, 468, 496`；`PipeExpr` 1 处：`:633`）。
   - `verify/bounds_prover.ts` 共 **2 处**（`GroupExpr`：`:135, 148`）。
   - `resolve/resolver.ts:288`（`PipeExpr` 1 处）、`sema/type_id.ts:258`（`GroupExpr` 1 处）、`verify/effect_inferencer.ts:171`（`PipeExpr` 1 处）。
2. **`GroupExpr` 剥除的隐藏陷阱（`S4-R1`、`S4-R2`）**：
   - 现行代码写出 `case "GroupExpr"` 的 18 处确实全部是透明穿透；**真正对括号敏感的地方恰恰是现行代码没有写 `case "GroupExpr"` 的 5 处**：
     - ① `ForStmt.iter` 的 `iter fn` 调用（`decl_check.ts:3918` `iterCallInfo` 不剥括号，`for x in (v.iterate())` 报 `E0349`）；
     - ② `ValStmt`/`VarStmt` 未写类型注解时的名义初值检查 `isNominal(s.value)`（`decl_check.ts:4927-4954` 不剥括号，`val x = (Point { a: 1 })` 报 `E0311`，遵循 `next/00 §2.1:193-201`）；
     - ③ `UnaryExpr` 一元负号直接作用于整数字面量（`decl_check.ts:6198` `e.op === "-" && e.operand.kind === "LiteralExpr"` 不剥括号，`val x: i8 = -(128)` 报 `E0313`，遵循 `core/01 §1.1:45`）；
     - ④ `ForStmt.iter` 语法区间 `for i in (0..10)`（`decl_check.ts:7166` 与 `desugar.ts:857` 不剥括号）；
     - ⑤ `WhileStmt` 的 `while (true)` 发散检查（`decl_check.ts:4905` 不剥括号）。
   - 此外，单元素分组类型 `(T)` 在 `rd_parser.ts:695-709` 中表示为 `items.length === 1` 的 `TypeTuple`，被 `type_wellformed.ts:145-166` 用于区分 `heap T?`（报 `W0301`）与 `heap (T?)`（免报）。
   - **修复方案：** 在 `CoreExprBase` 与 `CoreTypeBase` 上统一设可选字段 `grouped?: boolean`（去糖剥除 `GroupExpr` / 单元素 `TypeTuple` 时置 `grouped: true`），并在 `lower.ts` 中递归降低 `TypeExpr` 内的 `Expr`（`TypeArray.lenExpr`、`TypeConstArg.expr`）。
3. **`PipeExpr` 脱糖为 `CallExpr`（带 `pipe: { leftIndex }`）的完备性（`S4-R3`）**：
   - 语法与实参顺序：`next/00_syntax_and_control_flow.md` §8.1 规定右侧至多一个 `_`（由 `syntax/pipeline/index.ts` 及解析期保证；`lower.ts` 应对第二个 `value === null` 做断言保护），无 `_` 时插入下标 `0`，有 `_` 时替换该位置，其余实参顺序与名字保持原样。
   - 诊断与模式合成：保留 `pipe: { leftIndex }` 后，`decl_check.ts` 可精确复现：
     - 未加括号的 `iter fn` 流源报 `E0109`（`decl_check.ts:6927`），加括号的报 `E0349`；
     - `E0518` 诊断 span 在普通 `CallExpr` 取 `e.callee.span`、在管道调用取 `e.span`（`decl_check.ts:7671`：`e.pipe === undefined ? e.callee.span : e.span`）；
     - 泛型函数作值扫描跳过 `e.callee`（`decl_check.ts:7690`）；
     - `gen.ts:2358-2363` 与 `borrow_cfg/build.ts` 按 `e.pipe.leftIndex` 恢复左端实参模式合成与 `pipe` 节点构造。

#### 问题 8（S4 部分）：与 R15 结构收敛计划（`s2_1b_r15_structural_plan.md`）的一致性

- S4 设计完整覆盖了 `s2_1b_r15_structural_plan.md` §2 第 4、5、8 条、§3 Q1/Q6、§4 S4 行、§6 影响面与 §7 S4 专用验证。
- 唯一与计划字面表述有差异的是计划 §2 第 5 条（计划写将 `for x in (c.iterate())` 的 `E0349` 移到 Surface 检查，S4 §4.3 指出识别 `iter fn` 依赖名字与接收者类型解析，改为在 Core 上标 `grouped: true` 由 `decl_check` 判定），该调整技术上完全合理且已在 §9 第 1 项提请用户确认。

#### 问题 10：S4 Core AST 独立类型定义的维护成本（S4 §4.1）

**结论：同意独立显式声明 `core/ast.ts`（约 600 行），不采用 TypeScript 条件/映射类型从 `SurfaceAST` 派生。**

- **理由：**
  1. S5 立即要在 `CoreExprBase` 上挂载 `ty`、`coerce`、`inst` 等语义字段（S5 §3.1），并在 `ForStmt` / `CallExpr` 上挂载去糖与迭代标记；若用 `Omit` / 条件递归映射类型跨 25+ 种 AST 节点派生，`tsc` 类型展开可读性极差且增加编译期开销。
  2. 为降低重复维护成本，完全不含 `Expr` / `Stmt` / `TypeExpr` 递归子节点的纯叶子类型（如 `Visibility`、`ParamMode`、`AssignOp`、`Attribute`、`AttrArg`、`SourceSpan`）可直接从 `surface_ast.ts` 重导出（`export type { ... } from "../frontend/surface_ast.ts"`），实际需独立声明的复合节点接口仅约 350～450 行。

---

### R.3 待用户确认项（S4 §9 第 1～3 项）评审意见

1. **S4 §9 第 1 项（`E0349` 括号规则的落点：去糖时在 Core 上记 `grouped` 标记，由 `decl_check` 判定）：**
   - **同意（附扩展建议）。** 判断 `c.iterate()` 是否为 `iter fn` 必须知道 `c` 的类型与方法声明，Surface 语法层无法完成。建议按 `S4-R2` 将 `grouped?: boolean` 统一放在 `CoreExprBase` 与 `CoreTypeBase` 上，同时覆盖 `E0349`、`E0311`（`isNominal`）、`E0313`（`-(128)`）、`for (0..10)`、`while (true)` 和 `W0301`（`heap (T?)`）全部 6 处括号敏感点。
2. **S4 §9 第 2 项（Core 类型单独声明，与 Surface 重复约 600 行）：**
   - **同意。** S4 与 S5 连续推进，独立声明 `core/ast.ts` 能让 S5 直接在 `CoreExprBase` 上增补类型与转换字段；纯枚举/叶子类型可重导出以压缩重复行数。注意必须按 `S4-R1` 将 `CoreTypeExpr` 内嵌的 `Expr` 一并改为 `CoreExpr`。
3. **S4 §9 第 3 项（S4 的零差异不适用“先登记放行”的规则）：**
   - **同意。** S4 是纯重构切片，零差异是证明去糖与分层未引入回归的唯一判据，也是 S5 重写检查器的安全基线，任何差异都必须在 S4 内定位清零。


---

## 附录 S：本线对附录 R 的回复（claude-acceptance，2026-11-06）

**方法：** 每条会改动设计的论断都先对代码核实、用探针复现，再决定是否采纳。探针在 `f9cab00` 的导出副本上跑，结果写在正文 §2 的表里。

| 编号 | 核实 | 处理 | 正文改动 |
| :-- | :-- | :-- | :-- |
| S4-R1 | 成立：`TypeConstArg.expr`（`surface_ast.ts:122`）、`TypeArray.lenExpr`（`:127`）、`ArrayHead.len`（`:375`）都是 `Expr` | 采纳 | §4.1、§4.2：类型一起降低，内嵌表达式改为 `CoreExpr` |
| S4-R2 | 成立：第 3～6 处用探针复现，`E0311`、`E0313`、`E0312`、`E0336` 都只在加括号时出现 | **采纳，补充两点：** ① `grouped` 只允许 7 处读，防止它变成新的形状特判入口；② 7 处里有 3 处规范没写括号是否透明，现在的行为像是碰巧形成的。S4 保持不变，但登记为 T4、D12，交用户裁定 | §2 加 7 处的表，§4.3 重写，§9 新增第 4 项 |
| S4-R3 | 成立：管道流源加括号与否分别报 `E0349`、`E0109`，已复现；`(T)` 解析为一元素 `TypeTuple`（`rd_parser.ts:695`），`W0301` 依赖它（`type_wellformed.ts:51`～`:55`） | 采纳。`InvariantBlock`、`ErrorAny` 保留为 Core 节点，按评审结论写入正文，G1 复核 | §4.2 管道、`(T)`、`InvariantBlock`、`ErrorAny` 四行 |
| S4-R4 | 采纳评审的实测（3 / 492），本线没有复测 | 采纳 | §4.5 |
| S4-R5 | 第 1、2 点成立：26 处是 `GroupExpr` 18、`PipeExpr` 8；管道在 next/00 §8，不是 §6.3。**第 3 点在 S4 草案里找不到：** 草案只写了“矩阵 E27、E28、E29”，没有写矩阵参数名 `trait` | 第 1、2 点采纳，第 3 点无需改 | §2、§4.2、§6 |
| 问题 3 的建议：诊断文案也纳入比对 | 评审实测文案逐字确定 | 采纳 | §5 |
| 问题 10 的建议：叶子类型重导出 | — | 采纳 | §4.1 |

**评审没有覆盖、本线补充的：** 修法性质与补丁指标（[实施 SOP](../../rules/implementation_sop.md) §4.1，用户在评审期间新增）。已并入 §7、§8：S 和 F 两项只减不增。
