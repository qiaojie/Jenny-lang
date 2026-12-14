# T-20261207-pre-c99-red-majors 独立验收报告（关 🔴 `D381` + 🔴 `D386` + 🟡 `D387`）

- **验收线：** `claude-acceptance`（2026-12-07）
- **验收对象：** 合并后提交 `9c64a7ea`（`develop` `6c8cd984` 合入本单分支；其后 `68dcfb9c` 只登记 fuzz 种子，纯文档）；相对 merge-base `6c8cd984` 改动 56 个文件
- **实施方：** `agy-code`（代码提交 `c5a5deb9`、`eeb03cf4`）
- **基线对照副本：** merge-base `6c8cd984` 导出副本（只读）
- **结论：** **已验收**（附告知：新登记基线既有缺陷 `D394`、`D395`；同行去重分支缺回归锁）

---

## 1. 门禁实测（主控在 `9c64a7ea` 导出副本上实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --fast` | **48 / 48 通过**（E16 规范语料 3174 条：run 3152/3152，gap 18，known 4；E18 145 passed；E20 200 passed；E23 健全性缺陷 0/0、审计缺陷 0；E24 健全性缺陷 0/0；E34 被接受单元 capability 跳过 0 次；E42 predicate 133/133、matrix 238/238） |
| E16x 语料交叉校验 | 3174 条 × 2 遍 + CLI 壳抽检 16 条，差异 0 |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | S 78 / F 29 / T 5 / R 237 / W 123 / K 47 / G 12（与实施日志所报总数一致，实施方自报相对 `develop` 净增 0） |
| `impact_scan` | 可比文件 8365 个，预测清单之外的变化 **0** 处 |
| 新种子 fuzz | 种子 `618269001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径） |

**实施方数字核对**：日志所报 `regress` 48/48、`impact_scan` 0 预测外变化、`patch_census` 合计、E20 200 passed、E18 145 passed、E16 3152/3152、E34 capability 0 与主控事实一致。实施方自跑 fuzz 用种子 `618269000`（常规档与 `--gc-audit=stress` 档），主控另用种子 `618269001` 实测 0 缺陷，验收线未重跑。

## 2. 合并解冲突清单

本轮验收前由验收线把 `develop` `6c8cd984` 合入本单分支（Merge commit `9c64a7ea`，唯一一笔合并提交）。

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/ledger/compiler.md` | 总览表相邻两行同时被改：本单把 `D381` 行状态改为“待验收”、去向改为本单；`develop` 把 `D382` 行里错误联合 `T ! (E1 \| AnyError)` 的竖线转义成 `\|`（修表格断列） | `D381` 行取本单版本，`D382` 行取 `develop` 版本，两边语义都保留；合并后核对无重复行、无撞号 |

其余文件双方没有同时改动，由 git 自动合并。合并后四项一致性检查、`compiler` 与 `tools` 的 `tsc` 0 错误，`regress` 48/48（242.9 秒）。

## 3. 修法性质独立判定

