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
