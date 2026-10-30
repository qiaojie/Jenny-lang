# M2 视图与借用 准出报告

日期：2026-10-28　范围：M2 / C3.0–C3.6（静态检查侧；后端拆出 M2b）
依据：[M2 计划](../plan/archive/m2_view_borrow_plan.md) §1 准出红线、§7 裁定；core/02、core/03
前置报告：[C3.1](./2026-10-28_c31_type_foundation_report.md)、[C3.2](./2026-10-28_c32_view_origin_report.md)、[C3.3](./2026-10-28_c33_freeze_reservation_report.md)

## 1. 准出红线核对

| # | 红线 | 结果 |
| :-: | :--- | :--- |
| 1 | 35 号语料 M2 / C3 与 M2 / K-1 条目实跑通过 | ✅ run 29/29；A4-P3 / A4-N4 为构建级用例，由 C3.5 构建测试与 m2_gate 承接验证（A2-P3 / A8-P2 归 M2b，A8-P1/N1 归 C4） |
| 2 | spec_corpus M2 里程碑 41 条 gap→run 并通过 | ✅ 40 条 run 全过；`W0202-N1` 构建级由 `flow_summary_tests` T3 与 m2_gate 差分承接 |
| 3 | seed_10 冒烟 | ✅ 20/20 退出码 0，M2 规则零新诊断命中 |
| 4 | 全量回归 | ✅ `regress.ts` 17/17（新增 E17 = m2_gate） |
| 5 | 未知类型跳过点位公开（Q4） | ✅ seed_10 `unknownSites` 合计 **17**（8 个文件，见 §5） |
| 6 | 独立复验 | ✅ 有条件通过 → C3.7 修复后通过（[复验报告](./2026-10-28_m2_independent_review.md) §4） |

## 2. 诊断码落地清单（14 码 + W0202）

| 码 | 规则面 | 正反例 |
| :--- | :--- | :--- |
| `E0106`（M2 情形） | 同调用双 mut 同根 / match payload mut / 预订冲突 | E0106-N2/N3/P2 + freeze_tests |
| `E0201`（M2 情形） | `own` 实参撞 `reservedMut` 预订 | E0201-N2 + freeze_tests |
| `E0202` | `FrozenByView` 动态扫描（`origin ∪ lockSrc` 令牌命中） | E0202 全 5 条 + A5 三例 |
| `E0203` | 堆 / 容器驻留、`mut` 去向混入、`Vec<视图>`、错误载荷 | E0203 全 5 条 + A6-N1 |
| `E0205` | 栈闭包逃逸（借捕获根入 Origin；fn 形参返回收紧） | E0205 全 3 条 + A6-N2 |
| `E0207` | 返回 / 去向非法源（`local` / `own` 形参 / `temp`） | E0207 全 5 条 + A4-N1/N2/N3 |
| `E0211`（M2 情形） | `own` 被 `for` 迭代 Vec 的元素 | E0211-N2 |
| `E0212` | 闭包体引用未列捕获外层绑定（captureGuard） | E0212-N1/P1 + flow_summary T8–T11 |
| `E0216` | `heap T` 实参传非 heap `T` 形参（隐式解引用） | E0216-N1/P1 + flow_summary T12–T14 |
| `E0219` | drop 钩子消费 / 覆写整体 `self` | E0219-N1/P1 + flow_summary T15/T16 |
| `E0220` | 用户直接调用 `.drop()` | E0220-N1/P1 + flow_summary T17/T18 |
| `E0221` | `drop` 非 `NeedsDrop`（Trivial / 视图 / SharedValue） | E0221-N1/P1 + flow_summary T19/T20 |
| `E0225` | `copy` 捕获要求 `TrivialCopy \| SharedValue` | E0225-N1/N2/P1 + flow_summary T21–T23 |
| `E0226` | `IsView` 类型定义用户 `drop` 钩子 | E0226-N1/P1 + 35 号 A6-N3 |
| `W0202` | 相邻构建 `FlowImpl` 边集扩大（构建级） | flow_summary_tests T3/T4 + m2_gate |

## 3. K-1 两层摘要产物（`src/verify/flow_summary.ts`）

- **产物**：`buildSummaries` 把每函数 `FlowImpl`（`ret` + `dests` 边集）序列化为稳定键序 JSON；`sigKey`（模式 + 类型形状规范化文本）作缓存依赖键——被调签名变化换键，下游随新摘要重推。
- **自检**：`implWithinContract` 校验实现摘要 ⊆ 签名契约（发布校验口径）。
- **差分**：`diffSummaries` 相邻构建比对，同函数边集扩大 → W0202；新增 / 收窄 / 不变不报。35 号 A4-P3 `{in:a}` → A4-N4 `{in:a,in:b}` 命中。
- **契约回退注明**：经函数值 / `dyn` / 前向引用调用走 `FlowContract`，所得令牌参与的诊断（E0203 / E0207）追加“此处使用签名契约”（K1 §5.4，A4-N3 验证）。

## 4. 量化结果

| 项 | 数字 |
| :--- | :--- |
| `regress.ts` | **17 / 17**（E17 新增） |
| E9 语义 | 50 + 20 + 20 + 22 + 25 = **137 通过** |
| E14 K0 语料 | run **29/29**，gap 6（构建级 2 + 待组件 4），误报 0 |
| E16 规范语料 | run **89/89**，gap 123，known 2，误报 0 |
| E13 seed_10 | 20/20 退出码 0；M2 规则零新诊断 |
| E11 诊断格式 | 编译器使用码 37 个（新增 8） |
| `m2_gate.ts` | 5/5（arms 14 + W0202 + 契约注明 + FlowImpl 正例 + 计数器） |
| `flow_summary_tests.ts` | 25/25 |

## 5. 未知类型跳过点位（Q4 公开）

seed_10 全量 `unknownSites` 合计 **17**，分布：`expr_evaluator.jn` 5、`audio_normalizer.jn` 4、`http_parser.jn` 2、`order_pipeline.jn` 2、`ring_buffer.jn` 1、`lru_ttl_cache.jn` 1、`log_aggregator.jn` 1、`concurrent_aggregator.jn` 1。另有 E16 `borrow T` 等 M5 注解脱糖为 `unknown` 按口径免归类。性质：有意的完备性缺口（L2），非健全性承诺；M4 前视实测再定收紧。

## 6. 遗留与已知口径

- `pipe` 尾参不做模态 / 预约（沿用既有缺口）；`&&` 假侧 / `||` 真侧窄化取交集（欠近似）；`??` 续行、`match` 臂内条件窄化未建模；元素级冻结精度归 R3；`Vec.enumerate` 迭代器返回类型未建模（unknown，不误报）。
- `W0202` 的缓存依赖键已定义（`sigKey`），但实际失效重推待构建系统落地（`jenny check` 仍单文件）。
- 35 号 `A4-P3` / `A4-N4`、spec_corpus `W0202-N1` 为构建级用例，由 `flow_summary_tests` 与 `m2_gate` 承接，不进 run。
- 后端（`backend/` C99 生成、BoundsProver 雏形、A2-P3 / A8-P2）归 **M2b**。
