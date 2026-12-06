# 任务日志：T-20261205-spec-clean-2-memory

- **任务**：`Spec-Clean-2`——第二篇所有权与内存模型正式章（`R06`–`R09`）净版誊写与 2 处 `G-05` 混写块拆清
- **执行方**：`agy-code`（实施线，编码）
- **状态**：🔎 自检通过，待独立验收
- **工作分支**：`orch/T-20261205-spec-clean-2-memory`（对照基准：`develop` @ `b59ddab0`）
- **权威方案与双向链接**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7` 全选 A）↔ 本任务日志 ↔ [`docs/handoff/T-20261205-spec-clean-2-memory.md`](../../handoff/T-20261205-spec-clean-2-memory.md)
- **台账**：无需更新台账（本单拆清原 `core/02:430` 与 `core/03:247` 两处 `G-05` 混写块并推进 `G-05`，按交接单口径不改台账文件，留第 4 单 `Spec-Clean-Cutover` 统一关闭；首轮验收核查暴露的两处基线既有矛盾已由验收线登记为 [`G-56`](../../ledger/spec_gap_ledger.md) 与 [`G-57`](../../ledger/spec_gap_ledger.md)，详见文末“需留意事项（告知）”）

```json impact-predict
{"expected_new_reject":[],"expected_new_accept":[],"expected_other_change":[]}
```

---

## 1. 做了什么

严格按照 [`spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.2、§3.4、§3.5、§3.7、§3.13（`§5`、`§7.2` 同步现行节选）、§4 体例卡与 §7 拍板结论，在 `docs/design/specs/reference/` 新建第二篇全部 4 份正式章（旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、已落地的 `R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账严格零改动）：

| 短代号 | 新建文件路径 | 行数 | 字节数 | 承接来源与核心要点 |
| :---: | :--- | ---: | ---: | :--- |
| **`R06`** | [`docs/design/specs/reference/06_memory_model_and_axioms.md`](../../design/specs/reference/06_memory_model_and_axioms.md) | 766 | 102,763 | 承接 `core/00` §1–§8、§9.3（核心仲裁原则与重绘为 `R06`–`R13` 新章依赖图）、§10（基本概念、根公理 $\Omega_1$–$\Omega_4$、元规则 $\Omega_{\text{preserve}}$ / $\Omega_{\text{strat}}$、逻辑一致性策略、象限表）、§11（工作公理 `A1`–`A16` 零重编，保留 `A10` `rc_only` Release 受控例外明文与依赖表）、§12（三张规则归属总表更新为新短代号）与原 `附录 D`（更名 `R06 附录 A`，`A.0`–`A.6` 联合接口表零漏行并清除旧 `memory/draft/` 过程引用）；按 `SC0-Q2 = A` 在 `§6` 合并 `core/00 §7.1` 与从 `next/02 §5.1`/`§5.2`/`§7.2` 提炼的现行 `Send`/`Sync` 封闭判定表、全局 `static` `E0704`（返工严格还原 `next/02 §5.2` 原义，删去“与编译期常量静态”并恢复“普通标量常量请改用 `const`”；`§6.1` 泛型约束段恢复源卷不点码写法）与 `ThreadLocal<T>` `E0713`，将 `core/00 §7.2` 精简为指向 [`C01 §8`](../../design/specs/candidate/01_concurrency_and_fiber.md) 的接口概述；剥离 `core/00 §9.1`–`§9.2`、`附录 A`、`附录 B`（零删除线、零 `D5`、已裁撤冻结 `Vec` 与退役 `W0204` 不回流） |
| **`R07`** | [`docs/design/specs/reference/07_storage_classes.md`](../../design/specs/reference/07_storage_classes.md) | 346 | 76,174 | 承接 `core/05` 全卷 §1–§12（17 行卡片模板 + 9 类存储卡片 + `ThreadLocal` / `FiberLocal` 2 类槽卡片 + F-4 白盒写原语封闭清单、消除规则 `E-1`–`E-3` 与白盒足迹登记）；严守 17 行卡片行序零变动与 `§7` 托管堆卡片第 6 行（`KA` 保活） / 第 7 行（`KB` 访问登记）不写反；`§3`（异步帧）、`§10`（外来内存）、`§11`（`FiberLocal`）保留完整卡片并明示对接 `C01`/`C02` 版本边界；`§6` Arena 卡片同步对齐已落地 `P-38` Q13 的四表侧表（含 `active_slice_muts`）与 `arena(mut) []T.get_mut()?` 返回一等 `mut []T` 口径；全部跨卷引用更新为新短代号 |
| **`R08`** | [`docs/design/specs/reference/08_ownership_and_borrowing.md`](../../design/specs/reference/08_ownership_and_borrowing.md) | 836 | 76,030 | 承接 `core/02` §1–§5（类型特征四分法含 `G-32`、参数三态含 `§2.2.1 new`、`§2.3.1 *e`、`W0305`、`E0216` 唯一例外接收者矩阵与 `P-38` `mut []T`/`mut dyn`、σ 五态与不可达代码不进状态机、LIFO 两阶段析构、`E0214` 三类位置、`drop x` 与析构钩子 10 条、`PlaceCall` 含 `G-39`/`G-50`、`§4` 借用绑定演算含 `P-29` 解构、主柄位置锁与 `§4.7` 借用区间表单一出处）；扶正全部括号/脚注边界规则，保留 `core/02 附录 A` 中的有效回撤判据后剥离 `附录 A`/`B`；补桩正式化 `§4.5` 消费式遍历正例并彻底拆清原 `core/02:430` `G-05` 混写块为 2 个完整 `jenny` 正例块 + 16 个逐码 `jenny expect=CODE` 反例块（`D3=D3f=0`） |
| **`R09`** | [`docs/design/specs/reference/09_views_and_origin.md`](../../design/specs/reference/09_views_and_origin.md) | 455 | 46,379 | 承接 `core/03` §1–§5（`IsView`/`IsExclusiveView`、`FrameBorrows`、`Origin(e)` 归纳方程与路径规则、五条静态封锁公理拆为 `§3.1`–`§3.6` 消除 `3.3a` 补丁号、两层视图流摘要 `FlowImpl`/`FlowContract` 与调用方应用独立为 `§4.1`–`§4.2`、与 `R08` 边界于 `§5.1`）；将原卷两个 `## 附录 B` 合并为唯一 `R09 附录 A`（以修订版 `B′.1`–`B′.3` 为主体，于 `A.3` 保留旧 `B.4` 未被覆盖的 `from` 第二动机及三条非信任校验原则与脱钩界线），剥离 `附录 A`；彻底拆清原 `core/03:247` `G-05` 混写块为 1 个完整 `jenny` 正例块 + 8 个逐码 `jenny expect=CODE` 反例块（返工将 `§5.2.7` 替换为不经窄化的非空洞路径冻结反例，撤回变异验证 0 诊断，`D3=D3f=0`） |

