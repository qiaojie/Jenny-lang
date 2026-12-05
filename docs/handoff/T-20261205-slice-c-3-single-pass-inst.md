# T-20261205-slice-c-3-single-pass-inst：切片 C-3 —— 单趟实例化、退役 `D41` 四张归并表（关 `D41`/`D308`/`D282`/`D331`/`D347`）

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 拆单与 `Q1`/`Q2`/`Q3` 全选 A）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 3 / 4 单，串行，依赖 `C-2`，`step0_required: true`）
- **分支和起点：** `orch/T-20261205-slice-c-3-single-pass-inst`，起点为 `C-2` 合入后的 `develop`
- **权威结构设计卡：** [`docs/plan/slice_c_inference_engine_design.md`](../plan/slice_c_inference_engine_design.md) `v3`（§3.4、§4、§5.1、§5.4）
- **第 0 步核对目的（轻量）：** 核对 `C-2` 合入后 `call_sig.ts`、`operators.ts`、`context.ts`、`decl_rules.ts`、`post_inst.ts` 中全部 `noteCall`/`noteCtor` 与四表引用触点，以及 `backend/js/gen.ts` `literal()` 对 `D308`（`e.ty = T`）的既有支持是否完全兼容。
- **落地的提案：** 无（仅落地用户 `Q1` 选 A `S-5 / D347` 一项已拍板按规范改正）。
- **关联台账（本单关闭 5 条）：** [`docs/ledger/compiler.md`](../ledger/compiler.md) 中的 **`D41`**、**`D308`**、**`D282`**、**`D331`**、**`D347`**。

---

## 1. 要做什么

1. **单趟实例化全面切入 `solver.ts`（设计卡 §3.4）**：
   - 将 `CallExpr`、`ConstructExpr`、`NewExpr`、泛型单元变体 `FieldExpr`、泛型函数名作值 `IdentExpr` 迁入单趟 `InstCall` / `InstCtor` 求解，严格按 `R03 §3.5`（原 `next/01 §3.5`、`D116`/`D122`）五级推断优先级求解并双向回推实参/字段期望；
   - **`FC-11` 后半（关闭 `D282`、`D331`）**：`NewExpr` 向操作数下推 `expected.inner`（`new heap Vec.new()` 单趟定型 `Vec<i64>`）；`ConstructExpr` 求解后同步提交自身 `e.ty` 与 `e.inst.ctor` 并将泛型实参下推给字段（`Bag { items: Vec.new(), n: 1 }` 零崩溃）；
   - **`FC-5`（`Q1` 选 A，关闭 `D347`）**：比较运算位泛型 `null` 实参（`id(null) == null / 5 / o`）禁止 `?T` 自绑定或绑定 `?null`/`?opt_*`，稳定按 `D122` 报 **`E0345`** 且置 `errored = true` 不叠报 `E0312`；
   - **`FC-10`（多候选关联函数单趟失败关闭）**：`W.mk()` 在期望收敛后单趟判定唯一提供者，不唯一且非两两重叠时当场报 `E0518`，重叠不叠报。
2. **彻底退役 `D41` 四张跨趟归并表（设计卡 §1.2 A.2.2，关闭 `D41`）**：
   - 删除 `context.ts` 中的 `callInst`、`ctorInst`、`assocAmbig`、`assocOverlap` 四张表及 `noteCall` / `noteCtor` / `mergeArgs` / `NotePrio`；
   - 删除 `decl_rules.ts` 模块末尾对四表的延后结算与泛型函数值整文件补扫（原 `:874-923`）；
   - 重写 `post_inst.ts` 改为直接遍历 Core AST 已落盘的 `e.inst?.call` 与 `e.inst?.ctor`（合并进 `walkOps`），不再读任何跨趟私有表；
   - 同步清理 `probe_guard.ts` 中对四表的旧监控代码。
3. **落地 `TypeSetLit` 并修正 `D308`**：
   - 类型集泛型体内字面量经 `TypeSetLit` 逐候选通过后，将 `?int`/`?float` 绑定为刚性类型集形参 `TypeName("T")` 本身，提交 `LiteralExpr.ty = T`（不再误落 `i64`）；
   - 核验 `backend/js/gen.ts` `literal()` 对 `e.ty = T` 的 `rt.litForType` 发射全绿（预期零改动或极小对齐；若需改动 `gen.ts` 仅限此单点）。
4. **补齐测试与语料锁（先红后绿，一分支一文件）**：
   - 在 `compiler/tests/spec_corpus/` 补齐 `D282`、`D331`、`D308` 正例语料与 `D347`（`f1`～`f3`）反例语料；
   - 在 `compiler/tests/sema/solver_tests.ts`（`E47`）新增 `D308` 专项 AST 断言（验证类型集泛型体内 `x + 1`、`x == 1`、`x.total_cmp(1)` 的 `LiteralExpr.ty` 精确为 `TypeName("T")` 且 `jrt` 运行正确）。
5. **更新台账**：在 `docs/ledger/compiler.md` 为 `D41`、`D308`、`D282`、`D331`、`D347` 末尾追加“已修，待独立验收”。（如 `solver_diff` 命中不同根预警项 `D318` 语句位由 `TyCoverageError` 转为 `E0348`，在任务日志单列说明，**不关闭 `D318`**）。

---

## 2. 不做什么

1. 本单**不做**显式工作栈去递归（`D139`）——留给 `C-4`；
2. 严禁混修不同根台账（`D381`、`D318`、`D313`、`D293`、`D249`、`D250`）；
3. 不修改 `core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`；
4. 严禁新增 `TEMP(Txx)` 或恢复任何跨趟旁注表。

---

## 3. 完成标准（提交态全绿）

1. `git grep -nE 'callInst|ctorInst|assocAmbig|assocOverlap|noteCall\(|noteCtor\(' compiler/src/verify/decl_check/` 命中 **0** 处（`D41` 四张跨趟表彻底归零，`patch_census` `decl_check*` `T` 达到设计卡 §5.3 目标）；
2. 离线双树对拍 `cd compiler && node tools/solver_diff.ts --base <merge-base>`（白名单：仅 `D347`、`D282`/`D331`、`D308` 及预警项 `D318` 语句位）**白名单外差异 0**；
3. `tools/impact_scan.ts` 全仓可比文件预测外变化 **0**；
4. `cd compiler && node tools/regress.ts`（含 `E16`、`E27`–`E38`、`E47`）全项通过；`ty_audit --gate` 覆盖率 **100.0%**、写入冲突 **0**；另跑一个本批次新种子 `fuzz --n 3000` 健全性缺陷 **0 / 0**；
5. 导出副本上执行设计卡 §5.4 `C-3` 全部 5 刀撤回变异 **`M3-1`～`M3-5`**，全部精准变红并记入日志；
6. 日志逐号回填 `FC-1`～`FC-12` 的 `文件:行号` 及 `patch_census.py` 实测；
7. `node tools/preflight.ts --task T-20261205-slice-c-3-single-pass-inst --base develop` 退出码 `0`。
