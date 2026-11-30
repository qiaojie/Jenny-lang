# `T-20261129-s2-6-lower-design` 返工复核报告（`S2.6` 结构设计卡 v2）

- **验收方：** `claude-acceptance`（独立验收，返工复核，2026-11-30）
- **验收对象：** `orch/T-20261129-s2-6-lower-design` @ `4c1d11e6`。相对上轮 `6301fe77`，返工提交为 `b37e0764`（设计卡 v2）与 `0aaceffb`（日志 / 汇总）；`compiler/`、`formal/`、规范、语料零改动。
- **上轮报告：** [`2026-11-30_s2_6_lower_design_acceptance.md`](./2026-11-30_s2_6_lower_design_acceptance.md)（R1～R6）
- **结论：** **退回返工**（第 2 轮；新发现与上轮 R2 同根因，按铁律 5 需要用户知情）

## 1. 主控实测事实

纯文档增量，直接复用上轮已全绿的事实：`regress --full --with-cli` 42/42，`--catalog` 一致；`patch_census`、`impact_scan`、`fuzz`、`formal_check` 均因未触及对应目录未跑。

## 2. 上轮 R1～R6 逐条复核

| 项 | v2 修法 | 复核 |
| :--- | :--- | :--- |
| R1 悬根判据过严 | §4.2.B 条件 ② 改为 `o ∉ TrueReachable`；新增条件 ③ `jrt` 侧 `boundCells` 槽绑定核对（已死、已移出、未初始化的 cell，以及槽值与 cell 实际所指不一致，即 `mut` 覆写后漏刷）；§4.2 注释、FC、`B2` 对应表同步修改 | **关闭**。`f(a.b)` 这一反例不再误报；`own x` 移交后目标仍可达时，由 ③ 抓住；真值仍只来自 `jrt` 的 cell，满足 `G1` |
| R2 独立真值漏途中值 | §4.2.A 第 3 条列出 5 类途中窗口（`gcAllocFromLoc` / `gcFnFromLoc` 先停放进 `rt.temps` 再审计；`box` / `newHandle` 不是 GC 安全点；`returnTransitStack`；`own` 实参转交窗口内没有安全点；单测直调时用 `pendingValues`） | **部分关闭**。所列 5 类都成立，但漏了“析构途中”这一类，见 §3 R7 |
| R3 `E43` 与 `arena_rt.ts:30` 冲突 | §3.4 区分值导入与 `import type`，`arena_rt.ts` 单列一行，只放行来自 `src/core/**` 的类型导入 | **关闭** |
| R4 `type_subst` 漏依赖 | 补全 7 个符号：`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead`、`substTypeParamsStatic`、`intLitValue`；`decl_split_manifest.ts` 写明不动 | **关闭**。实测：`type_utils.ts:164-254` 内部只调用 `intLitValue`、`isAbstractAssocProj`、`isConcreteAssocProj`、`replaceProjHead`、`substTypeParamsStatic`，全部在清单内；`isUnresolvedConcreteProj`（`:154`）不在搬迁区间，也不被搬迁符号调用 |
| R5 `ref_exec` 分类 | §4.2.C：`GC_AUDIT_*` 不进 `CAPTURE_TAGS`；`ref_exec` / `--neg` / `fuzz` 另设 `auditDefects` 桶，硬失败，不被 `knownGap` 豁免；`corpus.ts` 新增共用判定 `isGcAuditViolation`；文件归入 `S2.6-3` | **关闭** |
| R6 `B2` 抽象映射 | §4.4 补“抽象映射说明”；`E18` 回放构图时为每个 `shadowRoots` / `compositeRoots` 同步建立拥有 cell，并绑到 `boundCells` | **关闭**，附一处小勘误：说明里写借用形参 cell 是 `owned = false`，实际上只读借用形参 cell 是 `owned = true`、值为 `Loc`（`gen.ts:1704` `owns` 的计算、`gen.ts:1702` `rt.stabilize`）。结论不变（`loc` 产出 0 条强边），但措辞要改 |
| 确认项 #3（CLI 默认） | `S2.6-2b` 期间默认 `"off"`，`S2.6-3` 统一改为 `"normal"`（含 `jenny run`），并提供 `--gc-audit` 覆盖开关 | 分单切换节奏合理；最终默认 `"normal"` 是否确认，**取决于 R7** |

## 3. 新发现

### R7（重要，与 R2 同根因）独立真值仍漏“析构途中”的值，钩子安全点上必然误报

卡 §4.3 第 2 条明确写了：栈上用户 `drop` 钩子里的 `gcAlloc` 是合法的静止安全点，压力模式会在这里审计；先红矩阵第 ⑳ 格和变异 `M6` 正是要测这一点（`next/03 §3.1` 第 7 条、`B2` 定理 ③）。但 `jrt` 现在的析构路径，会在析构**开始前**就把值从卡 §4.2.A 列出的真值来源里拿掉：

