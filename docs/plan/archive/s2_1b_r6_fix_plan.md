# S2.1b-3 五次复验（§11）修复计划

> **归档（2026-11-10，验收线）**：本计划的修复在六次复验中没有全部关闭（R6-B3、R6-M1，报告 §12），遗留项由 R7～R14 和 R15 结构收口接手；b-3 于 2026-11-09 有条件准出（[R15 验收报告](../../tests/2026-11-06_r15_acceptance.md) §13）。本计划不再有后续工作，只作历史查证。过程见 [S2.1b 计划](../s2_1b_checker_fail_closed_plan.md) §8。
> **验收结果（2026-11-03）**：六次复验不通过，R6-B3、R6-M1 未关闭，见[报告](../../tests/2026-11-03_s2_1b_3_acceptance.md) §12。
> **状态**：✅ 实现完成、提交态自检已跑（2026-11-03）——全量 regress **29/29**；E16 规范语料 441 条 run 379/379（含执行门禁，豁免 38 条 `// exec:` 头注）；E28 类型矩阵 **1108 格异常 0**（含 `for/src_*`、`for/own_move_*`、`gencall/cond_*`、`ret_*` 新格与 `expectRet` 返回值断言）；E27/E29 基线不变；`E0347-P1` while-is 绑定与 `E0345-P1` i16 定型两处真红已修并转绿；§8.1 十处规范触点同批落地（`iter_elem` 字段 P-17 清零、grammar-sync 重生成）。G4/G5 见日志
> **来源**：[五次复验报告](../../tests/2026-11-03_s2_1b_3_acceptance.md) §11（6B/2M/2m），处置顺序按 §11.6
> **分工**：实施线（本文件）实施；验收线独立复验
> **不做**：b-4（E29 名字解析域）继续等 b-3 通过；J3、m2/m3/m4 挂账不动；不改 `EXEMPT.md` 之外的既有判定口径

---

## 1. 修复表（SOP §4，按根因归类）

