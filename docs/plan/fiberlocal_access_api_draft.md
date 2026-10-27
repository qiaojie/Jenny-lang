# U13 / `FiberLocal<T>` 访问 API 论证稿

> **状态**：**候选草案**（2026-10-27），对应 K0 第 3 版 U13 / AX-G-9；未裁定，不改规范与编译器。已接入 [K0 第 3 版](./k0_axiom_system_draft.md)（评审后修订，候选），待裁定项汇总于 K0 §10。
> **目标**：定义创建、读写、初始化、跨 `.await`、析构与类型谓词，使 `FiberLocal` 在 A5、A9、A14、A16 下都有确定语义。
> **上游**：[K0 第 3 版](./k0_axiom_system_draft.md)、[K4](./k4_opaque_carrier_draft.md)、next/02 §5 / §7.2、next/03 §3.2 / §12。
> **登记**：沿用 M-K2-11（[修改清单](./reverify_fix_change_ledger.md) §2.7）。

---

## 1. 问题与建议

`FiberLocal<T>` 目前只有存储位置和销毁顺序，没有回答：

- 它本身是每纤程值，还是一个用于找到每纤程值的键；
- 读取得到副本还是借用，写入如何防止同一槽的重入别名；
- 可变全局根能否适用 A5 的“冻结根即稳定”，还是必须走 A9；
- 键和槽各自的 `Send` / `Sync` / `DomainBound` / `MayContainStrongGc` / `TreeOnly`；
- 懒初始化与逐项封闭、根登记如何衔接。

建议采用 **全局键 + 每纤程槽 + 闭包访问**：

- `FiberLocal<T>` 是轻量键，不是 `T` 的共享容器；
- 每个 Fiber 控制块为该键保存独立槽，首次访问时初始化；
- 只提供 `read` / `write` 闭包访问，不提供可返回、可存储的内部 `mut` 借用；
- 同一键 `read` 可嵌套，`read → write`、`write → read/write` 重入由编译器拒绝；无法证明不冲突时保守拒绝，不新增运行期守卫；
- 槽是**可变全局根**，访问路径归类为共享路径；闭包边界、重入禁令与 `¬IsView(R)` 共同构成 A9 的静态消除条件。

这样不引入新标注和新运行期见证。代价是读写内部字段要包一层闭包，不能直接写 `KEY.field = x`。

## 2. 表面 API

```jenny_decl fragment
pub struct FiberLocal<T> { ... }

impl<T> FiberLocal<T> {
    /// 编译期键描述符；T 的值在每个 Fiber 首次访问时独立构造
    pub fn define(init: fn() -> T) -> FiberLocal<T>

    /// 在当前 Fiber 的槽上只读执行；R 不得为视图
    pub fn read<R>(self, f: fn(T) -> R) -> R

    /// 在当前 Fiber 的槽上独占执行；R 不得为视图
    pub fn write<R>(self, f: fn(mut T) -> R) -> R
}
```

声明示例：

```jenny fragment
static REQUEST: FiberLocal<RequestContext> =
    FiberLocal<RequestContext>.define(fn() -> RequestContext {
        return RequestContext.new()
    })

fn current_id() -> i64 {
    return REQUEST.read(fn(ctx: RequestContext) -> i64 {
        return ctx.id
    })
}

fn next_id() -> i64 {
    return REQUEST.write(fn(mut ctx: RequestContext) -> i64 {
        ctx.id += 1
        return ctx.id
    })
}
```

`define` 的结果是编译期键描述符，可放在全局 `static`；它不构造 `T`，不执行 `init`，不分配每纤程槽。键 ID 的全局合并规则与链接期类型 ID 类似，属于实现，不进入用户语义。

`init` 是非 async、无捕获的 `fn() -> T`，无错误通道；初始化中的可恢复故障按当前隔离单元的故障规则处理。首版规定 `init` 内不得访问任何 `FiberLocal`，从结构上排除懒初始化环。

## 3. 生命周期与访问语义

### 3.1 槽状态

每个 `(fiber, key)` 槽有四态：

```text
Uninitialized -> Initializing -> Alive -> Sealed
                     \-> Uninitialized   // 仅构造表达式普通展开且未产生值
```

