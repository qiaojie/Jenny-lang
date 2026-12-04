# T-20261202-builtin-prep-1 · 决策单 Q1：规范裁定 · 完成 T-20261202-builtin-prep-1 第 0 步设计卡（4f4401b2），核清全部实时触点、FC-

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-builtin-prep
- 任务：T-20261202-builtin-prep-1 · 完成 T-20261202-builtin-prep-1 第 0 步设计卡（4f4401b2），核清全部实时触点、FC-
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261202-builtin-prep-1 @ 6f7147bf

## 2. 完整背景与具体现象

在 T-20261202-builtin-prep-1（Builtin-Prep-1）第 0 步触点核对中，发现已拍板提案 P-37 v2 §3.5 与本单交接单对 f32 / f64 新增数学方法清单存在 1 项范围与语义冲突：P-37 v2 §3.5 拍板清单为 29 个方法且不含 signum，而交接单“用户已定”第 2 点列出了 30 个方法（多出 signum）。因 signum 涉及第四真值源 library/builtin/scalars.jni 与 next/10 公开内建 API 表面，且全仓现行规范与 P-37 均未裁定浮点 signum 在 +0.0 / -0.0 / NaN 上的语义（Rust/IEEE 754 返 ±1.0 与 NaN vs 数学符号函数对 0.0 返 0.0），按铁律 1、3、8 不能擅自删去或补增，须由项目负责人一键拍板。

## 3. 实测证据与影响面

1) docs/design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md（P-37 v2 §3.5 第 302–333 行，2026-12-02 附录 D 拍板 P37-Q5 = a）列出 impl f64 / impl f32 共 29 个方法：is_sign_positive、is_sign_negative、abs、copysign、min、max、clamp、floor、ceil、trunc、round、fract、sqrt、cbrt、hypot、exp、exp2、ln、log2、log10、powf、powi、sin、cos、tan、asin、acos、atan、atan2，不含 signum；2) docs/plan/2026-12-01_std_modules_and_interfaces_plan.md 第 84–85 行 std.math 规划亦不含 signum；3) docs/handoff/T-20261202-builtin-prep-1.md 第 20 行列出 30 个方法，多出 signum；4) 全仓检索 signum 仅在只读归档 library/archive/v2.0_std/ 与本单交接单第 20 行命中，现行规范卷与 P-37 全文 0 处定义。

## 4. 备选方案详细对比

- **(推荐) 按已拍板提案 P-37 v2 §3.5 落 29 个浮点方法（不新增 signum），修正交接单笔误**（选项 A）：优点：严格遵守“拍板前不增未拍板内建 API”铁律，与 P-37 v2 §3.5 及 std.math 接口清单 100% 对齐，后续若需要可在 std.math 或后续提案补入；缺点：需把交接单第 20 行的 signum 字样删去以保持文档一致。
- **按交接单补入 f32/f64 signum(self) -> Self（共 30 个），并锁定 IEEE 754 / Rust 语义（+0.0->1.0, -0.0->-1.0, NaN->NaN）**（选项 B）：优点：一步补齐与 Rust f32::signum / f64::signum 对等的标量符号方法（可用已有的 is_sign_negative / copysign 精确实现）；缺点：超出原 P-37 v2 §3.5 拍板清单 1 个方法，需同步在 core/01 §1.3 与 P-37 补记该裁定。
- **暂缓本单，待复核 P-37 浮点接口清单后再继续**（选项 H）：优点：可与 std.math 其他浮点辅助函数（如 signum、expm1、ln_1p）整体再评估一次；缺点：会推迟 Builtin-Prep-1～3 与下游 std Wave 1A-1 进度。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-1_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-builtin-prep/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-builtin-prep-1 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-03 02:17:31 +09:00
