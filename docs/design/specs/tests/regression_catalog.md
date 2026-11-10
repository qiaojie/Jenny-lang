# 回测清单

> **状态**：现行（2026-10-28 建立，[计划](../../../plan/archive/regression_catalog_plan.md)）。
> **定位**：改动或新增规范时的回测入口。**只做索引**：用例的程序形态、期望与推导链都留在原出处，本清单只写 ID、出处与归属，不复制内容。
> **运行**：`node compiler/tools/regress.ts` 跑 §1 全部可执行项并与基线对比；`node compiler/tools/regress.ts --catalog` 校验 §5 各出处的用例 ID 都已在 §3 或 §4 登记。
> **纪律**：见 [AGENTS.md](../../../../AGENTS.md) §3.3 第 4 条。

---

## 0. 用法

1. 按改动位置查 §2，得到要回测的公理与套件；
2. 跑 §1 全部可执行项（不论改动位置，一律全跑，耗时数秒）；
3. 对 §2 查到的每条公理，在 §3 中逐条回测：35 号中 `run` 模式由脚本判定；`gap` / `parse` 模式看脚本报告的状态有无变化；其余纸面用例按原出处的推导链重新推导，推导依据若被本次改动触及，须重写推导链并在本次改动的日志中登记；
4. 结果不同于基线时，在改动的日志或推演报告中逐条说明；基线数字变化须同步更新 §1。

## 1. 可执行套件与基线

在 `compiler/` 下运行；Node v24（见 MEMORY.md §5）。

