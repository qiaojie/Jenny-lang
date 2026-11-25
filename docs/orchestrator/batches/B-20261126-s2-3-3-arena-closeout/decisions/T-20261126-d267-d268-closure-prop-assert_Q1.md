# T-20261126-d267-d268-closure-prop-assert · 决策单 Q1：范围变更 · D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-s2-3-3-arena-closeout
- 任务：T-20261126-d267-d268-closure-prop-assert · D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261126-d267-d268-closure-prop-assert @ c687ee4c

## 2. 完整背景与具体现象

交接单 §2 第 2 条要求将“测试区内建 assert”的单一判定收紧为“只有在测试区（BlueprintTestBlock / BlueprintAssert）、且名字没有决议到任何用户声明时才是内建”，但同时要求完成标准 #4（全量 regress.ts 全绿）与 #5（impact_scan 新增拒绝 0）。实测发现仓库现行测试基础设施在普通 .jn 函数体内广泛依赖无声明的 assert(c) 作为驱动内建（resolver.ts 的 VALUE_BUILTINS 放行、call_sig.ts 显式注释为“测试区/驱动内建”、gen.ts 发射 rt.assertTrue）：若按字面实现“只有在测试区”约束，会导致 267 个 spec_corpus 的 .jn 语料、5 个 sema/fixtures 的 .jn 文件、4 套 TS 执行测试中的 196 处调用以及 arena_elide_diff.ts 中 2 处调用全部破坏（gen.ts 退回 rt.extern 致 regress 大面积红，resolver.ts 若同步收紧则 impact_scan 新增 272 个 E0347 拒绝）。为遵守铁律 8（不悄悄缩小方案）与编排停单规则，需请用户拍板本单对“.jn 中未声明 assert 的驱动内建兼容口径”如何处置。另外，D267 已完成根因定位与 20 格正交扫描（唯一根因在 decl_check/check.ts 的 ClosureExpr 分支向 blockLits 误传 e.ret?.type 而非 null，9 格崩溃同源，1 行根本修复即可）；D268 还发现 resolve/stamp_package.ts 的 stampInputs 仅在双方 module 均非 null 时配对，导致无 module 头的 jenny_test 段在 jenny run 路径拿不到同文件 jenny_decl / 配对 .jn 的 pub fn assert 身份键，该处随 D268 一并可修、不构成阻断。

## 3. 实测证据与影响面

1) 规范核查：全仓检索 docs/design/specs/{core,surface,next}/，仅 surface/02_modules_and_blueprint.md §2“测试区补充规则”定义 assert(c) 为测试区内建（“jenny_decl 区与 .jn 中没有这个名字”），规范别处无相反写法。
2) .jn 无声明裸 assert(c) 实测盘点（脚本排除注释行与含 fn assert 定义的文件）：
   - compiler/tests/spec_corpus/ 下 267 个 .jn 文件（多为 mode: run 正例，如 E0203-P10.jn、E0340-P4.jn、E0347-P12.jn 等）在普通 fn 函数体内调用裸 assert(...)；
   - compiler/tests/sema/fixtures/ 下 5 个 .jn 文件（d56_multimod、d56_spec_impl、d66_dep_assoc、d66_pkg_assoc、d96_dep_optchain 的 case.jn）调用裸 assert(...)；
   - 4 套 TS 测试套件的 .jn 内联源码含 196 处裸 assert( 调用：compiler/tests/builtins/run_tests.ts（56 处）、compiler/tests/mem_and_traits/run_tests.ts（46 处）、compiler/tests/runtime/exec_tests.ts（55 处）、compiler/tests/sema/pkg_identity_tests.ts（39 处）；
   - compiler/tools/arena_elide_diff.ts（E41）内联 .jn 用例含 2 处裸 assert( 调用；
   - benchmarks/ 下 .jn 文件为 0 处（基准中的 assert 全部位于 .jni 的 jenny_test 围栏）。
3) 编译器现状核查：
   - compiler/src/resolve/resolver.ts 的 VALUE_BUILTINS 全局放行 "assert" 且不进 prelude/moduleScope，因此用户声明 fn assert 不报 E0317，且 stampIdent 会为决议到用户函数/导入成员的 IdentExpr 写入 declKey（未声明的裸 assert 保持 declKey === undefined）；
   - compiler/src/verify/decl_check/call_sig.ts（sigOf）与 check.ts 在用户声明缺失时回退到“测试区/驱动内建 assert(c): (bool) -> void”（另发现局部非函数绑定如 val assert: i64 与未装载外部成员导入在 sigOf 中也需以同一谓词拦截）；
   - compiler/src/backend/js/gen.ts 与 arena_elide.ts（PURE_FREE_FNS）仅检查非局部且名字为 "assert"，无视 declKey 导致用户 fn assert 被劫持；
   - compiler/src/resolve/stamp_package.ts（stampInputs）按 f.module !== null && g.module !== null 配对，致使无 module 头的 .jni jenny_test 段在 load/run 路径未与同文件 jenny_decl / 配对 .jn 联动写 declKey。
4) D267 顺带核实（无歧义）：基线 HEAD（712b77a5）20 格正交扫描实测 9 格抛 TyCoverageError（PropagateExpr、IdentExpr、FieldExpr 及 if/match 臂尾 PropagateExpr，跨栈/堆/嵌套/实参闭包与 ! E / ! / 无错误域）且 *p 块尾漏报 W0305，全部指向同一根因：decl_check/check.ts 的 ClosureExpr 分支调用 blockLits 传入 e.ret?.type ?? null 而非与 decl_rules.ts visitFn 一致的 null。

