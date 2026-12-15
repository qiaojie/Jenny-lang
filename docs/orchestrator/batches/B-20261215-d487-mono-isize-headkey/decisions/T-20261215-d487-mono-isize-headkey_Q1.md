# T-20261215-d487-mono-isize-headkey · 决策单 Q1：范围变更 · 开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-d487-mono-isize-headkey
- 任务：T-20261215-d487-mono-isize-headkey · 开工实测发现 jrt.ts 方法分派与 decl_check/call_sig.ts 静态关联函数存在与 D487 同根
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-d487-mono-isize-headkey @ bd6dc462

## 2. 完整背景与具体现象

交接单 T-20261215-d487-mono-isize-headkey 将本单代码改动范围限定为 compiler/src/sema/type_subst.ts（implTargetHeadKey）与 compiler/src/backend/lower/mono.ts（10 处头键触点），并在 §4 第 2 项提示验收线核查 diff 仅改上述两文件；同时，交接单 §2.2 第 3 项强制要求在 E49 与 E50（jrt ↔ C99 黄金差分）中新增覆盖“isize/usize 调用定义在 i64/i32/u64/u32 上的自定义扩展 Trait 实例方法、默认方法、静态关联函数 trait Mk { fn mk(v: Self) -> Self } 的 isize.mk(...)/usize.mk(...) 及 dyn Trait 擦除”的完整双端回归，且按实施 SOP §5 G2 ③ 新增正例夹具须先过 jenny check 零诊断。开工实测基线（b54f9d488）后发现：除 D487 本身（mono.ts 10 处头键）外，存在两处范围外同根因缺陷直接阻塞交接单必交付的 E49 静态关联函数与 E50 双端差分用例，另有一处 mono.ts L1776 同文件问题阻塞 Self 静态关联函数，无法在“不扩范围且不缩减交接单必做测试”的前提下两全，故按协作规范停下请示范围裁定。

## 3. 实测证据与影响面

在基准 HEAD b54f9d488（工作区零改动）上对 11 个最小探针实测结果如下：
1. 范围外阻塞 ①（compiler/runtime/jrt.ts，阻塞 E50 全部自定义扩展 Trait 的 jrt ↔ C99 双端差分）：jrt.ts 中 defineMethod（L9483）、selectMethodForNode（L10132）、callStatic（L9793/L9805）与 defineOperator（L1491）均以未规范化的原始宿主名读写 this.methods/this.operators，未调用同文件 L9560 已有的 this.normHead（仅 defineAssoc L9434 与 dictOfAssoc L9455 调用了 normHead）。实测 trait Ext { fn f(self) -> bool } + impl Ext for i64 上调用 isize { 16 }.f()，以及反向 impl Ext for isize 上调用 i64.f()、dyn Ext 擦除调用，jenny check 均为 0 诊断，但 jrt 运行均报 TypeConfusion（jrt：未定义的方法 int.f）；此前 std/math/mod.jni 在 jrt 跑绿仅因 jrt.ts L11746/L11750 恰有硬编码内建回退 case "is_power_of_two" 与 case "next_power_of_two" 掩盖了方法表未命中。
2. 范围外阻塞 ②（compiler/src/verify/decl_check/call_sig.ts，阻塞 E49 第 3 格与 E50 的 isize.mk/usize.mk 静态关联函数）：decl_index.ts L616 已按 normHead(head, ptrBytes) 把 impl Mk for i64 登记在 memberCands["i64.mk"] 下，但 call_sig.ts L772（及 L820/L824/L1041/L1096、post_inst.ts L660）查询静态关联函数时直接使用未做 normHead 规范化的 host = resolveNominalHost(dc, "isize") = "isize"，导致 trait Mk { fn mk(v: Self) -> Self } + impl Mk for i64 下调用 isize.mk(isize { 20 }) 在前端静态检查即报 E0348_TYPE_NOT_PROVABLE 拒检；绕过检查直跑 jrt 亦报 jrt：未定义的关联函数 isize.mk。
3. 同文件关联问题 ③（compiler/src/backend/lower/mono.ts L1776，位于本单既有文件内）：静态关联函数路径仅在 structs.has(ownerKey) || enums.has(ownerKey) || ctx.errorDecls.has(ownerKey) 时赋值 effectiveSelfTy，未覆盖内建具体标量类型，导致即便是已过 check 与 jrt 的 i64.mk(20)（当签名含 Self 如 fn mk(v: Self) -> Self），C99 单态化也因 selfType 为 null 而报 ABI_UNRESOLVED_TYPE（形参 v 类型无法在单态化 ABI 阶段确定）。此外，基线实测复现了 D487 的全部 C99 失败：isize 调 impl Ext for i64 报 BUILTIN_METHOD_UNSUPPORTED (i64.f)、默认方法 twice 报 BUILTIN_METHOD_UNSUPPORTED (i64.twice)、impl Ext for isize 经 i64 擦除 dyn Ext 报 VTABLE_MISSING_METHOD（虚表 i64=>Ext 方法槽 f 未单态化）。

