# 返工复核报告：C99-1a `libjenny_rt v1` 核心底座与非 GC 存储域（`T-20261207-c99-1a-rt-core`）

- **验收线**：claude-acceptance（返工复核轮）
- **复核日期**：2026-12-07（报告文件名按编排提示词定为 `2026-12-06_c99_1a_rt_core_acceptance_rework.md`）
- **复核对象**：`3b2d07c0`（返工实现提交 `258d8036`，日志提交 `2b0a1983`；相对 merge-base `2b3969a7` 改动 36 个文件）
- **首轮报告**：[`2026-12-06_c99_1a_rt_core_acceptance.md`](./2026-12-06_c99_1a_rt_core_acceptance.md)（退回 F1/F2/F3）
- **留出探针**：[`2026-12-06_c99_1a_rt_core_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/README.md)（复核轮未改动探针，原样复跑）
- **结论**：**已验收**

---

## 1. 门禁事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --only E19,E37,E43,E48` | ✅ 4 / 4 |
| ├ `E19` | ✅ tsc 0 错误 |
| ├ `E37` | ✅ src 16 项（复位 13、豁免 3），runtime 0 项，一致；规则自检通过 |
| ├ `E43` | ✅ 25 个文件 0 违规（白名单 2 项命中 2 处）；自检 30/30 |
| └ `E48` | ✅ 8 / 8（clang；64bit_ST1 / 64bit_ST0 / prune0 / **prod_all** / prod_abort / 32bit_ST1 / 32bit_ST0 / 64bit_ASan_UBSan） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `78 | 29 | 5 | 243 | 127 | 47 | 12`（与首轮相同，本单不触及 `compiler/src`） |
| `impact_scan` | 可比 8354 个，预测外变化 0 |
| 新种子 `fuzz` / `formal_check` | 未跑（未触及触发路径）——合理 |

## 2. 返工增量审阅（相对验收线首轮提交 `02add20f`）

| 文件 | 改动 | 判定 |
| :--- | :--- | :--- |
| `runtime/c99/rt_stack.c` | `vm_release` 原样移入 `#ifdef JENNY_RT_TEST_FATAL_TRAP` 块，与唯一调用方同门控 | 根本：不改语义，生产构建不再有未使用函数 |
| `runtime/c99/rt_handle.{h,c}` | 新增只读钩子 `__jn_handle_entry_gen_for_test`，声明与定义都在测试宏门控内 | 根本：测试专用；W11 已证生产档能拦截其泄漏 |
| `runtime/c99/tests/test_rt_handle.c` | 新增 `test_rt07_destroying_deferred_and_live_guard_protocol`：Deferred 与 Live 带活 guard 表项防御跳过、轻微事件 +2 / +1、Deferred 的 `gen` 不重复递增、Live 的 `gen` 递增一次、Drained 后 `Invalid` 与 C15 规范化、归还 guard 不析构 | 对齐 `R12 §2.2.1` 第 2、3、6 条 |
| `compiler/tests/c99_rt/run_tests.ts` | 消毒器档加 `-fno-sanitize-recover=all`；每档输出含 `runtime error:` 判红；新增 `prod_all` 档（四个 `.c` + `test_fatal_abort.c`、无测试宏、`-Werror`、64 位 ST1/ST0 与宿主支持时 32 位 ST1/ST0、`nm -g` 断言零 `_for_test`）；32 位能力探测前移复用 | 根本：门禁能力补齐 |
| `regression_catalog.md` | `E48` 行目标改 8/8，实测记录追加，保留“此前首轮 7/7” | ✅ 只追加口径 |
| 验收线探针目录 | 实施方未改动（`git diff 02add20f..HEAD -- docs/tests` 为空） | ✅ |

## 3. 实施方自报数字核对

在 `/tmp` 导出副本（`runtime/` + `compiler/tests/c99_rt/`，测完删除）实测：

| 自报项 | 验收线实测 | 结论 |
| :--- | :--- | :---: |
| `E48` clang 8/8 | `8 / 8 通过（clang；…全 ✅）` | ✅ |
| `E48` gcc 8/8 | `8 / 8 通过（gcc；…全 ✅）` | ✅ |
| 留出探针 68/68 | `留出探针合计：68 通过 / 0 失败`（首轮 64 / 4，失败的 4 格 H21-W 64 位 ST1/ST0 × clang/gcc 全部转绿） | ✅ |
| W8 注入 UB → `64bit_ASan_UBSan❌`、7/8 | 复现：`rt_core.c:690: runtime error: signed integer overflow …`，7 / 8 | ✅ |
| W3 → `test_rt_handle.c:244: g_drop_count == 0`、3/8 | 复现：同行同断言，3 / 8 | ✅ |
| Windows `i686-pc-windows-msvc` | 如实写“未实测（待用户 Windows 主机复验）” | ✅ 如实 |

## 4. 撤回变异（复核轮，clang 与 gcc 各跑一遍 `E48`）

| 刀 | 撤回/注入内容 | clang | gcc | 判定 |
| :---: | :--- | :--- | :--- | :---: |
| W3 | `handle_finish_deferred_if_ready` 删 `g_htab.state == JN_HTAB_OPEN` | 3/8，`test_rt_handle.c:244: g_drop_count == 0` | 同 | ✅ 变红（首轮漏测已锁） |
| W3b | `__jn_handle_table_destroy` 对 Deferred 表项也 `gen++` | 3/8，`:233 __jn_handle_entry_gen_for_test(h_def.idx) == gen_def_after_drop` | 同 | ✅ 变红 |
| W3c | 防御跳过分支不记 `HANDLE_DESTROY_WITH_LIVE_GUARD` 轻微事件 | 3/8，`:231 minor_count == minor_before_destroy + 2u` | 同 | ✅ 变红 |
| W8 | `__jn_str_hash32_finalize` 首行注入 `INT32_MAX + 1` | 7/8，`64bit_ASan_UBSan❌`，`rt_core.c:690:68: runtime error: signed integer overflow` | 7/8，`:690:62` 同类报错 | ✅ 变红（首轮门禁失效已修） |
| W10 | `rt_handle.c` 加一个未使用的静态函数 | 7/8，`prod_all❌`，`-Werror,-Wunused-function` | 7/8，`-Werror=unused-function` | ✅ 变红（锁 F1 同类回归） |
| W11 | `__jn_handle_entry_gen_for_test` 移出测试宏 | 7/8，`[prod_all/64_ST1/nm] 二进制存在禁止符号残留：… T __jn_handle_entry_gen_for_test` | 同 | ✅ 变红（锁生产符号隔离） |

## 5. 留出探针复跑

`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/run_probes.sh` → **68 通过 / 0 失败**：

- H01–H20（含 H18b）：clang/gcc × 64_ST1 / 64_ST0 / 32_ST1 / 32_ST0 / 不可恢复 ASan+UBSan（`h_stack` 加强制分块消毒器档）全绿；
- H21-W：默认生产构建四模块 `-Werror` 零警告、`nm` 零 `_for_test` 符号，64/32 × ST1/ST0 × clang/gcc 共 8 格全绿；
- H21：9 条失败关闭子进程 × 2 编译器全绿（`abort` 134 / 生产态可恢复故障 `exit 1`，无裸地址）。

## 6. 修法性质与结论

| 项 | 性质 | 规则唯一定义处 |
| :--- | :--- | :--- |
| `RT-01`～`RT-07`、`RT-12a` 实现（首轮已核） | 根本 | `runtime/c99/rt_*.c` |
| F1 `vm_release` 门控 | 根本（与唯一调用方同门控，零语义改动） | `rt_stack.c` 测试宏块 |
| F2 不可恢复消毒器 + `runtime error:` 扫描 | 根本（门禁能力补齐） | `run_tests.ts` `compileAndRunSuite` / 消毒器档 |
| F3 Destroying 协议锁 | 根本（实现首轮已正确，本轮补断言） | `R12 §2.2.1`；`test_rt_handle.c` |
| `prod_all` 门禁档 | 根本 | `run_tests.ts` 第 4 组 |

- 临时措施：无；新增 `TEMP` 标记：无；`patch_census` 增量 0。
- **健全性缺陷：0**。首轮 F1/F2/F3 全部闭合，复核轮无新发现。
- **结论：已验收。**
- **收尾说明**：交接单写明“台账：无直接关闭”，无台账条目需追加；交接单点名的 `P-12 v2.1` 是整个运行时总纲，本单只落地其中 `RT-01`～`07` + `RT-12a`，`RT-08`（C99-1b）等仍待后续单，故不在 `P-12` 状态行追加“已验收”，留整案落地时收尾；`docs/plan/todo.md` 中没有本单专属待办行（第 27 行是整个 `M0.2.3` 里程碑），未勾选，只在其下新增 1 条 `- [ ]` 后续待办记录下方告知项 1、2。

## 需留意事项（告知）

1. **Windows `i686-pc-windows-msvc` 32 位档未实测**：Linux 只能以 clang/gcc `-m32` 作 32 位依据；Windows 的 `VirtualAlloc` / `_aligned_malloc` / `_aligned_realloc` / `SRWLOCK` 分支待用户 Windows 主机复验（已记入 `docs/plan/todo.md` 新增待办）。
2. **零尺寸 Arena 对象借用口径（交 `C99-2`）**：C 运行时对零尺寸对象给同一哨兵地址、空借用区间、永不冲突；`jrt` 按槽位身份判冲突。内存安全无影响，但 `@safe` 直访轨下两边的故障报告可能分叉，`C99-2` 降级前须定口径（已记入 `todo.md` 新增待办）。
3. **计划文档 §5.3 L265 32 位尺寸笔误**：`2026-12-07_m0_2_3_c99_backend_plan.md` 写 32 位 `ArenaRef = 16B` / `ArenaSliceRef = 24B`，规范为 `12B` / `16B`；代码按规范，计划文档待维护方订正。
4. **`RT-Vol.2 §2.1`“活跃 14 项”口径**：`FaultCode` 17 项去掉 v0.4 门控与仅 `jrt` 发射两项后余 15 项（含 OS 级 `STACK_OVERFLOW`），正文未改，留后续规范整理。
5. **`P-12` 状态未收尾**：本单只落地 `P-12` 的 `RT-01`～`07` + `RT-12a`，提案整体状态留 `C99-1b` 及后续单全部落地后再追加。

## 流程摩擦

1. 提示词要求“交接单点名的提案由本单落地、且结论为已验收时”在提案状态行追加“已验收”，但交接单点名的 `P-12 v2.1` 只被本单部分落地，提示词没有部分落地的口径；`P-12` 卷首也没有可追加的“> **状态**”行，只有总表 `README.md` 一行。处理：两处都不追加，在报告 §6 说明理由，留整案落地时收尾。