| 台账 | 判定 | 规则唯一定义处 | 依据 |
| :--- | :-: | :--- | :--- |
| `D381` | **根本** | `decl_check/bounds.ts` `checkRefCtorInnerBoxable`（类型位经 `walkTypes`、表达式位经 `check.ts` `checkNewExprRules`） | 删掉了 `inFnWithBody` 函数体内外两套判定，以及 `ownership_checker` 里平行的 `checkViewContainer` 和 `alloc` 分支 `E0203`。具体视图进 `heap`/`gc`/`handle`/`borrow` 以及 `Vec`/`SlotBuf`/`SlotPut`，现在都只由这一处报。`dedupSameLine` 只做同行去重，不改变接受或拒绝的结论。`exclusiveRejectedIdx` 分支沿用原有的 `Vec`/`SlotBuf`/`SlotPut` 容器名判断，没有新增平行表 |
| `D386` | **根本** | `core/types.ts` `CoreType { kind: "const" }` + `borrow_cfg/build.ts` `coreType` / `coreImplId` | 常量实参作为类型实参的一等变体参与 `matchCorePattern`、`typeEq`、`subst`，各 `switch` 都补齐了分支（`tsc` 穷举）。`structInfo`、`enum`、`impl` 的形参按位置保留，不再剥离常量位。Pass 1 和 Pass 2 共用 `coreImplId`，以修正 `canonImplBoundsSuffix` 不一致的问题。`FnSig`/`BcFn.typeParams` 按设计卡 FC-7 继续过滤常量位（留出探针 K06/K07 已证实常量泛型自由函数路径正常）。`effect_inferencer.unifyImplTarget` 把常量位当作通配，方向是多给候选边、偏保守 |
| `D387` | **根本** | `runtime/jrt.ts` `Cell.preserveExcl` + `gen.ts` 的 `ensures` `"result"` 观察槽 | `result` 只是契约观察槽，不拥有返回值的独占标签；改动后这条返回路径和无 `ensures` 的路径一致。标志默认 `false`，只在 `ensures` 包装处打开；契约失败拆栈时，仍由 `abortReturnOnFault` 释放标签（exec #200 零泄漏断言） |

没有新增 `TEMP(Txx)`，台账「临时措施」表仍为空。

## 4. 撤回变异（在 `/tmp` 导出副本上逐刀执行，测完已删）

| 编号 | 撤回内容（每刀只改一处） | 实测结果 | 判定 |
| :--- | :--- | :--- | :--- |
| V1（`D381`） | `bounds.ts:562` 让 `heap`/`gc` 具体视图的 `E0203` 分支不再报（`else` → `else if (false)`） | `spec_corpus --only=E0203,E0302,E0515` 跑出 run 206/229，**23 条变红**（含 `E0302-N1`、`E0515-N40` 缺 `E0203`）；留出探针 H01/H03/H06/H08/H17/H13 全部退回零诊断 | ✅ 锁住 |
| V2（`D386`） | `build.ts:1602` 单点恢复 `implTps` 的 `!tp.isConst` 过滤 | `spec_corpus --only=E0106,E0201,E0202` 跑出 run 414/419，**5 条变红**（`E0106-N104/N105`、`E0201-N86`、`E0202-N155/N156`）；留出探针 K01/K02/K03/K05/K06/K12/K15/K16 全部退回零诊断 | ✅ 锁住 |
| V3（`D387`） | `jrt.ts:4742` 在 `exit` 里去掉 `!c.preserveExcl`（`discardScopesAndTempsTo` 不动） | `exec_tests` 在 #200 断言失败（“`run_all` 须正常运行通过，实得 `EXCLUSIVE_VIOLATION`: 经已释放的独占借用标签”）；`jrt_tests` 在 #145 断言失败（“`preserveExcl=true` 退出作用域后返回切片标签须仍存活”）；留出探针 R01 从 11/11 降到 3/11 | ✅ 锁住 |
| V4（`D381` 去重） | `bounds.ts:559` 删掉 `if (dedupSameLine && hasDiagAt(…)) return;` | `spec_corpus` E0203/E0302/E0515 229/229 **仍全绿**；全量 `regress` **48/48 仍全绿**（244.5 秒）；只有留出探针 H18 的 `E0203` 从 1 条变成 3 条 | ⚠️ 去重分支无回归锁（见告知 3） |

实施方自报的 M1a/M1b/M2a/M2b/M3 五刀与本节 V1–V3 方向一致，验收线没有逐刀重跑。

## 5. 五维留出探针（`docs/design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_red_majors_acceptance_probes/`）

两列分别是验收提交（新侧）和 merge-base 基线（`6c8cd984`）的 `check` 实测结果。

### 5.1 `D381`（`d381/`）

