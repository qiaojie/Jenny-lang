# T-20261127-formal-a1-f1-oracle · 决策单 Q1：规范裁定 · 第 0 步设计卡结构基本合格：触点齐全，没有平行状态表，FC-1～FC-12 失败关闭清单完整，impact-predi

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261127-formal-a1-f1-oracle
- 任务：T-20261127-formal-a1-f1-oracle · 第 0 步设计卡结构基本合格：触点齐全，没有平行状态表，FC-1～FC-12 失败关闭清单完整，impact-predi
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261127-formal-a1-f1-oracle @ 1f494fac

## 2. 完整背景与具体现象

A1 第 0 步要对 Predicates.lean 与现行规范做三向分诊。交接单点名的重点项：对含视图字段的具名结构体 struct ViewS { s: str }（及元组 (i64, str)），源码写 arena ViewS / arena(mut) ViewS 应报哪个错误码。实施方结论是 E0327，理由是 next/04 §6.2、next/08 E0327、P-33 §9.3 都这么写，并按 MEMORY.md §2“专卷 > 总纲卷”把 next/00 §1.7.1 定性为一处措辞残留，同批改 Predicates.lean（F1-B5），设计卡“待裁定项”写的是“无”。验收线复查认为这是两卷规范之间的实质矛盾，按 AGENTS.md 铁律 1 须由用户裁定。设计卡其余部分（触点、FC-1～FC-12、零变化的 impact-predict、gaps 初始条目、15 槽对账表）结构合格，补充点已写进 step0_notes。

## 3. 实测证据与影响面

① next/00 §1.7.1 第 175 行矩阵 arena 行视图列：“仅 arena str 与 arena []T；其余 ❌ E0203”。第 186 行第 3 条（源码检查）：“内层为具体视图报 E0203，arena T / arena []T 具体非 ArenaStorable 报 E0327”，对 arena ViewS 两半句同时成立。② next/04 §6.2 表格“视图（str / []T）| ❌ E0327”；next/08 E0327 的条文含“…或视图”，E0203 的条文不含 arena。③ P-33 §9.3 规定 arena T 要求 Boxable + ArenaStorable，优先级第 3 条只写了 E0304 优先于 E0327，以及“具体 arena []str 报 E0327 不报 E0203”，没有写到具体结构体视图同时违反 Boxable 和 ArenaStorable 时报哪个码。第 4 条别名展开表规定 AP<str> 报 E0305（组合矩阵码），也就是视图代入时矩阵码优先。④ 验收线在导出副本上实测（check --allow-vnext）：arena ViewS、arena(mut) ViewS、arena (i64, str) 报 E0327；heap ViewS 报 E0203；AliasArena1<ViewS>、AliasArenaMut1<ViewS>、AliasArena1<(i64, str)> 报 E0305。可见编译器在源码阶段走“ArenaStorable”分支，在泛型别名阶段走“视图/矩阵”分支，两条路径对同一类型的归类不一致。Predicates.lean 现在把 arena ViewS 判为 E0203（第 785～794 行 cell 函数，第 2817 行 requiredF1 探针）。⑤ MEMORY.md 第 31 行同时写着“专卷 > 总纲卷”和“规范之间矛盾登记后请用户裁定”，next/00 也不是总纲卷（总纲卷指 core/00）。

## 4. 备选方案详细对比

- **定为 E0327（推荐）：源码具体 arena ViewS / arena(mut) ViewS / arena (i64, str) 报 E0327；泛型别名代入（AliasArena1<ViewS>）保持编译器现状 E0305。Predicates.lean 按 F1-B5 修正，新登记一条 G-xx，把 next/00 §1.7.1 第 175 行与第 186 行的措辞留给后续规范同步单修订，带 step0_notes 进入编码。**（选项 A）：优点：与 arena 专卷 next/04 §6.2、诊断真值源 next/08 以及已独立验收的 S2.3-1a 编译器行为一致，零编译器改动，不影响排期。缺点：next/00 §1.7.1 在规范同步单修订前仍有两处文字与之冲突；源码报 E0327、别名代入报 E0305 的不对称会被向量冻结下来，需要在 G-xx 里一并写清。
- **定为 E0203：以 next/00 §1.7.1 为准，具体视图内层一律报 E0203（与别名代入时矩阵码优先的口径一致）。Predicates.lean 保留现状，编译器差异新登记 D 条目，在 formal_diff.gaps.json 记为 compiler_lags，并修订 next/04 §6.2 与 next/08 E0327 的“视图”措辞。**（选项 B）：优点：源码阶段与别名代入阶段的归类口径统一（都走视图/矩阵码）。缺点：要改专卷与诊断登记表，推翻 S2.3-1a 已验收的编译器行为，多出一个编译器修复单；本单范围扩到规范文字修改（须另走规范变更流程）。
- **暂缓这几格：本单按 A 推进其余全部内容，但 arena 套复合视图的格（arena ViewS、arena(mut) ViewS、arena (i64, str)、AliasArena1<ViewS> 等）不写入 f1_predicates.json，等用户另行裁定。先登记 G-xx（待裁定）。**（选项 C）：优点：不在未裁定的语义上冻结预言机。缺点：E42 少覆盖交接单点名的重点格，留一个已知漏覆盖；裁定后还要补跑一轮向量导出。
- **暂停本单，等规范统一修订后再开。**（选项 D）：优点：规范先收口，预言机一次到位。缺点：会推迟 A1/E42 和后续 A2、S2.4 形式化先行的排期。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261127-formal-a1-f1-oracle/decisions/T-20261127-formal-a1-f1-oracle_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261127-formal-a1-f1-oracle/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261127-formal-a1-f1-oracle --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：（无）
- 拍板人：human，2026-11-28 01:11:39 +09:00
