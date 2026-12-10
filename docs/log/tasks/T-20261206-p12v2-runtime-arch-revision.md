# 任务日志：T-20261206-p12v2-runtime-arch-revision

> **任务**：在 `M0.2.3` `C99-0` 开工前全面复盘并修订运行期库架构提案 `P-12`（`v1 → v2`），同步刷新 `RT-Vol.1`～`RT-Vol.4` 专卷与 `P-01 v2.1`（§4 内部调用约定与 `T ! E` 返回通道）
> **分支与提交**：`develop`（首轮修订 `5bf335e5`，独立评审 `2eae8064`，评审闭环修订 `a7edabb2`）
> **状态**：✅ **已整案拍板（2026-12-06）**——`claude-acceptance` 定点复核通过（`P-12` 附录 D），用户确认 `R-1 = A`、`R-2 = A` 并按推荐拍板 `P12-Q1`～`Q7`；同批翻转 `R15 §4` 两项故障状态并关闭 `G-59`
> **台账**：经 `ledger_seq.ts` 领号新增规范冲突台账 [`G-59`](../../ledger/spec_gap_ledger.md)（`R15 §4` 中 `FAULT_DURING_TEARDOWN` 与 `GC_CYCLE_LEAK_DETECTED` 漏翻 `vnext`，用户裁定选 `A` 待随本案拍板运行 `diag-sync` 同批落盘；遵照铁律 3 拍板前不修改现行 `R01`–`R17` 规范卷与编译器代码）

---

## 1. 交付清单与消除的五处历史漂移

