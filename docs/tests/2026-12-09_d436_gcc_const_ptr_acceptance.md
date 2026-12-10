# T-20261209-d436-gcc-const-ptr 独立验收报告（C99 只读指针唯一拼写入口修 `D436` 与 `E50` GCC 常驻档）

- **验收人：** `agy-acceptance`（手动模式独立验收，异构复核 `claude-code` 实现）
- **日期：** 2026-12-09
- **验收对象：** 分支 `T-20261209-d436-gcc-const-ptr` @ `7b5ca3d8`（主体提交 `6e233fab`、`E50` 末行与回测清单 `897746b7`、`-Werror` 只对 GCC 与登记 `D437` `a3f2caf7`、日志与交接汇总 `50139648`/`d95239ba`/`7b5ca3d8`；merge-base `e3a6c6dc`，共改动 15 个文件；与最新 `develop` `ab412e72` `merge-tree` 零冲突）
- **交接单：** [`docs/handoff/T-20261209-d436-gcc-const-ptr.md`](../handoff/T-20261209-d436-gcc-const-ptr.md)
- **任务日志：** [`docs/log/tasks/T-20261209-d436-gcc-const-ptr.md`](../log/tasks/T-20261209-d436-gcc-const-ptr.md)
- **执行宿主：** Linux `aarch64`（2 核），`clang 21.1.8`、`gcc 15.2.0`（带 ASan/UBSan/LSan），无 32 位工具链
- **复测方式：** 全程在 `git archive 7b5ca3d8` / `git archive e3a6c6dc` 干净导出副本及 `git clone --shared` 临时克隆上执行，测完已清理临时目录。

---

## 结论

**已验收。**

