# S1.3 静态侧落地日志 —— Trait、`dyn`/`heap dyn`/`heap fn` 门禁放开与擦除入口

> 2026-10-30。对应计划 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) S1.3 行静态列；jrt 侧（类型字典、胖指针分发、`try_as`、heap fn 求值、m-2）与 §8.5 挂账项见文末。

## 1. 门禁放开（`E0109` 撤销，保留 gc 系）

| 位置 | 变更 |
| :--- | :--- |
| `src/syntax/types/index.ts` | 删 `TypeDyn`/`heap fn` 两条规则；`TypeRef` 规则改 `ctor !== "heap"` 一把抓——`gc dyn`/`gc fn`（托管擦除载体，next/03）随 gc 系继续拦截，`heap dyn`/`heap fn` 放行 |
| `src/syntax/closures/index.ts` | `CaptureItem` 规则删除：`own` 捕获随 `new heap fn[...]` 放开 |
| `src/syntax/new_expr/index.ts` | `NewExpr` ClosureExpr 规则删除：`new heap fn[...]` 放行；`NewHead`/`NewOption`/`NewHeadRecovery` 门禁保留 |

语法层零改动（产生式本为 mvp 层子形态门禁）。`gc dyn`/`gc fn` 仍报 E0109（C1 门禁测试两例新反例覆盖）。

## 2. `decl_check` trait 结构校验（`checkTraitImpl`）

- **索引**：`DeclIndex` 增 `traits`；`impl Trait for T` 的方法登记键由 trait 名改为**具体类型名**（与 desugar `implOwner` 同口径——顺带修复 `c.draw()` 对 impl-for 方法的解析盲区）。
- **覆盖（`E0511`）**：trait 每个抽象方法须由 impl 块内同名兼容签名方法或 `Type` 自身 `impl` 方法覆盖（空块盖章）；`delegate Trait to self.x`（块内或目标结构体内）视为整协议合成，覆盖豁免。`impl` 目标解析到非 trait 声明报"目标不是 trait"；**未知名按 Q4 不连坐**（B4 同口径，spec 示例里未声明的 `StorageEngine` 不再误报）。
- **签名兼容 `sigCompat`**：形参个数/三态/类型、`self` 三态、返回、typeParams 数逐一比对，`Self` 归一到实现类型名。
- **里氏（`E0507`/`E0508`）**：impl 未声明 requires/ensures = **继承** trait（不违例，trait ensures 自动织入返回路径，§1.4）；声明了才做蕴含比较。无证明器 → `keyOf` 规范化文本相等 + `relBound` 轻量关系域（`x >= 0`/`x <= K`/`x == K` 归一 `{lhs,dir,val}`，支持 `result >= 1 ⊃ result >= 0` 协变、`n >= -5 ⊂ n >= 0` 前置弱化）。
- **已知边界**：E0506 效果子集律依赖 S1.4 `effect_inferencer`（语料保 `gap`）；包级孤儿规则依赖 M4 模块图；`T.Item` 因 impl 文法无 `type` 绑定位不可实现（§8.5 S1-10 待裁定）。

## 3. 擦除入口（§4.3 封闭表应用）

- **`checkErasure`**（decl_check 嵌套）：`want` 为 `heap dyn`/`heap fn`（`TypeRef{heap, TypeDyn|TypeFn}`）且实参 `typeOf` 确定为视图（`predicates.isViewType`，`baseIndex(idx)`）→ `E0203`。挂点：调用实参、`return`、绑定标注三处。Q4：实参类型推不出不连坐。
- **`new heap fn` 捕获**：借用（默认）/`mut` 捕获 → `E0205`（`own`/`copy`/零捕获合法）。
- **`sigOf`**：`dyn`/`heap dyn` 接收者方法调用解析到 trait 成员签名（self 已剔除）；顺带修复 impl 方法签名未过滤 `self` 的实参位对齐错位（此前 args[i] 错位一格）。
- **`desugar` CoreType 落点**：`TypeDyn` → `name("dyn",[trait])`（trivial/视图位）；`heap dyn` → `star{name("dyn",…)}`（unique）；`heap fn` → `star{closure}`（unique）。
- **`ownership_checker`**：`E0216` 对 `heap T` → `dyn`/`heap dyn` 形参豁免（借用/装箱擦除非解引用，§2.1）；`star{closure}` 豁免"heap 视图禁构造"（`heap fn` 是合法擦除载体非借用视图）。

## 4. 语料与基线

- 新增：E0511-N1/N2/N3/P1、E0203-N5/P4、E0205-N3/P2（8 条）；E0507/E0508 各 N1/P1 `gap→run`；E0302-N1/P1 期望剔除门禁码 E0109。
- 套件基线：E16 239 条 run 152/152、覆盖 99/99；E23 322 单元缺陷 0/0；E24 种子 1·1000 缺陷 0/0、误拒率 67.6%；E15 200 条（D1 +13 为 plan 文档搬迁失效链接，基线漂移非本片引入；delegate 豁免落地后 next/01 L98 的 E0511 条目消解，D3=9）。
- C1 门禁测试：`own`/`dyn`/`heap fn`/`new heap fn` 反例移出，增 `gc dyn`/`gc fn` 反例；正例集扩 S1.3 合法构造。

## 5. 待办（下一切片 jrt 侧 + §8.5 挂账）

`gen.ts`/`jrt`：实例化类型字典（`type_id`+谓词）、`dyn`/`heap dyn` 胖指针动态分发、`.try_as<T>()`、`heap fn` 盒装闭包求值与 m-2 误报；`heap T`→`heap dyn` 的 impl 关系校验（S1-13 待裁定）。
