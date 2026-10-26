# 开发日志：故障分级落地（2026-10-26）

> 提案：[运行期 abort 盘点](../plan/archive/abort_inventory_and_alternatives.md)、[故障隔离](../plan/archive/fault_containment_proposal.md) §2；落地提交 `44a336d`。

## 1. 过程

1. 盘点规范中全部 abort（已写明 17 项、结果未写的缺口 8 项），提 P1–P5（`391c105`）。
2. 用户指出生产环境须容错；出故障隔离提案，以堆域 / WorkStealing 任务为隔离单元（`9c4664b`）。
3. 用户把第 8、10、13 项改为显式检查返回错误（R8 / R10 / R13，`50e687a`）；追问线程结束为何还有存活 guard，主线定位为逃逸 guard 进入非树存储形成计数环，用户裁定记为风险项 RISK-1（`a81aa1d`）。
4. 用户提出分级：致命 / 可恢复 / 轻微，各按不同策略处理；主线写出归级判定与现有故障归级（`88f0514`），用户“按这个分级落地”。

## 2. 交付（`44a336d`）

| 位置 | 改动 |
| :--- | :--- |
| core/04 | 页首加注；新 §7：错误值与故障的分界、三级判据与两种构建配置的处置、归级判定顺序、当前生效范围（MVP 与隔离方案落地前可恢复一律终止进程） |
| next/08 §4 | 改名“运行期故障名”，加“级别”列；10 个名字归级（可恢复 4、致命 2、轻微 1、退役 3） |
| next/05 §2.2.1 | 域销毁遇存活 guard：由 D-3 的 abort 改为跳过表项、不释放句柄表、记录轻微级诊断事件；不做延后析构；§3.1、附录 A-9、RISK-1 同步 |
| 编译器 | `registry_sync.ts`：§4 表改为 5 列，校验级别（退役名写 `—`），生成 `PANIC_LEVELS`；diagnostics 测试新增级别用例（14 项） |
| 台账 | IR-B3、RISK-1 证据更新 |

## 3. 决策记录

- **各卷正文不改“abort 级 panic”的表述**：隔离方案（故障隔离提案 Q1–Q7）拍板落地前，可恢复故障在两种配置下都终止进程，现有表述仍然准确；core/04 §7.4 写明了这一点。隔离落地时再统一改为“可恢复级故障”。
- **`STACK_ALLOC_FAILED` 暂归致命**：它同时覆盖内存耗尽（致命）与实参错误（本属可恢复），等 abort 盘点 P5 拆名后改级。

## 4. 验收实测

8 套件全过（diagnostics 14 项）；`grammar-check` / `diag-check`（90 码 / 8 别名 / 10 故障名）/ `attr-check` 通过；seed_10 20/20；`spec_audit` D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 109。

---

## 5. abort 盘点 Q1–Q9 落地（`26d88bc`）

用户：“abort 盘点 Q1–Q9 按建议落地”。

### 5.1 交付

| 项 | 落点 |
| :--- | :--- |
| P3 整数算术 | core/01 新 §1.3：溢出、`MIN / -1`、移位量越界为 `INTEGER_OVERFLOW`，除零为 `DIVIDE_BY_ZERO`，开发与发布构建一致；`wrapping_*` / `saturating_*` / `checked_*`；浮点不产生故障；next/00 §1.5 注释同步 |
| P4 `.as<T>()` | core/01 §1.3 第 7、8 条：整数截断、浮点向零取整后饱和、NaN 得 0，永不故障；`.try_as` 超范围返回错误 |
| 越界 | core/01 §2：`seq[i]` 与切片越界为 `INDEX_OUT_OF_BOUNDS` |
| P2 RC 饱和 | core/01 §3.2、next/02 §6.4.1、next/03 §2.2 第 7 条：进入饱和区后不再增减，记录 `REFCOUNT_SATURATED` |
| P1 延迟释放 | next/04 第十一轮第 45 条、§2 销毁序、§3.2 表项 `pending`、§4.2 |
| R8 可空与显式检查 | next/04 第 46 条、§4.1 重写（`ArenaError`、`get` / `get_opt` / `get_mut`、免检条件、`E0329`）、§4.3 子原则 2、§6.5、§9.1；示例 `link` / `visit` / `serve` 改写；next/00 组合矩阵 `arena` 行 `T?` 列由 🔬 改为 `W0301`；core/00 两行同步 |
| R10 收窄 | next/04 第 47 条、附录 D.9：静态证明不了须 `narrow_to()`，否则 `E0330` |
| P5 | next/07 §2 第 4 条：`OUT_OF_MEMORY` 与 `STACK_ALLOC_BAD_LENGTH` |
| 其他故障名 | core/04 新 §7.5（7 个语言内建故障名）；surface/02 契约违例、surface/03 OOM、core/02 栈溢出改用登记名 |
| 登记 | next/08：`E0329`、`E0330`；新增故障名 8 个，退役 `ARENA_STALE_ACCESS`、`ARENA_BORROW_VIOLATION`、`STACK_ALLOC_FAILED`；diagnostics 测试计数更新（92 码 / 18 故障名） |
| 推演 | [16 号](../design/specs/tests/16_abort_inventory_delta_dry_run.md)：1 🔴 / 1 🟠 / 1 🟡；台账 §A.17 |

### 5.2 摩擦点

