# Ref-1d 独立验收报告：编译期整型常量求值收敛至中立层 `sema/const_eval.ts`，关闭 `D412` + `D419`

- **任务：** `T-20261209-ref-1d-d412-d419-const-eval`（批次 `B-20261209-ref-wave0` 第 4 单）
- **验收线：** `claude-acceptance`（2026-12-10）
- **验收对象：** `93af587e`（相对 merge-base `54821fb1` 改动 22 个文件；实现提交 `6e41f35d`，其后只有任务日志 / 编排状态文档提交；验收 worktree 起点 `917e59fc` 只多一个主控登记 fuzz 种子的文档提交）
- **交接单：** [`T-20261209-ref-1d-d412-d419-const-eval.md`](../handoff/T-20261209-ref-1d-d412-d419-const-eval.md)；任务日志：[`T-20261209-ref-1d-d412-d419-const-eval.md`](../log/tasks/T-20261209-ref-1d-d412-d419-const-eval.md)
- **留出探针：** [`2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/`](./2026-12-09_ref_1d_d412_d419_const_eval_acceptance_probes/README.md)
- **结论：** **已验收**（`PASS_WITH_NOTES`：本单修复合格；另登记 1 条范围外既有缺陷 `D439`，并更正实施方误贴到 `D418` / `D420` 卡片的状态行）

---

## 1. 门禁实测（主控在导出副本上确定性实测，验收线直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT 在 `6e41f35d` 的实测，其后改动不在回归输入范围；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `97 / 38 / 6 / 215 / 161（-2） / 53 / 13`（与实施方所报 `S=97 F=38 T=6 R=215 W=161(-2) K=53 G=13` 一致） |
| `impact_scan` | 可比文件 8905 个，预测外变化 **0**（预测清单只有 `h05e/case.jn` 转为接受） |
| 新种子 `fuzz` | 种子 `847416011`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 `fuzz --gc-fault` | 种子 `847416012`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| `p1a_lower_tests`（验收线实跑） | `/tmp` 导出副本（与验收树 `diff -rq` 一致）`node tests/c99/p1a_lower_tests.ts`：**63 / 63 通过**（14984 ms，`sanitize=true`） |
| `E43` 守卫（验收线实跑） | `node tools/lower_import_guard.ts`：扫描 44 个文件，0 违规，规则自检 39 / 39 |
| `spec_corpus --only=E0344`（验收线实跑） | 7 / 7 通过（含新增 `E0344-P2`） |

## 2. 改动审阅与修法性质（独立判定）

