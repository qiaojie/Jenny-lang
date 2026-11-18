# T-20261119-decl-check-split-impl：`decl_check.ts` 按职责拆分——编码任务日志

- **执行：** `claude-code`。分支 `fix-1118`（用户 2026-11-19 指定，不改写已有提交）。
- **交接单：** [`T-20261119-decl-check-split-impl`](../../handoff/T-20261119-decl-check-split-impl.md)；**设计卡：** [`decl_check_split_design.md`](../../plan/decl_check_split_design.md) v1 + 附录 A（补写后见附录 B）。
- **环境（附录 A `m6`）：** `Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`。
- **修法性质：** 纯结构重构，行为完全不变；不改诊断码、文案或规则。
- **状态：** 第 0 步（补写设计卡）完成，**待验收线定点核对**；第 1～5 段未开始。

## 第 0 步：补写设计卡、换基准重测（只改文档）

- **起点：** `0caf49ce`。开工时主线三单已由验收线验收（`ee3c49ad`、`0caf49ce`），所以没有“等验收再开工”的阻塞。
- **做了什么：** 按附录 A 在设计卡正文补写 `M1`（§6.0 改写机制与等价性核对、§6 通用门禁第 5 条、§7 `FC-10`）、`m1`（`decl_index.ts`）、`m2`（`unprovable.ts` 拆为三个文件）、`m3`（§2.3 第 III′ 组）、`m4`（`FC-6` 与探针）、`m5`（新种子 `20262611`）、`m6`（Linux）；卷首 `R1`～`R4` 写“用户 2026-11-19 取 A”，状态改“v1 + 附录 A 补写，编码中”；对账见设计卡附录 B。附录 A 原文逐字未改（已与 `HEAD` 版本比对）。
- **换基准重测：** 在 `0caf49ce` 上重跑 §1.1、§1.2 命令与 §2.1 闭包审计脚本，输出原样贴进卡里；正文全部 `文件:行号` 按 25 个差异块映射后用 AST 校验。结果：`decl_check.ts` 10,281 行；`checkDeclRules` `:1588`–`:9927`；定义 258；**共享绑定仍 54 项，无新增、无消失**；新增的内部函数 3 个（`derefOf`、`warnDiscardedDeref`、`showElem`）及顶层码常量 `W0305` 已分配模块；SCC 213 / 178 / 8（多一个 `showType` ↔ `showElem`），`synth` 到 `check` 仍无调用边，`call_sig → synth` 仍是唯一上行边。
- **探针（`m4`）：** [`docs/tests/2026-11-19_decl_split_probes/`](../../tests/2026-11-19_decl_split_probes/README.md)。不对称可观测（`invariant need(self.v)` 在 `T: A | B` 下误报 `E0515`，`fn` / `impl` 里零诊断），本次不修，建议验收线登记台账。
- **没有改 `compiler/`：** `git diff --stat 0caf49ce -- compiler` 为空。

## 请验收线判断

1. **终点对照基准：** 交接单“完成标准”写“相对 `e97a8c34` 的 `impact_scan` 零差异”，又说基准改为开工时最新提交；两处矛盾。本卡取 `0caf49ce`（设计卡附录 B.3）。
2. **`m2` 选了“拆”：** `unprovable.ts` → `unprovable.ts` + `probe_guard.ts` + `member_access.ts`，模块总数 16 → 18（加入口共 19 个文件），层序 19 层；已在 `0caf49ce` 的调用图上验证无新增上行边。
3. **脚本名与位置：** `tools/decl_split.ts`、`tools/decl_split_manifest.ts`、`tools/decl_split_equiv.ts`，第 1 段随代码提交；本步只写规格。
4. **`derefOf` 归 `compat.ts`、`warnDiscardedDeref` 归 `check.ts`、`showElem` 归 `ctfe.ts`：** 依据是调用关系（设计卡附录 B.2）。

## 第 1 段

未开始。等第 0 步核对通过后再做；做完再停一次，由验收线核对 codemod 与等价性脚本在真实搬迁上的效果。
