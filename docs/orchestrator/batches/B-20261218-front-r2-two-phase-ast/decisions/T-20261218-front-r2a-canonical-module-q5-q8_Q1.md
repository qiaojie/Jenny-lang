# T-20261218-front-r2a-canonical-module-q5-q8 · 决策单 Q1：规范裁定 · 第 0 步核对：两阶段装载、唯一合并与失败关闭清单的结构合格，Q8 影响面清单经独立扫描（1,224 对配对文件）吻合；

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261218-front-r2-two-phase-ast
- 任务：T-20261218-front-r2a-canonical-module-q5-q8 · 第 0 步核对：两阶段装载、唯一合并与失败关闭清单的结构合格，Q8 影响面清单经独立扫描（1,224 对配对文件）吻合；
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261218-front-r2a-canonical-module-q5-q8 @ 3f1dfef9

## 2. 完整背景与具体现象

设计卡把以下三点列为“请验收线确认项”第 1、2 条，但它们都会扩大报错范围，现行规范没有写明，按 acceptance_sop §6.1 应由用户拍板。

【事项一：Q8 管哪些目标类型】已拍板的总计划 §3.1 Q8 和 R0 日志 §4.1 都写的是“对 .jni 中声明的对外可见类型”，其对外 impl Trait 只写在 .jn 时报 E0115。设计卡把范围扩大到所有“非 .jn 私有类型”，包括内建和外部类型，例如 impl PubTrait for i64；交接单 §2.1 的措辞较松，两种读法都说得通。另外，按设计卡的口径，impl Nm for W<Priv>（W 在 .jni 公开，Priv 是 .jn 私有类型）也会报 E0115，但这种 impl 无法搬进 .jni。

【事项二：.jni 里没写 pub/pkg 的方法，.jn 漏写函数体时是否报 E0104】R15 的 E0104 目前只写“pub fn / pkg fn”。设计卡要把省略修饰符的 fn drop 纳入 E0104，没有提到同样省略修饰符的 trait impl 方法。Q8 落地后这两类声明都必须写进 .jni，漏写函数体的机会会变多。

【事项三：.jn 单侧写 type Name = T，而 .jni 没写】设计卡要新增 E0115。已拍板的 Q5 只规定了“重述报 E0317、省略则沿用”，没有规定单侧新增。

## 3. 实测证据与影响面

均在导出副本上用临时探针实测（现行编译器，探针已删除）。

事项一：① .jni 有 pub trait Nm，impl Nm for i64 只写在 .jn：check 零诊断，run 通过；换成包内两个模块，main 只导入 Nm 后调用 a.nm()，run 也通过，说明下游已经能用到一个没写在蓝图里的 impl。② impl Nm for W<Priv> 只写在 .jn：check 零诊断，run 通过；把它搬进 .jni 后报 E0347（Priv 未声明）和 E0516，即按 E0115 的提示去改是改不通的。③ 独立扫描 compiler/tests、library、benchmarks、docs/tests 共 1,224 对文件，以内建或外部类型为目标、只写在 .jn 的对外 impl 为 0 处（按类型名匹配的静态扫描，不含测试 .ts 里的内联源码）。

事项二：① .jni 写无修饰符的 fn drop、.jn 漏写：check 零诊断，run 通过，析构函数体缺失却没有任何提示。② .jni 写 impl Nm for P { fn nm(self) -> i64 }、.jn 整块漏写：check 零诊断，run 报 unrunnable（外部蓝图方法无实现体）；方法加上 pub 后则正确报 E0104。③ 同一批文件里共有 137 个无修饰符的 trait impl 方法和 4 个无修饰符的 drop，按静态扫描全部有函数体，补查后预计 0 处新增报错。④ E0114 签名比对不在本事项内：R05 §1 已要求同键声明逐成分一致，可直接做。

事项三：① trait impl 单侧写绑定：现在已报 E0511，加不加 E0115 都不改变能否通过。② 固有 impl 单侧写 type It = i64：现在 check 和 run 都通过，按设计卡会变成报错。

## 4. 备选方案详细对比

- **按推荐口径放行（推荐）：事项一扩大到内建和外部类型，但豁免含 .jn 私有类型的 impl；事项二把 E0104 补到 drop 和 trait impl 方法；事项三不新增 E0115**（选项 A）：具体口径：① 对外 Trait 的 impl 只写在 .jn 一律报 E0115，目标类型含 i64、Vec 等内建和外部类型；只要目标类型或 Trait 实参里出现 .jn 私有类型，就允许留在 .jn。② .jni 中无修饰符的固有 fn drop 和 trait impl 方法，.jn 没有函数体时报 E0104；空块盖章和由默认方法体提供的不报。③ trait impl 缺绑定仍只报 E0511，固有 impl 的单侧 type 随私有成员从 .jn 合入。
优点：符合“对外 impl 全部写在蓝图”的架构前提，没有改不通的报错，堵住两处静默漏报，扫描范围内预计 0 处误伤。
代价：报错范围比原拍板文字宽，须在 R05 §1 与 R15 的 E0104、E0115 条目写明。
- **完全按设计卡原文放行**（选项 B）：优点：设计卡不用调整。
代价：impl Nm for W<Priv> 这类现在能跑的写法会报 E0115，又无法搬进 .jni；固有 impl 里单侧写 type 从合法变为报错；trait impl 方法漏写函数体仍然不报，要到运行时才发现。规范正文同样要补写。
- **严格按已拍板文字，不扩大任何报错**（选项 C）：具体口径：Q8 只管 .jni 中声明的 pub/pkg 类型，含私有类型实参的 impl 同样豁免；不扩 E0104；单侧 type 不新增 E0115。
优点：改动最小，不新增拍板之外的限制。
代价：impl PubTrait for i64 仍可只写在 .jn，而纯 .jni 的 implIndex 看不到它，合并后须另行保证下游仍能找到；漏写 drop 或 trait impl 函数体的两处漏报留在基线，需另登台账。
- **退回重写第 0 步设计卡**（选项 D）：适合您想要别的口径、并希望先看到改好的设计卡再开工。代价是多一轮往返；设计卡其余结构已合格，单为这三点重写收益不大。
- **暂停本单**（选项 E）：三条口径都先不定。R2b、R2c 以本单为前置，会一起等待。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261218-front-r2a-canonical-module-q5-q8 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-18 12:33:53 +09:00