### 逐节 1:1 覆盖防漏勾单

- [x] `core/00 §1` + `§9.3` → `R06 §1.1`–`§1.2`；`§2` → `R06 §2`；`§3` → `R06 §3`；`§4` → `R06 §4`；`§5` + `§6` → `R06 §5.1`–`§5.2`；`§7` + `next/02 §5.1`/`§5.2`/`§7.2` 现行条款 → `R06 §6.1`–`§6.3`；`§8` → `R06 §7`；`§10` → `R06 §8`；`§11`（`A1`–`A16` 零重编、含 `A10` `rc_only` Release 例外）→ `R06 §9`；`§12` → `R06 §10`；`附录 D` → `R06 附录 A`（`A.0`–`A.6` 零漏行）；剥离 `§9.1`–`§9.2`、`附录 A`、`附录 B`
- [x] `core/05 §1`–`§12`（17 行模板 + 9 类存储卡片 + `ThreadLocal` / `FiberLocal` 槽卡片 + F-4 白盒写原语）→ `R07 §1`–`§12`（行序 1–17 零变动，`§7` 第 6 行 `KA` / 第 7 行 `KB` 严格不写反）
- [x] `core/02 §1`–`§5` → `R08 §1`–`§5`（`§4.5` 正式化，`§5` 拆清 `core/02:430` 为 18 个独立机检 `jenny`/`expect=` 块，保留有效回撤判据后剥离 `附录 A`/`B`）
- [x] `core/03 §1`–`§5` & 双 `附录 B` → `R09 §1`–`§5` & `附录 A`（`§3.1`–`§3.6` 消 `3.3a`，`§4.1`–`§4.2` 独立摘要节，`§5.2` 拆清 `core/03:247` 为 9 个独立机检 `jenny`/`expect=` 块，`附录 A` 合并双 `附录 B` 并保留 `from` 第二动机非信任原则，剥离 `附录 A`）
- [x] 卫生红线：4 份文档 0 删除线、0 处 `✅`/`❌` 代码混写块、0 处回链 `archive/` 或 `memory/draft/`、0 处旧卷名引用、0 处指向未落盘 `./01`–`05` / `./10`–`13` 的相对链接；未触及任何旧规范卷、`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。

---

## 2. 提交

- `abae72aa`：`[agy-code] docs(spec): Spec-Clean-2 净版誊写——新建第二篇正式章（R06–R09）与拆清 2 处 G-05 混写块，4 章零债 D1/D3/D3f/D4/D5 全 0、regress 46/46`（首轮新建 4 份正式章，2,406 行 / 301,527 字节）
- `b0d6233c`：`[agy-code] docs(tasks): T-20261205-spec-clean-2-memory 任务日志与交接单汇总（规范提交 abae72aa，4 章零债全 0，regress 46/46）`
- `e916e42b`：`[agy-code] docs(spec): Spec-Clean-2 返工修正——还原 R06 §6.1/§6.2 原义、替换 R09 §5.2.7 非空洞路径冻结反例，4 章零债全 0`（返工局部文字修正，根本解决；修正后 4 份正式章合计 2,403 行 / 301,346 字节）

---

## 3. 验证（全部为实测结果）

1. **单章零债机检（4 章全过，连信息级 `D4` 均为 `0`）**：
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/06_memory_model_and_axioms.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/07_storage_classes.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/08_ownership_and_borrowing.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；2 正例 + 16 独立 `expect=` 反例全过）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/09_views_and_origin.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；1 正例 + 8 独立 `expect=` 反例全过）。
2. **诊断码与 `@属性` 补盲扫检**：
   - `scanSpecDocs` 扫检 `R06`–`R09`（分别对照新 `R15` 与旧 `next/08`）：`0` 未登记码、`0` 错全名；
   - `scanSpecAttributes` 扫检 `R06`–`R09`（分别对照新 `R16` 与旧 `next/09`）：`0` 未登记 `@属性`。
3. **结构红线自动化核对**：
   - `R06` 公理顺序：`A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A16, A12, A13, A14, A15`（零重编）；`R06 附录 A`：`A.0`–`A.6` 全部 7 节齐全；
   - `R07` 卡片行数：模板及 §2–§8、§11 均 17 行、§9（含 §9.1）34 行、§10 外来内存 4 行（1 / 2–15 / 16 / 17），`§7` 第 6 行 = `KA`（保活）、第 7 行 = `KB`（访问登记）顺序准确。
4. **文档链接与实施期回归（返工提交 `e916e42b` 后重跑实测）**：
   - `R06`–`R09` 单章零债机检（返工后重跑）：4 / 4 退出码 `0`（均 `D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
   - `R09 §5.2.7` 非空洞路径冻结反例撤回变异实测：原代码报 `E0202_VIEW_INVALIDATION: 位置 holder.ptr 被绑定 sv 冻结，冻结期禁 赋值`；删去 `sv` 行与使用后实得 `[]`（0 诊断）；
   - `scanSpecDocs` / `scanSpecAttributes` 补盲扫检（对照新 `R15`/`R16` 与旧 `next/08`/`next/09`）：均为 `0` 未登记码、`0` 错全名、`0` 未登记 `@属性`；
   - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 个文件 `0` 失效链接，本单 4 份新章 `0` 失效链接）；
   - `cd compiler && node tools/regress.ts`：退出码 `0`，**`46 / 46` 项通过**（总耗时 470.8 秒；`E1`–`E3`、`E15`、`E26` 均 0 漂移）；
   - `cd compiler && node tools/regress.ts --catalog`：退出码 `0`，出处 `314` 个 ID 与清单 `314` 个 ID 一致；
   - `node tools/preflight.ts --task T-20261205-spec-clean-2-memory --base develop`：首轮退出码 `0`（`impact_scan` 8,112 可比文件 0 预测外变化）；返工日志与交接单汇总提交后在干净提交态复跑确认退出码 `0`。

