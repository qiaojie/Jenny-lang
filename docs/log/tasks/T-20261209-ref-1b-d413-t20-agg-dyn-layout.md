# T-20261209-ref-1b-d413-t20-agg-dyn-layout：`Ref-1b` 按 `REF-Q1 = A` 统一聚合内栈 `dyn` 布局口径，关闭 `D413` 并退役 `T20`

- **Agent：** agy-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** 批次 `B-20261209-ref-wave0` 第 3 单；交接单 [`T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`](../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)；上位计划 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.3、§5（`REF-Q1 = A`）
- **分支和起点：** `orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout`，对照基准 `develop`（`fc4ffa2e`）
- **结构设计卡：** 不适用（`step0_required: false`）

---

## 影响面预测（`impact-predict`）

本单按用户已拍板口径 `REF-Q1 = A` 向现行规范 [`R03 §2.2`](../../design/specs/reference/03_traits_and_generics.md) 看齐：在 `compiler/src/sema/type_id.ts` `evalLayout` 与 `compiler/src/backend/lower/layout.ts` `lowerInternal` 中取消 `TypeQueryContext.allowStackDynInAggregate` 临时开关，对处于聚合体内部（`struct` 字段、`enum` 载荷、元组分量、定长数组元素、`TypeResult` ok 载荷及切片元素校验）的栈 `dyn Trait` / `mut dyn Trait` 统一按 `2P` 胖指针布局计算，仅顶层裸 `dyn Trait` / `mut dyn Trait`（含经类型别名或泛型实参代入裸 `dyn`，如 `E0340-N7.jn`）继续返回 `null` 报 `E0340`（`typeid` 的视图禁止与裸 `(dyn Trait)?` 的 `E0302` 均保持不变）。经全仓核查，既有语料库无对含栈 `dyn` 聚合体求 `sizeof`/`alignof` 期待报 `E0340` 的反例，预期 `impact_scan` 四类差异全为 `0`：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 修复表与触点核查

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D413` / `T20` | `evalLayout` 对 `TypeDyn` 依赖后端私有开关 `allowStackDynInAggregate`，导致 `verify`/`jrt` 与 C99 布局双口径 | `sema/type_id.ts`（`TypeQueryContext`、`evalLayout` `TypeDyn` 与 `TypeResult`）、`backend/lower/layout.ts`（`makeStackDynLayoutDesc`、`lowerInternal` `TypeDyn`/`TypeSlice`/`TypeResult`）、`backend/c99/context.ts`（`this.query`）、`verify/decl_check/check.ts`（复用 `evalLayout`）、`verify/decl_check/post_inst.ts`（已仅拒顶层 `TypeDyn`）、`backend/js/gen.ts`（复用 `evalLayout`） | 删除 `allowStackDynInAggregate` 开关及全部 5 处 `TEMP(T20)` 标注；`evalLayout` 与 `lowerInternal` 统一仅凭 `inAggregate` 区分顶层裸 `dyn`（返回 `null` / 抛 `LAYOUT_UNRESOLVED`）与聚合内部成员（`2P` 胖指针）；同步对 `TypeResult` ok 载荷与 `layout.ts` `TypeSlice` 元素传 `inAggregate = true` 消弭同源分叉 | **根本**（唯一布局真值源 `sema/type_id.ts#evalLayout` 与 `backend/lower/layout.ts` 消除开关与双口径） | `E0340-P6.jn`、`E0340-N10.jn`～`E0340-N13.jn`、`p1a_lower_tests.ts` 更新 T20 锁并新增 `Ref-1b` 三端 32/64 位对拍锁 |

---

## 做了什么

