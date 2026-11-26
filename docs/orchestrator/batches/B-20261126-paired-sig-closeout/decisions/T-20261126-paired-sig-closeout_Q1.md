# T-20261126-paired-sig-closeout · 决策单 Q1：规范裁定 · 完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-paired-sig-closeout
- 任务：T-20261126-paired-sig-closeout · 完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261126-paired-sig-closeout @ a5ecfe7f

## 2. 完整背景与具体现象

本单第 0 步按交接单 §3 第 2 条实测单文件与配对行为时，查出两处相互关联、需在开工前拍板的口径问题：

1. **Q1（D266 歧义具体关联投影的声明处口径与诊断码，直接触发交接单 NEED_HUMAN 条件 1）：** next/01 §1.1 第 3 条仅规定具体类型投影 ConcreteT.Name 在存在唯一匹配 impl 时自动归一，未指定声明处出现多 impl 歧义时应报什么诊断码。交接单 §3 第 2 条预期单文件探针 R01s 在声明处报错、配对写法在 .jni 声明处报同码同位置；但基线实测显示单文件写法根本不在声明处报错，只在值消费位由 compat.ts 报 E0345，无值流经的歧义声明在单文件与纯 .jni 下均零诊断通过；此外 decl_rules.ts 的 sigCompat 仍将本 impl 宿主的具体投影当作 Self 快捷展开。

2. **Q2（D264 与 D271 联动：.jn 入口是否将配对 .jni 的 jenny_decl 段与 jenny_test 段一并纳入检查）：** D264 按用户 2026-11-26 裁定禁止 .jn 重述 .jni 的 const/static，按交接单删除 E0704-N11/case.jn 的 pub static G_DOC 后，jenny check E0704-N11/case.jn --allow-vnext 变为零诊断通过（语料变红），而 check case.jni 正确报 E0704；更严重的是 .jni 声明类型错误的 pub const、.jn 不重述直接使用时，jenny check case.jn 零诊断放行而 jenny run case.jn 报 illtyped。根因与 D271 完全相同：check_file.ts:frontendRun 对 .jn 入口跳过了配对 jniSide 的全部段（jenny_decl 与 jenny_test），而 corpus.ts:checkerVerdict 早已检查双侧全部段。

## 3. 实测证据与影响面

基准 HEAD = 9bdcdffb 实测结果：
- Q1（D266）：
  1) 单文件 R01s（Holder 同时实现 Gt.Item=str 与 Gn.Item=i64，impl Gn 内 fn b(self) -> Holder.Item { return 7 } + f() 调用 h.b()）：声明处 fn b(self) -> Holder.Item 零诊断（未报 E0345、未报 E0518、亦因 decl_rules.ts:100 keyNorm 的 t.path[0] === selfName 快捷展开未报 E0511），仅在值位 return 7 与 return h.b() 报 2 条 E0345（由 compat.ts:219 isUnresolvedConcreteProj 触发）。
  2) 单文件无值流经的歧义声明：pub fn g(x: Holder.Item) -> i64 { return 1 }、pub struct BoxH { pub x: Holder.Item }、以及纯 .jni（fn b(self) -> Holder.Item）全部零诊断通过。
  3) 配对双侧均写 -> Holder.Item（u4）：check case.jn 仅在值位报 2 条 E0345，check case.jni 零诊断。
  4) 全仓多绑定扫描（spec_corpus / library/std / benchmarks / docs/tests）：仅 E0345/E0345-N320.jn 含歧义具体投影 OwnedBuf.Item，其期望码为 E0345, E0211；若声明处报 E0345，现有语料期望码零破坏。
- Q2（D264 × D271）：
  1) 删去 E0704/E0704-N11/case.jn 的 pub static G_DOC 后，check case.jn --allow-vnext 退出码 0（0 诊断），check case.jni --allow-vnext 退出码 1（报 E0704）。
  2) .jni 声明 pub const BAD: i64 = "hello"、.jn 不重述直接 return BAD：check case.jn 退出码 0（0 诊断），check case.jni 报 E0345，run case.jn --fn f 报 illtyped（jrt：str 不能定型为 i64）。
  3) 全仓 368 对 .jni/.jn 文件实测：在 check_file.ts:frontendRun 对无解析错误的配对 .jni 同时检查 jenny_decl 与 jenny_test 全部段，0 处误报；jenny_decl 仅多抓 1 处既有 P-32 负探针（r7_04_pub_alias_private_member/a.jn，E0347），jenny_test 多抓 6 处既有负探针（含 D271 的 a5g/a5h）及 std/mem/mod.jn 的 W0203 警告与 archive/v2.0_std/prim/limits.jn 的 E0311；无需改动 module/package.ts 包装载结构。
  4) 附：D264 全仓扫描另检出 1 处带 @tls 前缀的语料 E0118/E0118-N8/case.jn（共 4 处语料改写），删重述后仍报 E0118。

## 4. 备选方案详细对比

- **（推荐）Q1 声明处统一报 E0345 + Q2 .jn 入口同检配对 .jni 的 jenny_decl 与 jenny_test 全部段**（选项 A）：优点：单文件与配对 .jni/.jn 在歧义具体投影声明处报同码（E0345）同位置，彻底对齐 D266 与交接单 §3 第 2 条；不新增诊断码、零破坏 E0345-N320.jn（仅在 next/08 E0345 行补一句说明），并清掉 decl_rules.ts:100 同源快捷分支；同时一处循环解决 D271、E0704-N11 删重述漏报及 .jni 坏常量逃过 check .jn 导致 run illtyped 的类型健全性漏洞，全仓 368 对文件 0 误报，不改包装载结构。缺点：next/08 除 E0317 外需在 E0345 行多补一句说明；impact_scan 多 1 个历史负探针 r7_04/a.jn（真实违例 E0347）。
- **Q1 维持单文件“声明处不报、值位报 E0345”现状（仅改 blueprint_signature.ts 统一归一使 R01 报 E0114，声明处漏报另登台账）+ Q2 同 A（.jn 入口同检 jenny_decl + jenny_test）**（选项 B）：优点：不改 decl_check/bounds.ts 与 next/08 E0345 说明，D265/D266 改动集中在 blueprint_signature.ts 与 decl_index.ts；同时仍经 Q2 堵住 E0704-N11 与 .jni 坏常量健全性漏洞。缺点：配对 R01 在 .jn fn b 报 E0114 而非 .jni 声明处报 E0345，与 D266 原关闭条件不完全一致，单文件与 .jni 无值流经的歧义声明仍漏报，需另登台账。
- **Q1 声明处歧义具体投影统一报 E0518（扩充 next/08 E0518 说明并更新 E0345-N320.jn 期望码）+ Q2 同 A**（选项 C）：优点：语义上将类型位投影歧义与关联调用歧义同归 E0518，避免复用 E0345；其余收益同 A。缺点：需修改 next/08 E0518 原先仅限“关联函数/常量调用”的语义范围，且会改动既有语料 E0345-N320.jn 的期望码集合。
- **暂缓本单，先单独修订 next/01 §1.1 规范明确歧义具体投影诊断口径后再续跑**（选项 D）：优点：规范文本与诊断口径先独立走完提案/修订再动代码。缺点：阻塞 Wave 1 配对比较收口进度。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-paired-sig-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-paired-sig-closeout --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：选A
- 拍板人：human，2026-11-26 21:15:41 +09:00