---

## 4. 没做 / 交接

- 按交接单范围，本单不新建 `R01`–`R05`、`R10`–`R13`（分属同批后续单 `Spec-Clean-1` / `Spec-Clean-3`），不修改旧规范卷、`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。
- 本单已完成 `G-05` 中 2 处正式章混写块（`core/02:430`、`core/03:247`）的净版拆分，剩余 1 处（`core/04:348`）由 `Spec-Clean-1` 拆清，第 4 单 `Spec-Clean-Cutover` 统一将 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` 并关闭 `G-05`。

---

## 需留意事项（告知）

1. **`R07 §6` Arena 卡片与现行 `P-38` Q13 口径对齐**：源卷 `core/05 §6` 第 6/7/8/15/17 行滞后于 2026-12-04 已验收合入的 `P-38` Q13（仍保留旧“整段可写切片禁 `mut` 交出报 `E0325`”措辞，而 `core/00 §1`、`core/02 §3.5`、`next/04 §4.1`/`§6.6`/`§9` 与 `R15` `E0325` 行均已更新为 `arena(mut) []T.get_mut()?` 整段登记 `active_slice_muts` 并返回一等 `mut []T`、原整段 `E0325` 禁令退役）。净版 `R07 §6` 已按已拍板并落地的现行规范同步写入四表侧表与一等 `mut []T` 口径，确保 `R06`、`R07`、`R08`、`R09` 与后续 `R11` 一致。
2. **基线既有规范矛盾（验收线已登记 [`G-56`](../../ledger/spec_gap_ledger.md) 与 [`G-57`](../../ledger/spec_gap_ledger.md)）**：
   - **[`G-56`](../../ledger/spec_gap_ledger.md)（跨卷冲突：全局 `static` 能否放常量）**：`core/00`（§1、§4.1、§7.1）与 `core/05`（§5、§9）写“全局 `static` 限常量或 `shared(mode) T`”，与 `next/02 §5.2`（仅允许 `shared(mode) T` / `FiberLocal<T>` / `ThreadLocal<T>`，“普通标量常量请改用 `const`”）及现行编译器（`static LIMIT: i64 = 10` 报 `E0704`）矛盾。返工已将 `R06 §6.2` 严格还原为 `next/02 §5.2` 原义（同步基线仅允许 `ThreadLocal<T>`，并发下另允许 `shared(mode) T` / `FiberLocal<T>`，恢复“普通标量常量请改用 `const`”）；`R06 §1`/`§4.1`、`R07 §9` 中照承源卷的“常量”措辞本轮保持不动，待 `G-56` 裁定后统一处理；
   - **[`G-57`](../../ledger/spec_gap_ledger.md)（规范与编译器不一致：`heap? T ?? default` 空位特例）**：`core/01 §6` 第 4 条与 `core/02 §5`（L491）规定 `p_opt ?? make_node()` 让 `heap? T` 置 `null` 后仍 `Alive`，而编译器裸位置报 `E0211`、写 `(own p_opt) ?? ...` 则整体 `Moved`（当前仅 `is some(own n)` 实现了空位特例）。该条文本体归 `Spec-Clean-1`（`R02 §6`）与后续裁定一并处理。
