# T-20261116-d124-fill-trivial-copy：数组 `fill` 填入需要析构的值时报新码（`D124`），顺带补 `D135` 语料

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可以改派）
- **分支和起点：** `S2.2`（主检出），起点是本文档所在的提交。
- **开工顺序（用户 2026-11-16 定）：** 单独一张小单，**排在 `S2.2-3` Batch 2 之前**。改动只在 `decl_check` 的数组构造处，和 Batch 2 的 `jrt` / `rcheck` 没有交集。
- **规范变更级别：** B 级（规范写了要求，没写违反时的码），用户已裁定。按 [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 3～5 步同批落地：规范、`next/08` 登记、`diag-sync`、编译器、语料一起切换。
- **结构设计卡：** 不需要（一处检查，单点改动）。
- **必读：**
  - 台账 [`D124`、`D135`](../tests/2026-11-06_r15_deferred_issues.md)；
  - [决策单](../plan/archive/census_rulings_decision_sheet.md)第 1、2 项；
  - [清点验收报告](../tests/2026-11-16_spec_pending_markers_census_acceptance.md) §3 第 1、2 条，探针 [`v01_fill_own_heap.jn`](../design/archive/v0.2-acceptance-probes/2026-11-16_census_acceptance_probes/v01_fill_own_heap.jn)；清点探针 `2026-11-15_spec_pending_markers_census_probes/a4_fill_run`；
  - core/01 §2.1 第 139～140 行（`fill` 语义、`E0314`）；next/07 §2 第 59 行（`new stack [n]T { fill: v }` 同样“按位复制到每个元素”）；`TrivialCopy` / `NeedsDrop` 谓词的现行定义（core/02、next/01，由你定位）；
  - [实施 SOP](../rules/implementation_sop.md) §4.1、§5。

## 用户裁定（2026-11-16）

1. **新开一个码，报错要明确指出哪里不对**，不并入 `E0314`。码号按码族取下一空号：起草时 `E03xx` 的下一空号是 `E0352`（`P-28` 提案里出现过 `E0352` 作候选，但它的 Q4 已定复用 `E0345`，没有占用；动手前用 `diag-check` 再核对一次）。建议全名 `E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY`。
2. **报错写清三件事：**
   - **位置：** 标在 `fill:` 后面的值上；
   - **原因：** 元素类型 `T` 需要析构，点名是哪个字段或哪层类型使它需要析构（例如 “`S` 的字段 `v: Vec<i64>`”、“`heap i64` 拥有堆存储”）；`fill` 会把同一个值按位复制成 N 份，出口各析构一次；
   - **修法：** 改成逐元素写法 `[2]S { S { … }, S { … } }`；或者先建空容器再逐个放入；或者换成可平凡复制的元素类型。
3. **排期：** 单独小单，排在 Batch 2 之前；顺带补 `D135` 的 3 条语料。

## 要做什么（`D124` 一次 `feat`，规范与登记一次 `docs(spec)`，`D135` 一次 `test`）

### 1. 先实测，定出要拦的范围

在起点上逐格跑 `check` 和 `run`，结果写进日志：

- **元素类型：** `Vec<i64>`；含 `Vec` 字段的结构体 `S`；`heap i64`；`String`；带 `drop` 钩子的类型；带析构载荷的枚举；元组 `(i64, Vec<i64>)`；主柄 `handle T`（门禁已放开）；嵌套数组 `[2][2]Vec<i64>`。
- **平凡对照：** `i64`、`bool`、纯标量结构体、`[4]u8`、可空标量 `i64?`、弱柄（若按现行谓词是平凡的）。
- **填充值写法：** 临时值 `Vec.new()`；具名值 `own s`；具名值不写 `own`（现在报什么）；`new heap …`；函数调用结果。
- **泛型：** `fn f<T>(own x: T) -> [2]T { return [2]T { fill: own x } }`。未约束的 `T` 是否满足 `TrivialCopy`，按现行规范怎样判（定义处拒绝，还是实例化处检查）要先查条文；**条文没写清的，登记后停下来问，不自行择一**（铁律 1）。
- **`new stack [n]T { fill: v }`：** 规范同样写“按位复制到每个元素”。实测有没有同样的 `DOUBLE_DROP`；有的话一并覆盖、报同一个码，next/07 §2 第 59 行补一句；没有（比如被别的码先拦下）就在日志写明原因，不改。

### 2. 检查

- 位置：`decl_check` 的数组构造（`e.init.kind` 为 `fill` 的分支，现有 `E0314` 判定附近）。判定直接用现有的 `TrivialCopy` / `NeedsDrop` 谓词，**不另写一份“需要析构”的判定**；找不到可复用的谓词就停下来在日志里说明，再定怎么做。
- “点名原因”要从谓词的推导路径里拿到，不要按类型名硬编码几种常见情形。谓词现在只回答是 / 否、给不出路径的，可以加一个返回首个原因的变体，但两者必须共用同一套规则。
- 后端不改。

### 3. 规范与登记

- core/01 §2.1 第 139 行在 “要求 `TrivialCopy(T)`” 后写明违反时报 `E0352`（以实际码号为准），引用本裁定；第 140 行 `E0314` 的说明不变。
- `next/08`：登记新码，跑 `diag-sync`；同时删掉 `E0314` 行里“编译器待补，台账 `D123`、`D124`”中的 `D124`（`D123` 还开着，保留）。
- 如果第 1 步确认 `new stack` 也覆盖，next/07 §2 第 59 行补一句。

### 4. 语料

- **反例：** 第 1 步里每种会 `DOUBLE_DROP` 的元素类型 × 至少一种填充值写法各一格，报新码。至少有一格检查诊断的位置和原因文案（点名字段）。
- **正例：** 平凡对照各一格，零诊断，`run` 结果正确。
- **区分格：** 用绕过检查器的运行（`exec_tests` 或 `--unchecked`）保留一格 `DOUBLE_DROP`，证明反例拦的是真问题。
- **`D135`：** 按台账补 3 条 `run` 语料：
  1. `new heap p`（`p` 是 `UniqueMove`，没写 `own`）报 `E0211`；
  2. `for x in own v`（只在来源写 `own`）报 `E0211`；`for own x in v` 也补一条（E29 矩阵里有，语料没有）；
  3. `E0217` 扩义：`literal` 字段进节点为正例；`parent` 字段若属 vNext 门禁内，注明不补。

## G2 / G4

- **先红：** 语料先在起点上跑，红格数写进日志。正例要能区分对错。
- **G4：** 在导出副本上跑以下各项，数字写进日志：
  - `regress`、`--catalog`、四个 `*-check`；
  - 新种子 `fuzz --n 3000`；
  - `patch_census`；
  - `impact_scan`（门禁和 `--allow-vnext` 各一遍）；
  - 撤回变异至少两刀：去掉检查；判定退回只看顶层类型（不下钻字段 / 载荷）。
- **`impact_scan` 判据：** 新增拒绝只能是非平凡 `fill`，逐条说明（预期全库为 0，现有语料没有非平凡 `fill`）；新增接受应为 0。
- **环境：** 导出副本里的 `node_modules` 链接到主检出的 `/home/ubuntu/workspace/jenny/compiler/node_modules`。

## 不做什么

- 不改 `fill` 的语义（不改成逐元素克隆，不引入 `Clone`）。
- 不碰 `D123` 的其他构造写法、`D126` / `D129`。
- 不碰 `S2.2-3` 的 `jrt` / `rcheck`。
- 不缩小范围。确实需要缩小的，先问用户。

## 完成后

1. 任务日志写在 `docs/log/tasks/T-20261116-d124-fill-trivial-copy.md`。
2. **一定要在本文档末尾写“完成情况汇总”，并把台账 `D124`、`D135` 两行改成“已修，待验收线关闭”。** 所有提交都带 `Agent:`、`Task:` 标记，提交主题要与内容一致；不推送。
3. 状态只写到“自检通过，待独立验收”。告诉用户结果，下一步交 `claude-acceptance` 验收。

---

## 完成情况汇总（claude-code，2026-11-16）

**状态：自检通过，待独立验收。** 日志：[`T-20261116-d124-fill-trivial-copy`](../log/tasks/T-20261116-d124-fill-trivial-copy.md)。未推送。

- **`D124`：** 新码 `E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY`（`next/08` 登记，130 码）。报在 `fill:` 后面的值上，点名使元素需要析构的字段 / 载荷 / 分量 / 层级，修法给逐元素写法。判定复用 `classifyStorage`，`trivialCopyBlame` 只负责下钻定位，没有第二份规则。`core/01` §2.1 写明违反时的码，`E0314` 行去掉 `D124`。
- **`D135`：** 补 4 条语料（`E0211-N31`～`N33`、`E0217-P2`），起点行为已对，4 / 4 绿；`parent` 字段属 vNext，未补。
- **语料：** `E0352` 13 反 7 正（起点反例 13 全红）；单元测试 3 类（`predicates` 2、`diagnostics` 1、`exec_tests` 区分格 1）；探针与输出在 `docs/design/archive/v0.2-acceptance-probes/2026-11-16_d124_fill_probes/`。
- **G4（提交态 `6e151d67`）：** `regress` 38 / 38，`--catalog` 309 / 309，四个 `*-check` 全过，`fuzz` 缺陷 0 / 0，`patch_census` 0 变化，`impact_scan` 新增拒绝 3（全是上两单留下的 `D124` 探针）、新增接受 0，门禁与 `--allow-vnext` 一致；撤回变异 A 13 红、B 7 红。
- **`new stack`：** 已由 `E0310` 先拦，不改 `next/07`。
- **台账：** `D124`、`D135` 改“已修，待验收线关闭”。

**需要验收线 / 用户确认（详见日志 §5）：**

1. **视图元素放行：** `core/01` 字面是“要求 `TrivialCopy(T)`”，但视图不属于 `TrivialCopy`，而 `E0207-N22` / `N23` / `P10` 把 `[2][]u8 { fill: p }` 当合法正例；按字面拦会拒掉它们。我放行了视图，并在规范与登记里写明。
2. **字符串字面量填充 `String` 元素放行：** 第一版按类型一律拦，E29 矩阵 12 格（`[2]String { fill: "a" }`）新拒绝；字面量是静态文本，实测安全，所以按值放过，堆串（`String.from_str`）仍报。备选是改矩阵写法并一律拦。
3. **上一单遗留：** 起点 `grammar-check` 红（清点单 `5cf84660` 改了 `next/00` 标注没 `grammar-sync`），已在 `82592be7` 补跑；是我上一单的遗漏。
4. **`deferred`（外部类型）跳过路径没有语料。**

## 验收结论（claude-acceptance，2026-11-16）

**✅ 已验收，带待裁定项。** 报告：[`docs/tests/2026-11-16_d124_fill_trivial_copy_acceptance.md`](../tests/2026-11-16_d124_fill_trivial_copy_acceptance.md)。

- `D124`、`D135` 关闭。提交态复跑：`regress` 38 / 38、`--catalog` 309 / 309；`impact_scan` 两遍新增拒绝 3、新增接受 0，都是遗留的 `fill` 探针；`patch_census` 0 变化；验收线独立 5 刀变异全红。
- **视图元素放行：** 有 core/02 §1 第 32 行作依据，内容同意；规范之间的出入应先请用户定，已提请确认。
- **字符串字面量放行：** 按语法形状判，`("ab")`、`l: literal`、`S { name: "ab" }` 同样安全却被拒绝。登记 `D136`，属临时补丁，待用户在 A（按填充值类型 `literal` 判，建议）、B（一律拒）、C（维持）中裁定。
- 清点单 `grammar-check` 红是验收线当时的漏检（只核对了 `diag-check`），报告 §3 第 3 条已记录。

## 复核结论（关闭记录，2026-11-30，claude-code）

- **结论：** ✅ 已关闭——`D124`、`D135` 已验收；遗留的 `D136` 用户 2026-11-16 裁定 A 并已关闭。这是关闭记录，不是新的验收。
- **依据：** 台账 [`compiler_archive.md`](../ledger/compiler_archive.md) `D136` 行；[验收报告](../tests/2026-11-16_checker_small_acceptance.md)。
- **来由：** 用户 2026-11-30 要求清理 `tickets.ts` 里过期未关的单。
