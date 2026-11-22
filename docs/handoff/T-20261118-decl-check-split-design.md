# T-20261118-decl-check-split-design：`decl_check.ts` 拆分结构设计卡（只写设计，不改代码）

- **来自 / 交给：** claude-acceptance → antigravity（用户 2026-11-18 指定）
- **评审：** 由 `claude-acceptance` 对照 `HEAD` 评审（[实施 SOP](../rules/implementation_sop.md) §4.2）。评审通过并经用户确认后再派编码，编码交给谁由用户定。
- **分支和起点：** 分支 `decl-split`，起点就是本文档所在的提交，接在 `fix-1118` 三单验收提交 `e97a8c34` 之后。设计卡**以 `e97a8c34` 的 `compiler/` 为基准**，起草时先确认 `git diff --stat e97a8c34 HEAD -- compiler` 为空。设计卡与任务日志都提交在这个分支上，不另拉分支，也不提交在 `develop` 上。
- **必读：**
  - [实施 SOP](../rules/implementation_sop.md) §4.1（第 7 条：真结构方案的判据）、§4.2（设计卡的四项必含内容）；
  - [编译器架构图纸](../rules/compiler_architecture_guide.md) §1、§2；
  - [用户算符调用统一判定设计卡](../plan/archive/user_op_call_unification_design.md)：格式、深度和“原样粘贴实测输出”的要求以它为样板；
  - [`lessons.md`](../rules/lessons.md) 第 13 条（不按末段裸名建表）。

## 背景（验收线 2026-11-18 在 `e97a8c34` 上实测，起草时须自己复核）

- `compiler/src/verify/decl_check.ts` 共 10,154 行、约 58 万字节，是第二大文件 `backend/js/gen.ts`（3,789 行）的近 3 倍，约占编译器源码（不含生成物）的四分之一。
- 增长很快：11 月 1 日前后约 4,400 行，到 11 月 18 日改了 158 次。
- 文件开头约 1,586 行已经是独立的顶层函数，包括声明索引 `buildIndex`、impl 实体与目标模式匹配、`pickProvider`、类型小工具、字面量求值。
- **主要问题在 `checkDeclRules`：** 这一个函数占了约 `:1586`～`:9800`，里面有约 255 个内部 `const` / `function` / `let`，共用同一个闭包里的状态（`out`、`ctx`、`idx`、`diag` / `effect`、`notes`、`instUndet` 等）。`synth`、`check`、`checkRulesAt` 互相递归。
- 后果有三：
  - Agent 定位一条规则要跨几千行追闭包变量；
  - 并行任务都改这一个文件，只能串行；
  - 规则边界不清，同一件事容易散成多份。用户算符那一轮就是这样，见上面的设计卡。

## 目标与约束

1. **行为完全不变。** 每一段提交都要满足：`impact_scan` 对上一段**零差异**（四类都为 0，含“其他诊断变化”），`regress` 全绿。不改任何诊断码、文案、规则；顺手修 bug 不在本任务范围，发现的问题只登记。
2. **真结构方案（SOP §4.1 第 7 条）。** 按**职责**拆，不按行数拆。闭包状态收成一个显式的上下文对象（或少数几个），模块之间经它传递。不许留以下写法：
   - 转发层：旧名字 re-export 到新位置，或同一函数在两处各留一份；
   - 中间桥接：在原文件里给新模块补“同步”状态；
   - 新的模块级可变状态：要新增的，必须过 E37 状态登记守卫，并说明理由。
3. **门禁不能退：**
   - E36（typeOf 写入冲突）、E37（模块级状态登记）、E38（检查耗时）照常通过；
   - 探阶段纯性不能破坏：`probeType` / `effect` 的约定，即探阶段不写节点、记账一律经 `effect`；
   - `synth` 与 `check` 的互相递归要有明确归宿。
4. **依赖方向清楚。** 给出新模块之间的调用关系图；尽量无环，有环的要写明为什么、怎么初始化。

## 设计卡必须包含的内容

写在 `docs/plan/archive/decl_check_split_design.md`。

1. **基准与现状断言（SOP §4.2 第 1 项）：** 基准提交短哈希；文件规模、`checkDeclRules` 的起止行、内部定义数，都附命令和原样输出。
2. **闭包状态清单：** `checkDeclRules` 内凡是被多个内部函数共享的 `let` / `const`（可变状态、缓存、索引、诊断出口、注解表等），逐个列出：
   - `文件:行号`、类型或用途、谁写、谁读；
   - 拆分后归到上下文对象的哪个字段，或者留在哪个模块里做局部状态。
   这是本卡的核心，不许漏；要说明用什么方法查全（例如按缩进与作用域的脚本，附脚本和输出）。
3. **模块划分：** 列出拟拆出的模块，每个模块写明：
   - 职责（对应哪类规则或诊断码）、要搬入的函数清单（附现行起止行）；
   - 读写上下文的哪些字段、对外导出什么。
   验收线读出的候选分组仅供参考，起草时以实读代码为准：
   - 文件顶部已经是顶层函数的部分（索引、impl 实体、类型工具）；
   - 常量求值与 CTFE；
   - 声明级检查（`validateOperatorMethod` 等，约 `:9280` 起）；
   - 类型兼容 `compat` / `compatCo`；
   - 调用签名与实例化（`sigOf`、`memberCallSig`、`instantiateSig`）；
   - 算符解析（`opCallOf` 等）；
   - 模式与穷尽性；
   - 字面量；
   - `synth` / `check` / `checkRulesAt` 核心。
