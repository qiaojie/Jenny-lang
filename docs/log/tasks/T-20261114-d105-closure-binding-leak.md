# T-20261114-d105-closure-binding-leak 任务日志

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收（只有验收线能写“已验收”）
- **来源：** [交接文档](../../handoff/T-20261114-d105-closure-binding-leak.md)；台账 `D105`
- **分支：** `S2.2`（起点 `353bae5a`）
- **提交：** `3b9c5fb7`（实现 + 语料 + 矩阵）、`fb19998b`（撤回变异暴露两处零观察效果代码删除，补 `E0348-N24`）、`0f547836`（`regress --full` 的 E36 门禁抓出第 3 条路径），文档提交在其后
- **范围裁定：** 交接单第 3 步查出闭包以外还有 4 条路径同一毛病（超过两处），先报告范围；用户选**同批修**

## 1. 修复表

| 发现 | 根因类 | 同类路径全集（`文件:函数`，核实结果） | 修法 | 修法性质 | 新增矩阵 / 语料 | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 闭包形参、捕获名、体内绑定写进外层 `env` 不恢复（现象表第 1、3、4、6、7、8 行） | 闭包体没有自己的绑定环境 | `decl_check.ts` `checkRules` 的 `ClosureExpr` 分支（写外层 `env`）；`synth` 的 `ClosureExpr` 分支（箭头体按外层 `env` 定型，现象表第 9 行）；`probeRef.walk` 的默认分支（用外层 `env` 给闭包体里的名字定型，**交接单没有列，E36 抓出**） | `closureBodyEnv(e, env)` 一处构造（外层 `env` 的副本 + 捕获名 + 形参），三处共用 | 根本（见 §2） | `SC/*` 矩阵格；`E0345-N193`、`N194`、`P63`、`P64`、`E0348-N24` | 关闭（自检） |
| `else` 块（`if … else` 与 `??` 右侧等“外层作用域的臂”）把块内绑定写进外层 | 块没有自己的作用域 | `checkShellRules`：`useEnv` 对 `outer` 臂与无绑定名的 `catch` 体直接用外层 `env`（统一路径逐条语句检查、非统一路径经 `blockLits`） | 块臂入口复制 `env`；`blockLits` 入口复制 `env` | 根本 | `E0345-N196`、`N197`；`SC/blk_if_else*`、`blk_catch_body` | 关闭（自检） |
| `guard … else { val s … }` 的 else 块 | 同上 | `stmtCheck` 的 `GuardStmt`：`blockLits(s.elseBlock, null, env)` | 同上（`bindCond(s.cond, env)` 的“guard 成立后绑定后续可见”在块之外，保持） | 根本 | `E0345-N195`；`SC/blk_guard_else/*` | 关闭（自检） |
| `mask [..] { }` / `uncheck { }` 块 | 同上 | `stmtCheck` 的 `MaskStmt` / `UncheckStmt`：`blockLits(s.body, null, env)` | 同上 | 根本 | `E0345-N198`；`SC/blk_mask_block/*` | 关闭（自检） |

### 同类路径全集核对（交接单第 3、4 步）

| 路径 | 是否写外层 `env` | 依据 |
| :-- | :-- | :-- |
| `match` 臂的模式绑定 | 否 | `checkShellRules` 的 `aenv = new Map(env)`（`decl_check.ts` 约 8036 行），`useEnv` 取 `aenv` |
| `if … then` 臂 / `if x is some(v)` 绑定 | 否 | 同上，`cond` 臂也走 `aenv` |
| `for` 绑定 / `for` 体 | 否 | `ForStmt`：`const inner = new Map(env)` |
| `while` / `while x is P` | 否 | `WhileStmt`：`bodyEnv = new Map(env)` |
| `&&` 右侧 | 否 | `renv = new Map(env)` |
| `catch` 带绑定名 | 否 | `aenv.set(binder, …)` 在副本上 |
| `guard` 条件的绑定 | 是，**有意** | `bindCond(s.cond, env)`：规范是“guard 成立后后续可见”，保持 |
| `SpinExpr` | 检查器不检查（`synth` 返回 null，`checkRules` 没有分支） | 与本单无关 |
| `bounds_prover.ts` 的 `ClosureExpr`（第 631 行） | 否 | `childEnv(e)` 副本 |
| `effect_inferencer.ts` 的 `ClosureExpr`（第 1005 行） | 否 | `cEnv = new Map(env)` |
| `borrow_cfg/build.ts` 的 `ClosureExpr`（第 679 行） | 不读类型 `env`，只做结构转换 | — |
| 所有权检查器 | 否 | `D53` 已修 |

