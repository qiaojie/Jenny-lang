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
- ~~jrt/驱动扩展（字段默认值次序、A2-P3、错误方法族、ref_exec 被跳用例）为 S1.1 下一切片。~~ → 已于 2026-10-30 同文件续作收口（见下节）。

---

# S1.1 jrt/驱动扩展（2026-10-30 续作）

## 字段默认值求值次序（R0 G8 收口）

`gen.ts` 结构体构造原实现先求全部书写初始化式、再统一求省略字段默认值（日志登记的 G8 偏离）。按准出裁定「构造时、在省略字段的声明位置求值」改为：**按字段声明序遍历，书写式命中取书写式、否则取默认值**，临时量仍全部 `held` 后统一建 `rt.rec`——构造事务与失败回卷不变。

口径说明：书写式在该模型下实际按声明位插槽求值——当书写顺序与声明顺序不一致时，与 core/02 §3.2「初始化式按书写顺序」字面条文存在交界。语料与 seed_10 无乱序书写用例，此处按 G8 声明位裁定执行，登记待用户裁决是否需修条文。

运行级验证（`exec_tests.ts` 新增 2 例）：
- 次序：`{ a: i64 = boomDiv(), b: i64 }` + `{ b: boomReq(0) }` → `DIVIDE_BY_ZERO` 先于 `CONTRACT_VIOLATION`（旧实现会先撞后者）。fault 不回卷为既定 MVP 语义，信号用 fault 类别区分；
- 事务：`{ a: String = mkStr(), b: i64 }` + `{ b: maybe()? }` → `?` 回卷把 a 的 strbuf 临时量恰好析构一次、无泄漏（旧实现 b 先失败、事件为空）。与 `ownership_tests.ts` 的 A2-P3 互补（书写式失败、默认式失败两侧均锁定）。

## 错误合成方法族与 parent 链（core/04 §2.3–2.4）

- `gen.ts`：`emitError` 为每个 `ErrorDecl` 登记 `rt.defineError(name, {Variant: {msg, rec}})`——msg 为 `= "…"` 声明文案（`unquote` 解码），rec 为记录字段名表（`parent` 位置索引来源）。
- `jrt.ts`：`errors` 表 + `builtin` 末尾错误分派——`message()`/`declared_message()`（声明文案 → `T.V` 兜底，字面量态 String 不分配）、`format()`（沿 `errorParent` 逐层 `this.call(message)` 以 `": "` 连接）、`into_parent`（`take` 消费外层移出 parent，无 parent 得 `null`）、`variant_name()`（静态区 `str` 视图）、`error_code()`（fnv1a32(t)<<32|fnv1a32(v) 的 i64；pkg.mod 限定名属 C ABI 层不建模）、`to_any_error()`（同构布局零指令转型，原值返回）。
- `format()` **不可覆写**：`call()` 查用户方法表时对错误类型跳过 `format`（impl 里的 `format` 定义不生效），`message`/`declared_message` 仍按用户方法优先命中（覆写优先、declared 可旁路）。

`exec_tests.ts` 新增 3 例覆盖：impl 覆写 > 声明文案 > 限定名兜底三级、`declared_message` 旁路、两层/三层链 `format`、`into_parent` 拆链、`to_any_error` 后 `format` 仍分派、用户 `format` 覆写无效、`variant_name`/`error_code` 冒烟。

## ref_exec 被跳用例复核（F3 / E0315 / E0320）

`--verbose --details` 全量复查「未验证」24 单元：F3 相关用例（`is` 字段模式）已随解析修复自动转正执行（`E0319-P2`、`E0211-P2`、`E0320-P1` 均在干净集）；`E0315-N1`/`E0320-N1` 为编译期正确拒绝（属拒绝桶非未验证）。其余未验证均为正当不可执行：FFI（`import c`，E0204）、`static FiberLocal`/`ThreadLocal`（E0704/E0713/E0714、A9，属 M6）、泛型/路径实参驱动构造不出（E0305/E0318）、纯声明文件无可调用函数（E0108/E0213/E0217/E0218/E0226/E0506-8）。差分基线不变（E23/E24 同基线）。

## 验证

- `regress.ts` **24/24**：E20 20→25（新 5 例），E23/E24 差分基线不变，其余各项同 S1.1 静态段基线；
- `tsc --noEmit` 0 错误。

---

## 验收修复（2026-10-30，验收报告 `docs/tests/2026-10-30_s1_1_acceptance.md`）

首轮验收结论"不通过"（3B/3M/4m），本段为修复轮。健全性门禁本身全绿，问题集中在规范符合性与差分工具。

### B1：F3 投机解析回归——修复

`rd_parser.ts` 变体模式分支：投机解析采纳字段模式的条件从"能按字段模式表解析出 `}`"改为"**且 `}` 后紧跟 `{`**"。无字段模式时 `{` 一律为块，修复 `if e is State.Done { a } else { b }`（值位置与语句位置）回归；字段模式 `is E.V { x, y } { body }` 不受影响（探针 `b1_probe.jn`/`b1_probe2.jn` 双向锁定）。消歧条文属规范缺口，提案措辞登记 §8 S1-1 待裁定后回填 next/00 附录 B.2 第 7 条。

### B2：构造求值次序——恢复规范口径

`gen.ts` 恢复"先按书写顺序求值全部书写初始化式，再按声明序求值省略字段默认值"（S1.1 前实现）。原"声明序遍历插槽"实现使乱序书写的初始化式按声明序求值，违反 core/02 §1 第 3 条。`exec_tests.ts` 两例改写为 (a) 口径并补**乱序书写**回归（`{ b: boomReq(0), a: boomDiv() }` 先撞 `CONTRACT_VIOLATION`）；默认值与书写式的相对次序在规范中确无规定，登记 §8 S1-2 待裁定。

