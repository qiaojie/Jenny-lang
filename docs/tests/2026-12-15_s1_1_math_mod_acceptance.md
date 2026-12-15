# T-20261215-s1-1-math-mod 独立验收报告（`std.math` 门面与扩展 Trait，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线，异构独立验收），2026-12-16
- **验收对象：** 提交 `65a4f897`（分支 `orch/T-20261215-s1-1-math-mod`；merge-base `5d6d1469`）；实现 `library/std/math/mod.jn`（新建 357 行）
- **基线副本：** `/tmp/jenny_orch_export_FfJvtb`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。`mod.jn` 的 18 个 `impl` 块、80 个方法全部正确转发，冻结蓝图没有缺陷。附注两条：
  - 新登记 `D492`：参考执行 `jrt` 把 `f32` 的扩展方法派发到 `f64` 的实现。这是基线既有的编译器缺陷，与 `mod.jn` 无关，C99 正确。因此**交接单“12 种标量点调用在 `jrt` + C99 全绿”这一条，`f32` 在 `jrt` 上只在容差内成立，末位不保证一致**；
  - 32 位原生 C99 在本机跑不了（宿主 linux/arm64 没有 32 位工具链）。
- **主控事实复用：** FC-5 范围守卫（零越界）、配对 `jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles --json`（2/2）、`std_test_cmd`（accepting 5s）直接采用，未重跑。`probes_script` 为无。