## 2. 做法与性质

**不变式：** 检查完闭包 / 块以后，外层 `env` 里每个名字的类型与检查前相同；`synth`（定型）和 `checkRules`（检查）给闭包体用的是同一个“外层加捕获加形参”的环境。

**做法**（`compiler/src/verify/decl_check.ts`）：
1. **`closureBodyEnv`**：闭包体环境的唯一构造处。外层 `env` 的副本；捕获 `k = init` 取 `init` 在外层的类型，`fn[k]` 简写取外层同名类型；形参（无标注的占位 `OPAQUE`，与 `blockTailEnv` 的约定一致）。`synth` 的箭头体定型、`checkRules` 的闭包体检查（捕获初始化器仍在外层判）、`probeRef` 对闭包体的判定共用它。
2. **块作用域：** `blockLits` 入口 `new Map(env0)`（块内绑定写副本）；`checkShellRules` 的块臂 `useEnv` 复制一份。块之外的调用方不再需要知道“块里写了什么”。

**性质判断（SOP §4.1）：** 我填**根本**。规则的唯一定义处：闭包体环境在 `closureBodyEnv`，块作用域在 `blockLits` / 块臂入口两处复制；没有“把同名项写回去”的补救；没有新增旁注表或侧信道；没有按语法形状的特判；补丁指标 §5 全部 0 增减。这是“`env` 表示”没变（仍是可变 `Map`、没改 `check` / `synth` / `checkRules` 签名），停止条件未触发。

## 3. G2：先红

在起点副本（`353bae5a`）上放入新增矩阵与语料：
- 矩阵 E29 新增 138 格（`SC/*`）：**红 89**（含 `wrongcode` 的“出现禁止码”）。有两格最初红是生成器坏格（`match 0` 字面量无类型，E0312），已修，不计入。
- 语料新增 9 条（`E0345-N193`～`N198`、`P63`、`P64`、`E0348-N24`）：起点**红 7**（`N193`～`N198`、`P63`）；`P64`（`D96` 第 2 轮留下的 `q7` 形状）起点已绿（`D96` 修复后它就是绿的，作回归守卫）；`E0348-N24` 是收尾提交后加的，起点上 `check` 给 `E0339`（外层 `i64` 引出）而不是 `E0348`，所以也是红（未计入上面的 7，那一轮它还不存在）。
- 现象表九行全部转成矩阵格（`SC/param_blk` 等对应第 1、2、6、7 行；`SC/param_arrow` 第 3 行；`SC/body_val` 第 4 行；`SC/body_for`、`SC/body_match` 第 5 行；`SC/arg_later` 第 7 行；`SC/inner_closure` 第 8 行；`SC/param_arrow_noret` 第 9 行）。

## 4. 矩阵与语料

