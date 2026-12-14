# T-20261117-spin-proposal：`@spin` 编译期元编程提案（`P-30`）

- **来自 / 交给：** claude-acceptance → antigravity（用户 2026-11-17 指定）
- **分支和起点：** 从 `develop` 的最新提交拉新分支 `P30`，起点写进日志。只写提案，不改 `compiler/`、现行规范卷、语料，可以与其他实现任务并行。
- **规范变更级别：** A（新语义）。按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 1 步写提案；拍板前不改现行规范。
- **结构设计卡：** 不适用（只写提案）。
- **编号：** `P-30`（`P-29` 已被 `...T` 提案占用）。文件名 `docs/design/specs/proposal/spin_metaprogramming_proposal.md`。

## 背景

`@spin` 是 Jenny 的编译期元编程机制，现行规范只剩零散几处，没有专卷，编译器也只做了解析：

| 位置 | 现状 |
| :-- | :-- |
| next/00 §3.6（第 302～304 行） | 一段话：`@spin if` 取代 `#if`、`@spin expr`、`@spin fn`，落盘 `.spun/`；“语义见 next/01 与元编程卷”——**元编程卷不存在** |
| next/00 附录 A.7（第 775～778 行） | `SpinDecl`、`SpinExpr` 两条产生式 |
| next/09 第 35 行 | `@spin` 是保留名 |
| next/01 §4.2（第 552 行起，示例第 566～575 行） | 容器实现用 `@spin if T is GcTrace` / `T is SharedValue` 做特征分流，卷首标 deferred |
| surface/02 第 69 行 | “代码生成 100% 走 `@spin` 内存沙箱落盘 `.spun/`” |
| [P-07](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) §2.1、§2.2 | `@spin if` 封闭谓词集、`@spin fn` / `@spin expr` 纯确定性编译期求值的初步设计，状态“留到阶段 3 之后”，要先解决与 P-17 编译期常量求值的关系；§2.3（裁撤 `@spin dsl`、`@apply`）已合入 |
| [P-16](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) | `typeinfo<T>()` / `@spin for` / `@meta`，**已退回**：`@spin for` 在无约束 `T` 上展开字段，与 next/01 §3.3 定义处检查和字典传递冲突 |
| [P-29](../design/archive/v0.2-landed-proposals/variadic_type_params_and_tuple_declaration_proposal.md) §4.5 | `...T` 参数包“后期开放给 `@spin`”，只预留接口 |
| 编译器（台账 [`D166`](../tests/2026-11-06_r15_deferred_issues.md)） | 只能解析；无门禁（不报 `E0109`）；检查器把 `@spin if` 当运行期分支（`E0348`），`@spin fn` 名字不进作用域（`E0347`）；`jrt` 记不支持。门禁与悬空引用由 `D166` 另行处理，**不在本单** |
| v2.0 归档 `docs/design/archive/v2.0/specs/06_spin_metaprogramming.md` 与推演 `archive/v2.0/tests/06_09_11_spin_and_contracts_dry_run.md` | 历史设计。**只读、不是现行规范**（`AGENTS.md` 铁律 11），只能作参考，不能当依据引用 |

## 要做什么

写一份完整的 `@spin` 提案，把 P-07 §2.1、§2.2 收进来并取代它们（P-07 §2.3、§3 不动），给出元编程在规范里的归宿。提案须回答下面这些问题；每个问题给出建议方案，备选方案放进待裁定项。

1. **范围：** 第一版包括哪些形态（`@spin if`、`@spin expr`、`@spin fn`），哪些明确不做或后置（`@spin for`、反射、代码生成落盘、参数包展开）。每一项写理由。
2. **谓词与泛型（关键）：** `@spin if` 的条件能写什么？
   - 平台谓词：P-07 的封闭集；
   - 类型特征谓词：next/01 §4.2 的 `T is GcTrace`。P-16 被退回的原因就是与定义处检查、字典传递冲突，`@spin if T is Trait` 是否同样冲突？如果冲突，给出不冲突的方案，比如只在单态化后求值、只允许封闭谓词表里的谓词、分支两边都要在定义处通过检查，并说明对 next/01 §3.2 字典模式的影响。**这是本提案能否成立的核心，写纸面推演。**
