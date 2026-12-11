# T-20261211-ffi-1-raw-phantom-unsafe-api · 决策单 Q1：规范裁定 · FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261211-ffi-1
- 任务：T-20261211-ffi-1-raw-phantom-unsafe-api · FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261211-ffi-1-raw-phantom-unsafe-api @ ba726d04

## 2. 完整背景与具体现象

FFI-1 第 0 步设计卡（任务日志 docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md）结构合格，但“请验收线确认项”第 5、3 项和交接单对 E0601 的要求，涉及规范未写或需要调整范围，按 acceptance_sop §6.1 须交用户裁定，否则编码到一半还会停下。共三项：(1) 闭包字面量写在 mask [Unsafe] 块里时，闭包体是否算“词法位于块内”。设计卡 FC-9 和确认项 5 主张闭包体不继承外层 mask，块里闭包内的 p.read()、调用 @unsafe_api 等一律报 E0611。(2) 实施方主张给 Phantom<T: NonView> 在 marker.jni 无条件登记 Eq、Hash、Default、Clone（确认项 3②）。(3) 交接单 §1.1 #2 要求 E0601 标“已实现”，但 FFI-1 范围内没有可达的触发点。

## 3. 实测证据与影响面

(1) P-02 v3.2 §4.1 第 1 条和 §10.1 E0611 只写“调用点不在词法 mask [Unsafe] { ... } 块内”报 E0611，没有闭包例外。§4.1 第 4 条另有一条规则：带 FfiLoan 的指针被闭包捕获时报 E0202（留给 FFI-2）。R04 §5.1“高阶回调跨包责任”明写闭包体的效果算在其所在词法作用域的外围函数里。现行 compiler/src/verify/effect_inferencer.ts 的 ClosureExpr 分支把外层 masked 原样传给闭包体，也就是现在闭包在 mask 块内是被消解的。设计卡的口径会把 E0611 扩大到规范没写的地方，还和现有效果推导相反。Rust 的 unsafe 块里闭包也继承 unsafe 上下文。(2) P-39 v1.2 §3.3 只规定了布局（0B/align 1）、FfiSafe=false 和各谓词穿透（所有权分类跟随 T），没有提 Default 或 Clone。R03 §1 规定：名义 struct 自动合成 Eq/Hash（空结构体恒等），Default 只能显式 impl，Clone 只给 TrivialCopy/SharedValue 和已列出的内建类型；SlotPut<T> 的先例是 Clone 以 T: Clone 为条件。无条件登记 Clone/Default 会让 Phantom<UniqueMove> 也满足 Clone 和 Default，这是新增的语义。(3) P-02 §6.1 #3 和 §10.1 规定 E0601 只在 import c、@export_c、extern("C") fn 签名和 @repr(C) 成员上触发。FFI-1 中 import c 成员是没有签名的外部不透明调用（签名要等 FFI-3 的 .c.jni），extern("C") fn 的文法留 FFI-3，@export_c 保持 E0109 留 FFI-4；<T: FfiSafe> 不满足时按交接单报 E0515。所以设计卡里的 verify/ffi/ffi_safe.ts 入口在 FFI-1 没有调用点，语料写不出 E0601。R15 §1 的状态定义是：“现行”指当前生效的规则；“已分配”指已拍板但规范与编译器尚未落地。

## 4. 备选方案详细对比

- **全按推荐裁定：(1) 闭包体按词法算在块内，继承外层 mask [Unsafe]，与效果推导和 P-02 字面一致，闭包捕获借出指针的问题由 FFI-2 的 E0202 兜底；(2) Phantom 只登记规范推得出的协议：Eq/Hash 按空结构体自动合成，Clone 以 T: Clone 为条件（同 SlotPut<T>），不登记 Default；(3) E0601 在 R15 标“已分配（待 FFI-3/FFI-4）”，ffi_safe.ts 入口用单元测试覆盖，FfiSafe 约束仍按 E0515 现行实现，偏离交接单的这一点写进告知。连同 step0_notes 一起直接进入编码。**（选项 A）：优点：不新增规范没写的报错和协议，状态标注如实，范围最小，可以马上开工。缺点：闭包能把块内的不安全操作带出块外执行，这部分靠用户自行担保（A0），要等 FFI-2 的 FfiLoan 检查兜底；E0601 本单没有可演示的语料。
- **(1) 采纳实施方口径，闭包体不继承 mask [Unsafe]，由用户补拍 P-02 §4.1 的条文；(2)(3) 按 A 的推荐。进入编码，并要求同批修改 R04 §5.2 和 P-02，明写闭包例外。**（选项 B）：优点：不安全操作的位置更严格，块里定义的闭包不会被带到块外偷偷执行。缺点：新增一条语言规则，和现行效果推导（闭包在块内被消解）不一致，需要改规范正文；用户写闭包时还要在闭包内再包一层 mask。
- **(3) 改为扩大范围：在 --allow-vnext 下把 ffi_safe.ts 接到 @export_c 函数签名上，E0601 标 vnext 并写出 vnext 语料；(1)(2) 按 A 的推荐。退回实施方补写设计卡中 @export_c 签名检查的触点和防线后再核对。**（选项 C）：优点：E0601 有能真实触发的语料，FfiSafe 判定入口提前接上真实边界。缺点：提前做了 FFI-4 的一部分，本单范围变大，还要再过一轮设计卡核对。
- **暂停本单，等 P-02 和 P-39 补充条文后再继续。**（选项 D）：优点：规范一次补全。缺点：v0.3 Wave 1 第一个任务就卡住，后面 P39-1 和 FFI-2 都要顺延。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261211-ffi-1/decisions/T-20261211-ffi-1-raw-phantom-unsafe-api_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261211-ffi-1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261211-ffi-1-raw-phantom-unsafe-api --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-11 02:35:06 +09:00