`D436` 根因（只读指针前缀拼写 `const T*` 在 `T = void*` 时产生与 `void* const*` 不兼容的 `const void**`）与连带根因（`emit_stmt.ts` 按 `cFieldType.startsWith("const ")` 反推栈闭包指针捕获）均已根本修复。双编译器（Clang 21.1.8 + GCC 15.2.0）全量门禁、消毒器（ASan/UBSan/LSan）、五维留出探针三方对拍（`jrt` ↔ Clang ↔ GCC）与 3 刀独立撤回变异全部通过。台账 [`D436`](../ledger/compiler.md#d436) 已在本次验收收尾关闭；基线既有的句柄弱柄归一化丢弃 `const` 问题已规范登记为 [`D437`](../ledger/compiler.md#d437)（保持开放）。

---

## 1. 导出副本门禁与确定性事实实测

全部在 `7b5ca3d8`（及对照基线 `e3a6c6dc`）导出副本或临时克隆上独立实测：

| 检查项 | 命令与对象 | 实测结果 |
| :--- | :--- | :--- |
| 基线先红核验 | `e3a6c6dc` 导出副本 `JENNY_CC=gcc node tools/c99_diff.ts` | **精准失败 6 项**（`69 / 4 / 0 / 6`：`G3:A13-R_8_scenarios` 与 `G4:01/04` 5 项，全报 `expected 'void * const*' but argument is of type 'const void **'`） |
| 全量回归（常规验收档） | `7b5ca3d8` 导出副本 `cd compiler && node tools/regress.ts --full --fast` | **50 / 50 通过 + `E16x` ✅**（237.3s，并发 2；`E16` 3216 条 `run 3194/3194`、`E16x` 2 遍 + CLI 16 条差异 0、`E19` tsc 0 错、`E23`/`E24` 健全性 0/0 审计 0、`E42` `formal_lags=0`、`E48` 11/11、`E49` **14/14**、`E50` **`E50 主档 clang：runtimeDiffPassed=75，compileOnlyDriverLimitPassed=4，exempt=0，failed=0；GCC 常驻档：通过`**） |
| 回测清单覆盖 | `cd compiler && node tools/regress.ts --catalog` | **314 / 314 ID 一致** |
| GCC 15 全量 + 消毒器 | `JENNY_CC=gcc node tools/c99_diff.ts --full --sanitize`（导出副本） | **`660 / 92 / 8 / 0`**（91.62s，ASan + UBSan + LSan，`failed=0`，`bits32_native=SKIP(arm64, codegen32_ok)`） |
| Clang 21 全量 + 消毒器 | `node tools/c99_diff.ts --full --sanitize`（导出副本） | **`660 / 92 / 8 / 0`**（110.33s，ASan + UBSan + LSan，`failed=0`） |
| GCC 15 `E48` 运行时单测 | `JENNY_CC=gcc node tests/c99_rt/run_tests.ts`（导出副本） | **11 / 11 通过**（含 `64bit_ASan_UBSan` / `gc64_m3_ASan` / `gc64_m2_ASan` / `prod_all` / `prod_abort`；32 位档因无 `-m32` 跳过） |
| GCC 15 `E49` ABI/代码生成单测 | `JENNY_CC=gcc node tests/lower/c99_abi_lower_tests.ts`（导出副本） | **14 / 14 通过**（含新增 `T14` 静态守卫） |
| 编译器类型检查 | `node compiler/node_modules/typescript/bin/tsc -p compiler/tsconfig.json --noEmit` | **0 错误** |
| 提交前查漏 | `node tools/preflight.ts --task T-20261209-d436-gcc-const-ptr --base develop`（临时克隆，`develop=e3a6c6dc`） | **退出码 0**（116.0s；8 项 PASS、第 9 项 `formal/` SKIP；`impact_scan` 可比 8849 文件 0 变化；台账只追加 PASS；`patch_census` 净变化 0，合计 `79 / 29 / 5 / 243 / 122 / 47 / 12`） |
| 新种子 `fuzz` | — | 不适用（本单未改动检查器或 `jrt`） |

**实施日志数字核对（铁律 7）：** 实施日志所报基线先红 6 项、转绿 `regress` 50/50、`E50` GCC 常驻档通过、`E49` GCC 14/14、`E48` GCC 11/11、双编译器 `--full --sanitize` 660/92/8/0、`tsc` 0 错、`preflight` 退出码 0 全部独立复现且精确一致。

---

## 2. 五维留出探针（三方对拍 `jrt` ↔ Clang 21 ↔ GCC 15）

按[验收 SOP](../rules/acceptance_sop.md) §3“C99 代码生成”口径，全部正例先经 `jenny check` 零诊断前置校验，再分别以 `jrt`、`--backend=c99 --cc=clang`、`--backend=c99 --cc=gcc` 运行并断言精确计算值：

| 编号 | 对应维度 | 探针构造形态 | 三方实测结果 | 判定 |
| :-: | :--- | :--- | :--- | :-: |
| **H01** | 1. 本作用域直接声明 | `heap Item` / `gc? Item` 只读形参、内容/值相等比较，以及栈闭包 `fn[base, h]` 同时默认只读捕获标量 `i64` 与指针型 `heap Item`（压测 `cConstPtr("void*")` 与 `isPtrField`） | `jrt` pass（`assert(ans == 189)`）、Clang `189`、GCC `189` | 通过 |
| **H02** | 2. 成员导入与 `type` 别名 | `import helper.{Node, sum_nodes}` + `type GcNode = gc Node`，`[]gc Node` 切片遍历、`Vec<gc Node>` 与只读别名形参 | `jrt` pass（`assert(ans == 50)`）、Clang `50`、GCC `50` | 通过 |
| **H03** | 3. 模块限定路径 | `mod_a.Boxed` / `dyn mod_a.Valued` 虚表 thunk（`emitAllVTables` `cConstPtr`）、`heap? mod_a.Boxed` 可选链 `?.`（`emitOptChainExpr`）、`mod_a.BigErr.Boom` 节点载荷模式匹配（`emit_pat.ts`） | `jrt` pass（`assert(ans == 72)`）、Clang `72`、GCC `72` | 通过 |
| **H04** | 4. 同名/闭包与泛型组合 | 栈闭包捕获 `heap Pair` + 泛型 `eq_pair<T: Eq + NonView>` 实例化 `gc? Pair` + `Vec<gc? Pair>.clone()`（压测合成 `Clone`/`Eq` 包装中的 `cConstPtr`） | `jrt` pass（`assert(ans == 40)`）、Clang `40`、GCC `40` | 通过 |
| **H05** | 5. `.jni`/`.jn` 配对与 Arena 边界 | 多模块 `.jni`/`.jn` 配对（H02/H03）+ `BumpArena` `Big` 结构体只读原地绑定（`r.get()?` 传只读形参） | `jrt` pass（`assert(ans == 60)`）、Clang `60`、GCC `60` | 通过 |
| **H06** | 专项：GCC 档开关与 `D437` 偏差复现 | ① `JENNY_C99_DIFF_NO_GCC_TIER=1` 验证显式关闭提示；② 在副本将 `driver.ts` `-Werror=incompatible-pointer-types` 放开给 Clang，跑 `JENNY_CC=clang c99_diff --full --filter E0106-P6` | ① 打印 `GCC 常驻档：已由 JENNY_C99_DIFF_NO_GCC_TIER=1 关闭`；② 精准复现 `passing 'const jn_handle_t *' to parameter of type 'jn_handle_t *' discards qualifiers [-Werror,-Wincompatible-pointer-types-discards-qualifiers]`，证实实施方对偏差与 `D437` 的陈述属实 | 通过 |

---

## 3. 撤回变异验证（3 刀独立实测，均在 `/tmp` 副本执行）

| 刀号 | 撤回目标 | 运行套件 | 实测结果 |
| :-: | :--- | :--- | :--- |
| **WM1** | `compiler/src/backend/lower/layout.ts` 将 `cConstPtr` 改回前缀拼写 `` `const ${cTypeName}*` `` | `node tests/lower/c99_abi_lower_tests.ts`（`E49`） | **精准变红**（13 / 14，`FAIL T14`） |
| **WM2** | `compiler/src/backend/c99/emit_stmt.ts:2097` 将 `c.isPtrField` 改回 `c.cFieldType.startsWith("const ")` | `node tests/lower/c99_abi_lower_tests.ts`（`E49`） | **精准变红**（12 / 14，`FAIL T13` `P1E_E0345-P47` 编译失败 + `FAIL T14`） |
| **WM3** | `compiler/src/backend/c99/driver.ts:152` 移除 `"-Werror=incompatible-pointer-types"` | `node tests/lower/c99_abi_lower_tests.ts`（`E49`） | **精准变红**（13 / 14，`FAIL T14`） |

---

## 4. 修法性质独立判定

- **根本解决（2 项）：**
  1. `compiler/src/backend/lower/layout.ts` 定义只读指针唯一拼写入口 `cConstPtr(cTypeName) = "${cTypeName} const*"`，由 `backend/c99/context.ts` 再导出，中立层 `lower/abi.ts` 与 `backend/c99/` 发射模块统一消费；
  2. `ClosureRecord.captures` 新增显式布尔字段 `isPtrField`（`emit_expr.ts` 构造处写入、`emit_stmt.ts` 消费），根除按 C 类型字符串前缀反推语义的脆弱做法。
- **工程防线（2 项）：** `E49` T14 静态守卫（禁止前缀/后缀字符串拼接与 `const` 反推 + 校验驱动标志）与 `E50` 默认档 GCC 常驻档（`runGccTier`，且 `computeRtCacheHash` 已包含 `ccVersionLine` 实现双编译器静态库缓存隔离）。
- **临时措施：** 无新增 `TEMP(Txx)`。
- **台账收尾：** [`D436`](../ledger/compiler.md#d436) 状态列更新为 `已验收`、状态轨迹末尾追加 `→ **已验收（根本，报告 2026-12-09_d436_gcc_const_ptr_acceptance.md）**`；基线既有 [`D437`](../ledger/compiler.md#d437) 保持开放。

---

## 需留意事项（告知）

1. **一处现行不可达的前缀拼写遗漏（`emit_stmt.ts:538`）：** 静态全仓扫描发现 `compiler/src/backend/c99/emit_stmt.ts:538` 仍存在三元表达式 `${isMut ? "" : "const "}${desc.cTypeName}*`，因含三元花括号而未被 `E49 T14` 正则 `/const \$\{[^{}]+\}\s*\*/` 命中。该分支仅在 `res.arenaInPlace`（`ArenaStorable ∧ ¬TrivialCopy` 的非平凡结构体/数组）触发，现行语言中所有 `cTypeName === "void*"` 类型均不满足该前提（`heap`/`gc` 不可入 Arena、`ptr`/`raw` 为 `TrivialCopy` 不走 `arenaInPlace`），因此不影响当前编译正确性。建议后续维护顺手改为 `isMut ? `${desc.cTypeName}*` : cConstPtr(desc.cTypeName)` 并同步收紧 T14 正则与提示文案（T14 第 577 行断言文案仍写“公共编译标志”，实际仅对 GCC 开启）。
2. **与交接单的偏差确认：** 交接单原定在公共编译标志为 Clang 与 GCC 均加 `-Werror=incompatible-pointer-types`，实测因 Clang 将本类与基线既有句柄丢弃 `const`（[`D437`](../ledger/compiler.md#d437)）合并在同一诊断子组而改为仅对 GCC 加（H06 独立复现属实）。Clang 宿主上已由 `E49 T14` 静态守卫与 `E50` GCC 常驻档防护；待用户就 `D437` 定口径并修复后，再同步对 Clang 开启该标志。
3. **未覆盖平台：** 本机为 Linux `aarch64`，无 32 位工具链与 Windows 宿主；原生 32 位与 Windows GCC/Clang 按需在 Windows 宿主补测。

## 流程摩擦

无。