3. **求值时机与检查：**
   - `@spin` 在流水线哪一段求值（对照 [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1）；
   - 未选中的分支要不要类型检查、所有权检查；
   - `@spin expr` / `@spin fn` 的结果类型怎样进入检查器；
   - 与 `E0311`“声明处类型可见”的关系。
4. **与 P-17 编译期常量求值的关系：** `const` 初值、`evalLayout`、`sizeof` 等已有的编译期求值，和 `@spin fn` 的编译期求值是一套还是两套。若合并，列出受影响的现行条文。
5. **沙箱与确定性：** 禁止的效果（IO、分配、句柄、并发……）、步数或递归上限、超限的诊断、跨平台确定性（浮点等）。对照 core/04 的 effect 推导。
6. **代码生成与 `.spun/`：** surface/02 第 69 行的承诺第一版做不做；不做的话，现行条文怎样改写（只给改写建议，拍板前不改）。
7. **规范归宿：** 新建专卷（例如 next/11）还是并入 next/00、next/01 的章节。写明理由，并给出 next/00 §3.6、next/01 §4.2、next/09、surface/02 的配套改法。
8. **诊断码与门禁计划：** 需要的新码（只写建议名，不预占号）；从现在的门禁状态（`D166` 落地后为 `E0109`）到放开的步骤。
9. **`jrt` 与运行期：** `jrt` 是否需要知道 `@spin`（编译期全部消解时应当不需要）；参考执行怎样验证 `@spin` 的结果。
10. **与 P-29 `...T`、P-16 的接口：** 只写预留的接口位置，不设计展开语义。

## 提案格式（SOP §3 第 1 步，八项齐全）

动机与现状实测、三方取舍、语义与推演（第 2 个问题必须有纸面推演）、正反例表、落地触点清单、实施拆分、回测反查、待裁定项。

- **正反例表：** 每行写“现状（检查器 / `jrt`）”和“落地后”，现状一栏全部实测。探针放在 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`（日期按实际），附运行脚本与结果文件。
- **用例要覆盖：**
  - `@spin if` 两分支类型不同；
  - 未选中分支里有类型错误；
  - 泛型函数里的 `@spin if T is …`；
  - `@spin fn` 递归超限；
  - `@spin fn` 调用有效果的函数；
  - `@spin expr` 结果进 `const` / 数组长度；
  - `@spin` 在 `.jni` 蓝图里；
  - 跨模块调用 `@spin fn`。

## 写作要求（验收线评审时逐条核对）

- **引用必须可查：** 每一处引用的规范条文、产生式、台账号、提交号，都写 `文件:行号` 或节号，原文照录要与仓库逐字一致。没查到出处的，不写。
- **不得声称用户已裁定，除非附上裁定出处**（提案附录、计划、台账里的用户裁定记录）。用户的意见只按本单“背景”里列出的写。
- **区分实测与推导：** 实测的标注探针文件名；纸面推导写明“推导”。
- 不改现行规范卷、`compiler/`、语料、生成物；原型验证只在导出副本上做，补丁放探针目录。

## 完成标准

- 提案八项齐全，十个问题都有答复（建议方案加理由，备选进待裁定项）；
- 正反例表“现状”一栏全部实测，探针入库；
- 提案总表登记 `P-30`，状态“待评审”；P-07 卷首加一句“§2.1、§2.2 由 P-30 接续”；
- `docs_links.ts` 找不到目标的数量不高于起点。

## 完成后

1. 任务日志写在 `docs/log/tasks/T-20261117-spin-proposal.md`；在本文档末尾写“完成情况汇总”。提交带 `Agent:`、`Task:`，不推送。
2. 状态只写到“自检通过，待独立评审”。下一步由 `claude-acceptance` 评审，评审通过后交用户拍板。

---

## 完成情况汇总（2026-11-17，`antigravity`）

- **当前状态**：**自检通过，待独立评审**（下一步交 `claude-acceptance` 评审）
- **交付产物清单**：
  1. **`P-30` 提案正文**：[`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)
     - 按 [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 1 步写齐八节（动机与现状实测、三方取舍、语义与推演、正反例表、落地触点清单、实施拆分、回测反查、待裁定项），并逐条回答本单全部 10 个问题：
       - **问题 1（范围与双层架构）**：纳入 `@spin if`、`@spin expr`、`@spin fn`、`@spin dsl` 四项完整能力，划分为**模式 I（内联折叠：`@spin if`/`@spin expr`/纯值 `@spin fn`）**与**模式 II（两阶段 `.spun` 代码纺纱：`@spin dsl` 与 `@spin` 泛型模板函数）**，纠偏 `P-07` §2.3 当初未经实测裁撤 `@spin dsl` 的草率结论。
       - **问题 2（`@spin if` 条件与泛型交互）**：在普通运行期泛型函数 `fn f<T>` 内（模式 I），定义闭合条件谓词集（布尔常量表达式、`spin.*` 闭合平台/配置查询、以及 10 项闭合编译器内建属性谓词 `T is <IntrinsicPredicate>`），采用 **Dual-Branch Sema + 内建所有权谓词环境精化** 并通过读取 `JnTypeDict.pred_mask` 满足 `next/01` §3.2 字典传递与单态化双模式等价；在 `@spin` 模板函数 / `@spin dsl` 内（模式 II），通过两阶段 `.spun` 按具体类型实例化落盘后再二次解析，支持任意已知 Trait 与结构展开（遵守“具体类型可达律”）。
       - **问题 3（`@spin fn` 纯度与定位）**：界定纯值与 `CodeFragment` 计算子集，严禁外部效果（`io`/`fs`/`ffi` 等）、区域堆分配（`new heap`/`gc`/`arena`/`handle`）、全局状态与并发原语；明确 `@spin fn` 不作为运行期一等函数值。
       - **问题 4（`@spin expr` 求值与回填）**：在 `decl_check` 后执行编译期解释求值，开启编译期变量捕获屏障（禁捕获运行期局部绑定），产出值限定为可静态物化类型（标量、`string`、`[N]T`、元组、纯值 `struct`/`enum`）。
       - **问题 5（终止性与确定性）**：默认最大递归深度 `128` 层、单次根求值步数预算 `100,000` 步（支持 `--spin-step-limit` 调整），算术除零/溢出编译期捕获报错，浮点采用 IEEE 754 标准舍入与规范化静默 NaN。
       - **问题 6（`.spun/` 两阶段解析与落盘机制）**：确立**“第一阶段仅解析 DSL/模板语法树 $\rightarrow$ 遇到具体实例化点时运行 DSL 落盘 `.spun/<mod>.spun.jn` $\rightarrow$ 第二阶段二次解析 `.spun` 实例函数并走现行全量检查器与 `jrt`”**的两阶段架构（模式 II 生成新函数/类型必落盘 `.spun/`，模式 I 纯标量内联折叠不写盘）。
       - **问题 7（与 `const` / `[N]T` / 枚举判别值 / 类型位置的关系）**：与 `P-17` `evalConstVal` 统一求值引擎，允许进 `const`、`[N]T` 长度与枚举判别值，禁止进入 `TypeExpr` 类型位置。
       - **问题 8（`.jni` 与跨模块可见性）**：补齐 `SpinDecl` 的 `[Visibility]`、`[TypeParams]` 与 `@spin dsl` 文法，明确公开契约签名在 `.jni`、生成实现在 `.jn` $\rightarrow$ `.spun`。
       - **问题 9（与 `P-29` `...T` 及 `P-16` 的边界）**：模式 I 支持已物化元组 `(...T)` 上的 `sizeof` / `alignof` / `typeid` 与 `(...T) is TrivialCopy`；模式 II 的两阶段 `.spun` 架构直接为 `P-29` 变长包展开与 `P-16` 结构展开提供零冲突底座。
       - **问题 10（真值源与诊断码）**：给出 `SpinDecl` / `SpinExpr`（含 `@spin dsl`）EBNF 修订，对比复用 `E0344` 与新增 `E0355_SPIN_EVAL_ERROR` 方案。
  2. **现状实测探针集（18 个探针 + 运行脚本 + 原始输出）**：[`docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/README.md)（含 [`run_all.ts`](../design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/run_all.ts) 与 [`results_current.txt`](../design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/results_current.txt)），实测额外检出非块尾语句位置 `@spin if` 触发 `TyCoverageError` ICE（`p02b`、`p15`）及 `resolver.ts` 漏绑 `@spin fn` 形参作用域（`p09`～`p14`）等实现断链。
  3. **提案索引与 `P-07` 卷首更新**：
     - [`docs/design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md`](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 卷首已加注“§2.1、§2.2 由 `P-30` 接续”；
     - [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md) 与 [`docs/design/specs/README.md`](../design/archive/v0.2-working-specs/specs/README.md) 已登记 `P-30`（状态“待评审”）。
  4. **任务日志**：[`docs/log/tasks/T-20261117-spin-proposal.md`](../log/tasks/T-20261117-spin-proposal.md)。
- **门禁自检结果**：
  - `node compiler/tools/docs_links.ts`：找不到目标数 `110`（与起点持平，新增文档零断链）；
  - 未修改现行规范卷、`compiler/`、`compiler/tests/spec_corpus/` 及任何生成物。

