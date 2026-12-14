# T-20261117-p28-explicit-deref：P-28 显式顶层解引用 `*expr` 落地（D100、D168）——任务日志

- **执行：** `claude-code`。分支 `fix-1118`（用户 2026-11-18 指定“在 fix-118 分支上做”，仓库里只有 `fix-1118`，按笔误处理），起点 `4f6be34c`（P-27 的 docs 提交）。三单按用户给的顺序串行，本单第三。
- **交接单：** [`T-20261117-p28-explicit-deref`](../../handoff/T-20261117-p28-explicit-deref.md)；**提案：** [P-28](../../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) `v2` + 附录 C（`Q1`～`Q7`、`R1`～`R3` 共 10 项拍板）。
- **提交：** `3b56db92`（规范、解析、检查器、所有权、生成与运行时、语料、测试）、`bad33249`（窄化锁语料 `E0202-N66` / `N67` 与 `jrt` 级测试）；台账、回测清单、提案状态、日志与汇总在其后的 docs 提交。
- **状态：** 自检通过，待独立验收。台账 `D100`、`D168` 已改为“已修，待验收线关闭”；落地时同类扫描新登记 `D203`（已修）、`D204`（Minor，开放）。
- **修法性质：** 根本。`*expr` 在语法树里只有一个前缀节点 / 一个 `LValue` 路径段；类型规则只有一个判定 `derefOf`（`heap` / `heap fn` / `borrow` / `borrow(mut)` 取内层，其余一律 `E0345` 附定制提示）；借用 IR 里 `deref` 与 `unwrap` 同为透明节点，所有“看穿壳”的位置（`isPlaceExpr`、`rootPath`、`originOf`、`placeMutable` 等）沿用 `unwrap` 已有的分支，没有新增并行路径；运行时只加 `derefPlace` / `takeDeref` 两个入口。

## 1. 清点（改前）

- 触点按提案 §6 逐项对过。起点基线上语料 52 条新用例红 47 条，另 5 条是回归守卫（起点就绿：`E0216-N37` 等已有拒绝）。
- 同类扫描：`*` 在表达式位置已有二元乘法，前缀只在 `unaryNud` 加一行；`drop *e` 不属本单语义，在 `core_stmt` 报 `E0105`。
- 附录 C 的 10 项裁定落地口径：`Q1`～`Q5` = A（统一前缀 `*`、`E0216` 保留、写权限要可变根等），`Q6` / `Q7` = B（`D97`～`D99` 由先行修复单处理；切换在独立切片内原子完成，本单即该切片）；`R1`：丢弃型纯 `*e` 语句报 `W0305_UNUSED_VALUE`；`R2`：`heap` / `borrow` 壳里的内层变体模式必须写 `*`；`R3`：`heap fn` 只读借出。

## 2. 做了什么

