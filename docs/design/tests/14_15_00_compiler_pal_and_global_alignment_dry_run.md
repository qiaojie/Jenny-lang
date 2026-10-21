# 全量语言规范推演 · Step 6：编译器架构（`jennyc`）、跨平台运行期（`Jenny-PAL`）与全卷总纲对齐（分卷 14 / 15 / 00 + 形式化规范全文）纸面推演报告

> **推演方法**：与 Step 1–5 相同，按“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”四步走；场景三另做全卷术语 / 字节数 / 关键字 / 诊断码一致性清扫（脚本化检索 + 人工复核）。
> **推演基线**：HEAD = `3fca840`。前序报告：Step 1（[`02_03_types_and_control_flow_dry_run.md`](./02_03_types_and_control_flow_dry_run.md)）、Step 2（[`04_05_traits_errors_effects_dry_run.md`](./04_05_traits_errors_effects_dry_run.md)）、Step 3（[`07_concurrency_and_fiber_dry_run.md`](./07_concurrency_and_fiber_dry_run.md)）、Step 4（[`06_09_11_spin_and_contracts_dry_run.md`](./06_09_11_spin_and_contracts_dry_run.md)）、Step 5（[`08_10_12_13_ecosystem_and_hotswap_dry_run.md`](./08_10_12_13_ecosystem_and_hotswap_dry_run.md)）。本报告 §7 给出 S1–S6 的跨步汇总与全局修复次序。
> **覆盖范围**：[分卷 14](../design/specs/14_compiler_architecture_and_design.md)（352 行）、[分卷 15](../design/specs/15_cross_platform_runtime_pal.md)（237 行）、[分卷 00](../design/specs/00_index_and_overview.md)（158 行）全量；[形式化规范](../design/specs/JENNY_FORMAL_SPEC_v2.0.md) §1.2、§5.1、§8、§9 全文比对。全卷清扫覆盖 `docs/design/specs/` 下 18 个文件（00–16 与形式化规范）。跨卷碰撞重点查了 [分卷 01](../design/specs/01_memory_and_ownership.md) §6.4、[分卷 02](../design/specs/02_types_and_adt.md) §5（`Any`）、[分卷 03](../design/specs/03_syntax_and_control_flow.md)、[分卷 05](../design/specs/05_errors_and_effects.md)、[分卷 07](../design/specs/07_concurrency_and_fiber.md)、[分卷 16](../design/specs/16_immix_gc_and_managed_heap_architecture.md) §1.2 / §2。
> **严重度约定**：🔴 致命 / 🟠 高危 / 🟡 中低危，含义同 Step 1。凡规范未写、本报告也不替它裁定的地方，一律标为“**待决问题**”。

---

## 0. 核验通过项与旧版残留清扫

| 核验点 | 方法 | 结果 |
| :--- | :--- | :--- |
| 路线图点名残留①：`24B SSO` | 全卷检索 `24B SSO` / `24 字节 SSO` 及变体 | ✅ 0 处；00 第 121 行已写“16 字节四态 SSO” |
| 路线图点名残留②：`*fn[move ptr]` | 全卷检索 `[move ` | ✅ 0 处；00 第 30 行已写 `*fn[own ptr]` |
| 路线图点名残留③：返回局部切片 `[]f32` | 00 第 139 / 156 行 | ❌ 仍在，见 S6-GAP-11 |
| `Core AST` 节点计数 | 14 §4.3 逐项点数 | ✅ `CoreExpr` 15 种（Lit / Var / Unary / Binary / Field / Index / Call / ClosureCall / Cast / Construct / Closure / If / IsPattern / Try / Old）、`CoreStmt` 12 种，与 14 §1.2 / §2 的“15 + 12”一致（是否够用见 S6-GAP-1） |
| PAL 原语计数 | 15 §3 按行点数 5 + 2 + 5 + 6 + 13 + 10 + 7 | ✅ 48 行（第 31 行一行写了两个函数，见 S6-GAP-10） |
| PAL 时钟原语的副作用归类 | 15 原语 01–05 `effects [IO]` ↔ 05 §6.1 | ✅ 一致（也印证了 S4-GAP-2：读时钟属于 `IO`） |
| `raii_weaver` 逆序析构与根句柄释放 | 14 §4.4 ↔ 形式化 §4.2 ↔ 16 §2.1 | ✅ LIFO 与 `jn_gc_handle_release` 一致（出口集合不全见 S6-GAP-2） |
| `Jenny-BoundsProver` | 14 §4.4 ↔ 形式化 §6.3 / §9 `E0711` ↔ 02 §1.3 | ✅ 一致 |
| `PalErrno` 计数 | 15 §1.2 公理三“`-1` ~ `-12`” ↔ 15 §2.1 表 12 行 | ✅ 一致（映射语义问题见 S6-GAP-9） |
| `&T` / `&mut` / `&self` / `let` / `view struct` / `Option<` / `Result<` 残留 | 全卷检索后逐条复核上下文 | ✅ 全部处于否定语境、对照语境或禁用清单（例如 00 第 26 行“免手写 `view struct`”、14 第 192 行禁用表注释） |
| `@meta` 残留 | 全卷检索 | ✅ 0 处 |
| 诊断码“已用未录” | 脚本比对全卷用码与形式化 §9 目录 | ❌ `E0504`（00 / 08 / 09 / 12）、`E0708`（14）、`E0710`（14，目录中是 `W0710`）、`W0712`（05）未入目录，见 S6-GAP-12 |
| 诊断码“已录未用” | 同上 | ℹ️ `E0102`、`E0104`、`E0105`、`E0305`–`E0308` 只在形式化 §9 出现（不构成缺陷，记录备查） |

---

## 1. 场景一：`SurfaceAST → CoreAST → MIR（raii_weaver）→ C99` 端到端降级完备性

### 1.1 场景构造

取前五步推演中用到的语法与运行时钩子，各写一个最小片段，逐个找它在 14 §4.3 `Core AST` 中的落点：

```jenny
pub fn sweep(mut nodes: Vec<^Node>, scope: FiberScope) -> i64 ! SweepError
    effects [Async, AllocGC]
{
    var total: i64 = 0
    for n in nodes {                          // ① 集合遍历（S1-GAP-15 槽位索引脱糖）
        if n.dead {
            continue                          // ② continue
        }
        val w: weak ^Node = n.weak()          // ③ weak ^T 类型
        val r = fetch(n).await catch e {      // ④ .await ⑤ catch 表达式
            raise SweepError.Fetch
        }
        total = total + match r {             // ⑥ match 作为值表达式
            Probe.Hit(v) => v,
            Probe.Miss => 0,
        }
        if total > 1000 {
            break                             // ⑦ break
        }
    }
    return total
}

@tls static g_cache: Vec<^Node> = Vec.new()   // ⑧ @tls static 声明
```

### 1.2 逐项映射

