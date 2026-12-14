# 任务日志：`T-20261205-slice-c-3-single-pass-inst`（切片 C-3：单趟实例化、退役 `D41` 四张归并表，关 `D41`/`D308`/`D282`/`D331`/`D347`）

- **交接单：** [`docs/handoff/T-20261205-slice-c-3-single-pass-inst.md`](../../handoff/T-20261205-slice-c-3-single-pass-inst.md)
- **权威共用结构设计卡：** [`docs/plan/archive/slice_c_inference_engine_design.md`](../../plan/archive/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d`；本单不重写共用设计卡，下述为第 0 步增量核对与 `C-3` 落地设计卡摘要，与权威设计卡 §3.4、§4、§5.1、§5.4 双向衔接）
- **所属批次：** [`B-20261205-slice-c-solver`](../../orchestrator/batches/B-20261205-slice-c-solver/plan.md)（第 3 / 4 单，串行，依赖 `C-2`，`step0_required: true`）
- **工作分支与基线：** `orch/T-20261205-slice-c-3-single-pass-inst`；第 0 步基准 `HEAD` = `afd58652`（完整 `afd586524f381ce2a0251323a76e99dcc3e7713e`；`merge-base HEAD develop` = `91dd994c`，已含 `C-2` 合入 `4dda8c4b`；`node --version` = `v26.12.1`；工作区洁净）
- **当前状态：** 📝 第 0 步完成（触点扫描、设计卡与 `impact-predict` 已落盘，待独立核对）
- **关联台账（本单关闭 5 条）：** [`docs/ledger/compiler.md`](../../ledger/compiler.md) 中的 **`D41`**、**`D308`**、**`D282`**、**`D331`**、**`D347`**
- **落地的提案：** 无（落地用户决策 `Q1=A` [`S-5 / D347`] 已拍板按规范改正）

---

## 1. 第 0 步触点扫描与增量核对（相对设计卡基线 `b0381a12` 及 `C-2` 合入态）

### 1.1 规范条款、生成物、库、后端与语料触点

| 触点类型 | 精确位置 / 条款 | 本单关系与实测核对结论 |
| :--- | :--- | :--- |
| **规范条款（只读依据）** | [`R01`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md)（原 `next/00`）§2.1（声明处类型可见）；[`R02`](../../design/specs/reference/02_type_system.md)（原 `core/01`）§1.1（字面量约束来源与类型集字面量）与 §1.4（类型兼容、失败关闭）；[`R03`](../../design/specs/reference/03_traits_and_generics.md)（原 `next/01`）§1.2、§1.5 IT-5（多候选关联函数 `W.mk()` `E0518`）、§3.3（类型集字面量 `D86`/`D308`）、§3.4（泛型函数名作值）、§3.5（五级推断优先级 `D116` 与 `null` 不参与推断 `D122`/`D347`）；[`R15`](../../design/specs/reference/15_diagnostics_and_recovery.md)（`E0305`/`E0312`/`E0313`/`E0340`/`E0345`/`E0346`/`E0348`/`E0515`/`E0518`） | 零规范改动，仅作语义真值源 |
| **四大生成物与只读边界** | `jenny_grammar.spec.ts` / `registry.gen.ts` / `attributes.gen.ts` / `builtins*.gen.ts`、`core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`library/`、`formal/`、`docs/design/specs/` | **全部不修改** |
| **`backend/js/gen.ts` 对 `D308` 兼容性核验（交接单第 0 步专项）** | [`compiler/src/backend/js/gen.ts`](../../../compiler/src/backend/js/gen.ts) `literal()` (`:5212-5237`)、`bareTypeParamIdx()` (`:2227-2234`)、`emitFn()` `typeParams` (`:2053, 2103`)、`UnaryExpr` (`:4520-4542`)、`binary()` (`:5296-5317`)；[`compiler/runtime/jrt.ts`](../../../compiler/runtime/jrt.ts) `litForType()` (`:7560-7562`)、`coerce()` (`:7600-7604`)、`unopForType()` (`:7883-7898`) | **完全兼容，预期零改动**：① `literal("int", raw, ty)` 检测到 `bareTypeParamIdx(ty) >= 0` 时已直接发射 `rt.litForType(__td${tpIdx}.name, raw)`；② `this.fn.typeParams` 已按 `[...this.implTps, ...own]` 合并 `impl` 级与函数/方法级形参，自由函数与泛型 `impl` 方法均命中正确 `__td` 下标；③ `jrt.ts` `litForType` 对 `f32`/`f64` 返回 `Math.fround(n)`/`n`，对整型返回无位宽 `{k:"int", v, w:null}` 供后续 `coerce`/`binopForType` 定宽；④ `literal("float", ...)` 统一发 JS number 并在 `coerce`/`binopForType`/`unopForType` 中按 `f32` `Math.fround`；⑤ 负整数字面量 `-1`（`val neg: T = -1`）在 `e.operand.ty = T` 后由 `gen.ts:4520` `exprTypeSetParam` 经 `emitTypeSetSwitch` 调 `rt.unopForType` 正确处理。`C-3` 实施期直接以 `edge_probes.jn` 与新增 `D308` AST + `jrt` 单测验证零改动全绿 |
| **语料库与单测** | `compiler/tests/spec_corpus/`、`compiler/tests/sema/solver_tests.ts`（`E47`，当前 42 项） | 先红后绿补齐：`D282` 正例（`new heap/gc/handle Vec.new()`、`new heap SlotBuf.new()`）、`D331` 正例（泛型 `struct` / `enum` 记录变体字段 `Vec.new()` 与嵌套泛型构造）、`D308` 正例（类型集泛型体内 `x + 1`、`x == 1`、`x.total_cmp(1)`、`-1`、`[1, x]`、`if`）、`D347` 反例（`f1`/`f2`/`f3` **一分支一文件**报 `E0345` 且零叠报 `E0312`）；在 `solver_tests.ts`（`E47`）新增 `D308` 专项 AST 断言（验证 `LiteralExpr.ty` 精确为 `TypeName("T")` 且 `jrt` 实跑通过） |

### 1.2 相对设计卡基线 `b0381a12` 的 `decl_check/` 增量提交逐项核对

实测命令：`git log --oneline b0381a12..HEAD -- compiler/src/verify/decl_check*`（共 11 次提交；当前 `decl_check.ts` + `decl_check/*.ts` 共 21 文件、18,367 行）：

| 提交 | 变更内容（仅 `decl_check/` 触点） | 与 `C-3` 冲突评估与保护措施 |
| :--- | :--- | :--- |
| `c9b3250f`（`D133` 返工） | `operators.ts` `opCallOf`/`unaryOp` 写入 `e.inst.opCall` | **无冲突、显式保底**：不破坏 `e.inst.opCall` 写入（`effect_inferencer.ts` 消费，`solver_diff.ts` 校验） |
| `415bdcc2`（`D339`/`D340`/`D346`） | `check.ts:385-388` `leafCompat` 新增模块限定 `FieldExpr`（`modFnOf`）泛型函数值；`call_sig.ts:216-237` `std.mem.{swap,replace,take}` 调 `noteCall` 写 `dictArgs` | **关键保护**：① `C-3` 泛型函数名作值单趟迁入与无期望报 `E0345` 必须同时覆盖裸 `IdentExpr` 和模块限定 `FieldExpr`（`modFnOf`）；② `std.mem.{swap,replace,take}` 改为单趟直接写 `e.inst.call` |
| `1881bba2` & `063d740e`（`Builtin-Prep-1`/`3`，`P-37`） | `call_sig.ts:780-792` `SlotBuf.{new,with_capacity}` 与 `Vec.{new,with_capacity}` 共用 `ctorInst` 写入并调 `checkBuiltinSigBounds`；`check.ts:1532, 1536` `checkWritableIndexChain` / `methodIsMutSelf` | **关键保护**：`NewExpr`/`ConstructExpr`/`CallExpr` 双向推导必须同时覆盖 `Vec.{new,with_capacity,default}` 与 `SlotBuf.{new,with_capacity}`，并保留 `checkBuiltinSigBounds`（`E0515`）及只读下标链校验（`E0339`） |
| `b2642995`（`P-38` `mut []T`） | `operators.ts:230-238` 新增泛型实参隐式 `¬IsExclusiveView` 约束检查（`isExclusiveViewType` → `E0515`） | **关键保护**：`solver.ts` `InstCall`/`InstCtor` 单趟约束检查必须同步调用 `isExclusiveViewType`（`E0515`），防止 `P-38 Q10` 回归 |
| `9482757a` & `87803a91`（`C-1`） | 新建 `solver.ts`（含 `InstCall`/`InstCtor`/`TypeSetLit`/`checkTypeSetLit`/`stepInstCall`/`stepInstCtor`）、`solver_tests.ts`（`E47`）、`solver_diff.ts` | **直接依赖 + 发现 1 处命名碰撞**：`solver.ts:1495, 1505` 中局部变量命名为 `const callInst: CallInst`，命中交接单 §3 第 1 条门禁正则，须改名为 `ci`；同时 `stepInstCall` 须补齐完整 `CallInst` 5 字段（`recvTy`/`implArgs`/`dictArgs`/`recvDicts`/`implId`）与 `E0515` 约束检查 |
| `31a822b4`～`965441b3`（`C-2`） | 字面量、容器、二元/移位/比较/区间、四壳迁入 `solver.ts`，退役 `FlexMask`（132 → 0）；`operators.ts`/`call_sig.ts` 暂以 `collectProbeInfers` + `unifyInferForParam` + `solveParamFallbackInfer` 过渡衔接 | **直接前置**：`C-3` 在此基础上将调用/构造/装箱/变体/泛型函数值整体切入单趟实例化，收掉 `D41` 四张归并表；`C-2` 留下的 `D390`（`solver.ts:2726-2732` 移位量浮点壳）属独立触点且其探针不在 `C-3` 白名单内，本单不混修 |

### 1.3 逐文件 `D41` 四张归并表与 `noteCall`/`noteCtor` 清理清单（实测检索口径，供验收线同口径复核）

#### 清单 A：门禁正则主清单（与交接单 §3 第 1 条完全一致）

- **检索目录**：`compiler/src/verify/decl_check/`
- **检索命令与正则**：`git grep -nE 'callInst|ctorInst|assocAmbig|assocOverlap|noteCall\(|noteCtor\(' compiler/src/verify/decl_check/`
- **当前基线实测命中**：共计 **59 处**（分布 10 个文件），`C-3` 提交态目标为 **0 处**：

| 文件 | 当前实测命中数 | 精确行号与清理方式 |
| :--- | --: | :--- |
| `compiler/src/verify/decl_check/call_sig.ts` | 21 | `noteCall` 14 处（`:220, 228, 234, 263, 314, 425, 436, 456, 470, 567, 716, 747, 1461, 1477`）、`noteCtor` 3 处（`:612, 788, 811`）、`assocAmbig`/`assocOverlap` 2 处（`:649, 660`）及 2 处注释（`:647, 778`）→ 全部迁入单趟实例化直接写 `e.inst`，多候选 `W.mk()` 单趟判重叠与 `E0518`（`FC-10`） |
| `compiler/src/verify/decl_check/context.ts` | 16 | `DeclCheckLedger` 4 字段（`:57-60`）、`createDeclCheckCtx` 建表与挂载（`:103-104, 146, 149, 251-254`；`patch_census` **`T = 4`**）、`putCallInst`/`putCtorInst`/`noteCall`/`noteCtor` 读写（`:370, 375, 385, 415`）→ **整块删除**四张表与归并函数，仅保留纯 AST 字段单趟写入出口 |
| `compiler/src/verify/decl_check/decl_rules.ts` | 6 | `:874`（`callInst` 未定结算）、`:876`（`ctorInst` 未定结算）、`:881-883`（`assocAmbig`/`assocOverlap`/`callInst` 结算 `E0518`）、`:895`（泛型函数值整文件补扫查 `callInst`）→ **整块删除** `:860-923` 延后结算与整文件补扫（未定 `E0345`、多候选 `E0518` 与无期望泛型函数值 `E0345` 均单趟当场落盘） |
| `compiler/src/verify/decl_check/check.ts` | 4 | `noteCtor` 3 处（`:1612, 1614, 1814`）及 1 处注释（`:1804`）→ 迁入单趟 `ConstructExpr` / 单元变体 `FieldExpr` 直接写 `e.inst.ctor` 与 `e.ty` |
| `compiler/src/verify/decl_check/operators.ts` | 2 | `memberCallSig` 调 `noteCall` 2 处（`:315, 327`）→ 改为单趟直接写 `e.inst.call`（或由调用方单趟提交） |
| `compiler/src/verify/decl_check/post_inst.ts` | 2 | `:935`（遍历 `dc.ledger.callInst`）、`:943`（遍历 `dc.ledger.ctorInst`）→ 删除两段表遍历，合并进同文件 `walkOps`（更名 `walkInstAndOps`）直接读 Core AST `e.inst?.call` / `e.inst?.ctor` |
| `compiler/src/verify/decl_check/probe_guard.ts` | 2 | `:47-48`（监控 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）→ 删除对已退役四表的监控（保留对 `out`/`typeIdEntries`/`gatedPending`/`reportedConstCycles` 及全文件节点 `ty`/`coerce`/`inst` 的快照监控） |
| `compiler/src/verify/decl_check/solver.ts` | 2 | `:1495, 1505`（局部变量名 `const callInst: CallInst`）→ 重命名为 `ci`（消除与门禁正则的字面碰撞） |
| `compiler/src/verify/decl_check/synth.ts` | 2 | `:263`（注释提及 `assocAmbig`/`assocOverlap`）、`:632`（关联常量 `W.K` 唯一具体 impl 调 `noteCall`）→ 更新注释并改为单趟直接写 `e.inst.call` |
| `compiler/src/verify/decl_check/unprovable.ts` | 2 | `:179`（`dc.ledger.assocAmbig.has(e)` 抑制级联 `E0348`）、`:246`（`noteGenericFnValue` 调 `noteCall`）→ 删除 `assocAmbig` 判断（单趟已当场在 `e.callee.span` 报 `E0518` 由 `errReportedAt(dc, e.span)` 覆盖，重叠态由当场 `skip` 收口）；泛型函数值改为单趟直接写 `e.inst.call` 与 `e.ty` |
| **合计** | **59** | **清零至 0** |

#### 清单 B：配套辅助符号清理（同批清零）

- **检索目录**：`compiler/src/verify/decl_check/`
- **检索命令与正则**：`git grep -nE 'mergeArgs|notePrio|Noted|putCallInst|putCtorInst|notePh|instUndet' compiler/src/verify/decl_check/`
- **当前基线实测命中**：**42 处**（`context.ts` 19、`call_sig.ts` 9、`check.ts` 4、`probe_guard.ts` 3、`operators.ts` 2、`unprovable.ts` 1、`synth.ts` 1 等）→ 随四表退役一并删除，`instUndet` 侧信道改为函数返回值 `{ args, undet }` 传递，消除 `dc.ledger.instUndet` 及其在 `probe_guard.ts` 的监控。
- **全仓外围核查**：
  - `compiler/src/backend/js/gen.ts`（`:5398, 5890, 5969, 6513`）与 `compiler/src/verify/borrow_cfg/build.ts`（`:326`）合计 5 处均为历史注释（不读 `dc.ledger` 四表，只读 `e.inst`）；
  - `compiler/tools/decl_split.ts` / `decl_split_manifest.ts` / `ty_audit.ts:16` 仅为历史拆分工具或文件头注释，不在本单修改范围。

### 1.4 零新增平行状态表、补丁指标基线与本批次 Fuzz 种子规划

1. **零新增平行状态表与模块级可变状态（`E37` / `FC-12`）**：
   - 本单**不新增**任何跨趟状态表、旁注 `Map`/`Set` 或模块级可变状态；`SolveSession` 沿用语句局部线性数组 `slots` / `pendingInsts`，语句末随栈帧销毁。
   - 当前 `patch_census.py compiler` 实测基线：全仓 **`S=78 / F=29 / T=9 / R=262 / W=127 / K=47 / G=12`**；其中 `verify/decl_check*` 合计 **`S=6 / F=5 / T=4 / R=124 / W=30 / K=0 / G=8`**（`T=4` 100% 来自 `context.ts` 四张 `D41` 表）。
   - `C-3` 退役四表后的目标值（待实测）：`decl_check*` **`T: 4 → 0`**（全仓 **`T: 9 → 5`**，低于 `r15-s4-accepted` 基线 6），`K` 保持 0、`W`/`R` 同步下降。
2. **本批次 Fuzz 种子规划（编排规则 4b）**：
   - 核查 [`docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json`](../../orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json)（号段 `[464971000, 464972000)`）：已分配 `464971000`–`464971005`（`C-1` 2 个、`C-2` 4 个），与全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 去重无冲突；
   - `C-3` `IMPLEMENTING` 阶段规划顺序取首个未用种子 **`464971006`** 执行 `node tools/fuzz.ts --n 3000 --seed 464971006 --show 0`，仅追加至本批次 `fuzz_seeds.json` 的 `allocations`（`phase: "IMPLEMENTING"`），严禁修改全局 `docs/tests/fuzz_seeds.json`。

---

## 2. 设计卡摘要：改什么与不改什么

### 2.1 改什么

1. **单趟实例化全面切入 `solver.ts`（权威设计卡 §3.4）**：
   - 将 `CallExpr`（自由函数、模块限定函数、实例方法、类型关联函数、多候选关联函数 `W.mk()`、枚举元组变体、`Vec.{new,with_capacity,default}`、`SlotBuf.{new,with_capacity}`、`std.mem.{swap,replace,take}`、管道去糖调用）、`ConstructExpr`（泛型结构体、泛型枚举记录变体、数组/标量构造）、`NewExpr`（`heap`/`gc`/`handle`/`arena`/`stack`）、泛型单元变体与关联常量/模块函数值 `FieldExpr`、泛型函数名作值 `IdentExpr` 统一收口为单趟实例化求解；
   - 严格按 `R03 §3.5`（`D116`/`D122`）五级推断优先级（显式实参 > 非可空期望剥 `! E` > 实参合一硬类型优先 > 剥 `?` 后期望后备 > 兜底自然型）求解，并双向回推实参/字段期望，一次提交 `e.ty` 与 `e.inst`（`call` / `ctor` / `callParamModes`）；
   - 完整保留 `P-38 Q10`（`isExclusiveViewType` → `E0515`）、`P-37`（`SlotBuf` + `checkBuiltinSigBounds` + `checkWritableIndexChain`）、`D339`/`D341`（`modFnOf` + `std.mem.*`）与 `D133`（`e.inst.opCall`）。
2. **`FC-11` 后半（关闭 `D282`、`D331`）**：
   - `NewExpr`：剥去外层 `?` / `! E` 后的同域 `TypeRef`（且内层非 `TypeDyn`）将 `expected.inner` 作为期望下推给操作数（含 `OwnExpr` 透传），单趟提交操作数 `e.ty`、`e.inst.ctor`（如 `Vec.new()` → `Vec<i64>` + `[i64]`）与 `NewExpr` 自身 `e.ty`，再以已定型操作数完成 `Boxable` / `TreeOnly` / `E0306` / `gc` / `arena` 校验与外层 `compatCo`；
   - `ConstructExpr`：经 `InstCtor` 单趟求解泛型实参，同步提交 `ConstructExpr.ty` 与 `e.inst.ctor`，并将代换后的字段期望下推给全部字段（使 `Bag { items: Vec.new(), n: 1 }` 单趟定型零崩溃）。
3. **`FC-5`（`Q1=A`，关闭 `D347`）**：
   - 泛化调用未定形参使用真实 `InferVar(generic_param)`，严禁产出裸占位 `TypeName("T")` 供比较运算回传自绑定；
   - 比较运算位泛型 `null` 实参（`id(null) == null / 5 / o`）禁止 `?T` 自绑定或绑定 `?null`/`?opt_*`，稳定按 `D122` 报 **`E0345`**（附 `NULL_ARG_FIX`）且置所涉 `null` 叶子 `errored = true` 杜绝叠报 `E0312`。
4. **`FC-10`（多候选关联函数单趟失败关闭）**：
   - `W.mk()` 在期望收敛后单趟以 `matchPat(retPat, expE)` 筛选唯一提供者：唯一即写 `e.inst.call`（含 `implId`）；不唯一且非两两 `unifyPat` 重叠时当场在 `e.callee.span` 报 `E0518`；重叠时静默跳过不叠报 `E0518` / `E0348`。
5. **彻底退役 `D41` 四张跨趟归并表（关闭 `D41`）**：
   - 按 §1.3 清单 A/B 删除 `context.ts` 四张表及全部归并辅助、`decl_rules.ts:860-923` 延后结算与泛型函数值整文件补扫、`probe_guard.ts` 对应旧监控、`unprovable.ts:179` 旧 `assocAmbig` 抑制；
   - 重写 `post_inst.ts` `settlePostInstantiations` 合并进单次 AST 遍历 `walkInstAndOps`，直接读已落盘的 `e.inst?.call` 与 `e.inst?.ctor`（未定槽已当场报 `E0345` 且不写入 `e.inst`，天然零占位复查）。
6. **落地 `TypeSetLit` 并修正 `D308`**：
   - 受类型集形参 `T` 约束的数值字面量（二元算术/比较、方法/函数实参、绑定/返回、容器、控制流壳、负整数字面量 `-N`、可空 `T?`）经 `TypeSetLit` 逐候选校验通过后绑定为刚性类型集形参 `TypeName("T")`，提交 `LiteralExpr.ty = T`（不再误落 `i64`）；
   - 在 `literals.ts` `literalTyOf` 与求解器提交路径统一口径，并实测验证 `backend/js/gen.ts` `literal()` 对 `e.ty = T` 零改动全绿。
7. **补齐测试、语料锁与台账更新**：
   - 先红后绿在 `compiler/tests/spec_corpus/` 新增 `D282`、`D331`、`D308` 正例语料与 `D347`（`f1`～`f3` 一分支一文件）反例语料；
   - 在 `compiler/tests/sema/solver_tests.ts`（`E47`）新增 `D308` 专项 AST 断言（验证 `<T: Numeric>` / `<T: Float>` 体内 `x + 1`、`x == 1`、`x.total_cmp(1)` 等 `LiteralExpr.ty` 精确为 `TypeName("T")` 且 `jrt` 实跑通过）；
   - 在 `docs/ledger/compiler.md` 为 `D41`、`D308`、`D282`、`D331`、`D347` 追加“已修，待独立验收”。

### 2.2 不改什么

1. **不做显式工作栈去递归（`D139`）**——留给 `C-4`；
2. **严禁混修不同根或不同触点台账**：不触及 `D381`、`D318`（仅按预警注记，**不关闭**）、`D313`、`D293`、`D249`、`D250`，以及 `C-2` 留下的 `D390`（`solver.ts:2726-2732` 移位量浮点壳，与 `C-3` 不同触点且其探针 `rework2/T01`～`T04` 超出 `C-3` 白名单，留给 `C-4` 或后续单）与基线既有 `D388`/`D389`；
3. **不修改禁止触及边界**：不修改 `core/ast.ts`、`backend/lower/`、`runtime/jrt.ts`、`docs/design/specs/`、`library/`、`formal/`（`backend/js/gen.ts` 经核验预期零改动；如实测发现极端边角仅限 `literal()` 单点对齐）；
4. **零临时措施与零跨趟旁注表**：严禁新增 `TEMP(Txx)` 或任何跨趟记账表。

---

## 3. 必做失败关闭（FC）清单——按 AST 消费点系统清点

### 3.1 设计卡编号防线映射（`C-3` 必核防线，G4 逐号回填 `FC-1`～`FC-12` 的 `文件:行号`）

| 编号 | 防线名称 | `C-3` 落地要求与未识别分支处理 | 违反结果 |
| :-: | :--- | :--- | :--- |
| **`FC-1`** | 零 `InferVar` 泄露入 Core AST | `commitSession` 与单趟 `e.inst` 写入前对全部 `e.ty`/`e.coerce`/`e.inst.{call,ctor}` 执行 `assertNoInferVar` | 抛内部断言错误 |
| **`FC-2`** | 单节点单次提交与零占位 `e.inst` | 每节点仅写一次 `e.ty`（`E36` 冲突 = 0）；泛型实例化存在未定槽时当场报 `E0345` 且**不写入**含未定占位的 `e.inst.{call,ctor}` | 抛内部错误或 `E36` 冲突 > 0 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` | 沿用 `C-2` 求解器防线，泛型实参/字段合流同样经 `unifyJoin` 报 `E0313` | 稳定报 **`E0313`** |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且零叠报 | Phase 2b 不默认化 `?null`/`?opt_*`/`empty_array_elem`；触发 `FC-5` `D122` 报 `E0345` 后所涉 `null` 叶子置 `errored = true`，严禁叠报 `E0312` | 稳定报 **`E0312`** / 零叠报 |
| **`FC-5`** | `?null`/`?opt_*` 绝不参与泛型推断（关 `D347`） | `InstCall`/`InstCtor` 遇到 `?null`/`?opt_int`/`?opt_float` 落在裸泛型形参位（含比较运算 `id(null) == null/5/o`）时禁绑、禁自绑定 `?T`，按 `D122` 报 `E0345` + `NULL_ARG_FIX` 并置 `errored = true` | 稳定报 **`E0345`**，零误收、零叠报 `E0312` |
| **`FC-6`** | 丢弃位严格复位防漏检 | 调用实参、构造字段、装箱操作数、`W.mk()` 接收者等值位一律强制复位 `discard → value`；语句位未定泛型调用与泛型函数名作值同样触发失败关闭 | 违者漏报 `E0345`/`E0518` |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子 | 控制流壳、装箱/构造包裹下不将臂内叶子转换误挂壳节点；`NewExpr` 外层 `NullLift`/`ResultLift`/`ToHeapDyn` 挂 `NewExpr` 自身，操作数内部转换挂操作数叶子 | 守住 `E32` 网格零 `UAF`/`DOUBLE_DROP` |
| **`FC-8`** | `MatchExpr` 穷尽与 `never` 分离 | 沿用 `C-2` 防线，不因单趟实例化改变 `MatchExpr`/`CatchExpr` 语义 | 违者误拒 `E0345` 或漏 `E0336` |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭 | 沿用 `C-2` 防线（`D327` 已闭环） | 稳定报 **`E0345`** |
| **`FC-10`** | 多候选关联函数单趟失败关闭 | `W.mk()` 期望收敛后筛选提供者不唯一且非两两重叠时，当场于 `e.callee.span` 报 `E0518`（由 `errReportedAt(dc, e.span)` 抑制 `E0348`）；两两重叠时不叠报 `E0518`/`E0348`；彻底不依赖 `assocAmbig`/`assocOverlap` | 稳定报 **`E0518`**，零静默放行 |
| **`FC-11`** | `NewExpr`/`ConstructExpr`/`CastExpr` 双向覆盖（后半关 `D282`/`D331`） | `NewExpr` 向操作数下推 `expected.inner` 并提交操作数与自身 `e.ty`/`e.inst.ctor`；`ConstructExpr` 求解后同步提交自身 `e.ty`、`e.inst.ctor` 并下推字段期望（含嵌套 `Vec.new()`/`SlotBuf.new()`） | `assertTyCoverage` 零 `TyCoverageError` |
| **`FC-12`** | 零模块级可变状态与探阶段零副作用 | `SolveSession` 局部分配，所有 `e.ty`/`e.inst`/`e.coerce` 经 `effect()` 受 `probing()` 屏蔽；清理 `dc.ledger` 四表及 `instUndet` 后 `probeSelfCheck` 仍 0 违例 | `E37` 0 违规、`probeSelfCheck` 0 违例 |

### 3.2 按 AST 消费点系统清点（表达式、语句、模式解构与下游分析）

1. **调用类消费点（6 条路径全集核对，架构指南 §4 第 3 步）**：
   - ① **自由函数 & 模块限定函数 `f(x)` / `m.f(x)`**：单趟 `InstCall` 按五级序求解，检 `E0346`（显式类型实参/值实参元数）、`E0515`（trait/类型集/`isExclusiveViewType`）、`FC-5`（`D122`/`D347`），一次写 `e.inst.call`、`e.inst.callParamModes` 与 `e.ty`；含 `std.mem.{swap,replace,take}` 单趟直写 `dictArgs`。
   - ② **实例方法 `x.m(args)`**：接收者定型后选提供者（固有 / trait / 内建 / 类型集 / `dyn` / 约束形参），`implArgs` + 方法级 `dictArgs` 单趟实例化并检 `implBoundFailures` + 方法 `E0515`，一次写 `e.inst.call`（含 `implId`/`recvTy`/`recvDicts`）与 `e.ty`；保留 `methodIsMutSelf` 只读下标链检查（`E0339`）。
   - ③ **类型关联函数 `T.f(args)`**：唯一候选直选并实例化；多候选按收敛后 `expected` 筛选（`FC-10`），不唯一非重叠当场 `E0518`；`Vec.{new,with_capacity,default}` 与 `SlotBuf.{new,with_capacity}` 单趟吸收外层 `expected`（含来自 `NewExpr` / `ConstructExpr` 字段的期望）并直写 `e.inst.ctor` + `e.ty` + `checkBuiltinSigBounds`。
   - ④ **枚举 / 错误变体构造 `E.V(args)` / `E.V { ... }` / 单元变体 `E.V`**：元组变体经 `CallExpr`、记录变体经 `ConstructExpr`、单元变体经 `FieldExpr` 统一单趟吸收头实参/期望/载荷实参，一次写 `e.inst.ctor` 与 `e.ty`；未定属主形参当场报 `E0345`。
   - ⑤ **运算符重载 `@operator`（二元/一元/下标/复合赋值）**：保留 `opCallOf`/`unaryOp` 单趟写入 `e.inst.opCall`；类型集内字面量操作数（`x + 1`、`x == 1`、`x < 2`、`-1`）经 `TypeSetLit` 定型为 `T`（`D308`）。
   - ⑥ **管道 `x |> f(y)`**：已在 `core/lower.ts` 降为带 `e.pipe` 的 `CallExpr`，与路径 ①～④ 走同一单趟实例化入口，保留 `isPipeMut` 检查。
2. **构造、装箱与函数值消费点**：
   - **`ConstructExpr`**：覆盖全部 4 种 `head`（`RecordHead` 结构体/枚举记录变体、`ArrayHead` 定长与 `new stack` 动态长、`ScalarHead`、`Tuple`）；泛型记录单趟提交 `e.ty` 与 `e.inst.ctor` 并向字段下推期望（`D331`），支持嵌套泛型构造与字段内 `Vec.new()`/`SlotBuf.new()`。
   - **`NewExpr`**：覆盖 `heap`/`gc`/`handle`/`arena`/`stack`；前四类剥外层 `?`/`! E` 取同域非 `dyn` 内层期望下推操作数（含 `OwnExpr` 透传），提交操作数与自身 `e.ty`（`D282`）；保留 `new stack` `W0303`/`E0310`、堆/gc 闭包捕获 `E0205`、`TreeOnly` `E0335`、`Boxable` `E0515`、`E0306`。
   - **`FieldExpr`（非调用位置）**：关联常量 `W.K` 唯一具体 impl 单趟直写 `e.inst.call.implId`（多候选当场 `E0518`）；泛型单元变体 `O.N` 单趟按期望直写 `e.inst.ctor` 与 `e.ty`（未定当场 `E0345`）；模块限定泛型函数名作值 `mod.fn` 与裸 `IdentExpr` 同规。
   - **`IdentExpr`（非 `CallExpr.callee` 位置）**：泛型函数名作值有 `TypeFn` 期望时单趟绑定、核对模态与返回并直写 `e.inst.call` 与 `e.ty = w`；无期望或非 `TypeFn` 期望时当场报 `E0345`（彻底取代 `decl_rules.ts:887-923` 整文件补扫）。
   - **`LiteralExpr` & 负整数字面量 `UnaryExpr("-")`**：在类型集泛型形参 `T` 约束下（绑定、返回、二元算术/比较、调用实参、数组/元组、四壳、可空 `T?`）全部经 `TypeSetLit` 校验并提交 `e.ty = TypeName("T")`（`D308`）。
   - **控制流四壳与比较/容器嵌套**：`if`/`match`/`catch`/`??`、元组/数组字面量将外层期望透传给内层 `CallExpr`/`ConstructExpr`/`NewExpr`/`FieldExpr`/`IdentExpr`；比较运算 `PeerEq` 绝不将占位 `TypeName("T")` 回传给泛型调用（`D347`）。
3. **语句（`Stmt`）与模式解构（`Pattern`）消费点**：
   - `ValStmt`/`VarStmt`/`AssignStmt`/`ReturnStmt`/`DivergeExpr("return")`：向外层期望下推至 `NewExpr`/`ConstructExpr`/`CallExpr`/泛型函数值/单元变体；
   - `ExprStmt` / 丢弃块尾：对未定泛型调用（如 `nn();`）、多候选关联函数（`W.mk();`）、无期望泛型函数名作值（`id;`）单趟当场失败关闭报 `E0345`/`E0518`；`D318` 语句位（`<T: A | B>` 上 `T.mk(1)`）若统一收口报 `E0348` 按预警单列说明（不关闭 `D318`）；
   - `ForStmt`：迭代源为泛型调用或 `Vec.new()` 等受 `ForStmt` 约束或单趟未定报 `E0345`，保留 `iterFn`/`itemTy`/`secondTy`；
   - `MatchExpr` / `IsTestExpr`：被测表达式先单趟实例化定型（如 `match id(x) { ... }`、`match Bag { items: Vec.new(), n: 1 } { ... }`），再交 `checkPattern` / `checkExhaustive`（保留 `PatternLiteral.ty` 与 `E0337`）。
4. **下游分析与后端消费点（零契约破坏）**：
   - `verify/decl_check/post_inst.ts`：单次 AST 遍历 `walkInstAndOps` 直接消费 `e.inst?.call`、`e.inst?.ctor` 与泛型算符，复查 `E0305`/`E0340`/`E0515`；因未定调用/构造不写入 `e.inst`，天然零占位误查；
   - `verify/ty_coverage.ts`：`D282`/`D331` 消除后覆盖率恒 100.0%；
   - `verify/borrow_cfg/build.ts` & `verify/ownership_checker.ts`：只读 `e.ty`、`e.coerce`、`e.inst?.ctor`（`build.ts:326`）；
   - `verify/gc/gc_cycle_graph.ts` & `backend/lower/`：只读 `e.ty`、`e.inst?.{call,ctor,callParamModes}`；
   - `verify/effect_inferencer.ts`：只读 `e.inst?.{call,opCall}`；
   - `backend/js/gen.ts`：只读 `e.ty`（含 `D308` 落 `T` 走 `rt.litForType`）、`e.coerce`、`e.inst?.{call,ctor,binop}`。

---

## 4. 探针维度、语料锁与撤回变异计划

### 4.1 正反例语料与专项单测规划（先红后绿，一分支一文件）

| 维度 | 新增文件 / 位置 | 验证内容与期望 |
| :--- | :--- | :--- |
| **`D282` 正例** | `compiler/tests/spec_corpus/E0345/E0345-P122.jn`（或按语料归类放对应目录） | `new heap Vec.new()`、`new gc Vec.new()`、`new handle Vec.new()`、`new heap SlotBuf.new()`、`new heap Vec.with_capacity(4)`、`new heap Vec.default()` 零诊断通过且 `jrt` 实跑断言长度与元素 |
| **`D331` 正例** | `compiler/tests/spec_corpus/E0345/E0345-P123.jn` | `Bag<i64> = Bag { items: Vec.new(), n: 1 }`、嵌套泛型 `Outer { inner: Bag { items: Vec.new(), n: 2 } }`、泛型枚举记录变体 `E.V { items: Vec.new() }`、`new heap Bag { items: Vec.new(), n: 3 }` 零诊断通过且 `jrt` 实跑断言结果 |
| **`D308` 正例 + `E47` AST 断言** | `compiler/tests/spec_corpus/E0345/E0345-P124.jn` + `compiler/tests/sema/solver_tests.ts`（`E47` 新增测试） | `<T: Numeric>`（`x + 1`、`x == 1`、`x < 2`）、`<T: Float>`（`x.total_cmp(1)`）、`<T: SF>`（`val neg: T = -1`、`[1, x]`、`if c { 1 } else { x }`）：语料零诊断且 `jrt` 按 `i64`/`u8`/`f64`/`f32` 全实例化实跑；`E47` 直接检查 Core AST 每个 `LiteralExpr("1").ty` 精确为 `TypeName("T")`（非 `i64`）并跑 `jrt` 校验 |
| **`D347` 反例（一分支一文件）** | `compiler/tests/spec_corpus/E0345/E0345-N433.jn`（`f1`: `id(null) == null`）<br>`E0345-N434.jn`（`f2`: `id(null) == 5`）<br>`E0345-N435.jn`（`f3`: `id(null) == o`，`o: i64?`） | 3 个独立文件各自精确报 1 条 `E0345`（附 `NULL_ARG_FIX`），且**不叠报 `E0312`**；对照显式 `id<i64?>(null) == o` 合法 |
| **`D41` / `FC-10` 回归锁** | 复用既有 `E0518-N1`/`P1`/`P2`、`E0305`/`E0340`/`E0515` 与泛型函数作值语料，必要时在 `E47` 补单趟 `InstCall` 多候选/重叠/泛型函数作值（含 `mod.fn`）单测 | 验证无四表后行为与 `solver_diff` 100% 等价 |

### 4.2 五刀撤回变异计划（设计卡 §5.4 `M3-1`～`M3-5`，G4 在导出副本实测）

| 编号 | 撤回内容（每刀只改一处） | 预期精准变红门禁 / 用例 |
| :-: | :--- | :--- |
| **`M3-1`** | 撤回 `NewExpr` 向操作数下推 `expected.inner`（回归 `D282`） | `D282` 新增正例语料与 `d282_heap_vec_new.jn` 变红（`TyCoverageError`） |
| **`M3-2`** | 撤回 `ConstructExpr` 提交自身 `e.ty`（回归 `D331`） | `D331` 新增正例语料与 `k01_generic_struct_vecnew.jn` 变红（`TyCoverageError`） |
| **`M3-3`** | 撤回 `TypeSetLit` 将 `?int` 绑定为 `T`（改回落 `i64`，回归 `D308`） | `E47` `solver_tests.ts` 新增 `D308` AST 断言专项单测变红 |
| **`M3-4`** | 撤回 `InstCall` 多候选关联函数当场报 `E0518` | `E0518` 语料（`E0518-N1.jn`）变红 |
| **`M3-5`** | 撤回 `FC-5` 比较位泛型 `null` 实参禁自绑定与 `D122` 报 `E0345`（回归 `D347`） | `D347` 新增 3 条反例语料（`E0345-N433`～`N435`）变红（零诊断误收） |

---

## 5. `impact-predict` 预测清单

经全仓 `git grep` 扫描与基线实测（`HEAD = afd58652`），预期 `impact_scan.ts` 全部可比文件中发生诊断变化的文件如下：

- `expected_new_accept`（3 个，按第 0 步核对补充第 1 条补齐 `b05_generic_struct_vec.jn`）：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/d282_heap_vec_new.jn`：基线抛 `TyCoverageError`（`CallExpr` 缺 `ty`）→ 修复 `D282` 后零诊断通过；
  - `docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/k01_generic_struct_vecnew.jn`：基线抛 `TyCoverageError`（`ConstructExpr` 缺 `ty`）→ 修复 `D331` 后零诊断通过；
  - `docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn`：基线抛 `TyCoverageError`（`ConstructExpr@12:22`，与 `k01` 同根 `D331`）→ 修复 `D331` 后零诊断通过；
- `expected_other_change`（4 个，含 1 个 `D347` + 3 个 `D318` 预警）：
  - `docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn`：基线仅对照 `f4` 报 `E0345 ×1` → 修复 `D347`（`Q1=A`）后 `f1`～`f4` 报 `E0345 ×4`；
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-28_d298_typeset_sig_spec_acceptance_probes/d318b_assoc_stmt.jn`、`docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/bad_stmt.jn`、`docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_stmt.jn`：设计卡 §5.1 第 4 项预警的不同根 `D318` 语句位探针（基线抛 `TyCoverageError`，单趟实例化收口后可能转为失败关闭 `E0348`；无论是否命中均**不关闭 `D318`**，实施后按实测在日志注记）；
- `expected_new_reject`（0 个）：全仓现有可比文件中无新增拒绝（`E0345-P44`/`P48`/`P97`、`W0304-P2`/`P5` 中 `f(null) == ...` 经逐文件核实均为非泛型具体 `T?` 形参函数）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_builtin_size_index_faults_probes/d282_heap_vec_new.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/k01_generic_struct_vecnew.jn"
  ],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-28_d298_typeset_sig_spec_acceptance_probes/d318b_assoc_stmt.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/bad_stmt.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_stmt.jn"
  ]
}
```

---

## 待用户裁定项

无。

> 依据：切片 C 全部语义取舍（`Q1=A`、`Q2=A`、`Q3=A`）与 4 单拆分已在权威设计卡 `v3`（`0c416d2d`）及 `B-20261205-slice-c-solver` 批次计划中拍板；本单第 0 步触点扫描未发现新的规范空白、矛盾或范围变更需求。

## 请验收线确认项

1. **`D390`、`D388`、`D389` 不并入 `C-3`（按 SOP §4.3 维持交接单闭环范围）**：
   - 依据：`D390`（`C-2` 二轮复核登记的移位量浮点壳诊断码漂移）位于 `solver.ts:2726-2732` `solveBinaryOperandsInfer` 移位分支，与 `C-3` 的单趟实例化 / `D41` 四表 / `TypeSetLit` 属于不同触点，且其 4 个留出探针（`rework2/T01`～`T04`）不在 `C-3` 交接单 §3 第 2 条规定的白名单内；`D388`/`D389` 为基线既有独立根因。因此 `C-3` 不混修此 3 项，留待 `C-4` 或后续清债单处理。请核对线确认该范围口径。
2. **`D318` 语句位 3 个历史探针预列入 `impact-predict` 的 `expected_other_change`**：
   - 依据：权威设计卡 §5.1 第 4 项与交接单 §1 第 5 条已明确预警不同根 `D318` 语句位可能由 `TyCoverageError` 转为失败关闭 `E0348`；实测仓库中共有 3 个对应探针文件（`d318b_assoc_stmt.jn`、`d318_check/bad_stmt.jn`、`d318_check/ok_stmt.jn`）。预列入 `expected_other_change`（且若实施期实际未变化，`preflight.ts:968` 仅输出提示不失败；无论是否变化均**不关闭 `D318`**）。请核对线确认该预测口径。
3. **一并清理 `dc.ledger.instUndet` 侧信道与 `solver.ts:1495,1505` 局部变量 `callInst` 改名**：
   - 依据：`dc.ledger.instUndet` 仅服务于旧 `instantiateSig` → `noteCall`/`noteCtor` 的占位掩码传递，随四表退役改为函数返回值可彻底消除该侧信道及 `probe_guard.ts` 对应监控；`solver.ts:1495,1505` 的局部变量 `const callInst: CallInst` 命中交接单 §3 第 1 条门禁正则，改名为 `ci` 可确保 `git grep` 严格 0 命中。请核对线确认。

---

## 6. 实施记录与提交态实测验证（G2 先红后绿 → G4 提交态全绿）

### 6.1 提交记录与修复性质

| 提交 | 内容 | 修复性质 |
| :--- | :--- | :--- |
| `530697ce` | 第 0 步触点扫描、设计卡摘要与 `impact-predict` | 规划文档 |
| `a6592a4d` | 切片 C-3 实施主体：单趟实例化切入、`D41` 四张跨趟归并表（`callInst`/`ctorInst`/`assocAmbig`/`assocOverlap`）及 `instUndet`/`noteCall`/`noteCtor`/`mergeArgs`/`notePrio` 彻底退役、`decl_rules.ts` 延后结算与泛型函数值补扫删除、`post_inst.ts` 改单趟遍历 Core AST `e.inst`、`probe_guard.ts` 清理、`FC-11`（关 `D282`/`D331`）、`FC-5`（`Q1=A` 关 `D347`）、`FC-10` 多候选 `E0518`、`TypeSetLit`（关 `D308`）、语料 `E0345-P122..P124` / `E0345-N433..N435`、`E47` #42/#43、批次 fuzz 种子 `464971006`、`docs/ledger/compiler.md` 状态轨迹更新及 `impact-predict` 补 `b05_generic_struct_vec.jn` | 根本解决 |
| `fb2cfc51` | 管道 `iter` 流源早退分支跳过静态泛型函数名（含 `modFnOf`）作值检查（修复 `impact_scan` 检出的 `r06b_pipe_range_char.jn` 误报 `E0345`） | 根本解决 |
| `78143758` | `context.ts` 拆分顶层裸外域占位 `isForeignPlaceholder` 与递归嵌套外域占位 `hasForeignPlaceholder`；`check.ts` 比较运算 `checkBinaryCompat`/`BinaryExpr` 对含嵌套外域占位操作数按对侧具体类型下推期望（支持 `sp == SlotPut.Placed(0)` 且保持 `Boxy<T>.sz` 不多报 `E0348`）；对齐 `compiler/tests/builtins/run_tests.ts:1385`（T26）无约束 `SlotPut.Placed(0) == SlotPut.Placed(0)` 为显式标注 `val sp: SlotPut<i64> = SlotPut.Placed(0); assert(sp == SlotPut.Placed(0))` | 根本解决 + 既有测试对齐 |

### 6.2 G2 先红后绿记录（编码前基线 `65700769` 实测）

1. **新增语料锁 6 条（一分支一文件，先红 → 提交态全绿 6/6）**：
   - `compiler/tests/spec_corpus/E0345/E0345-P122.jn`（`D282` 正例：`new heap/gc/handle Vec.new()`、`new heap SlotBuf.new(4)`、`Vec.with_capacity(4)`、`Vec.default()` + `test` 实跑断言）：基线抛 **`TyCoverageError`**（红）→ 提交态零诊断且 `jrt` 跑通（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-P123.jn`（`D331` 正例：`Bag<i64> = Bag { items: Vec.new(), n: 1 }`、嵌套 `Outer`、`new heap Bag`、泛型枚举记录变体 `Holder.Full` + `test` 实跑断言）：基线抛 **`TyCoverageError`**（红）→ 提交态零诊断且 `jrt` 跑通（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-P124.jn`（`D308` 正例：`<T: Numeric>`/`<T: Float>`/`<T: SF>` 涵盖 `x+1`/`x==1`/`x<2`/`x.total_cmp(1)`/`-1`/`[1, x]`/`if` + `test` 跨 `i64`/`u8`/`f64`/`f32` 实跑断言）：基线 `LiteralExpr.ty` 落 `i64`/`f64` → 提交态零诊断、`LiteralExpr.ty = T` 且 `jrt` 跑通（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-N433.jn`（`D347 f1`：`id(null) == null`）：基线零诊断误收（红）→ 提交态精确报 `E0345`、0 `E0312`（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-N434.jn`（`D347 f2`：`id(null) == 5`）：基线零诊断误收（红）→ 提交态精确报 `E0345`、0 `E0312`（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-N435.jn`（`D347 f3`：`id(null) == o`，`o: i64?`）：基线零诊断误收（红）→ 提交态精确报 `E0345`、0 `E0312`（绿）。
2. **`E47` 单测新增 2 项（`compiler/tests/sema/solver_tests.ts` #42、#43，先红 → 43/43 绿）**：
   - #42（`D308` 端到端 Core AST + `jrt` 断言）：断言类型集泛型体内全部 9 处数值字面量节点 `e.ty === TypeName("T")` 并实跑 `jrt`；基线实测 `LiteralExpr.ty` 为 `i64`（红）→ 提交态全为 `TypeName("T")` 且 `jrt` `pass`（绿）；
   - #43（`D347` 端到端）：断言 `f1`/`f2`/`f3` 各报 `E0345` 且零 `E0312`；基线均 0 诊断（红）→ 提交态全过（绿）。

### 6.3 G4 提交态实测结果（基于已入账代码提交 `78143758`）

| 门禁 / 验证项 | 实测命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| **`D41` 四表清零门禁** | `git grep -nE 'callInst\|ctorInst\|assocAmbig\|assocOverlap\|noteCall\(\|noteCtor\(' compiler/src/verify/decl_check/` | **0 处命中**（从 59 处清零；`mergeArgs`/`notePrio`/`Noted`/`putCallInst`/`putCtorInst`/`notePh`/`instUndet` 同样 0 命中） |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `78143758`，耗时 674.0s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（含 `E9` 语义/内建全绿、`E16` 3,120/3,120、`E19` `tsc` 0 错误、`E23`/`E24` 健全性 0/0、`E27` 1,206 格异常 0、`E28` 异常 0、`E29` 960 格异常 0、`E31` 21/21 含全语料 `probeInvariantCheck`、`E32` 3,143/3,143、`E33` 1,145/1,145、`E34` 3,231 单元 capability 跳过 0、`E36` `ty_audit --gate` 7,733 单元 / 697,255 次求值 / 写入冲突 **0** / 覆盖率 **100.0%**、`E37` `state_guard` 16/16 0 违规、`E38` 3/3、`E47` 43/43） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致**（零改动 `docs/design/specs/`） |
| **全仓影响扫描** | `impact_scan`（经 `verify`） | **✅ PASS，预测外变化 0 处**：精确命中 `expected_new_accept` 3 文件（`d282_heap_vec_new.jn`、`k01_generic_struct_vecnew.jn`、`b05_generic_struct_vec.jn` 均由 `TyCoverageError` → 零诊断通过）与 `expected_other_change` 1 文件（`d347_generic_null_cmp.jn` 由 1 条 → 4 条 `E0345`，0 `E0312`）；3 个 `D318` 预警文件保持不变（见下节） |
| **本批次新种子 Fuzz** | `cd compiler && node tools/fuzz.ts --n 3000 --seed 464971006 --show 0` | 变异体 1,992（跳过 1,008），接受 314（干净 231，未验证 83），拒绝 1,678，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，R5b = 0，参考执行 390,336 步（已登记至本批次 `fuzz_seeds.json`） |
| **`patch_census` 自动实跑** | `python3 docs/tests/patch_census.py compiler`（经 `verify`） | **全仓 `S=78 F=29 T=5(-4) R=243(-19) W=127 K=47 G=12`**；**`decl_check*` `T: 4 → 0`（彻底归零，达设计卡 §5.3 最优目标 `≤ 5`）**、`R` 净减 19、`K=0`、`S`/`F`/`W`/`G` 零增 |
| **离线双树全量逐节点对拍** | `cd compiler && node tools/solver_diff.ts --base 91dd994c --fuzz-seed 464971006 --fuzz-n 3000 --show 200` | 全 7 集合 **12,985 单元、339,818 Core 节点**：`k0`(79)、`library`(23)、`benchmarks`(51)、`grid`(3,143) **全部 0 差异**；`spec_corpus`(3,136) **0 诊断差异**；`matrix`(4,561) **0 诊断差异**；`fuzz`(1,992) 仅 5 条诊断差异（均为新增 `D282`/`D347` 语料变异体 `fuzz/01112` 与 `fuzz/02040,02119,02185,02263`）；全部 168 处节点差异 100% 精确归属 4 类：① `D308` 白名单 17 处（`spec_corpus` 11 / `matrix` 1 / `fuzz` 5）；② `D282`/`D331` 白名单 4 处（`spec_corpus` 2 / `matrix` 1 / `fuzz/01112` 1）；③ `D347` 白名单 4 处（`fuzz` 4）；④ 单趟实例化 + 退役 `D41` 必然净化 143 处（全 0 诊断差异：单趟 `CallExpr.ty` 不再残留旧两趟未替换占位 `T`/`K`/`V` 81 处；退役 `D41` 后已报 `E0345` 的未定反例不再写入含未定占位 `[T]` 的 `e.inst` 62 处） |

#### `D318` 语句位预警与 `b05_generic_struct_vec.jn` 实测单列（核对补充答复落实）

1. **`docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn`（与 `k01` 同根 `D331`）**：在 `78143758` 上 `jenny check` 实测 **0 诊断通过**（已列 `expected_new_accept`，无剩余诊断）。
2. **`D318` 语句位 3 个历史探针（红线核查，不关闭 `D318`）**：
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-28_d298_typeset_sig_spec_acceptance_probes/d318b_assoc_stmt.jn`：仍抛 `TyCoverageError`（`CallExpr@6:28`，与基线完全一致）；
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/bad_stmt.jn`：仍抛 `TyCoverageError`（`CallExpr@5:28`，与基线完全一致）；
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_stmt.jn`：仍抛 `TyCoverageError`（`CallExpr@5:34`，与基线完全一致）；
   - 结论：严守第 0 步核对补充确认项 2 红线，未触碰 `D318` 提供者分支，**不关闭 `D318`**。

### 6.4 失败关闭防线 `FC-1`～`FC-12` 精确 `文件:行号` 回填（`78143758`）

| 编号 | 防线名称 | 提交态 `文件:行号` |
| :-: | :--- | :--- |
| **`FC-1`** | 零 `InferVar` / 未定占位泄露入 Core AST | [`solver.ts:1925`](../../../compiler/src/verify/decl_check/solver.ts#L1925)（`assertNoInferVar`）、[`context.ts:306-346`](../../../compiler/src/verify/decl_check/context.ts#L306-L346)（`reportUndetInst` / `isForeignPlaceholder` / `hasForeignPlaceholder`，未定不写 `e.inst` 且屏蔽裸外域占位写入 `e.ty`） |
| **`FC-2`** | 单节点单次提交与无跨趟表遍历 | [`solver.ts:1995-2082`](../../../compiler/src/verify/decl_check/solver.ts#L1995-L2082)（`commitSession`）、[`context.ts:292-304`](../../../compiler/src/verify/decl_check/context.ts#L292-L304)（`writeCallInst`/`writeCtorInst` 直写 AST，零跨趟表）、[`post_inst.ts:934-1003`](../../../compiler/src/verify/decl_check/post_inst.ts#L934-L1003)（`settlePostInstantiations` → `walkInstAndOps` 单趟遍历 AST `e.inst`）；`E36 ty_audit --gate` 冲突 0 |
| **`FC-3`** | `Fixed(Int) ⊔ Free(?float)` 禁宽化 `f64` 稳定报 `E0313` | [`solver.ts:639-645`](../../../compiler/src/verify/decl_check/solver.ts#L639-L645)（`bindNumericVarToFixed`）、[`solver.ts:896-906`](../../../compiler/src/verify/decl_check/solver.ts#L896-L906)（`bindNumericClassToFixed`） |
| **`FC-4`** | 无自然型字面量必报 `E0312` 且与实体级错误零叠报 | [`solver.ts:480-495`](../../../compiler/src/verify/decl_check/solver.ts#L480-L495)（`hasNaturalType`）、[`solver.ts:1885`](../../../compiler/src/verify/decl_check/solver.ts#L1885)（Phase 2c）、[`check.ts:1441-1445`](../../../compiler/src/verify/decl_check/check.ts#L1441-L1445)（左操作数报非 `E0312` 错误时右侧免级联 `E0312`，`null == null` 照旧两侧各报 `E0312`） |
| **`FC-5`** | `?null`/`?opt_*` 禁参与泛型推断，比较位泛型 `null` 报 `E0345`（`Q1=A`，关 `D347`） | [`operators.ts:124-129,167,210`](../../../compiler/src/verify/decl_check/operators.ts#L124-L129)（`instantiateSig` 禁外域占位自绑定）、[`synth.ts:650-658`](../../../compiler/src/verify/decl_check/synth.ts#L650-L658)（抑制未定裸外域占位泄露）、[`check.ts:508-510,1441-1445,1518-1520`](../../../compiler/src/verify/decl_check/check.ts#L1441-L1445)、[`solver.ts:812,918,1407,2557`](../../../compiler/src/verify/decl_check/solver.ts#L812) |
| **`FC-6`** | 丢弃位严格复位防漏检 | [`check.ts:1984-1998`](../../../compiler/src/verify/decl_check/check.ts#L1984-L1998)（`CastExpr`）、`collectShell` 三态 `ShellContext`（承接 `C-2`） |
| **`FC-7`** | 转换链 `coerce` 仅挂叶子，不挂壳节点 | `collectShell` 与 `checkNode` 臂叶子下推（承接 `C-2`；`E32` 3,143/3,143 全绿） |
| **`FC-8`** | `MatchExpr` 穷尽与 `never` 分离；`CatchExpr` 取成功解包型 | `patterns.ts` `checkExhaustive`、`synth.ts` `matchExhaustive`（承接 `C-2`） |
| **`FC-9`** | 非引用一元 `*` 强制失败关闭（`D327`） | [`check.ts:1113`](../../../compiler/src/verify/decl_check/check.ts#L1113)（承接 `C-2`） |
| **`FC-10`** | 多候选关联函数单趟失败关闭（当场 `E0518`、重叠不叠报） | [`call_sig.ts:692-710`](../../../compiler/src/verify/decl_check/call_sig.ts#L692-L710)（`sigOf` 多候选过滤与 `overlappingProviders`）、[`check.ts:505,1516`](../../../compiler/src/verify/decl_check/check.ts#L505)、[`solver.ts:1314`](../../../compiler/src/verify/decl_check/solver.ts#L1314) |
| **`FC-11`** | 泛型构造 / `NewExpr` / `.as<T>()` 壳接收者双向覆盖（关 `D282`/`D331`） | [`check.ts:871-889,2249-2253`](../../../compiler/src/verify/decl_check/check.ts#L871-L889)（`NewExpr` 下推内层期望，关 `D282`）、[`call_sig.ts:837-858`](../../../compiler/src/verify/decl_check/call_sig.ts#L837-L858)（`Vec`/`SlotBuf` 构造返回精确实例化 `TypeName`）、[`check.ts:1700-1719`](../../../compiler/src/verify/decl_check/check.ts#L1700-L1719)（`ConstructExpr` 单趟提交 `e.inst.ctor` 与缺失/含占位 `e.ty`，关 `D331`）、[`synth.ts:714-718`](../../../compiler/src/verify/decl_check/synth.ts#L714-L718)、[`post_inst.ts:963-1002`](../../../compiler/src/verify/decl_check/post_inst.ts#L963-L1002)（`walkInstAndOps`） |
| **`FC-12`** | 探阶段零副作用与零模块级状态 | [`probe_guard.ts:27-71`](../../../compiler/src/verify/decl_check/probe_guard.ts#L27-L71)（移除已退役四表与 `instUndet` 监控，`E31` 全语料 `probeInvariantCheck` 0 违例）、`E37 state_guard` 16/16 0 违规 |
| **`TypeSetLit`（`D308`）** | 类型集泛型体内数值字面量提交为 `TypeName("T")` | [`literals.ts:35-44`](../../../compiler/src/verify/decl_check/literals.ts#L35-L44)（`literalTyOf`）、[`solver.ts:530,630,1795`](../../../compiler/src/verify/decl_check/solver.ts#L530)；`gen.ts` 零改动原生兼容，`E47` #42 锁死 |

### 6.5 导出副本五刀撤回变异实测（设计卡 §5.4 `M3-1`～`M3-5`，在 `git archive a6592a4d` 临时副本执行并清理）

| 变异编号 | 撤回内容 | 实测变红结果 |
| :-: | :--- | :--- |
| **`M3-1`** | 撤回 `check.ts` `checkNewExprRules` 中 `NewExpr` 向操作数下推 `innerWant`（置 `innerWant = null`） | **`E0345-P122.jn`（`rc=1`）与 `d282_heap_vec_new.jn`（`rc=1`）全部变红**：均抛 **`TyCoverageError`**（5 个 / 1 个 `CallExpr` 缺 `ty`） |
| **`M3-2`** | 撤回 `check.ts` `ConstructExpr` 提交自身 `e.ty`（移除 `if (e.ty === undefined \|\| tyHasOpaque(e.ty)) commitTy(...)`） | **`E0345-P123.jn`（`rc=1`）、`k01_generic_struct_vecnew.jn`（`rc=1`）与 `b05_generic_struct_vec.jn`（`rc=1`）全部变红**：均抛 **`TyCoverageError`**（4 个 / 1 个 / 1 个 `ConstructExpr` 缺 `ty`） |
| **`M3-3`** | 撤回 `literals.ts` `literalTyOf` 中类型集 `TypeSetLit` 分支（改回落 `i64`/`f64`） | **`E47` `solver_tests.ts` #42 立即变红**（`rc=1`，`AssertionError`: `actual: 'i64' !== expected: 'T'`） |
| **`M3-4`** | 撤回 `call_sig.ts` 多候选关联函数当场报 `E0518` | **`E0518-N1.jn`（`spec_corpus --only E0518`）变红**（`rc=1`：期望 `E0518`，实得 `E0348`，缺 `E0518`） |
| **`M3-5`** | 撤回 `FC-5` 比较位泛型 `null` 实参禁自绑定与未定占位拦截（`operators.ts` 允许 `T := T` 自绑定 + `synth.ts`/`check.ts`/`context.ts` 放行未定占位） | **`E0345-N433.jn`（f1）、`E0345-N434.jn`（f2）、`E0345-N435.jn`（f3）与 `d347_generic_null_cmp.jn` 全部退化为 `rc=0` 零诊断误收（全红）**；另实测仅撤回 `operators.ts` 单处时仍由 `reportUndetInst` 二层守住，构成纵深防御 |

### 6.6 没做 / 交接给后续切片

1. 显式工作栈去递归（`D139`）与最终性能/内存对照基准实测留待 **`C-4`** 收尾单；
2. 不同根台账 `D390`、`D388`、`D389`、`D318`（3 探针维持原状未关闭）、`D381`、`D313`、`D293`、`D249`、`D250` 均未触碰；
3. `docs/ledger/compiler.md` 中 `D41`/`D282`/`D308`/`D331`/`D347` 已推进至“已修，待独立验收”，待独立验收通过后由验收线落“已验收”。

---

## 7. 返工记录与提交态实测验证（返工 1 → G4 提交态全绿）

### 7.1 返工提交记录与修复性质

| 提交 | 内容 | 修复性质 |
| :--- | :--- | :--- |
| `de5e3827` | 彻底删除基于名字猜测的 `isForeignPlaceholder`/`hasForeignPlaceholder`，改为由 `instantiateSig` 返回的 `undet` 掩码（`context.ts` `retUsesUndet` + `isBareUndetParam`）在 `call_sig.ts`/`operators.ts` 精确标出 `SigResult.retHasUndet` 并屏蔽裸未定形参向调用方作用域泄露；`synth.ts`/`check.ts` 统一按 `retHasUndet` / `isUndetCall` 拦截同名调用方类型形参自绑定（修复 `c12`、`c14`、`c16`）；`check.ts` 对称免除 `null == id(null)` 左侧 `E0312` 叠报（`FC-4` 顺序对称）；新增单分支语料 7 条（`E0345-N436`～`N441`、`E0345-P125`）与 `E47` #44 | 根本解决 |
| `bd30abe1` | 恢复 `call_sig.ts` `BumpArena` 泛型方法分支免标 `retHasUndet`（修复 `impact_scan` 检出的 `h02_slice.jn` 与 `h06_arena.jn` 两处 `empty_slice()` 回归）并向 `docs/ledger/compiler.md` `D347` 追加返工轨迹 | 根本解决 |
| `9d84a6fb` | 将 `BinaryExpr` 规则检查抽离为独立函数 `checkBinaryExprRules` 并在 `checkRules` 中直接分派（修复 `E38` `add500` 左深 500 层二元树沿 1,800 行 `checkRulesAt` 巨栈帧递归触发的 V8 栈溢出） | 根本解决 |
| `3b11b41f` | 为 `checkRules` 中的 `BinaryExpr` 直分派补齐 `shellOf(e) === null` 守卫以保留 `??` 控制流壳路径（修复 `impact_scan` 检出的 4 处 `??` 探针回归） | 根本解决 |

### 7.2 返工 G2 先红后绿记录（返工前提交 `78143758` 实测）

1. **新增单分支 `spec_corpus` 语料锁 7 条（先红 → 提交态全绿 7/7）**：
   - `compiler/tests/spec_corpus/E0345/E0345-N436.jn`（`c12` 同名 `<T>` 调用方内 `wrap(null) == null`，`expect: E0345`）：返工前零诊断误收（红）→ 提交态精确 1 条 `E0345`（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-N437.jn`（`c14` 同名 `<T>` 调用方内 `wrap(null) == wrap(null)`，`expect: E0345`）：返工前误报 `E0339` 漏 `E0345`（红）→ 提交态精确 2 条 `E0345`、0 `E0339`（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-N438.jn`（`a02` 语句位裸泛型函数名 `gid`，`expect: E0345`，锁 `ME1`）：提交态精确 `E0345`，撤回 `ME1` 即退化为 `OK`（红）；
   - `compiler/tests/spec_corpus/E0345/E0345-N439.jn`（`a01` 无标注 `val g = gid`，`expect: E0311, E0345`，锁 `ME1`）：提交态精确 `E0311, E0345`，撤回 `ME1` 即缺 `E0345`（红）；
   - `compiler/tests/spec_corpus/E0345/E0345-N440.jn`（`a13` 语句位模块限定泛型函数名 `std.mem.replace`，`expect: E0345`，锁 `ME2`）：提交态精确 `E0345`，撤回 `ME2` 即退化为 `OK`（红）；
   - `compiler/tests/spec_corpus/E0345/E0345-N441.jn`（`c01 f1` `null == id(null)`，`expect: E0345`）：返工前叠报 `E0312, E0345`（红）→ 提交态精确 1 条 `E0345`、0 `E0312`（绿）；
   - `compiler/tests/spec_corpus/E0345/E0345-P125.jn`（`a14` `val g: fn(mut i64, own i64) -> i64 = std.mem.replace` + 可运行 `test`）：提交态零诊断且 `jrt` 跑通（绿）。
2. **`E47` 单测新增 #44（`compiler/tests/sema/solver_tests.ts`，先红 → 44/44 绿）**：
   - 精确断言 `c12`（1× `E0345`）、`c13`（1× `E0345`）、`c14`（2× `E0345`/0 `E0339`）、`c15`（2× `E0345`/0 `E0339`）、`c16` `f1`～`f3`（各 1× `E0345`/0 `E0312`/0 `E0339`）、`c01` `f1`/`f2`（各 1× `E0345`/0 `E0312`）及 `c07`/`c17`/`c19`（0 诊断）；返工前 `c12` 0 诊断失败（红）→ 提交态 44/44 全绿。

### 7.3 返工 G4 提交态实测结果（基于已入账代码提交 `3b11b41f`）

| 门禁 / 验证项 | 实测命令 | 提交态实测结果 |
| :--- | :--- | :--- |
| **`D41` 四表与名字猜测清零** | `git grep -nE 'callInst\|ctorInst\|assocAmbig\|assocOverlap\|noteCall\(\|noteCtor\(' compiler/src/verify/decl_check/` 及 `git grep -nE 'isForeignPlaceholder\|hasForeignPlaceholder' compiler/src/` | **全部 0 处命中** |
| **主控统一自检** | `node tools/orchestrator.ts verify` | **✅ 通过（提交 `3b11b41f`，耗时 394.4s，已由主控入账）** |
| **全量回归（47 项）** | `cd compiler && node tools/regress.ts`（经 `verify`） | **47 / 47 全部通过**（含 `E16` 3,127/3,127、`E19` `tsc` 0 错误、`E23`/`E24` 健全性 0/0、`E36` 写入冲突 0、`E37` 16/16、`E38` 3/3 全部在 CPU 阈值内、`E47` 44/44） |
| **回归目录一致性** | `cd compiler && node tools/regress.ts --catalog`（经 `verify`） | **一致** |
| **全仓影响扫描** | `impact_scan`（经 `verify`） | **✅ PASS，预测外变化 0 处** |
| **`patch_census` 自动实跑** | `python3 docs/tests/patch_census.py compiler`（经 `verify`） | **全仓 `S=78 F=29 T=5(-4) R=243(-19) W=127 K=47 G=12`**（`decl_check*` `T=0`、`R -19`，返工零新增补丁） |
| **关键验收探针复测（13 文件）** | `node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/<probe>` | `c01`: 2× `E0345`（0 `E0312`）；`c12`/`c13`: 1× `E0345`；`c14`/`c15`: 2× `E0345`（0 `E0339`）；`c16`: 3× `E0345`（0 `E0312`/0 `E0339`）；`c07`/`c17`/`c19`/`a14`: **0 诊断通过**；`a01`: `E0311` + `E0345`；`a02`: 1× `E0345`；`a13`: 1× `E0345` |

### 7.4 返工导出副本 4 刀撤回变异实测（在 `git archive 3b11b41f` 临时副本执行并清理）

| 变异编号 | 撤回内容 | 实测变红结果 |
| :-: | :--- | :--- |
| **`ME1`** | 撤回 `check.ts:1957` `IdentExpr` 无期望泛型函数名作值报 `E0345` | **`E0345-N438.jn` 退化为 `OK`、`E0345-N439.jn` 退化为 `E0311`（缺 `E0345`），双双变红** |
| **`ME2`** | 撤回 `check.ts:1931` `FieldExpr` 模块限定泛型函数名作值报 `E0345` | **`E0345-N440.jn` 退化为 `OK`（缺 `E0345`），立即变红** |
| **`MR1`** | 撤回 `context.ts:339` `retUsesUndet` 掩码判定（恒返回 `false`） | **`E0345-N436.jn` 退化为 `OK`（误收）、`E0345-N437.jn` 退化为 `E0339`（漏 `E0345`）、`E47` #44 变红** |
| **`MR2`** | 撤回 `check.ts:1222` `lOperand` 对称免报 `E0312`（改为 `operand`） | **`E0345-N441.jn` 退化为 `E0312,E0345`（左侧叠报 `E0312`）、`E47` #44 变红** |

### 7.5 返工涉及的 FC 防线更新行号（`3b11b41f`）

- **`FC-1`**：[`context.ts:323-354`](../../../compiler/src/verify/decl_check/context.ts#L323-L354)（`isBareUndetParam` / `retUsesUndet`，彻底取代原按名猜测 `isForeignPlaceholder`/`hasForeignPlaceholder`）
- **`FC-4`**：[`check.ts:1222-1228`](../../../compiler/src/verify/decl_check/check.ts#L1222-L1228)（`lOperand`/`rOperand` 两侧对称：任一侧为未定泛型调用时，对侧字面量均免叠报 `E0312`）
- **`FC-5`**：[`operators.ts`](../../../compiler/src/verify/decl_check/operators.ts)（`instantiateSig` 返回 `undet` 掩码 + `memberCallSig` 产出 `retHasUndet`）、[`call_sig.ts`](../../../compiler/src/verify/decl_check/call_sig.ts)（各泛型调用分支按 `retUsesUndet`/`isBareUndetParam` 产出 `retHasUndet` 并屏蔽裸未定形参）、[`synth.ts:652-667`](../../../compiler/src/verify/decl_check/synth.ts#L652-L667)（按 `sg.retHasUndet` 拦截未定返回）、[`check.ts:507,669-670,717-734,956,1241,1248,1538,1931,1957`](../../../compiler/src/verify/decl_check/check.ts#L669-L670)

---

## 需留意事项（告知）

1. **`compiler/tests/builtins/run_tests.ts:1385`（P31-2 T26）测试样本对齐**：原测试第 1385 行写有 `assert(SlotPut.Placed(0) == SlotPut.Placed(0))`，该写法对泛型枚举 `SlotPut<T>` 的类型形参 `T` 无任何实参或期望来源，基线仅因与 `D347` 同源的比较位外域占位自绑定漏洞（`T := T`）才侥幸通过。修复 `D347` 后按 `R03 §3.5` 正确拒绝未定 `T`，本单已将该行对齐为与既有语料 `E0339-P42.jn` 一致的 `val sp: SlotPut<i64> = SlotPut.Placed(0); assert(sp == SlotPut.Placed(0))`（保留全部 2A 隔离目录与 `SlotPut` `Eq` 校验，并额外验证了右侧由左侧推断 `T = i64`）。
2. **`solver_diff` 中 143 处单趟实例化 / `D41` 退役引发的零诊断差异 AST 净化**：全 7 集合 12,985 单元（339,818 节点）上，除白名单 `D308`（17 处）、`D282`/`D331`（4 处）、`D347`（4 处）外，存在 143 处零诊断差异的纯节点改进——① 单趟 `CallExpr` 直接按期望实例化写入 `e.ty`，消除旧两趟先无期望 `synth` 残留未替换占位 `T`/`K`/`V` 的脏 `e.ty`（81 处：`spec_corpus` 19 / `matrix` 31 / `fuzz` 31，如 `E0345-P108.jn` `Boxy.new()` 从 `Boxy<T> → Boxy<i32>`）；② 退役 `D41` 四表后已报 `E0345` 的未定反例不再把未定占位 `[T]` 写进 `e.inst.call`/`e.inst.ctor`（62 处：`spec_corpus` 4 / `matrix` 15 / `fuzz` 43）。全部 12,985 单元诊断差异仅含白名单 `D282`/`D347` 新增语料变异体 5 条（`spec_corpus`/`matrix`/`k0`/`library`/`benchmarks`/`grid` 均为 0 诊断差异）。
3. **`D318` 语句位 3 个历史探针维持原状，未关闭 `D318`**：`d318b_assoc_stmt.jn`、`d318_check/bad_stmt.jn`、`d318_check/ok_stmt.jn` 在 `78143758` 上实测均仍抛 `TyCoverageError`，严守第 0 步核对红线。
4. **`b05_generic_struct_vec.jn`（`D331` 同根）实测 0 诊断通过**：已按第 0 步核对补充纳入 `impact-predict` 的 `expected_new_accept`，`impact_scan` 实测精确命中且 0 预测外变化。
5. **`backend/js/gen.ts` 对 `D308` 零改动验证通过**：`E47` #42 与 `E0345-P124.jn` 均证实 `gen.ts` `literal()` 对 `e.ty = TypeName("T")` 原生兼容，本单未触碰 `backend/` 与 `runtime/`。
6. **本批次 Fuzz 新种子已登记**：`464971006` 已追加至 `docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），未触碰全局 `docs/tests/fuzz_seeds.json`。
7. **语句位模块限定泛型函数名作值（`a13`：`std.mem.replace`）新拒绝行为说明**：单趟化补齐 `FieldExpr`（`modFnOf`）泛型函数名作值无 `fn` 期望时的 `E0345` 检查（符合 `R03 §3.4` 与用户 2026-11-30 `D341` 裁定），返工已新增单分支反例 `E0345-N440.jn` 与可运行正例 `E0345-P125.jn` 锁死该分支（撤回变异 `ME2` 实测变红）。
8. **`BinaryExpr` 规则检查独立抽离防栈溢出（`checkBinaryExprRules`）**：将 `BinaryExpr` 从 1,800 行 `checkRulesAt` 抽离并在 `checkRules` 中以 `e.kind === "BinaryExpr" && shellOf(e) === null` 直分派（保留 `??` 控制流壳路径），消除左深 500 层二元树沿巨栈帧递归引发的 V8 栈溢出风险（`E38 add500` 实测 CPU 2.05s / 阈值 6.0s），`patch_census` 零增。

## 流程摩擦

无。
