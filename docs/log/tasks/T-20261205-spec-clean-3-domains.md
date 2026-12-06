# 任务日志：T-20261205-spec-clean-3-domains

- **任务**：`Spec-Clean-3`——第三篇动态存储域与托管堆正式章（`R10`–`R13`）净版誊写、`G-55` 修正与 17 章零债收拢
- **执行方**：`agy-code`（实施线，编码）
- **状态**：🔎 自检通过，待独立验收
- **工作分支**：`orch/T-20261205-spec-clean-3-domains`（对照基准：`develop` @ `1899a697`）
- **权威方案与双向链接**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7` 全选 A）↔ 本任务日志 ↔ [`docs/handoff/T-20261205-spec-clean-3-domains.md`](../../handoff/T-20261205-spec-clean-3-domains.md)
- **台账**：无需更新台账（已在 `R10 §2` 第 4 条落实 `G-55` 纯措辞冲突修正；按交接单口径不修改台账文件，留第 4 单 `Spec-Clean-Cutover` 切流后统一关闭 `G-05` 与 `G-55`）

```json impact-predict
{"expected_new_reject":[],"expected_new_accept":[],"expected_other_change":[]}
```

---

## 1. 做了什么

严格按照 [`spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.14–§3.16、§3.18、§4 体例卡与 §7 拍板结论（`SC0-Q3 = A`、`SC0-Q5 = A`），在 `docs/design/specs/reference/` 新建第三篇全部 4 份正式章，至此新版正式语言参考 17 章（`R01`–`R17`）与远期候选 2 卷（`C01`–`C02`）全部合拢齐备（旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、既有 `R01`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账均严格零改动）：

