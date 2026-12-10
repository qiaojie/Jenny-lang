# T-20261209-d436-gcc-const-ptr：C99 只读指针唯一拼写入口修 D436（GCC 15 编译失败）并加 GCC 常驻档

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 用户 2026-12-09 当面派单：“gcc的编译失败是否可以做个修复？”；交接单 [`T-20261209-d436-gcc-const-ptr`](../../handoff/T-20261209-d436-gcc-const-ptr.md)；台账 [`D436`](../../ledger/compiler.md#d436)
- **分支和起点：** `T-20261209-d436-gcc-const-ptr`，起点 `develop` `e3a6c6dc`；worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261209-d436-gcc-const-ptr`
- **执行宿主：** Linux `aarch64`，`clang 21.1.8`、`gcc 15.2.0`，无 32 位工具链

## 做了什么

- **根因：** C99 后端约 30 处按字符串前缀拼 `const ${cTypeName}*`，中立层 `backend/lower/abi.ts` 的 `by_const_ptr` 形参也这样拼。`cTypeName` 本身是指针（`void*`，如可空 `handle` 载荷）时得到 `const void**`，被调函数声明却是 `void* const*`（声明处写 `${T} const*`），ISO C 下不兼容，GCC ≥ 14 报错。
- **修法（根本）：**
  - `backend/lower/layout.ts` 新增唯一拼写入口 `cConstPtr(T) = "T const*"`，`backend/c99/context.ts` 再导出。
  - `lower/abi.ts` 与 `backend/c99/` 下 `emit_builtin` / `emit_decl` / `emit_expr` / `emit_pat` / `emit_stmt` 共 63 处（含声明侧 `${T} const*`）改读该入口。对非指针类型 `T const*` 与 `const T*` 等价，只有指针类型的拼写变了。
- **连带根因：** `emit_stmt.ts` 原用 `c.cFieldType.startsWith("const ")` 反推栈闭包只读捕获是否按指针存放，拼写一换就静默错码。实测 `G2:std.cmp` 闭包把指针当 `int64_t` 读，Clang 以 `-Wint-conversion` 报错。改为在 `emit_expr.ts` 生成处记录 `isPtrField` 并写进 `ClosureRecord`。
- **防复发：**
  - `E49`（`tests/lower/c99_abi_lower_tests.ts`）新增 T14：`cConstPtr` 行为断言；禁止 `backend/lower`、`backend/c99` 出现 `const ${…}*` / `${…} const*` 前缀拼写；禁止按 `const` 拼写反推 C 类型语义；确认驱动含 `-Werror=incompatible-pointer-types`。
  - 驱动只对 GCC 加 `-Werror=incompatible-pointer-types`（GCC 13 及更早也拦）。
  - `E50`（`tools/c99_diff.ts`）默认档在宿主有 `gcc`、未设 `JENNY_CC` 且主档非 `gcc` 时，以 `JENNY_CC=gcc` 再跑一遍默认档，末行同时给出主档实测与 GCC 档结论。
- **新登记：** [`D437`](../../ledger/compiler.md#d437)（基线既有，非本单引入）。句柄运行时在弱柄失效时经 `h_slot` 写回 `JN_HANDLE_NULL`，生成码把只读接收者的 `const jn_handle_t*` 传给 `jn_handle_t*`，Clang / GCC 都只告警。
- **文档：** 台账 `D436` 总览改“待验收”，状态轨迹追加 2 行；回测清单 `E50` 行补 GCC 档与 `-Werror` 口径。

## 与交接单的偏差

交接单原写“驱动公共编译标志加 `-Werror=incompatible-pointer-types`，让只装 Clang 的宿主也拦住同类问题”。实测后改为只对 GCC 加，原因如下：

- Clang 把 `D436` 这类（嵌套指针不兼容）与“丢弃 `const`”归在同一个子组 `-Wincompatible-pointer-types-discards-qualifiers`，无法分开升级。
- 后者在基线生成码里仍然存在（`D437`）。对 Clang 升级会让 `c99_diff --full --sanitize` 的 `E0106-P6`、`E0216-P17` 编译失败，扩大报错面。
- 用 `-Wno-error=incompatible-pointer-types-discards-qualifiers` 豁免后，Clang 又拦不住 `D436`：在 `develop` 代码上套新驱动，Clang 默认档 75 / 75 全过；GCC 也不认这个选项名。

Clang 宿主上防复发靠 `E49` T14 静态守卫和 `E50` GCC 常驻档。`D437` 修好后可对 Clang 也加。

## 提交

- 本单全部提交：`git log --grep='^Task: T-20261209-d436-gcc-const-ptr'`。
- 主要提交：`6e233fab`（主体修复）、`897746b7`（`E50` 摘要末行与回测清单）、`a3f2caf7`（`-Werror` 只对 GCC、登记 `D437`）。

## 验证

- **先红：**
  - `develop` 上 `JENNY_CC=gcc node tools/c99_diff.ts` 失败 6 项：`G3:A13-R_8_scenarios`、`G4:01_cyclic_stress`、`G4:01_rc_only_debug`、`G4:01_rc_only_release`、`G4:04_cyclic_stress`、`G4:04_rc_only_debug`，总计 69 / 4 / 0 / 6。
  - 同一代码加 `-Werror=incompatible-pointer-types` 后，Clang 默认档同样失败这 6 项。
- **转绿（提交态）：**
  - `a3f2caf7` 导出副本：`cd compiler && node tools/regress.ts` 50 / 50（223.2 秒），`E50` 摘要为“主档 clang：75 / 4 / 0 / 0；GCC 常驻档：通过”；`--catalog` 314 / 314。
  - 同一副本：`JENNY_CC=gcc` 跑 `E49` 14 / 14；Clang `c99_diff --full --sanitize` 660 / 92 / 8 / 0（116.8 秒）。
  - `897746b7` 上（GCC 编译标志与 `a3f2caf7` 相同）：`JENNY_CC=gcc node tools/c99_diff.ts --full` 660 / 92 / 8 / 0；`JENNY_CC=gcc node tools/c99_diff.ts --full --sanitize` 660 / 92 / 8 / 0（ASan + UBSan + LSan）。
  - `E48` 在 GCC 下 11 / 11（`develop` 已通过，本单未改）。
  - `tsc -p compiler/tsconfig.json --noEmit` 0 错。
- **撤回变异（导出副本，4 刀全红）：**
  - M1：`abi.ts` 回退前缀拼写，`E49` T11、T14 失败。
  - M2：去掉 GCC `-Werror`（在 `a3f2caf7` 上重做），`E49` T14 失败。
  - M3：`emit_stmt.ts` 回退 `startsWith("const ")`，`E49` T13、T14 失败，`c99_diff --filter std.cmp` 失败 1。
  - M4：`emit_decl.ts` 一处回退前缀拼写，`E49` T14 失败。`c99_diff --filter A13-R_8` 仍通过：该用例不经过这处可空 `Clone` 包装，所以本处只靠 T14 拦。

## 没做 / 交接

- 修法性质：根本 2 项（唯一拼写入口；`isPtrField` 显式记录）、防线 2 项（T14 守卫；`E50` GCC 常驻档）；无临时措施。
- 未覆盖：原生 32 位（宿主无工具链）；Windows 宿主的 Clang / GCC 未测。
- `D437` 待用户定口径后另开单。
- 下一步：交验收线独立验收（建议 `regress --full --fast`，以及 `JENNY_CC=gcc` 跑 `c99_diff --full --sanitize`）；通过后由用户合入 `develop`。合入后 `v0.2` 路线图 §5.1 第 3 条的 GCC 口径可按“Clang / GCC 均实测通过”核对。

## 需留意事项（告知）

- `E50` 默认档在有 `gcc` 的宿主上多跑一遍，本机 `regress` 总耗时约 +10～20 秒（两次实测 223～226 秒）。
- `libjenny_rt.a` 缓存哈希不含编译标志：本单改了标志，已有缓存库会被沿用（只差告警升级，代码相同），不影响结果。

## 流程摩擦

- 交接单写的“对 Clang 也加 `-Werror`”是起草时没实测的设想，开工后实测才发现 Clang 诊断分组与 GCC 不同；已在本日志“与交接单的偏差”节说明。