| 改动 | 位置 | 验收线判定 | 依据 |
| :--- | :--- | :--- | :--- |
| 新建中立层整型常量求值单一真值源 | `sema/const_eval.ts`（第 1 层原语 + 第 2 层递归求值器 + `buildConstIntIndex` / `makeEvalConstInt`） | **根本** | 只依赖 `core/ast.ts`、`frontend/span.ts`（类型）、`sema/{builtins,type_names,type_subst}.ts`；模块级只有 4 个只读常量；`E43` 规则 8 新增“禁止导入 `sema/type_id.ts`”并有自测反例（核对补充第 2 条按选项一落实） |
| `type_id.ts` 删除重复求值器与 `evalSigned` | `sema/type_id.ts` | **根本** | 316 行平行实现整段删除，无 `export … from` 转发壳（`grep` 0 命中）；`evalConstTypeQuery` 保持“先无条件调 `ctx.evalConstInt`”（核对补充第 4 条），其余委托 `evalConstIntExpr`，`sizeof` / `alignof` 经回调仍按当前 `typeParams` / `seen` 求布局 |
| C99 改从中立层取索引与求值器 | `backend/c99/context.ts` | **根本** | 透传 `headKey`；`evalTypeQuery` 回调只放行 `sizeof` / `alignof`，与原实现同口径 |
| `gen.ts#evalConstExpr` 改为薄适配器 | `backend/js/gen.ts` | **根本** | 手写副本删除；`tsDictKeyOf` / `queryCtx` / `dictCode` 三处调用方签名不变；`queryCtx.evalConstInt` 改经 `constIntToSafeNumber`。实测修掉 `jrt` 漂移：`~(0).as<u8>()` 基线 `jrt` 得 `-1`（`sizeof` 无布局、C99 `MONO_UNRESOLVED_CONST_ARG`），新树三端得 `255`（探针 `d1_local`） |
| `ctfe.ts` 委托第 1 层原语 | `verify/decl_check/ctfe.ts` | **根本** | `E0344` 文案逐字保留（`emitConstIntErr` 只把数据填回原文案）；`expTy` 仍按 `expScalar in INT_RANGES` 过滤；`~` 默认 `i64` 不变。`i128` / `u128`：`ctfe` 的 `INT_RANGES` / `INT_BYTES` 不含这两类而中立层含，验收线逐条核对可达路径——`const` 声明类型、`.as<i128>()`、`i128.MAX`（`BUILTIN_CONST_MAP` 未登记）在基线与新树都被拒且诊断一字不差，整型值的 `ty` 无从变成 `i128`，故委托后接受 / 拒绝结果不变（核对补充第 3 条） |
| `D419` 第一根因 | `resolve/resolver.ts`（`ImplDecl` 成员 `ConstDecl` 走 `walkType` + `walkExpr`） | **根本** | 名字解析唯一入口补全，与顶层 / `struct` 成员 `const` 对称；撤回即红（§4 V1） |
| 连带 ①② `jrt` 按 `declKey` 查常量表、补 `a.K` 通道 | `gen.ts` `gpPlain` / `staticPath` | **连带修复（根本）** | 撤回即红（V3、V4） |
| 连带 ③ C99 带 `declKey` 后不回退裸名 | `backend/c99/emit_expr.ts` 两处 | **连带修复（根本，失败关闭）** | 只收紧回退，正例不受影响；无法用正例锁住（撤回不改变任何正例结果），属防串台的失败关闭 |
| 连带 ④ `decl_rules` 常量位补型按 `identName` | `verify/decl_check/decl_rules.ts` | **连带修复（根本，当前不可观测）** | 撤回（V5）后 `E0344` 7 / 7 与 5 组探针全绿：同名冲突时裸名查不到，原代码退回 `want`（`isize`），补型结果只影响内部 `ty`，没有对外可见差异 |
| 连带 ⑤ `ctfe` 依赖模块 `FieldExpr.declKey` 宿主回落 + 多跳别名 | `ctfe.ts` | **连带修复（根本）**；回落分支当前冗余 | 撤回回落分支（V6）全绿：`resolver` 修复后 `declRefs` 已覆盖依赖文件，`hostNameOf` 本身就能解析。多跳别名部分有可观测效果（探针 `obs/alias_multihop_host.jn`：基线检查器误拒、后端本来就按多跳展开） |
| 连带 ⑥ `bounds` `TypeName` 兜底按 `declKey` | `verify/decl_check/bounds.ts` | **连带修复（防御性）** | 实施方已自述正常源码不走此分支 |
| 连带 ⑦ 索引补 `StructDecl` 成员常量、同名裸名歧义置 `null` | `const_eval.ts#buildConstIntIndex` | **连带修复（根本）** | `p1a_lower_tests` `Ref-1d（D412）` 用例覆盖 |

**汇总：** 根本 2 项主干 + 7 项连带；补丁 0 项；新增临时措施 0 项。

## 3. 五维留出探针

全部探针在实施完成后由验收线独立编写，在验收 worktree（新树）与 merge-base 基线副本 `/tmp/jenny_orch_export_zEUMNc` 上对照实跑 `check`、`jrt`（`run --fn main`）、C99（`run --backend=c99 --fn main`）。

### 3.1 正例

| 目录 | 维度 | 新树 | 基线 |
| :--- | :--- | :--- | :--- |
| `d1_local` | 本模块（含 `<<` / `\|` / `~` / `.as<u8>()` 截断） | 三端通过 | `check` 通过，`jrt` unrunnable、C99 `MONO_UNRESOLVED_CONST_ARG`（`D412` 漂移） |
| `d2_member` | 成员导入 `import case.a.{K, Lim}` | 三端通过 | 三端通过 |
| `d3_qual` | 模块限定 `a.K` / `a.Lim.A` | 三端通过 | `E0344` ×7 |
| `d4_samename` | 同名异源三个 `K` | 三端通过 | `E0344` ×11 |
| `d5_paired` | 依赖包 `.jni` / `.jn` 配对 + 根包同名 `K` | 三端通过 | `E0344` / `E0340` ×6 |

