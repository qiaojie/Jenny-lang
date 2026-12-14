# T-20261127-jrt-strict-eq-binop（B2a）独立验收报告

- **验收线：** `claude-acceptance`（编排批次 `B-20261127-jrt-strict`，`ACCEPTING`）
- **验收对象提交：** `8b62f624`（主控已与 `origin/develop` 对齐；merge-base `fae5badc`，改动 39 个文件）
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_Mp0XWA`
- **交接单 / 日志：** [`T-20261127-jrt-strict-eq-binop.md`](../handoff/T-20261127-jrt-strict-eq-binop.md) · [任务日志](../log/tasks/T-20261127-jrt-strict-eq-binop.md)
- **用户决策：** Q1 选 A（检查器补字面量模式族 / 范围校验并回写 `p.ty`，`gen.ts` 只读该类型；台账 `D309` 本单修复）
- **结论：** ✅ **已验收**

---

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 41/41（E16 语料 2534/2534、gap 25、known 4；E18 99 passed；E20 105 passed；E23 健全性缺陷 0/0；E24 0/0；E28 ✅；E36 写入冲突 0；E37 15 项一致；E16x 2563 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S54 F22 T7 R285 W112 K38 G9` |
| `impact_scan` | 可比文件 5995 个；预测清单之外的变化 0 处 |
| 新种子 fuzz | 种子 `114320003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**实施方数字核对：**

- `patch_census`：验收线另用两个解压目录双向实跑 `patch_census.py`（候选 / 基线互换），`jrt.ts` `0/0/0/65/1/6/0`、`gen.ts` `9/4/0/54/13/10/1`、`patterns.ts` `0/0/0/3/3/0/0`，合计与基线一致，与日志所报“7 列零净增”相符。
- `impact_scan`：日志 `impact-predict` 三个列表都是空的，主控实测“预测外 0 处”。新增拒绝只落在本单新建的 18 份语料上，这些文件在基线里不存在，不进可比集合，所以空预测和实测对得上。Q1 决策单里说的“带新增拒绝的 impact-predict”，在全仓可比文件上实际就是 0 处变化。
- E18 99、E20 105、E23 0/0、E16 2534/2534 等单项数字和事实块一致。批次种子 `114320000`～`114320002` 已登记进本批次 `fuzz_seeds.json`。主控种子 `114320003` 由前一提交 `f267e7ca` 登记。

## 2. 改动审阅与修法性质（独立判定）

| # | 改动 | 规则唯一定义处 | 验收线判定 |
| :-: | :--- | :--- | :-: |
| 1 | `jrt.ts` `eq()`：去掉 `Number()` 跨族强转和 `return a === b` 静默兜底；按同族逐支分派，跨族抛 `TypeConfusion`；`HandleV` / `ArenaPtrV` 只许同族或 `null`；`Rec` / `Enum` 的 `t` 不同时抛错 | `Runtime.eq` | 根本 |
| 2 | `jrt.ts` `binop()`：`IntV` × `number` 先抛错，浮点分支收紧为两侧都是 `number`；比较算符同口径 | `Runtime.binop` | 根本 |
| 3 | `jrt.ts` `valCmp()`：`Rec` / `EnumV` 的 `a.t !== b.t` 抛错，和 `eq()` 同一口径 | `Runtime.valCmp` | 根本 |
| 4 | `jrt.ts` `coerceFloatLitForType` / `litForType`：只把无位宽（`w === null`）整数字面量定型成 `f32` / `f64`，`binopForType` / `unopForType` 共用这一处 | `coerceFloatLitForType`（唯一） | 根本（B2b 应让 `coerce()` 也复用，日志“B2b 输入”已写明） |
| 5 | `jrt.ts` 浮点 / 整数内建、`from_bits`、`cast(-> f32/f64)`：不再兜底成 `0n` 或 `NaN`，改为抛错；`total_cmp` 只额外放行无位宽字面量 | 各内建分支 | 根本 |
| 6 | `jrt.ts` `defaultOfType("tup")` 改用 `this.arr(items)`（`t: "[]"`） | 元组值统一表示 | 根本（同源连带修，否则 FC-4 收紧后元组默认值判等会假报） |
| 7 | `jrt.ts` `matchAt` 的 `dyn` 向下转型：支持标量具体类型（整数按位宽区分）和内层模式递归匹配 | `matchAt` `variant` 分支 | 根本（核对补充 #2） |
| 8 | `core/ast.ts` `PatternLiteral.ty`；`patterns.ts` `checkPatternShape` 对非空字面量模式复用 `literalCompatCo` / `litRangeCheck` / `literalTyOf`，经 `effect()` 回写 `p.ty`；`dynDowncast` 下传 `dcast.concrete`；`ErrorUnion` 补字面量分支 | 检查器（复用既有字面量规则，没有另起一套） | 根本（`D309`） |
| 9 | `gen.ts` `literal()` 只读前端 `ty`（`LiteralExpr` 读 `e.ty`，`pat()` 读 `p.ty`），浮点发射 JS number，类型集形参发射 `rt.litForType` | 后端只消费检查器结论，没有影子推导 | 根本（FC-10 / FC-11） |

没有新增 `TEMP(`，没有平行状态表，也没有按语法形状特判。`checkPatternShape` 剩下的 4 处 `OPAQUE` 下传，日志 §0.7 已逐处说明合法程序走不到；验收线抽查了 `ErrorUnion` 和 `dyn` 两处，结论与日志一致。

## 3. 撤回变异（`/tmp` 临时副本，每刀只动一处，测后已删除）

| 刀 | 撤回内容 | 实测结果 | 判定 |
| :-: | :--- | :--- | :-: |
| M1 | `eq()` 恢复 `IntV` 与异族 `Number()` 强转比较 | E18 `jrt_tests` 退出 1（“应报 TypeConfusion（Int == bool），实际未抛”）；E20 `exec_tests` 退出 1（“--unchecked s1_int_bool 必报 illtyped，实际 pass”）；留出 `unchk/s1_int_bool` 由 illtyped 变 pass | 击杀 |
| M2 | 只删 `binop()` 的 `IntV × number` 前置 throw | E18 / E20 仍全绿：浮点分支已收紧为两侧都是 `number`，跨族落到末尾“不支持的运算”照样报 illtyped（留出 `s3` / `s4` 仍为 illtyped） | 双层防线互为兜底，属等价变异，不算漏测 |
| M2b | 只把浮点分支放宽回旧的混算条件，前置 throw 保留 | 同上，全绿；前置 throw 先拦住 | 等价变异 |
| M2c | 整段撤回（删 throw 并恢复旧混算分支） | E18 退出 1（“应报 TypeConfusion（Int + number），实际未抛”）；E20 退出 1（“--unchecked s3_int_add_flt 必报 illtyped，实际 pass”）；留出 `s3` / `s4` 由 illtyped 变 pass | 击杀 |
| M3 | `checkPatternShape` 非空字面量模式整段跳过（回到基线） | `spec_corpus --only=E0345,E0313`：524 条中 506 通过，新增 18 份 D309 语料全部转红 | 击杀 |
| M4 | `dynDowncast` 内层改回下传 `OPAQUE` | 语料 `E0345-N406` 缺 E0345；`E0345-P103` 接受但跑不通（`check_dyn_and_alias` illtyped `number == int`）；E20 退出 1；留出 `n17_dyn_inner` 变为零诊断 | 击杀 |
| M5 | `gen.ts` `LiteralExpr` 不传 `e.ty` | E23 `ref_exec` 健全性缺陷变为 0 / **1**（类型，`E0345-P103` 的 `Ev.V(1)`）；E28（含 SH/ 80 格）仍是异常 0；留出 H06 控制流壳浮点 9 格仍通过 | 击杀（只靠 E23 一处，见 §6 告知 2） |
| M6 | 删 `valCmp()` 的 `a.t !== b.t` 抛错 | E18 退出 1（“应报 TypeConfusion（valCmp Ordering vs Enum(EB)）”） | 击杀 |
| M7 | `coerceFloatLitForType` 放宽到已定宽 `IntV` | E18 退出 1（“应报 TypeConfusion（f64 + fixed i64）”） | 击杀 |
| M8 | 删字面量模式的 `litRangeCheck` | `E0313-N26`～`N30` 共 5 条缺 E0313 | 击杀 |
| M9 | `eq()` 的 `Rec` / `Enum` 类型不同改回 `return false` | E18 退出 1（“应报 TypeConfusion（Rec(A) == Rec(B)）”） | 击杀 |

交接单完成标准 2 的两刀都满足：撤回 `eq()`（M1）有 `Int` 与 `bool` 比较格转红；撤回 `binop()`（M2c）有 `Int` 与浮点混算格转红。

## 4. 五维留出探针

探针目录：[`2026-11-27_jrt_strict_eq_binop_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_jrt_strict_eq_binop_acceptance_probes/)，复跑命令 `bash run.sh <compiler 目录>`。

