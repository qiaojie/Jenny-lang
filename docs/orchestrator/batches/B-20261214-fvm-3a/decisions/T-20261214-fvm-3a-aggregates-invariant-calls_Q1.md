# T-20261214-fvm-3a-aggregates-invariant-calls · 决策单 Q1：健全性红线 · FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 == 

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261214-fvm-3a
- 任务：T-20261214-fvm-3a-aggregates-invariant-calls · FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 == 
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261214-fvm-3a-aggregates-invariant-calls @ 4590fe71

## 2. 完整背景与具体现象

FVM-3a 给形式化验证器加上了聚合体的结构相等（交接单 §2.1）。首轮验收发现：外层结构体、元组、可空或枚举自动合成 Eq，而分量类型有用户自定义 Eq 时，fv 把 == 当成逐字段结构相等，能证出运行期必然违例的 ensures。返工后，显式 impl Eq、固有 @operator("==")、按实例 impl Eq for W<i64> 这几种写法都已失败关闭。但规范 R03 §1.2 第 2 条“相等比较桥接”明文写着：经 trait 默认体织入的 @operator("==") 与 impl Eq 完全等价。这种写法仍然漏判。根因没变：fv 没有接入编译器判定“类型的 == 由谁提供”的单一真值源，而是自建了一张扫描表 eqImplDecls，再叠加 sema/const_eval.ts 的 explicitEqTypes，两者都只看 impl 块里写出来的成员。能识别 trait 默认体织入的权威判定在 verify/decl_check/decl_index.ts（viaDefault 提供者），但 E43 第 9 条禁止 fv 导入 verify/**；要复用只能把它下沉到 sema/** 或 core/**，而交接单 §1 为了与并行批 B-20261214-p23b-p39-2 保持 0 文件重叠，禁止本单碰 sema/**。同一根因连续两轮出现（铁律 5），复核轮仍有本单健全性缺陷，编排器不能自动续返工。

## 3. 实测证据与影响面

验收对象 cf49fefb，返工代码提交 8d815df71。主控门禁：regress --full --fast 50/50、catalog 一致、impact_scan 预测外 0、fuzz 种子 382505001 健全性缺陷 0（这些门禁都不经过 jenny verify）。验收线复测 fv 套件：单元 12/12、Z3 42/42。缺陷探针在 docs/tests/2026-12-13_fvm_3a_aggregates_invariant_calls_probes/：r02_operator_eq_variants.jn 的 o2（HB{b: B}，B 经 impl AlwaysEq for B {} 从 trait 默认体获得 @operator("==")），以及 r03_trait_default_woven_eq.jn 的 tup（(B, i64)）和 opt（B?）。三者的 ensures 都是 result == false，jenny verify 全部证毕；jenny run --fn q2 / q1 / q2 全部报 CONTRACT_VIOLATION: ensures。对照：顶层 B == B 失败关闭；merge-base 8cf01e03 对 R02 / R03 全部失败关闭，证明是本单引入。另外，撤回本轮新增拦截（V7）会让单元和 Z3 锁变红，撤回构造点目标（V4）会让 Z3 锁变红，说明锁是有效的，问题只在判定本身覆盖不全。

## 4. 备选方案详细对比

- **放宽本单文件边界：把“类型的 == 是否由用户提供”（含 trait 默认体织入与按实例 impl）的判定下沉到中立层 sema/** 或 core/**，verify/decl_check 和 fv 共用这一份；fv 删掉自建的 eqImplDecls，然后退回实施线修复，并补 R02/R03 的 Z3 锁**（选项 A）：优点：根本解决，与编译器判定永远一致，以后新增提供 == 的途径也不会再漏，符合铁律 2 单一真值源。缺点：要动 sema/**（可能还有 verify/decl_check），破坏与并行批 B-20261214-p23b-p39-2 的 0 文件重叠承诺，需要确认并行批是否改到同一文件；返工量中等，需要先出结构方案再编码。验收线推荐此项。
- **不碰 sema，收窄能力：聚合体（结构体 / 枚举 / 元组 / T?）== / != 只要任一分量（递归）出现名义类型（struct / enum），就一律 FV_UNSUPPORTED_CONSTRUCT；只放行分量全是整数、bool、char 及其元组 / 可空组合的相等，以及顶层节点（已有 inst.callee 守卫）**（选项 B）：优点：不越出本单文件边界，修法简单且健全，删掉 fv 自建判定表；返工量小。缺点：缩小了交接单 §2.1 已确认的“聚合体结构相等 ==/!=”能力（铁律 8，需要你同意），比如 Outer{inn: Inner} == ... 这类纯自动合成相等也会被拒，要登记后续待办，等中立层判定可用后再放开。
- **暂停本单，等并行批 B-20261214-p23b-p39-2 合入后再按方案 A 处理**（选项 C）：优点：避免与并行批文件冲突。缺点：FVM-3a 及其后的 FVM-3b 都会推迟；当前分支的其余成果（已验证正确的 ADT、char、不变式边界、调用摘要、TCB）也要跟着等。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261214-fvm-3a/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261214-fvm-3a-aggregates-invariant-calls --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-14 11:13:50 +09:00
