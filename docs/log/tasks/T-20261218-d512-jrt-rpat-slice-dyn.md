# 任务日志：`T-20261218-d512-jrt-rpat-slice-dyn`（D512：`jrt` 运行期 `matchRPat` 与 `rpatCode` 精确匹配切片可变性与 `dyn` 目标并审计剩余 `any` 兜底）

- **任务 ID**：`T-20261218-d512-jrt-rpat-slice-dyn`
- **所属批次**：`B-20261218-red-majors-d512-d516`（第 1 单）
- **基线分支**：`develop`（`55f2fcc3e`，工作分支 `orch/T-20261218-d512-jrt-rpat-slice-dyn`）
- **交接单**：[`docs/handoff/T-20261218-d512-jrt-rpat-slice-dyn.md`](../../handoff/T-20261218-d512-jrt-rpat-slice-dyn.md)
- **台账卡片**：[`docs/ledger/compiler.md#d512`](../../ledger/compiler.md#d512)（🔴 Major）
- **状态**：🔎 自检通过，待独立验收

---

## 1. 基线复现（G0）

在基线提交 `b209afe4f` 上复现既有验收探针与审计探针：

1. 运行 `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler --only=K0` 与 `--only=R11`：
   - `K01`（`fn([]i64)` vs `fn(mut []i64)`）：`check=0 诊断`，`jrt=FAIL`，`c99=ok`
   - `K02`（`heap dyn A` vs `heap dyn B`）：`check=0 诊断`，`jrt=FAIL`，`c99=ok`
   - `K03`（`fn(mut dyn Tr)` vs `fn(dyn Tr)`）：`check=0 诊断`，`jrt=FAIL`，`c99=ok`
   - `R11a`（`.jni`/`.jn` 契约 + `heap dyn A`/`B` 合法调用）：`check=0 诊断`，`jrt=FAIL`，`c99=ok`
2. 审计扩展探针（基线实测）：
   - `W<handle S>` vs `W<handle(own) S>` / `W<arena S>` vs `W<arena(mut) S>` / `W<gc S>` vs `W<gc(weak) S>`：`check=0 诊断`，`c99=123456`，`jrt=illtyped（未定义的方法 rec.tag）`——`rpatCode` 的 `case "ref"` 丢弃了 `p.params`；
   - `W<i64 ! E1>` vs `W<i64 ! E2>` vs `W<i64 ! (E1 | E2)>` vs `W<i64!>`：`check=0 诊断`，`jrt=FAIL`（`rpatCode` 发 `any` 且 `dictCode` 把 `ErrorUnion` 退化为 `AnyError`），`c99=FAIL`（`matchImplTargetPattern` 漏比 `TypeResult.error`）；
   - `W<heap dyn Tr<i64>>` vs `W<heap dyn Tr<bool>>`：`check=0 诊断`，`jrt=FAIL`（`rpatCode` 发 `any` 且 `dictCode` 丢泛型实参），`c99=FAIL`（`matchImplTargetPattern` / `fallbackTypeKey` / `layoutInstKey` 漏比 `TypeDyn.target` 泛型实参）；
   - `W<heap dyn A>` vs `W<heap mut dyn A>`：`check=0 诊断`，`jrt=FAIL`（`rpatCode` 发 `any` 且 `dictCode` 丢 `mode`），`c99=FAIL`（`canonicalTypeParts` 把 `heap mut dyn A` 与 `heap dyn A` 均编成 `heap_dyn<A>`）。

---

## 2. 根因分析与全形态穷尽审计（G1）

对 `compiler/src/core/ast.ts` 全部 10 种 `TypeExpr` 与 `ImplPat` / `rpatCode` / `dictCode` / `tsDictKeyOf` / `sampleDict` / `matchRPat` 全链路做穷尽盘点：

| # | 形态（`TypeExpr`） | 基线 `ImplPat` | 基线 `dictCode` / `tsDictKeyOf` | 基线 `rpatCode` / `matchRPat` | 本单处置（根本解决） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `TypeName`（裸模式变量） | `"p"` | 运行期实参字典 | `{k:"v", n}` / 绑 `env` 与 `dictArgEq` | 保持精确 |
| 2 | `TypeName`（具名类型/泛型） | `"t"` | `resolveOwnerName(nomName)` + `args` | `{k:"h", n, a}` / 递归匹配 | 保持精确 |
| 3 | `TypeConstArg`（常量泛型实参） | `"c"` | `rt.int(cv, "isize")` | 绑定或常量值；不可判已发 `{k:"never"}` | 保持精确（已失败关闭） |
| 4 | `TypeArray`（`[N]T`） | `"arr"` | `dictOfArr(len, el)`（`head="arr"`） | `{k:"arr", ...}`；不可判长度已发 `{k:"never"}` | 保持精确（已失败关闭） |
| 5 | `TypeSlice`（`[]T` / `mut []T`） | `"slice"`（`mutable`, `elem`） | `dictCode` 区分 `"[]"`/`"mut []"`；`tsDictKeyOf` 漏 `mut []` | `matchRPat` 只读模式接受 `"[]" \|\| "mut []"` | **根本修复**：`matchRPat` 严格 `pat.m === true ? head === "mut []" : head === "[]"`（直接接收者 `mut []T` 调只读切片方法已由 `selectMethodForNode` 显式降级头为 `"[]"`，零误伤）；同步补齐 `tsDictKeyOf` 的 `mut []` |
| 6 | `TypeTuple`（`(T1, T2)`） | `"tup"` | `"tup"` + `items` | `{k:"tup", a}` / 递归匹配 | 保持精确 |
| 7 | `TypeNullable`（`T?`） | `"nul"` | `"T?"` + `[inner]` | `{k:"nul", e}` / 递归匹配 | 保持精确 |
| 8 | `TypeRef`（`heap` / `handle[(own)]` / `arena[(mut)]` / `gc[(weak)]` / `borrow[(mut)]` / `raw` / `shared(...)`） | `"ref"`（`ctor`, `params`, `inner`） | `dictCode`/`sampleDict`/`tsDictKeyOf` 用 `ctor(params)` | `rpatCode` 只发 `p.ctor`，丢 `p.params` | **根本修复**：统一抽取 `refDictHead(ctor, params)` 供 `dictCode`/`rpatCode`/`tsDictKeyOf`/`sampleDict` 单源共用 |
| 9 | `TypeFn`（`fn(...) -> R [! E]`） | `"fn"`（`params`, `paramModes`, `ret`, `retError`） | `fnDictHead` + `[...params, ret]` | `{k:"fn", h?, p, r}` / 精确匹配 | 保持精确 |
| 10 | `TypeDyn`（`[mut] dyn Tr[<Args>]`） | 落入 `"oth"` | `dictCode`/`tsDictKeyOf` 丢 `mode` 与 `args`；`sampleDict` 落入 `"?"` | `rpatCode` 发 `{k:"any"}` | **根本修复**：`ImplPat` 新增一等 `k:"dyn"`（`mutable`, `trait` 取 `nomName`, `args`）；统一 `dynDictHead(mutable, trait)` 供 `dictCode`/`rpatCode`/`tsDictKeyOf`/`sampleDict` 共用（无泛型实参走 `dictOfType`，有泛型实参走 `dictOfInst`）；`RPat` 新增 `k:"dyn"` 与 `matchRPat` 递归匹配；`decl_rules.ts#illegalTarget` 保持拒绝顶层 `dyn`（`E0516`）；同步补齐 `type_subst.ts`/`type_id.ts`/`layout.ts` 对 `TypeDyn` 泛型实参与 `heap/gc mut dyn` 的精确区分 |
| 11 | `TypeResult`（`T ! E` / `T ! (E1 \| E2)` / `T!`） | 落入 `"oth"` | `dictCode` 把 `ErrorUnion` 退化为 `AnyError`；`tsDictKeyOf`/`sampleDict` 缺失 | `rpatCode` 发 `{k:"any"}` | **根本修复**：`ImplPat` 新增一等 `k:"res"`（`ok`, `err` = `canonicalErrorSpecKey`）；统一 `resDictHead(errKey)`（`Result!<errKey>`）+ `[ok]` 供 `dictCode`/`rpatCode`/`tsDictKeyOf`/`sampleDict` 共用；`RPat` 新增 `k:"res"` 与 `matchRPat` 匹配；`decl_rules.ts#illegalTarget` 保持拒绝顶层 `res`（`E0516`）；同步补齐 `type_subst.ts#matchImplTargetPattern` / `computeImplId` |
| 12 | 剩余未识别 / `"oth"` 兜底 | `"oth"`（仅作未来未知 AST 兜底） | `null`（不支持） | 原 `rpatCode` 发 `{k:"any"}` | **失败关闭**：彻底移除 `RPat` 的 `{k:"any"}` 变体与 `matchRPat` 的 `case "any"`，`rpatCode` 默认分支改为 `{k:"never"}`，杜绝静默通配错派 |

### 修复表与修法性质

| 发现 / 审计项 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `K01` 切片可变性错派 | `matchRPat` 切片模式混用值子类型降级 | `jrt.ts#matchRPat`、`gen.ts#tsDictKeyOf` | `matchRPat` `case "s"` 严格区分 `[]` vs `mut []`；`tsDictKeyOf` 补 `mut []` | **根本**（唯一匹配定义处，无特判/旁注表） | `d512_jrt_rpat_slice_dyn_tests.ts` T1、T5、T9 |
| `K02`/`K03`/`R11a` `dyn` 目标错派与跨模块/泛型 `dyn` | `ImplPat`/`dictCode`/`rpatCode`/`matchRPat` 缺失 `TypeDyn` 精确表示 | `impl_pat.ts`、`decl_rules.ts`、`decl_index.ts`、`type_subst.ts`、`type_id.ts`、`layout.ts`、`gen.ts`、`run.ts`、`jrt.ts` | `ImplPat`/`RPat` 新增一等 `dyn` 分支；单源 `dynDictHead` 对齐 `rpatCode`/`dictCode`/`tsDictKeyOf`/`sampleDict`；`nomName` 保障跨模块唯一身份 | **根本**（单一规范编码函数 + 全链路一等变体，零平行兜底） | `d512_jrt_rpat_slice_dyn_tests.ts` T2、T3、T4、T5、T8、T9 |
| 审计发现 `TypeResult` 落入 `any` 且 `ErrorUnion` 退化 | `ImplPat`/`rpatCode`/`dictCode`/`matchImplTargetPattern` 缺精确 `TypeResult` | `impl_pat.ts`、`decl_rules.ts`、`decl_index.ts`、`type_subst.ts`、`gen.ts`、`run.ts`、`jrt.ts` | `ImplPat`/`RPat` 新增一等 `res` 分支；单源 `resDictHead` 对齐全链路 | **根本**（一等变体 + 单源编码） | `d512_jrt_rpat_slice_dyn_tests.ts` T6、T8、T9 |
| 审计发现 `TypeRef` 参数修饰丢失 | `rpatCode` 只发 `p.ctor` 丢 `p.params` | `gen.ts#rpatCode`/`dictCode`/`tsDictKeyOf`、`run.ts#sampleDict` | 抽取单源 `refDictHead(ctor, params)` 统一编码 | **根本**（消除发射与匹配口径分叉） | `d512_jrt_rpat_slice_dyn_tests.ts` T7、T9 |
| 审计发现 `rpatCode`/`RPat` 存在 `{k:"any"}` 静默兜底 | 缺失败关闭防线 | `gen.ts#rpatCode`、`jrt.ts#RPat`/`matchRPat` | 移除 `RPat` 中 `any` 变体，`rpatCode` 未知分支发射 `{k:"never"}` | **根本**（类型层与运行期双重失败关闭） | `d512_jrt_rpat_slice_dyn_tests.ts` T10 |

---

## 3. 先写测试并跑红（G2）

在未改动任何编译器源码的基线上新增常驻双端套件 `compiler/tests/c99/d512_jrt_rpat_slice_dyn_tests.ts`（10 组用例，全部正例内置 `prepareCheckedCoreProgram` 零诊断前置校验，覆盖正逆序对调、跨模块同名异源 `dyn`、带泛型实参 `dyn Tr<T>`、蓝图 `.jni`/`.jn` 契约、`TypeResult`、`TypeRef` 修饰参数、顶层非法 `impl` 拦截、不变量锁与 `RPat` 失败关闭），实测结果：

- **G2 跑红结果**：核心待修复项全部精准跑红（T1 切片可变性 `jrt` 断言失败、T2 `dyn` 错派、T3 跨模块 `dyn` 报 `E0339`、T4 泛型 `dyn` 报 `E0516`、T5 `R11a` 契约串台、T6 `TypeResult` 报 `E0516`/`E0339`、T7 `TypeRef` 参数修饰 `jrt illtyped`、T9 `tsDictKeyOf` 漏 `mut []`、T10 生成代码含 `{k:"any"}`）。

---

## 4. 提交与提交态验证（G4）

- **代码实现提交**：`c730fe2ce`（`[agy-code] feat(compiler): D512 jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并收口剩余 any 兜底`）
- **局部与专项实测**：
  - `cd compiler && npm run typecheck`：`E19` **0 错误**；
  - `cd compiler && node tests/c99/d512_jrt_rpat_slice_dyn_tests.ts`：**10/10 通过**（3929 ms，已接入 `E49` T27）；
  - `cd compiler && node tests/c99/d495_fn_type_impl_overlap_tests.ts`：**11/11 通过**（3570 ms）；
  - `cd compiler && node tests/runtime/exec_tests.ts`：**201/201 通过**；
  - `node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler`：**合计 141 格，不符 0**；其中 `K01`、`K02`、`K03`、`R11a` 全部由 `jrt=FAIL` 转为双端 `check=0 诊断 jrt=ok c99=ok`，`R11b` 双端契约违约 `PASS`，其余全量零退步；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0 个）；
  - `python3 docs/tests/patch_census.py compiler <develop 导出副本>/compiler`：S=108(+0)、F=45(+0)、T=7(+0)、R=214(+0)、W=173(+0)、K=39(+0)、G=13(+0)，**全部 7 项指标净增 0**；
  - 新种子 fuzz 3000（本批次号段 `[387441000, 387442000)` 分配 `387441000`，已登记至 `docs/orchestrator/batches/B-20261218-red-majors-d512-d516/fuzz_seeds.json`）：`cd compiler && node tools/fuzz.ts --n 3000 --seed 387441000 --show 0` → 变异体 2063（跳过 937），接受 319（干净 244，未验证 75），拒绝 1744，**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，不可达语句变多 0；
  - **提交态导出副本（`git archive HEAD` @ `c730fe2ce`）5 刀撤回变异**：**5/5 击杀（100%）**：
    1. `M1` 撤回 `jrt.ts#matchRPat` 切片精确匹配 → **KILLED**（T1、T5 失败）；
    2. `M2` 撤回 `gen.ts#rpatCode` `dyn` 分支 → **KILLED**（T2、T3、T4、T5、T10 失败）；
    3. `M3` 撤回 `gen.ts#rpatCode` `ref` 参数修饰编码 → **KILLED**（T7 失败）；
    4. `M4` 撤回 `gen.ts#rpatCode` `res` 分支 → **KILLED**（T6、T10 失败）；
    5. `M5` 撤回 `decl_rules.ts#illegalTarget` 对 `dyn`/`res` 拦截 → **KILLED**（T8 失败）。
- **主控提交态回归与预检（`node tools/orchestrator.ts verify` @ `0ea5a929d`，耗时 661.6s，已由主控入账）**：
  - `preflight`：通过（`impact_scan` 0 预测外影响；`patch_census` S=108 F=45 T=7 R=214 W=173 K=39 G=13，全部 0 净增；未触及 `formal/` 跳过第 9 项）；
  - `regress`：**52/52**；
  - `regress --catalog`：**一致**。

---

## 5. 没做 / 交接（G5）

- **提交记录**：
  - 实现与常驻测试：`c730fe2ce`（`[agy-code] feat(compiler): D512 jrt 运行期 matchRPat 与 rpatCode 精确匹配切片可变性与 dyn 目标并收口剩余 any 兜底——双端 10/10 全过、K01-K03/R11a 全绿、fuzz 3000 零缺陷`）
  - 初始任务日志：`0ea5a929d`（`verify` 被测提交）
  - 最终日志与交接汇总：随本单最终 `docs(tasks)` 提交入库
- **声称关闭的发现项与验收项**：
  - 缺陷卡片 `D512`（已在 `docs/ledger/compiler.md` 更新为 `待验收` 并追加状态轨迹）；
  - 交接单 §4 全部 8 项完成标准均在提交态实测通过。
- **G2 红格与 G4 结果**：
  - G2 先红：新建 10 组用例中核心待修项全数跑红（T1–T7、T9–T10）；
  - G4 实测：`regress` **52/52**、`regress --catalog` 一致、`d512_jrt_rpat_slice_dyn_tests` **10/10**、`d495_fn_type_impl_overlap_tests` **11/11**、`exec_tests` **201/201**、`run_probes.mjs` **141/141 不符 0**（`K01`–`K03`/`R11a` 全部双端 `ok`）、`docs_audit.ts` 退出码 `0`、fuzz 3000（seed `387441000`）健全性缺陷 **0**、导出副本 5 刀撤回变异 **5/5 击杀**。
- **修法性质汇总**：
  - **根本解决 5 项 / 补丁 0 项 / 临时措施 0 项**；
  - 补丁指标 7 项（S/F/T/R/W/K/G）全部 **+0**；无新登记临时措施。
- **已知未做的内容**：无（全部按交接单范围完成，未触碰 `docs/design/specs/**`、`library/**`、`docs/design/archive/**`、`compiler/src/frontend/**`、`compiler/src/module/**` 及其他缺陷单）。

---

## 需留意事项（告知）

- 穷尽审计 `ImplPat`/`rpatCode`/`dictCode` 剩余 `any`/`oth` 兜底时，同步根治了 3 处同源缺口并全部补入双端常驻测试：① `rpatCode` 的 `case "ref"` 原丢弃 `params` 导致 `handle(own)`/`arena(mut)`/`gc(weak)`/`borrow(mut)` 在 `jrt` 匹配失败，已统一由 `refDictHead` 单源编码；② `TypeResult` 原在 `ImplPat`/`rpatCode` 落入 `any` 且 `dictCode` 将 `ErrorUnion` 退化为 `AnyError`、`type_subst.ts#matchImplTargetPattern` 漏比错误域，已升级为一等 `res` 变体与 `resDictHead` 单源编码；③ `TypeDyn` 带泛型实参（`dyn Tr<T>`）及 `heap mut dyn`/`gc mut dyn` 在 `type_subst.ts`/`type_id.ts`/`layout.ts` 的区分补齐（原只读 `heap_dyn`/`gc_dyn` 键零变化），确保 `K02`/`K03`/泛型 `dyn` 在 `jrt` 与 C99 双端全量一致。

---

## 流程摩擦

无