| # | 特性 | 规范来源 | 14 §4.3 中的落点 | 结论 |
| :---: | :--- | :--- | :--- | :--- |
| ① | `for x in coll` | 03；形式化 §4.3 注 2；S1-GAP-15 | 只有 `ForRangeStmt { loopVar, start, end, inclusive }` | ❌ 无集合遍历节点；`UniqueMove` 元素的借用绑定无处表达 |
| ② ⑦ | `break` / `continue`（含 03 第 70 行 `break :outer`） | 形式化 §1.2 第 39 行 | 无 | ❌ |
| ③ | `weak ^T` | 形式化 §8 第 421 行 | `JennyType` 无此变体（`PtrType.storage` 只有 native / arena / gc） | ❌ |
| ④ | `.await` | 07 全卷 | 14 §4.2 的 Pratt 后缀表列出 `e.await`，但 `CoreExpr` 无对应节点 | ❌ `state_machine.ts` 找不到挂起点 |
| ⑤ | `expr catch e { … }` | 05 / 06 / 13 | 无 | ❌ |
| ⑥ | `match` 值表达式 | 00 第 30 行；03 | 只有 `MatchStmt` | ❌ |
| ⑧ | `static` / `@tls static` | 01 / 07 / 16 / 形式化 §9 `E0704` | 无声明级节点（14 §4.3 只给了表达式与语句） | ❌ |
| — | `test "…" { … }` 与单行断言 | 09 §3；形式化 §1.1 第 1 条 | 14 §4.3 去糖表使用 `TestDecl` / `AssertStmt`，二者都不在 12 种 `CoreStmt` 中 | ❌ 自相矛盾 |
| — | `requires` / `ensures` / `invariant` 声明 | 形式化 §6 | 只有 `OldExpr`；契约声明节点未定义 | ❓ |
| — | `val y = own x`、调用实参 `own x` | 形式化 §9 `E0211`；01 | `VarDeclStmt` 无模式字段；`UnaryExpr.op` 无 `Own`；`CoreCallArg` 未给定义 | ❓ |
| — | 模式：结构体 / 元组 / 字面量 / 嵌套 | 02 §5；S1-GAP-3 | `IsPatternExpr.patternKind` 只有 some / none / ok / err / enum_variant / dyn_struct | ❌ |
| — | `literal` 类型 | 02；形式化 §8 第 409 行 | `PrimType.name` 只有 `str` / `String` | ❌ |
| — | `*dyn` / `^dyn` | 04；形式化 §8 第 414 行 | `DynTraitType` 无存储轨道字段 | ❌ |
| — | `@repr(C) union`、`@bits(N)` | 08 §1.2 | 无 | ❌ |
| — | `T.Item` 关联类型投影 | 04（00 第 32 行） | 无 | ❌ |
| — | `mask [...]` 块 | 05 §6.3 | `MaskBlockStmt` | ✅ |
| — | 闭包捕获列表 | 03 §4 | `ClosureExpr` + `CoreCaptureItem { borrow / mut / own / copy }` | ✅ |
| — | `*in(arena)` / `*in(local)` | 01 §5 | `PtrType { storage: "arena", arenaVar }`、`ConstructExpr.allocMode` | ✅ |
| — | `raise` / `return` / `guard … else` | 05；03 | `RaiseStmt` / `ReturnStmt` / `GuardStmt` | ✅（`guard x is P else` 的绑定经 `IsPatternExpr.bindVar` 表达，前提是 S1-PATCH-3） |
| — | 后缀 `!` | 05 | `TryExpr { mode: "unwrap" }` | ✅（语义见 S3-GAP-19） |
| — | `x as T` | 14 §4.3 去糖表 | `CastExpr` | ❌ 形式化 §9 `E0103_FORBIDDEN_RUST_CAST_AS` 明令禁止 `x as T`，14 却把它列为合法表面形式 |

### 1.3 管线顺序推演

按 14 §2 的分层图，`@spin`、类型、验证、单态化的先后是：

| 层 | Pass | 输入依赖 | 推演结论 |
| :--- | :--- | :--- | :--- |
| L2 | `spin_expander.ts`（14 第 59 行，位于 `hir/`） | 需要 `MetaType.of(T).fields()`（06 §1）、`@spin if` 的编译期常量、`T: Trait` 约束 | ❌ 这些信息由 L3 `symbol_table` / `typecheck` 才产生；L2 位于 L3 之前，`@spin fn` 拿不到类型 |
| L3 | `symbol_table.ts` / `typecheck.ts` | 需要已展开的 `@apply` 公开表面（S4-GAP-1） | ⚠️ 与上一行形成环：展开要类型，类型要展开结果 |
| L4 | `verify/*`（所有权、副作用、边界） | 泛型函数体 | ❌ L4 早于 L5 `monomorphize.ts`（14 第 79 行），验证的是**未实例化**的泛型体：`T` 的 `NeedsDrop`、`TrivialCopy`、`ContainsManaged(T)`（形式化 §9 `E0704`）都无法判定 |
| L5 | `raii_weaver.ts`（14 第 80 / 301 行） | 全部控制流出口 | ❌ 出口只列了“词法块退出、`return`、`?`”；未列 `break` / `continue`、`raise`、`guard … else` 分支、`catch` 块、后缀 `!` 的 `panic` 展开、纤程取消（07；S3-GAP-8 / 10）、`.await` 挂起后从未恢复的帧 |
| L5 | `state_machine.ts` | 挂起点 | ❌ 依赖 `.await` 节点，但 `CoreExpr` 无此节点（见 1.2 ④） |

### 1.4 缺陷收敛

#### 🔴 S6-GAP-1：`Core AST` 不封闭，规范已定稿的语法有十余项无降级落点

* **规范原文**：14 第 61 行“仅 15 种 CoreExpr + 12 种 CoreStmt (对表面语法变化 100% 免疫)”；14 第 33 行“只要去糖化为相同的 `Core AST`，后端的……**0 行代码需要修改**”。
* **推演事实**：1.2 表中有 13 项 ❌、2 项 ❓。其中 `break` / `continue`、`.await`、`catch`、`match` 值表达式、集合 `for`、`static` 是前五步每一步都用到的基础语法。14 §4.3 第 279–280 行的去糖目标 `TestDecl` / `AssertStmt` 本身就不在 12 种 `CoreStmt` 中。
* **后果**：“`Core AST` 为后端单一真值源”这一架构前提目前不成立；凡是用到上述语法的程序，`jennyc` 的 C4 阶段都不能按 14 的接口实现。S1-GAP-15（集合遍历借用）、S3-GAP-1 / 7（`.await` 帧）的补丁也找不到挂载点。
* **S6-PATCH-1**：14 §4.3 改为“闭合清单 + 覆盖矩阵”：
  1. `CoreStmt` 增补 `BreakStmt { label? }`、`ContinueStmt { label? }`、`ForInStmt { pattern, iterExpr, mode: "borrow" | "mut" | "own" }`、`AssertStmt`；`CoreExpr` 增补 `AwaitExpr`、`CatchExpr { expr, errBind, handler }`、`MatchExpr`、`OwnExpr`（或 `UnaryExpr.op` 增加 `"Own"`）。
  2. 新增声明级 `CoreDecl`：`FnDecl`（含 `requires` / `ensures` / `effects` / 参数模式）、`StructDecl` / `EnumDecl` / `UnionDecl`、`TraitDecl` / `ImplDecl`、`StaticDecl { tls: bool }`、`TestDecl`、`ErrorDecl`。
  3. `IsPatternExpr` 的 `patternKind` 改为递归 `CorePattern`（字面量 / 结构体 / 元组 / 嵌套 / 通配）。
  4. 在 14 中附“表面语法 → Core 节点”覆盖矩阵，作为 C2 阶段的准出红线；节点计数随之改写，不再承诺“15 + 12”。

#### 🔴 S6-GAP-2：Pass 顺序与类型 / 单态化依赖倒置，`raii_weaver` 出口集合不全

* **规范原文**：14 第 59 行 `spin_expander` 位于 Layer 2；14 第 69–79 行 Layer 4 `verify/` 早于 Layer 5 `monomorphize.ts`；14 第 301 行“在词法基本块退出、`return` 及 `?` 错误传播边处……自动织入 `drop(own self)`”。
* **推演事实**：
  1. `@spin fn` 读取 `MetaType.of(T)` 需要类型信息，而它运行在类型检查之前（与 S4-GAP-6 同源）。
  2. `ownership_checker` 在单态化前对 `fn f<T>(own x: T)` 无法判定 `T` 是否 `NeedsDrop`，所以只能按最坏情况拒绝或放行；`E0704` 对 `T = ^Node` 实例的判定也同样需要单态化之后的类型。规范没有说明验证在泛型体上做（参数化证明）还是在实例上做（重复验证）。
  3. 1.2 例子中的 `continue` / `break` 跳出含 `UniqueMove` 局部的块，`raise` 离开函数，取消信号使帧在 `.await` 处被丢弃：这些边上的 `drop` 都不在织入清单里，结果是泄漏，或者与 S3-GAP-8 / 10 叠加出现双重释放。
