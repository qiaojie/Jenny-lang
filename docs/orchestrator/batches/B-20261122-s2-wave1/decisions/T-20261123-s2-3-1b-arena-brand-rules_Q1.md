# T-20261123-s2-3-1b-arena-brand-rules · 决策单 Q1：规范裁定 · 完成 S2.3-1b 第 0 步结构设计卡、7×10 品牌正交全表、AST 消费点失败关闭清单与影响面预测并提交（40d

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261122-s2-wave1
- 任务：T-20261123-s2-3-1b-arena-brand-rules · 完成 S2.3-1b 第 0 步结构设计卡、7×10 品牌正交全表、AST 消费点失败关闭清单与影响面预测并提交（40d
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261123-s2-3-1b-arena-brand-rules @ 13df9d03

## 2. 完整背景与具体现象

第 0 步正交表扫描发现 3 组必须在写代码前一次性拍板的规范裁定（详见任务日志 docs/log/tasks/T-20261123-s2-3-1b-arena-brand-rules.md §0.3 与 §1.1）：(1) Q1（核心矛盾与健全性红线）：不含 BumpArena<'a> 字段的节点结构体（如 struct Ident、struct AstNode）能否含 arena('a) 字段。next/04 §0.1 #20、§4.7、附录 D.10 与 next/00 §1.7 明确禁止 struct<'a> 并规定仅当结构体含 BumpArena<'a> 字段时隐式开域、无宿主自由品牌报 E0303；但 next/04 §6.5、§6.6、P-07 §3.3 与现行语料 E0109-N18.jn 写出了不含 BumpArena<'a> 字段却含 arena('a) 字段的节点结构体（且节点结构体因 E0327 不可含 BumpArena<'a>）。若无类型参数槽位而直接放行此类结构体，双 Arena 函数中可将两个不同域的节点通过同一无参类型混装后释放其一，直接造成悬垂读写（UAF）。(2) Q2（规范缺口与 1b 范围确认）：a. next/04 §0.1 #23、§4.5 与 core/05 §6（M-F2-02）禁止对带品牌 BumpArena<'a> 形参写 mut，但 next/04 与 next/08 未指定诊断码（建议沿用 S2.2-2 mut borrow 声明位先例报 E0106_READONLY_PARAM_MUTATION）；b. library/builtin/arena.jni 尚未声明 narrow_to，且 E0330-P1 传品牌宿主 Doc 而 E0109-N19/h14 传 BumpArena，需确认 5 种无品牌 arena 指针均支持 narrow_to(arg)? 且 arg 同时接受品牌宿主与 BumpArena<'a>（无品牌 BumpArena 报 E0321）、任意 arena('a) 目标位缺收窄均报 E0330；c. 确认将 1a 移交的 6 条 gap 语料（E0332 禁嵌套宿主、E0333 宿主 arena 写一次、E0334 禁部分解构宿主）正式并入 1b 实施（本单规则表第 1 行正文已提写一次与禁部分解构，但标题与码列漏写）。(3) Q3（边界口径与两处基线偏差）：a. 确认 impl Host 自动带入宿主品牌 'a（绑定 self）且 frontend/blueprint_signature.ts 对配对 .jni/.jn 的品牌名按首次出现次序做 α-归一化而非字面匹配（避免重命名误报 E0114）；b. 确认随 1b 修复 sema/type_id.ts 两处基线偏差（第 183 行误拒无品牌 typeid<BumpArena>()，违背 next/01 §2.2；第 512 行 evalLayout 将 arena []T 算作 16B，违背 next/04 §1.2 的 24B）。

## 3. 实测证据与影响面

