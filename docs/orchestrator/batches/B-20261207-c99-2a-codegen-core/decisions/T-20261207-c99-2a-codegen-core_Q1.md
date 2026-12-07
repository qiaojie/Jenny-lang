# T-20261207-c99-2a-codegen-core · 决策单 Q1：健全性红线 · C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261207-c99-2a-codegen-core
- 任务：T-20261207-c99-2a-codegen-core · C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261207-c99-2a-codegen-core @ 35759f6b

## 2. 完整背景与具体现象

T-20261207-c99-2a-codegen-core（C99-2a 核心同步代码生成器）第 1 轮返工的复核。首轮退回的 F1–F12 共 12 项全部修复：留出探针 h01–h12 与 jrt 逐函数对拍全部一致，撤回变异 MR1/MR2/MR3 与首轮漏锁的 MB 均精准变红，修法都属根本解决。复核轮新增探针 h13–h18 后，发现一个首轮就存在、首轮探针漏测的本单缺陷 R1：可空布尔 `bool?` 的物理布局按 P-01 v2.2 §2 为 1 字节、空值哨兵 0x02（sema/type_id.ts 中 niche bool_2，C99-0 已冻结，这部分本身没错）。但本单代码生成器沿用 C 类型 `bool` 承载它，并在 backend/c99/emit_decl.ts 的 `__jn_bool_null()` 里用 memcpy 把 2 写进 `bool` 对象。C11 规定 `_Bool` 只能是 0 或 1，读出 2 是未定义行为，违反交接单 §2.4“C99/C11 零 UB 硬规”。按验收规则，复核轮仍有本单健全性缺陷不得放行，须交用户裁定。

## 3. 实测证据与影响面

1) `--sanitize=undefined` 下，h15_boolopt 4/4、h16_bomain、h17_niche 和 h13 的 p_nullable_mix 都报“runtime error: load of value 2, which is not a valid value for type 'bool'”。2) `--release`（默认 clang -O2）与 jrt 对拍：p_boolopt_local 得 11（jrt 10，`null is some(x)` 被判为真）；p_boolopt_tuple 得 5（jrt 7）；p_boolopt_vec 得 22（jrt 12）；p_boolopt_hash 得 2872998923（jrt 4294967295）；结构体 bool? 字段判 null 的 p_struct_niche_fields 得 101（jrt 111）；take() 之后判 null 的 p_boolopt_take 得 10（jrt 11）。3) gcc -O2 与 debug（-O0）档碰巧算对；char?（哨兵 0x110000，存在 uint32_t 里）和 enum? 在 -O2 与 UBSan 下都正常，只有 bool? 受影响。4) 其余 10 个探针文件在 -O2 下复跑，除 jrt 不支持的 own 捕获外全部一致；浮点格式化 100 个位模式在 64 位与 32 位下逐字一致。5) 主控门禁全绿：regress 49/49，impact_scan 0 预测外，fuzz 423328003/423328004 均为 0/0。门禁与 core_tests 12/12 都没有覆盖 bool? 在 -O2 或 UBSan 下的行为。

## 4. 备选方案详细对比

- **再返工一轮：修 R1（bool? 的 C 承载类型改为 uint8_t，取值 0/1/2，读写时与 bool 互转），补 core_tests 在 --release 与 UBSan 下的 bool? 回归锁**（选项 A）：优点：根因清晰、改动局部（lower/layout.ts 中 bool? 的 cTypeName，或 c99 代码生成对 bool_2 空位的读写模板），与 F1–F12 不是同一根因，修完即可整单收口并关闭 D398。缺点：多一轮返工与复核（第 2 轮，在总上限 3 轮以内）。推荐。
- **本单按现状收尾，R1 登记台账留给 C99-2b 或 C99-3 修**（选项 B）：优点：不再占用本单轮次，F1–F12 与 D398 回归锁可以先合入。缺点：带着一个会在 clang 优化编译下静默算错（null 被当成 true）的类型健全性缺陷合入，违反交接单 §2.4 零 UB 硬规和“健全性缺陷不得带病合入”的验收底线；需要用户明确豁免。
- **暂停本单，等 C99 层统一梳理空位哨兵的 C 承载类型后再定**（选项 C）：优点：可以把 bool?、char?、enum? 的承载方式一起审一遍。缺点：本单与 D398 关闭都会被拖住；当前只有 bool? 有问题，范围并不大。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/decisions/T-20261207-c99-2a-codegen-core_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261207-c99-2a-codegen-core/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261207-c99-2a-codegen-core --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：再修一轮
- 拍板人：human，2026-12-07 17:15:33 +09:00
