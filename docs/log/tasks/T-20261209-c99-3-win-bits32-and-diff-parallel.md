# 任务日志：T-20261209-c99-3-win-bits32-and-diff-parallel

> **任务**：解决 `develop` 变基冲突（`docs/design/specs/proposal/README.md`），在 Windows `x64` / 真 32 位（`Clang 18.1.8` `--target=i686-pc-windows-msvc`）宿主补测 [`B-20261209-c99-3-diff-exit`](../../orchestrator/batches/B-20261209-c99-3-diff-exit/plan.md) 的 `Q1=A` 延后项（真 32 位原生运行、Windows 全量差分与 32 位 `P-40` L2 基准），修复补测暴露的两处真实问题（32 位全字面量下标误报 `E0345` + `Std-Found-1` C99 侧 `__jn_mem_*` 守卫），并将 `c99_diff.ts` 改造为真多核并发工作池
> **分支与提交**：`develop`（实现提交 `7defd11f`，未推送远端）
> **状态**：🔎 自检通过，待独立验收
> **修法性质**：**根本解决**（`checkIndexExpr` 改读 `checkRules` 已按 `ISIZE` 定向的 `ixU.ty`；`emit_expr.ts` 复用 `core/ast.ts` 单一真值入口 `stdMemIntrinsicOf`；`c99_diff.ts` 接入 `child_process.fork` + IPC 动态抢占池；`patch_census` 7 项指标全 `0` 净增，零临时补丁）

---

## 1. 修复表与修法性质判定（实施 SOP §4 / §4.1）

| 项 / 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 回归锁 / 实测验证 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| ① `--target-bits=32` 下全字面量下标 `s[0]`、`a[1 + 2]` 误报 `E0345` | `checkIndexExpr`（`check.ts:799`）在 `checkRules(dc, ix, ISIZE, env)` 已将字面量定向为 `isize`（32 位即 `i32`）并完成范围检查后，又丢弃 `ixU.ty` 调用无期望 `resolveExprType` 重推自然型 `i64`，在 32 位下 `!compat(i32, i64)` 误拒 | `compiler/src/verify/decl_check/check.ts` `checkIndexExpr`（`literalValued(ixU)` 唯一分支） | 改为读取 `const nt = ixU.ty ?? resolveExprType(dc, ixU, env, { allowFallback: true })`，保留非整数（`bool`/`f64`/`literal`）与 32 位越界（`E0313`）全部拦截语义 | **根本**（唯一定义处在 `checkIndexExpr`，无旁注表或 32 位特判） | `compiler/tests/sema/run_tests.ts` 新增 `ok 52` 32 位下标正反例锁 + `E50` `G5:five_domains_and_p40_hash32` 32 位原生实跑 |
| ② `Std-Found-1` `E0347-P15` 在 C99 后端被 `__jn_mem_swap` 劫持崩溃 | `C99-3` 合入前为避让热点文件未改 `emit_expr.ts:4173`，导致非 `std` 用户自定义同名普通函数 `fn __jn_mem_swap(x: i64)` 进入内部原语分支访问 `e.args[1].mode` 崩溃 | `compiler/src/backend/c99/emit_expr.ts` L4172–L4215（`__jn_mem_swap`/`replace`/`take`） | 复用 `core/ast.ts` 单一定义 `stdMemIntrinsicOf(name, splitPkgModKey(ctx.activeFn.modKey).pkgId)` 且要求 `e.callee.declKey === undefined` | **根本**（与 `resolve/`、`decl_check/`、`borrow_cfg/`、`backend/js/` 共享唯一真值入口） | `c99_diff.ts --full --filter E0347-P15`（760/92/8/0） |
| ③ `c99_diff.ts` `--jobs` 未生效（纯单线程串行，Windows 全量耗时 10.5 分钟） | 虽解析 `--jobs` 并含未调用死函数 `runPool`，但 `main()` 与 `G1`–`G7` 全为同步 `spawnSync` 循环 | `compiler/tools/c99_diff.ts`（`G1`–`G7` 调度）及 `compiler/src/backend/c99/driver.ts`（并发临时目录清理） | 抽离可序列化 `DiffTask` 与 `child_process.fork` + IPC 动态抢占队列（`JENNY_C99_DIFF_WORKER=1`，保留 `--jobs=1` 串行路径与 `--bogus` 退出码 `2`，结果按输入序严格确定）；同步为 `driver.ts`/`c99_diff.ts` 的 `rmSync` 增加 `maxRetries: 5, retryDelay: 50` 防 Windows Defender 并发清理锁；并扩展 `G3:A13-R_8_scenarios` 与 `G5:five_domains_and_p40_hash32` 在 32 位宿主双测 64/32 位原生 | **根本**（统一任务池，零进程内共享状态竞争） | `E50 --bits32 --jobs=8`（100.70s → **20.91s**，**4.8×**）；全量 `--jobs=12`（625.89s → **171.19s**，**3.7×**） |

- **修法性质汇总**：根本 **3** 项；补丁 **0** 项；临时措施 **0** 项。
- **`patch_census.py` 对比**（相对 `HEAD`）：合计 `S=79, F=29, T=5, R=243, W=122, K=47, G=12`，**7 项指标全 `0` 净增**。

---