- **16/D-1 🔴**：延迟释放让 D-4 交接的前提失效。原条件“仅当 `gen` 相等才取计数”依赖“被调方持计数时域销毁会 abort”；P1 之后改为延迟释放，调用方会漏接计数。修订为“`gen` 相等，或表项待释放且 `gen == 保存值 + 1`”。教训：删掉一个 abort 时，要找出所有以“这里会 abort”为前提的推理。
- **16/D-2 🟠（待拍板）**：品牌能证明域存活，但 `arena T` 可空后，形参与字段读出的指针都可能为 `null`，典型遍历处处要写 `get()?`。
- **16/D-3 🟡**：RC 饱和写成“达到 `u32::MAX`”在并发原子递增下会越界，改为饱和区留余量。
- 示例里先写了 `if val m = …`，不是 Jenny 的写法（可空绑定是 `if x is some(m)`），`spec_audit` D3f 报出后改正；另把伪签名改成表格，D3f 回到基线 24。
- 示例 `serve` 返回经字段里 arena 指针派生的视图，D-4 落地时本应改为 `E0328` 而漏改，这次一并修正。

### 5.3 验收实测

8 套件全过；`grammar-check` / `diag-check`（92 码 / 8 别名 / 18 故障名）/ `attr-check` 通过；seed_10 20/20；`spec_audit` D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 107。

## 6. 16/D-2：带品牌的 arena 指针非空（`a6d39f9`）

用户：“`arena T` 可空，但是带品牌的瘦指针是非空的，`Document` 内遍历应该都有品牌，不需要判空。”

- next/04 §4.1：不带品牌的 `arena T` 可空；带品牌的 `arena('a) T` 非空，值只来自品牌化的 `new`、同品牌复制或 `narrow_to()` 成功结果，字段须构造时赋值；可空的品牌指针写 `arena('a)? T`（瘦存储以 0 表示 null，仍 8B）。直接访问的非空条件对带品牌值由类型保证；`visit` 示例恢复为 `return n.child`。
- 文法不用改：`RefCtor , ["?"] , TypeExpr` 已覆盖 `arena('a)? T`。
- 不带品牌的 `arena? T` 冗余，新登记 `E0331_REDUNDANT_ARENA_NULLABLE`（比照 `handle? T` 的 `E0301`）；next/00 §1.7 诊断表与组合矩阵同步。
- 16 号推演 §7 复推 8 个场景，16/D-2 已修；显式检查只剩不带品牌（逃逸出品牌作用域）的指针。
- 验收：8 套件全过，`diag-check` 93 码 / 8 别名 / 18 故障名，seed_10 20/20，`spec_audit` 与上一节相同。

## 7. 故障隔离 Q1–Q7 落地（`2d57e97`）

用户：“故障隔离提案 Q1–Q7 按建议落地”。

### 7.1 交付

| 位置 | 改动 |
| :--- | :--- |
| next/02 新 §11 | 依据、隔离单元（有堆域的上下文 / WorkStealing 任务，不按纤程，根域与 MVP 无外层单元）、拆除顺序（展开 → 取消其余纤程 → 销毁域 → 再次故障致命）、对外结果（`TaskError.Faulted`、锁中毒 `SyncError.Poisoned` 与 `clear_poison()`、生产端析构得 `CompletionAbandoned`）、监督策略 `Restart` / `Escalate`（默认）/ `Abort`、构建配置与 MVP 生效范围；附录 B-6（监督 API 另出提案） |
| core/04 §7 | §7.4 改写生效范围与构建配置（开发默认 abort，发布默认 contain）；新 §7.6 故障路径上的析构；§7.5 增 `FAULT_DURING_TEARDOWN` |
| 措辞 | next/05 §3.1 / §4 / §6、core/00、core/03、next/04 中描述可恢复故障的“abort 级”改为故障分级表述；next/05“abort 路径无需解锁”改为两种配置分述 |
| 登记 | next/08 §4 增 `FAULT_DURING_TEARDOWN`（致命）；19 个故障名 |
| 推演 | [17 号](../design/specs/tests/17_fault_containment_dry_run.md)：18 个场景，1 🔴 / 1 🟠 / 1 🟡，均同批修订；台账 §A.18 |

### 7.2 摩擦点

- **17/D-1 🔴**：作用域体同步执行，中途故障时展开会析构父帧局部，而 `spawn_parallel` 投到其他线程的子任务仍在只读借用它们。修订为展开经过活跃 `fiber.scope` 时先取消并等待子任务（与 §1.4 (a′) 同一规则）。
- **17/D-2 🟠**：锁中毒初稿只写了 `shared` 的闭包式 API；`AsyncMutex` 等守卫式锁在展开中析构会照常解锁。改为“写锁 / 互斥锁在故障展开路径上释放一律中毒”。
- **17/D-3 🟡**：析构钩子内故障时对象剩余字段的处置补写进 core/04 §7.6。
- 主线自定：发布构建默认 `contain`（提案只写了“开发默认 abort”），依据是用户“生产环境需要容错”的要求；可在项目配置改选。

### 7.3 验收实测

8 套件全过；`grammar-check` / `diag-check`（93 码 / 8 别名 / 19 故障名）/ `attr-check` 通过；seed_10 20/20；`spec_audit` D1 8 / D2 0 / D3 3 / D3f 24 / D4 68 / D5 106。
