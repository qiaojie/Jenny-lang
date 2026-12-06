# 任务日志：T-20261206-p12v2-runtime-arch-revision

> **任务**：在 `M0.2.3` `C99-0` 开工前全面复盘并修订运行期库架构提案 `P-12`（`v1 → v2`），同步刷新 `RT-Vol.1`～`RT-Vol.4` 专卷与 `P-01 v2.1`（§4 内部调用约定与 `T ! E` 返回通道）
> **分支与提交**：`develop`（修订提交 `5bf335e5`）
> **状态**：📋 **已完成初轮全面修订，待独立评审（`claude-acceptance`）与用户拍板 `P12-Q1`～`Q7`**
> **台账**：纯运行期架构提案与草案专卷修订（遵守铁律 3，拍板前不修改现行 `R01`–`R17` 规范卷、四大真值源或编译器代码）；无新增编译器缺陷

---

## 1. 交付清单与消除的五处历史漂移

| 文件 | 变更性质 | 核心修订内容 |
| :--- | :--- | :--- |
| [`docs/design/specs/proposal/runtime_library_architecture_proposal.md`](../../design/specs/proposal/runtime_library_architecture_proposal.md) | 升级（`P-12 v1 → v2`） | 确立 `libjenny_rt` 三阶演进边界（`v0.2` 同步 `v1` `L0+L1` → `v0.3` 同步 FFI/PAL `L3-sync` → `v0.4` 并发 `v2` `L2+L3-async`，本轮只冻结同步底座）、6 项 `JENNY_RT_*` 物理裁剪宏、对齐 `R01`–`R17` 与 `S2.6` 的原语边界、`schema_version: 1` 13 类黄金事件流协议，并集中列出 `P12-Q1`～`Q7` 与附录 A 8 项对账 |
| [`docs/design/specs/proposal/target_abi_and_32_64_layout_proposal.md`](../../design/specs/proposal/target_abi_and_32_64_layout_proposal.md) | 修订（`P-01 v2 → v2.1`） | 补完 §4 悬留的 `S4.0`（`C99-0`）尾项：明确单态化形参三态 C99 映射（`> 2P` 只读非视图值传 `const T*`）、字典传递隐藏前导形参序（`__td` / `__tw` / `__ts` / `__const`）与 100% 同构 `evalResultLayout` 的 `T ! E` 按值结构体返回 |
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

---

## 3. 下一步

- 交由独立评审线（`claude-acceptance`）审查 `P-12 v2`、`RT-Vol.1`～`04`（`v2`/`v2.1`）与 `P-01 v2.1` §4，待评审闭环并对 `P12-Q1`～`Q7` 拍板后，直接作为 `M0.2.3` `C99-0` / `C99-1` 的冻结架构基准（本地 `develop` 提交未推送远端）。