1. **作用域退出**：`jrt.ts:1886` 的 `exit` 先执行 `this.scopes.pop()`，然后才在 `:1889-1898` 按逆序逐个 `dropValue`。逆序析构到第 i 个变量时，如果它的钩子分配了 `gc`，同一作用域里还没轮到的第 0～i-1 个变量已经不在 `rt.scopes` 里了，真值看不到它们持有的强边。可是 `next/03 §3.1` 第 7 条要求这些变量“此时必须仍在根中”，`lower/` 那边也确实保留了它们的影子槽。
2. **语句临时值**：`jrt.ts:3399-3410` 的 `tend` 在 `dropValue` 之前就 `this.temps.pop()`，问题相同。
3. **覆写三步**：`jrt.ts:1995-2004` 的 `assign` 先把新值写进槽，旧值 `old` 只剩一个 JS 局部变量，然后才 `dropValue(old)`。如果 `old` 是带钩子的复合值，钩子运行时它的 `gc` 字段还没释放，仍然占着 rc 份额。
4. **正在析构的值本身**：`dropValue` 的 `rec` 分支（`jrt.ts:2806-2830`）先运行钩子、后释放字段。钩子运行期间，这个值里的 `gc` 字段仍持有 rc，但它所在的 cell 已经被弹出或替换。

**后果**：在这些窗口里，压力审计的步进守恒前置校验（FC-14，`o.rc === TrueTotalInDeg(o)`）会失配、抛 `assertion`；悬根判据 ② 也会把 `lower/` 正确保留着的影子槽判成 `UNREACHABLE_TARGET`。上面这 4 种都**不是** `lower/` 实现有缺陷，审计却会报错，所以第 ⑳ 格和 `M6` 无法区分“修对了”和“修错了”。

**为什么算同根因**：上轮 R2 指出“真值来源只列了落定位置，漏了途中值”，并要求“列全 `jrt` 一侧所有可能跨审计点的途中持有者”。v2 逐个窗口列了 5 类，却漏了析构途中这一类，而这恰恰是本切片最核心的测试场景。这是同一个缺口第二次出现：靠逐个列举窗口的写法，本身就不能保证列全。

**修法方向（供实施线或用户参考，不是本报告替代设计）**：
- 不再逐个列举，改为写**一条结构性不变式**：“任何持有 rc 份额的 `Value`，只要在审计点上仍然存活，就必须能从 `jrt` 自有登记处找到。”并说明 `jrt` 怎样从**单一入口**保证这一点。例如：`dropValue` 自己维护一个“析构中”栈，入口压入、各字段释放后弹出或标记；`exit` / `tend` 改成“逐个析构完再移出”，或者把弹出后尚未析构的部分登记进同一个栈；`assign` 的旧值同样经这个入口。这样 `exit`、`tend`、`dropCell`、`assign`、`take` 覆写等所有析构路径都会被覆盖，不再按调用点逐个打补丁。
- 写明部分析构值的计数口径：钩子运行期间字段仍计入；字段释放后要从真值里扣除，例如按 `jrtExtractTrueGcSlots` 能识别的移出标记来判断。
- 增加一条失败关闭防线：真值与 rc 失配时，诊断信息要能区分“真值登记不全”和“降级缺陷”，避免把真值侧的缺口误报成 `GC_AUDIT_*`。
- 在 §4.2.A 和 FC-14 写明这类窗口，并在矩阵第 ⑳ 格和 `M6` 里各加一个正例（先析构后摘根正确时必须为 0 报告），证明不会误报。

## 4. 修法性质判定

R1、R3～R6 的修订属根本解决（判据口径、守卫规则、搬迁清单、分类桶、抽象映射都改到了源头）。R2 的修法采用逐窗口列举，被 R7 证明不完备，属于**同根因复发**：按铁律 5，需要在卡里改写成结构性方案（见 §3 修法方向），并请用户确认后再继续。本单为纯文档，没有代码修复，`patch_census` 不适用。

## 5. 台账与提案

交接单未点名台账条目和提案；结论为退回返工，不追加状态。没有发现基线既有缺陷，不新增台账。

## 需留意事项（告知）

1. R7 涉及的 `jrt.ts` 析构路径（`exit` / `tend` / `assign` / `dropValue`）在 `S2.6-2b` 中要改的不只是“薄接线”：这几个函数的弹出与析构顺序（或新增的“析构中”登记）属于运行时语义层改动，会触及 `E18`、`E20`～`E24` 的全部执行路径。返工时请在拆单表里如实写明影响面。
2. 上轮已告知的 next/03 §6.4 与 runtime/04 §3.2 置 `DEAD` 时机的措辞差异仍留待 `S2.7` 核对，不重复展开。

## 流程摩擦

无（上轮已报的报告文件名不一致，本轮不重复上报）。