| 交付项 | 改动位置 | 修法说明 | 修法性质 |
| :--- | :--- | :--- | :--- |
| **1. 统一 `sema/type_id.ts#evalLayout` 聚合内 `TypeDyn` 布局** | [`compiler/src/sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) | 删除 `TypeQueryContext.allowStackDynInAggregate` 字段及 `TEMP(T20)` 注释；`evalLayout` `case "TypeDyn"` 改为仅凭 `inAggregate` 判定（顶层裸 `dyn`/`mut dyn` 仍返回 `null` 报 `E0340`，聚合内部成员统一返回 `evalFieldsLayout([ptrField, ptrField])` 即 `2P` 胖指针）；`case "TypeResult"` 递归调用 `evalLayout(okResolved, ctx, typeParams, seen, true)`，保持 `TypeNullable` `inAggregate = false` 以守住裸 `(dyn Show)?` 拒绝同时放行 `Pair?` 等可空聚合 | **根本**（唯一布局定义处） |
| **2. 同步 `backend/lower/layout.ts` 与 `backend/c99/context.ts` 并清零 `TEMP(T20)`** | [`compiler/src/backend/lower/layout.ts`](../../../compiler/src/backend/lower/layout.ts)、[`compiler/src/backend/c99/context.ts`](../../../compiler/src/backend/c99/context.ts) | `lowerInternal` `TypeDyn` 改为仅凭 `inAggregate` 返回 `makeStackDynLayoutDesc(P, dynKey)`，顶层仍抛 `LAYOUT_UNRESOLVED`；同步对 `TypeSlice` 元素校验与 `TypeResult` `okResolved` 传 `inAggregate = true`；移除 `c99/context.ts` `allowStackDynInAggregate: true` 与全部 `TEMP(T20)` 标注；`compiler/` 内 `TEMP(T20)` 与 `allowStackDynInAggregate` 均清零 | **根本**（消除双口径开关与同源 `TypeResult` 缺口） |
| **3. 补齐 `E0340` 语料、`E49` 三端 32/64 位对拍锁与台账** | [`compiler/tests/spec_corpus/E0340/`](../../../compiler/tests/spec_corpus/E0340/)、`compiler/tests/c99/p1a_lower_tests.ts`、`compiler/tests/c99/p1b_codegen_tests.ts`、`compiler/tests/lower/c99_abi_lower_tests.ts`、[`docs/ledger/compiler.md`](../../ledger/compiler.md)、[`docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`](../../orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json) | 新增正例 `E0340-P6.jn` 与 4 条单分支反例 `E0340-N10.jn`～`E0340-N13.jn`；更新 `p1a_lower_tests.ts` 原 T20 锁并新增 `Ref-1b` 三端（`check`/`jrt`/C99 ASan+UBSan）64/32 位对拍、10 条顶层裸 `dyn`/`typeid<Pair>()` 反例锁及返工补锁 `[]dyn Show` 切片元素降级与 `dyn Show ! QErr` 三端对拍用例（`p1a_lower_tests` 61 项，经 `c99_abi_lower_tests` T12 进入 `E49`）；移除 `p1b_codegen_tests.ts` 遗留的 `allowStackDynInAggregate: true`；推进 `compiler.md` `D413` 状态轨迹与 `T20` 退役状态；登记批次 fuzz 种子 `847416005` | **根本**（纳入 `E16`/`E49`/`E50` 常驻门禁） |

---

## 提交

- `1442d6b3`：`[agy-code] feat(compiler): Ref-1b 按 REF-Q1=A 统一聚合内栈 dyn 2P 布局并退役 T20——TEMP(T20) 归零、p1a_lower 60/60、p1b_codegen 47/47 通过`
- `0efe49f8`：`[agy-code] docs(tasks): Ref-1b 更新 D413/T20 台账状态、登记批次 fuzz 种子 847416005 并建立任务日志骨架`
- `c7a60d43`：`[agy-code] docs(tasks): Ref-1b 回填 verify/fuzz/撤回变异实测与交接完成情况汇总`
- `d633b107`：`[agy-code] feat(compiler): Ref-1b 返工补锁 []dyn Show 切片元素降级三端对拍——p1a_lower 61/61 通过`
- 本轮返工日志实测回填与交接汇总所在提交：`[agy-code] docs(tasks): Ref-1b 返工回填 verify/M4 撤回变异实测与交接完成情况汇总（返工）`

查询：`git log --grep='^Task: T-20261209-ref-1b-d413-t20-agg-dyn-layout'`。

---

## 验证（提交态实测）

- **G2 先红**：实施前实跑新增用例：
  - `cd compiler && node src/jenny.ts check tests/spec_corpus/E0340/E0340-P6.jn`：报 **24 错误**（23 条 `E0340` + 1 条 `[sizeof<Pair>()]u8` 级联 `E0345`）；
  - `cd compiler && node tests/c99/p1a_lower_tests.ts`：**58 / 60（2 FAIL）**（两项 `Ref-1b` 用例均因无开关时 `evalLayout(Pair) === null` 与 `agg64.jn` 报 `E0340` 变红）。
- **静态检查、零 `TEMP(T20)` 与局部单测**：
  - `git grep -n "TEMP(T20)" compiler/`：**0 命中**；
  - `git grep -n "allowStackDynInAggregate" compiler/`：**0 命中**；
  - `node compiler/node_modules/typescript/bin/tsc -p compiler/tsconfig.json --noEmit`：**0 错误**；
  - `cd compiler && node tests/c99/p1a_lower_tests.ts`：**61 / 61 通过**（19.7s，`sanitize=true`，含返工补锁 `[]dyn Show` 切片与 `dyn Show ! QErr` 三端实跑 `43543`）；
  - `cd compiler && node tests/c99/p1b_codegen_tests.ts`：**47 / 47 通过**（23.3s，`sanitize=true`）；
  - `cd compiler && node tools/c99_diff.ts --full --filter E0340-P6` 与 `--sanitize` 均得 **`runtimeDiffPassed=1, failed=0`**。
- **主控提交态自检（返工轮 `node tools/orchestrator.ts verify` @ `d633b107`，耗时 375.0s，已入账；首轮 @ `0efe49f8` 耗时 393.5s）**：
  - `preflight`：通过（跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
  - `impact_scan` 预测比对：**PASS**（按全空 `impact-predict` 比对，新增拒绝 `0` / 新增接受 `0` / 其他诊断变化 `0` / 预测外 `0`）；
  - `patch_census` 自动实跑（当前树 vs `develop` 基准树，合计）：**`S=97 F=38 T=6 R=215 W=163 K=53 G=13`**（7 列差分全为 **`0`**）；
  - `formal_check`：未触及 `formal/` 触发路径，跳过；
  - `regress`：**50 / 50 通过**；
  - `regress --catalog`：**一致**。
- **新种子差分模糊测试（`/tmp` 导出副本 @ `0efe49f8`，`seed = 847416005`，已追加登记至批次 `fuzz_seeds.json`；本轮返工仅增测试未改编译器实现）**：
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 847416005 --show 0`：变异体 `2056`（跳过 `944`）、参考执行累计 `253369` 步、不可达语句变多 `0`；接受 `296`（干净 `219`、未验证 `77`、**健全性缺陷 `0`（内存）/ `0`（类型）**）、拒绝 `1760`、**审计缺陷 `0`**。
- **撤回变异自证（`/tmp` 导出副本，4 刀全红并已自动清理）**：
  1. **M1（撤回 `sema/type_id.ts` `evalLayout` 聚合内 `TypeDyn` 放行：`if (inAggregate)` → `if (false)`）**：`E0340-P6.jn` 报 **24 错误**（`E0340`），`p1a_lower_tests` 降至 **56 / 60（4 FAIL）**（两项 `Ref-1b` 用例 + `E0512-P2` + `W0203-P6` 精准变红）；
  2. **M2（撤回 `sema/type_id.ts` `evalLayout` 顶层裸 `TypeDyn` 拒绝：`if (inAggregate)` → `if (true)`）**：`E0340-N10.jn` / `E0340-N11.jn` / `E0340-N12.jn` 均退化为 **0 诊断**（漏报 `E0340`），`p1a_lower_tests` 降至 **58 / 60（2 FAIL）**（`evalLayout(dyn Show)` 与 `bare_dyn_sizeof` 精准变红；注：`E0340-N7.jn` 另由 `post_inst.ts` 独立纵深守卫）；
  3. **M3（撤回 `sema/type_id.ts` `TypeResult` 的 `inAggregate = true` 传递）**：`E0340-P6.jn` 对 `sizeof`/`alignof<dyn Show ! QueryErr>()` 与 `mut dyn Show ! QueryErr` 报 **4 条 `E0340`** 变红；
  4. **M4（返工新增，对应验收报告 `A4`，`/tmp` 导出副本 @ `d633b107` 撤回 `backend/lower/layout.ts` `case "TypeSlice"` 元素校验 `evalLayout(t.elem, this.ctx.query, tp, new Set(), true)` 的 `true`）**：`p1a_lower_tests` 降至 **60 / 61（1 FAIL）**——新增返工用例 `Ref-1b（返工补锁）：[]dyn Show 切片元素降级与 dyn Show ! QErr 三端（check/jrt/C99）实跑对拍` 精准在 C99 降级阶段报 `LowerUnsupportedError("LAYOUT_UNRESOLVED", "切片元素类型无确定物理布局")` 变红。
- **文档审计**：提交前实跑 `cd compiler && node tools/docs_audit.ts` 确认 0 失效链接。

---

## 没做 / 交接

- **修法性质汇总**：根本 3 项（`sema/type_id.ts#evalLayout` 唯一布局入口统一聚合内 `TypeDyn`、移除 `allowStackDynInAggregate` 与全部 5 处 `TEMP(T20)` 并对齐 `TypeResult`/`TypeSlice`、补齐三端 32/64 位回归锁与单分支反例语料）；**补丁 0 项、新增临时措施 0 项、退役临时措施 1 项（`T20`）**；补丁指标相对基准树 7 列净增减全为 `0`。
- **台账**：已更新 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 的 `D413` 总览行与状态轨迹（追加 `→ **已修，待独立验收**`）及 `T20` 临时措施状态列（追加 `→ **已退役，待独立验收**`）。
- **未做项（按“不做什么”边界）**：未改现行规范卷文本（`R03 §2.2` 本就如此规定）；未触碰 `D414`/`T21`（归 `Std-Found-2a`）或 `D412`（归 `Ref-1d`）。
- **下一步**：提交本日志与交接单完成情况汇总后交独立验收线（`claude-acceptance`）独立验收。

---

## 需留意事项（告知）

- 交接单示例中的 `struct MutPair { d: mut dyn Show, k: i64 }` 依现行 `P-38 Q4`（`E0203_VIEW_STRUCT_ESCAPE`：“首版仅允许元组持有独占视图”）本身不合法；因此本单正例将 `mut dyn Show` 落在合法聚合 `(mut dyn Show, i64)` 与 `mut dyn Show ! QueryErr` 上覆盖，结构体字段由 `struct Pair { d: dyn Show }` 与 `struct Hb { d: dyn Show, k: i64 }` 覆盖。
- 在统一聚合内 `TypeDyn` 布局时，顺手将 `evalLayout` 的 `case "TypeResult"` 与 `backend/lower/layout.ts` 的 `case "TypeResult"` / `case "TypeSlice"` 统一传入 `inAggregate = true`，一并消除此前 `fn ret_dyn(d: dyn Show, fail: bool) -> dyn Show ! QErr` 在 `check`/`jrt` 通过但 C99 报 `LAYOUT_UNRESOLVED` 的同源分叉（已由变异 `M3` 实证），同时保持 `TypeNullable` 传 `inAggregate = false` 以守住裸 `(dyn Show)?` 拒绝（`E0302`）且放行可空聚合 `Pair?`。
- 本单仅登记了批次 fuzz 种子 `847416005`（`phase: "IMPLEMENTING"`），未改动全局 `docs/tests/fuzz_seeds.json`。

---

## 流程摩擦

无。
