# 验收报告：C99-1a `libjenny_rt v1` 核心底座与非 GC 存储域（`T-20261207-c99-1a-rt-core`）

- **验收线**：claude-acceptance（独立验收，`ACCEPTING` 首轮）
- **验收日期**：2026-12-07（报告文件名按编排提示词定为 `2026-12-06_c99_1a_rt_core_acceptance.md`）
- **验收对象**：工作分支 `orch/T-20261207-c99-1a-rt-core` 提交 `9dd160c2`（实现提交 `13f4ba3c`，相对 merge-base `2b3969a7` 改动 28 个文件）
- **交接单**：[`docs/handoff/T-20261207-c99-1a-rt-core.md`](../handoff/T-20261207-c99-1a-rt-core.md)；任务日志：[`docs/log/tasks/T-20261207-c99-1a-rt-core.md`](../log/tasks/T-20261207-c99-1a-rt-core.md)
- **留出探针**：[`2026-12-06_c99_1a_rt_core_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/README.md)
- **结论**：**退回返工**（实现本身经留出探针核对正确、健全性缺陷 0；但 3 处门禁/测试锁缺口与 1 处生产构建警告需补，详见 §6）

---

## 1. 门禁事实（主控实测，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --only E19,E37,E43,E48`（批次定向门禁） | ✅ 4 / 4 通过 |
| ├ `E19` 类型检查 | ✅ tsc 0 错误 |
| ├ `E37` 模块级状态登记守卫 | ✅ src 扫描 16 项（登记 16：复位 13、豁免 3），runtime 扫描 0 项，一致；规则自检通过 |
| ├ `E43` 降级层与运行时导入方向守卫 | ✅ 扫描 25 个文件，0 处违规（白名单 2 项，命中 2 处）；规则自检 30/30 |
| └ `E48` libjenny_rt v1 核心与非 GC 域 C 单测 | ✅ 7 / 7（clang；64bit_ST1 / 64bit_ST0 / prune0 / prod_abort / 32bit_ST1 / 32bit_ST0 / 64bit_ASan_UBSan） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `78 | 29 | 5 | 243 | 127 | 47 | 12`（本单未触及 `compiler/src`，与实施方自报 `S=78 F=29 T=5 R=243 W=127 K=47 G=12` 一致） |
| `impact_scan` | 可比文件 8354 个，预测清单外变化 **0** 处 |
| 新种子 `fuzz` | 未跑（改动未触及 `compiler/src`、`compiler/runtime`、`library`）——合理 |
| `formal_check`（X1–X6） | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定）——合理 |
| 二进制入库 | 无（28 个改动文件均为源码/文档；`run_tests.ts` 产物只落 `mkdtemp` 并在 `finally` 删除） |

## 2. 实施方自报数字核对（铁律 7）

在 `/tmp` 导出副本（仅 `runtime/` 与 `compiler/tests/c99_rt/`，测完删除）上复跑：

| 自报项 | 验收线实测 | 结论 |
| :--- | :--- | :---: |
| `E48` clang 7/7 | 7 / 7（与主控事实块一致） | ✅ |
| `E48` gcc 7/7（`JENNY_CC=gcc`） | `7 / 7 通过（gcc；…全 ✅）` | ✅ |
| 撤回变异 `M1b`（删 `0→1u`）→ `2 / 7` | 复跑：`test_rt_core.c:110 __jn_str_hash32_finalize(0u) == 0x00000000, expected 0x00000001`，`2 / 7 通过` | ✅ |
| 撤回变异 `M3`（删 `borrow>0` 置 pending）→ `2 / 7` | 复跑：`test_rt_arena.c:94 __jn_arena_entry_is_pending_for_test(r.idx)`，`2 / 7 通过` | ✅ |
| “`-Wall -Wextra -Werror` 全档 0 警告” | **不成立于默认生产配置**：64 位、不定义 `JENNY_RT_TEST_FATAL_TRAP` 时 `rt_stack.c:103` `vm_release` 报 `-Wunused-function`（clang 与 gcc、ST1 与 ST0 均复现）；实施方矩阵各档都带测试宏，未覆盖此配置 | ❌（见 F1） |
| “`ASan+UBSan` 0 报错” | 当前代码在验收线 `-fno-sanitize-recover=all` 档下确实 0 报错；但 `E48` 的 `64bit_ASan_UBSan` 档**没有能力把 UBSan 报错判红**（见 F2），该档“✅”不构成 UBSan 零报错的门禁证据 | ⚠️（见 F2） |
| Windows `i686-pc-windows-msvc` | 日志如实写“未实测（待用户 Windows 主机复验）” | ✅ 如实 |

## 3. 规范对齐核查（交接单“验收线核查要点”）

| 核查点 | 依据 | 结论 |
| :--- | :--- | :---: |
| `jn_vtable_hdr_t` 6 槽 | `R03 §2.2`（`docs/design/specs/reference/03_traits_and_generics.md` L397–405）：头 0 `type_id: u64`、1 `drop_fn`、2 `size: u64`、3 `align: u64`、4 `trace_fn`、5 `detach_fn`、6.. 方法槽 | ✅ `rt_core.h` 逐槽一致，64 位 48B / 32 位 40B，`_Alignof == 8` |
| `jn_type_dict_t` 10 槽 | `R03 §3.2`（L474–486）槽 0–9 | ✅ 逐槽一致，64 位 80B / 32 位 56B |
| `RT-Vol.2 §3.1` 留痕 | 卷首 `v2.1 → v2.2` 显式登记、§3.1 代码块改 6 槽并注明 `P-12 §3.1 RT-04` 只是 4 字段概览；`runtime/README.md` L16 同步 `v2.2` | ✅ 只改交接单允许的留痕范围，未动 `P-12` / `RT-Vol.1` |
| `P-40` 哈希向量 | `P-40 v1.1` §3.2 公式（L66–94）；验收线用 Node 独立复算 `""`/`"a"`/`"q"`/`"xa"`/`"xq"`/`"jenny"` 及非 ASCII `"é中😀"`（raw `0xf1445ee5` → `0x8a184278`）、`mix32` 5 组 | ✅ H02 两编译器 × 5 档全部逐位一致 |
| 裸 `fnv1a32` 与终混分离 | `P-40` §5 禁改 `typeid` / `ErrorCode64` 的裸 FNV；`R04 §1.1` `ErrorCode64 = fnv(type) << 32 | fnv(variant)` | ✅ `__jn_fnv1a32` / `__jn_error_code64` 不终混，与 `jrt.ts` `errorCode64` 同式 |
| 32 位 `ArenaRef` / `ArenaSliceRef` | `R02 §1.5`、`R11 §1.2`：`8+P` / `8+2P` | ✅ `_Static_assert` 按规范；计划文档 §5.3 L265 笔误未越权修改（告知项） |
| Handle 读者上限 / 先冲突后溢出 / 零副作用 | `R12 §3.1` 第 1 条（L212） | ✅ H15 |
| Handle `Destroying` / `Drained` | `R12 §2.2.1` | ✅ 实现正确（H18、H18b）；但 E48 未锁（F3） |
| Arena 三条件谓词 / pending / 饱和退役 / KR 上限 | `R11`、`RT-Vol.3 §1`、`arena_rt.ts` | ✅ H09–H13 |

## 4. 撤回变异（导出副本 `/tmp/acc_mut`，每刀只动一处，跑 `E48` 驱动，测完删除）

| 刀 | 撤回内容 | `E48` 实测 | 判定 |
| :---: | :--- | :--- | :---: |
| W1 | `rt_core.c` `__jn_str_retain` 单线程档 `rc >= 0x7FFFFFFF` 判定改 `if (0)` | `exit=1`：`test_rt_core.c:162: _caught == 1` | ✅ 变红 |
| W2 | `rt_arena.c` `interval_overlaps` 改闭区间（相邻误判冲突） | `exit=1`：`test_rt_arena.c:34` 相邻 `[lo2,lo4)` 读借用 `== JN_ARENA_OK` 失败 | ✅ 变红 |
| W3 | `rt_handle.c` `handle_finish_deferred_if_ready` 删 `g_htab.state == JN_HTAB_OPEN`（`Destroying`/`Drained` 期归还 guard 仍析构 `Deferred` 表项） | `exit=0`：**7 / 7 全绿** | ❌ **漏测**（F3）；验收线 H18b 精准变红：`h_handle.c:152: g_drops[30] == 0` |
| W4 | `rt_handle.c` `rcheck_bucket_remove` 去掉 Robin-Hood 后向移位 | `exit=1`：`SIGABRT`，`[jenny_rt] internal error: rcheck remove miss` | ✅ 变红 |
| W5 | `rt_core.c` `utf8_maximal_ill_formed_len` 恒返 1 | `exit=1`：`test_rt_core.c:205: jn_str_len(lossy) == 18, expected 9` | ✅ 变红 |
| W6 | `rt_handle.c` `handle_acquire` 读者上限判定改 `if (0)` | `exit=1`：`test_rt_handle.c:93: _caught == 1` | ✅ 变红 |
| W7 | `rt_arena.c` `__jn_arena_drop` 令 `retired = false`（饱和槽仍回 freelist） | `exit=1`：`test_rt_arena.c:123: __jn_arena_entry_is_retired_for_test(idx0)` | ✅ 变红 |
| W8 | `rt_core.c` `__jn_str_hash32_finalize` 首行注入 `INT32_MAX + 1` 有符号溢出（每条哈希单测都会经过） | `exit=0`：**7 / 7 全绿**，`64bit_ASan_UBSan✅`，输出 0 条 `runtime error` | ❌ **门禁失效**（F2）；验收线 `64_san` 档 clang/gcc 均变红：`rt_core.c:690: runtime error: signed integer overflow: 2147483647 + 1 …` |
| W9 | `rt_stack.c` 分块栈 `restore` 不弹出越界块 | `exit=0`：7 / 7 全绿；验收线 H07 亦全绿 | — 近等价变异：逻辑水位 `base_offset + used` 回绕后仍等于 `m`，下一次分配必走新块路径，最终 `restore(0)` 仍全部回收；只多占内存、不影响语义，**不计漏测** |

另：初版 W8 曾注入 `__jn_str_eq`，复查发现 `E48` 与验收线探针都不调用该函数，结果不能证明任何事，已作废并改注入上表位置重做。

## 5. 五维留出探针（工程任务映射为环境与边界盲测）

本单是纯 C 运行时，五维映射为：① 本模块直接 API 正反例；② 真实上限（白盒 `#include` 源文件直接置 `gen`/`borrow`/`rc` 到 `0xFFFFFFFE` 等，而非测试钩子调低上限）；③ 跨模块重入（析构钩子内建句柄、钩子内访问其他表项、级联析构）；④ 构建配置维度（clang/gcc × 64/32 位 × ST1/ST0 × 消毒器 × 强制分块 × 默认生产配置）；⑤ 失败关闭子进程（生产构建真实进程退出）。

**实测**：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/run_probes.sh` → **64 通过 / 4 失败**（2 编译器 × 34 格）。

| 编号 | 内容 | clang | gcc |
| :---: | :--- | :---: | :---: |
| H01–H06 | `h_core`：分配器/`P-40`/rc 溢出边界/100 万层错误链/拆除升格/UTF-8（×5 档） | 5/5 ✅ | 5/5 ✅ |
| H07–H08 | `h_stack`：跨块随机嵌套完整性、`BAD_LENGTH` vs OOM（×5 档 + 强制分块消毒器档） | 6/6 ✅ | 6/6 ✅ |
| H09–H14 | `h_arena`：区间矩阵、pending、真实 `gen`/KR 上限、域拆除（×5 档） | 5/5 ✅ | 5/5 ✅ |
| H15–H20 | `h_handle`（含 H18b）：真实读者/`gen` 上限、钩子重入扩容、`Destroying` 协议、C15、rcheck（×5 档） | 5/5 ✅ | 5/5 ✅ |
| H21-W | 默认生产构建四模块 `-Werror`、零 `_for_test` 符号：64 位 ST1/ST0 | ❌ ❌ | ❌ ❌ |
| H21-W | 同上：32 位 ST1/ST0 | ✅ ✅ | ✅ ✅ |
| H21 | 9 条失败关闭子进程（`abort` 134 / 生产态可恢复故障 `exit 1`，均无裸地址） | 9/9 ✅ | 9/9 ✅ |

H21-W 四格失败即 F1；64 位默认生产构建去掉 `-Werror` 后 `nm -g` 统计 `_for_test` 符号为 0（clang/gcc 均实测），符号隔离本身正确。

**H14 观察项（非判定）**：`__jn_arena_alloc_obj(size=0)` 对所有零尺寸对象返回同一哨兵地址，借用区间 `[p, p)` 为空，按 `FC-12` 永不冲突——同一零尺寸对象的两个 `OBJ_MUT` 守卫均返回 `JN_ARENA_OK`。`jrt`（`compiler/runtime/arena_rt.ts` L280–289）按 `{chunkId, slot}` 判对象身份，零尺寸对象也占独立槽位，会报冲突。内存安全不受影响（零字节无数据），但 `@safe` 直访轨的故障报告与参考执行器可能分叉，归 `C99-2` 降级口径决定（见告知项 3）。

## 6. 发现与修法性质判定

| 编号 | 发现 | 性质 | 是否本单引入 | 处置 |
| :---: | :--- | :--- | :---: | :--- |
| **F1** | 64 位默认生产构建（不定义 `JENNY_RT_TEST_FATAL_TRAP`）`runtime/c99/rt_stack.c:103` `static void vm_release(void)` 只被 `#ifdef JENNY_RT_TEST_FATAL_TRAP` 段调用，clang/gcc 均报 `-Wunused-function`；`E48` 的 `prune0`（只编 `rt_core.c`）与 `prod_abort`（关闭三个域）都不编译全模块默认生产配置，故该警告与 `rt_stack/arena/handle` 的 `_for_test` 符号隔离均无门禁 | 代码卫生 + 门禁覆盖缺口 | 是 | 返工 |
| **F2** | `E48` `64bit_ASan_UBSan` 档只加 `-fsanitize=address,undefined`，未加 `-fno-sanitize-recover=all`，驱动也不扫描 `runtime error`；UBSan 默认可恢复，报错后进程照常 `exit 0`。W8 实测：被测热路径注入有符号溢出后该档仍 ✅、`E48` 7/7 | 门禁失效（第 0 步核对补充要求 ASan/UBSan 档“必须实跑”，实跑但不能变红） | 是 | 返工 |
| **F3** | `R12 §2.2.1` 第 2、3 条（`Destroying` 期 guard 归还仅减计数、防御跳过即定局）对 `Deferred` 表项无任何 E48 断言；`E48` 也没有覆盖“`borrow != 0` 防御跳过”分支。W3 撤回 `OPEN` 判定后 7/7 全绿 | 漏测（实现正确，H18/H18b 已核） | 是 | 返工 |

**修法性质（逐项独立判定）**：

- `RT-01`～`RT-07`、`RT-12a` 实现：**根本**。全部为新建纯 C 运行时，规则唯一定义处为 `runtime/c99/rt_*.c` 对应函数；无平行表、无按形状特判、无 `TEMP` 标记。
- `RT-Vol.2 v2.2` 留痕：**根本**（交接单授权的同步留痕修正，规则以 `R03 §2.2` 为唯一定义处）。
- `E48` 登记（`regress.ts` + `regression_catalog.md`）：**根本**，但门禁能力有 F1/F2/F3 三处缺口。
- `patch_census` 增量：0（本单不触及 `compiler/src`）。

**健全性缺陷**：0（留出探针在 2 编译器 × 64/32 位 × ST1/ST0 × ASan+UBSan（不可恢复）下实现行为全部符合规范；F1–F3 均为门禁/测试缺口与警告，不是运行时语义错误）。

## 7. 必改清单（返工）

1. **F2**：`compiler/tests/c99_rt/run_tests.ts` 消毒器档加 `-fno-sanitize-recover=all`（并建议驱动对任一档 stderr 含 `runtime error:` 一律判红）；任务日志补记“注入有符号溢出 UB → `E48` 消毒器档变红”的撤回变异实测输出。
2. **F3**：`runtime/c99/tests/test_rt_handle.c` 补 `Destroying` 协议锁：(a) 主柄析构时有活 guard → `Deferred` → `__jn_handle_table_destroy` 跳过 → 归还 guard 后**不得**析构、轻微事件计数 +1、`gen` 不重复递增；(b) `Live` 表项带活 guard 被防御跳过，同样归还后不析构，`Drained` 后 `get` 得 `Invalid`。任务日志记录“删 `handle_finish_deferred_if_ready` 中 `g_htab.state == JN_HTAB_OPEN` 判定 → `E48` 变红”的实测输出。
3. **F1**：消除 64 位默认生产构建的 `vm_release` 未使用警告（例如把它与唯一调用方一起放进测试宏门控，或给出其他不引入新语义的处理）；`run_tests.ts` 新增“全模块默认生产配置”档：四个 `.c` 全编、不定义 `JENNY_RT_TEST_FATAL_TRAP`、`-Werror`、64 位（宿主支持时加 32 位），并对产物 `nm -g` 断言零 `_for_test` 符号。
4. 同步更新任务日志实测数字、`regression_catalog.md` `E48` 行（目标值/实测）与交接单完成汇总；返工后 `node docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1a_rt_core_probes/run_probes.sh` 应为全绿（复核轮将复跑）。

## 需留意事项（告知）

1. **Windows `i686-pc-windows-msvc` 32 位档未实测**：本单只在 Linux 用 clang/gcc `-m32` 实测 32 位；Windows 的 `VirtualAlloc` / `_aligned_malloc` / `_aligned_realloc` / `SRWLOCK` 分支在本机无法编译运行，待用户 Windows 主机复验（实施方已如实登记）。
2. **计划文档 §5.3 L265 32 位尺寸笔误**：`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md` 写 32 位 `ArenaRef = 16B` / `ArenaSliceRef = 24B`，与 `R02 §1.5` / `R11 §1.2`（`12B` / `16B`）不符；代码按规范，计划文档留待计划维护方订正。
3. **零尺寸 Arena 对象的借用口径（交 `C99-2`）**：C 运行时对零尺寸对象给同一哨兵地址、空借用区间、永不冲突；`jrt` 按槽位身份判冲突。内存安全无影响，但 `@safe` 直访轨下 `jrt` 与 C 后端的故障报告可能分叉，差分测试会暴露。建议 `C99-2` 降级时定口径（例如零尺寸对象在 Arena 中也占 1 字节独立地址，或降级层为零尺寸类型合成槽位区间），本单不改。
4. **`RT-Vol.2 §2.1`“活跃 14 项”口径**：`FaultCode` 全集 17 项，去掉 v0.4 门控与仅 `jrt` 发射后余 15 项（14 项软件主动发射 + 1 项 OS 级 `STACK_OVERFLOW`），正文未改，口径差留后续规范整理。
5. **E48 覆盖面提醒**：除 F1–F3 外，`E48` 的生产态检查只覆盖 `rt_core.c`；`rt_stack/arena/handle` 的 `_for_test` 隔离目前由验收线 H21-W（32 位档 + 64 位去 `-Werror`）实测为 0，返工第 3 项落地后才进常驻门禁。

## 流程摩擦

1. 编排提示词要求按交接单模板做“五维留出探针（本地、成员导入、模块限定、同名异源、配对 `.jni/.jn`）”，但本单是纯 C 运行时，没有语言前端维度；验收 SOP §3 只给出“纯工具或工程脚本”的映射口径，没有“纯 C 运行时库”的映射口径。处理：按 §3 的精神自拟五维映射（直接 API / 真实上限 / 跨模块重入 / 构建配置矩阵 / 失败关闭子进程），写在报告 §5。