| 发现 | 根因类 | 同类路径全集（grep 查证） | 修法 | 新增矩阵格或语料 |
| :--- | :--- | :--- | :--- | :--- |
| R6-B1 `for` 绑定被 `own` 移走不报 E0211 | **A1 迭代源规范化不统一** | `desugar.ts:813` ForStmt binds 的 `host: iterExpr` 记成整颗 `v.enumerate()` 调用；`ownership_checker.ts:819 borrowTy`→`inferType(host)` 对 CallExpr 得 null → `owned=true`（852–855）→ `own x` 放行；`decl_check` `iterCallInfo`（2902）已解壳接收者——三处各做各的 | desugar 复用同一「迭代源规范化」：iter fn 调用剥壳为接收者再记 host（等价 `for x in c`）；规范化的判定函数做成共享帮手供 decl_check/desugar/gen 三处消费 | 语料 E0211-N（`enumerate`/`iterate` 源 own 移出 × 双/单绑定 × 形参切片）+ 矩阵 `for/own_move_*` 格 |
| R6-B4 复杂接收者迭代源 `x` 未定义 / illtyped | **A1 同根** | `gen.ts:1095 iterCallSig` 靠 `exprDeclType`（弱化版 checker 定型）：`CallExpr` 分支只认自由函数（1044–1056），`v.as_slice()` 定型 null；`IndexExpr` 不认 `Vec` 宿主（1028）、区间下标误返 elem 型；`FieldExpr` 认 `h.d` 但 `h` 无标注局部量时 null → `iterCallSig` 漏判 → `indexed=false` → `x` 不发射 | 与 A1 共享：decl_check 检查期把「迭代源=iter 调用 + 负载元数」记到 ForStmt 节点，desugar/gen 直接消费标记，不再各自定型 | 语料 E0345/E0349-P（`as_slice()`/`a[0..2]`/`v[0]`/`h.d` 接收者正例）+ 矩阵 `for/src_*` 交叉格 |
| R6-B5 P-23 §6 运行期行为 | **A2 jrt 迭代宿主覆盖** | `jrt.ts`：`iterView` 拒 `Range/RangeInclusive` rec（`for x in r` illtyped；`rt.len`/`rt.index` 的 Range 分支在 2050/2478 已有）；`drainAt`/`rt.len` 不支持 `[N]T`/`heap [N]T`（for own illtyped）；`gen.ts:1659` `i+1` 先加后比，`..=` 端点 `i64.MAX` 溢出 INTEGER_OVERFLOW | `iterView` 接纳 Range/RangeInclusive rec（区间视图：长度 `end-start`/`+1`、元素按位取值）；`drainAt`/`len` 补 `[N]T`；`..=` 循环改为先测出口再自增（或 i128 中间比较） | 语料覆盖 §6 第 2/24/25/26 行；矩阵 `for/range_val`、`for/own_arr` |
| R6-B5 末行 `for x in b`（SlotBuf）应静态拒 | **A3 `mayBeIterable` 尾支过宽** | `decl_check.ts:2883` 未知名归能力域 `return true` 吞掉了已知但无 `iterate` 的内建名义（SlotBuf/SlotPut 无登记表 iterate 条目） | 内建名义兜底：落入 `GENERIC_NOMINAL_BUILTINS`/内建类表且无 iterate 条目 → false → E0345 | 语料 E0345-N（`for x in b` SlotBuf）+ 矩阵 `for/slotbuf` |
| R6-M1 `(0..3).iterate()` 不定型 | **A4 区间接收者 elem 推导** | `iterCallInfo` 对 GroupExpr→`..` 接收者未推 `Range<literal统一型>`；`for x: u8 in (0..3).iterate()` E0345、`for x in (0..3).iterate()` E0312（裸区间路径才有字面量规则⑬，iter 调用路径丢了） | iterCallInfo 对 range 接收者复用区间端点规则（默认 i64、注解穿透 u8、Int 约束） | 语料 E0345/E0312-P/N + 矩阵 `for/range_iter_*` |
| R6-B2 条件位泛型调用不校验 | **C `assertBool` 归因路径** | `decl_check.ts:4749` `assertCompat(BOOL, e)`；`if/while/guard/&&/||/if-expr` 条件位全部经此（5260/5937/6084/4815–4818）；CallExpr `typeOf` null 时 probeRef 归因疑似把泛型调用归「已报」放行——**根因待定位** | 定位后修归因；保证 `assertBool` 对任何「可定型但非 bool」的调用报 E0345/E0311 | 矩阵 `gencall/cond_*` 格 + 语料 |
| R6-B3 显式实参/常量形参 wrong-code（R5-B3 第二轮） | **B 字典传递结构**——**SOP 停止规则，先结构方案** | `gen.ts` `emitGenericMethodCall`（2617）/ `emitGenericFnCall` 各自用 `exprDeclType` 解析接收者与实参；未标注局部量、方法链、const 形参、`impl<T>` 层、`sizeof<T>()` 全链定型 null → 回退按值猜字典包装 → 猜错（`N` 静默变 0） | **待用户确认**（§2 候选 B-α/B-β/B-γ） | 矩阵 `gencall/*` 加 `expectRet` 断言返回值（`m<7>()` 应得 7 等） |
| R6-B6 P-23 规范未同批 | **D 规范同步** | P-23 §8.1 触点：`core/01` §1.1⑬/§1.4「String 先经 as_str」旧文、`next/00` §4.1/§7.2–7.3/附录 A、`core/02/03/05`、`next/03/04`、`surface/01`、P-17 残留 `iter_elem`；§8.3：§6 全 32 行进语料/`exec_tests` | 按 §8.1 逐项同批改（本切片内） | §6 32 行全量进 `spec_corpus`/`exec_tests` |
| R6-M2 正例跑不通不算失败 | **E 验收脚手架** | `spec_corpus.ts` `judge()` 只比诊断码从不执行；矩阵 `for/*` 缺源形态×宿主×绑定交叉、`gencall/*` 缺 cond 位、接受格不验返回值 | 本切片先行落地（见 §3）；驱动局限/无入口条目用显式豁免标注 | spec_corpus 执行门禁 + 矩阵新格 |
| 新发现：while-is 模式绑定未生成 | **A5 gen 模式绑定** | `E0347-P1`：`while e is E1.A(w)` 的 `w` 检查器认已声明、gen 未发射 → jrt 未定义名 | gen `while`/`guard` 的 IsTestExpr 绑定补发射（与 `if is` 同路径） | E0347-P1 转绿即回归 |
| 新发现：二元运算宽度未按期望型发射 | **B 同根（B-α 注解表）** | `E0345-P1`：`val d: i16 = a + 200`——检查器期望型下传定型 i16 运算（`val e: i8 = a + 200` 报 E0313 证实下传生效），gen `rt.binop`（gen.ts:2289）却让 jrt 按操作数值标签 i8 定宽 → INTEGER_OVERFLOW | gen 二元运算消费检查器注解的运算定型宽（B-α 表内新增 expr→定型条目），不再按值标签猜 | E0345-P1 转绿即回归 |