| 编号 | 维度 | 内容 | 候选 | 基线 |
| :--- | :--- | :--- | :-: | :-: |
| H01 | 1 本地 | 浮点位 `match` / `is` / `guard is`、十六进制和带下划线字面量、`f32` 位、`f64?`、结构体字段模式、`i8` 边界、`char` / `str` / `bool`、嵌套 `(Ev.V(1), 2)`；表达式层 `x == 2`、`x + 1`、`1 + x`、`x * -1`、`y += 1`、`??`、数组下标、元组分量、字段、枚举载荷；`x.total_cmp(1)`（3 函数，精确值断言） | 3/3 | 2/3（`total_cmp(1)` 基线把 `IntV` 当 `NaN`，结果错） |
| H02 | 1 本地·对抗 | `1 == 1.0`、`const K: f64 = 3`、返回字面量、`<T: Float>` 体内 `== / < / + / is`、`<T: i64 \| f64>`、泛型结构体 `Bx<f64> { v: 1 }`、整数元组判等、`(f64, f64)?` 的 `some((1, 2))`、`if` 表达式与浮点比较、一元负号（9 函数） | 9/9 | 9/9 |
| H03 | 2 别名 | 类型集候选是浮点别名 `<T: Mtr \| i64>`（`type Mtr = f64`）：模式、`==`、`+` | 3/3 | 3/3 |
| H04 | 1 / 5 | `dyn Sh` 内层 `f64(1)`、`f64(2.5)`、`i64(3)`、`Btn(b)`；`i64` 实参不得命中 `f64` 臂 | 1/1 | 0/1（基线 `dyn` 不支持标量向下转型） |
| H05 | 1 / 4 | `dyn` 整数按位宽区分：`u8` 不得命中 `i64(_)` 臂；直接传字面量 | 2/2 | 0/2 |
| H06 | 1 控制流壳 × 浮点 | `if` / `match` / `catch` / `??` 四壳在无期望位和容器位混写整数字面量与浮点（9 函数） | 9/9 | 9/9 |
| H07 | 1 文本族 | `String`、`str?`、`char?` 位的字面量模式 | 1/1 | 1/1 |
| N01～N18 | 1 本地·反例 | `i8` 写 128、`f64` 写 2^53+1、`char` 写 1、`str` 写 `'a'`、`bool` 写 1、元组嵌套异族、刚性 `<T>`、`<T: i32 \| bool>`、`<T: u8 \| f64>` 写 300、`guard is 2.5`、别名 `Small?` 写 256、结构体字段异族、闭包体、`some(true)` 对 `i64?`、`String` 写 1、`f32?` 写 16777217、`dyn` 内层 `f64("x")`、`usize` 写 2^64 | 18/18 按码拒绝（E0313 × 8、E0345 × 10） | 0/18（全部零诊断） |
| mod/main | 2 成员导入 + 3 模块限定 | `import case.units.{Meters, Reading, Pt}` 与 `units.Reading.Dist(2)`、`units.Meters`、`units.Pt { x: 5, y: 5 }`、本地 `type M2 = Meters` | 1/1 | 1/1 |
| mod/same_name | 4 同名异源 | `units.Meters = f64` 与 `units2.Meters = u8`、两个模块的 `Reading` 载荷族互换，同一字面量 `2` / `3` 按各自来源定型 | 1/1 | 1/1 |
| M01～M09 | 2 / 3 / 4 反例 | 模块限定变体写 `"a"`、成员导入变体写 2.5、限定别名 `is true`、成员导入结构体字段写 `true`、`units2.Meters` 写 2.5 / 变体写 300（同名异源）、改名形参写 2.5、本地别名套导入别名写 2^53+1；M09 同名的 `units.Meters`（f64）写 2.5 和 300 零诊断 | 9/9 | 1/9（只有 M09 零诊断一致） |
| pair | 5 `.jni` / `.jn` 配对 | 蓝图声明别名、带 `invariant` 的结构体、`f32` / `u8` 载荷枚举、类型集泛型；实现侧字面量模式、闭包体；`jenny_test` 10 条精确值 | 10/10 | 10/10 |
| U1～U4 | 运行期哨兵（`--unchecked`） | `i64 == bool`、`i64 + f64`、`i64 < f64`、`A == B`（不同结构体） | 4/4 illtyped | 0/4（全部静默 pass） |