| 文件 | 变更性质 | 核心修订内容 |
| :--- | :--- | :--- |
| [`docs/design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md`](../../design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md) | 升级（`P-12 v1 → v2`） | 确立 `libjenny_rt` 三阶演进边界（`v0.2` 同步 `v1` `L0+L1` → `v0.3` 同步 FFI/PAL `L3-sync` → `v0.4` 并发 `v2` `L2+L3-async`，本轮只冻结同步底座）、6 项 `JENNY_RT_*` 物理裁剪宏、对齐 `R01`–`R17` 与 `S2.6` 的原语边界、`schema_version: 1` 13 类黄金事件流协议，并集中列出 `P12-Q1`～`Q7` 与附录 A 8 项对账 |
| [`docs/design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md`](../../design/archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) | 修订（`P-01 v2 → v2.1`） | 补完 §4 悬留的 `S4.0`（`C99-0`）尾项：明确单态化形参三态 C99 映射（`> 2P` 只读非视图值传 `const T*`）、字典传递隐藏前导形参序（`__td` / `__tw` / `__ts` / `__const`）与 100% 同构 `evalResultLayout` 的 `T ! E` 按值结构体返回 |
| [`docs/design/specs/runtime/01_allocator_and_string_rt.md`](../../design/specs/runtime/01_allocator_and_string_rt.md) | 修订（`v1 → v2`） | 增补 `JENNY_RT_SINGLE_THREADED` 单线程零原子开关、`h32 == 0 → 1u` FNV-1a 非零归一化与 `u64` 零扩展；将 `RT-05` `new stack -> mut []T` 故障由已退役的 `STACK_ALLOC_FAILED` 更新为 `G-37` `BAD_LENGTH` + `OUT_OF_MEMORY` |
| [`docs/design/specs/runtime/02_error_fault_and_telemetry_rt.md`](../../design/specs/runtime/02_error_fault_and_telemetry_rt.md) | 重写（`v1 → v2`） | 对齐 `R04 §1.1` 归一化包键散列、将 `ErrorTrace` 与纤程/锁中毒拆栈门控至 `v0.4`、全表对齐 `R15 §4` 现行故障名（注记 `EXCLUSIVE_VIOLATION` 仅限 `jrt`）与 `D332`/`B3 K7` 拆除期二次故障升格 `FAULT_DURING_TEARDOWN`，并将 `RT-04` 拆分为正交三族描述符（`JnVTableHeader` + 10 槽 `JnTypeDict` + `JnGcTypeDesc`） |
| [`docs/design/specs/runtime/03_arena_and_handle_rt.md`](../../design/specs/runtime/03_arena_and_handle_rt.md) | 修订（`v1 → v2`） | 整节重写 §1 `RT-06` 对齐 `R11` 与 `arena_rt.ts`：可移动 `BumpArena`、首块头四张借用表（`active_muts`/`active_reads`/`active_slice_reads`/`active_slice_muts`）、进程级全局分段 `JnArenaTable`（`owner_domain` + `borrow > 0` 置 `pending = 1` 延迟释放块，移除已退役的 `ARENA_BORROW_VIOLATION`）及 `@safe` 直访 `ARENA_STALE_ACCESS` |
| [`docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) | 修订（`v2 → v2.1`） | 补入 `D332` `destroy_queue` 二次故障与 `B3 K7` 域退出二次故障升格 `FAULT_DURING_TEARDOWN`；新增 §5 对接 `S2.6` `backend/lower/`（`JnGcShadowFrame` `__ret_slot`、`JnGcCompositeRoot` 双链表）与 `schema_version: 1` 黄金事件流协议 |
| [`docs/design/specs/runtime/README.md`](../../design/specs/runtime/README.md) 及 `05`–`07` 卷首 | 修改 | 更新 7 卷分期状态表（明确 `05`–`06` 归属 `v0.4` 远期草案不入 `M0.2.3` 拍板），清理旧 `core/`/`next/` 显示链接 |
| [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)、[`docs/plan/todo.md`](../../plan/todo.md)、[`docs/plan/next_full_implementation_plan.md`](../../plan/next_full_implementation_plan.md) | 修改 | 更新 `P-12 v2` 与 `P-01 v2.1` 状态，挂入 `C99-0` 文档前置（与 `Slice C` 并行推进） |

---

## 2. 实测验证结果

| 检查项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| 四大机读真值源门禁 | `cd compiler && node src/jenny.ts {grammar,diag,attr,builtin}-check` | 全部退出码 `0`（零漂移） |
| 规范审计 | `node compiler/tools/spec_audit.ts` | 退出码 `0` |
| 全仓文档链接与体积审计 | `node compiler/tools/docs_audit.ts --all` | 退出码 `0`（核心文档失效链接 `0` 个） |
| 旧卷号残留正则扫描 | `Select-String -Pattern "(core\|surface\|next)/0[0-9]"`（`runtime/*.md` + `P-01` + `P-12` 正文） | 正文与链接显示文本残留 `0` 处 |

---

## 3. 独立评审（`2eae8064`）与 `v2.1` 全项闭环记录（`a7edabb2`）

1. **规范矛盾与取舍裁定（2026-12-06 用户确认）**：
   - **`R-1 = A`（对应 `B.5 #3`，登记 [`G-59`](../../ledger/spec_gap_ledger.md)）**：确认 `FAULT_DURING_TEARDOWN` 与 `GC_CYCLE_LEAK_DETECTED` 属 `v0.2` 现行故障（`DOMAIN_SEALED_ACCESS` 归 `v0.4` 维持 `vnext`），`P-12 v2.1` 与 `RT-Vol.2` 明确区分 17 项 `FaultCode` 全集与 C99 `v0.2` 14 项活跃发射集，待本案定点复核拍板时同批翻转 `R15 §4` 两行并运行 `diag-sync`；
   - **`R-2 = A`（对应 `B.4` Major）**：`JENNY_RT_SINGLE_THREADED` 由编译器按全构建图机械失败关闭判定（仅纯 Jenny `bin`/`test` 且无 `@export_c`/`extern("C") fn`/`jenny_rt_thread_enter`/`v0.4` 并发时置 `1`，作为 `R02 §3.2` 原子语义在单线程下的等价优化；否则强制置 `0` 保护 `String` `rc`/`hash_cache`、字面量池与全局 `JnArenaTable` 空闲槽位链，域绑定 `gc`/`handle`/`borrow` 恒保持单域无锁）。
2. **直接修订闭环（`B.1`～`B.3`、`B.5 #1/#2/#4`）**：
   - **`B.1`（Blocker，根本）**：重写 `P-01 v2.2` §4.1 第 2 条与 `P-12 v2.1` `P12-Q6`，以 `R08 §2.6` 形参落点表（同构检查器 `placeCanEscape`）为唯一定义处主键——落点为“调用方位置”的非平凡聚合与泛型只读形参不论尺寸一律传 `const T*`（裸 `String` 按 `2P` 值、裸 `heap`/`gc` 按指针值），仅“被调方副本”平凡类型按 `<= 2P` 传值、`> 2P` 传 `const T*`；
   - **`B.2`（Major，根本）**：`P-12` §5 与 `RT-Vol.4` §5 逐字对齐 `compiler/runtime/golden_stream.ts` 真实 13 类事件，补齐 `drop_event` 与 `diag_event` 字段契约，删去误写的 `gc_cycle_leak` / `domain_teardown_step`；
   - **`B.3`（Major，根本）**：`RT-Vol.4` §1/§2.1 统一改用 `JENNY_RT_GC_MODE`（`0`～`3`，删 `JENNY_GC_POLICY_RC_ONLY` + `NDEBUG`），`P-12` §4 宏表补入 `JENNY_RT_ENABLE_FIBER`（共 7 项宏）；
   - **`B.5 #1/#2/#4`（Minor，根本）**：校准 `T ! E` 16B 值结构体平台 C ABI 表述（`P-01` §4.1、`P12-Q5`）、校准 `RT-07` `HandleTable` 对齐 `R12 §2.1–§2.2`（`JN_HANDLE_GEN_SATURATED = 0xFFFFFFFFu`、`uint32_t borrow` 全 1 表写者、上限 `u32::MAX - 1`），并清零 `RT-Vol.1`～`07` 与 `P-01` 正文全部旧卷名残留；逐项对账表见 `P-12 v2.1` 附录 C。

---

## 4. 下一步

- 交由独立评审线（`claude-acceptance`）对 `P-12 v2.1`、`P-01 v2.2` §4 与 `RT-Vol.1`～`07` 做定点复核；复核通过后请用户对 `P12-Q1`～`Q7` 整案拍板（同批翻转 `R15 §4` `G-59` 两行状态），冻结为 `M0.2.3` `C99-0` / `C99-1` 实施基准（本地 `develop` 提交未推送远端）。

## 5. 定点复核与拍板（claude-acceptance，2026-12-06）

- 定点复核：附录 B 的 Blocker 1 / Major 3 / Minor 4 全部闭合，无新发现，见 `P-12` 附录 D。
- 用户拍板：确认 `R-1 = A`、`R-2 = A`；`P12-Q1`～`Q7` 按推荐全项 `A`（`P-12` §8.1）。
- 同批落盘：`R15 §4` `FAULT_DURING_TEARDOWN`、`GC_CYCLE_LEAK_DETECTED` 状态改为 `现行`，`G-59` 关闭；`P-01` §4、`RT-Vol.1`～`04`、提案索引、`todo.md`、总计划同步为已拍板。
- 后续：`M0.2.3` `C99-0`～`C99-3` 按本案实施；拍板不代表已实现。
