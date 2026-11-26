# T-20261126-d267-d268-closure-prop-assert · 决策单 Q2：健全性红线 · 排查确认主控 fuzz 种子 775151000 报告的类型缺陷为基线既有测试框架假阳性（D253 遗漏 9 个含异茎纯

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-s2-3-3-arena-closeout
- 任务：T-20261126-d267-d268-closure-prop-assert · 排查确认主控 fuzz 种子 775151000 报告的类型缺陷为基线既有测试框架假阳性（D253 遗漏 9 个含异茎纯
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-d267-d268-closure-prop-assert @ 7cba99bb

## 2. 完整背景与具体现象

返工轮主控新种子 775151000 报出的 1 例“类型健全性缺陷”（种子 E0207/E0207-P24，变异「借用类型（borrow(mut)）」：`val h: borrow(mut) ext.Holder = ext.Holder { s: buf.as_str() }`，`jrt：borrow 位置收到 rec，不是 guard`）经实测排查，确认**不是编译器缺陷，也与本单 D267 / D268 零相关**，而是 **`compiler/tools/fuzz.ts` 基线既有测试框架假阳性（台账 D253 的遗漏分支）**。
具体机理：
1. 真实 `jenny check` 在基线 `origin/develop`（`dc451210`）与当前提交（`a8a8d26f`）上对该最小化程序均正常拒绝：带 `Tapestry.toml` + `ext.jni` 时报 4 条错误（`E0203_VIEW_STRUCT_ESCAPE`、`E0345_TYPE_MISMATCH` ×2、`E0515_TRAIT_BOUND_UNSATISFIED`），单文件无清单时报 `E0504_UNEXPORTED_MODULE`。
2. 假阳性出在 `compiler/tools/fuzz.ts:816-820` `withMain` 与 `:875` 种子过滤之间：`withMain` 删去 `Unit.src` 后，`corpus.ts:143` `checkerVerdict` 以 `pkg = null` 运行，只能把同茎 `.jni` 当配对蓝图，无法装载同包异茎兄弟蓝图 `ext.jni`，于是 `ext.Holder` 退化为未装载外部成员，`decl_check/compat.ts:114` 按 `external` 放行并返回 `accepted []`；但 `fuzz.ts:780` 仍把 `Unit.files` 里的 `case.jn` 与 `ext.jni` 全部交给 `jrt` 执行，`jrt` 看到真实 `struct Holder` 后报 `illtyped`。
3. 此前台账 `D253`（2026-11-24 `T-20261124-s2-3-1b-brandless-cleanup` Q2 拍板）在 `fuzz.ts:875` 仅过滤了多 `.jn` 同包目录种子（`u.files.filter(f => f.name.endsWith(".jn")).length > 1`，如 `E0207-P23`），漏掉了**仅有 1 个 `.jn` 但含异茎纯 `.jni` 兄弟模块**的 9 个同包目录种子（含 `E0207-P24`）。在 merge-base `dc451210` 导出副本上按同一 `withMain → checkerVerdict → load → runOne` 路径复现出完全相同的假阳性；原基线跑种子 775151000 未撞上仅因本单新增 12 条语料使种子池从 1957 增至 1969 引发 PRNG 索引偏移。
因修改 `compiler/tools/fuzz.ts` 属本单（D267 + D268）范围之外且会略微缩小 fuzz 种子池（1969 → 1960，与 D253 Q2 先例同性质），按返工规则停单请用户裁定处置方式。

## 3. 实测证据与影响面

1) 真实 CLI 核实（最小化程序 `val h: borrow(mut) ext.Holder = ext.Holder { s: buf.as_str() }`）：
   - 带 `E0207/E0207-P24` 原目录 `Tapestry.toml` + `ext.jni`：merge-base `dc451210` 与当前 `HEAD` 均退出码 1，报完全一致的 4 条错误（`E0203`、`E0345` ×2、`E0515`）；
   - 无清单单文件模式：merge-base `dc451210` 与当前 `HEAD` 均退出码 1，报 `E0504_UNEXPORTED_MODULE`；单文件 `jrt` 报 `unrunnable`（未知的结构体 `Holder`）。
2) 基线同路径 100% 复现：在 merge-base `dc451210` 导出副本上直接向 `corpus.ts:checkerVerdict` 与 `run.ts:load` 传入 `withMain` 剥离 `src` 后的 `[case.jn(mutated), ext.jni]`，实测输出与当前 `HEAD` 完全一致：`checkerVerdict: accepted [] | jrt: illtyped jrt：borrow 位置收到 rec，不是 guard @case.jn:7:5`。
3) 遗漏种子盘点（`compiler/tools/fuzz.ts:875` 只判 `.jn` 个数 > 1，漏掉的“1 个 `.jn` + 异茎纯 `.jni` 兄弟模块”同包目录共 9 个）：`E0114/E0114-N14`、`E0114/E0114-P5`、`E0207/E0207-N62`、`E0207/E0207-N63`、`E0207/E0207-P24`、`E0317/E0317-N19`、`E0317/E0317-N20`、`E0317/E0317-N21`、`E0317/E0317-P7`。
4) 先例对照：`docs/ledger/compiler_archive.md` 台账 `D253`（2026-11-24 `T-20261124-s2-3-1b-brandless-cleanup` Q2 选 A）记录了完全同源的 `E0207/E0207-P23` 假阳性与用户拍板口径。
5) 本单自身验收指标在 `a8a8d26f` 已全部达标：`regress --full` 41/41、`--catalog` 309/309、`E16x` 2122×5 差异 0、`patch_census` 0 增、`impact_scan` 预测外 0 处。

## 4. 备选方案详细对比

- **（推荐，沿用 D253 Q2 先例）随本单补全 fuzz.ts:875 过滤条件为按模块茎去重 > 1（筛掉这 9 个含异茎纯 .jni 兄弟模块的目录种子），登记新台账 D270 后重验种子 775151000 并进验收**（选项 A）：优点：1 行精准补全 D253 遗漏（`new Set(u.files.map(f => f.name.replace(/\.(jn|jni)$/, ""))).size > 1`），保留全部单模块 `.jni+.jn` 配对种子（如 E0317-P9），立即让主控 fuzz 种子 775151000 及后续批次不再撞上这 9 个假阳性种子；新登台账记录“内存多模块包装载”的长期改进方向。缺点：略微扩大本单触点至 `compiler/tools/fuzz.ts`，fuzz 种子池从 1969 微降至 1960（仅退出这 9 个本就无法在无包内存模式下正确检查的异茎多模块目录）。
- **确认为基线测试框架假阳性、与本单无关，不改 fuzz.ts，直接放行本单进入验收收尾（另开小单或台账跟踪 D253 遗漏）**（选项 B）：优点：严格守住本单只改 D267/D268 的边界，零额外改动即可完成 S2.3-3 前置小单验收合入。缺点：9 个异茎纯 `.jni` 兄弟目录仍留在 fuzz 种子池里，后续单（包括 S2.3-3）跑新随机种子时仍可能再次撞出同类假阳性而中断编排。
- **暂停本单（HOLD），先单独改造 corpus.ts / fuzz.ts 支持内存多模块包装载，彻底取消目录种子过滤**（选项 C）：优点：从根本上让 fuzz 支持多模块同包与依赖包变异，不再过滤目录种子。缺点：改动面涉及 `module/package.ts`、`backend/js/corpus.ts`、`tools/fuzz.ts` 架构级重构，会直接阻断 `B-20261126-s2-3-3-arena-closeout` 整批进度。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-d267-d268-closure-prop-assert --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：好的
- 拍板人：human，2026-11-26 11:47:53 +09:00