## 2. 待裁定（一次问完）

### Q1 字典传递结构方案（SOP 停止规则，确认后动手）

R6-B3 是 `R5-B3` 第二轮复发：上一轮只修了 `sizeof` 自由函数路径，方法、关联函数、const 形参、`impl` 层各走各的猜字典路径。**建议 B-α**：

- **B-α（推荐）**：decl_check 把每个调用点的定型结果（接收者静态类型、推导出的类型/常量实参、impl 层实参）记入节点注解表（`Map<节点, 实例化>`），desugar 透传到 core 调用节点，gen 只消费不推导。检查器是唯一真值源；`iterCallSig`、`emitGenericMethodCall`、`emitGenericFnCall`、const 形参、`sizeof<T>()` 同一条供给线。改动面：`checkModule` 返回通道 + core_ast 调用节点 + gen 全部调用点。
- **B-β**：desugar 复用一份共享定型服务（checker 导出 `typeOf`+env 构建器）——改动面较小，但 env 重建一遍、仍是第二调用方。
- **B-γ**：继续扩 `exprDeclType`——双份维护，本轮复发证明走不通，不推荐。

### Q2 spec_corpus 执行门禁的豁免标注

执行门禁落地后 28 条正例因**驱动局限/无入口**红（非语言缺陷）：无自由 fn 13、`TypeDyn` 实参 5、泛型 fn 5、泛型结构体 1、外部/路径类型 4。另 3 条：驱动整数未按类型截断（`E0345-P1`，修驱动）、`E0336-P2` 死循环超时（case 本就不该执行）、`E0315-P2` 跨模块类型。

**建议**：加 `// exec:` 头注——`driver`（驱动合成不了实参，列明原因）与 `skip`（无可执行内容/设计不执行）两类显式标注，未标注且跑不通算失败；驱动覆盖扩展（dyn 合成、泛型 `<i64>` 实例化、impl 方法驱动、包装载）列为独立跟进项，不在本切片。

### Q3 范围确认

- `E0347-P1` while-is 绑定未生成按 A5 并入本切片（真缺陷、体量小）。
- `E0336-P2` 标 `exec: skip`（函数体本不终止）。
- **`E0345-P1` 改判（实测后）**：非驱动截断——驱动喂 `1/0/2/-1` 全在 i8 界内；溢出在 `a + 200` 体内运算。`val e: i8 = a + 200` 报 E0313 证实检查器期望型已下传为 i16 运算 → gen `rt.binop` 按值标签定宽属 **B-α 同类真红**，本切片随 B-α 注解表修复。
- `E0315-P2`/外部类型类标 `exec: driver`（包装载跟进项）。

## 3. G2 先红（本切片先行项，已测）

1. **spec_corpus 执行门禁**：已落地（`// exec:` 头注 `driver`/`skip` 两类豁免 + run 正例 `load`+`drive`+`unitOutcome`）。实测 **358 条 run 用例、红 39**——真红 2（`E0347-P1` while-is 绑定、`E0345-P1` 运算宽度）+ 死循环 1 + vnext 构造体/跨模块 3 + 驱动局限 17 + 无入口 16。36 条豁免已按 `// exec:` 标注入库，余 2 真红待修（358→357 时即本项转绿）。
2. **矩阵新格**：`for/*` 迭代源形态×宿主×绑定×own 移出、`gencall/*` cond 位、`expectRet` 返回值断言——落地后实测红格数记入日志（预期覆盖 R6-B1/B2/B3/B4/B5）。

## 4. 提交批次

1. `feat(s2.1b-3)`：执行门禁 + 矩阵新格（先红入库，红格在修复提交中转绿）——**或**按仓库惯例把红格与修复同批提交，以 `git_commit.md` 为准。
2. `feat(s2.1b-3)`：A1–A5/C/D 修复 + 语料（字典类视 Q1 结论并入或单列）。
3. `docs`：日志/计划/MEMORY 同步。

## 5. 验证命令

- 调试期：`node tools/spec_corpus.ts`、`regress --only E16,E28,E23`、探针批量脚本
- 提交态：`tsc -p .` + `regress` 全量（SOP §6 分层）
- 交付前：SOP §5 G4 导出副本 `--full` + `--catalog` + 新种子 fuzz

## 6. 停止条件

- 字典传递类：Q1 未确认不动 `gen.ts` 字典路径
- 规范触点超出 §8.1 清单、或 §6 某行语义与实现不可调和 → 登记请用户裁定
- 同一根因类修复后再复发 → 再写结构方案
