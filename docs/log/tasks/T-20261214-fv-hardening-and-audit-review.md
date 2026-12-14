# T-20261214-fv-hardening-and-audit-review 任务日志

- **执行方**：`claude-acceptance`（独立红队评审，非作者）
- **对象**：[`fv_hardening_and_contract_audit_design.md`](../../design/tools/fv_hardening_and_contract_audit_design.md) `v1`
- **分支**：`T-20261214-fv-hardening-and-audit-review`（基于 `develop @ 5986b05e1`）
- **结论**：需修订后再拍板，Blocker 2 / Major 7 / Minor 8，补列待裁定项 `FVH-Q7`、`FVH-Q8`。详见设计文末附录 A。

## 计划

1. 逐行核对正文引用的 `fv/` 源码位置与机理。
2. 用 Z3 实跑 F1、F2、F4 基线探针，用 `jrt` / C99 做运行期对照。
3. 在导出副本上实现组件 1A，验证修法完备性与回归。
4. 文本对照 Stage 2/3 涉及的 `P-41`、`MVP` 设计、`formal_pipeline`、`compiler_query` 设计与 `audit_axioms.lean`。
5. 写附录 A、探针 README、本日志与交接汇总；跑 `docs_audit`。

## 实测（提交态可复现）

环境：Z3 5.4.1，Lean `v4.35.0`（`~/.elan/bin`，含 `leanchecker`），Node 运行 `compiler/src/jenny.ts`。命令见[探针 README](../../tests/2026-12-14_fv_hardening_review_probes/README.md)。

- F1：`p01`、`p10`（短路条件）、`p11`（字典序）在现行 `develop` 全部 `verified`；`p01r` 在 `jrt` 下超出计步预算 1000000。
- F2：`p02` 证毕而 `jrt` 与 C99 `--release` 报 `DIVIDE_BY_ZERO`；`p03` Int 档证毕、BitVec 档在 `x = i64.MAX` 证伪。
- **F2 跨档**：`p04` 中 `ensures false` 证毕，TCB 0；`p05` BitVec 档调用方溢出目标证毕，`jrt` 与 C99 `--release` 报 `INTEGER_OVERFLOW`；`p07` `requires` 方向两侧证毕。
- 循环 `invariant` 运行期擦除：`p06` 在 `jrt` 通过。
- F4：`p13` 互斥 `requires` 证毕；`p14` 发散函数 `ensures false` 证毕（合法）。
- 1A【导出副本】：纯 1A 与“1A + 删收尾非负”两个补丁下，`p01`/`p10`/`p11` 全部 `decreases_strict` 证伪，`p08`/`p09` 证毕；后者使 `p12` 转为证毕。`node tests/fv/run_tests.ts` 在基线与两个补丁副本上都是单元 13/13、Z3 45/45。
- `node compiler/tools/docs_audit.ts`：见交接汇总。

## 推导（未运行）

- FB2（骨架常量未锁定即可改写 `.stmt`）、FM6（`importModules` 不重放内核、辅助引理公理传递闭包、宇宙参数比对）：依据设计文本与 Lean 4 公开行为推导，未在本机构造 Lean 攻击样例。
- FM4（`unproven` 双入口 TCB 逃逸、跨包、`O(1)`）、FM5（变异等价过滤）、Fm5（毒丸二次求值，依据 `emit_expr.ts` 第 854 行辅助函数形态）、Fm7（`@refines` 限制）：源码与文本推导。
- FM2 中空洞检测“只漏报不误报”的论证：依据 `loop_cut.ts` Havoc 过近似推导。

## 未做

- 没有修改规范卷、真值源、编译器或语料（铁律 3）。
- FB1 建议登记编译器台账（健全性缺陷），由设计方或用户决定编号与排期；本单只在附录 A 提出，未写台账。
- 没有跑全量 `regress`（本单只增文档与探针文件）。