## 4. 备选方案详细对比

- **（推荐）扩大本单范围，同批根治 type_subst.ts + mono.ts（含 L1776）+ jrt.ts + decl_check/call_sig.ts，完整交付交接单全部 E49/E50 用例**（选项 A）：优点：一次根治前端静态关联函数、jrt 运行期分派与 C99 单态化三处同一“isize/usize 宿主头键未规范化”缺陷，全量兑现交接单 §2.2 要求的全部 E49 与 E50（jrt ↔ C99）回归矩阵且零特判；需在任务日志与验收提示中明确放宽 diff 范围至这 4 个源码文件（注：改动触及检查器与 jrt 时，按实施 SOP §5 需在 G4 补跑本批次新种子 fuzz 与 impact_scan）。缺点：改动面由 2 个编译器源码文件扩至 4 个（增加 jrt.ts 与 decl_check/call_sig.ts 等少量精确头键规范化点）。
- **仅放宽 compiler/runtime/jrt.ts（不改 verify/decl_check/），并将 decl_check 静态关联函数跨别名（isize.mk 调 impl for i64）登记新台账延后**（选项 B）：优点：不触及前端语义检查器，影响面零波及既有诊断与 impact_scan；可完整落地 E50 的实例方法、默认方法、dyn 虚表与 impl Mk for isize 静态调用双端差分，同时彻底解除 std.math 阻塞。缺点：交接单 §2.2 第 3 项中“isize.mk 调 impl Mk for i64”需缩减为“impl Mk for isize 经 isize.mk/i64.mk 调用”，跨方向静态关联函数另开台账单。
- **严格保持只改 sema/type_subst.ts 与 backend/lower/mono.ts（含 L1776），缩减本单 E49/E50 测试口径并将 jrt.ts 与 call_sig.ts 另开新台账单**（选项 C）：优点：严格遵守交接单 §4 第 2 项“diff 仅改两文件”的最小变更边界，风险最小、最快解除 std.math 阻塞。缺点：因 jrt.ts 未修，E50 无法对用户自定义扩展 Trait 方法名做 jrt ↔ C99 双端差分（只能局限在 jrt 恰好有内建回退的 is_power_of_two/next_power_of_two 同名方法，或仅在 E49 验证 C99 单侧编译运行），显著削弱交接单要求的双端覆盖面。
- **暂停直接编码，先补交第 0 步结构设计卡梳理全仓 isize/usize 宿主头键单一真值后再实施**（选项 D）：优点：可在动手前系统清点 sema、decl_check、jrt、mono 四处头键规范化入口与全仓消费方，彻底消除平行口径。缺点：增加一轮设计卡编写与核对周期，会延迟解除 S1-1 std.math 阻塞。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/decisions/T-20261215-d487-mono-isize-headkey_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-d487-mono-isize-headkey/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-d487-mono-isize-headkey --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-16 00:08:42 +09:00
