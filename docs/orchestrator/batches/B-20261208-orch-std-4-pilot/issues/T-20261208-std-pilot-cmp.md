# T-20261208-std-pilot-cmp 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：编码器上报问题

- 发现于：IMPLEMENTING，2026-12-08 20:13:17 +09:00
- 现象：[SPEC_FRICTION] `impl<T: Default> Default for Reverse<T> { pub fn default() -> Reverse<T> }` 需要在泛型参数 T 上调用 `T.default()`（blueprint 指定其体为 `Reverse { value: T.default() }`）。打包上下文中既没有在类型参数上调用 `Default::default` 静态关联函数的语法示例，也没有说明其实例化方式。同时参考手册注明：当前 jrt 缺少用户泛型 `impl<T>` 上零参数关联函数的实例化字典。 — 受影响的声明：`.jni` 中的 `impl<T: Default> Default for Reverse<T>` 的 `default()`（零参数、位于用户泛型 impl 上）。上下文只说明 `Default` 为协议 trait（`pub fn default() -> Self`），并给出 `T.Assoc` 路径写法，但没有说明在类型参数 T 上直接调用 `T.default()` 是否合法，也没有给出可用示例。builtins 手册还警告：用户泛型 impl 上零参数关联函数（例如 `MyStruct.new()`）在当前 jrt 下缺少实例化字典，建议改用自由泛型构造函数或直接字面量构造。`.jni` 规定的 `default()` 体不能绕开这两点，又无法在不猜测语法和运行时行为的前提下实现。其余声明（Eq/Ord/Hash/Clone、min/max/clamp、*_by、*_by_key、then_ordering、then_with）可以依据上下文实现，但因为 `default()` 无法诚实完稿，本次不输出实现代码。请补充 `T.default()` 在泛型上下文中的规范写法，以及该 jrt 限制是否影响 `Default` 的 trait 方法实现。

## P2：规范裁定

- 发现于：IMPLEMENTING，2026-12-08 20:13:17 +09:00
- 现象：编码器上报 SPEC_FRICTION，请裁定：std_factory 编码环主编码器（primary-claude-haiku-low）诚实中止并上报上下文/契约问题：[SPEC_FRICTION] `impl<T: Default> Default for Reverse<T> { 

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-08 20:41:39 +09:00
- 现象：【流程摩擦·agy-acceptance·独立验收与对齐基准】交接单 docs/handoff/T-20261208-std-pilot-cmp.md §3 与完成标准写 --stage accept，但 tools/std_test/cli.ts 实际仅接受 coding|preflight|accepting，已改用 --stage accepting 完成实测。

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-08 20:41:39 +09:00
- 现象：【流程摩擦·agy-acceptance·独立验收与对齐基准】交接单与 plan.md 附 1 载明验收线为异构 claude-acceptance（opus-high）且影子模型为 gemini-4-carbon-low，但 batch.json 实际配置验收线为 agy-acceptance（与设计线同为 gemini-4-neon-high）且影子模型为 gemini-4-hydrogen-medium，导致设计与验收落入同一模型族；本轮仍严格按独立双审、8 项外部探针与 5 刀撤回变异完成验收。

