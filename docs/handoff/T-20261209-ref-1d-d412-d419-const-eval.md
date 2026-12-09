# T-20261209-ref-1d-d412-d419-const-eval：`Ref-1d` 编译期整型常量求值收敛至中立层单一真值源（关闭 `D412` + `D419`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261209-ref-wave0` 第 4 单，紧接 `T-20261209-ref-1b-d413-t20-agg-dyn-layout` 合入后开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261209-ref-1d-d412-d419-const-eval`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.4（`Ref-1d` 规格）
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D412`](../ledger/compiler.md#d412) 与 [`D419`](../ledger/compiler.md#d419)
  - 既有三份实现触点：[`compiler/src/sema/type_id.ts`](../../compiler/src/sema/type_id.ts)（`evalConstInt`）、[`compiler/src/verify/decl_check/ctfe.ts`](../../compiler/src/verify/decl_check/ctfe.ts)（`evalConstVal`）、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)（`evalConstExpr`）
  - 复现探针：`docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn`（`D419`）
  - 导入方向守卫：[`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)（`LOWER_ALLOWED_SEMA_FILES`、`NEUTRAL_SEMA_GUARDED_FILES`）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md` 落盘设计卡，写明 `sema/const_eval.ts` 的唯一输入接口（含按 `DeclKey` 查找跨模块/同包同名顶层 `const` 与 `impl` 关联常量的回调、32/64 位 `isize`/`usize` 溢出与移位规则）、`ctfe.ts` / `type_id.ts` / `gen.ts` 三处消费方式、`E43` 中立层双向守卫登记、`D419` 根因修复路径、FC 防线与 `impact-predict` 代码块，经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无。

---

## 要做什么

为 `P-39`（`InlineBuf<T, const N>`）与 `P-18`（枚举显式判别值 `= ConstExpr`）彻底消除三份编译期整型常量求值器的漂移风险，并同步根治同包同名顶层常量解析误拒：

1. **在中立层建立唯一编译期整型常量求值模块 `compiler/src/sema/const_eval.ts`**：
   - 零 `verify/` 依赖、零 `backend/` 依赖、零模块级可变状态（`E37` 清洁）；
   - 将 `src/sema/const_eval.ts` 同时登记进 `compiler/tools/lower_import_guard.ts` 的 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`（双向守卫防间接导入 `verify/`）；
   - 统一覆盖整型字面量、一元正负/位反、二元算术（含除零与整型上下界/溢出检查，支持 `targetPtrBytes: 4 | 8` 下的 `isize`/`usize`）、位运算与移位、括号、内建标量关联常量（`.MIN`/`.MAX`/`.BITS`）、`sizeof`/`alignof` 委托以及经 `DeclKey` 解析顶层/关联整型常量的防环递归求值。
2. **三端收敛至单一真值源（关闭 `D412`）**：
   - **`compiler/src/sema/type_id.ts`**：`evalConstInt` 改为委托 `sema/const_eval.ts`，移除重复求值实现；
   - **`compiler/src/backend/js/gen.ts`**：将 `evalConstExpr` 的整型常量求值替换为调用 `sema/const_eval.ts`（删除重复的算术/位运算/移位手写副本）；
   - **`compiler/src/verify/decl_check/ctfe.ts`**：将整型算术/位运算/移位/内建整型常量子集委托至 `sema/const_eval.ts`，`ctfe.ts` 仅保留诊断发射（`E0342`/`E0344`）与浮点/字符/字符串/布尔等非整型常量扩展。
3. **根治同包同名顶层 `const` 在 `impl` 关联常量处误报 `E0344`（关闭 `D419`）**：
   - 梳理 `ctfe.ts`（及 `decl_index.ts`）中 `impl` 关联常量初值解析顶层常量标识符的键路径，统一按声明所在模块的 `DeclKey` 解析而非按裸名碰撞，使 `docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn` 零诊断通过并在 `jrt` + C99 双后端得出正确值；
   - 补齐多模块同包同名 `const K`（`case.a` 与根模块 `case` 各自 `impl` 引用本模块 `K`，含跨模块限定 `a.K` 对照）的 `spec_corpus` 正例语料与双后端执行锁。
4. **台账同步**：在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 为 `D412` 与 `D419` 状态轨迹追加 `→ **已修，待独立验收**`。

---

## 不做什么

