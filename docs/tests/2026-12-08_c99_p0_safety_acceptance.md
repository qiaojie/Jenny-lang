# T-20261208-c99-p0-safety 独立验收报告

- **任务**：`T-20261208-c99-p0-safety`（批次 `B-20261208-c99-p0-safety`）——C99-P0：运行期内存安全与静默错码全清零
- **验收线**：`claude-acceptance`，2026-12-08
- **验收对象**：`f34033da`（核心实现 `111360a7`；merge-base `be03cdd7`，改动 20 个文件）
- **基线对照**：merge-base 只读副本 `/tmp/jenny_orch_export_h52Fls`
- **留出探针**：[`2026-12-08_c99_p0_safety_acceptance_probes/`](./2026-12-08_c99_p0_safety_acceptance_probes/README.md)
- **结论**：**退回返工**（P0-8 逃逸视图守卫提升引入回归：误报 `ArenaError.Borrowed` 与 arena 整块泄漏；其余 9 项修复合格）

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 49 / 49 通过（复用 PREFLIGHT `111360a7` 实测；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=79 F=29 T=5 R=243 W=123 K=47 G=12`，与实施日志 §7.6 一致（7 项 +0） |
| `impact_scan` | 可比文件 8742 个，预测外变化 0 |
| 新种子 fuzz | `401483001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz（`--gc-fault`） | `401483002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发（未改 `formal/` 触发路径） |
| 铁律核对 | `git diff be03cdd7 HEAD -- compiler/src/verify compiler/src/backend/lower/abi.ts compiler/src/core` 为空 |

## 2. 实施方数字核对

- `p0_safety_tests` 9 / 9（`sanitize=true bits32=true`）：在 `/tmp` 副本复跑，**9 / 9 通过，12.2 秒**，与日志一致。
- E48 16 / 16、E49 11 / 11、tsc 0 错误、`lower_import_guard` 37 / 37：与主控事实块 E48 / E49 / E19 / E43 一致。
- 实施方 fuzz 种子 `401483000`（日志 §7.5）未复跑；主控另用 `401483001` / `401483002` 实测为 0 / 0。
- 撤回变异 M1–M5：未逐刀复跑，验收线另做 6 刀（§4），机制一致。

## 3. 五维留出探针

C99 均以 `--sanitize=address,undefined,leak --rt-audit=alloc` 运行；“基线”指 merge-base 副本。

| 编号 | 探针 | 维度 | 本单提交 | 基线 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | `h01_prop.jn`（P0-2 字段 / 数组元素 / `heap` 宿主字段 / `Vec` 元素 / 嵌套字段 `?` 投影，`null` / 错误路径，`(own o)?`，`SharedValue` 字段绑定） | 本地 | jrt ✓；C99 8 入口 + 汇总全 0 活块、0 消毒器报错 | `h01a` double free；`h01c` / `h01e` / `h01f` / `h01g` ASan UAF |
| H02 | `h02_discard.jn`（P0-3 嵌套 `match`/`if`、`if is`、`catch`、循环体丢弃，臂尾新建拥有临时值） | 本地 | 全通过，0 活块 | `h02b` / `h02c` UAF，`h02e` double free |
| H03 | `h03/`（P0-1 成员导入 / 模块限定 / 实例方法 / 静态关联 / 泛型 `own` / `heap` 形参再拆箱；P0-4/7 成员导入与模块限定泛型函数值四单态；P0-9 `lib.assert` / `lib.ok`） | 成员导入、模块限定、`.jni`/`.jn` 配对 | 全通过，0 活块 | `h03a` / `h03b` double free；`h03c` UBSan 错型调用 + SEGV |
| H04 | `h04_fnval.jn`（结构体字段里的函数值、`Big`/`String`/`i64` 三单态、高阶传参、`mut` / `own` 形参泛型函数值） | 本地 | 全通过 | `h04a` UBSan + SEGV；`h04b` UBSan |
| H05 | `h05_ord_def.jn`（`[2]String`、`[2][2]i64`、含数组元组、切片前缀比较、`Range ==`；枚举 / 错误记录 `String` 默认值、泛型枚举默认值、`raise` 路径默认值） | 本地 | 全通过 | 汇总断言失败（默认值 / 比较结果错） |
| H06 | `h06_arena.jn`（P0-8 只读实参链 + 同句写调用、循环内链式调用、嵌套 `if` 壳逃逸视图） | 本地 | 全通过 | `h06a` 返回 `ArenaError.Borrowed`；嵌套 `if` 视图提前掉锁 |
| H07 | `h07_shadow.jn`（用户 `println` / `print` / `unreachable` / `panic`） | 同名异源 | 全通过 | 被内建劫持，`unreachable` 故障退出 |
| H08 | `h08_stack32.jn`（`--target-bits=32` `new stack` 多尺寸分块，单入口与 `--all`） | 32 位 | `LIVE_ALLOCS=0`，值 147150 / 60000 正确 | `site=rt_stack:chunk` 泄漏 1 块 |
| **R01** | `r01/r01_view_guard_promote.jn`（控制流壳产出视图但**不进绑定**：`while` 条件、语句内下标、实参、循环体） | 本地 | **`r01_cond` / `r01_stmt` / `r01_arg` 断言失败（误报 `ArenaError.Borrowed`）；`r01_leak` `LIVE_ALLOCS=3`（`rt_arena:first_chunk` / `side_vec` / `seg`）**；`r01_body` 通过 | **全部通过，0 活块** |
| X01 | `d410/x01_view_guard_lifetime.jn`（`s.get()?[0..2]` 与 `head(s.get()?)` 落入绑定） | 本地 | jrt 与 C99 结果不同 | 与本单相同（基线既有，登记 `D410`） |

说明：

- 检查器拒绝的写法不计入探针：结构体字段不能是 `T ! E`（`E0105`）；`return h.o?` 字段移出与 `peek(o?)` 只读实参整值传入报 `E0211`；局部 `val gid` 遮蔽同名泛型函数报 `E0316`。这些维度由前端拦截。
- 32 位下 H01 / H03 / H06 被前端拒绝（目标相关的载荷与类型宽度诊断），32 位只用 H02 / H04 / H05 / H07 / H08 实跑，均 0 活块。
- H04 初版写 `(h.f)(4)`（括号包字段的间接调用）时，两侧都在代码生成阶段报 `GC_EXPR_DUPLICATE_EMIT` 失败关闭。这属于问题分析报告 §P1-G，已排入 `C99-P1b`，不另登记。

## 4. 撤回变异（`/tmp/acc_mut` 副本，已删除）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| V1 | `emitPropagateExpr` `TypeNullable` 分支原地投影（实施方 M2 只撤了 `TypeResult` 分支） | `P0_02` 变红；H01 汇总 double free |
| V2 | `emitIfExpr` 模式分支 `promoteEscapingArenaViewGuards`（step0 补触点） | `P0_08` 变红（期望 730，实得 540） |
| V3 | 内建自由函数分派的 `e.callee.declKey === undefined` 守卫 | `P0_09` 变红（C 编译失败）；H07 `unreachable` 故障 |
| V4 | 枚举记录变体省略字段默认值补齐循环 | `P0_06` 变红；H05 汇总断言失败 |
| V5 | `findArenaPlaceChainRoot` 恒返回 `null`（调用期守卫不释放） | `P0_08` 变红（`ArenaError.Borrowed`）；H06 `h06a` 同 |
| V6 | `emitMatchExpr` 不透传 `discardResult` | `P0_03` 变红（ASan）；H02 `h02b` / `h02e` UAF |
| 根因确认 | `promoteEscapingArenaViewGuards` 置空 | R01 四格全部转绿，确认 R01 回归来自这个函数 |

6 刀都精准变红，新增回归测试锁住了对应分支。

## 5. 修法性质独立判定

| 编号 | 判定 | 依据与唯一定义处 |
| :-- | :-- | :-- |
| P0-1 | 根本 | `emitOwnUnboxHeap` 由 `emitOwnExpr` 与 `emitSingleCallArg` 共用；直接 / 方法 / `dyn` / 间接 / 内建 / 变体调用都走 `emitSingleCallArg` + `marshalAndHandoffCallArgs` |
| P0-2 | 根本 | `emitPropagateExpr` 两个分支凭 `inner.tempAliveFlag === null` 走原地投影，保留 `sourceLocalAliveFlag` / `sourceLocalGcRootRef`；H01 与 V1 佐证 |
| P0-3 | 根本 | `discardResult` 从 `ExprStmt` 和各语句丢弃位递归透传到 `emitBlock` / `if` / `match` / `catch` |
| P0-4 / P0-7 | 根本（附提醒） | `lowerFnTypeAbi` 单一入口，thunk 逐参桥接，不改 `lowerFnSignature`；`[0]` 盲取已删。**提醒**：`inferFnValueTypeArgs` 在后端按结构重新合一推导函数值的类型实参，原因是前端在函数值位置不写 `dictArgs`。现在只有这一个定义（mono 与 emit 共用），不算平行表；但长期看应由前端记录实例化（见告知项） |
| P0-5 | 根本 | `ensureOrdFn` 补 `TypeArray` / `TypeSlice`，`ensureEqFn` 补 `Range` / `RangeInclusive`，3 处兜底改为抛错；未补 `TypeNullable` / `TypeRef(heap)` |
| P0-6 | 根本 | 枚举记录变体 `3b` 与 `emitErrorRecordConstruct` 补默认值，`ErrorVariantMeta` 带默认表达式，mono 同步扫描 |
| P0-8 调用期释放 | 根本 | `findArenaPlaceChainRoot` + `forceTempGuard`，调用返回前释放，三值条件 `=== "no"` 失败关闭 |
| **P0-8 逃逸视图提升** | **有缺陷（退回）** | `promoteEscapingArenaViewGuards` 只看控制流壳的结果类型是不是视图（`isViewType !== "no"`），没看这个值是否真的进入外层绑定。不进绑定时守卫也被提到外层作用域、保持非临时，于是：① 语句内临时使用（`(if …)[1]`、`sum2(match …)`）的读守卫活到作用域末，之后 `get_mut()` 误报 `ArenaError.Borrowed`，`jrt` 与基线都返回成功；② 放在 `while` 条件里时，同一个帧槽每轮重新加锁，旧守卫没有释放，arena 读者计数无法归零，退出时 `rt_arena` 3 块泄漏 |
| P0-9 | 根本 | `ok` / `err` 与内建自由函数分派统一以 `declKey === undefined` 为前提（D268） |
| P0-10 | 根本 | `__jn_stack_domain_teardown()` 改为非测试态公开，在 4 处 `jn_entry` 域退出与 `__jn_domain_reset_for_next_test` 调用，位置在 GC `#if/#else` 之外；E48 已补幂等与重建用例 |
| 同源连带 | 根本 | `rt_handle.c` 释放空 `rcheck` 侧表、`rcheckRoots` 改 `uintptr_t` 强转，服务于 P0-1 `rcheck` 用例的零泄漏，范围可控 |

