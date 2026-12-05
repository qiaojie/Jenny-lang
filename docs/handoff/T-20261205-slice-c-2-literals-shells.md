# T-20261205-slice-c-2-literals-shells：切片 C-2 —— 字面量、容器与控制流四壳统一迁移，退役 `FlexMask`（关 `D327`/`D348`/`D349`）

- **来自 / 交给：** 用户拍板（2026-12-02 确认 `C-1`～`C-4` 拆单与 `Q1`/`Q2`/`Q3` 全选 A）→ `agy-code`（实施）→ `claude-acceptance`（独立验收）
- **所属批次：** [`B-20261205-slice-c-solver`](../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 2 / 4 单，串行，依赖 `C-1`，`step0_required: true`）
- **分支和起点：** `orch/T-20261205-slice-c-2-literals-shells`，起点为 `C-1` 合入后的 `develop`
- **权威结构设计卡：** [`docs/plan/slice_c_inference_engine_design.md`](../plan/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d` + 2026-12-05 按 `Q3=A` 补齐 `D349`）
- **第 0 步核对目的（轻量）：** 本设计卡基线为 `b0381a12`，此后 `develop` 合入了 `Builtin-Prep-1`～`3` 与 `P-38`（`mut []T`）。开工第 0 步仅核对 `decl_check/` 相对 `b0381a12` 的增量触点（含 `FlexMask` 当前精确命中位置、数组/切片字面量与四壳新分支），确认无未预见冲突后立即放行，不重写设计卡。
- **落地的提案：** 无（仅落地用户 `Q1` 选 A `S-3` 与 `Q3` 选 A `D349` 两项已拍板按规范改正）。
- **关联台账（本单关闭 3 条）：** [`docs/ledger/compiler.md`](../ledger/compiler.md) 中的 **`D327`**、**`D348`**、**`D349`**。

---

## 1. 要做什么

1. **将字面量、容器与控制流四壳全面迁入 `solver.ts`（设计卡 §3.1–§3.3）**：
   - 标量/负号字面量（含 `-N` 与 `-(128)` 括号透明规则）、二元/算术/移位/比较/区间（含 `.iterate()` 透传）、元组/数组字面量；
   - 四种控制流壳（`if` / `match` / `catch` / `??`）统一收口到单一入口 `collectShell(session, e, sh, ctx, env)` 与三态 `ShellContext`（`expected` / `value` / `discard`），严守 **`FC-6`**（丢弃位严格复位）、**`FC-7`**（`coerce` 只挂叶子，绝不挂壳节点）、**`FC-8`**（`MatchExpr` 穷尽与 `never` 分离）；
   - **`UnaryExpr("*")`（`FC-9`，关闭 `D327`）**：移除 `literalOnly` 早退静默 `return`，非引用标量（含 `*2`）统一经 `derefOf` 稳定报 `E0345` 并落哨兵，零 `TyCoverageError`；
   - **`CastExpr`（`.as<T>()`，`FC-11` 前半，关闭 `D348`）**：经求解器以 `ShellContext = value` 收集任意接收者（含四壳 `if`/`match`/`catch`/`??`）并提交自身与接收者 `e.ty`，零 `TyCoverageError`。
2. **落实已拍板的两项按规范改正**：
   - **`S-3`（`Q1` 选 A）**：壳内含字面量元组与浮点字面量合流（如 `s03_tuple_lit_float_join.jn`）统一报 **`E0313`**；
   - **`D349`（`Q3` 选 A）**：`null` 与浮点字面量同壳合流进入可空整数去向（`d349_null_float_into_nullable_int.jn` `f1`～`f3`）按规则 N.1 对浮点叶子报 **`E0313`**；
   - 其余非白名单程序（含 `s04` 保持 2 条 `E0345`、`a3` 等级联条数）须与 `HEAD` 保持 **100% 零差异**（由 `solver_diff.ts` 全量逐节点兜底）。
3. **彻底退役 `FlexMask` 及相关补丁（设计卡 §1.2 A.2.1）**：
   - 彻底删除 `FlexMask`、`FlexType`、`fixedFlex`、`joinFlexFallbackTy`、`unifyFlexForParam`、`resolveExprTypeFlex`、`resolveExprTypeFlexInner`（`git grep` 命中清零为 **0**）。
4. **补齐测试与语料锁（先红后绿，一分支一文件）**：
   - 在 `compiler/tests/spec_corpus/` 补齐 `D327`（`*2` 报 `E0345`）、`s03`（`E0313`）、`D349`（`f1`～`f3` 报 `E0313`，含 `if`/`match`/`??`）反例语料及 `D348`（四壳 `.as<T>()`）正例语料；
   - 核对 `SH/` 矩阵全 **88 格**与 `E27`/`E28`/`E29`/`E32` 全绿。
5. **更新台账**：在 `docs/ledger/compiler.md` 为 `D327`、`D348`、`D349` 末尾追加“已修，待独立验收”。

---

## 2. 不做什么

1. 本单**不删除** `D41` 四张归并表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）——留给 `C-3`；
2. 不提前关闭 `D41`/`D308`/`D282`/`D331`/`D347`/`D139`，严禁顺手混修不同根台账（如 `D381`/`D318`/`D313`/`D293`/`D249`）；
3. 不修改 `core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`；
4. 严禁新增 `TEMP(Txx)` 或生产期双跑开关。

---

## 3. 完成标准（提交态全绿）

1. `git grep -nE 'FlexMask|FlexType|fixedFlex|joinFlexFallbackTy|unifyFlexForParam|resolveExprTypeFlex' compiler/src/` 命中 **0** 处；
2. 离线双树对拍 `cd compiler && node tools/solver_diff.ts --base <merge-base>`（含白名单：仅 `S-3`、`D349`、`D327`、`D348` 四项）**白名单外差异 0**；
3. `tools/impact_scan.ts` 全仓可比文件预测外变化 **0**；
4. `cd compiler && node tools/regress.ts`（含 `E16`、`E27`–`E38`、`SH/` 88/88、`E47`）全项通过；`ty_audit --gate` 覆盖率 **100.0%**、写入冲突 **0**；另跑一个本批次新种子 `fuzz --n 3000` 健全性缺陷 **0 / 0**；
5. 导出副本上执行设计卡 §5.4 `C-2` 全部撤回变异 **`M2-1`～`M2-5`**（外加 `D349` 撤回刀），全部精准变红并记入日志；
6. 日志逐号回填 `FC-1`～`FC-4`、`FC-6`～`FC-9`、`FC-11`（`CastExpr`）、`FC-12` 的 `文件:行号` 及 `patch_census.py` 实测；
7. `node tools/preflight.ts --task T-20261205-slice-c-2-literals-shells --base develop` 退出码 `0`。
