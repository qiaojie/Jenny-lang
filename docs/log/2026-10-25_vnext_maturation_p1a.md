# 开发日志：vNext 成熟化 · 阶段 1——1B 核查、1A Send / Sync 补全、错误载荷限定平凡值（2026-10-25）

> 计划：[`../plan/vnext_domain_maturation_plan.md`](../plan/archive/vnext_domain_maturation_plan.md) 阶段 1；提案：[Send / Sync 补全](../plan/archive/send_sync_completion_proposal.md)、[错误载荷限定平凡值](../plan/archive/error_payload_plain_value_proposal.md)；核查：[05 号](../design/specs/tests/05_structural_induction_coverage.md)；台账：[`defect_ledger.md`](../design/specs/tests/defect_ledger.md)。

## 1. 过程

1. **1B 结构归纳全类型核查**（`2a43515`）：共 15 项发现，其中新增 9 项。确认两个 🔴 的根因相同，都是“正向枚举 + 默认落入最宽一路”。
2. **1A 提案**（`024f286`）。用户追问：
   - “`Send` 是拷贝语义吗？”提案因此补了“`Send` 是许可、交出方式由 `own` 决定”，用户要求写进规范；
   - “`AnyError` 跨线程的使用场景是什么？”查证主场景是并行子任务把错误交回父任务，由此发现 SI-15：`fiber.scope` 的子任务没有错误通道，与 `join_all` 规则矛盾。
3. **用户提出错误载荷只允许 `TrivialCopy`**。另立提案并做两处细化：
   - 条件写成 `TrivialCopy ∧ Send`，以排除 `handle` / `gc(weak)` / `raw`；
   - `parent` 链保留为唯一例外。

   这份提案消解了 1A 的 Q2。
4. 两份提案按建议拍板后同批落地（`2102538`）。

## 2. 落地内容

| 卷 | 修改 |
| :--- | :--- |
| next/02 | §5.1 整节换成封闭判定：判定原则 4 条、判定表 14 行、静态执行点、`ContainsManaged` 退役；§5.2 `static` 分流；§1.5 第 3、4 条改为载荷随值传递、跨域错误由类型规则保证；§2.1 同域不变式 |
| next/00 | §1.7 说明与组合矩阵 `shared` 列；§5 `own` 消费型绑定示例；§6.1 `copy` 捕获行注 `E0225` |
| next/01 | §1 内建标记特征 `Send` / `Sync` |
| next/03 | §7 错误载荷两段改为“错误值不含托管引用”；附录 B 第 12 条作废、第 14 条收窄；孤立脚注删除 |
| next/04 / 05 / 06 | `!Send` 条文引用判定表；next/05 句柄“可入错误载荷”改为不可；next/06 §B.4 默认判定拍板，豁免机制仍 🔬 |
| core/00 | §4.1 错误载荷行；§7.1 改写；附录 B 第 2、7 条关闭 |
| core/01 | §3.2 `0b01` RC 原子增减前提 |
| core/02 | §1 视图与四特征正交；§4.6 `copy` 捕获违规码；`own` 消费型绑定示例 |
| core/03 | §1.1 栈胖指针 `dyn` 归入视图 |
| core/04 | §2.2–§2.4 载荷限定、按值装入解包、错误值特征归属（无 `parent` 变体为 `TrivialCopy`，含 `parent` 变体与 `AnyError` 为 `UniqueMove`）、I2 删除；§6 语料改写；附录 B Tier-2 衔接 |
| next/08 | `E0217` 改名 `E0217_PAYLOAD_NOT_PLAIN` 并扩义，旧名登记退役；新登记 `E0225_COPY_CAPTURE_NOT_COPYABLE`（78 码） |

## 3. 摩擦点

- **台账备注险些写成“规范已有”的断言**：SI-9 的销项备注写了“错误值特征归属为 `UniqueMove` / 按位值”，核对后发现 core/04 里没有这句。提案 §2 第 3 条已拍板这一点，于是补写进 core/04 §2.3，再改台账。教训：台账的证据列只写能在规范中找到的位置。
- **next/03 孤立脚注**：删掉错误载荷段后，`[^errorsyntax]` 失去引用，一并删除。
- **诊断测试的硬编码计数**：注册表改动后要同时更新 `tests/diagnostics` 中两处计数（码数、别名数）。

## 4. 验收

8 套件全绿（diagnostics 13 项，计数更新为 78 码 / 6 别名）；`grammar-check` / `diag-check` 通过；seed_10 20/20；审计 D1 8 / D2 0 / D3 37 / D4 72（−2）/ D5 178（−2）；本批改动文件的相对链接全部有效。

## 5. 新登记

- **SI-15**（🟠，阶段 3）：并行子任务没有错误通道；`SyncContext.spawn_parallel` 的子任务错误去向未定义。
- **ET-1**（阶段 3）：`ErrorTrace` 的实现与语义（用户提出）。约束是错误值保持 16B 平凡值、轨迹不进错误值，与 SI-15 同批设计。

## 6. 下一步

1C 文法缺口提案、1D 所有权细则提案。