3. **`R08 §5` 拆清 `core/02:430` 混写块时的 5 处源示例改写披露**：
   - `val n2: heap Node = p_opt ?? make_node()`（源 L491）→ 改写为 `p_opt.take() ?? make_node(6)`（规避基线既有矛盾 [`G-57`](../../ledger/spec_gap_ledger.md)）；
   - `val q: String = s_opt ?? ""; use(s_opt)`（源 L487 反例 9，断言 `E0201`）→ 改写为无空位 `enum OptBox { Some(heap Boxed), None }` 经 `if opt is OptBox.Some(own inner)` 消费解包后继续读取宿主触发 `E0201`（源示例中 `String` 属 `SharedValue`，按现行规则走 retain 不报 `E0201`）；
   - `val s: String = vs.get(i)`（源 L507）→ 改写为 `val copied: String = vs[0]`（`Vec.get` 现行签名为 `T ! BoundsError`，直接赋 `String` 报 `E0345`）；
   - 窄化区内 `p_opt = null`（源 L495 反例 10，断言 `E0202`）→ 改写为 `p_opt = new heap Node { value: 2 }`（窄化区内 `p_opt` 类型已为非空 `heap Node`，赋 `null` 会叠报 `E0345`，改赋非空节点可精准单测窄化锁 `E0202`）；
   - `Packet.Data(val payload)`（源 L433/L438）→ 去掉模式内冗余 `val` 写为 `Packet.Data(payload)`。