## 4. 备选方案详细对比

- **（推荐）单一判定按“非局部且未决议到任何用户声明（declKey === undefined）”识别内建 assert，暂保留 .jn 驱动内建兼容并登记后续清债台账**（选项 A）：优点：彻底关闭 D268 全部核心问题（.jn 用户 fn assert 正常执行用户体、测试区用户 pub fn assert 正确遮蔽内建、无用户声明时测试区照旧、arena_elide 不再误判用户 assert 为纯函数、surface/02 §2 规范同步落地、stampInputs 补齐 jenny_test 配对写键），零破坏现有 272 个 .jn 测试文件与 5 套 TS 测试/工具，regress 全绿且 impact_scan 新增拒绝 0，不阻塞 S2.3-3。缺点：.jn 中“未声明用户 fn assert 时调用裸 assert(c)”仍暂按驱动测试内建放行而非报 E0347，需新登台账条目待后续统一迁移测试语料或引入测试驱动开关时收紧。
- **严格按“仅测试区（BlueprintTestBlock / BlueprintAssert）内建”落地，并为编译器/运行期增加显式测试驱动模式开关（供 spec_corpus 与 TS 套件启用）**（选项 B）：优点：默认 jenny check / jenny run 对 .jn 中未声明的裸 assert(c) 严格执行 surface/02 §2（报 E0347、不发射 rt.assertTrue），与规范文字 100% 一致；不需改写 272 个 .jn 语料正文。缺点：扩大本单范围——需新增编译器/后端模式开关并改动 resolver.ts、decl_check、check_file.ts、gen.ts、arena_elide.ts、spec_corpus.ts、arena_elide_diff.ts 及 4 套 TS 测试入口；且直接对 spec_corpus .jn 跑默认 check（含 impact_scan）时仍会产生 272 个新增拒绝，需同步调整 impact_scan 口径。
- **严格禁止 .jn 裸 assert 且不加驱动开关，先将本单暂停（HOLD），另开前置迁移单把 272 个 .jn 文件与 5 套 TS 测试迁往 .jni jenny_test 或显式返回/辅助函数**（选项 C）：优点：无任何临时开关或测试债，规范与实现完全一致。缺点：涉及 272+ 个测试文件与 5 套测试套件的大规模迁移，会直接延后 B-20261126-s2-3-3-arena-closeout 整批进度。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-d267-d268-closure-prop-assert --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：好的
- 拍板人：human，2026-11-26 02:18:50 +09:00