### 3.2 检查器对抗（单文件，新旧树诊断逐条比对，33 例）

一致（30 例）：`i8 = -128`（保留操作数下传 `E0344`）、`i64.MIN % -1`、`i64.MIN / -1`、`-(i64.MIN)`、除零 / 取模除零、`i32` 溢出、`u8` / `i64` 移位越界、`~0`、`(1).as<u8>() << 7`、`(300).as<u8>()`、`usize.MAX`、`MyU8.MAX`、`f32.BITS`、`f32.MIN`、直接 / 关联常量环（`E0342`）、浮点 / 布尔常量、`sizeof<Gn<(1 << 3)>>()`、`i128` 三种写法；`--target-bits=32` 下 `isize = 1 << 40`（`[0, 32)`）、`usize.MAX`、`sizeof<Gn<…>>` 亦一致。

不一致（3 例，均为本单连带的预期变化，见 §6 第 2 条）：

1. 多跳别名宿主 `L2.A`：基线 `E0344` → 新树接受，且 `jrt` / C99 取值正确；
2. `impl` 常量引用未声明名 `M`：基线只报 `E0344` → 新树 `E0347` + `E0344`，与顶层 `const X = M` 完全一致；
3. 泛型 `impl<T>` 常量 `sizeof<T>()`：基线 `check` 抛 `TypeKeyCoverageError` 内部错误 → 新树报 `E0340`（`alignof` 同；`typeid<T>()` 新树零诊断且双后端运行通过）。

## 4. 撤回变异（`/tmp/acc1d/mut` 导出副本，逐刀单独撤回、跑完还原，并用 `diff -rq` 确认还原到验收树）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| V1 | `resolver.ts` `ImplDecl` 成员 `ConstDecl` 的 `walkExpr` 分支 | **红**：`E0344` 6 / 7（`E0344-P2`）；`h05e`、`d3` / `d4` / `d5` `check` 报 `E0344` |
| V2 | `const_eval.ts` 二元 `*` 结果加 1 | **红（三端同步）**：`E0344` 6 / 7；5 组探针 `jrt` 与 C99 同一行 `assert` 失败——检查器、`jrt`、C99 共用同一原语 |
| V3 | `gen.ts` `gpPlain` 改回裸名查 `this.consts` | **红**：`E0344` 6 / 7；`d4` / `d5` / `h05e` `jrt` unrunnable“未定义的名字 K” |
| V4 | `gen.ts` `staticPath` 去掉 `declKey` 常量通道 | **红**：`E0344` 6 / 7；`d3` / `d4` / `d5` `jrt` unrunnable“未定义的名字 a / lib” |
| V5 | `decl_rules.ts` `constTyOf` 改回裸名 | 不变红（当前不可观测，见 §2） |
| V6 | `ctfe.ts` 去掉 `FieldExpr.declKey` 宿主回落 | 不变红（回落冗余，见 §2） |
| V7 | `const_eval.ts` 加 `import … from "./type_id.ts"` | **红**：`E43` 拦截“禁止导入 sema/type_id.ts” |
| V8 | `const_eval.ts` 加 `import … from "../verify/decl_check.ts"` | **红**：`E43` 拦截“禁止导入 verify/” |

实施方 3 刀（M1 `<<`、M2 `resolver`、M3 `verify/` 导入）与 V1 / V2 / V8 同口径，验收线结果一致。

## 5. 五项强制核查

