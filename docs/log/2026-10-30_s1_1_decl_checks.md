# 2026-10-30 S1.1 声明级与类型级检查 + 解析修复 F3 / F4 + R6-F1 落地

计划：[`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) 阶段 1 · S1.1。规范出处：next/00 §2.2（缺返回）、§3（声明处类型可见）；core/01（字面量、构造头、模式形状）；core/02 §4.7（引用构造器）；surface/01（`new` 去向）；surface/02 §4（模块配对）；next/02（错误载荷，E0217 / E0218）。

## 交付

| 面 | 内容 |
| :- | :- |
| `src/verify/decl_check.ts`（新，约 1000 行） | 声明索引（struct / enum·error / 变体 / 自由函数 / impl 方法）+ 轻量类型推导（标注、名义构造、内建签名、`T!E`/`T?` 解包）；`checkLit` 逐点递归承载全部规则；未知名 / 调用保守不报（Q4 口径，`OPAQUE` 哨兵） |
| 声明 / 类型规则 | E0311 绑定类型本行不可见、E0312 字面量无约束、E0313 字面量越界与精确表示、E0314 初始化项形状、E0315 构造头不可构造、E0319 模式形状 + match 穷尽（bool / 可空 / 枚举变体）、E0320 `val` 可反驳模式 |
| 引用构造器 / `new` | E0304 直接嵌套、E0305 泛型实参代入后嵌套（含 `<T, E: Error>` 约束位）、E0306 `new heap own p`、E0307 `new` 不可构造头；`new heap own p` 不再连坐 E0304 |
| 错误与模块 | E0217 错误载荷非平凡值（Tier-1 白名单）、E0218 `parent` 字段链违反（自环 / 非错误 / 重名遮蔽）；E0501 `import ... .*` 与 `module X` 名不符文件主干 |
| R6-F1 | E0336：非 `void` 具名函数与**多行闭包**全控制流出口须显式 `return expr`；`if`/`match` 全分支显式 return 的尾表达式视为显式出口；`raise`/`break`/`continue`/`rcheck`/`mask`/`uncheck` 按发散计。裁定：单行尾值块闭包 `{ x + 1 }` 视同表达式体豁免（K0 A6-P1 锁定） |
| 解析修复 | F3：`if e is T { f, g }` 投机解析——先试字段模式、失败回退到 if 块；F4：`import ... .*` 识别并报 E0501（不坍缩为 E0105） |
| 蓝图可见域 | `jenny.ts`：`.jni` 各段检查时同文件 `jenny_decl` 段作为声明域传入（此前仅 `.jn` 侧配对时可见）；`.jn` 侧 `localBlueprints` 不变 |

## 摩擦点与修复

1. **数组 / 元组字面量期望沿元素下钻**：`data: [0, …]` 的字段类型 `[8]i32` 曾不传给元素 → 8 条 E0312 级联；改为 `elemOf(expected)`/`TypeTuple.items` 逐项约束。
2. **`expr?` 解包**：`ReturnSpec.type` 为裸 `T`（`! E` 在 `ret.error`），`PropagateExpr` 原按 TypeResult/可空解包失败返回 null → 透传兜底（`rb.peek()? == 10` 的 `10` 定型 i32）。
3. **`.jni` 测试段声明域**：jenny_test 段原无蓝图可见 → 136 处 E0311/E0312 级联；jenny.ts 按段过滤同文件蓝图 AST 解决。
4. **赋值目标不可见**：`x = 1`（未声明 x）按 Q4 免报，`lvalueType` null → `OPAQUE`（m1_gate B1 契约锁定）。
5. **`val` 不能注解 `T ! E`**：错误联合只在返回位与类型实参位（next/00 ErrorSpec）——`.jni` 中暂存错误结果的绑定改为 `assert(call is err(E.V))` 内联。
6. **闭包 E0336 边界**：单行尾值块豁免（A6-P1 `fn(x:i64)->i64 { x + 1 }`）；块内 ≥1 语句才按函数规则。

## F6 / R6-F1 迁移（按规范同批）

- `tests/sema/run_tests.ts` 等 6 个测试文件约 20 处补 `: T` 标注 / `return`；T18 的 unknownSites 用例改用 `match` 绑定保留不可推断位点；
- `benchmarks/seed_10` 18 文件约 45 处绑定标注 + 22 条 err 暂存内联；
- 35 号 A1-N2 / A2-P1 / A2-N1 补标注；
- spec_corpus 同批迁移（E0311-N/P、E0312、E0319-P2 known→run、E0501-N1 known→run、新增 E0336-P1/N1）。

## 验证

- `regress.ts` **24/24**：E9 语义（50+20+20+22+25）、E10 6、E11 14、E13 20/20、E14 run 29/29、E16 run 127/127（97/97 码覆盖）、E17 5、E19 tsc 0、E18–E24 不变；
- `diag-check` 103 码 / 15 别名 / 21 panic；
- E0205-P1 等旧闭包行为保持（尾值闭包不触发 E0336）。

## 遗留（归后续切片）

- E0336 对 `guard ... else` 内隐式返回、`pipe` 尾参、闭包跨行单语句块的边界按当前口径记录；
- A4-P3 / A4-N4 构建级（W0202 缓存差分）仍由 flow_summary_tests + m2_gate 承接；
- jrt/驱动扩展（字段默认值次序、A2-P3、错误方法族、ref_exec 被跳用例）为 S1.1 下一切片。