- 首次 `read` / `write` 在当前 Fiber 上执行 `init`，记录该项的初始化序号；
- `Alive` 允许访问；`Sealed` 拒绝并触发 `DOMAIN_SEALED_ACCESS`；
- `Initializing` 不允许经任何 API 重入；首版 `init` 禁止访问 FiberLocal，使用户路径不可达；
- 初始化未完成时不把半构造值登记为可访问槽，已求值临时按普通构造展开清理；
- 纤程帧局部析构后，按初始化逆序逐项 `Alive -> Sealed` 并析构；之后不再初始化。

`read` / `write` 的目标是当前执行 Fiber，不是创建键时所在的 Fiber，也不是调用方其他 Fiber。键被发送到别处只表示“访问接收方自己的槽”。

### 3.2 访问区间

`read`：

1. 确认当前槽可访问，必要时完成初始化；
2. 建立对槽的只读借用，执行非 async 闭包；
3. 闭包正常或错误退出都结束借用；不留下 guard；
4. 返回值按普通值处理，`R` 必须 `¬IsView(R)`。

`write`：同上，但建立独占借用。两个 API 都不隐式挂起；其闭包种类是非 async，内部不能 `.await`。

**跨 `.await` 的准确含义**：槽及其值在 Fiber 挂起、恢复、帧搬移时保持存活和地址可重新定位，之后可以重新调用 `read` / `write`；不是允许把一次访问中的内部借用带过 `.await`。next/02 §7.2 的“跨 `.await` 借用允许”落地时应按此改写。

### 3.3 重入矩阵

| 外层 \ 内层（同一键） | `read` | `write` |
| :--- | :-: | :-: |
| `read` | 允许 | 编译期拒绝 |
| `write` | 编译期拒绝 | 编译期拒绝 |

不同键可嵌套。编译器给每次访问记录 `{key, mode}` 区间；经函数调用、键复制、泛型或间接调用后，若不能证明内层键与外层写访问不同，按 A15 保守拒绝。首版不引入动态借用计数，也不以“同 Fiber 串行”代替别名检查——串行只能防并发，不能防重入。

## 4. 根、路径与公理归属

### 4.1 路径分类

`KEY.read/write` 访问的不是键内的一块全局共享值，而是经** FiberLocal 共享边**进入当前 Fiber 的槽：

```text
FiberLocalKey(key) --[fiber-local edge]--> current_fiber.slot(key)
```

槽属于可变全局根。不能应用“冻结键即冻结槽”的 A5 简化：复制键或冻结键不会阻止另一段代码经同名键写槽。经该边的借用归 A9。

### 4.2 A9 静态消除条件

FiberLocal 类别卡片建议写为：

| 卡片项 | 规则 |
| :--- | :--- |
| 逻辑死亡 | 槽逐项 sealed；Fiber 终止时必定发生 |
| 回收 | 值析构后随 Fiber 控制块 / 局部区回收； sealed 先于任何后续访问 |
| 所需见证 | 编译期访问区间与同键重入排斥；无运行期借用见证 |
| 共享边写规则 | 仅 `write` 闭包内可写；同键写与任何其他访问互斥 |
| 静态消除 | `R` 非视图、闭包非 async、访问区间覆盖调用、重入冲突可静态排除 |
| 根登记 | `MayContainStrongGc(T)` 的已初始化槽由 Fiber 局部区复合根覆盖 |

因此 A9 的“有见证或满足静态消除条件”成立，A5 不承担可变全局根的稳定性，A15 对静态可判重入必须拒绝。

### 4.3 A14 与 A16

- 访问只在当前 Fiber 发生；Fiber 的 `Send` 与帧 / 控制块迁移规则不变。`WorkStealing` 可以使用 FiberLocal，它不要求堆域；能否创建具体 `T` 仍由该上下文的 `AllocGC` / `AllocHandle` 等推导限制决定。
- 已初始化槽中的强 `gc` 值是普通强持有位置：照常计数，并由 Fiber 局部区复合根追踪；未初始化与已析构槽不追踪。
- 槽随 Fiber 结束按“先封闭、再析构、再摘根”处理；不因为键仍存活而保留槽。

## 5. 类型谓词：键与槽必须分开