* **S6-PATCH-2**：
  1. 管线改为 `parse → desugar → symtab(签名) → spin_expand(类型可查询) → typecheck → verify(泛型体，参数化) → monomorphize → verify(实例化后，仅查实例相关规则：NeedsDrop / ContainsManaged / E0704) → raii_weaver → state_machine → codegen`。展开产物重新进入类型检查，并按 S4-PATCH-1 计入公开表面。
  2. `raii_weaver` 的规范出口集合改写为“**CFG 上所有离开作用域的边**”，并逐项列明：块尾、`return`、`?`、`raise`、`break` / `continue`（含带标签）、`guard … else` 分支、`catch` 处理器入口、`panic` 展开、取消路径（与 S3-PATCH-8 / 10 共用一份取消清理表）。

#### 🟠 S6-GAP-3：`JennyType` 缺少已定稿的类型构造

* **推演事实**：`weak ^T`、`literal`、`*dyn` / `^dyn` 的存储轨道、`union`、`Any`、`T.Item` 关联类型投影都没有对应的 `JennyType` 变体；`PrimType.name` 有 `void`，但规范正文用的是 `()`（形式化 §1）。
* **后果**：`typecheck.ts` 无法给这些表达式挂上 `resolvedType`，C99 生成器也就无法选择 §8 的布局（与 S6-GAP-13 相关）。
* **S6-PATCH-3**：增补 `WeakType`、`LiteralStrType`、`DynTraitType.storage`、`UnionType`、`AnyType`、`AssocProjType { base, traitName, item }`，并与形式化 §8 逐行对应。

#### 🟠 S6-GAP-4：验证器与诊断码的归属区间错误

* **规范原文**：14 第 71 行 `effect_checker`“(E0501-E0505, E0709-E0710)”；14 第 128 行同一文件写“(E0501-E0710)”；14 第 72 行 `deadlock_checker`“(E0705 / E0706 / E0707)”，第 129 行写“(E0705-E0708)”。
* **推演事实**：
  1. 形式化 §9 第 466–469 行中，`E0501`–`E0503` 是导入通配 / 循环依赖 / 能力越权，`E0505` 是 `import c` 授权，都不是副作用推导错误；副作用推导错误属于 Stage 4（`E04xx`），而 14 没有一个检查器认领 `E04xx`。
  2. `E0504` 不在目录（S5-GAP-11）；`E0708` 不在目录（S3-GAP-18）；`E0710` 在目录中是 `W0710`。
  3. `E0704`（`^T` 跨线程）、`E0509`–`E0514`（Dylib）、`E0510`（内建符号）没有检查器认领。
* **S6-PATCH-4**：14 的检查器表改为“检查器 → 形式化 §9 码表行号”的一对一映射，由 `jenny_grammar.spec.ts` 同源生成；码号以 S6-PATCH-12 重排后的结果为准。

#### 🟡 S6-GAP-5：语法规格表与形式化 / 禁用规则互相矛盾

* **推演事实**：
  1. 14 第 29 / 47 行“42 保留字”（实为 53，S1-GAP-7）。
  2. “12 级算符优先级”（14 第 29 / 47 / 161 行），而 `OPERATOR_TABLE`（第 167–187 行）只有 `prec` 1–11 共 11 级，且没有 `is`、`as`、`..` / `..=`、一元前缀与后缀的优先级。
  3. 14 第 33 / 210 / 278 行把 `x as T` 列为合法表面形式，与形式化 §9 `E0103_FORBIDDEN_RUST_CAST_AS` 正面冲突。
* **S6-PATCH-5**：以形式化 §1.4 为准补全优先级表（含后缀、前缀、`is`、范围）；删除 `x as T` 去糖条目，改为 `E0103` 的禁用映射。

---

## 2. 场景二：`std::fs` 读文件 → `Jenny-PAL` → 三平台 C 映射

### 2.1 场景构造

```jenny
pub fn read_head(path: str, mut buf: RawBuf) -> i64 ! FsError
    effects [FileSystem]
{
    val fd = pal::pal_fs_open(path, 0)                    // 原语 19
    guard fd >= 0 else {
        return err(FsError.from_pal(fd))
    }
    val n = pal::pal_fs_read(fd, buf.as_i64_ptr(), buf.cap())   // 原语 20
    pal::pal_fs_close(fd)
    guard n >= 0 else {
        return err(FsError.from_pal(n))
    }
    return n
}
```

### 2.2 逐语句推演

| 步骤 | 规范依据 | 推演 |
| :--- | :--- | :--- |
| 取缓冲区地址 | 15 §1.2 公理二“**`RawBuf` 连续线性内存句柄（`raw_ptr: i64`）**”（第 57 行） | 地址以 `i64` 传递，类型系统看不到它是指针；`buf.as_i64_ptr()` 的名称、结果类型和有效期规范都没有给（与 S5-GAP-3 同构） |
| 读文件 | 15 原语 20（第 167 行）`requires fd >= 0 && raw_ptr != 0 && count >= 0`；实现“将读出的**每个字节展开写入** `((int64_t*)raw_ptr)[i]`” | 读 `count` 字节要写 `8 × count` 字节。若调用方按“字节缓冲区容量”传 `count`（`RawBuf` 在 01 中是字节缓冲），会写出缓冲区末尾 7 / 8 的范围 |
| 副作用 | 原语 20 `effects [FileSystem, Mutate]` | `Mutate` 不在形式化 §5.1 的十一维集合（S2-GAP-5）；写入任意地址本应要求 `Unsafe`，却没有 |
| 打开 / 关闭 | 原语 19 `pal_fs_open(path, mode_flags)`、原语 25 `pal_fs_close(fd)` | ✅ 签名与契约自洽 |
| 错误码 | 15 §2.1 第 86 行 `-11` 同时映射 `EISDIR` 与 `ENOTDIR`，统一为 `FsError.NotADirectory` | 打开目录（`EISDIR`）会报“不是目录”，语义相反 |

### 2.3 缺陷收敛

#### 🔴 S6-GAP-6：PAL 以 `i64` 传递裸地址，契约仅检查非零，按字节展开为 `int64_t` 造成 8 倍越界写

* **规范原文**：15 第 57 行（公理二）；原语 07 / 10 / 14 / 20 / 21 / 30 / 35 / 37–40 / 42–45 / 48 的 `requires raw_ptr != 0`；原语 20 / 21 / 38 的实现说明“每个字节展开写入 `((int64_t*)raw_ptr)[…]`”。15 第 64 行“仅 `std::rt::pal` 允许绑定 `jn_pal_*`……上层模块必须显式 `import std::rt::pal`”。
* **推演事实**：
  1. `i64` 地址绕过了 `*T` / `^T` 的全部所有权与边界规则：任何 `import std::rt::pal` 的模块都能 `pal_fs_read(fd, 0x1000, 4096)`，写到任意地址。
  2. 契约里没有 `count <= capacity(raw_ptr)` 这一条，`Jenny-BoundsProver`（`E0711`）也无从证明。
  3. 原语 20 的字节写到 `int64_t` 槽，与“`RawBuf` 字节缓冲”的通常理解相差 8 倍；即使上层知道这一点，缓冲区也要按 8 倍分配（性能问题，且与“零封送”的说法不符）。
  4. `pal_*` 只标 `effects [FileSystem, Mutate]`，没有 `Unsafe`，所以 `Tapestry.toml` 的 `allow_effects` 沙箱拦不住它（与公理四的说法相反）。