- **矩阵 `tools/soundness_matrix.ts`（并入 E29，`scopeCells()`）：** 闭包绑定来源 9 种（形参 / 标返回类型的箭头体形参 / 未标返回类型的箭头体形参 / 捕获重命名 `fn[s = q]` / 体内 `val` / 体内 `var` / 体内 `for` / 体内 `match` 模式 / 内层闭包形参）× 位置 4 种（绑定初值、实参、同一次调用里闭包之后的实参、结构字面量字段）× 外层使用点 3 种（之后的语句零诊断且值对、之后的语句误用成 `String` 报 `E0345`、之后的另一个闭包 `fn[s]`）= 108 格；块作用域 10 种形态（`if`-`else`、`if`-`else` 作值、`guard`-`else`、`catch` 体、`mask` 块，以及 `while`、`if` then 臂、`match` 臂、`for` 体、`for` 绑定五个回归格）× 3 种使用 = 30 格。正例断言零诊断、不得出现 `E0345`/`E0348`/`E0347`，jrt 运行返回值（`s + 1 + r`，`r` 由实参位置决定）正确；反例断言 `E0345`。
- **语料：** `E0345-N193`（形参）、`N194`（体内 `val`，闭包作实参）、`N195`（`guard` 的 else 块）、`N196`（`if` 的 else 块）、`N197`（`catch` 体）、`N198`（`mask` 块）、`P63`（共 6 个函数：形参、同一次调用靠后的 `s`、捕获重命名、体内 `val` 加之后的 `fn[s]`、未标返回类型的箭头体、else / guard / catch 三个块，运行断言）、`P64`（`q7_arrow_closure_shadow`，`D96` 第 2 轮验收留下的探针，去掉了与本题无关且驱动合不出实参的泛型函数 `gid`）、`E0348-N24`（无标注闭包形参也占位）。语料 982 → 991。
- **`fn[z = 5]() -> i64 { return z }` 作绑定初值报 `E0207`（交接单“需要先登记”第 1 条）：** 核对规范——`core/02` §（捕获即借用绑定）明写“只读借用捕获的初始化器是右值时（`fn[k = make_config()]`），闭包借用的是语句级临时对象，`core/03` §3.4 直接适用：闭包活过本语句即报 `E0207`，改写为 `fn[copy k = …]` 或先绑定（2026-10-25 D6）”。所以**不是误拒**，没有登记台账。矩阵的捕获重命名列用 `fn[s = q]`（`q` 是外层 `String` 局部，左值初始化器）。
- **存量文件新增拒绝（交接单第 2 条）：** 见 §5 影响面，0 个。

## 5. G4：提交态自检

导出副本：`git archive HEAD`（`0f547836`，之后只有文档提交），`compiler/node_modules` 软链到主检出。

- `regress --full`：**36 / 36 通过，语料交叉校验 991 条 × 3 方式差异 0**，总耗时 334.2 秒；`regress --catalog`：309 / 309 一致；四个 `*-check`（`grammar`、`diag`、`attr`、`builtin`）通过；`tsc`（E19）通过。
- **一次失败与它的结果：** `fb19998b` 的导出副本上 `regress --full` 是 35 / 36，E36（typeOf 写入冲突）报 1 个冲突：`E0348-N24` 里闭包体的 `s` 一次被定成外层 `i64`。顺着栈找到 `probeRef.walk` 默认分支用外层 `env` 走进闭包体（交接单没列这条路径）。`0f547836` 把闭包体改按 `closureBodyEnv` 判后，E36 冲突 0，上面的 36 / 36 是修复后的重跑。
- 新种子 `fuzz.ts --n 3000 --seed 20262301 --show 0`：退出码 0，接受 466（干净 319，未验证 147），**健全性缺陷 0（内存）/ 0（类型）**，拒绝 1994。
- **补丁指标**（`patch_census.py`，起点副本对照）：S、F、T、R、W、K、G 合计 47 / 21 / 6 / 262 / 99 / 34 / 9，**全部 0 增减**。
- **影响面**（`frontendRun` 对仓库内全部 1686 个 `.jn` / `.jni`，起点与新代码各跑门禁和 `--allow-vnext` 两种模式，逐文件比较诊断码与行号）：**存量语料、`library/`、基准、35 号成片：新增拒绝 0、新增接受 0、诊断码变化 0**。差异只有：本任务新增的语料；验收线的 `D105` 探针 4 个（`d105_arrow_body_outer_env`、`d105_closure_binding_leak`、`d105_false_reject`、`d105_same_call_later_arg`，转好符合预期：`closure_binding_leak` 现在报 `E0345`，其余三个由误拒变零诊断）；`library/std/*` 16 个文件×2 模式的差异是用起点编译器检查另一棵树里的 `std`（清单路径不匹配，`E0514`）的伪影，上一任务已核实同一棵树里起点与新代码都零诊断。
- 规范示例审计、`K0` 公理语料、`--full` 的交叉校验都通过。

