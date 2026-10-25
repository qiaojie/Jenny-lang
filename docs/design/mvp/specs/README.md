# Jenny MVP 语言规范索引（M0 冻结版）

> **计划**：[`docs/plan/mvp_minimal_verifiable_plan.md`](../../../plan/mvp_minimal_verifiable_plan.md)
> **方法论**：誊写制——v2.0 全量规范冻结于 [`archive/v2.0/`](../../archive/v2.0/)（只读证据存档），本目录按 L0/L1 两层重建；GAP 清单内段落禁止原样搬运。
> **复审**：[M0 中期复审报告](../tests/m0_midterm_review.md)（9 项核验通过，F1–F9 缺陷全部修复）。
> **F 批次修订**（2026-10-22）：core/01–04 + surface/01/03 按 [修复方案](../../../plan/mvp_spec_remediation_plan.md) 落地——F1 位置级立法（E0214 一码两档）/F2 元素三分流/F3 解包三分流/F4 载荷槽清零/F5 闭包谓词两分/F6 构造显式 `own`/F7 调用内进入序/F8 冻结扩展/F9 物理层传参 + parent 链（E0218 新立）+ `SlotBuf<T>` 新增。

## core/ —— L0 安全公理层

修改必须伴随纸面推演复审 + 编译器正反例测试。

| 卷 | 内容 | 关键裁定 |
| :--- | :--- | :--- |
| [00_memory_model.md](./core/00_memory_model.md) | **内存模型总纲**：五存储域 + 池化子结构、统一生命周期、跨域引用矩阵、静/动态借用轨道、线程共享 | 总纲/宪法卷；各域机制委托专卷；静态/动态可判定性边界首次落位（2026-10-23） |
| [01_types.md](./core/01_types.md) | 标量/序列三级/字符串三态/struct/enum/`T?`/元组 | S1-PATCH-1/4/8/9；无 `i128`/`u128`/`f16` |
| [02_ownership_and_borrowing.md](./core/02_ownership_and_borrowing.md) | 参数三态、所有权状态机、RAII、§4.6 借用绑定演算、§2.5 接收者存储适配 | own 易主语义；for 冻结公理；E0216 + 接收者唯一例外 |
| [03_views_and_origin.md](./core/03_views_and_origin.md) | `IsView`、Origin 演算、五条封锁公理 | 返回视图分层规则；借用终点词法基线 |
| [04_errors_and_effects.md](./core/04_errors_and_effects.md) | 三层错误截断、Tier-1 载荷、parent 链（E0218）、effect 推导 + 边界授予、`uncheck` 围栏 | 签名无 `effects`；产物元数据 + 发布校验；标签集 11→6 |

## surface/ —— L1 语义表面层

允许跟随实现迭代，迭代后回填规范。

| 卷 | 内容 |
| :--- | :--- |
| [01_syntax_control_flow.md](./surface/01_syntax_control_flow.md) | 词法、控制流、栈闭包、`|>`、EBNF 补全 |
| [02_modules_and_blueprint.md](./surface/02_modules_and_blueprint.md) | `.jni`/`.jn` 双平面、契约与两阶段验证、`allow_effects`、盲测隔离 |
| [03_stdlib_surface.md](./surface/03_stdlib_surface.md) | `heap T` 创建/释放、Vec/String/Option/Result 最小 API 表面、`SlotBuf<T>` 槽位通道 |

全语言诊断码（含 MVP）统一登记于 [`../../next/specs/08_diagnostics_registry.md`](../../next/specs/08_diagnostics_registry.md)，各卷只写判定规则。

## deferred 总清单

见 [MVP 计划 §3.2](../../../plan/mvp_minimal_verifiable_plan.md)；各卷附录 A/B 记录回归时的衔接承诺。
