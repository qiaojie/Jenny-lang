# 验收报告：`T-20261215-d487-mono-isize-headkey`（`D487` 单态化宿主头键按字长规范化 `isize`/`usize`）

- **验收方**：`claude-acceptance`（独立验收，2026-12-16）
- **验收对象**：`orch/T-20261215-d487-mono-isize-headkey` @ `49d2d48d`（实现提交 `57d826b6c`），merge-base `80ee7103`，相对基线改动 16 个文件
- **基线副本**：`/tmp/jenny_orch_export_1iupUe`（merge-base 只读导出）
- **交接单**：[`T-20261215-d487-mono-isize-headkey.md`](../handoff/T-20261215-d487-mono-isize-headkey.md)；**任务日志**：[`T-20261215-d487-mono-isize-headkey.md`](../log/tasks/T-20261215-d487-mono-isize-headkey.md)；**范围决策**：[Q1 选 A](../orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md)
- **留出探针**：[`2026-12-15_d487_mono_isize_headkey_acceptance_probes/`](./2026-12-15_d487_mono_isize_headkey_acceptance_probes/README.md)
- **结论**：**已验收**（附告知项，回执 `PASS_WITH_NOTES`）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 通过 52/52（复用 PREFLIGHT 在 `d581e22a` 上的实测，之后只改了回归不读的路径；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，和实施日志报的基线值相同，0 净增 |
| `impact_scan` | 可比文件 6293 个，预测外变化 0 处（全空预测比对） |
| 新种子 `fuzz` | 种子 `226118001`：退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `226118002`：退出码 0，健全性缺陷 0 / 0，GC 审计 0，R5b 0 |
| `formal_check` | 未跑（没碰 `formal/` 触发路径） |
| 分项 | `E19` tsc 0 错误；`E49` 22/22（含 T22）；`E50` 主档 runtimeDiffPassed=87、failed=0，GCC 常驻档通过；`E16` 3531/3531；`E23`/`E24` 健全性缺陷 0 |

## 2. 审阅与修法性质判定

逐行看了 `diff -ru` 基线 → 待验树的 5 个编译器源码文件：

| # | 位置 | 改动 | 独立判定 | 依据 |
| :-: | :-- | :-- | :-: | :-- |
| 1 | `sema/type_subst.ts#implTargetHeadKey` | 加可选参数 `targetPtrBytes`，传了就走同文件的 `canonScalarForMatch`；不传时行为不变（`buildAssocTypeIndex` L852、`reduceTypeWithAssocInternal` L1047 不受影响） | **根本** | 规范化只有一个定义处（`canonScalarForMatch`），没有新加映射表 |
| 2 | `backend/lower/mono.ts` 10 处头键 | 全部改成走一行的无状态封装 `monoHeadKey(ctx, t)`；复查后全文件只剩 import 和封装里各一处 `implTargetHeadKey` | **根本** | 索引侧和查找侧用同一个口径，没有只修 L1765 一个点 |
| 3 | `mono.ts` L1776 `isConcreteBuiltinStaticHost` | 静态关联函数的 `effectiveSelfTy` 把零形参内建名义类型也算进来（判据是 `BASE_BUILTIN_INDEX.decls.{structs,enums}` 且 `typeParams.length === 0`） | **根本** | 复用内建声明真值表，没写死类型清单 |
| 4 | `runtime/jrt.ts` 8 处方法/算符表读写 | 统一经同文件已有的 `this.normHead` 归一（`*` 不动） | **根本（64 位口径）** | 和 `defineAssoc`/`dictOfAssoc`/`matchRPat` 同口径；但 `jrt` 的 `normHead` 本来就固定 64 位，32 位目标下的影响见 §5（`D488`） |
| 5 | `verify/decl_check/call_sig.ts` | 静态关联函数、`genericArityOf`、`calleeDeclOf` 先按原名查，查不到再按 `normHead(host, pb)` 查；L604 `recvBucketOf` 补传 `pb` | **根本** | 和 `decl_index.ts` 建桶用的 `impl_pat.ts#normHead` 同一真值，字长取自 `typeQueryContext.targetPtrBytes` |
| 6 | `backend/c99/emit_expr.ts` L870–874 | `instBinop` 改为统一经 `ctx.substType(...)` 代换（原来只在 `typeEnv.has` 时代换，漏了 `Self`） | **根本** | 去掉了局部旁路，回到唯一的代换入口；这是 Q1 列出的 4 个文件之外的第 5 个文件，见告知第 2 条 |

0 补丁、0 临时措施，没有新增 `TEMP(Txx)`。`post_inst.ts` L660（Q1 证据里提到的原名查表）没改；H10 方法级泛型静态关联函数 `isize.pick<U>` 在 64 位双端和 32 位单态化下都正确，没有发现这条路径漏了。

## 3. 撤回变异（在 `/tmp/d487_mut` 副本上逐刀做，做完即还原，测完已删除副本）