| 编号 | 维度 | 构造 | 新侧 | 基线 |
| :--- | :-: | :--- | :--- | :--- |
| H01 | 1 | 嵌套视图结构体 `new gc Outer { i: Inner { s } }` | `E0203` | 零诊断（`--unchecked` 运行报 `STALE_REF`） |
| H02 / H02b | 2 | 泛型别名 `type G<T> = gc T` 实例化为 `G<Box>`；非泛型别名 `type GB = gc? Box` | `E0305` + `E0203` / `E0203` | `E0305` / `E0203` |
| H03 | 1 | 元组含视图 `gc? ([]i64, i64)` | `E0203` | 零诊断 |
| H04 | 1 | `new stack` 产出的 `mut []i64` 装进结构体后 `new gc` | `E0203` ×2（字段位 + `new` 位） | 只有字段位 `E0203` |
| H05 | 1 | `match` 尾值直接当实参 `take_any(match k { … new gc Box … })` | `E0203` ×2 | 零诊断 |
| H06 | 1 | 弃值语句 `new gc Box { … }` | `E0203` | 零诊断 |
| H07 | 1 | 视图结构体擦除进 `gc dyn Show` | `E0203`（擦除位） | `E0203` |
| H08 | 5 | 闭包体内 `var k: heap? Box = null` | `E0203` | 零诊断 |
| H09 | 4 | `wrap<T: Boxable>` 用视图结构体实例化 | `E0515`（+`E0311`） | 同左 |
| H10 | 1 | 无标注 `Vec.new()` 推断为视图元素 | `E0311`（不可见类型先拦截） | 同左 |
| H12 | 2 | 成员导入 `import case.a.{Box}` + `type VB = Box`，`new gc VB` / `gc? VB` | `E0203` ×2 | 零诊断 |
| H13 | 3 | 模块限定 `new gc a.Box` / `gc? a.Box` | `E0203` ×2 | 零诊断 |
| H14 / H14p | 4 | 本地非视图 `struct Box` 与 `a.Box`（视图）同名异源：`gc Box` 合法，`gc? a.Box` 拒绝 / 成对正例只用本地 `Box` | `E0203` ×1（只在 `a.Box`）/ 零诊断，run 断言通过 | 零诊断 / 零诊断 |
| H15 | 5 | `.jni` 声明视图结构体，`.jn` 体内 `gc? Box` 与 `new heap Box` | `E0203` ×2 | 只有 `new heap` 位 |
| H16 | 正例 | `gc dyn`/`gc fn`/`heap fn`/`gc Plain`/`gc? Plain`/栈上视图结构体 | 零诊断，run 断言 `r == 30` 通过（把断言改成 31 会如期失败） | 零诊断 |
| H17 | 1 | 无约束泛型结构体用视图实例化 `gc? W<[]i64>` | `E0203` | 零诊断 |
| H18 | 1 | 标注绑定 + `if` 壳两支都 `new gc` | `E0203` ×1（去重生效） | 零诊断 |
| H19 / H19p | 4 | 泛型形参名 `Box` 遮蔽外层视图结构体 / 改名 `T` 的成对版 | `E0316` / 零诊断，run 通过 | `E0316` + 误报 `E0203` / 零诊断 |

另外复核了官方探针 `2026-12-04_s2_8_z_promotion_closeout_acceptance_probes/defect/D381_gc_view_struct.jn`：新侧 4 条 `E0203`（`:10`、`:17`、`:21`、`:32`）。第 0 步探针 `d381_gc_erased_pos.jn` 零诊断，`d381_local_and_expr_gc_view.jn` 11 条 `E0203`。

### 5.2 `D386`（`d386/`）

