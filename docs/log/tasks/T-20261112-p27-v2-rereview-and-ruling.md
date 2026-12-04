# 任务日志：`T-20261112-p27-v2-rereview-and-ruling` —— P-27 可空切片写法提案 `v2` 定点复核与 10 项拍板落盘

- **Agent**：`antigravity`（独立于提案作者 `claude-code`）
- **日期**：2026-11-12
- **分支 / 基线**：`S2.1c` @ `8a523c84`
- **关联文档**：
  - 提案与复核/拍板结论：[`docs/design/archive/v0.2-working-specs/proposals/nullable_slice_syntax_proposal.md`](../../design/archive/v0.2-working-specs/proposals/nullable_slice_syntax_proposal.md)（附录 C、附录 E）
  - 提案总索引：[`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md)
  - 前序评审与修订日志：[`T-20261111-p27-review`](./T-20261111-p27-review.md)、[`T-20261111-p27-v2-revision`](./T-20261111-p27-v2-revision.md)
  - 缺陷台账：[`docs/tests/2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md)（更新 `D71`、新增 `D94`）

---

## 1. 任务目标与范围

按用户指令及 [`spec_change_sop.md`](../../rules/spec_change_sop.md) §3 第 2 步第 2、3 款，对 `P-27 v2`（可空切片写法 `[]? T` 提案）执行定点复核并落盘 10 项最终拍板结论：
1. 核对初审附录 B（`B1`、`B2`、`M1` ①/②、`M2` ①/②、`m1`～`m3`）在 `v2` 是否全部实质闭环，核查附录 B 与附录 D 原文完好未动；
2. 在当前 `S2.1c`（`8a523c84`，含 `T3b`、`T6` 收官）及临时导出副本上独立复跑 `b1/` 碰撞探针与 `proto_v2.patch` 原型测试（`b2_w0304.ts`、`m1_roundtrip.ts`），核查远端 `S2.2` 分支（`S2.2-0` 已完成）对排期与码号 `W0304` 的影响；
3. 按用户确认结果写入提案附录 E（定点复核意见）与附录 C（10 项最终拍板结论），同步更新提案总表、R15 台账（`D71`、`D94`）与 `MEMORY.md` §1。

## 2. 独立复测与拍板核对结果

1. **原文完整性与禁区检查（实测通过）**：
   - 与初审提交 `83bfc2e8` 比对，附录 B 原文（`10,382` 字符）逐字节一致；与 `v2` 提交 `ffc44e51` 比对，附录 D 原文未改；拍板阶段未改动现行规范卷、编译器源码与语料。
2. **探针与原型独立复跑（实测通过）**：
   - `b1/a/m.jn`：`jenny check` 零诊断退出 `0`，`jenny run --fn g` 报 `✗ g：illtyped  jrt：未定义的方法 rec.f`（退出 `1`），`implEntityKey` 后缀 `?` 碰撞健全性缺口稳定复现，已在 R15 台账登记为 **`D94`**（避开 `S2.2` 已用的 `D88`、`D89` 及 `S2.1c` 的 `D90`～`D93`）。
   - 临时导出副本套用 `proto_v2.patch`（测毕已删除）：
     - `b2_w0304.ts`：`30` 种写法中 `13` 种报 `W0304×1`、`17` 种报 `W0304×0`，与提案 §4 触发表逐项一致；
     - `m1_roundtrip.ts`：`29 / 29` 种写法往返 AST 完全相同、再解析 `W0304×0`、其他诊断 `0`；
     - `p15_type_arg_control.jn` 与原型下 `p5_type_arg.jn`（`id<[]? u8>(p)`）：因 `S2.1c` T6（`1dca3c9`）已修复 `D81`，均已 `jenny check` 零诊断通过（记入附录 E `E-N2`）。
   - 核查 `github/S2.2`（`f8c3a418`）的 `next/08`，`W0304` 仍为空号未占用。
3. **10 项最终拍板结论（附录 C）**：
   - **`#1`～`#9` 全部取 `A`**（保留 `([]T)?` 等价无警告；定长数组 `[N]? T` 同批处理；显示统一前缀形 `[]? T` / `[N]? T`、元素后缀可空显示 `[](T?)`；`showType` 全部可空两义一并修，保留其 `displayName` 与 `evalArrayLenExpr` 逻辑见附录 E `E-N1`；`[]? T?` 报 1 次 `W0304`；`[N]? T { … }` 构造头复用 `E0105` 给针对性报错；历史文档不迁移；确认数组构造头与 `new stack` 同报 `W0304` 且 `@safe` 不可消；排期在 **`S2.1c` 与 `S2.2-0` 合流后的基线上开独立小切片**一次性落地，避免与 `S2.2-0` 真值源冲突）；
   - **`#10` 取 `B`**（`implEntityKey` / `layoutInstKey` 后缀 `?` 碰撞登记台账 `D94`，随 `P-27` 实施切片同批修复关闭）。

## 3. 自检与提交

- `node compiler/tools/docs_links.ts`：通过（本次涉及文件断链 `0`）
- `node compiler/src/jenny.ts diag-check`：通过
- `node compiler/src/jenny.ts grammar-check`：通过
- 提案与台账提交：`0cc126aa`（`docs(spec)`：P-27 `v2` 附录 E、附录 C，提案总表，R15 台账 `D71`、`D94`）
