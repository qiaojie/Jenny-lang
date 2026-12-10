# 任务日志：T-20261207-c99-1-acceptance-leftovers

> **任务**：处理 [`B-20261207-c99-1-runtime`](../../orchestrator/batches/B-20261207-c99-1-runtime/plan.md)（`C99-1a` `9fd9457e` / `C99-1b` `39c56d6d` 已验收合入）的 2 项 [`todo.md`](../../plan/todo.md#L28) 验收遗留及验收报告指出的 3 条附带小项
> **分支与提交**：`develop`（实现与文档同步 `2a1a4c1b`）
> **状态**：🔎 自检通过，待独立验收（或按工具/维护轨随下一批次并入验收）

---

## 1. 修复表与修法性质判定（实施 SOP §4 / §4.1）

| 遗留项 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增/更新用例 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| ① 零尺寸 Arena 对象借用与身份口径（`C99-1a` 报告 H14 / 告知项 2） | `arena_bump_alloc(size=0)` 返回固定对齐哨兵且空区间永不冲突，与 `jrt`（`arena_rt.ts` 按槽位判身份/冲突）及 `P-01 §3.1`（需要非零地址时最小分配 `1B`）分叉 | `__jn_arena_alloc_obj`（单对象）、`__jn_arena_alloc_slice`（非空零尺寸元素切片）、`__jn_arena_enter_borrow`（单对象 `OBJ_READ`/`OBJ_MUT` 借用区间） | 按用户拍板**方案 A**：① `__jn_arena_alloc_obj(size==0)` 最小步进 `1B`；② `__jn_arena_alloc_slice(count>0, elem_size==0)` 按 `1B` 步长分配 `count` 字节（`count==0` 空切片与 `len==0` 空串保持 `R11 §6.6` 不分配、不冲突）；③ `__jn_arena_enter_borrow` 对 `OBJ_READ`/`OBJ_MUT` 传入非零地址空区间防御归一化为 `[lo, lo+1)`；同步 `RT-Vol.3 v2.2` 与 `runtime/README.md` | **根本**（规则唯一定义处为 `rt_arena.c` 分配与单对象借用入口，无旁注表或临时补丁） | `runtime/c99/tests/test_rt_arena.c` 新增 `test_rt06_arena_zero_size_identity_and_borrow`（正反例 + `@safe` 轨 + 切片 + 空切片 + C15 失效判等） |
| ② Windows 主机复验 `E48` `i686-pc-windows-msvc` 32 位档与 Windows 分支（`C99-1a` / `C99-1b` 告知项） | Linux 编排机无法编链运行 Windows 32 位与 `VirtualAlloc`/`_aligned_malloc`/`SRWLOCK` 分支 | `rt_core.c`（`_aligned_malloc`/`_aligned_realloc`/`_aligned_free`/`SRWLOCK`）、`rt_stack.c`（`VirtualAlloc`/`VirtualFree`）、`rt_arena.c`（`SRWLOCK`）、`rt_gc.c`、`rt_golden.c` | 在 Windows 主机以 Clang 18.1.8（64 位 + `i686-pc-windows-msvc` 真 32 位）与 MSYS2 GCC 13.2.0 实跑全套 `E48` 驱动并回填 `regression_catalog.md` 与 `todo.md` | **实测验证** | 复用并扩展 `compiler/tests/c99_rt/run_tests.ts` 全矩阵 |
| ③ 计划文档 §5.3 L265 笔误（`C99-1a` 告知项 3） | 规划正文误写 32 位 `ArenaRef=16B / ArenaSliceRef=24B`（规范为 `12B / 16B`） | `docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md` §5.1 第 2 行与 §5.3 L265 | 订正为 `12B / 16B` 并同步 §5.1 第 2 行零尺寸 Arena 1B 口径 | **文档订正** | `docs_audit.ts` |
| ④ 编排器复核事实块漏认仓顶 `runtime/`（`C99-1b` 流程摩擦 1） | `state_machine.ts` `ACCEPT_RETEST_PREFIXES` 与 `touchesCompilerSrc` 未包含 `"runtime/"` | `tools/orchestrator/state_machine.ts` `buildDeltaSummary`（L1759、L1786、L1788） | 在两处统一补入 `"runtime/"`（保留 `!touchesRetest` 原文案以兼容 `orchestrator_v1_1_test.ts:2173`） | **根本**（规则唯一定义处为 `ACCEPT_RETEST_PREFIXES` / `buildDeltaSummary`） | `tools/tests/orch_regress_only_test.ts` 新增分支 3 单测 |
| ⑤ `E48` 裁剪门禁 `nm -g` 看不到 `static` 私有函数（`C99-1b` 告知项 3） | 可执行文件 `nm -g` 仅列外部符号，对 `static` 辅助函数（如 `tarjan`/`sweep`）盲区 | `compiler/tests/c99_rt/run_tests.ts` `prune0` 与 `runGcModeGroup`（`MODE=1/2`） | 新增 `checkObjectSymbols`：单独 `-c` 编译 `rt_gc.c`/`rt_golden.c` 为 `.o` 并用不带 `-g` 的 `nm`/`llvm-nm` 扫描全部符号（`prune0` 断言 0 定义符号，`MODE=1/2` 断言 0 禁止 `static`/全局符号） | **根本**（门禁能力补齐于唯一驱动入口 `run_tests.ts`） | 实测经 `C:\Tools\LLVM\bin\llvm-nm.exe` 在 Windows 同步生效 + 反例探针验证 |

- **修法性质汇总**：根本 **3** 项、文档订正 **1** 项、实测验证 **1** 项；补丁 **0** 项；临时措施 **0** 项；`patch_census` 不涉及 `compiler/src/`（净增 0）。

---

## 2. G2 先红与 G4 实测结果（全部为实测数字）

### 2.1 G2 先红记录（改实现前）

- `test_rt_arena.c`：`FAIL test_rt_arena.c:138: z1.obj != z2.obj`（退出码 `1`）；
- `tools/tests/orch_regress_only_test.ts`：第 16 项 `buildDeltaSummary 识别顶层 runtime/c99/ 返工改动` 失败（实得 `touchesRetest: false`、`"源码 / 语料 / 库 / 规范零改动（runtime/c99/rt_gc.c）"`，退出码 `1`）。

### 2.2 G4 提交前全档实测

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| Windows Clang 18.1.8 全档 `E48`（含 `i686-pc-windows-msvc` 32 位 + `llvm-nm` `.o` 符号扫描） | `node compiler/tests/c99_rt/run_tests.ts` | **13 / 13 通过**（`64bit_ST1✅ 64bit_ST0✅ gc64_m3_golden✅ gc64_m2_rcdbg✅ gc64_m1_rcrel✅ prune0✅ prod_all✅ prod_abort✅ 32bit_ST1✅ 32bit_ST0✅ gc32_m3✅ gc32_m2✅ gc32_m1✅`，跳过 Linux ASan/UBSan） |
| Windows MSYS2 UCRT64 GCC 13.2.0 `E48` | `JENNY_CC=gcc node compiler/tests/c99_rt/run_tests.ts` | **8 / 8 通过**（全部 64 位档 + `.o` 符号扫描全绿；UCRT64 gcc 无 32 位 multilib 按预期跳过 `-m32`） |
| `C99-1a` 验收留出探针 `h_arena.c`（H09–H14，未改探针原文） | `clang ... h_arena.c` | **6 / 6 通过**（`H14 observe: zst same-address=0, double-mut on same ZST -> 0,2 (0=OK)`，零泄漏） |
| 编排器定向回归与 `buildDeltaSummary` 单测 | `node tools/tests/orch_regress_only_test.ts` | **16 / 16 通过** |
| 编排器既有 schema 单测 | `node tools/tests/orch_std_1_schema_test.ts` | **49 / 49 通过** |
| 核心文档链接与体积审计 | `node compiler/tools/docs_audit.ts` | **退出码 `0`**（失效链接 `0` 个） |

### 2.3 撤回变异与反例核验（临时副本，未触碰工作区）

1. **`M1`（撤回 `__jn_arena_alloc_obj` 最小 1B 步进）**：`test_rt_arena.c:138 z1.obj != z2.obj` 精准变红（退出码 `1`）。
2. **`M2`（撤回 `__jn_arena_enter_borrow` 单对象非零空区间归一化 `hi = lo + 1u`）**：`test_rt_arena.c:150 __jn_arena_enter_borrow(...) == JN_ARENA_ERR_BORROWED` 精准变红（退出码 `1`）。
3. **`.o` `static` 符号反例探针**：编译含 `static int tarjan_leak_probe(int)` 的临时 `.c` 为 `.o`，实测 `llvm-nm`（不带 `-g`）检出 `00000020 t tarjan_leak_probe`，而 `llvm-nm -g` 漏检，证实新门禁真能拦住 `static` 辅助函数残留。

> **实测环境透明度说明**：本机主工作区未安装 `compiler/node_modules`，因此本地未跑 `tsc` / `E37`（均由 Node 24 原生 TS 运行验证；`E19`、`E37` 及 Linux 16/16 含 ASan+UBSan+LSan 档将在编排机/CI 环境中复核）。

---

## 3. 没做 / 交接

- 提交号：`2a1a4c1b`（本地 `develop`，未推送远端）。
- `C99-1a` 验收遗留两项（零尺寸 Arena 口径 + Windows 32/64 位实测）及 3 条附带收口项均已落盘并勾选 [`todo.md`](../../plan/todo.md#L28)；`P-12 v2.1` 与 `P-04` 提案状态按既有口径留待 `C99-0`～`C99-3` 整案落地时统一收尾；`RT-Vol.2 §2.1`“活跃 14 项”表述细节留后续规范整理。