- 不扩单至浮点、字符、字符串或复合结构体 CTFE（保留在 `ctfe.ts`）；
- 不提前实现 `P-18` 枚举判别值或 `P-39` `InlineBuf` 新语法；
- 不改变任何既有的 `E0342`/`E0344` 错误码语义（`D419` 明确为误拒修复）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md` 并通过 `STEP0_REVIEW`；
2. `cd compiler && node tools/lower_import_guard.ts --self-test` 0 违规（含 `src/sema/const_eval.ts` 双向守卫）；
3. `D419` 复现件 `h05e/case.jn` 及新增正例语料在 `check`、`jrt`、C99 三端均通过；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过，`impact_scan` **0 预测外变化**（仅允许预测清单内 `D419` 既有误拒探针转为通过）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 在 `sema/const_eval.ts` 破坏一项二元整型运算（如 `<<` 或 `*`）→ `verify`、`jrt`、`C99`（`E9`/`E49`）同步变红证明三端已共用单一真值；② 撤回 `D419` 按模块 `DeclKey` 解析 → `h05e` 与新增多模块语料报 `E0344` 变红；③ 在 `sema/const_eval.ts` 临时加一行 `import ... from "../verify/..."` → `E43` 守卫拦截变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-09）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 答复确认项 1（D419 全链路收口）：同意纳入。已实测核实：在副本上只把 resolver.ts:961 的 ImplDecl 成员 ConstDecl 改成走 walkType+walkExpr，h05e/case.jn 的 check 就从 E0344 变为零诊断；全仓 99 个含 impl+const 的 .jn/.jni 逐个对比诊断码，没有其他变化。打上该补丁后跑 jrt，仍报“const Lim2.A：未定义的名字 K”，这证实 gen.ts:4466 的断口确实存在。gen.ts:5387、emit_expr.ts:1134/2084、decl_rules.ts:976-981、bounds.ts:936、ctfe.ts:177 都是同一触点上的裸名查表，满足 implementation_sop §4.3 的四项门槛。任务日志里每处要逐条标明“连带修复（根本解决）”，并在 E0344-P2 或 p1a 执行锁里各有至少一个覆盖点。
- 答复确认项 2（const_eval.ts 不导入 type_id.ts、不留转发壳）：同意。注意 FC-11 写的“E43 禁止 const_eval.ts 导入 sema/type_id.ts”不成立：lower_import_guard.ts 规则 8 放行全部 LOWER_ALLOWED_SEMA_FILES，其中包括 src/sema/type_id.ts。两种改法任选其一：在规则 8 里为 src/sema/const_eval.ts 加一条“禁止导入 src/sema/type_id.ts”，并补自测反例；或者把 FC-11 改写为“由值循环计数（维持 2 处）兜底，E43 不拦”。不得写成守卫已拦。
- 答复确认项 3（ctfe.ts 共用第 1 层原语，第 2 层由 type_id、C99、gen 共用）：同意，这与交接单“将整型算术/位运算/移位/内建整型常量子集委托”的字面一致。执行时注意三点。第一，ctfe 现有的 E0344 文案一字不改，包括除零、取模除零、`${ty}.MIN % -1`、移位“超出 `${effTy}` 位宽范围 [0, bw)”和溢出范围文案；ConstIntErr 只携带数据，文案仍由 ctfe 生成。第二，ctfe 传给原语的 expTy 仍先按 `expScalar in INT_RANGES` 过滤（与现行 :222/:229/:258 一致），一元 ~ 默认按 i64 的口径保持不变。第三，const_eval 的范围表含 i128/u128（R02 规定受 E0109 门禁），委托后 ctfe 对这两个类型的接受/拒绝结果不得变化。
- type_id.ts 的 evalConstTypeQuery：设计卡 §3.1 新增了“仅当 typeParams.size===0 && seen.size===0 时才先调用 ctx.evalConstInt”的门槛。现行代码是无条件先调 ctx.evalConstInt。这是一处没有说明理由的行为改变，请保持现行的无条件优先调用；确实需要改的话，在任务日志里写明理由，并让 impact_scan 和 E49 覆盖到。
- FC-9 要求“转 number 统一经 constIntToSafeNumber”。如果同时收紧 ctfe.ts:804 的 initCtfe（现在直接 Number(v.v)）和 gen.ts 的 queryCtx，可能让检查侧对超过 2^53 的常量实参产生新拒绝。本单不要求收紧 ctfe 的 initCtfe；要收紧的话，必须先确认 impact_scan 无预测外变化，有变化就停下上报。
- gen.ts 的 evalConstExpr 共有 4 处调用方：:1302 tsDictKeyOf、:1567 queryCtx、:5607 dictCode，以及内部递归。改成薄适配器后，前三处都要接到 evalConstIntExpr，且返回 bigint|null 的签名不变。触点矩阵目前只写了 :1560-1700，请补上 :1302 和 :5607。
- 新语料 E0344-P2 按现有目录用例的形态组织（参照 E0203-P12：case.jn 加 Tapestry.toml，必要时含子模块文件）。用作 [N]u8 数组长度和 Gn<N> 常量泛型实参的常量，类型要与规范对长度位、常量形参的要求一致（如 isize/usize 或形参声明的类型），避免因类型不符触发 bounds.ts:928 的 E0344。先在 check、jrt、C99 三端实测零诊断，再登记为正例。
- fuzz 种子：导出快照里批次号段已用到 847416009，847416010 尚未被占。领号时要现场重读 B-20261209-ref-wave0/fuzz_seeds.json，确认没被同批其他单抢先。台账 D412 关闭说明须写明收敛范围：运算原语和求值器统一，ctfe 的诊断遍历保留。
