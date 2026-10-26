# vNext 纸面推演 · 15：阶段评审裁定增量推演（2026-10-26）

> **推演对象**：按[阶段评审处置计划](../../../plan/archive/stage_report_review_followup.md) §6 拍板结论改写后的 core/03、core/04、next/02、next/04、next/05、next/06；next/03 的 D-2 暂缓，本号只登记它的现状。
> **范围**：B1–B5 的原反例；用户复审（处置计划 §4）提出的全部对抗场景；新规则与既有规则的交叉。
> **方法**：逐场景套用改写后的条文，判定能否得出确定结论，以及有无悬垂、重复析构或漏检。
> **结论**：**0 🔴 / 1 🟠 / 2 🟡**（D-2 暂缓，不计入）。15/D-1 🟠 已在同批修订（core/03 §1.1 借用实参分类），修订后复推通过；15/D-2、15/D-3 🟡 登记为已接受边界或待后续。

---

## 1. D-1：分离任务与借用实参（IR-B1）

条文：core/03 §1.1“`Fiber` 值按闭包谓词两分处理”；next/02 §2.3 三个非结构化入口的共同前提；§5.1 第 2、10 行。

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | 评审原例：`read(p: heap Node)`，`fiber.spawn_local(own read(p))` 后 `drop done`、`return` | 默认只读的 `heap Node` 是借用实参 → `Fiber` 不满足零借用豁免 → `E0205` | ✅ 拦截 |
| 2 | `async fn f(s: str)`，`s` 为调用方局部 `String` 的视图，投给 `spawn_local` | 视图实参，Origin ≠ {Static} → `E0205` | ✅ |
| 3 | `async fn g(mut n: i64)`，`spawn_local(own g(mut k))` | `mut` 实参一律是借用实参（写回目标）→ `E0205` | ✅ |
| 4 | `async fn h(own p: heap Node)`，`spawn_local(own h(own p))` | 唯一实参为 `own` → 豁免；`p` 置 `Moved`，任务拥有对象 | ✅ 合法且安全 |
| 5 | `async fn k(cfg: Config)`，`Config` 为含 `Vec` 字段的 > 16B 值，投给 `ctx.spawn` | **改写前**：core/03 初稿把“按值搬入帧的 > 16B 值与 `String`”算作非借用 → 豁免 → 分离后调用方析构 `cfg`，帧内按位副本的 `Vec` 缓冲区悬垂 → **15/D-1 🟠**。**修订后**：只有 `own`、`TrivialCopy` 与 Static 视图不算借用 → `E0205`；用户写 `own cfg`（或先得到副本再 `own`） | ✅（修订后） |
| 6 | `val f = read(p)` 存为局部，随后 `drop p`，再 `f.await` | `Origin(f) = {p}`，`p` 被冻结 → `drop p` 报 `E0202` | ✅ 冷 `Fiber` 的借用此前无规则，现由视图公理覆盖 |
| 7 | `return read(p)`（`p` 为局部） | `Fiber` 是视图，Origin 含局部 → `E0207` | ✅ |
| 8 | 工具函数 `fn spawn_logged(own f: Fiber<void ! E>)` 内部调用 `spawn_local(own f)` | 参数层无法证明豁免 → `E0205` | 🟡 表达力损失，见 15/D-2 |
| 9 | `ctx.spawn(own read(p))`，`Node: Send` | 先查视图 → `E0205`；`Send` 不能替代生命期检查 | ✅ 两项独立 |
| 10 | `fiber.scope` 内 `s.spawn_local(fn[p] { read(p).await })` | 受控例外不变：闭包字面量、捕获 Origin 在作用域外、`.await` 在闭包体内直接消费 `Fiber` | ✅ 不受新规则误伤 |
| 11 | `cancel()` 与上下文关闭 | 能进入非结构化入口的 `Fiber` 都没有借用实参与 `mut` 实参；分离、取消、关闭时不存在可先死亡的借用源，也没有写回目标 | ✅ B1 的写回分支同时关闭 |