| 编号 | 维度 | 构造 | 新侧 | 基线 |
| :--- | :-: | :--- | :--- | :--- |
| K01 | 1 | 多常量 `<T, const R, const C>`，只读绑定调 `mut self` | `E0106` | 零诊断 |
| K02 | 1 | 常量在前 `<const N, T>`，二次 `own self` | `E0201` | 零诊断 |
| K03 | 5 | trait `impl<T, const N> Clr for CB<T, N>` 的 `mut self` 方法 | `E0106` | 零诊断 |
| K04 | 5 | trait 默认方法 `twice(mut self)` 经常量泛型 impl 继承 | `E0106` | 零诊断 |
| K05 | 1 | `@operator("[]")` 返回视图，活跃期 `clear()` | `E0202` | 零诊断 |
| K06 | 1 | 常量泛型自由函数 `view_of<T, const N>` 跨函数返回视图（FlowImpl） | `E0202` | 零诊断 |
| K07 | 1 | 常量泛型自由函数体内对只读形参调 `mut self` | `E0106` | `E0106` |
| K08 | 2 | 具名常量实参 `CB<i64, K>` | `E0106` | 零诊断 |
| K09 | 1 | 括号常量表达式实参 `CB<i64, (2 + 2)>`（命中泛型 `const N` impl） | `E0106` | 零诊断 |
| K10 | 1 | 具体常量 `impl<T> CB<T, 4>` + 字面量实参 | `E0106` | `E0106` |
| K10b / K10c | 1 / 2 | 具体常量 `impl<T> CB<T, 4>` + `(2 + 2)` / 具名常量 `K` 实参 | `E0106` + 误报 `E0339` | 同左（**基线既有，登记 `D395`**） |
| K11 | 1 | 常量泛型枚举 `EV<T, const N>` 二次 `own self` | `E0201` | 零诊断 |
| K12 | 1 | `Wrap<CB<T, N>>` 专门化 impl，活跃视图期 `clear_inner()` | `E0202` | 零诊断 |
| K13 | 4 | 外层同名类型 `struct N`，与常量形参同名 / 改名 `M` | `E0316` + `E0106` | 只有 `E0316` |
| K14 | 正例 | 常量泛型合法调用、消费、借用（视图收在内层块里） | 零诊断，run 断言 `r == 22` 通过 | 零诊断 |
| K15 | 2 + 5 | 成员导入 `import case.a.{CB}`（`a.jni` + `a.jn` 配对）+ 别名 `type Buf4 = CB<i64, 4>` | `E0106`、`E0201`、`E0202` 三处都报 | 零诊断 |
| K16 | 3 | 模块限定 `a.CB<i64, 4>` | `E0106`、`E0202` | 零诊断 |
| K17 | 5 正例 | 跨模块配对的合法调用 | 零诊断，run 断言 `r == 12` 通过 | 零诊断 |

说明：K14 初稿让视图绑定一直活到函数末尾，新侧因此报 `E0202`。用基线和非常量泛型 `W<T>` 写同样的程序，基线也报 `E0202`（视图冻结按词法作用域计算）。所以这条 `E0202` 和非常量泛型口径一致，不是误报；正例已改为在内层块里取视图。

### 5.3 `D387`（`d387/`）

| 编号 | 构造 | 新侧 | 基线 |
| :--- | :--- | :--- | :--- |
| R01 | `ensures` + 返回 `mut []i64`：循环里反复独占借用并写入、弃值后再借、行内临时实参、外层 `ensures` 套内层 `ensures`、`mut dyn` 循环 `inc`、`mut []i64 ! E`（成功与 `raise` 两支）、自由函数 `mut` 形参 + `old(v.len())`；每个函数都用 `assert` 断言可区分的值 | check 零诊断；run **11/11 通过** | run 4/11（7 条报“经已释放的独占借用标签”） |
| R02 | 绕过检查器（`--unchecked`），嵌套 `ensures` 返回的两个独占视图同时写 | `EXCLUSIVE_VIOLATION`：活跃标签期发生冲突写（标签确实还活着）；check 报 `E0202` | 报“经已释放的标签” |
| R03 | `ensures` 不经 `old` 直接读宿主（`self.v.len()` / `v.len()`） | check 零诊断，run 报 `EXCLUSIVE_VIOLATION` 冲突读 | **同左（基线既有，登记 `D394`）** |

第 0 步探针 `d387_ensures_excl_view.jn`：新侧 3 条通过，`t_ensures_fail` 按设计报 `CONTRACT_VIOLATION`；基线 4 条全部报错。

## 6. 运行期夹具前置校验（SOP §5 第 5 条）

