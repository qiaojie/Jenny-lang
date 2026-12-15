# 任务日志：`T-20261216-d491-c99-const-recv-method`（`D491` C99 常量与无载变体接收者方法分派根治）

- **任务 ID**：`T-20261216-d491-c99-const-recv-method`（所属批次 `B-20261216-d491-c99-const-recv-method`）
- **执行方**：`agy-code`（实施线）
- **工作分支**：`orch/T-20261216-d491-c99-const-recv-method`（对照基准：`develop` @ `0976e91ca`）
- **实现提交**：`fe75b1c11`（`[agy-code] feat(compiler): D491 根治 C99 静态类型头分支劫持常量/无载变体值接收者与实参二次求值——E49 T23 9/9（64+32位）与 E50 D491 Clang+ASan/GCC 1/1 全过`）
- **关联交接单**：[`docs/handoff/T-20261216-d491-c99-const-recv-method.md`](../../handoff/T-20261216-d491-c99-const-recv-method.md)
- **关联缺陷台账**：[`docs/ledger/compiler.md#d491`](../../ledger/compiler.md#d491)（`D491`，短状态已更新为 `待验收` 并追加状态轨迹）
- **结构设计卡**：不适用（`step0_required: false`，定向单一根因缺陷修复，收口 `emit_common.ts` / `emit_call.ts` / `emit_agg.ts` 静态类型头入口判据与静态/实例区分，不改变 AST 语义身份，不新增旁注表或平行状态）
- **当前状态**：🔎 **自检通过，待独立验收**

---

## 1. 影响面触点核查（G0 / G1）

### 1.1 全仓 `tryExtractStaticTypePath` 检索清单

检索命令：`rg -n "tryExtractStaticTypePath" compiler/`

| # | 文件:行号 | 现状 | 处置 | 理由 |
| :-: | :--- | :--- | :-: | :--- |
| 1 | `compiler/src/backend/c99/emit_common.ts:661` | `tryExtractStaticTypePath(e: Expr)` 仅按语法形状匹配任意 `IdentExpr`/`FieldExpr` 链，不区分值表达式与类型头，消费侧各自重复判 `isLocalShadowed` 与 `isModuleConstHead` | **改** | 在规则唯一定义处新增统一入口 `tryExtractStaticTypeHead(ctx, e)`：排除已由前端定型为值表达式的节点（`e.ty !== undefined`，覆盖模块常量、关联常量、枚举/错误无载变体、const 泛型参数、局部/静态变量等），并对未经函数体定型的 `.jni` 蓝图契约 AST 兜底排除局部绑定、const 泛型参数与模块常量头 |
| 2 | `compiler/src/backend/c99/emit_call.ts:771` | `2b` 静态类型头分支仅排除 `isLocalShadowed`，导致非局部变量值接收者全员误入 `2b`；L842 `tryFindMonoMethod` 未过滤 `isSelf` 实例方法直接传 `recv = null` 报 `MISSING_SELF_RECV`；L848–854 在未确认命中内建静态方法前即发射 `bArgs` 实参求值，落空回退 `2c` 引发二次求值 | **改** | 入口改用单一真值 `tryExtractStaticTypeHead(ctx, targetExpr)`；纵深防线 ① 给 `tryFindMonoMethod` 增加 `callKind: "any" \| "static" \| "instance"`，`2b` 传 `"static"`（严禁命中 `isSelf === true` 实例方法）、`2c` 传 `"instance"`；纵深防线 ② 重构 `2b` 实参发射为惰性回调 `emitStaticArgs`，仅在确认命中 `BumpArena` 或 `tryEmitBuiltinStaticCall` 具体分支后才求值实参，杜绝落空前发射任何语句 |
| 3 | `compiler/src/backend/c99/emit_agg.ts:152` | `2. 类型名作为接收者的静态路径` 仅排除 `isLocalShadowed`，结构体/元组模块常量或关联常量作为字段访问基址（如 `ORIGIN.x`、`m.ORIGIN.x`、`Holder.Point.x`）时先闯入静态路径 | **改** | 入口同步改用单一真值 `tryExtractStaticTypeHead(ctx, e.target)`，值基址直入 `3. 实例字段访问`，并移除尾部冗余的 `isModuleConstHead` 重复判断；同时保持 `f64.MAX`、`isize.MAX`、`Ordering.Less`、`FaultCode.*`、`S.CONST`、`Enum.Unit`、`Err.Unit`（`e.target.ty === undefined`）100% 走静态成员/变体路径 |

### 1.2 下游协作签名触点（惰性求值实参）

检索命令：`rg -n "tryEmitBuiltinStaticCall|tryEmitBumpArenaStaticCall" compiler/src/backend/c99/`

| # | 文件:行号 | 现状 | 处置 | 理由 |
| :-: | :--- | :--- | :-: | :--- |
| 4 | `compiler/src/backend/c99/emit_builtin.ts:763` | `tryEmitBuiltinStaticCall` 接收已预先求值的 `args: readonly BuiltinCallArg[]`（全仓唯一调用点 `emit_call.ts:861`） | **改** | 改为接收 `argCount: number` 与惰性求值回调 `emitArgs: () => readonly BuiltinCallArg[]`（并延迟按需取 `getResultTy`），仅在明确匹配静态内建分支后才求值实参；返回 `null` 时保证零语句发射 |
| 5 | `compiler/src/backend/c99/emit_domains.ts:475` | `tryEmitBumpArenaStaticCall` 接收已预先求值的 `args`（全仓唯一调用点 `emit_call.ts:856`） | **改** | 同步改为接收 `argCount: number` 与惰性求值回调 `emitArgs`，仅匹配 `new`/`with_capacity` 后才求值实参 |

---

## 2. 修复表（SOP §4 / §4.1）

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 结论 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `D491-1`（`emit_call.ts` `2b` 与 `emit_agg.ts` `2` 劫持非局部变量值接收者/基址） | 静态类型头入口仅按语法路径+非局部变量判断，忽略前端权威定型 `e.ty !== undefined` 与模块常量头 | `emit_common.ts#tryExtractStaticTypePath` 全部 2 处消费点（`emit_call.ts:771`、`emit_agg.ts:152`） | 在 `emit_common.ts` 唯一定义处收口为 `tryExtractStaticTypeHead(ctx, e)`，统一拦截 `e.ty !== undefined`、局部遮蔽、const 泛型参数与模块常量头，消除两处重复判据 | **根本**（规则唯一定义处一次覆盖全部消费点，零按类型/名字特判，零旁注表） | 已关闭（待验收） | `E49` T23（`d491_const_recv_method_tests.ts` 9 项 64+32 位）+ `E50` `G5:D491-const-recv-method` |
| `D491-2`（`2b` `tryFindMonoMethod` 未过滤 `isSelf` 实例方法） | `tryFindMonoMethod` 未区分静态关联函数与带 `self` 实例方法 | `emit_call.ts` 全部 `tryFindMonoMethod` 调用点（`2b` 静态、`2c` 实例） | `tryFindMonoMethod` 增加 `callKind: "any" \| "static" \| "instance"` 过滤 `params[0]?.isSelf`，`2b` 仅匹配 `"static"`、`2c` 仅匹配 `"instance"` | **根本**（在方法单态查找唯一入口区分静态与实例契约） | 已关闭（待验收） | `E49` T23 + `E50` `G5:D491-const-recv-method` |
| `D491-3`（`2b` 落空回退 `2c` 前提前求值实参导致二次求值） | `emit_call.ts` L848–854 在未确认命中 `BumpArena` / 内建静态调用前即展开 `e.args` | `emit_call.ts` `2b` 内建静态探测与 `emit_builtin.ts#tryEmitBuiltinStaticCall` / `emit_domains.ts#tryEmitBumpArenaStaticCall` | 实参求值与 `requireResTy` 改为惰性回调，仅在确认命中具体静态内建分支后才求值实参，未命中返回 `null` 前零语句发射 | **根本**（从接口契约消除未确认命中前求值实参的可能，不建平行白名单表） | 已关闭（待验收） | `E49` T23 Case 5 副作用计数锁 + `E50` `G5:D491-const-recv-method` |

修法性质汇总：**根本 3 项 / 补丁 0 项 / 临时措施 0 项**（无新登记或退役临时措施）。

---

## 3. G2 先红与 G3 实现记录

### 3.1 G2 先红实测（基线 `395156d19`，未改任何编译器源码前）

- `cd compiler && node tests/c99/d491_const_recv_method_tests.ts`：**1 / 9 通过，8 / 9 失败**（全部 9 项前端 `prepareCheckedCoreProgram` 均为 0 诊断）：
  - Case 1 失败：`[MISSING_SELF_RECV]`（`PI.to_degrees`）；
  - Case 2 失败：`[MISSING_SELF_RECV]`（`m.PI.to_deg`）；
  - Case 3 失败：`[MISSING_SELF_RECV]`（`f64.MAX.is_pos_huge`）；
  - Case 4 失败：`[MISSING_SELF_RECV]`（`Ordering.Less.rank`）；
  - Case 5 失败：`[GC_EXPR_DUPLICATE_EMIT]`（`PI.clamp(c.bump_f(0.0), c.bump_f(2.5))` 中 `2b` 提前发射实参后回退 `2c` 重复发射 `c`）；
  - Case 6 失败：`[MISSING_SELF_RECV]`（`ORIGIN.sum`）；
  - Case 7 通过（静态调用反向守护 + `UNKNOWN_STATIC_CALL` / `UNKNOWN_STATIC_MEMBER` 失败关闭）；
  - Case 8 失败：`[MISSING_SELF_RECV]`（32 位 `PI.twice`）；
  - Case 9 失败：`[MISSING_SELF_RECV]`（`.jni` 蓝图契约 `requires PI.half() > 1.0`）。
- `cd compiler && node tools/c99_diff.ts --filter D491`：**0 / 1 通过，1 / 1 失败**（`FAIL [G5:D491-const-recv-method] [MISSING_SELF_RECV] 实例方法 to_degrees 缺少接收者`）。

### 3.2 G3 实现与局部验证

- 代码与测试提交：`fe75b1c11`（改动 8 个文件，+808 / -47 行）：
  - `compiler/src/backend/c99/emit_common.ts`（新增唯一入口 `tryExtractStaticTypeHead`）
  - `compiler/src/backend/c99/emit_call.ts`（入口切至 `tryExtractStaticTypeHead`、`tryFindMonoMethod` 静态/实例区分、惰性实参回调 `emitStaticArgs`）
  - `compiler/src/backend/c99/emit_agg.ts`（入口切至 `tryExtractStaticTypeHead` 并移除尾部重复 `isModuleConstHead`）
  - `compiler/src/backend/c99/emit_builtin.ts`（`tryEmitBuiltinStaticCall` 惰性 `emitArgs` + `getResultTy`）
  - `compiler/src/backend/c99/emit_domains.ts`（`tryEmitBumpArenaStaticCall` 惰性 `emitArgs`）
  - `compiler/tests/c99/d491_const_recv_method_tests.ts`（新增，9 项 64+32 位双端全矩阵，内置 0 诊断前置校验）
  - `compiler/tests/lower/c99_abi_lower_tests.ts`（接入 `E49` T23）
  - `compiler/tools/c99_diff.ts`（接入 `E50` `G5:D491-const-recv-method`）
- 局部验证实测：
  - `cd compiler && npm run typecheck`：0 错误；
  - `cd compiler && node tests/c99/d491_const_recv_method_tests.ts`：**9 / 9 通过**（2117 ms，64 位 `jrt ↔ C99` 原生运行均 `auditLiveAllocs == 0`，32 位 `targetPtrBytes: 4` 零错误生成）；
  - `cd compiler && node tools/c99_diff.ts --filter D491 --sanitize`（Clang + ASan/UBSan/LSan）：**1 / 1 通过**（0.69s）；
  - `cd compiler && JENNY_CC=gcc node tools/c99_diff.ts --filter D491`（GCC）：**1 / 1 通过**（0.35s）；
  - `cd compiler && node tools/regress.ts --only E37,E43,E49`：3 / 3 通过（`E37` src 9/9、runtime 0/0；`E43` 159 文件 0 违规；`E49` 23 / 23 通过）。

---

## 4. G4 提交态实测验证（基于提交 `fe75b1c11`）

### 4.1 主控提交态自检（`node tools/orchestrator.ts verify`）

- 提交 `5f8a528a`（含实现提交 `fe75b1c11` 与台账更新提交 `5f8a528ac`，耗时 `577.3s`，已由主控入账）：**✅ 通过**：
  - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
  - `6 impact_scan`：`[PASS]` 按全空预测清单比对（0 预期外差异）；
  - `8 patch_census`：`[PASS]` 当前树 vs 基准树合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`（全 7 项 0 净增）；
  - `9 formal_check`：`[SKIP]` 未触及 `formal/` 触发路径；
  - `regress`：**52 / 52 全绿**（含 `E19` 0 错误、`E37` 9/9、`E43` 159 文件 0 违规、`E49` 23/23 含新增 T23、`E50` Clang+ASan/UBSan/LSan 与 GCC 常驻档含新增 `G5:D491-const-recv-method`）；
  - `regress --catalog`：**一致**。

### 4.2 补丁指标实测（`python3 docs/tests/patch_census.py compiler <develop 导出副本>/compiler`）

| 指标 | S（形状分派行） | F（分派函数数） | T（旁注表） | R（轮次标记） | W（遍历入口） | K（侧信道字段） | G（全局可变） |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| 当前树（`fe75b1c11`） | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
| 基准树（`develop`） | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
| **净增减** | **0** | **0** | **0** | **0** | **0** | **0** | **0** |

全部 7 项补丁指标均为 **0 净增**。

### 4.3 撤回变异自证（在 `git archive HEAD` 临时导出副本上执行 4 刀）

| 变异编号 | 撤回目标 | `E49` T23 结果 | `E50` D491 结果 | 击杀判定 |
| :--- | :--- | :---: | :---: | :---: |
| `M1_withdraw_call_head_guard` | 仅撤回 `emit_call.ts` `2b` 的 `tryExtractStaticTypeHead`（保留 `isSelf` 过滤与惰性实参） | 失败（`UNKNOWN_STATIC_CALL` on `Fast.code`，rc=1） | 失败（`UNKNOWN_STATIC_CALL` on `Fast.code`，rc=1） | ✅ 击杀 |
| `M2_withdraw_agg_head_guard` | 仅撤回 `emit_agg.ts` `2` 的 `tryExtractStaticTypeHead` | 失败（`UNKNOWN_STATIC_MEMBER` on `Point.x`，rc=1） | 失败（`UNKNOWN_STATIC_MEMBER` on `Pt.x`，rc=1） | ✅ 击杀 |
| `M3_withdraw_call_head_and_isSelf` | 撤回 `emit_call.ts` `tryExtractStaticTypeHead` 与 `tryFindMonoMethod` `"static"` 过滤 | 失败（`MISSING_SELF_RECV`，rc=1） | 失败（`MISSING_SELF_RECV`，rc=1） | ✅ 击杀 |
| `M4_withdraw_head_and_lazy_args` | 撤回 `emit_call.ts` `tryExtractStaticTypeHead` 与 `emitStaticArgs` 惰性求值 | 失败（`GC_EXPR_DUPLICATE_EMIT`，rc=1） | 失败（`UNKNOWN_STATIC_CALL`，rc=1） | ✅ 击杀 |

撤回变异击杀率：**4 / 4（100%）**，且每一刀均同时击杀 `E49` 与 `E50`。

### 4.4 文档审计（`node compiler/tools/docs_audit.ts`）

- 终版提交前实测退出码 `0`（0 错误）。

---

## 5. 没做 / 交接

- **实现提交哈希**：`fe75b1c11`（台账更新与 `verify` 锁定提交：`5f8a528ac`，工作分支 `orch/T-20261216-d491-c99-const-recv-method`）；
- **声称关闭的缺陷与验收项**：`D491`（已更新 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d491) 总览短状态为 `待验收` 并在详情卡片状态轨迹末尾追加条目）；交接单 §2.2 全部 9 类 `E49` T23 用例（64+32 位，含配对 `.jni` 蓝图契约兜底）与 `E50` `G5:D491-const-recv-method` 双端黄金差分用例全部落地并通过；
- **G2 与 G4 摘要**：
  - G2 先红：`E49` T23 1/9 通过、8/9 失败（7 项 `[MISSING_SELF_RECV]` + Case 5 `[GC_EXPR_DUPLICATE_EMIT]`），`E50` D491 0/1 通过（`[MISSING_SELF_RECV]`）；
  - G4 提交态实测：`node tools/orchestrator.ts verify` 一次通过（`regress` 52/52、`--catalog` 一致、`impact_scan` 0 预期外、`patch_census` 7 项 0 净增），导出副本撤回变异 **4 / 4（100%）**同时击杀 `E49` 与 `E50`，`docs_audit.ts` 退出码 `0`；
- **修法性质**：**根本 3 项 / 补丁 0 项 / 临时措施 0 项**（无新登记或退役临时措施）；
- **已知未做**：当前 Linux `aarch64` 宿主无 32 位原生 C 工具链，32 位覆盖已由 `E49` T23 的 `generateC99Program(..., { targetPtrBytes: 4 })` 校验覆盖；真 32 位原生编链运行按交接单由用户在 Windows 宿主补测；
- **范围外核对**：未改动 `docs/design/specs/**`、`library/**`、`runtime/**`、`formal/**`、`tools/**`、`docs/plan/**`、`MEMORY.md`、`docs/design/archive/**`，未顺手改动 `D488`–`D490` 等其他开放缺陷。

## 需留意事项（告知）

- 本单未改动检查器前端或 `jrt`，不涉及新种子 `fuzz` 登记；`D491` 根治合入 `develop` 后即可解除标准库批次 `B-20261215-s1-1` 第 4 单 `T-20261215-s1-1-math-mod`（`PI.to_degrees().approx_eq(...)`）的阻塞。
- 32 位覆盖已在当前 Linux `aarch64` 宿主经 `targetPtrBytes: 4` 全套单态化与 C99 代码生成验证通过，真 32 位原生编链运行需按交接单由用户在 Windows 宿主补测。

## 流程摩擦

无