每刀跑三样：本报告留出探针 `run_probes.ts`（变异时是 H01～H09 共 9 条，H10 是之后补的）、`E49` T22（`tests/c99/d487_mono_isize_headkey_tests.ts`）、`E50` `c99_diff.ts --filter D487`。

| 刀 | 撤回内容 | 留出探针 | E49 T22 | E50 D487 | 判定 |
| :-- | :-- | :-: | :-: | :-: | :-: |
| M0 | 不变异（对照） | 9/9 通过 | 7/7 | 通过 | — |
| M1 | `monoHeadKey` 不传字长（还原为无字长 `implTargetHeadKey(t)`） | 0/9 | 2/7 | FAIL | ✅ 击杀 |
| M2 | `isConcreteBuiltinStaticHost` 恒为 `false` | 6/9 | 6/7 | FAIL | ✅ 击杀 |
| M3 | `jrt.ts` 还原为基线 | 1/9 | 2/7 | FAIL | ✅ 击杀 |
| M4 | `call_sig.ts` 还原为基线 | 6/9 | 6/7 | FAIL | ✅ 击杀 |
| M5 | `emit_expr.ts` 还原为基线 | 7/9 | 6/7 | FAIL（`C_COMPILE_FAILED`） | ✅ 击杀 |
| M6（验收自加） | `monoHeadKey` 字长写死成 8（不看 `ctx` 里的目标字长） | 1/9 | 2/7 | 通过（E50 只有 64 位，属预期） | ✅ 击杀（32 位断言抓到） |

6/6 击杀，实施方报的 M1～M5 5/5 已复现。M6 说明 32 位断言真的锁住了“按目标字长”这一点，不只是“做了规范化”。

## 4. 五维留出探针（[`…_acceptance_probes/`](./2026-12-15_d487_mono_isize_headkey_acceptance_probes/README.md)）

执行器 `run_probes.ts` 每条都先做 `prepareCheckedCoreProgram` 零诊断前置校验（64 / 32 位各一次）；64 位用 `jrt` 和 C99 原生实跑（带 `auditAlloc`，要求 `live=0`）；32 位用 `generateC99Program(..., targetPtrBytes: 4)` 生成，并对 `[MonoFns]` / `[VTables]` 断言该有的实例有、不该有的实例没有。

| 编号 | 维度 | 待验树 | 基线 |
| :-- | :-- | :-- | :-- |
| H01 | 本地：与 `std.math` 同构，`isize { 16 }.is_power_of_two()`、`isize { 17 }.next_power_of_two() == 32`、默认方法、`dyn` 擦除 `usize` | ✅ 64 位 jrt=C99=111132、live=0；32 位 `i32`/`u32` 实例与虚表齐全，无 `i64`/`u64` | ✗ jrt `未定义的方法 int.has_next`，C99 `BUILTIN_METHOD_UNSUPPORTED (i64.is_power_of_two)` |
| H02 | 成员导入：`import d487h2.ext.{Bits}` 跨模块实例方法与 `isize.mk`/`usize.mk` | ✅ 7139 / 32 位齐全 | ✗ `E0348` ×2 |
| H03 | 模块限定：`m.Sz.mk(...)`（`pub type Sz = isize`）、`m.Us.mk`、`dyn m.Vv` | ✅ 338 / 32 位实例与两张虚表齐全 | ✗ `E0348` ×2 |
| H04 | 同名异源：两模块同名 Trait `Tag`，经 `isize`/`usize`/`i64` 调用 | ✅ 100100200 / 32 位 `i32:Tag~s1`、`u32:Tag~s2`、`i64:Tag~s1`，无 `u64` | ✗ jrt `未定义的方法 int.tag`，C99 `BUILTIN_METHOD_UNSUPPORTED` |
| H05 | 配对 `.jni`/`.jn`：蓝图声明 `impl Pw for i64/i32` 无体桩，经 `isize` 调用 | ✅ 1032 / 32 位只有 `i32` | ✗ 同上 |
| H06 | 泛型：`twice<T: Step>` 以 `isize`/`usize` 实例化，`Holder<usize>` 方法体内调用 | ✅ 13007013 / 32 位只有 `i32`/`u32` | ✗ 同上 |
| H07 | 对抗·重叠：同一 Trait 同时 `impl … for isize` 与 `impl … for i64` | ✅ 64 位报 `E0317`；32 位合法，`i32:Ov` 和 `i64:Ov` 各一份 | ✗ 32 位缺 `i32:Ov` 实例 |
| H08 | 对抗·字长负例：只有 `impl … for i64`，用 `isize` 调实例方法和静态关联函数 | ✅ 64 位 65；32 位报 `E0339` | ✗ 64 位误报 `E0348` |
| H09 | `s.len().as<usize>()` 调 `half`/`dbl`，和 `u64` 混用 | ✅ 4206099 / 32 位 `u32` 两方法 + `u64:dbl`，无 `u64:half` | ✗ jrt / C99 均失败 |
| H10 | 方法级泛型静态关联函数 `isize.pick(isize { 10 }, true)` | ✅ 1121 / 32 位 `i32:Pk#pick<bool>` 与 `i64:Pk#pick<i64>` | ✗ `E0348` |

