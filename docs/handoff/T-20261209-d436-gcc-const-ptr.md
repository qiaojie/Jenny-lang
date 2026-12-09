# T-20261209-d436-gcc-const-ptr：修复 C99 生成码只读指针拼写（`D436`，GCC 15 编译失败）并加 GCC 常驻档

- **来自 / 交给：** 用户当面派单（2026-12-09）→ claude-code（手动单，短版交接单）
- **用户原话：** “gcc的编译失败是否可以做个修复？”
- **分支和起点：** `T-20261209-d436-gcc-const-ptr`，起点 `develop` `e3a6c6dc`
- **工作位置：** 新建 worktree `/home/ubuntu/workspace/.worktrees/jenny/T-20261209-d436-gcc-const-ptr`（与正在验收的 `T-20261209-v0-2-friction` 并行；主工作区不动）
- **执行宿主：** Linux `aarch64`，`clang 21.1.8`、`gcc 15.2.0`，无 32 位工具链（32 位只做 `codegen32` 校验，不作完成标准）
- **必读：** [`D436`](../ledger/compiler.md#d436) 卡片；[`v0.2` 出口核对报告](../tests/2026-12-09_v0_2_exit_check.md) §3.3、§10
- **结构设计卡：** 不适用（只改 C 类型拼写，不改 AST、索引表或平行实现）
- **落地的提案：** 无

## 要做什么

1. **根因修复（`D436` 关闭条件第 1 半）：** C99 后端给“指向只读 `T` 的指针”提供唯一拼写入口（`T const*`，`T` 为指针类型时得到 `void* const*`），`compiler/src/backend/c99/` 下所有按字符串前缀拼 `const ${…}*` 的地方（约 30 处）与函数声明处的 `${…} const*` 统一改读这一入口。
2. **防复发：**
   - 驱动公共编译标志加 `-Werror=incompatible-pointer-types`，让只装 Clang 的宿主也能拦住同类问题（Clang 默认只警告）。
   - 在常驻单测里加静态守卫：`backend/c99/` 源码不得再出现 `const ${…}*` 的前缀拼写。
3. **GCC 常驻档（`D436` 关闭条件第 2 半）：** `E50`（`tools/c99_diff.ts` 默认档）在宿主有 `gcc`、且未用 `JENNY_CC` 指定编译器时，主档跑完后用 `gcc` 再跑一遍常驻档；没有 `gcc` 时打印“跳过”，不失败。`E48` 在 GCC 下已实测 11 / 11（2026-12-09），本单只记录、不改。
4. 台账 `D436` 状态轨迹追加“实施完成，待独立验收”。

## 不做什么

- 不改 `verify/`、`backend/js/`、`runtime/`、`library/`、规范卷正文；不动 `T20`～`T22`。
- 不改 `compiler/tools/regress.ts`（GCC 档放在 `c99_diff.ts` 内部，避免触发敏感入口）。
- 不改路线图出口口径；`v0.2` 是否宣布出口仍由用户定。

## 完成标准

- **先红：**
  - `cd compiler && JENNY_CC=gcc node tools/c99_diff.ts` 实测有失败（预期为 `D436` 所列常驻项）。
  - 加上 `-Werror=incompatible-pointer-types` 后，默认 Clang 的 `node tools/c99_diff.ts` 同样变红。
  - 数字都写进日志。
- **转绿：**
  - `cd compiler && node tools/c99_diff.ts`（Clang 主档加 GCC 档）全绿。
  - `JENNY_CC=gcc node tools/c99_diff.ts --full` 0 失败。
  - `JENNY_CC=gcc node tools/c99_diff.ts --full --sanitize` 0 失败，或写明宿主限制。
  - `node tools/c99_diff.ts --full --sanitize`（Clang）仍为 0 失败。
- **撤回变异 2～4 刀：** 恢复一处前缀拼写，或去掉 `-Werror` 标志后，门禁或守卫变红。
- **门禁：** `cd compiler && node tools/regress.ts` 与 `--catalog` 全绿（实施方不跑 `--full`）；`node compiler/node_modules/typescript/bin/tsc -p compiler/tsconfig.json --noEmit` 0 错。
- **收尾：** `node tools/preflight.ts --task T-20261209-d436-gcc-const-ptr --base develop` 退出码 0；任务日志写在 `docs/log/tasks/T-20261209-d436-gcc-const-ptr.md`；本文末写完成情况汇总，状态只写“🔎 自检通过，待独立验收”。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-09
- **结果：** 修复了 `D436`。
  - 新增只读指针唯一拼写入口 `cConstPtr`（`T const*`），`lower/abi.ts` 与 `backend/c99` 共 63 处改读该入口。
  - 去掉了按 `const` 拼写反推闭包捕获的字符串判定，改为显式记录 `isPtrField`。
  - `E49` 新增 T14 守卫，`E50` 默认档新增 GCC 常驻档。
  - 新登记 [`D437`](../ledger/compiler.md#d437)：基线既有，句柄运行时经只读接收者槽位写回。
- **与本交接单的偏差：** `-Werror=incompatible-pointer-types` 只对 GCC 加，没有对 Clang 加。Clang 把本类与 `D437` 的“丢弃 `const`”放在同一诊断子组，无法分开升级，对 Clang 升级会扩大报错面。详见任务日志同名节。
- **提交：** `6e233fab`、`897746b7`、`a3f2caf7`、本日志与汇总提交。
- **验证：**
  - GCC 默认档：先红 6 项 → 转绿 75 / 4 / 0 / 0。
  - `regress` 50 / 50，`E50` 摘要为“主档 clang 75 / 4 / 0 / 0；GCC 常驻档：通过”；`--catalog` 314 / 314。
  - `--full --sanitize`：Clang 660 / 92 / 8 / 0，GCC 660 / 92 / 8 / 0；GCC `--full` 660 / 92 / 8 / 0。
  - `E49` 在 GCC 下 14 / 14；撤回变异 4 / 4 全红；`tsc` 0 错。
  - `preflight` 结果见本节末行。
- **没做 / 遗留：** `D437` 待定口径；原生 32 位与 Windows 宿主未测。
- **下一步：** 交验收线独立验收；通过后由用户合入 `develop`。
- **任务日志：** [`docs/log/tasks/T-20261209-d436-gcc-const-ptr.md`](../log/tasks/T-20261209-d436-gcc-const-ptr.md)
- **preflight：** `node tools/preflight.ts --task T-20261209-d436-gcc-const-ptr --base develop` 退出码 0：8 项通过（含第 7 项台账只追加），第 9 项跳过（未触及 `formal/`）。

---

## 验收结论

- **结论：** 已验收
- **验收线与时间：** `agy-acceptance`，2026-12-09
- **验收对象：** `T-20261209-d436-gcc-const-ptr` @ `7b5ca3d8`（merge-base `e3a6c6dc`，与最新 `develop` `ab412e72` `merge-tree` 零冲突）
- **验收报告：** [`docs/tests/2026-12-09_d436_gcc_const_ptr_acceptance.md`](../tests/2026-12-09_d436_gcc_const_ptr_acceptance.md)
- **实测摘要：** 导出副本 `regress --full --fast` 50/50 + `E16x` 差异 0（`E49` 14/14、`E50` 主档 clang 75/4/0/0 + GCC 常驻档通过）、`--catalog` 314/314、`tsc` 0 错、`preflight` 退出码 0（`impact_scan` 8849 文件 0 变化）；GCC 15 实测 `E48` 11/11、`E49` 14/14、`c99_diff --full --sanitize` 660/92/8/0，Clang 21 `c99_diff --full --sanitize` 660/92/8/0；五维留出探针 H01–H05 三方（`jrt` ↔ Clang ↔ GCC）精确一致；H06 独立复现 `D437` 证实 `-Werror=incompatible-pointer-types` 仅对 GCC 开启的偏差理由属实；WM1–WM3 撤回变异 3/3 精准变红。台账 `D436` 已收尾关闭（根本修复）；`emit_stmt.ts:538` 现行不可达的一处三元 `const` 拼写遗漏已记入报告“需留意事项”。可由用户合入 `develop`。
