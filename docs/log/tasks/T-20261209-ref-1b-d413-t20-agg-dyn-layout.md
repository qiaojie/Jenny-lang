# T-20261209-ref-1b-d413-t20-agg-dyn-layout：`Ref-1b` 按 `REF-Q1 = A` 统一聚合内栈 `dyn` 布局口径，关闭 `D413` 并退役 `T20`

- **Agent：** agy-code
- **状态：** 进行中
- **来源：** 批次 `B-20261209-ref-wave0` 第 3 单；交接单 [`T-20261209-ref-1b-d413-t20-agg-dyn-layout.md`](../../handoff/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md)；上位计划 [`2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.3、§5（`REF-Q1 = A`）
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

（待实施完成后回填）

---

## 提交

（待提交后回填）

---

## 验证（提交态实测）

（待实测后回填）

---

## 没做 / 交接

（待收尾回填）

---

## 需留意事项（告知）

（待收尾回填）

---

## 流程摩擦

无。