| 短代号 | 新建文件路径 | 行数 | 字节数 | 承接来源与核心要点 |
| :---: | :--- | ---: | ---: | :--- |
| **`R10`** | [`docs/design/specs/reference/10_stack_dynamic_alloc.md`](../../design/specs/reference/10_stack_dynamic_alloc.md) | 110 | 11,830 | 承接 `next/07` §1–§6（剥离 `§0` 与历史关闭记录附录，将 `§0` 核心原则浓缩入卷首）：§1 定位与 `process_request` 零债正例；§2 `new stack [n]T { fill: v }` → `mut []T` 契约，**落实 `G-55` 修正**（第 4 条更正为“结果 `mut []T` 定长，需要变长用堆上 `Vec<T>` 或 Arena 切片 `arena []T` / `arena(mut) []T`（`[R11 §6.6](./11_arena_domain.md)`）”），完整保留 `n: isize`、`Origin={LocalFrame}`、`BAD_LENGTH` / `OUT_OF_MEMORY`、`TrivialCopy ∧ ¬IsView`、`E0309` / `E0310` / `W0303` / `E0221`、分组括号透明与 `mut []T` 变异纪律；§3 帧级 save/restore 织入与可扩容帧栈（保留 L2“目标值（待实测）”，`§3.1` 第 4 条标明随 `v0.4` `C01` 生效，`§3.2` 精简为正面结论）；§4 循环迭代级折叠；§5 `Origin={LocalFrame}` 覆盖论证与跨 `.await` 直接规则（去除旧 `E0209` 对比语）；§6 线程亲和 |
| **`R11`** | [`docs/design/specs/reference/11_arena_domain.md`](../../design/specs/reference/11_arena_domain.md) | 521 | 52,568 | 承接 `next/04` §1–§7、§8.1、§9（彻底剥离 `§0`、已废止 `§8.2` 容器冻结与 `§8.3` 废止注记、以及历史附录 A–D）：§1 域定义、分配 API 与 16B / 24B 物理表示；§2 域销毁与延迟释放语义（无原地重置 API）；§3 `BumpArena`、首块头部四表侧表（`active_muts` / `active_reads` / `active_slice_reads` / `active_slice_muts`）与全局分段 `ArenaTable`（`BAD_LENGTH` / `OUT_OF_MEMORY`、保留 L2“目标值（待实测）”）；§4 双轨借用纪律（默认轨 `get` / `get_mut` / `get_opt` / `set` 返回 `ArenaError`、`@safe` 放行 `E0329` 与 `ARENA_STALE_ACCESS`、链式调用、判空 `== null`、单字段读与 `active_slice_muts` 反向求交、`KR` 隐式守卫与 `BORROW_COUNT_OVERFLOW`、后端消除纯优化边界、`from` 边界、封闭局部必死域 `E0322`）；§5 自引用 Document 模式与零债正反例；§6 引用规则、`ArenaStorable`（`E0327` / `E0515`）、`arena str`、`arena []T` / `arena(mut) []T`（含一等 `mut []T`、`for` 迭代、`W0306` 与 9 块零债正反例）；§7 线程亲和 `!Send`、与托管堆完全解耦（**正面陈述“域销毁不运行任何用户代码，不触碰托管堆析构与 `in_finalizer`”**）及防线汇总表；零品牌残语与零删除线 |
| **`R12`** | [`docs/design/specs/reference/12_handle_and_runtime_borrow.md`](../../design/specs/reference/12_handle_and_runtime_borrow.md) | 486 | 51,801 | 承接 `next/05` §1–§9（剥离 `§0`、附录 A/B）：§1 主柄 `handle(own) T` 与弱柄 `handle T`、C15 规范化、`== null` 判空、`.weak()`、`handle(own)? T`、`E0339` / `E0304` / `E0301` / `E0308` / `E0516`（同步对齐 `gc(weak) T` C15 `Eq` 口径至 `R13 §5.1` / `R03 §1.2` / `R17`）；§2 每域统一句柄表与 `type_id` 唯一性、`Live` / `Deferred` / `Destroying` / `Drained`、`get` / `get_mut` 与 `HandleError`、双窗口互补、`gc ↔ handle(own)` `W0308`；§3 读写借用锁、主柄位置锁 `A15` 与失败语义；§4 `borrow T` / `borrow(mut) T` 守卫（`E0211` / `E0106` / 链式调用 / `*g` / 全出口解锁）；§5 `rcheck` 显式声明制（限清单对象下标与字段路径、禁 `borrow(mut)` `E0326`、禁逃逸 `E0227`）、`@safe` 逃逸告警 `W0201`、`TreeOnly` `E0335` 与全部 12 块零债正反例（含 1 块 `skip=m6`）；§6 健全性五条件、计数三通道、`!Send` 线程规则与 **L2 性能目标（完整保留“目标值（待实测）”）** |
| **`R13`** | [`docs/design/specs/reference/13_gc_and_managed_heap.md`](../../design/specs/reference/13_gc_and_managed_heap.md) | 590 | 63,937 | 按 `SC0-Q3 = A` 承接 `next/03` 同步单线程主体（剥离 `§0`、`§8.2`、`§10`、附录 A–D 与历史脚注，将 `§0.1` 五项原则浓缩入卷首）：§1 统一 8B 裸指针与传参 ABI；§2 `JnGcHeader`、`rc` 不变式（`A16` + `REFCOUNT_OVERFLOW` + `v0.2` 全织入 `KA` / `KB`）、§2.3 L0 分配器契约边界指回 [`runtime/04`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md)、§2.4 `JnGcHeapDomain` / `!Send` / `E0704`；§3 精确根枚举（影子帧 `JnGcShadowFrame` 7 条、5 类有效复合根去 `BumpArena` 删除线且保持句柄表为第 5 类、§3.3 简明接口锚点指回 [`C01 §1.6`](../../design/specs/candidate/01_concurrency_and_fiber.md)、§3.4 根种子化）；§4 立即析构（含钩子故障 4 步 `FAULT_DURING_TEARDOWN`）、尸体状态 `DEAD` 与 `pending_free`；§5 `gc(weak) T` 按需侧表（`T: Boxable`、内建 `null`、`E0353`、C15 `Eq`、`DomNode` 零债正例）；§6 Mark-Sweep 两遍清扫（逐对象原生 teardown 提交 `DEAD`）与 **L2 目标值表（完整保留“目标值（待实测）”）**；§7 `trace_fn` / `detach_fn` 7 条合成法则；§8 `E0215` 禁创视图、槽位索引 `for` 脱糖、首版不放宽、`KA` / `KB` 访问独占（已删栈 `dyn` 闭合口径）；§9 终结规则 8 条（`MayContainStrongGc` / `TreeOnly` `E0213`）；§10 **域结束协议 7 步序与三层续点（`A13`）零漏条**；§11 `gc_policy` 三档矩阵、`E0520`、$G_S$ Tarjan SCC `W0308`、`GC_CYCLE_LEAK_DETECTED` 与 `A10` 受控例外；§12 编译期与运行时协同总结 |

### 逐节 1:1 覆盖防漏勾单