* **S6-PATCH-6**：
  1. 原语签名把 `raw_ptr: i64` 改为 `buf: *[]u8` 或 `c_raw<u8>`（与 S5-PATCH-2 共用类型），`count` 的上界写进契约：`requires count <= buf.len()`。
  2. 删除“每字节展开为 `int64_t`”的实现说明，改为原样字节拷贝；`i64` 数组型输出（`stat`、`accept` 的对端地址）改用 `@repr(C)` 输出结构体。
  3. 仍保留 `i64` 地址形参的原语一律加 `Unsafe`，并只允许 `std::*` 内部模块导入 `std::rt::pal`（业务模块导入报 `E0510`）。

#### 🔴 S6-GAP-7：PAL 无线程创建 / 合流 / TLS / 退出钩子原语，托管堆域与 `WorkStealing` 线程池没有底层支撑

* **规范原文**：15 第 18 行把 `std::thread` 列入 PAL 覆盖范围；15 §3.7 标题“硬件原子指令与 OS 线程同步原语（7 个原语）”，支撑模块含 `os_thread.jni`（第 203 行）；7 个原语为 5 个原子操作、`pal_thread_ctl`（取线程 ID / 核数 / 让出 / 亲和）和 `pal_sync_futex`。16 第 53 / 58 行要求每个 OS 线程持有 `JnGcHeapDomain`，经 `tls_gc_domain` 访问。
* **推演事实**：
  1. 48 个原语中没有 `thread_spawn` / `thread_join` / `thread_detach`，也没有 TLS 槽的分配与读写，更没有线程退出回调。07 的 `WorkStealing` 线程池、16 的每线程堆域、01 / 07 的 `@tls static` 都需要这些能力。
  2. 线程退出时，其 `JnGcHeapDomain`（16 §1.2 第 53 行）的根句柄表与本地块要么交还全局、要么释放，16 未写这一协议；没有退出钩子，这一步无处挂载，线程反复创建会泄漏整个堆域。
  3. `pal_thread_ctl` 的 `op == 0` 在 POSIX 上返回 `pthread_self()` 的位模式，不是内核线程 ID，与 15 第 237 行“返回……真实内核线程 ID”不符；`op == 3` 的 `1ULL << arg` 在 `arg >= 64` 时是 C 未定义行为。
* **S6-PATCH-7**：增补 `pal_thread_spawn(entry: *fn() -> (), stack_size: i64) -> i64`、`pal_thread_join`、`pal_tls_alloc` / `pal_tls_get` / `pal_tls_set`、`pal_thread_at_exit` 四组原语（数目更新为 52 左右，同步改写公理一的计数），并在 16 中写明线程退出时的堆域归还协议；`op == 0` 改为 `gettid()` / `pthread_threadid_np`；`op == 3` 增加 `requires arg >= 0 && arg < 64`，超出范围时改用处理器组 API。

#### 🟠 S6-GAP-8：`pal_sync_futex` 的等待字宽三平台不一致

* **规范原文**：15 原语 48（第 213 行）Windows `WaitOnAddress((volatile void*)raw_ptr, &val, sizeof(int64_t), …)`；Linux `SYS_futex … FUTEX_WAIT_PRIVATE`；macOS `__ulock_wait`。
* **推演事实**：Windows 比较 8 字节；Linux `FUTEX_WAIT` 只比较 32 位字，macOS `UL_COMPARE_AND_WAIT` 也是 32 位（64 位需 `UL_COMPARE_AND_WAIT64` 且受版本限制）。上层 `FutexWord` 若用 `i64`，在 Linux 上只比较低 32 位（小端），高位变化引发的唤醒会丢失，导致死等。地址对齐要求、`val` 截断、返回值（`EAGAIN` 值不符应映射为 `-4` 还是 `0`）均未规定。
* **S6-PATCH-8**：等待字统一为 32 位（`raw_ptr` 指向 4 字节对齐的 `u32`）；`requires` 写入对齐与 `op ∈ {0,1,2}`；写明三平台返回码映射（值不符 → `PAL_ERR_WOULD_BLOCK`，超时 → `PAL_ERR_TIMED_OUT`，被信号打断 → 重试）。

#### 🟠 S6-GAP-9：`PalErrno` 映射存在语义合并与遗漏

* **推演事实**：
  1. 第 86 行 `-11` 把 `EISDIR` 与 `ENOTDIR` 合并为 `FsError.NotADirectory`（见 2.2）。
  2. `EINTR` 没有映射，也没有说明 PAL 层是否自动重试；阻塞的 `read` / `recv` / `futex` 被信号打断时，上层只能收到未定义的负数。
  3. 原语 16 `pal_proc_wait` 的返回值同时承载子进程退出码与负错误码；子进程以负值退出（Windows 上 `exit(-3)` 得到 `0xFFFFFFFD`，截断后即为 `-3`）时与 `PAL_ERR_TIMED_OUT` 无法区分。
  4. 表中引用的 `SyncError` / `NetError` / `FsError` 变体集在 05 与 `library/std` 的 `.jni` 中没有逐一对应的定义位置。
* **S6-PATCH-9**：`-11` 拆为 `PAL_ERR_IS_DIR` / `PAL_ERR_NOT_DIR` 两码；新增 `PAL_ERR_INTERRUPTED`，并规定可重试原语在 PAL 内部重试；`pal_proc_wait` 改为返回 `(status: i64, exit_code: i64)` 二元组；在 05 中给出 `FsError` / `NetError` / `SyncError` 的规范定义。

#### 🟠 S6-GAP-10：PAL 契约与签名层面的其余缺陷

1. **集合外副作用**：原语 07 / 10–12 / 14 / 20 / 30 / 31 / 35 / 38 / 40 / 43–45 标 `Mutate`，不在形式化 §5.1 集合（S2-GAP-5）。
2. **`never` 会返回**：原语 18 `pal_proc_exit(code: i64) -> never`，实现说明“若处于沙盒测试捕获模式则记录 `__jn_last_exit_code = code` **并返回**”。`never` 的调用点之后的代码被编译器视为不可达，一旦实际返回就是未定义行为。
3. **`setenv` 线程不安全**：原语 11 / 12 直接调用 `setenv` / `unsetenv`，POSIX 下与其他线程的 `getenv`（原语 10）并发是数据竞争；契约与副作用都没有体现（建议要求 `Sync` 或规定进程级锁）。
4. **阻塞式睡眠**：原语 05 `Sleep` / `nanosleep` 阻塞 OS 线程；纤程中直接调用会占住整条工作线程（与 07 “`.await` 不阻塞线程”及 S3-GAP-12 相关），规范没有说明纤程版本走哪条路径。
5. **一行两个函数**：原语 31 把 `pal_fs_chmod` 与 `pal_fs_listdir` 写在同一行，共用一个 `effects` 与一个空契约；“48 原语”的计数因此实为 49 个函数。
6. **操作码无约束**：原语 41 `ctl_op`、44 `op`、47 `op`、48 `op` 都没有 `requires op ∈ {…}`；越界值的行为未定义。
* **S6-PATCH-10**：逐条修订：`Mutate` 按 S2-PATCH-5 处理；原语 18 拆为 `pal_proc_exit -> never`（不返回）与测试桩 `pal_proc_exit_capture -> ()`；原语 11 / 12 标注“仅允许在单线程初始化期调用”或由 PAL 内部加锁；原语 05 注明仅供线程使用，纤程走 07 的定时器；原语 31 拆为两行，计数改为 49 或合并其他原语；所有多路复用原语补 `requires op` 范围。

---

## 3. 场景三：分卷 00 旗舰示例复核与全卷一致性清扫

### 3.1 旗舰示例 `audio_weaver`（00 第 64–158 行）逐行推演

00 第 62 行称这段代码“完整呈现了我们在 10 大模块中敲定的 AI 原生规范”。它是读者和 AI 生成器最先看到的范例，因此按现行规则逐行核对：

