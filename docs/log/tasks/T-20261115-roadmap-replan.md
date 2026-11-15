# T-20261115-roadmap-replan：全局版本路线图（`v0.1 -> v1.0`）重新规划与分卷建档

- **Agent：** `devin-impl`
- **状态：** 已完成
- **来源：** 用户直接指令（废弃基于 v2.0 旧规范的 `roadmap 0.2`，维持 `v0.1 -> v0.2 -> v0.3 -> v0.4 -> v1.0` 版本序列不变；并在第 2 轮确认调整顺序：`S2` 完成后在 `v0.2` 内先实现并验证第一版 C99 后端与运行时，`v0.3` 完成第一版标准库，`v0.4` 再开展多线程与异步工作）
- **分支和起点：** `S2.1c`，`e5bdd5d3`

## 做了什么

1. **归档废弃旧路线图**：将原基于 `v2.0` 旧规范（`*T` / `^T` Immix GC 体系）的 `docs/roadmap/roadmap_v0.2.md` 存档至 [`docs/roadmap/archive/roadmap_v0.2_v2.0_abandoned.md`](../../roadmap/archive/roadmap_v0.2_v2.0_abandoned.md)，补充历史归档声明并修正相对链接；在 [`docs/roadmap/roadmap_v0.1.md`](../../roadmap/roadmap_v0.1.md) 页首补充 `v2.0` 归档与历史边界说明。
2. **重写全局路线图总索引 [`ROADMAP.md`](../../../ROADMAP.md)**：维持 `v0.1 -> v0.2 -> v0.3 -> v0.4 -> v1.0` 版本号序列不变，确立“先把同步子集从公理、默认拒绝检查器、`jrt` 到第一版 C99 原生后端纵向打穿（`v0.2`），再用第一版标准库实战锤炼（`v0.3`），最后在稳固底座上引入多线程与异步纤程（`v0.4`）”的阶段演进战略与阶段适配双轨制。
3. **完成 `v0.2` ～ `v1.0` 四份分卷路线图建档**：
   - [`docs/roadmap/roadmap_v0.2.md`](../../roadmap/roadmap_v0.2.md)（`Jenny-Sync & Native v1`）：涵盖已完成的阶段 `S0`–`S1`、正在推进的阶段 `S2` 同步存储域（`new stack` / 默认拒绝 `P-22` / `handle(own)` / `arena` / 单线程 `gc` 与共用降级层），以及 **`S2` 完成后紧接落地的第一版 C99 后端与单线程同步运行时 `libjenny_rt v1`（`runtime/01`–`04`）**，通过 `jrt` 黄金事件流差分与 ASan/UBSan 门禁准出；
   - [`docs/roadmap/roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md)（`Jenny-Std v1`）：打通表面增量（`iter fn`/`yield`、枚举判别值、`StringBuf`/`Format`）与 `next/06` C FFI / 同步宿主 PAL，构建并原生验证 **第一版官方标准库 `library/std v1`（容器、文本格式化、同步流式与宿主 I/O、编解码）**，落地首轮静态消除优化（品牌消检、GC 守卫/RC 消除、`restrict` 导出），开展有状态容器万步差分 Fuzzing 与同步场景跨语言大模型对照实证；
   - [`docs/roadmap/roadmap_v0.4.md`](../../roadmap/roadmap_v0.4.md)（`Jenny-Fiber & Concurrency`）：集中攻克多线程同步与结构化异步纤程——先在检查器与 `jrt` `DeterministicSim` 闭环 `next/02`、`next/03`（达成全套 19 卷规范 100% 现行），再落地 C99 无栈异步帧降级、`libjenny_rt v2`（`runtime/05`–`07` 工作窃取调度器、等待图死锁检测、双字 CAS 原子与异步 I/O 反应器）、并发与异步标准库及 `P-10` 分相并行，通过 TSan 门禁与异步跨语言实证；
   - [`docs/roadmap/roadmap_v1.0.md`](../../roadmap/roadmap_v1.0.md)（`Jenny-1.0`）：收口高阶生产力扩展（`@spin` CTFE、结构自省、`std.simd`）与 `spindle` / `jenny-lsp` 1.0，冻结语言规范与 ABI 1.0，完成 `jennyc` 三阶段编译器自举不动点、Compiler-in-the-Loop RLVR 飞轮、多 Agent 软件工厂与 `public/` 双语开源发布。
4. **同步记忆与索引**：更新 [`MEMORY.md`](../../../MEMORY.md) §1 与 [`docs/rules/README.md`](../../rules/README.md) §3 的 `ROADMAP` 状态与阶段顺序说明。

## 提交

- 已按用户指示提交 `develop`（提交哈希见 Git 历史）。

## 验证

- 本次涉及全部 10 个 Markdown 文件逐一执行相对链接存在性检查：**失效链接 `0` 个**。
- `node compiler/tools/docs_audit.ts`：核心文档（`AGENTS.md`、`MEMORY.md`、`docs/rules/`、`docs/handoff/`）失效链接 **0 个**；`AGENTS.md` 4.5 KB、`MEMORY.md` 34.0 KB（注：`MEMORY.md` §1 在起点 `e5bdd5d3` 已为 8.6 KB，本次修改净减字节）。

## 没做 / 交接

- 若后续开工 `M0.2.3`（第一版 C99 后端）或调整 [`next_full_implementation_plan.md`](../../plan/next_full_implementation_plan.md) 中阶段 3 / 阶段 4 的编号次序，可在 `S2.8` 收官立项时同步修订总计划。
