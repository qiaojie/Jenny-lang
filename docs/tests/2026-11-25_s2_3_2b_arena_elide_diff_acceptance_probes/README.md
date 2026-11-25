# S2.3-2b Arena 检查消除差分：验收线留出探针

- **验收对象：** `orch/T-20261125-s2-3-2b-arena-elide-diff` @ `8dff6eb9`（merge-base `6e0b9fd8`）
- **报告：** [`../2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md`](../2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md)
- **作者：** `claude-acceptance`，2026-11-25

## 怎么跑

`diff_harness.ts` 对同一源码装载两次（`elideArenaChecks: false` 与 `true`），各跑入口 `run`，比对结果（返回值 / `Err` 变体 / 故障码 / 违例 / 泄漏 / 轻微事件数），并打印 ON 侧消除计数。可加 `--mutant=ignore_alias_write|ignore_unknown_call|ignore_mut_arg_and_rebind` 改用本单自带的变异判定器。

```bash
# 在导出副本里：把 harness 放进 compiler/accprobe/（它按 ../runtime、../src 相对导入）
mkdir -p compiler/accprobe && cp docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/diff_harness.ts compiler/accprobe/h.ts
cd compiler && node accprobe/h.ts ../docs/tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h*.jn
# 跨模块 / 配对探针走 CLI：
node src/jenny.ts run <probes>/xmod/x1_same_name_drop/main.jn --fn run            # 关消除
JENNY_ELIDE_ARENA_CHECKS=1 node src/jenny.ts run <probes>/xmod/x1_same_name_drop/main.jn --fn run
```

全部 `h*.jn`、`well_typed/*.jn`、`xmod/*` 都先过 `jenny check`（零错误；`h13`～`h15`、`h25`、`h26` 只有 `W0306` / `W0307` 警告，`x1` 有 1 条 `W0203`）。`s5*`、`s6`、`s7` 是基线缺陷复现，不属差分用例。

## 探针清单（五维映射）

| 维度 | 探针 | 盯什么 |
| :-- | :-- | :-- |
| 1 本作用域 | `h01`～`h06` | 求值序：赋值左侧下标含 kill、写检查点右侧含 kill、`op=`、二元运算、实参、结构体字面量 |
| 1 本作用域 | `h07`、`h30`、`h19`、`h21`、`h29` | 控制流：`while` / `for` 循环尾 kill 回到循环头、分支内 kill 汇合后访问、内层块析构、借用跨循环 |
| 1 本作用域 | `h08`～`h11`、`h13`～`h15`、`h24`～`h28` | 第 ② 类别名：借用存活到作用域末（非末次使用）、mut 借用期间别名 `get` / `get_opt` / 字段读、读借用期间别名 `get_mut`、切片 / `for` / `at()` 元素指针 / 结构体字段内别名写、同指针自写 |
| 1 本作用域 | `h16`、`h18`、`h20` | 胖指针自身重绑到失效指针、`own` 移交后被调方析构、数组元素里的 `BumpArena` 覆写 |
| 2 成员导入 / 别名 | `xmod/x1_same_name_drop` `run2`（`type D2 = dep.Doc` 覆写） | 别名展开后的宿主覆写 kill |
| 3 模块限定 | `xmod/x1_same_name_drop` `run`（`drop d: dep.Doc`）、`xmod/x2_paired_drop_hook` | 限定类型的 `drop` kill；依赖包析构钩子 |
| 4 同名异源 / 遮蔽 | `h12` / `h12b`（用户自定义 `fn assert` vs 改名对照）、`h17`（内层 `val p` 遮蔽外层）、`x1`（本地 `struct Doc` 无 `BumpArena` vs `dep.Doc` 有） | 白名单按名字匹配、绑定按名字串混淆 |
| 5 `.jni` / `.jn` 配对 | `xmod/x2_paired_drop_hook`（`.jni` 声明 `impl HookWriter { pub fn drop(own self) }`，`.jn` 实现；`run` 嵌在本地结构体字段里的临时值、`run2` 字段覆写旧值） | 配对合并后的析构钩子被识别为用户调用 |
| 复核 | `well_typed/w_*.jn` | 把 E41 中 7 条核心用例补齐类型标注（去掉 `E0311` / `E0221`）后重跑，确认结论与变异捕获不变 |

## 实测结果（待验提交真实判定器）

`results_real.txt`：29 个单文件探针全部 `SAME`（开 / 关一致）；`xmod` 4 个入口开 / 关结果相同（`x1` 的 `run`、`run2` 都是 `ARENA_STALE_ACCESS`，`x2` 的 `run`、`run2` 都是 `RUNTIME_BORROW_VIOLATION`）；`well_typed` 7 条全部 `SAME`，且 `E-M1` 抓 2 条（`cx03` ×2）、`E-M2` 抓 1 条（`cx01`）、`E-M3` 抓 4 条（`t1` ×2、`t3`、`drop_hook_class1_kill`）。

## 撤回变异下的表现（报告 §4）

| 撤回 | E41 | `jrt_tests` | 本目录探针 |
| :-- | :-- | :-- | :-- |
| `while` 循环头不清空（body 继承前导证明） | 绿 | 绿 | `h07` 变红（`violation(UAF)`） |
| `for` 循环头不清空 | 绿 | 绿 | `h30` 变红（`violation(UAF)`） |
| `if` 汇合不清空 | 绿 | 绿 | `h19`、`h21` 变红（`violation(UAF)`） |

## 复核轮（2026-11-25，验收对象 `fac88d1f`）

- 本目录 29 个单文件探针 + 7 条 `well_typed` 复核版在真实判定器下 36 / 36 一致；`xmod` 4 个入口开 / 关一致。
- 本目录探针在 4 个变异判定器下各自抓到分歧：`E-M1` 8 条（`h09`、`h11`、`h25`～`h28`、`w_cx03` ×2）、`E-M2` 2 条（`h12b`、`w_cx01`）、`E-M3` 11 条、新增 `E-M4`（`ignore_cf_merge_and_loop_clear`）4 条（`h07`、`h19`、`h21`、`h30`）。
- 首轮 MB / ME / MD 三刀在返工后的 `E41` 上全部转红（分别由 `fc2_8_while_loop_kill`、`fc2_8_for_loop_kill`、`fc2_8_if_merge_kill` + `fc2_8_inner_block_arena_drop` 抓到）。复核轮未新增探针文件。