| 行 | 代码 | 违反的规则 | 结论 |
| :--- | :--- | :--- | :--- |
| 67 | `import c "samplerate.h" as libsr` | 08 §1 已改为 `@extern_c` 白盒绑定；形式化 §9 `E0505`：未获 `Unsafe` 授权的业务模块直接写 `import c` 即报错；示例未给 `Tapestry.toml` | ❌（S5-GAP-6 同项） |
| 72–75 | `target: MetaType`、`target.fields()`、`usize` | 06 的现行 API 两套并存（S4-GAP-14）；`usize` 不在形式化 §1 标量表（S1-GAP-1） | ⚠️ |
| 83–84 | `"…" + $(n).to_string() + …` 在 `pub fn memory_profile(self) -> String` 中 | 字符串拼接分配堆内存，函数未声明 `effects [AllocNative]`（05 §6.1） | ❌ |
| 90 | 注释“自动生成 64 位防碰撞码” | 05 第 59 行与形式化 §8 均为 `TypeHash32`（32 位） | ❌ |
| 100–101 | `*mut c_raw<f32>`、`length: usize` | `*mut` 不是 Jenny 语法（形式化 §1.2 无 `mut` 指针修饰）；`usize` 同上 | ❌ |
| 105–107 | `fn drop(own self) { if self.samples != null { libsr.free_buffer(…) } }` | `null` 不是字面量（关键字是 `none`）；`drop` 内调用 FFI 却无 `Unsafe`，规范也未规定 `drop` 可声明哪些副作用 | ❌ |
| 113–116 | `FrameWindow` 含 `[]f32` 字段，“自动推导为栈绑定视图” | 与 S1-GAP-3（借用绑定）、S3-GAP-7（帧内视图）同源；本身合规 | ✅ |
| 122 | `^TrackNode` 中持有 `raw_frame: *PcmFrame` | 16 允许托管对象持有独占字段（`E0208` 只禁止移出），合规 | ✅ |
| 128 / 135 | `samples.len > 0`、`samples.len.as<f32>()` | 其他各卷与 15 第 139 行都写作方法 `key.len()` | ❌ 两种写法并存 |
| 139 / 156 | `pub fn process_tracks(nodes: []*PcmFrame, ratio: f64) -> []f32 ! AudioError`，返回 `resampled_peaks` | 返回视图的 `Origin` 必须 ⊆ 形参 ∪ `Static`（形式化 §4、`E0207`）；`resampled_peaks` 来自 `collect()` 新建的局部集合，返回其切片即悬垂 | ❌ **路线图点名残留③仍在** |
| 143–146 | 闭包体内直接引用 `nodes`、`ratio`，没有捕获列表 | 03 §4.1“零隐式捕获”：未写 `[...]` 的闭包引用外层变量报 `E0212`（形式化 §9） | ❌ |
| 146 | `fn(frame: *PcmFrame) -> f32 => { … return … }` | 03 第 90 行的 `=>` 是单表达式闭包形式；`=>` 后接含 `return` 的语句块是否合法，规范未定义 | ⚠️ |
| 148 | `frame.length.as<i32>()` | 收窄转换。02 第 13 行允许用显式 `.as<T>()`（或 `.try_as<T>()?`）做有损窄化，但形式化 §9 `E0103` 的说明写“必须使用无损拓宽或 `std::prim::cast`”，两处说法不同 | ⚠️ |
| 148 | `libsr.src_simple_check(…)` 在 `par_map` 的工作线程上执行 | `par_map` 闭包需满足 `Send`；FFI 调用的线程安全性未声明（S3-GAP-1） | ⚠️ |

#### 🟠 S6-GAP-11：总纲旗舰示例有 8 处违反现行规则，路线图点名残留③未清

* **推演事实**：上表 ❌ 8 处、⚠️ 4 处。其中“返回局部切片”（第 139 / 156 行）是路线图明确要求清除的残留；`null`、`*mut`、`usize`、隐式捕获、缺少 `AllocNative` 都是本系列前五步已经列为错误的写法。
* **后果**：00 是规范入口，AI 生成器会照抄这段代码；示例与正文冲突时，读者无法判断以哪个为准。
* **S6-PATCH-11**：在所有前序补丁落地后重写示例（放在全局修复的最后一批），并加入 CI 检查：00 中的 `jenny` 代码块必须能通过 `jennyc check`。参考骨架如下（只示意签名层面的修正）：

```jenny
pub fn process_tracks(nodes: []*PcmFrame, ratio: f64) -> Vec<f32> ! AudioError
    effects [Async, Parallel, AllocNative, Unsafe]
{
    val peaks = fiber::scope(fn[nodes, ratio](s: FiberScope) -> Vec<f32> ! AudioError {
        val job: Fiber<Vec<f32> ! AudioError> = s.spawn(fn[nodes, ratio]() -> Vec<f32> ! AudioError {
            return nodes
                |> par_map(fn[ratio](frame: *PcmFrame) -> f32 {
                    val code = sr::src_simple_check(frame.samples.as_raw_ptr(), frame.length.as<i32>(), ratio)
                    if code == 0 {
                        return 1.0
                    }
                    return 0.0
                })
                |> collect()
        })
        return job.join().await?
    }).await?
    return peaks
}
```

> 注：捕获列表写法 `fn[a, b](…)` 取自 03 §4.1 与形式化 §9 `E0212`；`sr` 指 08 §1 `@extern_c` 白盒绑定生成的模块，`length` 字段的类型按 S1-PATCH-1 改为 `i64`；返回类型由 `[]f32` 改为拥有所有权的 `Vec<f32>`，消除悬垂视图。此处只示意签名层面的修正。

### 3.2 全卷一致性清扫

#### A. 关键字与字面量

| 项 | 形式化 §1.2 | 全卷实际 | 结论 |
| :--- | :--- | :--- | :--- |
| 关键字总数 | 声称 42 个 | 表中实列 53 个（S1-GAP-7）；00 第 11 行、14 第 29 / 47 行重复“42” | ❌ |
| `catch` | 不在表中 | 05、06、13 的表达式语法使用 | ❌ 漏列 |
| `quote` | 不在表中 | 06、00 第 79 行使用 | ❌ 漏列（或明确为上下文关键字） |
| `static` | 不在表中 | 01、07、16（`@tls static`）、形式化 §9 `E0704` 使用 | ❌ 漏列 |
| `union` | 不在表中 | 08 §1.2、12 使用 | ❌ 漏列 |
| `copy` | 不在表中 | 03 / 14 捕获模式 `copy` 使用 | ❌ 漏列（或明确为捕获列表内的上下文关键字） |
| `mod` | 不在表中 | 12（`pub mod`）使用，且无文法（S5-GAP-11） | ❌ |
| `null` | 不是字面量（空值为 `none`） | 全卷 72 处，含 00 第 106 行、PAL / FFI 说明文字 | ❌ 代码块中应全部改为 `none` 或 `c_raw.null()`；说明文字中的 C `NULL` 可保留 |
| 运算符优先级 | 形式化 §1.4 | 00 第 11 行、14 第 29 / 47 / 161 行称“12 级”，`OPERATOR_TABLE` 实列 11 级 | ❌（S6-GAP-5） |

#### B. 字节尺寸与 ABI 布局

