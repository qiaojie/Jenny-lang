# M2 开发日志：视图、借用绑定与两层视图流摘要（C3 + K-1）

依据：[M2 计划](../plan/m2_view_borrow_plan.md)。前置：[规范语料补齐](../plan/spec_corpus_plan.md)（已完成）。

## 开工与裁定落盘（2026-10-28）

- **裁定**：用户裁定 §7 全部四项，均采纳建议：
  - **Q1**：C3 后端拆出 **M2b**。M2 只做静态检查（C3.0–C3.6）；`backend/` C99、`bounds_prover`、seed_10 端到端与 35 号 A2-P3 / A8-P2 归 C3b。同批对齐[编译器重构计划](../plan/compiler_rearchitecture_plan.md) §4（C3 行拆分）、§8（K-3 / K-5 依赖与承接表述改指 C3b）；35 号 §5.1 增 M2b 行。
  - **Q2**：内建 API 缺口按建议落地（合并语料 F1 / F2）：surface/03 §4 补 `push_str(mut self, s: str) -> void`；35 号 A4-P1 改 `s.slice(0, n)?`；`len` 定为**方法** `len(self) -> i64`，surface/03 §2 / §4 对 `[]T` 与 `str` 定义；35 号 A6-N2 改 `keep` 返回 `f`（F1）；A4-N4 期望 `D-4` → `W0202`（已登记）。
  - **Q3**：`print` 按“未解析的被调”处理，不新增 API。
  - **Q4**：接受“未知类型不报”口径；每切片统计跳过点位数写入准出报告。
- **`len` 定形理由**：`String` / `Vec` / `SlotBuf` 既有 API 均为方法 `len(self)`，统一为方法拼写最少特例；字段形会把视图布局外泄为可写字段语义。统一改写：core/02（`payload.len`）、core/03（`v[v.len - 1]`）、core/04 §5.3（`buf.len` ×3）、next/00（`xs.len`、`self.len`）、next/02（`v.len` 已是 `v.len()`；`String.from` → `String.from_str`）、surface/01（`xs.len`）、35 号 9 处、`E0711-P1` 语料。
- **附带清理**（同批）：35 号正文残留的“待登记”标记随 B0–B7 落地核销——`D-4` → `W0202`、`D-8` → `REFCOUNT_OVERFLOW`（A16-N1 围栏标记同步）、D-7 / D-9 两处“待登记”改“待 M6”；A6 行期望 `D-1` → `E0226`。
- **语料裁定登记**：`spec_corpus_plan` §8 F1 / F2 与覆盖报告 §4 标记“已裁定落地”。

## C3.0 前置收口

- 范围：按 Q2 裁定修 surface/03 API 缺口与 35 号语料（见上）。
- 验证：`k0_axiom_examples.ts` 71 条（run 11/11、gap 24、parse 36）；`spec_corpus.ts --strict` 214 条 96/96 码；`grammar-sync` 后 `regress.ts` 16 / 16。
- 摩擦点：next/00 被改后 `grammar-check` 因真值源 sha 漂移失败，`grammar-sync` 重新生成即恢复（E1 / E4 / E5 同批修复）。