| # | 项 | 命令 | 覆盖 | 基线（2026-10-28） |
| :-: | :--- | :--- | :--- | :--- |
| E1 | 文法真值源 | `src/jenny.ts grammar-check` | next/00 §1.2、§1.5、附录 A 与生成物四方一致 | 通过 |
| E2 | 诊断登记 | `src/jenny.ts diag-check` | next/08 与编译器码表、规范引用一致 | 通过（126 码含 7 退役、20 别名、23 故障名；2026-11-10 S2.1b-4 第 4 步（台账 D43）：登记 E0350_AMBIGUOUS_MODULE_NAME。此前 125 码含 7 退役；2026-11-09 R15 S6-4（台账 D25）：W0301 退役，最后全名入退役名，E0304 / E0305 判定扩到直接内层为 `T?`。此前 124 码含 6 退役（实测已是 125 码，E0113 登记时没同步本格）；2026-11-04 P-24：登记 E0516/E0517/E0518；2026-11-03 P-23：登记 E0349；2026-11-02 S2.1b-3：登记 E0348；S1.6：登记 E0345 / E0346 / E0347；此前 116 码含 6 退役 / 19 别名 / 23 故障名含 2 退役；2026-10-31 S1.4b-1：E0905 退役；S1.4b-2：E0514 更名 E0514_INVALID_PACKAGE_MANIFEST，旧名入退役别名；S1.4b-3：E0339 登记；S1.4b-4：E0505 由预留升格为现行；S1.4c-1：E0340/E0341/E0515 登记、E0513 转现行；2026-11-01 S1.5：E0509 移入退役名，E0506–E0508 与 E0512 随 next/01 升格现行；P-17：E0342/E0343/E0344 登记现行） |
| E3 | 属性登记 | `src/jenny.ts attr-check` | next/09 与编译器属性表、规范引用一致 | 通过（11 属性；2026-11-01 P-17：登记 `@builtin` 内部属性） |
| E4 | C1 门禁 | `tests/c1_gate/run_tests.ts` | 前端准出：解析、往返、deferred 门禁（15 条反例）、`new arena(mut a)` 迁移诊断 | 7 通过 |
| E5 | 文法自检 | `tests/grammar/run_tests.ts` | 语法表生成器（附录 A 142 条产生式、49 关键字（2026-11-02 P-07 删 `try`）；2026-10-28 B4 增 `PlaceCall`，2026-10-30 S1-10 裁定增 `AssocTypeBinding`，2026-10-31 S1.4c-2 增 `TypeQueryExpr`，2026-11-01 P-17 增 `const` 关键字与 `ConstDecl`/`TypeAliasDecl`/`ConstGenericParam`/`TypeUnionBound`/`ConstArgExpr` 等 7 条产生式） | 12 通过 |
| E6 | 词法 | `tests/lexer/run_tests.ts` | 词法与 ASI | 28 通过 |
| E7 | 命名基线 | `tests/naming/run_tests.ts` | 命名统一迁移的语义基线 | 6 通过 |
| E8 | 解析 | `tests/parser/run_tests.ts` | 产生式覆盖、往返 | 31 通过（2026-11-09 R15 S6-6 台账 D26：加打印器往返 1 组——20 种类型写法打印后再解析得到同一 AST，可空切片 / 数组 / fn / 嵌套可空要加括号；此前 30 通过） |
| E9 | 语义 | `tests/sema/run_tests.ts` | M1 语义检查 + C3.1 类型底座 + C3.2 视图来源与逃逸 + S1.4c-1 内建登记与方法 + S1.4c-2 运算符重载与编译期类型反射 + S1.4c-3 `Eq`/`Ord`/`Hash` 合成、标量端序与 `std.mem` 原语 + S1.5 泛型约束与效果推导 + P-17 `const` CTFE / `type` 别名与候选集泛型 / `setCalls` / `evalLayout` / `FaultCode` | 187 通过（run 50 + type 24 + view 20 + freeze 22 + flow_summary 39 + builtins 16 + operators 7 + mem_and_traits 9；2026-10-28 C3.7 增 T21–T23；2026-10-31 S1.4b-1 增 T24；S1.4b-2 增 flow_summary T26–T31；S1.4b-3 增 flow_summary T32–T33；S1.4b-4 增 flow_summary T34–T36；S1.4c-1 增 builtins T1–T10；S1.4c-2 增 operators T1–T7；S1.4c-3 增 mem_and_traits T1–T9；2026-11-01 S1.5 增 flow_summary T37–T39；P-17 增 builtins T11–T16） |
| E10 | M1 准出门禁 | `tests/sema/m1_gate.ts` | E0101–E0108、E0201、E0211、E0214 正反例；seed_10 配对 | 6 通过 |
| E11 | 诊断格式 | `tests/diagnostics/run_tests.ts` | 注册表解析、计数快照、生成物一致、诊断输出 | 14 通过（计数快照随 next/08 增删码同步；S1.4b-2 改为退役 5、别名 18；S1.4b-3 增至 110 码；S1.4c-1 增至 113 码；2026-11-01 S1.5 改为退役 6、别名 19；P-17 增至 116 码；2026-11-03 P-23 增至 121 码、编译器使用名 84→85；2026-11-04 P-24 增至 124 码） |
| E12 | 表面基线 | `tests/surface/run_tests.ts` | 表面统一迁移的语义基线与 ABI 字符串 | 24 通过 |
| E13 | seed_10 | `src/jenny.ts check <file>`，`benchmarks/seed_10` 下全部 `.jn` / `.jni` | 端到端解析与 M1 语义 | 20 / 20 退出码 0 |
| E14 | K0 公理语料 | `tools/k0_axiom_examples.ts` | [35 号](./35_k0_axiom_examples.md) | 74 条（2026-10-30 M-S1：A7-N1 / N2 翻转为 A7-P2 / P3，新增 A7-P4、A7-N3、A7-N4）：run 32/32；gap 3（待组件 3——构建级 A4-P3 / A4-N4 由 flow_summary_tests 与 m2_gate 承接、A2-P3 待 M2b，已命中 0，误报 0；2026-10-30 S1.4 BoundsProver 落地后 A8-P1 / N1 转正、A8-P2 静态转正（运行期由 jrt INDEX_OUT_OF_BOUNDS 断言覆盖））；parse 39/39（2026-10-28 C3.5 增 A4-P2 / A4-N3 / A6-N3；M-S1 增 3） |
| E15 | 规范审计 | `tools/spec_audit.ts` | 关键字、旧拼写、未决项登记等（D1–D5） | 退出码 0；211 条（D1 20、D2 0、D3 15、D3f 34、D4 68、D5 74；2026-11-03 S2.1b-3 二次复验修复：延迟域属主类型名（`FiberLocal`/`BumpArena`/锁族等）在类型位出现补发真实 E0109，next/02、next/04、next/05 候选卷示例块 D3 8→15、D3f 39→34，全部为真门禁码命中；裁定 A 后 core/04 `sum_prefix` 与 next/05 `v[i]` 的 i64 下标恢复合法；2026-11-03 S2.1b-3 复验修复：core/01 §1.4 改写新增 1 条 D3（候选卷代码块）、修复后 D3 8 项中 6 项真门禁、2 项 i64 下标 E0345（裁定 A 后消失）；2026-11-02 S1.6-6：15 个省略辅助声明的示例块标 fragment，D3f 收只报 E0347 的 fragment）；2026-11-02 合入 develop（P-21 Arena 提案 + 39 号重推）后总数 196→208、D5 76→74；2026-10-31 S1.4b-1：`next/04` L569 `new arena(a) str` 改 `a.alloc_str` 消去 1 条 D3 `E0315`；S1.4b-3：`surface/03 §6` 增加最小 `std` 示例 1 条 D1；S1.4c-2：`next/01` 新增运算符与反射示例 8 条 D1、`TypeQueryExpr` 落地消去 1 条 D3；S1.4c-3：消去 1 条 D1；2026-11-01 S1.5：`next/01 §5` 拆分为 §5.1/§5.2 消去 1 条 D3，升格现行消去 2 条 D5；P-17：增 `const`/`type` 规范示例与跨卷更新） |
| E16 | 规范语料 | `tools/spec_corpus.ts --strict` | `compiler/tests/spec_corpus/`：按诊断码组织的正反例，next/08 全部现行 / vnext 码各至少一条反例与一条近邻正例（[计划](../../../plan/archive/spec_corpus_plan.md)） | 574 条：run 512/512、gap 62（2026-11-10 S2.1b-4 验收后落地 D47～D50：E0347-N5～N10、P4（已装载模块未知成员、未导入路径、类型位置、模块路径不是值）、E0316-N2、E0317-N10（gap 转正）～N13、E0339-N13、P5；E0506-N1 改用真实成员 `net.connect_timeout`；此前 561 条：run 498/498、gap 63；S2.1b-4：第 3 步 E0339-N8～N12、P4 用 5 + 1 条、E0348-N2 改用切片接收者；第 4 步（台账 D43）E0347-P3、E0317-P5、E0317-N9、E0350-N1/N2/P1 共 6 条 run、E0317-N10 一条 gap——同模块两个同名自由函数规范要求 E0317、检查器尚未实现，见任务日志“待用户裁定”；此前 548 条：run 486/486、gap 62）（2026-11-09 R15 S6-1 补（台账 D40 的边界）：宿主是语句级临时值的借用绑定仍按块内局部计——入库 E0202-N17（视图出臂进外层绑定，临时值在语句末先死）、P8（臂内消费，合法）；此前 546 条：run 484/484）（2026-11-09 R15 S6-6（台账 D27）：补入 E0349-N5（链式 `v.iterate().len()`、分组迭代源 `(v.iterate())`、if 分支值位，仅报 E0349，分组迭代源不再级联 E0345）；此前 545 条：run 483/483）（2026-11-09 R15 S6-4（台账 D30，用户裁定）：入库 E0203-N7（`import c` 的外部值写进 `mut` 形参的视图字段）、P5（写入 `In` 来源与标量字段）两个带 FFI 清单的目录型用例；此前 543 条：run 481/481）（2026-11-09 R15 S6-4（台账 D29，用户裁定）：入库 E0347-N3（形参／返回／字段／标注／泛型实参／构造头／`new` 头／`impl` 目标／trait 约束共 10 处未声明裸名）、N4（未导入的限定名首段 `zz`）、P2（成员导入、模块末段限定、导入路径完整限定、本模块声明、类型形参，均可见）；E0315-P2 的 `Foo` 改为成员导入；此前 540 条：run 478/478）（2026-11-09 R15 S6-4（台账 D28，用户裁定）：入库 E0317-N7（字段是函数值、同名方法，`s.m(1)`）、N8（trait `impl` 的方法与标量字段同名）、P4（字段与方法不同名，结果可区分）；此前 537 条：run 475/475）（2026-11-09 R15 S6-4（台账 D25，用户 2026-11-09 裁定）：W0301-N1／P1 并入 E0304，目录删除（N1 → E0304-N2，P1 → E0304-P2）；入库 E0304-N3（分组 `heap (T?)`）、N4（别名展开）、N5（`handle T?`，E0109 与 E0304 同报）、P3（具名 struct 字段包可空值）、E0305-N2（`Box<Node?>`）、P2（`Box<Slot>`）共 8 条；覆盖 117 / 117 码。此前 531 条：run 469/469）（2026-11-09 R15 S6-1（台账 D40）：E0202-N14（match 臂借用绑定的视图出臂后覆写宿主）、N15（`if is`，`own` 移交宿主）、N16（`for` 元素的视图赋给循环外变量）、P7（形参宿主，视图随返回值流出，Place(e) 合法）；此前 527 条：run 465/465）（2026-11-09 R15 S5e：E0202-P6（台账 D39 用户裁定：借用模式绑定不算块内局部）；E0515-N6（台账 D38，for 区间非字面量端点不满足 Int）；P-25 组 2、组 3，括号透明 D12：入库 21 条——组 2 反例 E0207-N24（P25-G2-N1）、N25（G2-N4）、N26（G2-N6）、N27（G2-N7）、N28（台账 D10：视图加标量字段的 `Sc` 只读形参擦除后返回）、E0202-N9（G2-N2）、N10（G2-N5）、N11（G2-N9 具名 str 槽覆写）、E0106-N4（G2-N8），正例 E0207-P14（G2-P1、P3，驱动豁免）、E0106-P3（G2-P2）；组 3 反例 E0202-N12（G3-N1）、N13（G3-N2）、E0207-N29（G3-N3），正例 E0202-P5（G3-P1）；括号透明 E0311-P3、E0312-P4、E0336-P3、E0309-P2、E0313-N5、E0205-N4。此前 504 条：run 442/442）（2026-11-06 R15 S2（P-25 组 1）：入库 E0345-N55～N64 共 10 条隐式视图构造拒绝反例（G1-N1、N4～N11b）；迁移 6 条为显式写法：E0207-N19/N20/P6/P7/P8 改 `a.as_slice()`，E0345-P1 改 `.as_slice()` / `.as_str()`。此前 492 条：run 430/430）（正例执行门禁：run 判定的正例须 load+drive+unitOutcome 干净，驱动局限/无入口经 `// exec:` 头注豁免 42 条）；gap 62（误报 0；2026-11-04 S2.1b-3 R9 返工（验收报告 §16）入库 13 条、改写 1 条：E0105-N3/N4（`W<u8>.mk()`、`W<u8>.K` 解析拒绝，P-24 §10 第 9 项）、E0226-P2/P3/P4（R9 入库的 N2/N3 在实例化点报 E0226；2026-11-05 R1-D 起改为接受锁 P3/P4，P2 与 P4 驱动豁免，执行由 E28 `r9/dr*` 断言）、E0317-N6/P3（包目录：IT-4 包级不相交，跨模块同 trait 同目标拒、不可合一目标收）、E0345-N53（记录变体字段默认值类型检查）、E0345-N54/P17（泛型函数名作值按期望 fn 类型绑定，next/01 §3.4；P17 驱动豁免，执行由 E28 `r9/fv_*` 断言）、E0517-P2/N3/N4（drop 目标换序合法、非线性与嵌套特化拒，P-24 §10 第 10 项）；E0518-P1 改为两 impl 按期望类型选定 `W.mk()`；2026-11-04 P-24 / S2.1b-3 入库：E0516/E0517/E0518 正反例、E0317/E0339/E0512/E0515 目标模式相邻例、字段默认值 E0345-N43～N51、assert 实参位 E0345-N52 共 38 条；2026-11-03 S2.1b-3 五次复验修复（R6）：P-23 §6 全 32 行入库——新增 E0345-N37（`for` 迭代区间接收者 `.iterate()` elem 推导反例）、E0345-P15（`(0..3).iterate()`/`(0..=2).iterate()`/区间形参 `.iterate()`/`mk().enumerate()` 正例）、E0345-P16（`String`/`str`/`literal`/`heap Vec`/`[N]T`/`heap [N]T`/`v.as_slice()`/`a[0..2]`/`v[0]`/`h.d` 迭代源正例）、E0345-N38（`SlotBuf`/`SlotPut`/`dyn`/`i64`/`bool`/`T?`/泛型形参迭代必拒）、E0349-N4（`v.iterate()` 作 `&&`/条件/嵌套调用实参位非法仅 E0349）、E0349-N5（链式 `v.iterate().len()`/分组 `(v.iterate())`/if 分支值仅 E0349）、E0211-N8（`v.iterate()`/`v.enumerate()` 迭代源 own 移出必拒）、E0211-P7（`for own x in own` 消费 Vec/[N]T/heap Vec/切片正例）、E0105-N2（用户 `iter fn` 声明 deferred）、E0109-N3（`|>` 左端 iter 调用 deferred）、E0312-P3（`for x: u8 in (0..3)` 端点按绑定注解定向）、E0315-P3（`mk().iterate()` 调用返回值接收者正例）、E0348-P3（`for i, x in v.enumerate()` 索引绑定按值）、E0346-P3（`for x in a` 定长数组、`for own x in own c` 形参切片正例）、E0108-P2（`for` 双绑定仅末位 own 之外形态）共 16 条；`E0211-P7` 参数改 `own` 修复非法消费源；2026-11-03 P-23 检查器侧：新增 E0349-N1（iter fn 调用作绑定初值非法位）、E0349-N2（裸语句/函数实参位非法）、E0349-P1（`v.iterate()`/`(0..3).iterate()`/`v.enumerate()` for 迭代源正例）共 3 条；2026-11-03 S2.1b-3 四次复验修复（R4）：新增 E0346-N3（非泛型被调带显式实参拒）、E0346-P2（`ge<i64>(n)`/`a.gm<bool>(u)` 显式泛型调用正例）、E0345-N32（非二元负载配双绑定拒）、E0345-N33（双绑定注解与负载分量不相容）、E0345-P13（`for i,x in v.enumerate()` 双绑定解构正例 + heap 包装容器遍历）、E0345-N34（`Self` 代入接收者实例 `Gb<bool>.me()`↛`Gb<i64>`）、E0345-N35（`[]i32`↛`[]i64`、`Vec<bool>`↛`Vec<i64>` 不变式）、E0345-P14（`Gt.S(1)`/`Gt.N`/`Gb{v:1}` 按期望类型定型正例）、E0345-N36（`Gt.S(true)`↛`Gt<i64>` 载荷不符）、E0313-N3（`Gb{v:999999}` 进 `Gb<u8>` 位精确越界）共 10 条；2026-11-03 S2.1b-3 三次复验修复（R3）：新增 E0345-N23～N26（可空宿主未窄化作字段赋值/复合赋值/下标写目标，含嵌套）、E0345-N27～N29（for 迭代源不可迭代：bool/可空/数值）、E0345-N30～N31（名义实例实参逐个比较 `Gb<bool>`≠`Gb<i64>`、常量实参按值 `Gn<3>`≠`Gn<4>`）、E0345-P10（常量形参转发 `N:=M`、`A<M>` 字段替换、省略实参构造头按字段推导、显式 `g<3>(x)`）、E0345-P11（`?.` 读可空字段压平 `B?` 非 `B??`）、E0345-P12（延迟属主门禁豁免导入名/类型形参/多段路径正例）、E0348-P2（`?.` 两级链全程可证）、E0109-N2（未豁免裸名延迟属主仍门禁）共 14 条；2026-11-03 S2.1b-3 二次复验修复：新增 E0345-N19（常量泛型实例化长度不符）、E0345-P8（常量泛型调用点/实例化正例）、E0345-N20（`some` 模式形态不符）、E0345-N21（`true && true` 进下标位）、E0345-N22（可空宿主未窄化读字段）、E0345-P9（可空宿主窄化/`?.` 链正例）、E0348-N2（match/for/is 语句位 scrutinee 推不出）共 7 条；随裁定 A 撤回上轮 i64→isize 下标语料改写、E0345-N15 反例改 `u8` 下标；`--allow-vnext` 覆盖 type_wellformed 的延迟属主类型名门禁，E0714 等 vnext 语料恢复预期口径；2026-11-03 S2.1b-3 复验修复：新增 E0345-N11～N18（数组长度比较 / 无尾值臂进值位 / `??` 右侧 / catch 合流 / 下标非 isize / bool 进算术 / 箭头闭包返回 / heap 字段型错）与 E0345-P7（never 吸收 / catch 合流 / `??` 左可空 / `(T)` 分组 / heap 字段正例）共 9 条；随 isize 裁定改写 E0711 系列等下标语料；2026-11-02 S2.1b-3：新增 E0348-N1（`[]u8` 宿主上成员访问推不出）、E0348-P1（字段/可选链/?? 全定型），E0348 语料覆盖补齐；2026-11-02 S2.1b-2 二次复验修复：新增 E0207-N22（视图数组区间下标逃逸）、N23（按值数组形参传局部视图元素逃逸）、P11（按值数组形参传调用方视图元素合法回返）；2026-11-02 S2.1b-2 复验修复：新增 E0207-P9（`p |> id()` 管道合法回返）、P10（视图数组读元素 / for 遍历合法）；N21 改为 `s |> id()`（局部视图经管道逃逸）；E0309-N1 期望回退为 E0309（非法操作数改脱糖为 `opaque`，连带 E0207 消除）；2026-11-02 S2.1b-2 验收修复：新增 E0207-P6（if/match 臂内绑定合法回返）、P7（闭包捕获帧内视图本地使用）、P8（`mut` 形参数组降级可返回）、N19（局部数组降级返回逃逸）、N20（降级经调用传递）、N21；2026-11-02 S2.1 验收修复：新增 E0345-N7 / N8（`new stack` 长度非 isize）、E0345-N9 / N10（fill 值类型）、E0345-P6、E0344-N2～N4（动态长度越界 / 嵌套 / 长度表达式内）、E0207-N15～N18（块形态 if / match 臂逃逸、闭包 return 逃逸）、W0303-N2（const 泛型定长）；2026-11-02 S2.1：E0308 / E0309 / E0310 / W0303 共 9 例由 gap 升格为 run（E0308-N2 / P1 保留 `vnext: true` 以 `--allow-vnext` 越门禁测 shared 头选项），新增 E0308-N3（stack 头不接受选项）、E0207-N14（LocalFrame 返回逃逸）、E0203-N6（迭代级分配赋外层绑定）；2026-11-02 S1.6-6：E0347 未声明名字，新增 E0347-N1、N2、P1；闭包右值捕获 E0207，新增 E0207-N13、P13；S1.6-4：分支值进入同一位置、局部闭包签名、字面量进 fn / dyn / 引用位、未处理错误，新增 E0345-N4、N5、N6、P3、P4、P5、E0346-N2；S1.6-3：泛型 impl 与函数值 effect、dyn 恒取上限、下标接收者，新增 E0204-N6～N9、P7、P8；S1.6-2：core/01 §1.4 类型兼容，新增 E0345、E0346 正反例 7 条；S1.6-1：E0214 落到全类型、字面量与 return 字段移动 E0211、钩子部分移出 E0201，新增 13 例，E0208-P1 改为整体 own；2026-10-31 S1.4b-1：删除退役码 E0905 五例，新增 E0711-N9 / N10 闭包构造点与调用点双杀反例；S1.4b-3：新增 E0339-N1 / N2 / P1；S1.4b-4：E0505 转现行并新增 E0505-N1 / N2 / P1；S1.4c-1：新增 E0515-N1 / N2 / P1；S1.4c-2：新增 E0340-N1 / P1、E0341-N1 / P1；2026-11-01 P-17：新增 E0342 / E0343 / E0344 各 N1 / P1，E0704 / E0713 四例由 gap 升格为 run）；known 0；覆盖 117 / 117 码 |
| E17 | M2 准出门禁 | `tests/sema/m2_gate.ts` | M2 14 码正反例（同构 spec_corpus M2 用例）+ W0202 构建级差分 + 契约注明 + `unknownSites` 计数器 | 5 通过（2026-10-28 C3.6 建立） |
| E18 | 参考执行运行时 | `tests/runtime/jrt_tests.ts` | M2b-1 `jrt` 审计运行时：每类违例（UAF、双重析构、读已移交 / 未初始化、失效引用、泄漏）必报与不报、析构次序与两阶段、覆写三步、故障与整数；S2.1：帧栈分配 `allocStack` / `stackMark` / `stackRestore`；S2.1b：J1 `demote`（[N]T→[]T 降级视图 `hostCell`/`hostGen` 追踪）与 J2 `stabilize`（右值临时入槽物化、借用保持）（[M2b-1 计划](../../../plan/archive/m2b_reference_execution_plan.md)） | 51 通过（2026-11-09 R15 S6-3（台账 D35）：增标量位类型核对 1 组——String、记录等非标量对象定型为标量、写进标量字段，以及 bool 与数值互写，一律 `TypeConfusion`；整数字面量进浮点字段、可空字段、对象字段不核对。此前 50 通过（2026-11-06 R15 S3（P-25 §3 第 2 条）：增栈 `dyn` 擦除来源 8 组——普通记录、有存储的记录、只含视图的记录、切片、`str`（含具名槽静态串覆写 P25-G2-N9）、枚举取 `Loc`，字面量在绑定位与实参位取静态头，非字面量右值临时语句结束后 UAF；起点先红 4 组。此前 42 通过（2026-11-03 S2.1b-3 三次复验修复（R3）：J4 修复增 `optChain` 两级链三态 + 位置宿主 STALE_REF 正反例 2 组；2026-10-28 R1 建立；同日补 subLoc 用例；2026-10-29 R8 补失效切片读长度；2026-11-02 S2.1 增 `new stack` 分配 / 填充复制 / 水位恢复失效 5 组；同日验收 B1 增非整数长度 TypeConfusion 1 组；同日 J1/J2 修复增 `demote`/`stabilize` 正反例 5 组） |
| E19 | 类型检查 | `node_modules/typescript/bin/tsc -p .`（`package.json` 脚本 `typecheck`） | `compiler/` 全部 TS 源码、测试与工具（`tsconfig.json` 排除两个已归档的一次性迁移脚本）；`erasableSyntaxOnly` 保证源码可被 Node 直接剥类型运行。依赖 `typescript` 5.9.2、`@types/node` 24.19.2（开发依赖，`package-lock.json` 锁定） | 0 错误（2026-10-28 建立） |
| E20 | 参考执行 | `tests/runtime/exec_tests.ts` | M2b-1 Jenny 源码 → JS → `jrt` 端到端：JS 语义差异（BigInt 整数、结构体按值、`mut` 原地、求值次序、短路、错误值非异常）、控制流、模式、`T?`、契约、蓝图测试、已能检出的内存违例、构造求值次序与错误合成方法族；S1.3：栈/堆 `dyn` 动态分发（own/mut/只读三态）、`is` 下转型与 `try_as<T>`、trait 默认方法回退、`new heap fn` 环境盒（own/copy/借用捕获、堆块释放级联）、泛型实例化字典 `__td`；jrt 侧验收 B1 修复后增 `id(own b)` 单求值用例 | 46 通过（2026-11-09 R15 S6-3（台账 D35）：增端到端 1 组——检查器漏放的 String / bool 进 i64 参数、字段、返回，`jrt` 判 illtyped（S5b 留出 `O3`、`O4`）。此前 45 通过（2026-11-06 R15 S2：J1 四组由隐式降级改写为显式 `a.as_slice()`（P-25 取消 `demoteSlice`）；增 STR-concat 临时 String 操作数析构 1 组；2026-10-28 R2 建立；同日 seed 修正时增 Result 模式用例；2026-10-29 R8 补失效切片读长度端到端；2026-10-30 S1.1 增构造次序 2 例与错误合成方法 3 例；同日验收 B2 修复：构造次序两例改写为书写式优先口径（a）并补乱序书写回归；S1.3 jrt 侧增 6 组；验收修复增 1 组；2026-11-01 S1.5 增 JnWitnessDict 受约束方法分派与未绑定拦截 1 组；2026-11-02 S2.1 增 `new stack` 端到端 4 组；同日 J1/J2 修复增降级视图逃逸与右值实参稳定化 5 组） |
| E21 | 参考执行·所有权 | `tests/runtime/ownership_tests.ts` | M2b-1 R3：35 号 A1、A2 的运行级断言（正例无违例无泄漏；反例 A1-N1 / N2 / N3、A2-N1 由参考执行独立检出内存后果）、A2-P3 构造事务、`for own`、`own self` 解壳、错误节点、`Vec<heap T>` 析构、钩子内 `drop self.f` | 15 通过（2026-10-28 R3 建立） |
| E22 | 参考执行·视图与闭包 | `tests/runtime/view_tests.ts` | M2b-1 R4：规范语料 M2 反例（E0202-N3、E0203-N2 / N3、E0205-N1 / N2、E0207-N1 / N2 / N3、E0106 同根预订、借用绑定宿主覆写）配驱动后由参考执行独立报出内存后果；对应正例无违例；闭包三种捕获、函数值 | 17 通过（2026-10-28 R4 建立） |
| E23 | 参考执行·差分 | `tools/ref_exec.ts`（`--verbose` 列已知缺口与疑似误拒，`--details` 列非通过明细） | M2b-1 R5：规范语料、35 号、seed_10 逐单元取现行检查器结论，逐函数自动驱动并跑蓝图测试，按计划 §3.2 归类；**健全性缺陷须为 0**（2026-10-30 验收 M6 起分列：内存=检查器接受 ∧ 违例或泄漏；类型=检查器接受 ∧ illtyped） | 接受且干净 168；接受但未验证 40；健全性缺陷 0（内存）/ 0（类型）；已知缺口 0；拒绝且违例 65；拒绝且 illtyped 50（类型层，单列）；疑似误拒 36（内存规则）；内存规则拒绝但未验证 6；非内存规则拒绝 148（2026-11-09 R15 S6 终态实测：规范语料从 527 增到 548 条（S6-1／4／6 的新语料），单元随之增减；S6-3 之前登记值 164／39／64／49／35／6／140。2026-11-09 R15 S6-3 实测：台账 D35 的 `jrt` 标量类型核对让一个原为非内存规则拒绝的单元改判 illtyped（illtyped 48→49、非内存 141→140），接受侧不变；S6-3 之前的实测值是 164／39／64／48／35／6／141，S5 各段（S5e 新语料、D36 等）没有同步本格，登记值 155／38／51／47／32／6／140 已过期。2026-11-08 R15 S5b0：`corpus.ts` 按入口文件装载包，与 `jenny check` 一致，15 个原先被接受的包单元负例改由包级规则拒绝（`E0204` 8、`E0502` 2、`E0504`、`E0505` 2、`E0506`、`E0514`），正例 `E0317-P3` 不再误报 `E0516` 而接受，干净 163→155、未验证 44→38、非内存 126→140。2026-11-06 R15 S2（P-25 组 1）：E0345-N55～N64 十条入列，违例 50→51、非内存 117→126；接受侧不变。2026-11-05 R14 `64decfb`：干净 162→163、未验证 43→44、疑似误拒 33→32、内存未验证 7→6。此前 2026-11-04 R9 返工后重测：13 条新语料入列，泛型形参裸复制改拒（R9-B1）、钩子视图实例与包级重叠新增拒绝；2026-11-04 P-24 实施后重测：38 条新语料入列，干净 +16、违例 +1、illtyped +22、非内存 +19、疑似误拒 -1、内存未验证 +2、未验证 -1；2026-11-03 P-23 检查器侧后重测：E0349 三条语料入列（干净 +1、非内存 +2），干净 142→145、未验证 42→43、illtyped 23→25、非内存 84→91；2026-11-03 S2.1b-3 三次复验修复（R3）后重测：新增语料 14 条入列（干净 +3、违例 +1、illtyped +4、非内存 +17、未验证 -4），J4 `optChain` 修复使两级 `?.` 链语料干净执行；2026-11-03 S2.1b-3 复验修复后重测：E0345-N11～N18/P7 九条入列违例 +1、illtyped +3、非内存 +4、干净 +1；2026-11-02 S2.1b-3 后重测：E0348-N1 语料入列违例 +2、illtyped +1，gc/arena 宿主成员归因 gated 后疑似误拒 35→33；2026-11-02 S2.1b-2 二次复验修复后重测：新增 P11 干净 +1、N22/N23 违例 +2；2026-11-02 S2.1b-2 复验修复后重测：pipe 实算后更多合法程序被正确接受，干净 134→136；2026-11-02 S2.1b-2 验收修复后重测：疑似误拒 33→35——`{unknown}` 兜底与局部数组降级属 P-22 有意收紧，变异体新增的 pipe/loop 形态被正确拒绝；接受且干净 131→134；2026-11-02 S2.1 验收修复后重测：B1 长度类型、B2 块形态臂取源、B3 闭包 return、B4 fill 类型、B5 动态长度范围落地后，更多变异体被正确归类为拒绝；2026-11-02 S2.1：E0308–E0310 / W0303 转正并新增逃逸语料后重测；2026-11-01 P-17：新增 E0342 / E0343 / E0344 语料 6 条并转正 E0704 / E0713 后更新基线） |
| E24 | 差分模糊 | `tools/fuzz.ts --n 1000 --seed 1`（`--out 目录` 存最小化的缺陷样例） | M2b-1 R6：以语料中可执行的 `.jn` 为种子做 AST 变异（实参 / 形参模态、加去 `own`、交换 / 复制 / 删除语句、插入 `drop` 或使用），变异体同时交给检查器与参考执行（每函数 4 组输入），**健全性缺陷须为 0**（2026-10-30 验收 M6 起分列内存 / 类型两格，均须为 0）；输出按拒绝码细分的误拒统计 | 固定种子下健全性缺陷 0；2026-11-10 S2.1b-4 终态实测（种子 1、1000 次）：接受 138（干净 112、未验证 26），拒绝 646（违例 96、illtyped 171、内存规则拒绝且无违例 82、内存规则拒绝但未验证 26、非内存规则 271），疑似误拒率 52.2%（82/157），缺陷 0/0——比此前的 51.0% 高 1.2 个百分点：语料新增 13 条后变异体集合整体错位；同语料对照（`zero_diff` fuzz 集）第 3、5～8 步差异 0，第 4 步只有新语料自己的 11 个变异体；新种子 20261111×3000：疑似误拒率 53.6%（221/412），同种子基准（起点 `21681bd`）53.4%（264/494），缺陷 0/0。此前：种子 1、1000 次：接受 141（干净 114、未验证 27），拒绝 642（违例 92、illtyped 151、内存规则拒绝且无违例 78、内存规则拒绝但未验证 29、非内存规则 292），疑似误拒率 51.0%（78/153，分母剔除 illtyped 内存拒绝），健全性缺陷 0（内存）/ 0（类型）（2026-11-09 R15 S6 终态实测：种子池随 S6 新增语料变化，变异体总数与分布整体错位，缺陷仍 0/0；此前 S6-3 实测值接受 145、拒绝 658。2026-11-09 R15 S6-3 实测：台账 D35 的 `jrt` 标量类型核对让两个被拒的变异体改判（违例 85→84、illtyped 165→167、非内存 301→300），接受侧不变；S6-3 之前的实测值接受 145、拒绝 658，S5 各段没有同步本格，登记值（接受 167、拒绝 656）已过期。2026-11-06 R15 S2（P-25 组 1）：种子池随 E0345-N55～N64 与改写的 6 条语料变化，变异体总数 773→823，接受 142→167、干净 121→149、拒绝 631→656；缺陷仍 0/0。此前 2026-11-05 R14 `64decfb`：接受 139→142、干净 118→121、拒绝 639→631、无违例内存拒绝 78→75、未验证 31→29、非内存 287→285。此前 2026-11-04 R9 返工后重测：种子池随 R9 语料扩充，泛型形参裸复制改拒使部分原接受变异体归入拒绝；2026-11-04 P-24 实施后重测：种子池扩至 418 条（P-24 语料入池），`assert` 实参位定型修复使原被接受的 illtyped 变异体正确归类为拒绝；独立种子 20261104 ×5000（3907 变异体）缺陷 0/0、777333 ×5000（3904 变异体）缺陷 0/0——首轮 20261104 曾查出 `assert` 非 bool 实参 3 例类型健全性缺陷（基线已存在），修复后复测归零；2026-11-03 P-23 检查器侧后重测：种子池扩至 394 条后种子 1 ×1000 基线重落（E0349 语料入池），独立种子 90210 ×5000（3879 变异体）缺陷 0/0；2026-11-03 S2.1b-3 复验修复后重测：种子 31337/555777 各 3000 缺陷 0/0；2026-11-02 S2.1b-3 后重测：种子 777001 ×3000 缺陷 0/0（误拒率 58.0%）；2026-11-02 S2.1b-2 二次复验修复后重测：种子池扩至 375 条，误拒率 62.8%→61.0%（Q2 修复放宽了按值数组传参的合法面）；独立种子 555777 ×5000 缺陷 0/0；2026-11-02 S2.1b-2 复验修复后重测：种子池扩至 372 条后变异面再扩，误拒率 58.3%→62.8%；独立种子 31415/161803 各 5000 次缺陷仍 0/0；2026-11-02 S2.1b-2 验收修复后重测：误拒率 56.0%→58.3%，独立种子 6061/8123 各 5000 次缺陷 0/0；2026-11-02 S2.1 验收修复后重测：B1 长度类型 / B2 块形态臂 / B3 闭包 return / B4 fill / B5 动态长度范围落地后基线变化，缺陷仍 0/0；2026-11-02 S2.1：转正语料入种子池后重测，缺陷仍 0/0；2026-11-01 P-17：新增语料入种子池后重测，缺陷仍 0/0） |
| E25 | 谓词封闭表 | `tests/predicates/run_tests.ts`（`compiler/src/verify/predicates.ts`） | S1.2（K-2）：next/01 §4.3 五载体 × 八谓词封闭表逐格对照；§5.1 Send/Sync 判定表逐行；IsView / TreeOnly / DomainBound / ArenaStorable / MayContainStrongGc / NeedsDrop 基例与结构归纳；`T ! E`（含裸 `!` = AnyError）合取、实例化代换、自定义 drop、自递归与未知名 DEF（Q4）、E0304 禁用形态不出 yes | 14 组全部通过（2026-10-30 S1.2 建立） |
| E26 | 内建登记 | `src/jenny.ts builtin-check` | next/10 与 `library/builtin/*.jni`、`compiler/src/sema/builtins.gen.ts` 双路生成一致及展示蓝图解析自洽 + AST 语义等价对账 | 通过（27 类 / 3 错误 / 50 常量 / 352 方法（2026-11-06 R15 S2（P-25 VC-3）：表 4 登记 `[N]T.as_slice(self) -> []T`（`retView = selfPlace`），351→352；2026-11-03 P-23 检查器侧：表 4 增 `形态` 列，8 宿主登记 `iterate`（`Vec<T>`/`[]T`/`[N]T`/`Range<T>`/`RangeInclusive<T>`/`String`/`str`/`literal`，`iter` 形态、`pub iter fn`、`isIter` 元数据，Range 两宿主拆 `T: Int` 约束；`iter_elem` 退役），343→351；2026-11-03 S2.1b-3 R4-M3：`Vec<T>`/`[]T`/`[N]T` 各登记内建 `iter fn` `enumerate`（next/00 §7.2 二元负载双绑定），340→343；2026-10-31 S1.4c-1 建立；2026-11-01 P-17 增 6 个内建类型集与指针原语登记、升级 `.jni` AST 语义对账；P17-5 增 `FaultCode` 与 `FaultCode.name`） |
| E27 | 健全性矩阵·视图逃逸 | `tools/soundness_matrix.ts --matrix=view`（`--emit-known` 重落基线清单 `soundness_matrix.known.json`） | P-22 §4.1：非法视图来源（`new stack` / 局部数组切片（标注与未标注）/ `Vec.as_slice()` / `String` 切片）× 26 种中转 × 7 种去向逐格——非法格必须被拒；合法来源（形参视图、静态 `str` 字面量）必须接受且参考执行干净；`local_use` 去向对一切来源合法（只测误报）。接受且参考执行违例 = 检查器漏报铁证；非法格里 parse/vnext 记显式跳过不计通过 | 1155 格：接受 376；异常 0（2026-11-06 R15 S2（P-25 组 1）：`demote` 中转的源由裸 `a` 改为 `a.as_slice()`，14 格改测显式切片逃逸，数字不变）——**二次复验修复后全净**（漏报 0、误报 0；2026-11-02 二次复验新增 `arr_sub`（视图数组区间下标，恒非法）、`arr_arg`（按值数组传参，合法性随来源）两种中转；复验新增 `arr_elem`/`for_elem`/`pipe_id` 三种中转覆盖 R1/R2 形态；此前修正：绑定补标注、`if_is`/`opt_wrap` 改 `ov` 消同名、`rebind` 改 `vb`、`heap_field` 期望全拒、`BxS` 按 `str` 选型、`v.push(own 7)` 填充 Vec、`local_use` 去向；变异复验：关 O2 → +20 异常、关 O1 → +81 异常、关 O5 → E27 不动但语料 E0207-N21 失守）（2026-11-02 S2.1b-2 验收修复后重落；原基线 804 格 98 异常名单被证实污染——30 条 E0311 生成噪声、18 条期望写错、20 条同名冲突、30 条真缺陷已修） |
| E28 | 健全性矩阵·类型 | `tools/soundness_matrix.ts --matrix=type` | P-22 §4.2：bool 值形态（字面量 / 形参 / `!` / 比较 / `&&` / 调用 / 局部闭包调用 / 方法 / 字段 / 下标 / `??` / `catch` / `?` / `if` / `match` / 括号 / `as` / 重绑定 / 数组字面量）× i64 期望位置（标注 / 赋值 / 实参 / return / 字段 / `new stack` 填充与长度 / 数组填充与元素 / 下标 / 二元运算）——全部必须被拒 | 3095 格：接受 1379，拒绝但码不符 0，显式跳过 1（`r14/Z7` 解析），异常 0（2026-11-09 R15 S6-4 实测；S5 各段把名单清空后本格没同步，登记值（接受 1416、异常 27）已过期；台账 D29 让 `gencall/v_drop` 的前置声明从未声明的 `impl Drop for` 改成固有 impl 的 `pub fn drop(own self)`。此前登记值：接受 1416，异常 27）（2026-11-09 R15 S5c-1：`gen` 按叶子上的 `coerce` 擦除后，`r14/J3` 运行转干净，移出 `type_miss` 名单；S3 时记 28），全部已登记（`soundness_matrix.known.json` 的 `type_miss`）、新发现 0（2026-11-06 R15 S3：`jrt.dynOf` 按 P-25 §3 第 2 条一律取位置后，暴露检查器漏报 28 格 `accept_bad`——`r13/{b-J1, b-J13, b-J14, b-J16, b-J10, b-J10b, b-J10c, b-J22, b-J25}`、`r14/{J1, J2, J3, J4, J5, J8, J10, J11, J12, J14, J15, J17, J18, T6, T7, J40, J41, J42, J44}`，与计划 §9.2 名单一致，登记为已知漏报，S5 关闭；`r12/r2/str` 不在其中，无 `illtyped`。此前异常 0（2026-11-06 R15 S2（P-25 组 1）：加 `p25g1/*` 22 格（P-25 §6.1 组 1 的 22 例，接受格断言返回 7），起点先红 14 格；按 P-25 迁移 23 格为拒绝 E0345：`xtype` 4 格（`String`↔`str`、`Vec`/`[N]T`→`[]T`）、`r14/I13`～`I26` 7 格、`r14d/arr/*` 12 格。此前 3073 格：接受 1431，异常 0（2026-11-06 R15 S0 返工（验收退回 S0-B1）：加 `r15s0/sib/sdyn/*` 60 格——同级字段（结构、元组、数组元素、枚举元组与记录载荷）× 栈 `dyn` 去向的源（非视图记录、含视图记录、切片、`str`）× 后续同级 `own` / `mut` / 只读，以及字面量乱序 3 格，相对 `c6df629` 先红 13 格。此前 3010 格：接受 1409，异常 0（2026-11-06 R15 S0：加 `r15s0/*` 96 格——impl 约束 68 格（擦除 6 类入口、返回位、`<T: Tr>` 实参、方法调用 × 约束满足 / 不满足、刚性形参、嵌套递归、类型集约束，正例断言返回值）、同级字段预约 28 格（结构、`new heap`、元组、数组、枚举元组与记录载荷 × 标量字段后 `own` / `mut`、`own` 视图来源后 `own` / `mut` 根），先红 56 格。此前 2914 格：接受 1361，异常 0（2026-11-05 R14：探针 308 条，加同根写入、字面量同级字段、dyn 来源、数组降级；公共前缀 `mkf` 补上形参 `x: isize`。此前 2406 格：接受 1179，异常 0（2026-11-05 R13：探针 295 条加值形态×去向×根，另 3 格无 drop 切片字段；此前 R12：R1-D 把 `r9`/`r10`/`r11m1` 的 49 个钩子实例化格改成接受，并加 `r12/*` 语句临时值、同根写入、函数值模态、`heap dyn`、裸视图 `dyn`、`is some`）。此前记录：1745 格：接受 957，异常 0、名单清空（2026-11-04 R9 返工：新增 `r9/*` 格——`u*` 泛型形参裸复制 E0211（§16.2 五程序 + 正例）、`dr*` 钩子视图实例 E0226（直接/推断构造/一级二级泛型转发/方法转发/字段嵌套 + 非视图正例）、`drp*` drop 目标换序（钩子恰运行一次）与特化/非线性 E0517、`m1_exp` 两 impl 按期望类型选 `W.mk()`、`fdv*` 记录变体字段默认值、`fv_*` 泛型函数名作值、`lay/*` 21 种类型实参 × 直接/二级/泛型体内拼复合 × sizeof/alignof/typeid 与静态差分及方法路径/bound/dyn/fresh 共 234 格；改写 `r8/et_genfn`（`own v`）、`p24/f1`/`f1b`（`W.K` → E0518）、`r8/i_assoc`/`i_assoc2`（期望类型绑定）+ `i_assoc3`/`i_assoc4`、`r8/tf_static`（`T.mk()`）；2026-11-04 P-24 / S2.1b-3 实施：新增 `r8/*` 专项格——字典前导与 impl 目标模式分派（`p24/*` 目标模式×成员×关联函数×算符×drop、`gencall` 恢复、`fresh/*` 无注解 jenny run 路径、`p_*` 注解优先级、`two_impl`/`t_single` 历史探针收编、`fd/*` 字段默认值、`et_*`/`s_*`/`r_*` dyn 与期望类型、`n_*` 不可推导占位、`m*`/`d_*`/`ts_*`/`u_*`/`v_*`/`tf_*`/`dr_*`/`e2*`/`c12*`/`c3*`/`c4*`/`e1*` 等）1081→1472，变异复核 R8-M5 四变异全部转红；2026-11-03 S2.1b-3 R7-B1 六次复验修复：新增 `tail/*` 14 格——循环体尾表达式（末位裸调用解析成 tail）× 9 条 for 路径（`..`/`..=`/as_slice/Vec/[N]T/iterate/enumerate/str 字面量/for own/while-is）+ 嵌套格，副作用 `w.push(own x)` + 出环 `assert(len==N)` 观察；`expectOutcome` 断言格 3 条（尾 `assert(false)` 须 fail、尾下标越界须 fault——violation/illtyped 仍判缺陷不被命中掩盖）；全红后修复 `gen.ts` 四处 `for (const x of s.body.stmts)` 共用 `loopBodyStmts`（tmark+discard+tend 对齐 block 语义）；2026-11-03 S2.1b-3 R6 五次复验修复：新增 `for/*` 源形态×宿主×绑定×own 交叉（`src_method_chain`/`src_chain_single`/`src_field`/`src_index`/`src_slice`/`range_val`/`range_iter_ann`/`range_iter_bare`/`range_incl_max`/`slotbuf`/`own_move_direct`/`own_move_iter`/`own_move_slice`/`own_move_heap`）、`gencall/*` 条件位推导形泛型调用（`cond_if`/`cond_while`/`cond_guard`/`cond_and`/`cond_or`/`cond_explicit`/`cond_nested`）与 `ret_*` 返回值断言格（`expectRet` 驱动返回值校验，抓到显式常量泛型实参 `IntV` 未剥壳 `[object Object]` wrong-code）；`for/src_*` 暴露检查器注解未透传到 gen 的结构性缺陷，B-α 注解表落地后全净；2026-11-03 S2.1b-3 R5-M3 生成式验收：新增 `xtype/*` 18×18 类型形态交叉表（A 型值进 W 型位，合法对全集=同型 / str↔String / `Vec<T>`·`[N]T`→`[]T` / `T`→`T?` / `T`→`T ! E`；`i64 ! AnyError` 只在返回位可表达故 res 行/列走返回位跨越）与 `gencall/*` 泛型调用形态×错误种类（自由函数/方法/泛型 impl 方法级形参/关联函数 × 实参不符/返回不符/推导冲突 E0345、约束 E0515、显式个数 E0346、显式种类 E0345、未知名 E0347；枚举元组/记录变体与构造头四类——无显式实参位不可表达的组合不生成格），710→1081；交叉表抓到 `T?`→`fn` 位误放行漏洞（compat `TypeNullable` 分支 fn 位收窄）并顺带定位 `Vec<T>`→`[]T` 降级误拒回归与 `expandTargetAlias` TDZ 崩溃，三处已修；2026-11-03 P-23 检查器侧：新增 `for/iter_stmt`/`for/enum_single`/`for/dual_iterate`/`for/pipe_iter`/`for/own_vec`/`for/own_one`/`for/own_slice`/`for/own_iter`/`for/own_struct` 九格——iter fn 调用作 for 迭代源、一元/二元负载配对、`|>` 左端 E0109、消费式遍历形态矩阵；`for/generic` 按 P-23 Q6 拍板改 `reject`/E0345（泛型类型形参不可迭代）；2026-11-03 S2.1b-3 四次复验修复（R4）：新增 `for/*`（heap 包装容器可迭代、`enumerate` 双绑定解构/非二元负载与注解不相容 fail-closed）、`gcall/*`（§1.5.1 显式泛型调用：函数/方法/非泛型 E0346/`<` 比较回落）、`inv/*`（递归位相同性——切片/定长数组元素与名义实参不变式、元组拓宽保持）、`genctor/*`（枚举载荷与裸构造头按期望类型定型、越界 E0313）、`self/*`（`Self` 代入接收者实例实参）五族格；2026-11-03 S2.1b-3 三次复验修复（R3）：新增 `nullh/*`（可空宿主字段写目标必拒）、`gix/*`（用户名义/枚举实例实参逐个比较：类型实参混用、常量实参、混合形参、形参同形、字段替换、参数转发）、`genc/*`（常量形参转发 `N:=M` 与返回位、显式调用实参、构造头省略实参推导、`A<M>` 字段、`for` 迭代源可迭代性）三族格；2026-11-03 S2.1b-3 二次复验修复：新增 `genc/*`（常量泛型调用点推导、实例化字段替换、类型形参推导）与 `nullh/*`（可空宿主未窄化读字段必拒、窄化/`?.` 链接受）两族格，`idx/*` 随裁定 A 补 i64/i32/i8 正例与 u8/usize 反例；2026-11-03 S2.1b-3 复验修复：生成器改标注写法并收编 195 格同形态正例组 + `extra` 专项格（arrlen/idx/binop/qq/catch/heap/arrow/gen/comp/match/w0303），真缺口 92 格全修——`memberTyOf` 剥 heap/Ref/Nullable + `sigOf` fn 字段被调、`lenValOf` 数组长度按值比、下标 isize 裁定（`checkIndexExpr`）、无尾值臂 `voidOk`、`??` 右位/箭头闭包体/复合赋值/bool 进算术、`checkBinaryCompat` 字面量自然型补位与按对方定向、`knownName` 补 `void`/`AnyError`/`Range`/`RangeInclusive`、`gen.ts` fn 字段 `rt.callFn`；变异自检：删数组长度比较/放松 E0348 各报 3 格；2026-11-02 S2.1b-3：45 项漏报全修——`typeOf` 补 `!`/`-`/`~`/`??`/`catch`/闭包与数组字面量/`PipeExpr`/顶层函数名/`OptChainExpr`/元组/发散与臂内 env，`assertCompat` fail-closed 发 `E0348` 并按 `external`/`gated`/`reported` 归因） |
| E29 | 健全性矩阵·规则 | `tools/soundness_matrix.ts --matrix=rule` | P-22 §4.3：E0339（用户类型成员 / 关联函数）/ E0337（match 穷尽）/ E0313（字面量范围穿中转）/ E0347（未声明名进类型位：形参 / 返回 / 字段 / 标注 / 泛型实参 / 构造头 / `new` 头 / impl 目标 / trait 约束）/ E0512（dyn 擦除）× 10 种值形态 + E0345 下标路径窄化（P-07 §3.3.2）——必须报对应码；“拒绝但码不符”单列跟踪 | 59 格：拒绝但码不符 0、漏报 0、新发现 0（2026-11-10 S2.1b-4：第 3 步 E0339/* 21 格全部命中；第 5 步 E0313_arg/rebind 改成按规范可达的期望——无标注 `val q = 300` 本身是 E0311 + E0312，到不了 E0313，该格只断言必须拒绝。此前 59 格：拒绝但码不符 22、漏报 0、新发现 0（2026-11-09 R15 S6-4 台账 D29：类型 / 构造位置的未声明裸名由 resolver 报 E0347，E0347 九格全部命中，`soundness_matrix.known.json` 的 `rule_miss` 清空；码不符 22 项是 E0339/* 各形归 E0348 与 E0313 arg/rebind，均 fail-closed 达成、目标码随 b-4 名字解析修复）。此前 59 格：接受 7、拒绝但码不符 24；漏报 7（E0347 7——类型位全漏）；新发现 0、已登记 7；码不符 24 项跟踪（E0339/* 各形归 E0348、E0347/ret|ann 归 E0345、E0313 arg/rebind）（2026-11-03 S2.1b-3 复验修复后重落：E0337 4 格与 E0313 1 格已修出名单；2026-11-02 S2.1b-1 建立；二次复验增 `E0345_idx_narrow`——`v[0] != null` 不窄化后续 `v[0]`，命中 E0345） |
| E30 | Core 去糖 | `tests/core/lower_tests.ts`（`compiler/src/core/lower.ts`） | R15 S4：Surface → Core 去糖逐条对照 S4 设计 §4.2——括号剥除并记 `grouped`、管道降为带 `pipe.leftIndex` 的调用、字段简写补值、`InvariantBlock` 与 `ErrorAny` 保留、类型里内嵌的表达式一并降低、其余节点一一对应且 span 共用、同一 Surface 节点只降低一次 | 8 组全部通过（2026-11-06 R15 S4a 建立） |
| E31 | 带类型 Core | `tests/core/typed_core_tests.ts`（`compiler/src/core/ast.ts` 的 `NON_CHILD_KEYS`，`decl_check` 写 `ty` / `inst`） | R15 S5a（S5 设计 §3.1、§7）：`NON_CHILD_KEYS` 的成员；`typeOf` 的结果写到 Core 节点 `ty`、调用点实例化写到 `inst` 且与 sema_notes 同值；反射遍历跳过这些字段——附录 T S5-T1 两个反例（先检查 `.jn` 时配对 `.jni` 的 trait 契约无 `ty`，不误报 `E0507`；`new heap x` 的合成类型不多报 `W0301`）与 `countNodeKinds`；S5b0 加 4 组：`tyEquals` 严格相等、`ty` 写规范化后的类型（`isize`→`i64`、`[0x3]`→`3`）、`substSelf` 代入 fn 类型里的 `Self`、错误规格别名展开 | 19 组全部通过（2026-11-09 R15 S5e：加第 19 组覆盖不变式——被接受程序的值位置全部带 `ty`，去掉一个即被 `tyCoverageGaps` 抓到；检查入口在名字解析与 decl_check 无错时断言覆盖（`verify/ty_coverage.ts`，S5 设计 §3.3）。此前 10 组（2026-11-08 R15 S5a 建立 6 组；导出副本上把三处遍历恢复为只跳过 `span`，第 4～6 组分别转红。S5b0 加第 7～10 组，第 9、10 组在 `r15-s5a-accepted` 上为红：分别是 `fn(i64)` 误收进 `fn(Self)` 位、`! E` 别名误拒）） |
| E32 | 转换网格 v2 | `docs/tests/2026-11-06_conversion_grid_v2.py <目录>` 生成用例，`docs/tests/2026-11-06_conversion_grid_v2_run.ts` 判定（`regress.ts` 的 `gridV2()` 调用，需 python3；两个文件由验收线维护，只读） | R15 S6-2（台账 D42）：P-25 v2.2 的转换网格——族（转换）× 去向（13）× 值形态（11），正向期望接受（接受且 `jrt` pass、返回值相同）、负向在转换后破坏来源再读（期望拒绝且含期望码）；含块出口（`blk_*` 族）、擦除边、数组元素借用、`rec2dyn` 等；码不符、运行违例、illtyped 都按不符计 | 3143 格：正向 2483/2483，负向 660/660（2026-11-09 R15 S6-2，常规运行 21.3 秒） |
| E33 | R15 探针按期望打分 | `tools/probe_conform.ts`（内置文件集 `FILES`，只读 `docs/tests/*.cases`） | R15 S6-2（台账 D42）：验收线的 r13～r15 探针、D16 改写版、S0／S2／S3／S5a／S5b 中途／S5 第二次中途／S5 终验留出，加实施方的 S5b、S6 探针；期望按条目头读（`\| 期望 接受 7 \|`、`\| 拒绝 E0202 \|`、说明里的“（应 …）”），没有期望的只记录；接受 = 检查通过且 `fn f` 的 `jrt` 四组驱动全 pass 且返回值相同（无 `fn f` 的只判检查），拒绝 = 拒绝且含期望码（解析拒绝取解析器自己的码） | 1145 条计分，符合 1144、不符 1（2026-11-10 S2.1b-4：`U1` 的文件期望仍写 E0348、实得 E0339，是第 3 步的预期变化，由验收线改期望；`U2`、`U3` 无期望不计分；`I5`、`U1` 的失效豁免已删。此前符合 1145（含豁免 2）），14 个文件；未计 48 条（2026-11-09 R15 S6-1 补：`BX8` 由待判改为拒绝 `E0202` 后计分；此前 1144 条、未计 49 条（2026-11-09 R15 S6-4 D29 增 S6 探针 `DY1`、`DY2`，D30 增 `DZ1`；此前 1141 条：2026-11-09 R15 S6-4 D28 增 S6 探针 `DX1`～`DX3`；此前 1138 条、未计 49 条：含 S4 语法糖探针里没有期望的 33 条成对写法；2026-11-09 R15 S6-4 把 S4 语法糖探针 `S4-R7a`／`R7b` 的期望写成拒绝 `E0304` 后纳入；此前 1136 条、13 个文件、未计 16 条：S0 留出 H2 按计划不计；无期望的 S5a `X3`／`X6`／`X7`、S5b 中途的 `P2`／`P4`／`P5`／`P6`／`C1`／`I5c`／`I5f`／`I5s`、第二次中途的 `U2`／`U3`、实施方 `Q13`，以及待判的 S6 `BX8`）。豁免 2 条是文件期望与验收报告的后续判定不一致的 `I5`（§8.2）、`U1`（§9.3），实得结论一变即转为不符（2026-11-09 R15 S6-2，常规运行 11.1 秒）） |
| E34 | 能力缺口门禁 | `tools/skip_gate.ts`（已登记名单 `tools/skip_gate.known.json`） | S2.1b-4 第 1 步（计划 b-5 第 3 项提前，台账 D44）：对规范语料、35 号、seed_10 逐单元检查，统计**被接受单元**里 `capability` 类 `skip()` 的次数，按规则名列出；名单外的缺口、名单内已不再出现的条目都使门禁变红，所以名单只缩短不变长；**S2.1b-4 准出时名单必须为空** | 2026-11-10 上线实测：632 个单元，接受 208；被接受单元里 capability 跳过 54 次（`E0339` 28、`typeSame/unbound` 12、`E0315` 6、`borrow-bind` 3、`borrow-classify` 3、`bind-type` 1、`compat/knownName` 1），全部登记（交接文档写 44 是合计笔误，逐项之和为 54） |
| E35 | 语法自检（禁用写法与结构良构） | `tests/sema/syntax_tests.ts` | S2.1b-4 第 8 步（台账 D45）：C2.2 起的 E0101–E0109、E0301–E0304、W0302 片段语料与 `jenny check` 退出码（警告不计入）。原来不在回归里、在 `r15-s5-accepted` 上就失败：片段里的名字不声明、`val` 不标注，副产物 `E0347` / `E0311` / `E0312` / `E0348` / `E0339` / `E0345` 现在过滤（它们在各自语料里测）；E0104 / E0108 文案里的函数键展示形去掉前导 `\|`；`heap dyn` 不再属 E0109、`BumpArena` / `Atomic` 属主名计 E0109、`heap T?` 改 E0304 后警告来源换成 W0303 | 50 通过（2026-11-10 接入时实测，28 条原失败按上述原因修好） |
| Z1 | 零差异比对（不进 regress） | `tools/zero_diff.ts [--base <ref>] [--cur <ref>\|WORKTREE]` | R15 S4 纯重构的准出证据（S4 设计 §5）：两份导出副本依次测量，比较 `file`（规范语料、`benchmarks/`、`library/` 全部 `.jn`/`.jni` 的诊断码 + 文案 + 位置）、`unit`（规范语料、35 号、`seed_10` 的结论与码，接受者逐函数 4 组输入的 `jrt` 结论与返回值）、`probe`（`docs/tests/*.cases` 与网格 v2 的结论、码与 `jrt`）、`matrix`（E27～E29 逐格）、`fuzz`（种子 20261106×3000 逐变异体）、`catalog`。`jrt` 违例细节末尾的运行期点位不比较 | 2026-11-06 R15 S4：对 `r15-s3-accepted` 6 集差异 0（file 616、unit 586、probe 4190、matrix 4223、fuzz 2400、catalog 1）；S6 进正式门禁前作为 S4 的一次性证据 |
| Z2 | 带类型 Core 审计（不进 regress） | `tools/ty_audit.ts [--sites N] [--grid <目录>]` | R15 S5a（S5 设计 §3.3、§7）：在与 `zero_diff` 相同的输入集上统计被接受程序里缺 `ty` 的值位置（覆盖不变式缺口，按节点种类）、`ty` 含 OPAQUE 哨兵的节点、外部不透明候选（含出处）、`typeOf` 多次求值的分歧，以及 `ty` 与 `inferType`、`exprDeclType` 逐节点的异同、`inst` 与 sema_notes 的一致性。只统计、不抛异常 | 2026-11-08 S5a 基线见任务日志 `T-20261107-r15-s5` §4；S5b 起缺口应降为 0 |

## 2. 规范位置反查

改动落在左列位置时，回测右列公理的 §3 用例与列出的套件。公理的规范落点以 [core/00](../core/00_memory_model.md) §12 规则归属为准（2026-10-28 落地批次 B0–B7 完成后按新章节更新）；规范卷改动后，本表随之更新。

| 规范位置 | 公理 | 套件 |
| :--- | :--- | :--- |
| core/00 §1–§9（入口叙述、跨域矩阵） | 按改动涉及的存储类别与公理 | E14、E15 |
| core/00 §10（基本概念、根公理、元规则、象限） | 全部（Ω 层与 A15 为主） | E14、E15 |
| core/00 §11 某条工作公理 / §12 规则归属某行 | 该公理（规则归属行列出的公理） | E14、E15 |
| core/01 §2（下标与空间） | A8 | E9、E14 |
| core/02 §2.1、§3.1、§4（借用状态、借用区间、借用绑定） | A1、A3 | E9、E10、E13、E14 |
| core/02 §2.2（所有权） | A1 | E9、E10、E13、E14 |
| core/02 §3.1、§3.2（覆写、构造、析构） | A2、A10、A13 | E9、E10、E14 |
| core/02 §3.4（析构钩子） | A6、A13 | E9、E14 |
| core/02 §3.5（位置的形成）、§4.7（借用区间表） | A2、A3、A9、A10、A13 | E9、E10、E14 |
| core/02 §2.6（形参落点表） | A4、A12（含 K5 J5） | E14 |
| core/03 §1.1（视图谓词、`Fiber` 两分） | A12（含 K5 J5） | E14、E25 |
| core/03 §2、§3.3、§3.3a（来源令牌、路径规则、返回与 `mut` 去向） | A4、A6 | E14、E27、E32、E33 |
| core/03 §3.6、§3.7（两层摘要、调用方应用） | A4、A12（含 K5 J4、J5、J6） | E14 |
| core/03 §3.1、§3.4、§3.5（寿命、临时值、闭包） | A6 | E14、E27 |
| core/03 §3.2（冻结、块出口局部令牌拦截） | A5 | E14、E16（E0202 语料）、E27、E28、E32、E33 |
| core/04 §5.1（推导集） | A14（含 K5 J9） | E14、E25 |
| core/04 §5.3（`uncheck`） | A8 | E14 |
| next/00（文法、关键字、优先级） | 按改动的构造 | E1、E4、E5、E6、E8、E12、E13、E14 |
| next/01 §1.4、§2.1（trait 兼容校验、空块盖章、三态 dyn 擦除） | A4、A12（含 K5 J9、J14） | E16（E0507 / E0508 / E0511 / E0203 / E0205 语料）、E14、E29 |
| core/01 §1.4（类型兼容、下标与索引类型） | A4 | E16（E0345 语料）、E28 |
| next/01 §1.4、§2.1、§4.1、§4.3（trait 校验、擦除 impl 前置、约束判定、谓词封闭表、擦除入口） | A4、A12、A14（含 K5 J9、J14） | E14、E25、E16 |
| next/02 §1.3、§1.4（`async` 借用、取消） | A3、A7、A13 | E14 |
| next/02 §2、§5、§7（投递入口、`Send` / `Sync`、局部存储） | A14、A12 | E14、E25 |
| next/02 §11.3（故障拆除） | A13 | E14 |
| next/03 §2.2、§3、§6、§7（计数、根、后备追踪、描述符） | A16、A11 | E14、E25 |
| next/03 §8（`gc` 借用、隐式守卫） | A9 | E14 |
| next/03 §12（域结束、K3-T1） | A10、A13 | E14 |
| next/04 §4.1、§4.2（借用绑定来源根、KR、视图逃出调用 `E0328`） | A4、A9、A10 | E14 |
| next/04 §4.4、§4.5、§6.2（品牌、kill 点、判定分层、`ArenaStorable`） | A5、A11、A12、A15 | E14、E25 |
| next/05 §2（句柄表、代际号退役、`Drained`） | A11、A13 | E14 |
| next/05 §5、§6、§7（存储类别即声明、`rcheck` 围栏、`TreeOnly`、计数通道） | A9、A10、A12、A15 | E14、E25 |
| next/07 §2–§4（`new stack` 契约、LocalFrame 来源、帧/迭代水位与故障） | A4、A6 | E16（E0308–E0310 / W0303 / E0203-N6 / E0207-N14 / E0207-N15～N23 / E0207-P6～P11 / E0344-N2～N4 / E0345-N7～N10 / E0345-P6 / W0303-N2 语料）、E18、E20、E27 |
| next/08（诊断登记） | 按诊断归属（K0 §6） | E2、E11、E16、E29 |
| next/09（属性登记） | — | E3 |
| next/10（内建登记） | A1、A4、A12 | E9、E16、E25、E26 |
| surface/（表面与蓝图） | — | E4、E8、E12、E13 |
| core/05 某张卡片第 n 行 | 模板（core/05 §1）中该行承接的公理 | E14 |
| core/00 附录 D 某概念 | 该概念的生产者与消费者涉及的公理；另回测 K5 J1–J14 中引用该概念的条目 | E14 |

## 3. 按公理的用例索引

同一用例可归属多条公理，会在多处出现。ID 的编号方式见[计划](../../../plan/archive/regression_catalog_plan.md) §2：34 号场景前缀 `34-`，33 号前缀 `33-`，K6 §6 与访问 API §7 的必测条目按“节号.序号”编号。K7 §9 第 3–10 条即 35 号 A13-R1–R13。

### A1　所有权树

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A1-N1、A1-N2、A1-N3、A1-P1、A1-P2 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-13、C-19、C-37、C-56 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-K-1 |

### A2　完整性

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A2-N1、A2-P1、A2-P2、A2-P3 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-01、C-06、C-14、C-15、C-21、C-65、C-69 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-K-1 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J11 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S2、H1-S4 |
| [K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6 | K6-6.2、K6-6.4 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.9 |

### A3　借用状态

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A3-N1、A3-N2、A3-N3、A3-N4、A3-N5、A3-N6、A3-N7、A3-N8、A3-N9、A3-P1、A3-P2、A3-P3、A3-P4 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-16、C-17、C-65、C-76 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-5、AX-K-3 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J3 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S1、H1-S6、H1-S9、H1-S10、H1-S11、H1-S12、H1-S15 |
| [K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6 | K6-6.1、K6-6.6、K6-6.8 |

### A4　来源

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A4-N1、A4-N2、A4-N3、A4-N4、A4-P1、A4-P2、A4-P3 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-02、C-03、C-10、C-17、C-18、C-58、C-59、C-63、C-79、C-83 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-4 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J2、J4、J6 |

### A5　冻结

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A5-N1、A5-N2、A5-P1 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-18 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-4、AX-G-9 |
| [K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6 | K6-6.6 |

### A6　寿命

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A6-N1、A6-N2、A6-N3、A6-P1 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-49 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-4、AX-K-2 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J4 |
| [K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6 | K6-6.7 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.5 |

### A7　地址稳定

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A7-P1、A7-P2、A7-P3、A7-P4、A7-N3、A7-N4（2026-10-30 M-S1 翻转原两条反例并新增三条，见 35 号 A7 节） |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-1、AX-K-4 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-B1、34-B2、34-B3、34-B4、34-B5、RV3-1 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J3 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S13、H1-S15 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.2 |

### A8　空间安全

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A8-N1、A8-P1、A8-P2 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J7 |

### A9　共享边见证

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A9-N1、A9-N2、A9-N3、A9-N4、A9-N5、A9-P1、A9-P2、A9-P3 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-04、C-05、C-09、C-15、C-34、C-60、C-61、C-66、C-69、C-77、C-80 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-3、AX-G-6、AX-G-8、AX-G-9 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J3、J5、J7、J11 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S14 |
| [K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6 | K6-6.3、K6-6.4、K6-6.5 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.3、API-7.4 |

### A10　见证持有

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A10-N1、A10-N2、A10-P1 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-27、C-28、C-62、C-64、C-70、C-82 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-D-4、AX-G-6 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-C1、34-C2、34-C3、34-C4、34-C5、RV3-2 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J1、J5、J8、J12、J13 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.7 |

### A11　两段死亡与失效检出

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A11-N1、A11-N2、A11-P1 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-06、C-07、C-12、C-22、C-26、C-31 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-11 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-F1、34-F2、34-F3、34-F4、34-F5 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J2、J6、J14 |

### A12　边界守恒

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A12-N1、A12-N2、A12-P1 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-02、C-08、C-22、C-38、C-62、C-63 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-D-1、AX-D-2、AX-D-3、AX-G-6 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-C1、34-C2、34-C3、34-C4、34-C5、RV3-2 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J1、J2、J5、J9、J10、J14 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S10 |

### A13　出口

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A13-N1、A13-P1、A13-R1、A13-R2、A13-R3、A13-R4、A13-R5、A13-R6、A13-R7、A13-R8、A13-R9、A13-R10、A13-R11、A13-R12、A13-R13 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-14、C-23、C-24、C-25、C-26、C-67、C-70、C-81、C-82 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-D-1、AX-D-4、AX-G-5、AX-K-1、AX-K-2 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-D1、34-D2、34-D3、34-D4、34-E1、34-E2、RV3-5 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J3、J8、J13 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S2、H1-S3、H1-S4、H1-S7、H1-S8 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.1、API-7.8、API-7.9 |

### A14　域隔离

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A14-N1、A14-N2、A14-N3、A14-N4、A14-P1、A14-P2 |
| [29 号](./29_dry_run_consolidation.md) / [31 号](./31_reverify_consolidation.md)（推导链见 [M-X3](./axiom_r1/M/X3_counterexample_replay.md)） | C-11、C-12、C-30、C-34、C-35 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-10 |
| [33 号](./33_card1_fiberlocal_workstealing_dry_run.md) | 33-S1、33-S2、33-S3、33-S4 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-D1、34-D2、34-D3、34-D4 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J9、J12 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.2、API-7.10 |

### A15　判定分层

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A15-N1、A15-P1 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-G-7 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.4 |

### A16　强共享边守恒

| 来源 | 用例 |
| :--- | :--- |
| [35 号](./35_k0_axiom_examples.md) | A16-N1、A16-P1 |
| [32 号](./32_axiom_round1_consolidation.md) §4 | AX-D-2、AX-G-2 |
| [34 号](./34_k0v4_rev1_directed_reverify.md) | 34-A1、34-A2、34-A3、34-A4、34-A5、34-A6、RV3-3、RV3-4 |
| [K5 论证稿](../../memory/draft/k5_joint_verification_draft.md) §4 | J7、J10 |
| [H1](../../memory/draft/h1_async_mut_inplace_proposal.md) §5 | H1-S5 |
| [访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 | API-7.6 |

## 4. 不回测项

以下条目在出处中有编号，但不是需要回测的程序反例，列出以便覆盖校验。

| 用例 | 理由 |
| :--- | :--- |
| C-20 | 不属本体系：`E0221` 为策略（M-X2） |
| C-29 | 不属本体系：文书（`E0333`、`E0334` 已登记） |
| C-32、C-33 | 不属本体系：矩阵抄录（D8 改为由谓词生成后不再出现） |
| C-36、C-46、C-47、C-48、C-50、C-51、C-52、C-53、C-54、C-55、C-72、C-73、C-74、C-75、C-85、C-86、C-87、C-88、C-89、C-90 | 不属本体系：文书 |
| C-39、C-40、C-41、C-42、C-78 | 不属本体系：矩阵抄录 |
| C-43、C-44、C-45 | 不属本体系：故障分级（core/04 §7），不属内存模型 |
| C-57 | 不属本体系：资源耗尽（已接受边界） |
| C-68 | 不属本体系：文书（M-X6 L-8） |
| C-71 | 不属本体系：文书（K4 §6 F4） |
| C-84 | 不属本体系：文书（`gc` 引用本身的移交，不涉及唯一所有权） |
| AX-L-1、AX-L-2、AX-L-3、AX-L-4、AX-L-5、AX-L-6、AX-L-7、AX-L-8、AX-L-9 | 落地缺口，已由 C5 映射与修改清单关闭，不是程序反例 |
| AX-R-1、AX-R-2、AX-R-3、AX-R-4、AX-R-5、AX-R-6、AX-R-7、AX-R-8、AX-R-9、AX-R-10、AX-R-11 | 冗余规则：落地改写条文时核对仍可由公理推出，不是程序反例 |
| AX-P-1、AX-P-2、AX-P-3、AX-P-4、AX-P-5、AX-P-6、AX-P-7、AX-P-8、AX-P-9、AX-P-10 | 过度限制：A 代价输入，不是回测项 |

## 5. 维护

1. **新增用例**：先写在出处（35 号、推演报告或论证稿），再在 §3 对应公理下登记 ID；不属本体系的登记在 §4 并写理由；
2. **新增出处**：在下表加一行，并在 `compiler/tools/regress.ts` 的出处清单中加上抽取规则；
3. **基线变化**：§1 的基线数字变化时同步更新，并在改动日志中说明；
4. **规范落地后**：§2 的规范位置随落地批次更新。
5. **规范语料（E16）按诊断码组织**，用例 ID 为 `<码>-<N|P><序号>`，不登记到 §3（§3 按公理组织）。覆盖由 `spec_corpus.ts --strict` 强制：next/08 新登记的现行 / vnext 码必须同批补一条反例与一条近邻正例，写不出合法用例的登记到 `compiler/tests/spec_corpus/EXEMPT.md` 并引用发现编号；改动某条规则时，按用例文件头的 `spec:` 字段反查受影响的用例。

覆盖校验（`regress.ts --catalog`）抽取的出处：

| 出处 | 抽取的 ID |
| :--- | :--- |
| 35 号 | 围栏信息串 `jenny k0 <ID>`；`A13-R*` 表行 |
| 29 号、31 号 | 表行首列 `C-xx` |
| 32 号 §4 | `AX-G-*`、`AX-K-*`、`AX-D-*`、`AX-L-*`、`AX-R-*`、`AX-P-*` |
| 33 号 | `### S<n>` → `33-S<n>` |
| 34 号 | 场景表行 `A1`–`F5` → `34-<ID>`；`RV3-<n>` |
| K5 论证稿 | `### J<n>` |
| H1 | `### S<n>` → `H1-S<n>` |
| K6 §6 | 编号列表 → `K6-6.<n>` |
| 访问 API §7 | 编号列表 → `API-7.<n>` |