**合计：待验树 10/10 通过，基线 0/10。** 32 位只核对到单态化和 C99 生成为止：当前 `aarch64` 宿主编 32 位 `rt_core.c` 时缺 `bits/wordsize.h`，跑不了原生 32 位程序，和交接单写的覆盖口径一致。

## 5. 五项强制核查

1. **实测核对**：实施方报的 `E49` T22 7/7、`E50` D487 1/1、撤回变异 5/5，本轮都已独立复现（§3 M0～M5）；`regress` 52/52、`patch_census` 0 净增、fuzz 零缺陷和主控事实块一致。实施方的 fuzz 种子 `226118000` 已登记在批次 `fuzz_seeds.json`。
2. **修法性质**：见 §2，6 处全部判为根本。
3. **台账只追加**：实施方对 `D487` 只改了总览短状态（`已排单 → 待验收`），并在状态轨迹末尾追加一条，没有改写历史行；本轮在末尾追加“已验收”一条，总览改为 `已验收`。
4. **健全性与范围外缺陷分流**：本单引入的健全性缺陷 **0**。留出探针另外查出 3 个问题，已登记台账（详见下面的“需留意事项”），都不计入本单 `soundness_defects`：
   - **`D488`**（🟡）：`jrt` 在 `--target-bits=32` 下按固定 64 位处理 `isize`/`usize`。基线上 `isize` 传给 `i32` 形参就报 illtyped、经 `isize` 调 `impl … for i32` 报“未定义的方法”、`isize` 溢出不报错。这些说明 32 位 `jrt` 本来就没有按目标字长建模。本单的 `jrt.ts` 归一沿用了这个固定 64 位口径，结果“同一 Trait 同时 `impl for isize` 和 `impl for i64`”这种只有 32 位才合法的程序，在 32 位 `jrt` 下从基线的通过（只是碰巧按声明名分了桶）变成误分派。根因是 `jrt` 缺字长模型，属基线既有；交接单也写明本单 32 位只核对 C99 单态化和代码生成，`jrt` 双端实跑只做 64 位，所以 32 位 `jrt` 不在本单声明关闭的路径里。
   - **`D489`**（⚪ 能力缺口）：Trait 里有签名提到 `Self` 的方法时，C99 做 `dyn` 擦除会报 `LAYOUT_UNRESOLVED`。基线用 `u64`/`i64` 就能 1:1 复现，和 `isize` 无关。
   - **`D490`**（🟡）：`val d: dyn E = u64 { 64 }` 检查器放行，`jrt` 报 `UAF <临时>`，C99 加 ASan 跑正常；同样写法换成结构体会报 `E0207`。基线 1:1 复现，和 `isize` 无关。
5. **运行期夹具前置校验**：新增的 `d487_mono_isize_headkey_tests.ts` 7 项正例都在 `checkAndGenC99` 里先断言 `prepared.totalErrors === 0`；`c99_diff.ts` 的 `G5:D487` 走 `c99_diff` 统一的前置 `check`（基线红时报“前端 check 失败”可以作证）。没有缺校验、也没有不写理由的豁免。

## 需留意事项（告知）

1. **新登记台账 `D488`**：32 位 `jrt` 不按目标字长建模 `isize`/`usize`（基线既有）。另外，本单让一个只在 32 位合法的程序（同一 Trait 同时 `impl for isize` 和 `impl for i64`）在 32 位 `jrt` 下由通过变成误分派。C99 和 64 位 `jrt` 不受影响。修法写在卡片里：给 `Runtime` 下传目标字长、复用按字长的 `normHead`；如果决定 `jrt` 只支持 64 位，就让 `run --target-bits=32` 明确拒绝或告警。
2. **改动面比 Q1 拍板的 4 个文件多一个**：`backend/c99/emit_expr.ts` L870–874，2 行改动，让 `instBinop` 统一经 `ctx.substType` 代换。这是交接单 §2.2 第 2 项“复核下游路径无类型冲突”时发现的，交接单要求的 `isize.mk(v: Self)` 用例要靠它才能生成 C99；实施方在日志里写明了，撤回变异 M5 能击杀，`E50` 87/87 和 `E16` 全量都没有回退。验收判定它是根本修复，并且在交接单要求的复核范围内。
3. **新登记台账 `D489`、`D490`**：留出探针顺带发现的基线既有问题，和 `isize` 无关，不阻塞 `std.math`。
4. **32 位覆盖面提醒**：本单 32 位只验到单态化和 C99 代码生成，当前宿主编不了 32 位运行时；真 32 位原生编链运行还要用户按交接单在 Windows 宿主补测。

## 流程摩擦

无。

## 结论

**已验收**。`D487` 根本修复合格：5 个编译器源码文件、10 处头键和同源 4 处都已收敛到单一规范化口径；留出探针 10/10（基线 0/10）；撤回变异 6/6 击杀；主控门禁全绿；本单健全性缺陷 0。范围外新登记 `D488`～`D490`，留待后续排期。