4. **`R07` 第 15 行诊断码增补与其余有依据措辞补齐披露**：
   - `R07` 各卡片第 15 行（诊断与故障）对照 `R15` 注册表补齐了源卷遗漏但正文已引用的诊断码：`E0226`（§4、§7）、`E0335`（§7）、`W0201` / `E0327`（§8）、`E0211`（§9）、`E0714`（§11，替换源卷“码待定”）；
   - 其余同步补齐：`R06 §6.1` 判定表第 1 行补 `hash_cache` relaxed 原子前提（出自 `core/01 §3.2`）、第 2 行补 `mut []T`（`P-38`）、泛型约束段已于返工还原源卷“违反报在实例化点”不点码写法；`R08 §1` 补 `<T: ArenaStorable>`；`R08 §4.3` 第 2 条空位特例并列 `heap? T` 与 `handle(own)? T`（与 `core/01 §6` 及同节同构说明一致）。
5. **并存期未落盘章引用形式**：按交接单要求，本单对尚未落盘的 `R01`–`R05`、`R10`–`R13` 均书写纯短代号文本（如 `` `R02 §6` ``、`` `R11 §4` ``），未写入尚不存在的相对 Markdown 文件路径；待第 4 单全量 17 章齐备后视需统一核对链接形式。

---

## 流程摩擦

1. **交接单 §4.3 与实际编排基线存在 `--base` 差异**：交接单 §4.3 写明运行 `preflight.ts --base origin/develop`，而本批按编排授权将前序 `Spec-Clean-4` 合入本地 `develop`（`b59ddab0`）未推送远端（`origin/develop` 仍停留在 `20575544`），导致 `--base origin/develop` 会把第 1 单产物纳入本单差异；本单按提示词口径使用 `--base develop` 运行 `preflight.ts` 验证本单净差异。
