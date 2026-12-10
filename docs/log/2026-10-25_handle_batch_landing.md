# 2026-10-25 handle 批量裁定落地日志

> 计划：[handle 批量裁定单](../plan/archive/handle_batch_decisions.md)；[vNext 存储域成熟化计划](../plan/archive/vnext_domain_maturation_plan.md) 阶段 2b。
> 验收：[07 号增量推演](../design/specs/tests/07_handle_decisions_delta_dry_run.md)。

## 裁定来源

- 池结构：方案二（每域一张统一句柄表，用户提出间接表设计；此前“不能共用池”的判断基于就地存放槽位，已更正）。
- 失败语义：用户提出 `get` 返回引用或错误、借用期间销毁同样返回错误，不让程序意外崩溃。
- 普通对象通道 P1：用户指出闭包与 continuation 中 guard 同样跨越围栏；运行期借用是须 `@safe` 的逃生机制，不在意检查开销。
- A-13：(a) / (b) 均写入规范，运行期实现时权衡；不要求类型标记。其余按建议。

## 关键实现决策

1. **为什么错误返回是安全的**：原“不可 catch”理由是 catch 后 guard 存活而槽位已失效；改为“先校验、后改状态”后失败不留半改状态，该理由不再成立。普通对象通道中取 guard、析构、移交、`mut` 改写都没有错误返回的位置，仍为 abort。
2. **对象即时回收**：间接表下陈旧句柄只能先过表项校验，从不触及对象内存；`type_id` 防跨类型复用后的 gen 回绕。H-2（池内存滞留）随之作废，A-15（地址稳定）关闭：对象不移动、表可搬移，guard 解锁经 `idx` 重新定位表项。
3. **检查范围**：不要求类型标记 ⇒ 由跨模块推导事实“运行期借用类型集”决定；分离编译下先编译的模块不知道后续借用，07 号推演 D-1 给出链接期常量方案。
4. **诊断码**：`HANDLE_STALE_INVALIDATE` / `HANDLE_BORROW_VIOLATION` 退役；`RUNTIME_BORROW_VIOLATION` 只用于普通对象通道；panic 名 4 → 5（含退役名的登记方式沿用注册表惯例），诊断测试计数同步。
5. **`rcheck` 文法**：上下文关键字，仅在语句开头且后跟 `(` 时生效；`val rcheck: i64 = 1` 仍合法（覆盖表用例）；产生式 130 → 131，tier vnext、门禁 `E0109`。

## 摩擦点

- 覆盖表片段 `rcheck(1)` 无法作为表达式语句解析，改为值命名用例。
- 规则③ deferred 白名单需登记 `RcheckStmt`。
- 首次改写脚本因段落结束标记写错失败（未落盘），修正后一次通过。

## 验收

8 个套件全绿；`grammar-check` / `diag-check`（82 码 / 6 别名 / 5 panic 名）/ `attr-check` 通过；seed_10 0 失败；spec_audit D1 8 / D2 0 / D3 2（next/05 `@safe` 空标注为有意反例、next/01 既有）/ D3f 24 / D4 71 / D5 144。