1. **实测核对：** 实施方所报 `p1a_lower_tests` 63 / 63、`E0344` 7 / 7、`E43` 39 / 39、`patch_census` 7 列、`regress` 50 / 50、`impact_scan` 0 与主控 / 验收线实测一致；实施方 fuzz 种子 `847416010` 与主控 `847416011` / `847416012` 均为 0 缺陷。任务日志 §9.2 称连带 ④（`decl_rules`）、⑤（`ctfe` 回落）由 `E0344-P2` 覆盖，撤回变异 V5 / V6 不变红，此说法不成立（见 §6 第 4 条）。
2. **修法性质：** 见 §2，全部根本（含 3 处防御性 / 当前不可观测的身份键对齐），无补丁、无新增 `TEMP`。
3. **台账只追加：** `D412` / `D419` 总览行只改状态列、卡片只追加；**但实施方把 `D419` 的“已修，待独立验收”整句误追加到了 `D418`（`jrt` invariant）与 `D420`（多态递归）卡片**，两条总览行未动。验收线按只追加口径在两张卡片末尾补“更正”子项，说明本单未触及、条目仍开放。
4. **健全性底线：** 本单引入或本单范围内的健全性缺陷 **0**；`D419` 修复后 `impl` 常量初值获得与顶层 `const` 相同的名字解析与 `E0347` 拦截。
5. **单一真值源核对：** 三端（`ctfe` 第 1 层原语、`type_id` / C99 / `gen` 第 2 层求值器）同一原语，V2 实证；`ctfe` 的非整型扩展（浮点 / 字符 / 字符串 / 布尔 / 数组）与 `E0342` / `E0344` 诊断遍历按交接单保留在 `ctfe.ts`。

## 6. 需留意事项（告知）

1. **新登记 [`D439`](../ledger/compiler.md#d439)（范围外、基线既有、非健全性）：** 数组长度位或 const 泛型实参位直接写 `.as<T>()`（`[((3).as<isize>())]u8`、`sizeof<Gn<((3).as<i64>())>>()`）时 `check` 抛内部错误 `TyCoverageError`，merge-base 基线 1:1 复现；根因在 `decl_rules.ts` S5e `typeConstExpr` 未覆盖 `CastExpr`，与本单根因独立。
2. **本单连带的检查器行为变化（全仓语料无覆盖，`impact_scan` 看不到）：** ① 多跳别名宿主上的关联常量由误拒转为接受（与后端原本口径对齐）；② `impl` 常量初值引用未声明名时多报 `E0347`，与顶层 `const` 一致；③ 泛型 `impl<T>` 常量里的 `sizeof<T>()` / `alignof<T>()` 由基线 `TypeKeyCoverageError` 内部崩溃变为 `E0340`，`typeid<T>()` 由崩溃变为接受且双后端可运行。均为改善；③ 中“泛型 `impl` 常量能否用 `sizeof<T>()`”规范未明写（`R03 §2.2` 只禁数组长度与 `@spin expr`，`gen.ts#emitImplConst` 注释却按字典支持），后续 `P-39` / `P-18` 若要用到需规范线另定，留出探针 `obs/` 已固定现状。
3. **台账误贴已更正：** 实施方把 `D419` 状态行误追加到 `D418`、`D420` 卡片，验收线已追加更正子项；两条目仍开放、总览状态未变。
4. **连带 ③④⑤⑥ 无正例锁：** C99 禁回退裸名（③）为失败关闭、`decl_rules` 补型（④）当前不可观测、`ctfe` 宿主回落（⑤ 回落部分）在 `resolver` 修复后冗余、`bounds` 兜底（⑥）为防御分支；撤回均不变红。任务日志称 ④⑤ 由 `E0344-P2` 覆盖的说法不准确，不影响结论。
5. **待办总表：** `docs/plan/todo.md` 只有批次级条目（同时覆盖 `Ref-0`～`Ref-4a`），没有本单独立的 `- [ ]` 行，本次不勾选，留波次出口处理。

## 7. 流程摩擦

无。

## 8. 结论

**已验收。** 中立层 `sema/const_eval.ts` 成为编译期整型常量求值唯一实现，`type_id` / C99 / `gen` 删除平行副本改调中立层，`ctfe` 委托第 1 层原语且诊断文案不变；`resolver.ts` 补全 `impl` 常量初值的名字解析，根治 `D419` 并收口 `jrt` / C99 裸名查表。门禁全绿，8 刀撤回中 6 刀精准变红（另 2 刀对应不可观测 / 冗余的防御性对齐，已如实记录），五维留出探针三端全部通过，基线 `D412` 三端漂移与 `D419` 误拒均已消除。`D412` → 已验收（根本），`D419` → 已验收（根本）。另登记范围外 `D439`，并更正 `D418` / `D420` 卡片误贴。