## 1. 冻结蓝图只读铁锁

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --stat 5d6d1469 HEAD -- '*.jni' '*.toml' library/std/CHECKLIST.md` | 空 | ✅ 全部 `.jni`、`Tapestry.toml`、`CHECKLIST.md` 均 0 字节改动 |
| `diff -rq` 对照基线副本的 `library/`、`compiler/src/`、`tools/` | 只多出 `library/std/math/mod.jn` | ✅ 没有改编译器、工具和其他标准库文件 |

**蓝图契约审阅：** 常量、4 个 Trait、18 个 `impl` 签名与 2 条隐藏测试自洽，都能满足，不需要 `SPEC_RULING`。编码器两次上报的 `SPEC_FRICTION` 都不是蓝图问题，见 §9。

## 2. `mod.jn` 代码审查

- 逐块核对：`IntMathExt` 8 块 × 3、`SignedMathExt` 4 块 × 5、`UnsignedMathExt` 4 块 × 5、`FloatMathExt` 2 块 × 8，共 80 个方法，每个方法体都是单行 `return`。映射与交接单一致，包括 `SignedMathExt.is_power_of_two → is_power_of_two_signed`、`next_power_of_two → next_power_of_two_signed`、`FloatMathExt.midpoint → midpoint_float`。
- 方法体里的同名调用（如 `return midpoint(self, other)`）解析到蓝图 `pub import` 的自由函数，不是递归。对照变异 `M19` 改成 `self.gcd_signed(other)` 后立刻失败。
- 没有重新声明常量、Trait 或导入；没有 `assert`、`unsafe`、`new`、循环和注释；非 ASCII 字符 0 处；没有针对测试数据的硬编码。
- 契约没有被绕过：`requires` 在自由函数上，经点调用照样触发（§4 `H13`）。
- 修法性质：新建实现，**根本实现**，没有补丁或临时措施。

## 3. `std_test` 正式验收（含留出探针）

命令：`node tools/std_test.ts library/std/math/mod --stage accepting --c99 --c99-bits32 auto --c99-sanitize on --english-only on --holdout docs/tests/2026-12-15_s1_1_math_mod_acceptance_probes/ext_pkg/holdout_math_mod.jni`

| 门禁 | 实测 |
| :-- | :-- |
| 总体 | **PASS**（14623 ms，commit `65a4f897d`） |
| C1 静态 | errors=0，warnings=0，gc_forbid=true，effects=[]，unsafe=0 |
| C2 正确性 | blueprint 2/2，**holdout 24/24**（overfit_gap=0.000） |
| C3 安全 | leaks=0，violations=0，faults=0，timeouts=0 |
| C4 反向依赖 | checked=1，passed=1 |
| C5 | steps=258，**allocs=0**（`max_allocs=0` 硬预算 PASS） |
| C6 C99 | 64 位 bp 2/2、ho 24/24、live=0，ASan + UBSan 启用；**32 位 skipped_no_toolchain** |
| R-Std-7 | PASS（mode=on，hits=0） |

32 位补充：

| 项目 | 实测 |
| :-- | :-- |
| `--c99-bits32 on` | 失败关闭（`failed_no_toolchain`） |
| `jenny check --target-bits=32`（`mod.jn`、留出探针、`H11`、`H12`） | 零诊断 |
| `jrt --target-bits=32` | 蓝图 2/2；`H11`、`H12` 通过；留出 23/24，失败的 `H05` 报“整数 usize 不能隐式进入 u32”，是已登记的 `D488`（`jrt` 不按目标字长建模 `isize` / `usize`） |
| C99 32 位代码生成（`H14`） | `isize` / `usize` 点调用正确实例化 `i32` / `u32` 的 `impl`；未编译、未链接、未运行 |

## 4. 留出探针

目录：[`2026-12-15_s1_1_math_mod_acceptance_probes/`](./2026-12-15_s1_1_math_mod_acceptance_probes/)。整数期望值与常量位模式由 `gen_holdout.py` 用 Python 精确算术算出，不调用被测库，避免自己和自己比。

| ID | 覆盖 | 结果（jrt / C99 64 位） |
| :-- | :-- | :-- |
| `H01`（8 条） | `IntMathExt` × 8 种整数：`midpoint` 7×7 网格、`checked_pow` 溢出边界与超大指数、`clamp` 各种区间，含 `MIN` / `MAX` | ✅ / ✅ |
| `H02`（4 条） | `SignedMathExt` × 4：欧氏除法与取余、`gcd_signed` 9×9 网格，2 的幂族边界 | ✅ / ✅ |
| `H03`（4 条） | `UnsignedMathExt` × 4：`gcd` / `lcm` 8×8 网格（含溢出得 `null`）、`ilog2`、2 的幂族边界 | ✅ / ✅ |
| `H04` | 22 个常量逐位等于正确舍入值 | ✅ / ✅ |
| `H05` | `isize` / `usize` 透明别名，含 `MIN` / `MAX` 与 `len()` 接收者 | ✅ / ✅ |
| `H06a`～`H06c` | `f64` / `f32` 的精确值与特殊值（`±0`、`±inf`、NaN）；`f64` 与自由函数逐位一致 | ✅ / ✅ |
| `H07` | 与内建 `abs`、`sqrt`、`clamp`、`sin`、`copysign`、`checked_mul`、`leading_zeros` 等共存，无歧义 | ✅ / ✅ |
| `H08` | 常量接收者（`PI.to_degrees()`）、链式调用、字段别名写回、接收者与实参恰好求值一次 | ✅ / ✅ |
| `H09` | 经 Trait 约束的泛型分派 | ✅ / ✅ |
| `H10` | `f32` 8 个方法与自由函数逐位一致（`f32_dispatch.jn`，6 个入口） | ❌ 2/6（`D492`）/ ✅ 6/6 |
| `H11` | 无清单单文件 `import std`：`std.math.*` 限定调用、顶层 `const`、`const { … }`、点调用 | ✅ / ✅ |
| `H12` | 无清单单文件 `import std.math`：21 个自由函数全部以 `math.<名>` 调用，其中 19 个 `const fn` 在顶层 `const` 求值并与点调用结果一致 | ✅ / ✅ |
| `H13` | 故障透传：`ilog2(0)`、`MIN.div_euclid(-1)`、除数为 0（2 例）、`clamp` 上下界颠倒（整数 / 浮点）、`approx_eq` 负 `eps`，另有不故障对照 | ✅ 7 例在 jrt、C99、C99 `--release` 均按预期故障（`INTEGER_OVERFLOW` 1 例，其余 `CONTRACT_VIOLATION`），对照通过 |
| `H14` | 32 位 / 64 位 C99 实例化宽度（`check_c99_32.ts`） | — / ✅（仅代码生成） |

- `ext_pkg/` 是带 `Tapestry.toml` 的外部独立包，`H11`、`H12` 是无清单单文件，交接单要求的三种导入形态都覆盖了。
- 前两单的编译期探针经门面复跑：`ctfe_math_int.jn` 5/5、`ctfe_math_float.jn` 10/10（jrt）。
- `H11` 的区分度已自证：把期望值 36 改成 37，C99 报断言失败并以退出码 1 结束。

**五维映射：** ① 本地直接使用：`H01`～`H08`；② 成员导入：`ext_pkg/`；③ 模块限定：`H11`、`H12`；④ 同名：`H07`（与内建方法）与 `H12`（自由函数与同名方法）；⑤ `.jni` / `.jn` 配对：`M18` 删掉一个 `impl` 块，C1 报 3 条错误。

## 5. 撤回变异（`/tmp` 副本，测完已删除）

脚本：`run_mutations.py <worktree>`，每刀跑双后端 `std_test --stage accepting` 加 `f32_dispatch.jn`（C99）。对照组 `M0`（不改）全绿。**19/19 击杀。**

| 变异 | 内容 | jrt 蓝图 | jrt 留出 | C99 留出 | 结果 |
| :-- | :-- | :-: | :-: | :-: | :-- |
| M1 | `i64`：`div_euclid` ↔ `rem_euclid` | 1/2 | 21/24 | 21/24 | ✅ |
| M2 | `u64`：`gcd` 转发到 `lcm` | 1/2 | 19/24 | 19/24 | ✅ |
| M3 | `f64`：`to_radians` ↔ `to_degrees` | 1/2 | 20/24 | 21/24 | ✅ |
| M4 | `f64`：`expm1` ↔ `ln_1p` | **2/2** | 21/24 | 22/24 | ✅ 仅留出 |
| M5 | `i64`：`clamp` 的 `lo` / `hi` 颠倒 | 1/2 | 21/24 | 21/24 | ✅ |
| M6 | `i8`：`clamp` 的 `lo` / `hi` 颠倒 | **2/2** | 23/24 | 23/24 | ✅ 仅留出 |
| M7 | `i16`：`rem_euclid` 操作数颠倒 | **2/2** | 22/24 | 22/24 | ✅ 仅留出 |
| M8 | `i32`：`next_power_of_two` 错转发 | **2/2** | 23/24 | 23/24 | ✅ 仅留出 |
| M9 | `i8`：`is_power_of_two` 取反 | **2/2** | 23/24 | 23/24 | ✅ 仅留出 |
| M10 | `u8`：`lcm` 改成直接相乘 | **2/2** | 23/24 | 23/24 | ✅ 仅留出 |
| M11 | `u32`：`ilog2` 多 1 | **2/2** | 22/24 | 22/24 | ✅ 仅留出 |
| M12 | `u16`：`midpoint` 改成 `(a + b) / 2` | **2/2** | 23/24 | 23/24 | ✅ 仅留出 |
| M13 | `f64`：`midpoint` 改成 `(a + b) / 2` | **2/2** | 22/24 | 22/24 | ✅ 仅留出 |
| M14 | `f64`：`lerp` 端点颠倒 | 1/2 | 21/24 | 22/24 | ✅ |
| M15 | 仅 `f32`：`to_radians` ↔ `to_degrees` | 2/2 | **24/24** | 22/24 | ✅ 仅 C99 |
| M16 | 仅 `f32`：`expm1` ↔ `ln_1p` | 2/2 | **24/24** | 23/24 | ✅ 仅 C99 留出 |
| M17 | `f64`：`approx_eq` 忽略 `eps` | 1/2 | 20/24 | 22/24 | ✅ |
| M18 | 删掉 `impl IntMathExt for u64` | C1 3 条错误 | — | — | ✅ |
| M19 | `i64`：`gcd_signed` 改成递归调用自身 | 1/2 | 22/24 | 未产出 | ✅ |

交接单点名的 5 类都覆盖了（M1～M5）。`M15`、`M16` 在 jrt 下全部存活，是 `D492` 的直接证据。

## 6. `D492`：`jrt` 的 `f32` 扩展方法派发错误

- **现象：** JS 里 `f32` 和 `f64` 都是 `number`，`jrt.ts` 的 `recvNode` 固定返回 `f64`。9 种 `f32` 接收者写法都选到 `f64` 的 `impl`；只有 `f32` 实现时报“未定义的方法”。
- **基线对照：** merge-base `5d6d1469` 副本上两个 `defect/*.jn` 的结果与待验树完全相同，本单没有改 `compiler/`，所以**不是本单引入**。
- **对本单的影响：** `f32` 的 8 个方法在 jrt 下按双精度算完再收窄，末位可能不同。`f32` 实现本身由 C99 验证正确（`H10` 6/6，`M15` / `M16` 被杀）。
- **为什么放行而不停单：** 根因在运行时，改 `mod.jn` 或蓝图都修不了；没有内存或类型健全性问题；所有正式门禁都通过；本单合入的是 `std/s1-1-cmp-math` 集成分支，升 `Production` 还有人工环节。与前两单 `D485`、`D486` 的处理一致。建议在升 `Production` 前修掉。

## 7. 补丁普查与健全性

本单没有改 `compiler/` 或 `tools/`，补丁普查无增量。主控事实块没有给出 `patch_census`、`impact_scan`、`fuzz`、`regress` 的数字，本报告不补报。ASan + UBSan 零告警，`live=0`，`soundness_defects = 0`。

## 8. 台账

| 编号 | 动作 | 内容 |
| :-- | :-- | :-- |
| [`D492`](../ledger/compiler.md#d492) | 新登记（`ledger_seq.ts` 领号） | 见 §6 |
| [`D483`](../ledger/compiler.md#d483) | 追加状态轨迹 | `std_test` 留出静态检查不认 `std` 扩展 Trait 的点调用，报 `E0339`；探针放进自带 `Tapestry.toml` 的包可绕开；基线同样复现 |

## 9. 五向 AI 编码摩擦归因

| 编码器 | Static@1 | Func@1 | 自愈 | 归因 |
| :-- | :-: | :-: | :-: | :-- |
| `primary-agy-gemini-4-neon-high` | ✅ | ✅ | 0 / 0 | 首稿一次正确，预检 C6 被编译器缺陷挡住 |
| `primary-agy-gemini-4-neon-high-pfretry1` | ✅ | ✅ | 0 / 0 | 两次上报 `SPEC_FRICTION`，实为 `COMPILER_DEFECT` |

- 编码器判断“改 `mod.jn` 解决不了”是对的，也没有为过门禁硬改代码。但归类和根因不准：它认为 C99 后端不支持标量扩展 Trait，实际是 `D487`（`isize` / `usize` 别名在单态化时没归一）和 `D491`（常量接收者被当成静态类型头）。两条都已由独立任务根治并验收，同一份实现随后直接通过。
- `BUILTIN_METHOD_UNSUPPORTED` 的文案“C99-2a 暂不支持 `i64.is_power_of_two`”把查找失败说成能力缺失，是误判的主要原因，归 `DIAG_RECIPE_WEAK`。
- 两个根因都已关闭，没有需要继续跟踪的内容，所以不新立 `AF` 条目。首轮返回里有一次 `MALFORMED`，重试后恢复，没有影响产物。

## 需留意事项（告知）

- **新登记 `D492`（基线既有）：** jrt 把 `f32` 扩展方法派发到 `f64` 实现。修好前，`f32` 扩展方法的正确性只能以 C99 为准；建议在 `std.math` 升 `Production` 前修。
- **32 位原生 C99 没跑：** 32 位只核对了静态检查、jrt 和代码生成。按 `R-Std-6`，升 `Production` 前要在有 32 位工具链的宿主上用 `--c99-bits32 on` 复验。
- **蓝图测试覆盖面：** M4、M6～M13、M16 共 10 刀在双后端蓝图测试下全部存活，只有本单留出探针能杀。
- **`D483` 补记新形态：** 点调用类留出探针要放进自带 `Tapestry.toml` 的包。
- `docs/plan/todo.md` 第 49 行的“批次 S1”还包含 `std.hash`、`std.rand` 等未完成模块，不是本单专属待办，没有勾选。

## 流程摩擦

- 交接单给的 `std_test --holdout` 命令，其留出静态检查不识别扩展 Trait 点调用，而点调用正是本单的验收对象；直接放在探针目录的单文件会报 2610 条错误。改放进带 `Tapestry.toml` 的独立包后才能跑（缺陷已追加到 `D483`）。