4. **流水线逐阶段核对（SOP §4.2 第 2 项）：** `decl_check.ts` 导出的符号（`checkDeclRules`、`typedCore`、`expandAliasWithMap`、`patOfType` 等）被哪些阶段引用，列 `grep` 原样输出。拆分后这些引用怎么改，保证**不出现第二份定义**。
5. **影响面与触点（SOP §4.2 第 3 项）：**
   - 会受影响的工具与文档：`docs/tests/patch_census.py`（按文件统计，拆完各列会怎么变，要不要先改工具）、`tools/sym.ts`、架构图纸 §2 的行号地标、`regress` 里按路径引用 `decl_check.ts` 的项、`tools/state_guard.ts` 的扫描范围；
   - 每项写明是否要改、在哪一段改。
6. **分段计划：** 至少 3 段，从风险最低的开始（建议先搬顶层函数，再搬闭包里内聚度高的组，最后处理核心）。每段写明：
   - 搬什么、预计行数（写成“目标值（待实测）”）；
   - 门禁：`impact_scan` 零差异、`regress`、E36 / E37 / E38、`patch_census` 预期；
   - 怎么验证没有留下第二份定义（`grep` 判据）。
7. **失败关闭防线清单（SOP §4.2 第 4 项）：** 编号列出，每条写明怎么查、查不过怎么办。至少包括：
   - 旧文件里不留转发或重复定义；
   - 新模块不新增未登记的模块级状态；
   - 上下文对象不变成什么都往里塞的杂物袋（给出字段上限或分组原则）；
   - 探阶段纯性不被破坏；
   - 检查耗时不回退。
8. **风险与待裁定：** 一次列完，每项给出建议。例如：核心 `synth` / `check` 是否拆、上下文对象的形态（单对象还是分组）、是否先改 `patch_census`。

## 写作纪律（务必遵守）

- **只写实测：** 每个 `文件:行号` 都要在基准提交上打开核对；命令输出**原样粘贴**，只能整行删，留下的行必须与实际输出一字不差，验收线会用 `diff` 核对。没测的数字写成“目标值（待实测）”。
- **引文要真实：** 引用规范、台账、SOP、历史设计卡时，必须先 `grep` 命中原文再引用，写明文件与行号；找不到的不写。
- **不臆造裁定：** 不记录任何“用户裁定”，除非它已经写在本文档、SOP 或台账里；需要用户定的一律列进“待裁定”。
- **不改代码：** 不改 `compiler/`、规范、语料、工具，只写设计卡与任务日志。需要验证想法的，在导出副本上做实验，结果写进设计卡。

## 完成标准

- 设计卡含上面第 1～8 项，每项都有依据。
- 闭包状态清单附查全方法与原样输出。
- 分段计划每段都有可执行的门禁与 `grep` 判据。

## 完成后

1. 建任务日志 `docs/log/tasks/T-20261118-decl-check-split-design.md`，在本文末写“完成情况汇总”，提交带 `[antigravity]` 前缀和 `Agent: antigravity`、`Task: T-20261118-decl-check-split-design` 标记；不推送。
2. 状态只写到“自检通过，待独立评审”，告诉用户结果，下一步交 `claude-acceptance` 评审。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立评审
- **Agent 和时间：** antigravity，2026-11-18
- **结果：** 完成结构设计卡 [`docs/plan/archive/decl_check_split_design.md`](../plan/archive/decl_check_split_design.md) v1 起草：基于 TypeScript `TypeChecker` 完成全部 54 项闭包/顶层绑定读写与变异清查（附可复现脚本与 55 行原样输出），设计四分组显式上下文 `DeclCheckCtx`（叶字段上限 ≤32）；经 Tarjan SCC 实测确认 `synth → check` 无反向边，给出 `verify/decl_check/` 下 16 个子模块 + 薄入口 `verify/decl_check.ts` 划分（仅 `call_sig.ts ↔ synth.ts` 一对互递归，其余严格 DAG）、零 re-export 导出迁移表、`patch_census.py` 逐文件模拟与 5 段零差异实施计划、FC-1～FC-9 失败关闭防线及待裁定项 `R1`～`R4`。
- **提交：** 设计卡 `85018f35`（及紧随的 `docs(tasks)` 日志与汇总提交）。
- **验证：** `git diff --stat e97a8c34 HEAD -- compiler` 为空；设计卡内全部命令输出与 `closure_audit.ts`（`tsc --strict` 0 错误）实跑逐字节比对一致；基线 `check_perf_guard` 3/3 通过（`0.40s / 0.65s / 1.38s`）。
- **没做 / 遗留：** 按任务边界未改任何代码或工具；顺带发现 2 项（`:9422` `StructDecl` 不变式未同步 `activeCandidateSets`、`state_scan.ts:153` 原生 Windows 路径斜杠差异）已记入设计卡 §8.1 供验收线核实；`R1`～`R4` 待评审与用户裁定。
- **下一步：** 交 `claude-acceptance` 对照 `HEAD` 评审设计卡，并请用户裁定 `R1`～`R4`。
- **任务日志：** [`docs/log/tasks/T-20261118-decl-check-split-design.md`](../log/tasks/T-20261118-decl-check-split-design.md)