| 实体 | 形式化 §8 | 其他分卷 | 结论 |
| :--- | :--- | :--- | :--- |
| `String` | 16 B 四态 SSO | 00 第 121 行、02、10、13 | ✅ |
| `literal` | 16 B，常驻块头 8 B | 13 §2.2 | ✅ |
| `[]T` | 16 B | 00 第 28 行 | ✅ |
| `Array<T>` / `Vec<T>` | 16 B / 24 B | 00 第 28 行 | ✅（长度字段 `usize` / `i64` 不一致见 S1-GAP-1） |
| `str` | 16 B | 02 的 62 + 2 位长度划分 | ⚠️ S1-GAP-9 |
| `dyn Trait` | 16 B 胖指针；VTable `type_id = [PkgHash32｜TypeHash32]`，含 `drop_fn` | 04、14 第 79 行 | ✅（`^dyn` 句柄形态见 S2-GAP-3） |
| `*fn` / `fn` 闭包 | 24 B / 16 B，`call_fn` / `drop_fn` 为裸代码指针 | 03、13 | ✅（热替换问题见 S5-GAP-13） |
| `weak ^T` | 8 B `{ handle_idx, gen }` | 16 第 54 行 | ✅ |
| `^T` | **无对应行** | 01 第 329 行、05 第 83 行、07 第 23 行、16 第 247 行写 4 B 根句柄；16 第 54 / 81 / 106 / 445 行与形式化第 136 行写堆内 8 B Immix 裸指针（“三档 `^T` ABI”） | ❌ §8 缺行，且两种尺寸使用场合未在 §8 界定 |
| `*T` / `*in(arena) T` | 无对应行 | 01 §5 | ❌ |
| `enum` / `union` / `CStr` | 无对应行 | 02 / 08 | ❌（S1-GAP-8、S5-GAP-1） |
| `T ! E` | “16 B（标量）” | 13 第 76 行“固定 16 B” | ❌ 对非标量 `T` 的尺寸，二者说法不同 |
| `Error` | 16 B | 00 第 34 行、05 | ✅ |
| `ErrorPayloadScratch` | 256 B（4 槽） | 00 第 34 行、05 | ✅（并发问题见 S2-GAP-2、S3-GAP-11） |
| `TraceFrame` / `ErrorTrace` | 8 B / 128 B | 05、10 | ✅ |
| `Shared<T, Mode>` | 8 B 指针，头部 `[strong_rc｜weak_rc]` | 07、16 | ⚠️ 头部无 `drop_fn` 字段，跨动态库析构入口未定义（S5-GAP-13） |
| `JnGcHeader` | 8 B，`type_idx: u16` | 16 第 175 行 | ⚠️ 16 位类型表上限 65 536，规范未说明溢出处理；热替换问题见 S5-GAP-13 |
| `Any` | `{ kind: u32 (Null/Bool/Int/Float/Str/Ptr/Extern), type_hash: u32, payload: u64 }` | 02 第 428–432 行：`{ kind: AnyKind (u32), aux: u32, payload: u64 }`，`kind` 为 Null / Bool / Int / Float / Str / **List / Map** / Extern（0–7），`Extern` 用 `aux` 携带 `runtime_id` | ❌ 变体集（`Ptr` vs `List` / `Map`）与第二字段语义（`type_hash` vs `aux`）都不一致 |

#### C. 诊断码

| 类别 | 内容 | 出处 |
| :--- | :--- | :--- |
| 用了但不在 §9 目录 | `E0504`（四种含义） | 00 第 48 行（语义版本）、08、09、12 |
| | `E0708` | 14 第 129 行 |
| | `E0710`（目录中为 `W0710`） | 14 第 71 / 128 行 |
| | `W0712` | 05 |
| 一码多义 | `E0501`：通配导入 **或** 缺配对文件 | 形式化 §9 第 466 行把两种错误塞进同一码；12 内部又分别使用 |
| | `E0106` | 形式化内部两处含义不同 |
| | `E0402` | 08 第 89 行的 JSON 码名与形式化 §9 不符（S5-GAP-6） |
| 名称与目录不一致 | `E0509_SEMVER_BEHAVIORAL_REGRESSION` | 12 第 189 行；形式化 §9 第 470 行只列号不列名 |
| 无检查器认领 | `E04xx`、`E0509`–`E0514`、`E0704` | 14 §2（S6-GAP-4） |
| 阶段缺号 | Stage 6、Stage 8 | 形式化 §9 目录无这两段 |
| schema 不一致 | 形式化 §9 `{ code, line, token, message, fix_recipe }`；08 第 89 行 JSON 字段名不同 | S5-GAP-6 |
| 本系列提议的新码（均为提议） | `E0310`–`E0312`（S4）、`E0404`、`E0515`（S5） | 待用户裁定后再进目录 |

#### D. 术语、副作用标签与状态标注

| 项 | 不一致内容 | 出处 |
| :--- | :--- | :--- |
| 集合外副作用标签 | `Mutate`（19 处，05 / 06 / 09 / 15）、`FFI`（08）、`AllocRegion` | 形式化 §5.1 第 344 行只有 11 维（S2-GAP-5） |
| 回收策略 | 00 第 26 行“可插拔 Immix GC / ARC”；08 第 131 行 `gc_strategy = "immix" \| "rc"` | 01 第 325 行、16：唯一的 Immix + `HEAP_STATE` 方案，不可插拔 |
| `RC` / `ARC` 称谓 | 同一机制在 00 / 08 / 16 中分别称 ARC、RC、`root_rc` | 建议统一为“根句柄计数（`root_rc`）” |
| 错误构造大小写 | `err(...)` / `ok(...)` 与 `Err` / `Ok` 混用 | 05 与示例文本 |
| 集合类型命名 | `Array` / `Map` vs `Vec` / `HashMap` | 10 / 12 / 02（S5-GAP-12） |
| 代码围栏标签 | `jenny` 与旧名混用 | 10（S5-GAP-12） |
| 模块数 | 00 第 62 行“10 大模块” | 实际分卷 00–16 共 17 卷 |
| `import c` | 00 第 40 行“内置 `libclang` 零胶水 `import c`” | 08 已改为 `@extern_c` 白盒绑定 |
| 分卷状态标签 | 06、10 标 v1.0；13 标 v0.2-draft；其余标 v2.0 | 13 是草案，却定义了规范性诊断码 `E0511`–`E0514`（形式化 §9 第 472 行已收录） |
| Wasm 后端状态 | 00 第 40 行与 08 §2 写作已定稿的规范 | 14 §6 第 352 行：WasmGC 后端在 `Phase C5` 才交付 |

#### 🟠 S6-GAP-12：全局诊断码目录不是单一真值源

* **推演事实**：见 C 表。形式化 §9 声称是“单一事实真值源”，但有 4 个码被分卷使用而未收录、至少 3 个码一码多义、2 个阶段缺号、两种 JSON schema 并存；14 的检查器区间与目录不对应。
* **S6-PATCH-12**：一次性重排：①一码一义（`E0501` 拆为 `E0501_WILDCARD_IMPORT_FORBIDDEN` 与提议的 `E0515_UNPAIRED_MODULE`；`E0504` 四义分别归入 `E0509` 或新号；`E0106` 拆分）；②把 `E0708`、`W0712` 收录，`E0710` 统一为 `W0710`；③统一 JSON schema 为形式化 §9 的五字段；④由 `jenny_grammar.spec.ts` 生成码表，分卷只引用不定义。此补丁合并 S5-PATCH-11 与 S6-PATCH-4。

#### 🟠 S6-GAP-13：形式化 §8 布局表缺行且与分卷冲突

* **推演事实**：见 B 表。`^T`（4 B 根句柄 vs 8 B 堆内指针）、`*T`、`enum`、`union`、`CStr` 无行；`T ! E` 与 13 说法不同；`Any` 的变体集与字段语义两处不一致；`JnGcHeader.type_idx` 的上限未说明。
* **S6-PATCH-13**：§8 补齐“三档 `^T` ABI”（栈上根句柄 4 B、堆内字段 8 B、跨线程禁止），补 `*T` / `enum` / `union` / `CStr` 行；`T ! E` 写明“标量 16 B，非标量按 `max(sizeof T, 16) + 判别字`”或采用间接载荷；`Any` 以 02 为准改写 §8（或反之），二者择一后同步；`type_idx` 写明 16 位上限与溢出诊断。

#### 🟡 S6-GAP-14：关键字与术语漂移

* **推演事实**：见 A 表与 D 表。漏列关键字 6 个（`catch` / `quote` / `static` / `union` / `copy` / `mod`），`null` 在代码中出现 72 处；`Mutate` / `FFI` / `AllocRegion` 不在副作用集；Immix / ARC / RC 称谓混乱；`Err` / `err` 大小写混用；`Array` / `Map` 命名与围栏标签不统一。
* **S6-PATCH-14**：关键字表重新点数并区分“保留关键字 / 上下文关键字”；全卷代码块中的 `null` 替换为 `none`；术语表附在 00 末尾，供 CI 检查。