基线实测（分支 orch/T-20261123-s2-3-1b-arena-brand-rules，HEAD 5b437f71 / 设计卡提交 40d24d19）：(1) skip_gate --census 为 1990 单元（570 接受），其中 gated 跳过 37 次（1 接受）、capability 77 次（0 接受）；(2) 15 条 --allow-vnext 定向探针中：p15（无 BumpArena<'a> 字段的带品牌节点结构体）当前 0 错误放行，p04（mut a: BumpArena<'a>）当前 0 错误放行，p01/p02/p03/p06/p12/p14 全部漏报（0 错误），p09（品牌指针 Hash）误报 E0515，p10 实测 sema/type_id.ts:183 对无品牌 typeid<BumpArena>() 误报 E0340，p11 核对 sema/type_id.ts:512 将 arena []T 算作 16B 而非 24B；(3) 规范与语料对照：next/04 §0.1 #20/#23、§1.2、§4.1、§4.5、§4.7、§6.5（L587）、§6.6（L625）、附录 D.10、next/01 §1.2 与 §2.2（L366）、next/08 诊断表，以及 E0109-N18.jn、E0109-N19.jn、E0330-P1.jn、E0332-N1/P1、E0333-N1/P1、E0334-N1/P1、h08_brand_gate_still_closed.jn、h14_narrow_to_gate.jn、h17_brand_closure_param.jn；(4) 编译器审计：verify/decl_check/compat.ts:354-373 的 typeSame 当前忽略 TypeRef 的 params 与 brand，frontend/blueprint_signature.ts:115 按字面品牌名序列化，verify/arena/arena_typing.ts 有 6 处 TEMP(T13) 待 1b 退役。

## 4. 备选方案详细对比

- **（推荐）全部按推荐打包拍板并直接推进 1b：Q1 严格执行 §4.7（无宿主自由品牌报 E0303）；Q2 用 E0106 + narrow_to 双受参 + 并入 E0332/E0333/E0334；Q3 启用 impl Host 品牌作用域与 .jni α-等价 + 修复 type_id.ts 两处偏差**（选项 A）：优点：100% 保健全性且零文法变更，无需拆单，可直接基于设计卡进入 1b 实施（同时关闭 T13、E0332-E0334 宿主防线及两处 type_id 基线缺陷）；缺点：节点结构体在 1b 阶段须使用无品牌 arena 字段配合同域直接访问证明或 get()?，并需同步调整 E0109-N18.jn 与登记 next/04 §6.5/§6.6 示例勘误（若后续确需带品牌节点结构体再另立提案）。
- **暂停 1b，先就 Q1 另起规范提案为节点结构体设计显式或受限品牌参数化（Q2/Q3 按推荐预留）**（选项 B）：优点：可保留 next/04 §6.5/§6.6 的带品牌 AstNode/Ident 写法语义；缺点：会触及类型参数文法（next/00）、泛型/存在类型交互与所有权规则，需先走完整提案与评审周期，阻塞 S2.3-1b 及后续 S2.3-2。
- **Q1 按推荐选 A 放行 1b，对 Q2/Q3 个别子项指定替代方案（例如 mut BumpArena<'a> 改报 E0321、narrow_to 仅接受宿主、或将 type_id.ts 两处偏差拆单）**（选项 C）：优点：仍可立即推进 1b 且灵活调整次要码位或边界口径；缺点：需在拍板时明确列出对 Q2a/Q2b/Q2c/Q3a/Q3b 哪几项采用替代口径，其中若不并入 E0332/E0333/E0334 则品牌宿主共生命期防线（F-02/F-05）需另排切片补齐。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1b-arena-brand-rules_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261122-s2-wave1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261123-s2-3-1b-arena-brand-rules --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：改选 A 续跑，但 Q1 以交接单文末“用户裁定（2026-11-23）”一节为准（提交 9dde69fb）：节点结构体另走 P-34 显式 struct AstNode<'a>（排期甲，S2.3-1c 落地）；本单旧写法默认与 --allow-vnext 均报 E0303，E0109-N18 改期望 E0303，不改 §6.5/§6.6 示例正文，不做文中“示例勘误”；品牌表示按任意具名类型可带品牌实参设计。Q2、Q3 按推荐。第 0 步追加核对宿主 mut 传参整体重绑与 static 宿主两项。
- 拍板人：human，2026-11-23 18:45:01 +09:00