# T-20261122-d233-readonly-view-write · 决策单 Q1：规范裁定 · 完成 D233 第 0 步触点扫描、设计卡与全仓影响预测，核实发现现行规范未唯一界定顶层切片视图的可写条件，按交接单停止

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-d233
- 任务：T-20261122-d233-readonly-view-write · 完成 D233 第 0 步触点扫描、设计卡与全仓影响预测，核实发现现行规范未唯一界定顶层切片视图的可写条件，按交接单停止
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261122-d233-readonly-view-write @ e19cd10e

## 2. 完整背景与具体现象

任务 T-20261122-d233-readonly-view-write 第 0 步核实“顶层视图绑定在来源可写时能否写”（交接单第 0 步第 4 条及“派发前用户裁定”补充项）。复合值（结构体、元组、定长数组、可空值）中的视图字段已由用户 2026-11-22 拍板 P-07 §3.3.6 S4 选项 (a) 一律按 core/02 §3.5 第 276 行视为只读，本决策仅针对不经结构体字段的顶层视图绑定（[]T 等）。现行规范 core/02 §3.5 位置表（第 273–285 行）仅有定长下标 a[i] 与容器下标 v[i]，缺少切片下标 s[i] 行；第 285 行仅写“不允许经只读视图或只读绑定形成可写位置”，未界定哪些顶层视图算可写视图。此外 library/builtin/scalars.jni（第 1004–1047 行）与 library/builtin/vec.jni（第 85–97 行）中 Slice<T> 未声明 index_mut_place，而 Array.as_slice、Vec.as_slice、Slice.slice 与 slice_range 全部采用只读接收者 self；next/07 §2 第 6 条（第 65 行）仅规定 new stack 返回切片走 var / mut 借用纪律。因此以下三类顶层视图写法在现行规范下无法唯一确定：① 从 var Vec / var [N]T 经只读 self 方法派生的 var w = v.as_slice() 写入元素或交出 mut / mut dyn；② 从 mut m: []T 经默认只读形参函数（如 id_slice(xs: []T) -> []T）回流后的视图写入或传 mut；③ 区间切片右值直接作 mut 实参（如 g(mut m[1..3])）。

## 3. 实测证据与影响面

1) 基线实测（提交 af23f26e，对照 origin/develop 36e1a33a）：ownership_checker.ts 中位置可写判定分散在 checkAssign（:1228-1240，仅查 b.mutable 与 guardAccess，且 placeCall 分支 :1155-1164 未查后置路径）与 placeMutable（:2721-2738，供 checkArg :2812、checkReceiver :3168、mut dyn :3325、mut 捕获 :3426 调用，仅下钻到根查 b.mutable 且查不到绑定返回 true）；均未检查 Binding.origin 与路径视图字段。2) 探针复现：docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_review_probes/ 中 q1、q5 报 E0106_READONLY_PARAM_MUTATION，q2、q3、q4 为 0 诊断；docs/design/archive/v0.2-acceptance-probes/2026-11-22_p07_d2_arena_probes/ 中 p15、p16、p17（只读形参 m: []Node）及 p15b、p16b、p17b（可写形参 mut m: []Node）均为 0 诊断。3) 全仓 4,185 个受追踪 .jn/.jni 文件实扫：library/std（16 文件）、benchmarks/seed_10（20 文件）、benchmarks/stage*（30 文件）与 library/archive（129 文件，其中 3 个含可解析段）均为 0 影响；compiler/tests/spec_corpus/ 中唯一敏感正例为 E0106/E0106-P3.jn（第 12–15 行对 var Vec 派生的 var s = v.as_slice() 做 val d: mut dyn Tm = s），及对照反例 E0106/E0106-N4.jn。4) 别名风险核查：Vec.as_slice(self) 只建立 FrozenByView 而非 MutBorrowed，且 ownership_checker.ts:2278 的 borrowRoots(e, "mut") 不收集视图实参的 Origin 根，故放行 as_slice() 写或 var m2 = m 写存在同源多视图交错写缺口（若选 A/B 需另案登记台账）。

## 4. 备选方案详细对比

- **（推荐）顶层视图按 Origin 根全可写判定（var 局部 / mut 或 own 形参 / new stack 均视为可写根）；复合值视图字段按已定 S4(a) 一律只读**（选项 A）：优点：与交接单建议口径一致，单一入口收口、不改 FlowImpl 模型，spec_corpus 0 变化（保住 E0106-P3.jn 与 E0106-N4.jn），仅 6 个 D233 只读根探针（q2/q3/q4/p15/p16/p17）转为报 E0106，p15b/p16b/p17b 保持通过，满足 S2.3 前提。缺点：保留 as_slice(self)、id_slice(m) 回流及 g(mut m[1..3]) 放行，且同源可写/只读视图别名交错写缺口需另案登记台账。
- **折中收紧：按 Origin 根全可写，但额外拒绝“经默认只读形参函数回流（id_slice）”与“区间切片右值直接作 mut 实参（g(mut m[1..3])）”**（选项 B）：优点：spec_corpus 仍为 0 变化（保住 E0106-P3.jn 与 var w = v.as_slice() / var m2 = m / var sub = m[1..3]），同时堵住只读形参回流洗白与区间右值直传；共 8 个探针（q2–q4、p15–p17、p16b、p17b）转拒，仅 p15b 保持通过。缺点：需在 FlowImpl / 来源令牌编码中区分只读流与可写流，改动略增；仍留 as_slice(self) 的同源别名缺口待另案登记。
- **最严只读派生：除直接 mut xs: []T 形参与直接接住 new stack 的 var 局部外，所有经 as_slice() / 转存 / 子切片 / 函数返回派生的视图一律只读（整绑定重绑仍允许）**（选项 C）：优点：语义极简，彻底消除 as_slice(self) 与转存制造的可写视图别名，与“只读 self 不产出写权限”直觉一致。缺点：会令现行正例 compiler/tests/spec_corpus/E0106/E0106-P3.jn 转拒、E0106-N4.jn 报错行号移位（需另案改写语料或改规格），q2–q4 及 p15–p17b 共 9 个探针全拒；且在引入 as_slice_mut() 前无法把 Vec/[N]T 切片传给 mut []T 原地修改函数。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-d233/decisions/T-20261122-d233-readonly-view-write_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-d233/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261122-d233-readonly-view-write --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-11-22 21:42:58 +09:00
