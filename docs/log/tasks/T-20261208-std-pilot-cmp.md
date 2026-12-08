# T-20261208-std-pilot-cmp：Orch-Std-4 试水第 1 单——`std.cmp` 蓝图与隐藏验收测试设计

- **Agent：** agy-design（`DESIGNING` 阶段）
- **状态：** 🔎 蓝图设计自检通过，待 `IMPLEMENTING` 盲写编码与后续独立验收
- **来源：** [交接单](../../handoff/T-20261208-std-pilot-cmp.md)、[标准库接口规划清单 §3.2](../../plan/2026-12-01_std_modules_and_interfaces_plan.md)
- **分支和起点：** `orch/T-20261208-std-pilot-cmp`，`ddfbf09f`（对照基准 `origin/develop` @ `7c404899`）

## 做了什么

按 `std_factory` `DESIGNING` 阶段写范围规则与交接单规格，新建纯计算模块蓝图 [`library/std/cmp/mod.jni`](../../../library/std/cmp/mod.jni)（509 行，UTF-8 无 BOM，未创建或修改任何 `.jn` 文件，未触碰 `Tapestry.toml`、`CHECKLIST.md` 与 `library/std/mod.jni`）：

1. **`jenny_decl` 契约声明段**（15 项顶层声明，`module std.cmp`，零能力域 $\varepsilon = \emptyset$）：
   - `pub struct Reverse<T> { pub value: T, }` 及 5 项条件特征实现：`Eq`（`T: Eq`，配对满足 `R03 §1.2` `E0511`）、`Ord`（`T: Ord`，反转全序）、`Hash`（`T: Eq + Hash`，`P-40 v1.1` `u32` 哈希）、`Default`（`T: Default`）、`Clone`（`T: Clone`）；
   - 9 个公开比较与字典序组合自由函数：`min`、`max`、`clamp`（附前置契约 `requires min_val <= max_val`）、`min_by`、`max_by`、`min_by_key`、`max_by_key`、`then_ordering`（附纯值 `ensures` 契约）、`then_with`（附不调用 `f` 的短路 `ensures` 契约）；
   - Markdown 规范正文逐项明确平局决胜（`min*` 偏左、`max*` 偏右、`clamp` 边界相等保留 `v`）、反转全序、哈希透传同余与 `then_with` 惰性短路语义，不含语法卡绕路提示以保留 2×2 消融自然梯度。
2. **`jenny_test` 隐藏验收测试段**（7 条单行断言 + 5 个多行 `test` 块 + `UniqueMove` 测试结构体 `TaggedBox` 与辅助函数）：
   - 覆盖 `Reverse<i64>`（含 `i64.MIN`/`i64.MAX` 防相减溢出）、双层反转 `Reverse<Reverse<i64>>`、只读视图 `Reverse<str>`、`SharedValue` `Reverse<String>` 与 `Reverse<TaggedBox>`；
   - 覆盖 `min` / `max` / `clamp`（含 `min_val == max_val` 单点退化与极值边界）/ `min_by` / `max_by` / `min_by_key` / `max_by_key`；
   - 覆盖含 `heap i64` 载荷的 `UniqueMove` 实例在全部 7 个所有权移交函数中的平局决胜与零泄漏释放验证；
   - 覆盖 `then_ordering` 3×3 全真值表、`then_with` 非 `Equal` 传入 `assert(false)` 探针函数与计数闭包的惰性短路锁定、以及多字段字典序级联。

## 提交

- `c77cd680`：`[agy-design] feat(std): 设计 std.cmp 蓝图（Reverse<T> + 9 比较组合原语 + 隐藏验收测试）——jenny check --gc-policy=forbid 0 错误 0 警告`
- 本任务日志提交（紧随其后落盘）

## 验证

在提交态 `c77cd680` 实测：

- `node compiler/src/jenny.ts check library/std/cmp/mod.jni --gc-policy=forbid --ai-json`：退出码 `0`，`fenceDiagnostics: []`，`diagnosticCount: 0`，`errorCount: 0`，`warningCount: 0`（`jenny_decl` 15 项顶层声明、`jenny_test` 22 项顶层条目，0 处 `W0203` 冗余 `own` 警告）；
- FC-1 / FC-2 校验（`tools/orchestrator/context_packer.ts` `validateBlueprintFile` + `stripJennyTestPreserveLines`）：`{"ok":true,"declSegments":1,"testSegments":1}`，剥离 `jenny_test` 后总行数严格保持 `510 -> 510`；
- 确认 `library/std/cmp/mod.jn` 不存在（`test ! -e library/std/cmp/mod.jn` 通过）；
- `node compiler/tools/docs_audit.ts`：退出码 `0`，失效链接 `0` 个（253 个文件）。

## 没做 / 交接

- 按阶段分工与交接单“不做什么”条款，未创建 `library/std/cmp/mod.jn`，未修改 `library/std/Tapestry.toml`、`library/std/CHECKLIST.md`、`library/std/mod.jni` 或交接单；
- 下一步交由编排器执行蓝图出口门禁、原位脱敏 `jenny_test` 后进入 `IMPLEMENTING` 阶段，由主编码器与 3 路影子编码器盲写 `library/std/cmp/mod.jn`。

## 需留意事项（告知）

- 无。

## 流程摩擦

- 无。

## 编码器诚实上报问题（REPORT_ISSUE）

- **编码器**：`primary-claude-haiku-low`（claude / haiku-low）
- **问题类型**：`SPEC_FRICTION`
- **缺失或冲突**：`impl<T: Default> Default for Reverse<T> { pub fn default() -> Reverse<T> }` 需要在泛型参数 T 上调用 `T.default()`（blueprint 指定其体为 `Reverse { value: T.default() }`）。打包上下文中既没有在类型参数上调用 `Default::default` 静态关联函数的语法示例，也没有说明其实例化方式。同时参考手册注明：当前 jrt 缺少用户泛型 `impl<T>` 上零参数关联函数的实例化字典。
- **详细说明**：受影响的声明：`.jni` 中的 `impl<T: Default> Default for Reverse<T>` 的 `default()`（零参数、位于用户泛型 impl 上）。上下文只说明 `Default` 为协议 trait（`pub fn default() -> Self`），并给出 `T.Assoc` 路径写法，但没有说明在类型参数 T 上直接调用 `T.default()` 是否合法，也没有给出可用示例。builtins 手册还警告：用户泛型 impl 上零参数关联函数（例如 `MyStruct.new()`）在当前 jrt 下缺少实例化字典，建议改用自由泛型构造函数或直接字面量构造。`.jni` 规定的 `default()` 体不能绕开这两点，又无法在不猜测语法和运行时行为的前提下实现。其余声明（Eq/Ord/Hash/Clone、min/max/clamp、*_by、*_by_key、then_ordering、then_with）可以依据上下文实现，但因为 `default()` 无法诚实完稿，本次不输出实现代码。请补充 `T.default()` 在泛型上下文中的规范写法，以及该 jrt 限制是否影响 `Default` 的 trait 方法实现。

## 打包编码实测记录

- **主编码器**：`primary-claude-haiku-low`（`claude` / `haiku-low`）
- **编译自愈轮次**：0；**揭盲自愈轮次**：0
- **编码器指标汇总**：primary-claude-haiku-low(primary): Static@1=❌, Func@1=❌, Heal=0c/0b, SHR=0；claude-haiku-card(shadow): Static@1=❌, Func@1=❌, Heal=0c/0b, SHR=0；agy-flash-full(shadow): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；agy-flash-card(shadow): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0
- **产物路径**：`library/std/cmp/mod.jn`（SHA-256 `8f224942afeba268`）