1. **规范与登记：** `next/00` 附录 A（`UnaryExpr` 增 `*`、`LValue` 递归前缀 `*`）、§1.4 前缀 `*` 说明、§1.5 第 2 级加 `*`、§3.2 `W0305` 文本；`next/08` 登记 `W0305_UNUSED_VALUE`、改 `E0216` 文案 / 修复建议（写 `*p` / `mut *p` / `own *p`）；`next/01` §1.2 加指针 `==` 总则（比较内容写 `*a == *b`，`D168`）；`core/02` 新 §2.3.1、§3.1 第 7 条、§3.5 位置构成表；`core/03` §2、`core/05`（`heap` 行、`handle` 行）、`next/05` §4.1、`surface/01` 同批；`grammar-sync` / `diag-sync` 生成 `registry.gen.ts`、语法规范、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`。
2. **解析与打印：** `unaryNud("*")`；`rd_parser.ts exprToLValue` 接括号与前缀 `*`（在路径前插入 `deref` 段）；`ast_printer.ts printLValue` 带前缀标记、后缀段前自动加括号（`(*p).f` 与 `*p.next` 区分）。
3. **类型：** `decl_check.ts derefOf` 一处判定，接进 `synth`、`checkRules`、`lvalueType`、赋值语句的路径段循环；`PlaceCall` 之后的 `*` 不再改类型（`*h.get_mut()? = v`）；`checkPatternShape` 加 `R2`（深度 0、`heap` 报 `E0216`、`borrow` 报 `E0345`、内层不是 `dyn`），`checkExhaustive` 同口径跳过；guard 的 `==` / `<` 报 `E0339` 并提示 `*g == *h`，`+` 提示 `*a + *b`；`warnDiscardedDeref` 接在表达式语句、块尾丢弃值、匹配臂表达式三处。
4. **所有权与借用：** IR 增 `deref` 节点与赋值语句的 `deref` 标记；`ownership_checker.ts` 里 `deref` 与 `unwrap` 同处透明；`checkAssign` 用 `st.deref` 区分“写穿”与“重绑定”；`own *p` 走 `ownPlace`——guard 上报 `E0211`，`heap fn` 绑定 / 赋值报 `E0205`；`copyPlace` 报文显示 `*p` 并给提示。
5. **运行时与生成：** `jrt.ts` 增 `derefPlace`（盒 → `boxLoc`、guard → `v.at`）与 `takeDeref`（平凡内层按值拷出，否则 `unbox(take(p))` 释放盒壳）；`gen.ts` 的 `lvalueSeg` / `lvaluePath` / 一般表达式的 `*` / `own *p` 各接一处。写 `*p = rhs` 严格先写后析构。
6. **顺手修的一处（`D203`）：** 成对同构探针 `(*p).f` 与 `p.f` 暴露起点就有的误拒——`heap` 局部上 `p.x = v` 报 `E0348`（`lvalueType` 只对 `borrow` 宿主剥壳）。同一函数一并对 `heap` 宿主剥壳，不另起补丁。
7. **语料 54 条：** `E0216-P4`～`P21`、`E0216-N37`～`N39`、`E0345-N304`～`N310`、`E0106-N28`～`N33`、`E0211-N49`～`N52`、`E0201-N51`、`E0202-N64`～`N67`、`E0207-N31`～`N33`、`E0214-N6`、`E0205-N6`、`E0339-N158`、`E0105-N6` / `N7`、`W0305-N1` / `N2` / `P1`。
8. **单元测试：** `tests/diagnostics`（133 码、使用名 100）；`tests/parser`（`*` 各形往返、覆盖片段）；`tests/runtime/exec_tests` 3 项（先写后析构、`own *p` 拆盒、guard 覆写）；`tests/runtime/jrt_tests` 1 项（`derefPlace` 先写后析构 + `takeDeref` 拆盒）；`tests/sema/syntax_tests` 的成对同构（`(*p).f` ≡ `p.f`、`mut *p` ≡ `mut p` 等）。

## 3. 先红

起点 `4f6be34c` 上 52 条新语料里 **47 条红**；`bad33249` 补的 `E0202-N66` / `N67`、jrt 级测试在实现完成后加，并经刀 1 / 2 验证会红。

## 4. 门禁（提交态 `bad33249` + docs 修改后复测）

- `regress --full` **39 / 39**（含 `E16x` 交叉校验 1674 条 × 5 遍差异 0）：`E8` 32；`E11` 19 项（133 码）；`E16` **1674 条**（run 1618 / 1618、gap 52、known 4，覆盖 125 / 125 码）；`E18` 84；`E20` 79；`E23` 差分干净 365、未验证 126、健全性缺陷 **0 / 0**；`E24` 缺陷 0 / 0；`E28` 3229 格；`E34` 能力缺口 0（1758 个单元，接受 491）；`E35` 63；`E36` 冲突 0；`E37` 15 项一致；`E39` 71 格不符 0。`--catalog` 出处 309 个 ID、清单 309 个 ID，一致。
- 四项 `*-check`：`grammar-check` 零漂移；`diag-check` 133 码 / 20 别名 / 23 panic 名一致；`attr-check` 11 个属性；`builtin-check` 352 方法。
- `impact_scan`（起点 `4f6be34c` 对提交态，3370 个可比文件，门禁与 `--allow-vnext` 各一遍）：**新增拒绝 0、新增接受 2、其他诊断变化 2**；`library/`、`benchmarks/`、既有语料**零变化**。
  - **新增接受 2：** `docs/design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/cases/07b…jn`、`2026-11-14_s2_2_2_batch2_probes/pc_paren.jn`——都是 P-28 原型探针，起点写了 `(*p).f` / `*p` 报 `E0105`，现在按规范接受。
  - **其他变化 2：** 探针 `05b` / `06b` 不再重复报 `E0348`（`D203` 的修复，主错误 `E0106` 不变）。
- `patch_census`（对 `4f6be34c`）：S / F / T / W / K / G 不变；R 列 +4（`decl_check` +3、`ownership_checker` +1）。**这 4 处是注释里写的附录 C 裁定编号 `R1` / `R2` / `R3`，被统计正则 `\bR[0-9]+\b` 当成“修复轮次”**，不是补丁轮次；没有改注释措辞去迎合正则，如验收线认为口径不妥请裁定。
- 两个没用过的种子 `fuzz --n 3000`：`--seed 20262101` 接受 398（干净 294、未验证 104）、`--seed 20262102` 接受 399（干净 292、未验证 107），健全性缺陷都是 0（内存）/ 0（类型）。
- `docs_links.ts`：见 §6。

## 5. 中途发现并修的偏差（均已在提交内闭环）

- `W0305` 起初不触发：函数尾部的 `if` 不是表达式语句而是块尾；改为在块尾丢弃值（`tailExpected === null`）与匹配臂表达式两处也调用 `warnDiscardedDeref`。
- `E0319-N13` 回归：`R2` 不能一刀切——`heap dyn Show` 上的变体模式是向下转型，不是整值位置投影；`R2` 与 `checkExhaustive` 的跳过都限定内层不是 `TypeDyn`。
- `own *g`（guard）起初被放行：在 `ownPlace` 补 `E0211`（guard 内容不是可搬走的所有权）。
- `*h.get_mut()? = v`：`PlaceCall` 返回类型已是内层，再 `derefOf` 会双重脱壳；在路径段循环里用 `prevPlaceCall` / `afterPlaceCall` 跳过。
- `jrt` 级测试先按“记录创建后再 `defineType`”写，`seen === null`；调整顺序后通过。

## 6. 撤回变异（提交态导出副本，每刀改一处；基线与恢复后无红格）

| 刀 | 改动 | 变红 |
| :-- | :-- | :-- |
| 1 先写后析构 | `derefPlace` 路径改为先析构后写 | `jrt_tests` |
| 2 拆盒 | `takeDeref` 不释放盒壳 | `jrt_tests` |
| 3 可变根 | `placeMutable` 对 `deref` 恒真 | `E0106-N30`、`E0106-N31` |
| 4 `R2` | 关闭内层变体模式必须写 `*` | `E0216-N38`、`E0216-N39`、`E0345-N309` |
| 5 `W0305` | 不发警告 | `W0305-N1`、`W0305-N2` |
| 6 `handle` | `derefOf` 放行 `handle` | `E0345-N307` |
| 7 `own *g` | `ownPlace` 放行 guard | `E0211-N50` |
| 8 移出标记 | `own *p` 拆盒后不标 `Moved` | `E0201-N51` |
| 9 guard `==` | 放行 guard 比较 | `E0339-N158` |
| 10 `heap fn` 绑定 | `consumeInit` 放行 | `E0205-N6` |

窄化探针（只读验证，不入刀）：`if p != null` 内 `*p = v` / `mut *p` 报 `E0202`，与提案 §3.2.1 窄化行一致，已作 `E0202-N66` / `N67` 入库；`mut` 形参上 `own *p` 报 `E0211`。

## 7. 偏差与取舍（请验收线判断）

1. **`R2` 限定非 `dyn` 内层**（§5）：提案附录 C 写“内层变体模式统一显式写 `*`”，没单独讲 `heap dyn`；`dyn` 向下转型沿用现行规则，不要求 `*`。
2. **`*own p` → `E0211`**：提案没有明写；`own` 修饰的是被移交的值，对其再取 `*` 属“局部借用引用”，复用 `E0211`。
3. **`heap fn` 绑定 / 赋值 `*p` → `E0205`**（`R3` 只读借出的另一面）：栈闭包不能被搬进 `val` / `var`。
4. **`lvalueType` 对 `heap` 宿主剥壳（`D203`）**：起点就有的误拒，不属于提案范围，但成对同构测试（提案 §4 的 “`(*p).f` 与 `p.f` 同义”）直接依赖，所以并入。
5. **`patch_census` R 列 +4**：见 §4，是命名撞车，不是补丁轮次。
6. **`impact_scan` 新增接受 2**：两处都是 P-28 的原型探针（起点 `E0105`），新增接受是本单要的；`library/`、`benchmarks/`、既有语料零变化。
7. **没做**：`D97`～`D99`（`Q6 = B`，已由 `T-20261113-heap-box-soundness` 先行修复，本单只检查未回退）；`arena` / `gc` / `raw` 三类内存域（提案 §3.6 方向约定，不在本轮范围）。
8. **验收线补记（D172 验收报告 §2、§4）已落实：** guard 作用户算符右操作数 `p + g` 现在报 `E0345`（“算符右操作数：`borrow Pt` 不能进入 `Pt` 位置”），正确写法 `p + *g`、`*g + *g` 零诊断，反例入库 `E0345-N310`；guard 作左操作数时 `E0339` 提示 `*a + *b`（没有在 `T11` 里加按形状的特判）；左操作数是 guard 时仍叠报一条 `E0345`，登记为 `D204`（Minor）。`impact_scan` 里这一项落在语料而不是既有文件，所以“新增拒绝”仍是 0。
9. **能力缺口登记：** `E34` 为 0；但 guard `own` 绑定在 `borrow-bind` / `borrow-classify` 上有未登记的 capability 差异——没有被接受单元命中，所以门禁不红，没有登记（如验收线要求，请单列条目）。

## 8. 台账

- `D100`、`D168`：已修，待验收线关闭。
- 新登记：`D203`（`heap` 局部 `p.x = v` 误报 `E0348`，已修，待验收线关闭）、`D204`（左操作数是 guard 的用户算符叠报 `E0345` + `E0339`，Minor，开放，未派单）。