**合计 62 格：候选 0 不符；基线 34 不符**，全部是本单修复点：D309 漏报 26 格（N01～N18、M01～M08），`dyn` 标量向下转型 3 格（H04、H05 × 2），`total_cmp(1)` 1 格（H01），运行期哨兵 4 格（U1～U4），合计 34 格。同名遮蔽这一维，泛型形参与外层导入别名同名会被 `E0316` 直接拒绝（两侧一致），所以改用“同名异源”成对探针（`units.Meters` 与 `units2.Meters`）。

## 5. 结论

- **已验收。** 本单引入的健全性缺陷为 0：E23 / E24 / 主控 fuzz `114320003` 均为 0/0，留出探针 62 格符合。修法逐项判定为根本修法；交接单完成标准 1～6 都已满足；Q1 选 A 的范围（检查器校验、`p.ty` 回写、`gen.ts` 只读、FC-11、语料）已全部落地。
- 台账：`D309` 总览状态改为“已验收”，状态轨迹追加“已验收（根本，报告 2026-11-27_jrt_strict_eq_binop_acceptance.md）”。`D307` 和 `D308` 是范围外既有 Minor，仍开放，留给 B2b 或清债。
- 本单不落地提案，没有提案状态需要收尾。

## 6. 需留意事项（告知）