#### 🟡 S6-GAP-15：交付状态措辞与规范效力不符

* **推演事实**：00 第 40 行与 08 §2 把 Wasm 双轨映射写成已定稿规范，而 14 第 352 行把 WasmGC 后端排在 `Phase C5`；13 标为 v0.2-draft，其诊断码却已进入形式化 §9；06、10 仍标 v1.0；00 第 62 行称“10 大模块”。
* **S6-PATCH-15**：每卷头部统一“规范版本 / 实现阶段 / 效力（规范性、草案、信息性）”三栏；草案分卷的诊断码在目录中标注“草案”。

---

## 4. 与 Step 1 – Step 5 缺陷的依赖关系

| 本步缺陷 | 依赖的前序缺陷 | 依赖性质 |
| :--- | :--- | :--- |
| S6-GAP-1 | S1-GAP-14 / S2-GAP-7（文法缺项）、S1-GAP-15（集合遍历）、S3-GAP-1 / 7（`.await` 帧）、S1-GAP-3（借用绑定） | `Core AST` 节点要承载这些补丁的语义，应与文法补丁同批定稿 |
| S6-GAP-2 | S4-GAP-1 / 6（`@spin` 分层与公开表面）、S3-GAP-8 / 10（取消路径）、S1-GAP-12（`NeedsDrop`）、S2-GAP-6（字典描述符） | Pass 顺序决定展开、验证与析构织入能否拿到所需信息 |
| S6-GAP-3 | S1-GAP-8、S2-GAP-3、S5-GAP-1 | 新增类型变体须与 §8 布局行一一对应 |
| S6-GAP-4 | S3-GAP-18 / 25、S5-GAP-11 | 码表重排后统一改写检查器区间 |
| S6-GAP-5 | S1-GAP-7 | 关键字计数 |
| S6-GAP-6 | S5-GAP-2 / 3（FFI 地址与裸指针借出）、S2-GAP-5（副作用集） | PAL 与 `@extern_c` 共用地址类型与 `Unsafe` 规则 |
| S6-GAP-7 | S3-GAP-2（线程池 / 堆域）、S3-GAP-12（阻塞调用） | 线程原语是 07 / 16 运行时模型的底座 |
| S6-GAP-8 | S3-GAP-12 / 13 | `OsMutex` / `OsCondvar` 建立在 futex 之上 |
| S6-GAP-9 | S2 错误类型定义 | `FsError` 等变体集需在 05 中落地 |
| S6-GAP-10 | S2-GAP-5、S3-GAP-12 | `Mutate` 与阻塞睡眠 |
| S6-GAP-11 | 全部前序补丁 | 示例重写放在最后 |
| S6-GAP-12 | S2-GAP-10、S3-GAP-18、S5-GAP-11 | 合并执行 |
| S6-GAP-13 | S1-GAP-1 / 8 / 9、S2-GAP-3、S5-GAP-1 / 13 | 布局表补行 |
| S6-GAP-14 | S1-GAP-7、S2-GAP-5、S5-GAP-6 / 12 | 术语清扫 |
| S6-GAP-15 | S5-GAP-5 / 17 | 状态标签 |

---

## 5. 缺陷汇总表（S6-GAP-1 ~ S6-GAP-15）

| ID | 严重度 | 位置 | 摘要 | 修复方向 |
| :--- | :---: | :--- | :--- | :--- |
| S6-GAP-1 | 🔴 | 14 §4.3 | `Core AST` 不封闭：`break` / `continue`、`.await`、`catch`、`match` 值表达式、集合 `for`、`static`、`weak ^T`、`TestDecl` / `AssertStmt` 等无节点 | PATCH-1：补节点与 `CoreDecl`，附覆盖矩阵 |
| S6-GAP-2 | 🔴 | 14 §2 / §4.4 | `@spin` 早于类型检查、验证早于单态化；`raii_weaver` 出口只有块尾 / `return` / `?` | PATCH-2：重排管线，双阶段验证；出口改为 CFG 全部离开边 |
| S6-GAP-3 | 🟠 | 14 §4.3 `JennyType` | 缺 `weak ^T`、`literal`、`dyn` 存储轨道、`union`、`Any`、关联类型投影 | PATCH-3 |
| S6-GAP-4 | 🟠 | 14 §2 / §3 | 检查器的诊断码区间与形式化 §9 不符，两处自相矛盾；`E04xx`、`E0704`、`E0509`–`E0514` 无检查器认领 | PATCH-4（并入 PATCH-12） |
| S6-GAP-5 | 🟡 | 14 §3 / §4.2 | “42 保留字”“12 级优先级”（实为 11 级）；`x as T` 去糖与 `E0103` 冲突 | PATCH-5 |
| S6-GAP-6 | 🔴 | 15 §1.2 公理二 / 四、§3 | `raw_ptr: i64` 绕过所有权与边界；契约仅 `!= 0`；每字节展开为 `int64_t` 致 8 倍越界写；无 `Unsafe` | PATCH-6：类型化缓冲区 + 容量契约 + `Unsafe` + 导入白名单 |
| S6-GAP-7 | 🔴 | 15 §3.7；16 §1.2 | 无线程创建 / 合流 / TLS / 退出钩子原语，每线程堆域与线程池无底座；线程 ID 与亲和度实现有误 | PATCH-7：增补四组原语与堆域归还协议 |
| S6-GAP-8 | 🟠 | 15 原语 48 | futex 等待字宽 Windows 8 字节、Linux / macOS 4 字节 | PATCH-8：统一 32 位 |
| S6-GAP-9 | 🟠 | 15 §2.1 | `EISDIR` / `ENOTDIR` 合并、`EINTR` 缺失、退出码与错误码碰撞、错误类型无定义处 | PATCH-9 |
| S6-GAP-10 | 🟠 | 15 §3 | `Mutate`；`never` 会返回；`setenv` 线程不安全；睡眠阻塞线程；一行两函数；操作码无约束 | PATCH-10 |
| S6-GAP-11 | 🟠 | 00 第 64–158 行 | 旗舰示例 8 处违规，含路线图点名的返回局部切片 | PATCH-11：最后重写并入 CI |
| S6-GAP-12 | 🟠 | 形式化 §9；全卷 | 诊断码目录不是单一真值源（未收录、一码多义、缺阶段、两种 schema） | PATCH-12 |
| S6-GAP-13 | 🟠 | 形式化 §8；02 / 13 / 16 | 布局表缺 `^T` / `*T` / `enum` / `union` / `CStr`；`T ! E`、`Any` 冲突 | PATCH-13 |
| S6-GAP-14 | 🟡 | 全卷 | 关键字漏列 6 个、`null` 72 处、集合外副作用标签、回收策略与命名漂移 | PATCH-14 |
| S6-GAP-15 | 🟡 | 00 / 06 / 08 / 10 / 13 / 14 | 交付状态与规范效力表述不一致 | PATCH-15 |

**统计**：🔴 4 项（S6-GAP-1 / 2 / 6 / 7），🟠 8 项（S6-GAP-3 / 4 / 8 / 9 / 10 / 11 / 12 / 13），🟡 3 项（S6-GAP-5 / 14 / 15），合计 15 项。

---

## 6. 本步结论