## 2. D-1′：`async fn` 返回搬入帧形参的视图（IR-B5）

条文：core/03 §3.3“异步函数的视图源参数”；next/02 §1.3 保障二末句。

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | 复审原例：`async fn first(mut s: String) -> str { return s.as_str() }` | `mut` 形参按值搬入帧，不计入视图源参数 → 无视图源 → `E0207` | ✅ |
| 2 | `async fn name(n: heap Node) -> str { return n.name }` | `heap Node` 按指针传入，可作视图源；`Origin(ret) = Origin(实参)`，调用方的源在返回视图存活期间冻结 | ✅ 合法 |
| 3 | `async fn pass(s: str) -> str { io.tick().await; return s }` | 视图形参照常直通 | ✅ |
| 4 | `async fn big(v: Big) -> []i64 { return v.items[..] }`（`Big` > 16B，含定长数组） | 按值搬入帧 → `E0207` | ✅ |
| 5 | 同步版本 `fn first(mut s: String) -> str` | 同步 `mut` 是原地借用，本条不适用，规则不变 | ✅ 差异已写入 next/02 §1.3 |

## 3. D-2：GC 终结（IR-B2）——暂缓

用户 2026-10-26 裁定暂不决策。next/03 §6.4 已加注“🔬 已知未闭合”，问题与候选 A / B 记入 next/03 附录 D。GC-R6、IR-B2 保持待拍板；本号不推演。

## 4. D-3：句柄表销毁遇存活 guard（IR-B3）

条文：next/05 §2.2.1 第 2、3、6 条。

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | 评审原例：guard 已存入另一个句柄对象，随后域销毁 | 入口扫描发现计数非零 → abort，不运行钩子、不释放表 | ✅ |
| 2 | 销毁中，表项 3 的钩子对未处理的表项 7 `get()`，把 guard 存进表项 9 的对象 | 处理到表项 7 时复查计数 → abort | ✅ |
| 3 | 同上，但 guard 是钩子局部，钩子结束即析构 | 计数回零，处理表项 7 时通过 | ✅ |
| 4 | 钩子对已处理表项 `get()` | `gen` 已递增 → `Invalid`，不产生 guard | ✅ |
| 5 | guard 存在 `@tls static`，其析构晚于句柄表销毁 | 入口扫描计数非零 → abort；abort 安全，不会出现经 `idx` 访问已释放表 | ✅ |

## 5. D-4：arena 直通返回（IR-B4）

条文：next/04 §4.2 交接第 1–5 条；`E0328`。

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | 评审原例 `pick(x: arena A, y: arena B, use_y)` | 两个直接形参；调用方对 `x`、`y` 的域各取一次计数，直到返回视图死亡 | ✅ |
| 2 | 复审原例 `second_name(x: arena Node) -> str { return x.child.name }`，`child` 未品牌化 | 派生路径经他 arena 指针 → `E0328`，提示改返回 `arena str` | ✅ |
| 3 | 同上，`x: arena('a) Node`，`child: arena('a) Node` | 同品牌，证明同域 → 映射到 `x` 的域 | ✅ |
| 4 | `fn f(d: Doc) -> str { return d.root.name }`（`Doc` 内含 `arena Node` 字段） | 间接参数 → `E0328` | ✅ |
| 5 | `pick(n, n, c)`，同一实参两次 | 同一 `(idx, gen)` 只取一次计数，释放对称 | ✅ |
| 6 | `fn t(s: arena str) -> str { return s }`（隐式解引用） | 直接形参，适用交接 | ✅ |
| 7 | 返回错误 | 错误值不含视图，调用方不取计数 | ✅ |
| 8 | 某条路径返回字面量 | 调用方仍对全部候选域持有计数 → 其间销毁会误 abort（D-10 ②，已接受） | ✅ 不漏检 |