### B3：E0336 块体闭包豁免——撤销

`decl_check.ts` 撤销"块内无语句即豁免"：`ClosureExpr` 只要 `body.kind === "Block"` 且返回非 `void`，一律 `checkReturnExits`。35 号 A6-P1 按验收建议迁移为 `=> x + 1` 简写；同批迁移其余 5 处同形闭包（`tests/sema/type_tests.ts`、`flow_summary_tests.ts`、35 号 A14-P2、`tests/runtime/view_tests.ts` 等）。`fn { … }` 块体即"多行闭包"，与行数无关。登记 §8 S1-3 待裁定确认。

### M1：`corpus.ts` 声明域——修复（seed_10 回归）

根因：`checkerVerdict` 对每个 segment 一律用同文件全部 AST 做声明域，`.jni` 蓝图测试段拿不到 `jenny_decl` 声明段 → seed_10 十个基准全部误报 `E0312` 退出"接受"格。
修复：
- `fence_extractor.ts` 导出 `isBlueprintFence`（`jenny_decl`/`jenny_test`/`jenny_fixture`）；
- 新模块 `src/frontend/module_scope.ts` 导出 `segBlueprints(segs, i)`（同文件蓝图段集合，与 `jenny.ts` 口径一致），`jenny.ts` 与 `corpus.ts` 共用；
- `checkerVerdict` 改为按段取 `segBlueprints` + stem 配对 `.jn`/`.jni` + 与 `jenny.ts` 对齐的 `checkMissingImpls`/`checkMissingEnsures` 逐段调用（修复误传 `unit.source` 给 ensures 检查的形参错位）。
复跑：seed_10 十单元全部回到接受格；E23 干净 78→87、非内存规则拒绝 35→26；E24 种子 1 实测 181 种子 / 775 变异体 / 0 缺陷（接受 333、干净 219）。

### M2：E0319 一码两义——登记待裁定（S1-4）

穷尽性并入形状码未经裁定；新码 `E0337_NON_EXHAUSTIVE_MATCH` 建议与整数/字符串无 `_` 穷尽检查一并登记，待用户确认后实现。

### M3：规范问题登记——§8 S1-5/S1-6/S1-7

可失败调用结果无法绑定（S1-5）、E0336 出口/发散定义缺失含 `guard else`/`pipe` 尾参/`while true` 误报边界（S1-6）、`format()` 不可覆写的落地方式（S1-7）均已登记。

### Minor

1. 35 号 A2-P3 注记已含运行级承接说明（M2b-1 R3 + 本片 `exec_tests` 事务用例）；
2. seed_10 `.jni` 迁移行 8 格缩进修为 4 格（23 处）；
3. 整体规划 §4.2 S1.1 行已标记状态；
4. E0336 边界随 S1-6 登记。

## 复测

- `regress.ts`：复跑见下；
- E23：301 单元、干净 87、未验证 22、缺陷 0、非内存拒绝 26；
- E24：种子 1 / 1000 次 → 775 变异体、0 缺陷、疑似误拒率 73.2%。

---

## 第二轮验收修复（2026-10-30，第二轮验收"不通过"：新 B4 + M4 + m5）

### B4：构造导入/未声明类型误报——修复

`decl_check.ts` `checkConstruct`：构造头解析不到声明（`idx.structs`/`variantOf` 均不中）时按 Q4 不透明返回，不再报 `E0315`；`E0315` 只对**已知不可构造头**报出——core/01 §1.2 清单（`str`/`literal`/`String`/`void`/`never`）、全部标量名、内建名义类型（`Vec`/`SlotBuf`/`Result`/`Option`）与声明内枚举/错误名（`NONCONSTRUCTIBLE_HEADS` + `idx.enums`）。`checkLit` 的字段/位置/fill 字面量约束在头未解析或字段未知时一律 `OPAQUE`，消除 E0312 连坐（`Foo {1}`、`str {x:1}` 的字段字面量均不报）。探针：导入 `Point`、未声明 `Foo`、限定名 `geo.shapes.Point` 均零诊断；`str {x:1}` 只报 E0315。

语料转正（E16 220→223）：
- `E0319-P3`：B1 消歧回归入库——值位置 `val r = if e is State.Done { a } else { b }` 与语句位置 `if e is State.Done { return a } return b`（可执行 `probe()` → 干净）；
- `E0315-P2`：导入/未声明/限定名三种未解析头 → 期望 `-`（运行级 `unrunnable` 计入未验证——gen 拿不到声明，属正当）；
- `E0315-N2`：`str { x: 1 }` → 只报 `E0315`。

### M4：B1 回归用例入库——随 E0319-P3 完成。

### m5：D3 定性订正

`next/04` 四条 `E0315`+`E0312`（L175/445/469/500，`new arena(a) AstNode` 等未声明头）与 B4 同根因，修复后自动消去；`next/04` L569 `new arena(a) str { raw }` 属跨卷规范冲突（`str` 作 arena 头 vs core/01 §1.2 不可构造），登记 §8 S1-8；`next/02` 两条 `new shared(…)` `E0312` 是检查器缺口（标注约束未穿存储类头），挂 S3.3；`next/04` `E0311`/`E0106` 为示例自身问题按 F10。spec_audit D3：13→9（E15 基线 191→187）。

## 复测（第二轮）

- E23：304 单元、干净 88（E0319-P3 `probe()` +1）、未验证 23（E0315-P2 运行级 `unrunnable` +1）、非内存拒绝 27（E0315-N2 +1）、健全性缺陷 0；
- `tsc --noEmit` 0 错误；`regress.ts` 复跑见提交记录。