## 2. 本机 Windows `x64` / 真 32 位（`i686-pc-windows-msvc`）全项实测

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **`E48`（`libjenny_rt v1` 纯 C 64/32 位单测）** | `node compiler/tests/c99_rt/run_tests.ts` | **13 / 13 通过**（`64bit_ST1/ST0`、`gc64_m3/m2/m1`、`prune0`、`prod_*`、**`32bit_ST1/ST0`、`gc32_m3/m2/m1`** 全绿） |
| **`E50` 常驻档（热缓存，并发 `--jobs=8`）** | `cd compiler && node tools/c99_diff.ts --bits32 --jobs=8` | **exit 0**：`bits32_native=NATIVE_OK`，**`75 / 4 / 0 / 0`**，耗时 **`20.91s`**（较串行 `100.70s` 提速 **4.8×**） |
| **G4 导出副本 `E50`（`git archive 7defd11f`，冷缓存 `--jobs=8`）** | `cd <导出>/compiler && node tools/c99_diff.ts --bits32 --jobs=8` | **exit 0**：`bits32_native=NATIVE_OK`，**`75 / 4 / 0 / 0`**，耗时 **`56.73s`**（8 路并发冷编译 `libjenny_rt.a` 零缓存竞争） |
| **Windows 全量档 + 100 模糊样本（`--jobs=12`）** | `cd compiler && node tools/c99_diff.ts --full --bits32 --jobs=12 --fuzz-samples 100 --seed 1031843001` | **exit 0**：**`760 runtime / 92 compile_only / 8 exempt / 0 fail`**，耗时 **`171.19s`**（较串行 `625.89s` 提速 **3.7×**） |
| **GC 黄金夹具 `01..04` 真 32 位运行** | `node compiler/src/jenny.ts run --backend=c99 --target-bits=32 --gc-policy={cyclic,rc_only} ...` | `01`(`21`) / `02`(`16`) / `03`(`31`) / `04`(`64`) `cyclic` 全绿且 `live_allocs=0`；`rc_only --release` `01`–`03` 一致、`04` 按 A10 在 `41:3` 报 `CONTRACT_VIOLATION` |
| **32 位分块帧栈与 `C99-3` 留出探针** | `node compiler/src/jenny.ts run --backend=c99 --target-bits=32 --rt-audit=alloc ...` | `h08_stack32`（`h08a=147150`, `h08b=60000`）、`h_alias_pkg`（`1092`）、`h07`（`7`）、`h06`（11/11 窄化可空函数）全绿且 `live_allocs=0` |
| **32 位 vs 64 位 `P-40` L2 基准与 PE 体积** | 见 [`2026-12-09_m0_2_3_c99_l2_benchmarks.md`](../../tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md) §6.2 | 32 位缓存串 **`1,005.9 M/s`**、`u32` **`832.8 M/s`**、端到端 500 万轮 **`76.24 ms`**（32/64 位 `sink=3949461813` 逐位一致）；空程序 PE `146,432 B` vs `170,496 B`（-14.1%） |
| **静态与辅助门禁** | `tsc`、`E9`、`E16`、`E43`、`--jobs=1`、`--bogus`、`regress --catalog`、`docs_audit` | `tsc` **0 错误**；`E9` 含新 `ok 52` 全绿；`spec_corpus --strict` **3194/3194**；`E43` **37/37**；`--jobs=1` exit 0；`--bogus` exit 2；`--catalog` **314/314**；`docs_audit` **0 断链** |

### 导出副本撤回变异（`git archive 7defd11f` 临时副本，未触碰工作区）

| 变异代号 | 撤回位置 | 验证命令 | 结果 |
| :---: | :--- | :--- | :---: |
| **`M1a`** | 撤回 `src/verify/decl_check/check.ts` `ixU.ty ??` | `node tests/sema/run_tests.ts` | ✅ **exit 1**（`ok 52` 断言 `actual: ['E0345_TYPE_MISMATCH'] vs expected: []`） |
| **`M1b`** | 同上 | `node tools/c99_diff.ts --bits32 --filter G5:five_domains` | ✅ **exit 1**（`FAIL [G5:five_domains_and_p40_hash32] 32 位前端 check 失败（5 错误）`） |
| **`M2`** | 撤回 `src/backend/c99/emit_expr.ts` `stdMemIntrinsicOf` 守卫 | `node tools/c99_diff.ts --full --filter E0347-P15` | ✅ **exit 1**（`FAIL [G5:corpus:E0347-P15] Cannot read properties of undefined (reading 'mode')`） |

---

## 3. 没做 / G5 交接

- **实现提交**：`7defd11f`（本地 `develop`，未推送远端）。
- **已闭环**：`C99-3` `Q1=A` 延后项中的 Windows 全量差分、真 32 位原生运行（`i686-pc-windows-msvc`）与 32 位 `P-40` L2 基准均已完成实测并回填至 [`2026-12-09_m0_2_3_c99_l2_benchmarks.md`](../../tests/2026-12-09_m0_2_3_c99_l2_benchmarks.md) §6.2、[`2026-12-07_m0_2_3_c99_backend_plan.md`](../../plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md) §6.2 与 [`todo.md`](../../plan/todo.md)。
- **留待后续**：`D435`（别名记录变体构造检查器误拒，基线既有、范围外）另行清债单处理；本单改动待独立验收线复核（状态：自检通过，待独立验收）。