`patch_census` 7 项 +0，没有新增 `TEMP(Txx)`。

## 6. 运行期夹具前置校验

`p0_safety_tests.ts` 的 `buildAndRunC99Fn` 和 `runJrtFn` 都先调 `prepareCheckedCoreProgram`，并断言 `totalErrors === 0`。经 `c99_abi_lower_tests.ts` `T11` 挂入 E49。没有发现静默 SKIP（本机 ASan 与 `-m32` 都实跑了）。

## 7. 必改清单（退回）

1. **`promoteEscapingArenaViewGuards` 只对真正进入外层绑定的视图值生效**（`compiler/src/backend/c99/emit_stmt.ts` 及 `emitBlock` / `emitIfExpr` 模式分支 / `emitMatchExpr` / `emitCatchExpr` 四个调用点）。控制流壳的值只是语句内临时值时（下标、实参、算术、`while` 条件），提升后的守卫必须仍按语句级临时守卫处理，由所在语句的 `emitTempDropsSince` 释放，循环条件则每轮释放。建议做法：提升时把守卫转成外层深度的临时守卫槽，再由 `ValStmt` / `VarStmt` 在绑定视图类型（`isViewType !== "no"`）时把初值求值期间新建的临时 arena 守卫收为作用域级。这样嵌套壳也能逐层成立。不要按语法形状逐个特判。
2. **把 R01 五格补进 `p0_safety_tests.ts` 的 `P0_08`**（`while` 条件、循环体、语句内下标、`match` 壳作实参、条件位泄漏），要求 `jrt ↔ C99` 双后端对拍、`live_allocs == 0`。原有 L0 视图保护三格（`if` / `if is` / `match` 进绑定）必须仍然变红锁死。
3. 复跑 E49、`E0106-P17`、留出探针 `h06_arena.jn` 与 `r01/`，并在任务日志补提交态实测。