| 谓词 | `FiberLocal<T>` 键 | 当前 Fiber 的 `T` 槽 |
| :--- | :--- | :--- |
| `IsView` | 假 | 按 `T`；但视图不能作为 `R` 流出访问闭包 |
| `Send` / `Sync` | **均为真**：发送键不发送任何槽内容 | 不作为独立值跨域；要跨域须取出满足 `Send` 的拥有值 |
| `DomainBound` | 假 | 按 `T`；访问还受当前 Fiber / 上下文约束 |
| `MayContainStrongGc` | 假 | 按 `T`，决定局部区根登记 |
| `TreeOnly` | 假 | 按 `T`；槽本身是树形宿主，允许 guard，随第 1 步析构 |
| `NeedsDrop` | 假 | 按 `T`；槽的析构由 Fiber 终止协议执行 |
| `TrivialCopy` | 真 | 不改变 `T` 自身特征 |
| `ArenaStorable` | 真（键只是 ID） | 不把槽内值隐式视为可入 arena；仍按 `T` 检查 |

**不允许把键的谓词直接传播给 `T`，也不允许反向传播**。尤其 `FiberLocal<gc Node>` 的键可 `Send`，不意味着 `gc Node` 可跨域；它只让另一 Fiber 访问自己的槽。

## 6. 与两个备选方案的比较

| 方案 | 安全义务 | 代价 | 结论 |
| :--- | :--- | :--- | :--- |
| A：`get() -> guard` / `get_mut() -> guard` | guard 的类型、逃逸、跨 `.await`、重入和根登记都要扩展；可写 guard 可长存 | 写法直接，但机制与 A3/A9/A10 新增交界最多 | 不建议首版采用 |
| B：`get` 返回复制、`set` 整体写入 | 无长借用 | `T` 必须可复制 / 可替换，读写放大，失去一般性 | 可作后续便利 API |
| **C：闭包 `read` / `write`（建议）** | 区间词法闭合，复用调用与 LIFO；只需静态重入排斥 | 多一层闭包，不能返回视图 | 首版最收敛 |

若后续真实语料证明闭包成本不可接受，再评估 guard 方案；不能为了省语法直接把未定义的 `get` 当作普通可变全局变量。

## 7. 必测正反例

1. 两个 Fiber 使用同一键：槽、初始化次数与析构次数各自独立。
2. 同一 Fiber 挂起并恢复后重新访问：值保留；访问闭包内 `.await` 由函数种类拒绝。
3. `read(read)` 合法；`read(write)`、`write(read)`、`write(write)` 同键拒绝，不同键放行。
4. 经键副本、函数参数或间接调用形成的同键重入：能证明的拒绝，不能证明安全的保守拒绝。
5. 从闭包返回 `str` / 含视图聚合：`E0709` 或统一的视图逃逸诊断；返回标量、拥有 `String`、满足规则的拥有容器合法。
6. `FiberLocal<gc Node>` 跨分配安全点：槽仍计数且从复合根可达；sealed 后不可再访问。
7. `FiberLocal<borrow T>`：符合既有 TreeOnly 宿主规则，并在第 1 步先于句柄表销毁释放。
8. 帧局部析构后 FiberLocal 逆初始化逐项析构；后项钩子访问先项得到 `DOMAIN_SEALED_ACCESS`。
9. 初始化中的普通构造展开不留半值；故障后按 K7 当前项游标继续，不重复析构。
10. 键发往另一 Fiber 不复制原槽；`gc` 等内容仍不能借此跨域。

## 8. 待裁定与影响面

1. 采纳“键 / 槽分离 + 闭包访问”作为 M-K2-11 的方向；若不采纳，须另做 guard 全协议论证。
2. `R` 暂限 `¬IsView`；返回诊断优先复用 `E0709` 的临界区借用逃逸变体，不预分配新码。
3. 同键重入采用静态保守拒绝，不新增运行期见证；误拒率待语料实测。
4. `init` 首版禁止访问任何 FiberLocal，消除初始化环；后续有需求再单独论证初始化依赖图。
5. 落地影响：next/02 §7.2 API 与跨 `.await` 表述、§5.1 键的 `Send` / `Sync`；next/03 §3.2 根登记与 §12 析构；K4 封闭表补“键与槽分列”；core/00 可变全局根与 FiberLocal 类别卡片。
6. 本草案通过后，U13 可关闭；A9 / A14 的第 2 轮评审仍需用上述正反例复核，不能仅凭 API 名称宣告闭合。
