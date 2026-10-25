# 2026-10-25 语言表面统一 S1：L0 纸面推演

- 计划：[`../plan/surface_unification_migration_plan.md`](../plan/surface_unification_migration_plan.md) §2；Q1–Q4 用户“按建议开始”。
- 报告：[`../tests/2026-10-25_surface_unification_l0_dry_run.md`](../tests/2026-10-25_surface_unification_l0_dry_run.md)。七项：成立 2、需补规则 4、不成立 1（第 5 项）；🔴 2 / 🟠 4 / 🟡 6。
- 推演方法：逐项对照现行 core/02（σ、φ-Join、LIFO、位置规则、借用绑定）、core/03 §1.1、next/00 §6、next/02 §1.3–§1.4 与 §4、next/05 §2–§6 与附录 A，不只看提案自身。
- 关键发现的来路：
  - S-1：例外条款只管“捕获源的 Origin”，没管“闭包环境结构体放在哪”——环境是作用域体帧里的临时值，体返回在先、子任务运行在后；
  - S-2：把子任务借用的 Live 区间与 next/02 §1.3 的帧搬移、`E0712` 放在一起看才暴露；旧 `FiberScope` 文案“被借用源驻留父帧”早已隐含同一矛盾；
  - S-3：同步析构公理删掉了“`FiberScope` 异步析构等待子任务”，取消步进 (a) 只下达取消，(b) 就会先析构被借用的局部；
  - S-4：在推 `drop self` 递归时意识到真正的危险是“钩子体整体消费 self”，`own self` 方法调用是同一路径，现行 core/02 未拦；
  - S-5 / S-6：把 §5.2.1 与 next/05 A-9（非零计数只报泄漏）及池扩容放在一起推出。
- 处置：S1 按计划准出条款不准出；S-2 待用户裁定，其余修法写入提案 v3.1；S2 / S3 可并行。