## 需留意事项（告知）

- **新登记台账 `D410`**（🟡 Minor，开放）：`s.get()?[0..2]` 与 `head(s.get()?)` 派生视图落入绑定后，`jrt` 在语句末释放读守卫，C99 保持到作用域末，两后端结果不同。merge-base 基线 1:1 复现，非本单引入，与本单退回项不同根因。需要先按 `R11 §4.2` / `R08 §4.1` 判定哪一侧正确，建议在 `C99-3` 全量差分前处理。
- `GC_EXPR_DUPLICATE_EMIT`：`(h.f)(4)` 这类括号包字段的间接调用两侧都在代码生成阶段失败关闭，属问题分析报告 P1-G，已排入 `C99-P1b`，不另登记。
- `inferFnValueTypeArgs` 在后端按结构合一重推函数值类型实参，原因是前端在函数值位置不写 `dictArgs`。现在只有一个定义，不阻塞本单；建议后续由前端记录实例化，后端只消费。
- 门禁覆盖面提醒：两组新种子 fuzz 与 E23 / E24 都没有抓到 R01，原因是 fuzz 语料不产生“arena 视图在控制流壳里、不进绑定”的形态。本单返工补的 `P0_08` 格是这一形态目前唯一的锁。

## 流程摩擦

无。
