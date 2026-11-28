# T-20261128-s2-4-1-gc-gate-static · 决策单 Q1：规范裁定 · 完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261128-s2-4-1-gc-gate-static
- 任务：T-20261128-s2-4-1-gc-gate-static · 完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261128-s2-4-1-gc-gate-static @ 8d3fa504

## 2. 完整背景与具体现象

S2.4-1 需落地 TreeOnly 禁止进入 gc 宿主的静态检查（E0335），但在核对规范与基线实现时发现它直接碰撞既有未决台账 D301：规范在 next/05 §5.3（L447-450）的括号表述侧重构造位（new handle T / new gc T），而 next/01 §4.1（L531）要求具体类型在定义处检查、泛型形参推迟到实例化后检查；编译器现行 handle 实现处于中间态（具体非泛型类型标注不报 E0335，构造位与泛型实例化后类型位均报 E0335）。交接单「需要停下来问」第 4 条明令此冲突不得自行择一，须请项目负责人先拍板 gc 宿主的检查粒度，再锁定第 0 步设计卡进入验收核对与实施。

## 3. 实测证据与影响面

1) docs/design/specs/next/05_handle_and_runtime_borrow.md §5.3（L447-450）列出 TreeOnly 禁入句柄载荷（new handle T 的 T）与 gc 对象类型（new gc T 的 T）；2) docs/design/specs/next/01_traits_and_generics.md §4.1（L531）规定定义处只检查具体类型、形参推迟到实例化后；3) docs/ledger/compiler.md 台账 D301（L1296，当前未决）记录 handle 在 compiler/src/verify/decl_check/check.ts:1536（new handle 构造位）与 compiler/src/verify/decl_check/post_inst.ts:219/275（handle_tree_only 与 new_expr_handle_tree_only）报 E0335，而具体非泛型类型标注（如结构体字段或函数参数写 handle(own) Cache / handle Cache）当前实测 0 诊断，既有语料 E0106-N63、E0227-N35..N37 依赖该行为；4) 基线对现有 gc 负例 E0335-N6.jn 及定向探针 new gc TreeOnly、new gc fn[own tree_only] 在 --allow-vnext 下实测均为 0 报错或错码，待按裁定落地。

## 4. 备选方案详细对比

- **（推荐）gc 与现行 handle 严格对齐，统一留待 D301 收口**（选项 A）：优点：gc 与 handle 保持同一套 E0335 口径（new gc / gc dyn 擦除 / new gc fn[own] 构造位在具体与泛型实例化后均报 E0335，且 post_inst.ts 泛型类型位加 gc_tree_only 报 E0335；具体非泛型类型标注位暂不拦），零域间分裂，风险最低且完全复用 post_inst 既有模板，后续 D301 一并收口。缺点：在 D301 结案前，具体非泛型类型标注写 gc Cache 若未构造仍会暂放行。
- **gc 全类型位与构造位一律报 E0335（handle 仍留 D301）**（选项 B）：优点：gc 自身一步满足 next/01 §4.1 定义处即检查的严格要求，不存在仅声明类型未构造的逃逸窗口。缺点：在 D301 结案前，gc 与 handle 两域在具体类型标注位行为不一致（gc 严、handle 松），且后续测试与文档需解释两域差异。
- **gc 仅拦截构造 / 擦除 / 捕获位，不查 post_inst 类型位**（选项 C）：优点：与 next/05 §5.3 括号字面（new gc T）严格贴合，不影响任何仅写类型签名的占位代码。缺点：与现行 handle 在 post_inst.ts 的 handle_tree_only 规则不一致，且泛型结构体仅声明类型实参为 TreeOnly 而不直接 new gc 时不会报 E0335。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261128-s2-4-1-gc-gate-static --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：gc 与现行 handle 严格对齐
- 拍板人：human，2026-11-28 15:48:13 +09:00