`exec_tests` #199、#200 的正例走 `compileChecked`，先要求 `check` 零诊断。#200 里唯一的绕检反例 `d387_dup_conflict_unchecked.jn` 走 `compile`，用例里写明了绕检理由（验证返回标签仍活跃时，重复独占借用会准确触发 `EXCLUSIVE_VIOLATION`）。合规。

## 7. 台账与收尾

- `D381`、`D386`、`D387`：状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-07_pre_c99_red_majors_acceptance.md）**”，总览状态改为“已验收”。实施方之前对台账的改动只有追加，核对无误。
- `docs/ledger/compiler.md` 开放（含待验收）🔴 Major **从 2 条降到 0 条**，其余台账文件没有开放 🔴。
- 新登记（号段由 `ledger_seq alloc` 领取）：`D394`、`D395`，详见下节。
- `docs/plan/todo.md`：本单待办已勾选；新增一行遗留待办（`D394` 待裁定、`D395`、去重锁）。

## 需留意事项（告知）

1. **新登记 `D394`（🟡 Minor，基线既有，需用户裁定口径）**：返回 `mut []T` 的函数如果在 `ensures` 里不经 `old` 直接读宿主（`ensures result.len() == self.v.len()`），`check` 零诊断，`jrt` 却报 `EXCLUSIVE_VIOLATION` 冲突读；同样的读放在函数体里，检查器会以 `E0106` 拒绝。merge-base 基线 1:1 复现。它和 `D387` 的“提前释放标签”根因不同：撤回 `preserveExcl` 前后表现一样。`R05 §2.2` 没有写明契约里能否读被 `result` 独占借用的宿主，修之前要先裁定。写成 `old(self.v.len())` 可以绕开。`P-39` `SmallVec.as_mut_slice` 这类契约要注意。按 SOP 不计入本单健全性缺陷。
2. **新登记 `D395`（🟡 Minor，基线既有误拒）**：具体常量 `impl<T> CB<T, 4>` 的方法，用具名常量实参 `CB<i64, K>` 或括号表达式实参 `CB<i64, (2 + 2)>` 调用时误报 `E0339`。建议随 `P39-1` 处理。届时要同步核对 `borrow_cfg` 的 `constExprKey`：它按语法拼键，`(2 + 2)` 与 `4` 会被当成不同的值。
3. **去重分支缺回归锁（撤回变异 V4）**：去掉 `checkRefCtorInnerBoxable` 里的 `dedupSameLine` 早退后，语料和全量 `regress` 仍是 48/48，只有留出探针 H18 的 `E0203` 从 1 条变成 3 条。实施日志 FC-3 说“`E0203-N69` 单条去重”已被验证，但 `spec_corpus` 按诊断码集合比对，实际没有锁住条数。这只影响重复诊断的条数，不改变接受或拒绝，所以没有为此退回；H18 入库后会进入后续单的 `impact_scan` 变化检测，并已在 `todo.md` 登记补一条按条数断言的锁死用例。
4. **`effect_inferencer.unifyImplTarget` 把常量位当通配**：任何常量实参都能匹配 impl 目标的常量位，效果推导会多给候选边（偏保守）。本轮探针没有观察到因此产生的误拒。
5. **顺带消除的一处基线误报**：泛型形参名遮蔽外层视图结构体时（H19），基线除了 `E0316` 还多报一条与形参无关的 `E0203`；本单统一归口后这条消失，只剩 `E0316`。
6. **实施方告知的基线现象没有登记**：实施日志提到，trait 默认方法里调用返回 `void` 的同 trait 方法时，`decl_check/unprovable.ts` 会产生 `E0345/external-without-unloaded-import` 能力跳过。本次验收没有复核，台账里也没有对应条目，留待后续排期确认。
7. **连带修复的影响面**（实施方已告知，验收复核一致）：Pass 2 `coreImplId` 补上 `canonImplBoundsSuffix` 后，所有带约束的固有 impl 都会精确命中 FlowImpl；`impact_scan` 0 预测外变化，K06/K12 用例的 FlowImpl 冻结均按期望报 `E0202`。

## 流程摩擦

无。