1. **台账：** `D309`（🔴 Major）在本单根治并已验收。实施方另外新登记了两条范围外 Minor：`D307`（`for i in 0..n` 丢失 `u8` 位宽）和 `D308`（类型集泛型体内字面量 `e.ty` 落成 `i64`），都还开放，作为 B2b 的输入。验收线没有发现需要新登记的问题。
2. **门禁覆盖面提醒：** E28 `SH/` 段 80 格的接受格全部是 `i64` / `bool`，没有一格接受的浮点族格。控制流壳里“整数字面量与浮点混写”这种合法写法，目前只有验收留出 H06（9 格）覆盖。而且撤回 `gen.ts` 的 `e.ty`（M5）后 H06 和 E28 都不变红，因为这些位置在 `decl` / 运算路径上另有定型。`gen.ts` 字面量按类型发射这一条，现在只靠 E23 的 `E0345-P103`（`Ev.V(1)`）一处锁住。建议 B2b 收紧 `coerce()` 时，往 `SH/` 段补浮点族接受格。
3. **顺手同源修复（都在本单设计卡内）：** `defaultOfType("tup")` 的元组标签统一了；浮点 `total_cmp(1)` 基线算错（把 `IntV` 当成 `NaN`），本单修正；`dyn` 标量向下转型（`d is f64(1)`、`d is u8(_)`）基线不支持，本单补上，整数按位宽区分。
4. **死代码提醒：** `f64` / `u8` 的 `min` / `max` / `clamp` 没有在 `library/builtin/scalars.jni` 里登记，检查器会以 `E0339` 拒绝。所以本单在 `jrt.ts` 对这几个内建的收紧（FC-7 / FC-8）只有 `--unchecked` 路径能触达。这不影响本单结论，但要知道这部分没有走真实入口的正例。
5. **`invariant` 不在 jrt 执行：** 留出 pair 探针顺带观察到，结构体 `invariant` 在参考执行里不检查（基线同样，整数字段也一样）。这与本单无关，属既有设计现状，验收线不登记台账，只在这里记录观察。
6. **字面量模式诊断码：** 异族用 `E0345`，越界、精度不足或浮点进整数位用 `E0313`。这是从 core/01 §1.1 ⑦ 与第 4 条、§1.4 第 3 条推出来的，由用户 Q1 选 A 一并认可。`T ! E`、`dyn`、`[]u8` 位拒绝字面量模式是推导结论，不是规范原文，日志 §0.1 第 5 条已注明。

## 7. 流程摩擦

无。