- [x] `next/07`（`§1`–`§6`）→ `R10 §1`–`§6`（`§0` 浓缩入卷首、剥离历史附录；落实 `G-55` 修正于 `§2` 第 4 条；保留 `process_request` 零债正例与 L2“目标值（待实测）”）
- [x] `next/04`（`§1`–`§7`、`§8.1`、`§9`）→ `R11 §1`–`§7`（剥离 `§0`、废止的 `§8.2` / `§8.3` 与附录 A–D；`§7.2` 仅正面陈述“域销毁不运行任何用户代码，不触碰托管堆析构与 `in_finalizer`”；保留全部 9 块零债 `jenny` / `expect=` 代码块、零品牌残语与零删除线）
- [x] `next/05`（`§1`–`§9`）→ `R12 §1`–`§6`（剥离 `§0`、附录 A/B；完整保留 `P-20`、`G-49`–`G-51`、`A15`、C15、主柄位置锁、`rcheck`、`W0201`、`TreeOnly`、`§6.4` L2“目标值（待实测）”及全部 12 块零债 `jenny` / `expect=` / `skip=m6` 代码块）
- [x] `next/03`（`§1`–`§2.2`、`§2.3` L0 契约、`§2.4`、`§3.1`–`§3.2`、`§3.3` 锚点、`§3.4`、`§4`–`§7`、`§8.1`/`§8.3`–`§8.6`、`§9`、`§11`–`§13`）→ `R13 §1`–`§12`（剥离 `§0`、`§8.2`、`§10`、附录 A–D 与历史脚注；`§3.3` 锚定 `C01 §1.6`、`§2.3` 锚定 `runtime/04`；域结束 7 步序与三层续点、`gc_policy`、L2“目标值（待实测）”及 `DomNode` 零债正例全部齐全）
- [x] 卫生红线：`R10`–`R13` 合计 1,707 行 / 180,136 字节，0 删除线、0 处 `archive/` 链接、0 处旧卷号引用、0 处退役码、0 处品牌残语、0 处日期戳与补丁标签；未触及任何旧规范卷、既有 `R01`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。

---

## 2. 提交

- `7e7db795`：`[agy-code] docs(spec): Spec-Clean-3 净版誊写——新建第三篇正式章（R10–R13）、落实 G-55 修正与 17 章零债收拢，4 章零债 D1/D3/D3f/D4/D5 全 0、regress 46/46`（新建 `R10`–`R13` 共 4 份正式章，1,707 行 / 180,136 字节）

---

## 3. 验证（全部为实测结果）

1. **本单 4 章零债机检（全部连信息级 `D4` 均为 `0`）**：
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/10_stack_dynamic_alloc.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/11_arena_domain.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/12_handle_and_runtime_borrow.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/13_gc_and_managed_heap.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）。
2. **全部 17 份正式章（`R01`–`R17`）全量收拢复核**：
   - `R01`–`R16`（16 / 16 章）批量运行 `node tools/spec_audit.ts --check-file <章> --zero-debt` 退出码全部为 `0`（每章均 `D1=0, D2=0, D3=0, D3f=0, D5=0`）；
   - `R17`（`17_builtins_registry.md`）按同批 `Spec-Clean-4` 已拍板决策 [`Q1 = A`](../../orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md) 以 `--check-file --json` 复核：`D2=0, D3=0, D3f=0, D5=0`、标记外散文 `D1=0`（全部 `805` 条 `D1` 位于 4 对 `<!-- BUILTIN_*_START/END -->` 自动回填表格内，源于尚未切流的 `library/builtin/*.jni`，留第 4 单按 `SC0-Q7 = A` 统一刷新）。
3. **跨章节号存在性 & 诊断码 / `@属性` 补盲扫检**：
   - 跨章与章内 `§` 节号存在性只读扫描：`R10`–`R13` 共 `389` 处引用 **0 失效**；全套 `R01`–`R17` 共 `1,492` 处跨章引用 **0 失效**；
   - `scanSpecDocs` 扫检 `R10`–`R13`（对照新 `R15` 与旧 `next/08`）及全部 18 份新规范（对照 `R15`）：均为 `0` 未登记码、`0` 错全名；
   - `scanSpecAttributes` 扫检 `R10`–`R13`（对照新 `R16` 与旧 `next/09`）及全部 18 份新规范（对照 `R16`）：均为 `0` 未登记 `@属性`。