### 撤回变异（导出副本，每次改一处，跑 `spec_corpus`、`tests/sema/run_tests.ts`、`type_identity_tests.ts`、E29；E36 另跑 `ty_audit --gate`）

| 变异 | 结果 |
| :-- | :-- |
| D1 `synth` 的箭头体定型改回外层 `env` | 语料红 1（`E0345-P63`），矩阵红 8 |
| D2b `checkRules` 的闭包体检查后把闭包环境写回外层 `env`（复原原来的泄漏） | 语料红 2（`E0345-N193`、`P63`），矩阵红 41 |
| D3 `blockLits` 不复制 `env` | 语料红 3（`N195`、`N198`、`P63`），矩阵红 6 |
| D4 块臂 `useEnv` 不复制 | 语料红 2（`N197`、`P63`），矩阵红 6 |
| D5 `closureBodyEnv` 不绑形参 | 语料红 23，矩阵红 80 |
| D7 `closureBodyEnv` 里无标注形参不占位 | 语料红 1（`E0348-N24`） |
| D9 `probeRef.walk` 不处理 `ClosureExpr`（回到默认分支用外层 `env`） | **语料、矩阵全绿，只有 `ty_audit --gate`（E36）红**（冲突 1） |
| D6 捕获初始化器推不出时占位 `OPAQUE` | **存活（零红），已删**（`fb19998b`） |
| D8 可变参数形参写进闭包环境 | **存活（零红），已删**（`fb19998b`；原代码本来就不绑可变参数，保持原行为） |

D9 只被 E36 杀掉：说明这条路径的守卫是 `regress --full` 里的 E36 门禁，不是语料；`E0348-N24` 是触发它的最小形状，已进语料，但语料本身不判 `s` 被定过几次什么类型，这一点在 `ty_audit` 里。

## 6. 取舍与风险（请验收线看）

1. **块复制 `env` 的成本：** 每个块进入时复制一次 `env`（`Map` 浅拷贝）。`regress --full` 总耗时 334.2 秒，没有与起点做同口径对照，不下“无性能退化”的结论。
2. **narrowing 在块内不外溢：** 块内对外层变量的窄化（`bindCond` 写 `env.set(key, …)`）现在写在块的副本里，出块后消失。这是正确的作用域语义；`regress --full` 36 / 36 与存量文件 0 差异说明没有存量代码依赖旧行为。
3. **`probeRef` 对闭包体用 `closureBodyEnv` 再递归：** `walk` 的闭包分支只看闭包体的尾表达式 / 箭头体与捕获初始化器，与原默认分支的覆盖面相同（块体里非尾语句原本就不看）。
4. **规范无改动：** 本单是检查器对 `surface/02` §3 第 3 条的实现缺陷，没有改规范、诊断码、文法。

## 7. 没做 / 交接

- 没开 `S2.2-2` 第 2 批；没处理 `D106`、`D107`；没改名字解析和所有权检查器。
- 范围：同批修了闭包以外的 4 条路径（用户 2026-11-14 裁定）。
- 声称关闭：`D105`（现象表 9 行、`else` / `guard` / `catch` 体 / `mask` 块），状态由验收线改。
- `D9`（`probeRef`）只有 E36 杀得掉，已写明。

提交态数字都来自 §5。
