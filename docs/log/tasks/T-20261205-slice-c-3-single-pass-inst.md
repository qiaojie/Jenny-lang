# 任务日志：`T-20261205-slice-c-3-single-pass-inst`（切片 C-3：单趟实例化、退役 `D41` 四张归并表，关 `D41`/`D308`/`D282`/`D331`/`D347`）

- **交接单：** [`docs/handoff/T-20261205-slice-c-3-single-pass-inst.md`](../../handoff/T-20261205-slice-c-3-single-pass-inst.md)
- **权威共用结构设计卡：** [`docs/plan/slice_c_inference_engine_design.md`](../../plan/slice_c_inference_engine_design.md) `v3`（已验收定案 `0c416d2d`；本单不重写共用设计卡，下述为第 0 步增量核对与 `C-3` 落地设计卡摘要，与权威设计卡 §3.4、§4、§5.1、§5.4 双向衔接）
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
  - `docs/tests/2026-11-26_builtin_size_index_faults_probes/d282_heap_vec_new.jn`：基线抛 `TyCoverageError`（`CallExpr` 缺 `ty`）→ 修复 `D282` 后零诊断通过；
  - `docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/k01_generic_struct_vecnew.jn`：基线抛 `TyCoverageError`（`ConstructExpr` 缺 `ty`）→ 修复 `D331` 后零诊断通过；
  - `docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn`：基线抛 `TyCoverageError`（`ConstructExpr@12:22`，与 `k01` 同根 `D331`）→ 修复 `D331` 后零诊断通过；
- `expected_other_change`（4 个，含 1 个 `D347` + 3 个 `D318` 预警）：
  - `docs/tests/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn`：基线仅对照 `f4` 报 `E0345 ×1` → 修复 `D347`（`Q1=A`）后 `f1`～`f4` 报 `E0345 ×4`；
  - `docs/tests/2026-11-28_d298_typeset_sig_spec_acceptance_probes/d318b_assoc_stmt.jn`、`docs/tests/2026-11-29_std_prep_assoc_fn_step0/d318_check/bad_stmt.jn`、`docs/tests/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_stmt.jn`：设计卡 §5.1 第 4 项预警的不同根 `D318` 语句位探针（基线抛 `TyCoverageError`，单趟实例化收口后可能转为失败关闭 `E0348`；无论是否命中均**不关闭 `D318`**，实施后按实测在日志注记）；
- `expected_new_reject`（0 个）：全仓现有可比文件中无新增拒绝（`E0345-P44`/`P48`/`P97`、`W0304-P2`/`P5` 中 `f(null) == ...` 经逐文件核实均为非泛型具体 `T?` 形参函数）。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-11-26_builtin_size_index_faults_probes/d282_heap_vec_new.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/b05_generic_struct_vec.jn",
    "docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/k01_generic_struct_vecnew.jn"
  ],
  "expected_other_change": [
    "docs/tests/2026-12-02_slice_c_solver_design_acceptance_probes/d347_generic_null_cmp.jn",
    "docs/tests/2026-11-28_d298_typeset_sig_spec_acceptance_probes/d318b_assoc_stmt.jn",
    "docs/tests/2026-11-29_std_prep_assoc_fn_step0/d318_check/bad_stmt.jn",
    "docs/tests/2026-11-29_std_prep_assoc_fn_step0/d318_check/ok_stmt.jn"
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

## 需留意事项（告知）

1. **`backend/js/gen.ts` `literal()` 对 `D308`（`e.ty = T`）已原生兼容，预期零改动**：经代码核验（`gen.ts:5212-5237, 2053, 2103, 2227-2234, 4520-4542` 与 `jrt.ts:7560, 7600-7604, 7883`），整型与负整数字面量在 `e.ty = T` 时已直接走 `rt.litForType(__tdN.name, raw)` 与 `emitTypeSetSwitch` + `rt.unopForType`，实施期将通过 `edge_probes.jn` 及新增 `E47` AST + `jrt` 单测实跑确认。
2. **`solver.ts:1495, 1505` 局部变量名 `callInst` 命中门禁正则**：当前 `decl_check/` 命中交接单 §3 第 1 条正则共 59 处，其中 2 处为 `C-1` 在 `solver.ts` 中定义的局部变量 `const callInst: CallInst`，`C-3` 实施期须一并改名以保证门禁 0 命中。
3. **`C-2` 留下的 `D390` 及基线既有 `D388`/`D389` 本单不混修**：`D390` 与 `C-3` 不同触点且超出 `C-3` 白名单，留待 `C-4` 或专项小单处理；另 `D318` 语句位 3 个历史探针已按设计卡预警预列入 `expected_other_change`，实施期无论是否由 `TyCoverageError` 转为 `E0348` 均不关闭 `D318`。
4. **相对 `b0381a12` 的增量保护点已登记**：实施单趟实例化时须显式保底 `P-38 Q10`（`isExclusiveViewType` `E0515`）、`P-37`（`SlotBuf.{new,with_capacity}` + `checkBuiltinSigBounds` + `checkWritableIndexChain`）、`D339`/`D341`（模块限定 `modFnOf` 泛型函数作值与 `std.mem.{swap,replace,take}`）及 `D133`（`e.inst.opCall`）。
5. **本批次 Fuzz 种子规划**：`IMPLEMENTING` 阶段拟顺序领取本批次号段未用种子 `464971006`（仅追加进 `docs/orchestrator/batches/B-20261205-slice-c-solver/fuzz_seeds.json`，不改全局 `docs/tests/fuzz_seeds.json`）。

## 流程摩擦

无。