1. **主干通过的部分**：路线图点名的三项残留中两项（`24B SSO`、`*fn[move ptr]`）已清除；`Core AST` 与 PAL 的计数说法与各自正文一致；`raii_weaver` 的 LIFO 析构、`Jenny-BoundsProver`、PAL 时钟的副作用归类与形式化一致；`&T` / `let` / `view struct` / `@meta` 等旧语法在全卷只出现在否定语境中。
2. **编译器架构的两项致命缺陷**都在“14 能不能按自己的接口实现”这一层：`Core AST` 不覆盖已定稿的语法（S6-GAP-1），Pass 顺序让展开与验证拿不到所需的类型信息（S6-GAP-2）。它们不影响语言语义本身，但决定前五步所有补丁在 `jennyc` 中有没有落脚点，所以排在全局修复的第一批。
3. **PAL 的两项致命缺陷**是安全与完备性问题：`i64` 地址让 48 个原语中的大部分成为不受检查的写入口（S6-GAP-6）；缺少线程与 TLS 原语，使 07 / 16 的运行时模型在 PAL 层没有实现路径（S6-GAP-7）。
4. **全卷清扫**的结论是：字节尺寸大体一致，主要缺口在 §8 漏行（`^T` 三档 ABI 最突出）与 `Any` 的两处描述冲突；诊断码与关键字是漂移最严重的两类，适合在一次集中修订中由单一生成源解决。

---

## 7. S1–S6 跨步汇总与全局修复次序

### 7.1 各步严重度统计

| 步骤 | 报告 | 🔴 | 🟠 | 🟡 | 合计 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Step 1 | [02 / 03 类型与控制流](./02_03_types_and_control_flow_dry_run.md) | 3 | 7 | 5 | 15 |
| Step 2 | [04 / 05 Trait、错误与副作用](./04_05_traits_errors_effects_dry_run.md) | 2 | 6 | 5 | 13 |
| Step 3 | [07 并发与纤程](./07_concurrency_and_fiber_dry_run.md) | 7 | 9 | 9 | 25 |
| Step 4 | [06 / 09 / 11 元编程与契约](./06_09_11_spin_and_contracts_dry_run.md) | 3 | 7 | 5 | 15 |
| Step 5 | [08 / 10 / 12 / 13 生态与热替换](./08_10_12_13_ecosystem_and_hotswap_dry_run.md) | 5 | 9 | 3 | 17 |
| Step 6 | 本报告（14 / 15 / 00 与全卷对齐） | 4 | 8 | 3 | 15 |
| **合计** | | **24** | **46** | **30** | **100** |

全部 🔴 编号：S1-GAP-3 / 12 / 15；S2-GAP-1 / 2；S3-GAP-1 / 7 / 8 / 9 / 10 / 11 / 16；S4-GAP-1 / 2 / 3；S5-GAP-1 / 7 / 8 / 13 / 14；S6-GAP-1 / 2 / 6 / 7。

### 7.2 全局修复次序（按依赖分批）

排序原则：先修其他补丁要引用的东西（编号、文法、核心演算），再修内存安全，再修一致性与运行时，最后清理文档。同一批内可以并行。

| 批次 | 主题 | 包含的缺陷 | 理由 |
| :---: | :--- | :--- | :--- |
| **0** | 编号与单一真值源（纯文档，语义风险为零） | S6-GAP-12（合并 S5-GAP-11、S6-GAP-4、S3-GAP-18、S2-GAP-10 的编号部分）；S6-GAP-14 的关键字表部分与 S1-GAP-7；S6-GAP-13 的 §8 表格框架与 S1-GAP-8 | 后续每个补丁都要引用诊断码、关键字和布局行，先把码号定下来，避免补丁之间互相改号 |
| **1** | 核心演算与文法 | S1-GAP-3（借用绑定）、S1-GAP-12（`TrivialCopy` / `NeedsDrop`）、S1-GAP-15（集合遍历）、S1-GAP-1（长度类型）、S2-GAP-5（副作用全集，同时裁定 `Mutate` / `FFI` / `AllocRegion`）、S1-GAP-14 + S2-GAP-7（文法缺项）、S6-GAP-1（`Core AST` 封闭，与文法同批） | 第 2–4 批的所有内存安全补丁都以这些定义为前提 |
| **2** | 内存安全致命项 | S2-GAP-1、S2-GAP-2、S3-GAP-1、S3-GAP-7、S3-GAP-16、S3-GAP-8 / 9 / 10、S3-GAP-11、S4-GAP-3、S5-GAP-1、S6-GAP-6 | 都会导致悬垂、双重释放或任意地址写；依赖第 1 批的借用与析构定义 |
| **3** | 防火墙、哈希与构建一致性 | S4-GAP-1、S4-GAP-2、S5-GAP-7、S5-GAP-8、S6-GAP-2；同批带上前置的 🟠 S4-GAP-6、S4-GAP-7、S2-GAP-6 | 公开表面、切面副作用、缓存键与 Pass 顺序互相牵连，必须一起定稿 |
| **4** | 运行时底座与热替换 | S6-GAP-7（带 S3-GAP-2）、S5-GAP-13、S5-GAP-14（带 S4-GAP-4） | 依赖第 2 批的错误载荷与取消路径；13 脱离草案前必须完成 |
| **5** | 其余 🟠（按分卷归并） | 02 / 03：S1-GAP-2 / 4 / 5 / 6 / 10；04 / 05：S2-GAP-3 / 4 / 8；07：S3-GAP-3 / 4 / 12 / 13 / 17 / 19 / 20；06 / 09 / 11：S4-GAP-5 / 8 / 9 / 10；08 / 10 / 12 / 13：S5-GAP-2 / 3 / 4 / 5 / 9 / 10 / 15 / 16；14 / 15 / 全卷：S6-GAP-3 / 8 / 9 / 10 / 13 | 每组只改本组分卷，可并行审阅 |
| **6** | 🟡 文档、示例与总纲 | S1-GAP-8 / 9 / 11 / 13（S1-GAP-7 已在第 0 批）；S2-GAP-9 / 11 / 12 / 13；S3-GAP-5 / 6 / 14 / 15 / 21 / 22 / 23 / 24 / 25；S4-GAP-11 / 12 / 13 / 14 / 15；S5-GAP-6 / 12 / 17；S6-GAP-5 / 14 / 15；最后是 🟠 S6-GAP-11（00 旗舰示例重写，需等全部规则定稿） | 示例与措辞随前面各批的裁定同步改写；00 示例放到最后并接入 CI 校验 |

> 说明：第 0 批中 S1-GAP-8 只做“§8 补行”的表格框架，具体尺寸在第 1 / 2 批裁定后填写；S2-GAP-10 的“`E0509` 判定规则”属于语义内容，留在第 3 批与 S5-GAP-9 一起处理，第 0 批只处理其编号。第 6 批出现的 S1-GAP-8 指其余的文档部分。

### 7.3 总体结论

1. 六步推演共确认 **100 项缺陷**（🔴 24 / 🟠 46 / 🟡 30）。致命项集中在三处：**借用、析构与内存安全**（S1–S3 的 12 项，加上 S4-GAP-3、S5-GAP-1、S6-GAP-6，共 15 项），**哈希与构建一致性**（S4-GAP-1 / 2、S5-GAP-7 / 8，共 4 项），**运行时底座与编译器落地**（S5-GAP-13 / 14、S6-GAP-1 / 2 / 7，共 5 项）。
2. 跨步来看，有三条主线贯穿多份报告：
   * **单一真值源失效**：关键字、诊断码、布局表、副作用集在形式化规范与分卷之间都有漂移（S1-GAP-7、S2-GAP-5、S5-GAP-11、S6-GAP-12 / 13 / 14）。
   * **“哈希相同 ⇒ 语义相同”假设过强**：从 `@apply` 公开表面（S4-GAP-1）到缓存键（S5-GAP-8）再到热替换握手（S5-GAP-14），都少算了泛型实例、切面、错误变体与不变量。
   * **析构出口不完整**：取消路径（S3-GAP-8 / 10）、变参包（S4-GAP-3）、`raii_weaver` 出口集合（S6-GAP-2）与热替换存活对象（S5-GAP-13）都是“某条离开路径没有织入析构”。
3. 按路线图约定，本系列六份报告**均未修改任何规范分卷**。用户逐项确认裁定后，建议按 7.2 的批次推进，每批修订完成后再做一次局部纸面复审。
