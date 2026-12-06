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

## 第 0 步核对补充（claude-acceptance，2026-12-06）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【补 impact-predict，必改】docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn 和 k01 同根（D331）：第 12 行 `var b: Bag<Wrap> = Bag { items: Vec.new(), n: 1 }` 在基线上抛 TyCoverageError（ConstructExpr@12:22）。核对线在导出副本上用 checkFile 把全仓 8279 个 .jn/.jni 都跑了一遍：基线抛内部异常的只有 10 个文件，其中 D282/D331/D318 一类的 6 个里，只有 b05 不在预测清单。请把它加进 expected_new_accept；如果实测修复后它还剩别的诊断（它含 gc 字段和 drop 钩子），改列进 expected_other_change，并在日志里写明诊断码和这些诊断出自哪个规则。另外 4 个（3 个 P-30 SpinExpr 探针和 D382_catch_union_err_ty_coverage.jn）属于别的根因，应当不变，不用列。
- 【答复确认项 1：同意】D390、D388、D389 不并入 C-3。D390 出在移位量浮点壳，和单趟实例化、D41 四表、TypeSetLit 都不是同一触点，它的 rework2/T01～T04 探针也不在 C-3 白名单里；D388/D389 是基线早就存在、根因独立的问题。三项都留给 C-4 或后续清债单。
- 【答复确认项 2：同意，补一条红线】三个 D318 语句位探针（d318b_assoc_stmt.jn、d318_check/bad_stmt.jn、d318_check/ok_stmt.jn）可以预先列入 expected_other_change。但只允许两种结果：保持不变，或者从 TyCoverageError 变成失败关闭的 E0348（错误数 1→1，归类为其他诊断变化）。如果实测有任何一个变成零诊断通过（尤其 ok_stmt.jn），或者变成 E0348 以外的码，就说明顺手改了 D318 的提供者分支，超出了本单范围，要停下来走 NEED_HUMAN，不能直接放行。不论哪种结果都不关闭 D318，并在日志里单列实测结果。
- 【答复确认项 3：同意】dc.ledger.instUndet 只在旧的 instantiateSig 到 noteCall/noteCtor 这条路上传占位掩码（context.ts:64/143/258、probe_guard.ts:50/59/61），属于 D41 四表机制的配套，和四表一起删、改成函数返回值，不算扩大范围。删的时候要同步改 probe_guard.ts:50-61 的探阶段比较，保证 probeSelfCheck 仍然 0 违例；另外 compiler/tests/core/typed_core_tests.ts:269 的测试注释里还提到 instUndet/noteCall/noteCtor，建议一并改掉，免得说法过时。solver.ts:1495、1505 的局部变量 callInst 改名为 ci 也同意，这纯属为了让门禁检索不撞字面。
- 【门禁口径提醒】交接单 §3 第 1 条的检索只覆盖 compiler/src/verify/decl_check/。在它之外还有提到四表名字的地方，都只是注释或历史工具，不算门禁命中，本单可以不改：backend/js/gen.ts（5398、5890、5969、6513 行）、borrow_cfg/build.ts:326、tools/decl_split*.ts、tools/ty_audit.ts:16。gen.ts 和 build.ts 在交接单禁改边界之外，如果只为改注释去动它们，要先确认交接单允许；建议不动。
- 【FC 回填提醒】设计卡 §3.4 第 1 条写的“并入 post_inst.ts 已有的 walkOps”，现行代码里没找到 `function walkOps` 这种写法的声明。实施时按实际的遍历入口来合并，G4 回填 FC-2、FC-11 时写明最终遍历函数名和行号。
