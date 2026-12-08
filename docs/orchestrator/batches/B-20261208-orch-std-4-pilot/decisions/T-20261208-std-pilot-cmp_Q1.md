# T-20261208-std-pilot-cmp · 决策单 Q1：规范裁定 · 编码器上报 SPEC_FRICTION，请裁定

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261208-orch-std-4-pilot
- 任务：T-20261208-std-pilot-cmp · 编码器上报 SPEC_FRICTION，请裁定
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261208-std-pilot-cmp @ ee0c528a

## 2. 完整背景与具体现象

std_factory 编码环主编码器（primary-claude-haiku-low）诚实中止并上报上下文/契约问题：[SPEC_FRICTION] `impl<T: Default> Default for Reverse<T> { pub fn default() -> Reverse<T> }` 需要在泛型参数 T 上调用 `T.default()`（blueprint 指定其体为 `Reverse { value: T.default() }`）。打包上下文中既没有在类型参数上调用 `Default::default` 静态关联函数的语法示例，也没有说明其实例化方式。同时参考手册注明：当前 jrt 缺少用户泛型 `impl<T>` 上零参数关联函数的实例化字典。 — 受影响的声明：`.jni` 中的 `impl<T: Default> Default for Reverse<T>` 的 `default()`（零参数、位于用户泛型 impl 上）。上下文只说明 `Default` 为协议 trait（`pub fn default() -> Self`），并给出 `T.Assoc` 路径写法，但没有说明在类型参数 T 上直接调用 `T.default()` 是否合法，也没有给出可用示例。builtins 手册还警告：用户泛型 impl 上零参数关联函数（例如 `MyStruct.new()`）在当前 jrt 下缺少实例化字典，建议改用自由泛型构造函数或直接字面量构造。`.jni` 规定的 `default()` 体不能绕开这两点，又无法在不猜测语法和运行时行为的前提下实现。其余声明（Eq/Ord/Hash/Clone、min/max/clamp、*_by、*_by_key、then_ordering、then_with）可以依据上下文实现，但因为 `default()` 无法诚实完稿，本次不输出实现代码。请补充 `T.default()` 在泛型上下文中的规范写法，以及该 jrt 限制是否影响 `Default` 的 trait 方法实现。

## 3. 实测证据与影响面

目标模块：library/std/cmp/mod
[SPEC_FRICTION] `impl<T: Default> Default for Reverse<T> { pub fn default() -> Reverse<T> }` 需要在泛型参数 T 上调用 `T.default()`（blueprint 指定其体为 `Reverse { value: T.default() }`）。打包上下文中既没有在类型参数上调用 `Default::default` 静态关联函数的语法示例，也没有说明其实例化方式。同时参考手册注明：当前 jrt 缺少用户泛型 `impl<T>` 上零参数关联函数的实例化字典。 — 受影响的声明：`.jni` 中的 `impl<T: Default> Default for Reverse<T>` 的 `default()`（零参数、位于用户泛型 impl 上）。上下文只说明 `Default` 为协议 trait（`pub fn default() -> Self`），并给出 `T.Assoc` 路径写法，但没有说明在类型参数 T 上直接调用 `T.default()` 是否合法，也没有给出可用示例。builtins 手册还警告：用户泛型 impl 上零参数关联函数（例如 `MyStruct.new()`）在当前 jrt 下缺少实例化字典，建议改用自由泛型构造函数或直接字面量构造。`.jni` 规定的 `default()` 体不能绕开这两点，又无法在不猜测语法和运行时行为的前提下实现。其余声明（Eq/Ord/Hash/Clone、min/max/clamp、*_by、*_by_key、then_ordering、then_with）可以依据上下文实现，但因为 `default()` 无法诚实完稿，本次不输出实现代码。请补充 `T.default()` 在泛型上下文中的规范写法，以及该 jrt 限制是否影响 `Default` 的 trait 方法实现。

## 4. 备选方案详细对比

- **A（推荐）：退回 DESIGNING 补齐蓝图契约或依赖声明**（选项 A）：交蓝图设计线修订 .jni 后重新进入编码环。
- **B：保持蓝图不变，退回 IMPLEMENTING 重试**（选项 B）：带着你的补充说明重新运行打包编码环。
- **C：暂停，等你人工处理**（选项 C）：保持暂停，保留现场与遥测。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261208-orch-std-4-pilot/decisions/T-20261208-std-pilot-cmp_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261208-orch-std-4-pilot/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261208-std-pilot-cmp --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：在 impl<T: Default> Default for Reverse<T> 中直接写 return Reverse  { value: T.default() } 完全合法；SKILL.md 中关于 jrt 缺少零参数泛型关联函数实例化字典的提示已过时，当前编译器与 jrt 已完整支持 T.default() 和期望类型推导的 Reverse.default()，请按 .jni 正常实现完整模块。
- 拍板人：human，2026-12-08 20:26:35 +09:00