## 6. D-5：计数上限（IR-M1）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | arena 读者数为 `u32::MAX` 时再派生视图 | abort `BORROW_COUNT_OVERFLOW` | ✅ 不回绕 |
| 2 | handle 读者数为 `u32::MAX - 1` 时 `get()` | 无写者 → 判溢出 → abort | ✅ |
| 3 | handle 写者存在时 `get()` | 先判冲突 → `HandleError.Borrowed`，不进入溢出判断 | ✅ 次序确定 |
| 4 | 返回交接时恰好溢出 | 交接是取计数点之一，同样 abort | ✅ |

## 7. D-6 至 D-10

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| D-6 | 两个模块各自实例化 `handle Vec<i64>` | 链接期合并为同一 ID；`Vec<u8>` 另分配 | ✅ |
| D-6 | 两个动态库共享当前域的句柄表 | next/06 §B.5 范围限制禁止；跨库协议随阶段 4 | ✅（限定范围） |
| D-7 | 含 `Net` 且 `Send` 的帧经 `ctx.spawn` 投到 sim | 接纳点读取目标模式与帧的推导集标记 → `SimForbiddenEffect`；不入队、无等待端、不触发钩子；冷 `Fiber` 按所有权析构 | ✅ |
| D-7 | 被拒的冷 `Fiber` 析构时有无写回 | 能进入 `ctx.spawn` 的 `Fiber` 已满足零借用豁免，没有 `mut` 实参 | ✅ D-1 与 D-7 交叉自洽 |
| D-8 | `catch err { val e2 = err; raise e2 }`（无节点错误） | 平凡复制保留来源 → `RERAISE` | ✅ 修复误判 |
| D-8 | `var e2 = own err; e2 = make_other(); raise own e2` | 覆写杀死来源，右值来自普通函数返回 → `RERAISE_STORED` | ✅ |
| D-8 | `val e = if c { err } else { other }; raise e` | must 规则：一条路径不是本来源 → `RERAISE_STORED` | ✅ |
| D-9 | 嵌套取消：父帧在 `.await g(mut v)` 处被取消 | 父帧 (a′) 等子帧；子帧 (b) 析构局部 → (b′) 写回 `v` → (c) 释放；父帧随后 (b) 析构 `v` 一次 | ✅ 不重复、不遗漏 |
| D-9 | 首步前被取消的冷帧 | 执行 (b′) 写回 | ✅ |
| D-9 | 注销 CAS 失败、按正常完成恢复 | 走正常出口的写回，每个形参恰好一次 | ✅ |
| D-10 ④ | 无线程池宿主上 `s.spawn_parallel(...)` | `default_pool()` 返回 `NoPool`，经 `spawn_parallel` 的 `! TaskError` 传播 | ✅ |
| D-10 ④ | `std.fiber.parallel` 的 `par_map` 等算子也使用默认池 | 这些算子没有签名，无池时的失败通道未写 → **15/D-3 🟡** | 登记 |

## 8. 发现汇总

| 编号 | 级别 | 摘要 | 处置 |
| :--- | :-: | :--- | :--- |
| 15/D-1 | 🟠 | core/03 初稿把按值搬入帧的 `String` 与 > 16B 值算作非借用实参；对非平凡值，按位搬入不转移其拥有的资源，分离后同样悬垂 | 已修：借用实参改为“除 `own`、`TrivialCopy` 与 Static 视图外的全部实参”（core/03 §1.1） |
| 15/D-2 | 🟡 | `Fiber` 经 `own` 形参传入后无法再投递（参数层不能证明豁免），无法写“包一层再投递”的工具函数 | 已接受边界：与闭包参数层同理；需要时在投递点直接构造调用表达式 |
| 15/D-3 | 🟡 | `std.fiber.parallel` 算子无池时的失败通道未写 | 随 `std.fiber.parallel` 签名定稿时补；登记台账 |