4. **文档链接、实施期回归与预检**：
   - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 `228` 个文件 `0` 失效链接，本单 4 份新章 `0` 失效链接）；
   - `cd compiler && node tools/regress.ts`：退出码 `0`，**`46 / 46` 项全部通过**（总耗时 `441.1` 秒；`E1`–`E3`、`E15`、`E26` 零漂移）；
   - `cd compiler && node tools/regress.ts --catalog`：退出码 `0`，出处 `314` 个 ID 与清单 `314` 个 ID 一致；
   - `node tools/preflight.ts --task T-20261205-spec-clean-3-domains --base develop`：待本日志与交接单汇总提交后在干净提交态复跑确认退出码 `0`。

---

## 4. 没做 / 交接

- 按交接单范围，本单不修改旧规范卷（`core/`、`surface/`、`next/`、`specs/README.md`）、`archive/`、既有 `R01`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。
- 第 3 批 4 单至此全部完稿（17 正式章 `R01`–`R17` + 2 候选卷 `C01`–`C02` 齐备），待本单独立验收合入后，即可推进前置小工具单（`preflight.ts` 第 7 项放行台账纯路径改写）与第 4 单 `Spec-Clean-Cutover`（切流四套 `*-sync` / `spec_audit.ts`、`library/builtin/*.jni` `spec` 元数据刷新、全仓链接分流与 `git rm` 旧目录，统一关闭 `G-05` 与 `G-55`）。

---

## 需留意事项（告知）

1. **`R12 §1.2` 第 8 条与 `§1.3` 表同步对齐 `gc(weak) T` C15 `Eq` 现行口径**：源卷 `next/05`（2026-11-12 `P-20` 合入）L108 / L118 仍保留滞后旧句“`gc(weak) T` 不开放 `Eq`”，而后续 2026-11-27 拍板落地的 `next/03 §5.1`（现 `R13 §5.1`）、`R03 §1.2`（L98–105）与 `R17`（`domains.jni` L101/L706）均已明确 `gc(weak) T` 实现内建 C15 规范化 `Eq`（禁 `Hash` / `Ord`）。净版 `R12 §1.2` 第 8 条与 `§1.3` 对照表已按已拍板并落地的现行口径同步刷新，消除跨章过时表述。
2. **`R13 §3.2` 五类复合根编号与跨章引用对齐**：剥离已废止的 `BumpArena` 删除线条目后，将五类有效复合根顺排为 1–5 并将“句柄表”保持在第 5 类（与已合入的 `R06 §3.2` L123、`R07 §8` 第 10 行及 `R12 §2.2.1` / `§5.3` 中“第 5 类复合根”引用保持 100% 一致，同时文末显式注明 `BumpArena` 与托管堆完全解耦、不是复合根宿主）。
3. **全套 17 章收拢时的 `R17` 既有并存期边界（`Q1 = A`）**：全套 `R01`–`R16` 全部 16 章均以 `--check-file --zero-debt` 退出码 `0` 通过；唯 `R17` 按同批 `Spec-Clean-4` 已拍板决策 [`Q1 = A`](../../orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md) 保留由未改动的 `library/builtin/*.jni` 生成的 805 处标记内旧卷 `spec` 字符串（标记外 `D1=0`、`D2=D3=D3f=D5=0`），待第 4 单 `Spec-Clean-Cutover` 按 `SC0-Q7 = A` 刷新 `.jni` 后实现 17/17 全仓 `ZERO_DEBT_VOLUMES` 归零。

---

## 流程摩擦

1. **交接单 §4.1 全 17 章 `--zero-debt` 口径未豁免已拍板 `Q1 = A` 的 `R17`**：交接单 §4.1 要求对全部 17 份正式章（`R01`–`R17`）批量跑 `--check-file --zero-debt` 绿灯，但同批第 1 单用户拍板决策 `Q1 = A` 已明确 `R17` 标记内 805 条旧卷引用留待第 4 单切流刷新、并存期单文件模式必报 `D1`；本单对 `R01`–`R16` 逐章运行 `--check-file --zero-debt` 全部 `0` 退出，对 `R17` 沿用 `Q1 = A` 口径以 `--check-file --json` 复核确认 `D2=D3=D3f=D5=0` 且标记外 `D1=0`。
2. **交接单 §4.3 与实际编排本地合入基线存在 `--base` 差异**：交接单 §4.3 写明 `--base origin/develop`，而本批前序单均按编排授权合入本地 `develop`（`1899a697`）未推送远端（`origin/develop` 仍在 `20575544`）；本单按提示词口径使用 `--base develop` 运行 `preflight.ts` 验证本单净差异。
