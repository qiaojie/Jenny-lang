# T-20261207-c99-2a-codegen-core 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-07 14:21:43 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3.3 写了“支持 `=> err(...)` / `=> fault(...)` 断言”和“`.jn` `test` 块”，但现行规范 R05 §2.1/R14 都没有这两样，交接单和规范冲突；实施方在设计卡里按铁律 1 降成故障结构化报告，验收线在 step0_notes 里按“铁律 1 > 交接单”裁断后放行。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-07 16:11:35 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求五维留出探针并与 jrt 对拍，但仓库还没有 C99 对 jrt 的逐函数差分工具（E50 c99_diff.ts 留给 C99-3）；验收线临时写了 harness/jrt_vals.ts 和 diff.sh 绕过，已随探针入库。

## P3：验收返工

- 发现于：ACCEPTING，2026-12-07 16:11:37 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：F1：负号作用于整数字面量时按常量折叠，i8/i16/i32/i64 最小值字面量（初值、实参、返回值）不再误报 INTEGER_OVERFLOW；补正例并与 jrt 对拍（探针 local/h11_minlit.jn）。；F2：栈闭包 fn[own x] 的 own 捕获按词法作用域析构，并登记故障拆栈帧；补“调用 / 未调用 / 提前 return”三例 live_allocs == 0（h04 p_closure_own_*、h03 p_closure_own）。；F3：实现用户类型关联函数（无 self，含泛型类型）调用路径，修复 emitCallExpr 2b 中 tryFindMonoMethod 找不到实例后回落、把类型名当值求值的问题（h04 p_assoc_*、h03 p_method_mut）。；F4：把 impl 级类型形参和常量形参代换进方法体与布局查询：impl<T> W<T> 的方法、方法里的 sizeof<T>()、impl<T> Trait for W<T>、函数体里读取 const N；补正例，覆盖设计卡 §5.1 的常量泛型、类型集、不相交特化（h05、h06）。；F5：支持内建枚举（Ordering 等）的模式匹配（h02 p_str_cmp）。；F6：字符串区间下标发射改用 ctx.nextTmp 生成局部名，消除 __slen 重定义（h02 p_str_range_idx）。；F7：修复 i64? 等带外标签可空类型在 .hash() 接收者和数组 / 元组字面量元素位置的 NullLift 包装（h02 p_hash_nullable、h03 p_match_tuple_nested）。；F8：heap fn 元素不合成 Clone（或明确失败关闭），让 Vec<heap fn> 正例跑通且零泄漏（h03 p_heap_fn_vec）。；F9：jenny_cli.ts 把 LowerUnsupportedError 包装成结构化诊断、非零退出，不再打印原始堆栈；修复 for d in Vec<heap dyn T> 的元素类型（h03 p_dyn_vec、h06）。；F10：浮点 to_string 与 jrt 对齐（最短往返、NaN/Infinity 拼写、指数切换阈值），或以 R02 §3.1 未规定格式为由报 NEED_HUMAN，不得静默保留分歧（h09 p_float_str、h12）。；F11：run --backend=c99 --all 逐项隔离故障并汇总，与 jrt --all 口径一致（或显式报告未运行的函数，并在 USAGE 里写明）。；F12：core_tests 补 i32/i64 的 MIN / -1、MIN % -1 故障断言，使“撤回 div MIN/-1 检查”的变异变红。；建议把验收探针 local/ 目录纳入 core_tests 的 jrt 逐函数对拍；返工后复跑该目录全部探针。

## P4：健全性红线

- 发现于：ACCEPTING，2026-12-07 17:10:46 +09:00
- 现象：C99-2a 返工复核：首轮 F1–F12 全部修复并经 4 刀撤回变异确认，但新发现本单引入的 `bool?` 空值未：T-20261207-c99-2a-codegen-core（C99-2a 核心同步代码生成器）第 1 轮返工的复核。首轮退回的 F1–F12 共 12 项全部修复：留出探针 h01–h12 与 jrt 逐函数对拍全部一致，撤回变异 MR1

