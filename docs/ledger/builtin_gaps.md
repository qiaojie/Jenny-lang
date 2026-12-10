# 内建底座（`library/builtin/`）缺口台账（`BGxx`）

> **定位：** 汇总并持续追踪推进标准库（`library/std/`）与真实编码过程中暴露的语言内建底座（`library/builtin/*.jni`、`compiler/runtime/jrt.ts` 及对应检查器/后端）能力缺口（编号前缀 `BGxx`），由 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项自动守卫。
> **单一真值源纪律：** 所有内建类型、方法、算符与自动标记均以 `library/builtin/*.jni` 与 [`10_builtins_registry.md`](../design/specs/reference/17_builtins_registry.md) 为真值源，落地缺口时须严格走 [`spec_change_sop.md`](../rules/spec_change_sop.md)（提案/拍板 → 规范与 `.jni` 真值 → `builtin-sync` → 检查器/`jrt`/语料同批切换），禁止直接手改 `*.gen.ts`。
> **跨条目统一签名铁律（2026-12-01 用户确认）：**
> 1. **尺寸与下标全线统一 `isize`**：所有新增内建与标准库 API 的长度（`len`）、容量（`cap`）、下标（`idx` / `i` / `j`）、字节偏移与计数返回值一律采用有符号 **`isize`**（非负返回值配 `ensures result >= 0`，查找未命中返回 **`isize?`**，严禁 `-1` 魔数或 `usize` 无符号下溢回绕）；
> 2. **`usize` 的唯一边界**：严格限制于底层 ABI / 内存物理布局查询（如 `sizeof<T>() -> usize`、`alignof<T>() -> usize`、原始地址位宽），绝不进入容器、切片或字符串接口。
> **新增缺口维护指南：**
> - 后续发现新缺口时，按递增编号 `BG<N>` 同步在下方 `## 总览` 末尾补一行，并在 `## 条目详情` 末尾追加自包含的 `### BG<N>` 卡片（须含非空 `- **状态轨迹**：`）；
> - 状态推进时总览表短状态可直接更新，卡片内 `- **状态轨迹**：` 只许追加子项，严禁删改既有历史。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**BG1**](#bg1) | 序列原地元素交换 `.swap(i, j)` 与 `Vec`/`[N]T` 可写切片借出缺口 | `std` 设计清点 | `vec.jni` / `scalars.jni` / `jrt` | 🔴 Major | **已验收** | `Builtin-Prep-3` |
| [**BG2**](#bg2) | 字符串族 UTF-8 只读字节视图（`as_bytes`）、高频查询与字节构造（`from_utf8`）缺口 | `std` 设计清点 | `string.jni` / `scalars.jni` / `jrt` | 🔴 Major | **已验收** | `Builtin-Prep-2` |
| [**BG3**](#bg3) | `SlotBuf<T>` 缺定点槽位写入与已占用槽读写下标，阻塞 `HashMap` / `VecDeque` / `LruCache` | `std` 设计清点 | `slots.jni` / `jrt` / `decl_check` | 🔴 Major | **已验收** | `Builtin-Prep-3` |
| [**BG4**](#bg4) | 整数标量缺单指令位操作（`count_ones`/`leading_zeros`/移位旋转）与安全 `abs` | `std` 设计清点 | `scalars.jni` / `jrt` | 🟡 Minor | **已验收** | `Builtin-Prep-1` |
| [**BG5**](#bg5) | 浮点标量 `f32`/`f64` 缺 IEEE 754 数学指令（取整/`abs`/`sqrt` 与超越函数） | `std` 设计清点 | `scalars.jni` / `std.math` / `jrt` | 🟡 Minor | **已验收** | `Builtin-Prep-1` |
| [**BG6**](#bg6) | `arena str`/`arena []T` 缺 `slice_range` 登记且 `Vec<T>` 缺批量追加切片 | `std` 设计清点 | `arena.jni` / `vec.jni` / `jrt` | 🟡 Minor | **已验收** | `Builtin-Prep-1` / `3` |
| [**BG7**](#bg7) | `std` 专属宿主系统桥接原语缺失（现行 `io`/`fs`/`net`/`env`/`process` 仅为空桩） | `std` 设计清点 | `STD_PKG_ID` 宿主桥接 / `jrt` | ⚪ 能力缺口 | 开放 | `std` Phase 2 前置 |

## 条目详情

### BG1

> **序列原地元素交换 `.swap(mut self, i: isize, j: isize)` 与 `Vec<T>` / `[N]T` 可写切片借出缺口**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/vec.jni`](../../library/builtin/vec.jni)、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni) 与 [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts)）
- **归属**：内建真值与运行时（`vec.jni`、`scalars.jni`、`sema/builtin_sync.ts`、`verify/ownership_checker.ts`、`runtime/jrt.ts`）
- **阻塞范围**：`std.slice`（原地排序 `sort` / `sort_by`、原地反转 `reverse`、原地旋转 `rotate`、分区 `partition`）、`std.collections`（`BinaryHeap` 上下滤、原地洗牌）
- **现状与死锁根因**：
  1. **同根双可变借用死锁**：按 [`03_stdlib_surface.md`](../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) §6.1 明文，调用 `std.mem.swap(mut seq[i], mut seq[j])` 因两个 `mut` 实参共享同一根变量 `seq`，会被借用检查器静态拒绝（报 **`E0106`**）；
  2. **`UniqueMove` 元素无法经临时变量中转**：当元素 `T: UniqueMove`（如 `Vec<heap Task>`、`Vec<Vec<u8>>`）时，写 `val tmp = seq[i]` 试图按值移出元素会静态报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**。两项叠加导致纯 Jenny 代码**无法在不搬空整个容器的前提下交换序列中任意两个元素**；
  3. **可写切片借出通道缺失**：[`01_types.md`](../design/archive/v0.2-working-specs/specs/core/01_types.md) §1.4 禁止 `Vec<T>` / `[N]T` 隐式转为 `[]T`；目前 `Vec<T>` 与 `[N]T` 仅声明了只读 `as_slice(self) -> []T`（且 `jrt.ts` 中 `demote` 对 `[N]T.as_slice()` 创建了独立快照单元而非共享原数组单元），缺少将 `var v: Vec<T>` 或 `var a: [N]T` 作为可写 `[]T` 传入原地切片算法（`fn sort<T: Ord>(mut s: []T)`）的合法借用入口（对比 [`arena.jni`](../../library/builtin/arena.jni) 已为 `ArenaMutSlice<T>` 提供 `get_mut(self) -> []T`）。
- **拟补方案与关闭条件**：
  1. 为 `Vec<T>`、`[N]T`、`[]T` 补充内建方法 `pub fn swap(mut self, i: isize, j: isize)`（`@builtin(method_meta, drops = "none")`，契约 `requires 0 <= i && i < self.len() && 0 <= j && j < self.len()`，越界触发 `INDEX_OUT_OF_BOUNDS` 故障，`i == j` 为安全空操作，不触发元素析构或拷贝）；
  2. 明确并补齐 `Vec<T>` 与 `[N]T` 借出可写 `[]T` 的统一入口（`as_mut_slice(mut self) -> []T`，`ret_view = "selfPlace"`：内联 `mut v.as_mut_slice()` 经 `rootPath` 穿透建立调用期独占预订，赋给局部绑定 `var s` 后宿主进入 `FrozenByView(s)` 且受 `elemFrozen` 双向冻结保护），并修正 `jrt.ts` 中 `[N]T` 可写切片单元的回写语义；
  3. 补齐 `UniqueMove` 元素原地 `swap` 与可写切片排序的回归正反例。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P0 前置单）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1` §3.1（基线探针同步检出可变切片别名悬垂 [`D335`](./compiler.md#d335) 与 `[N]T` 切片写回缺陷 [`D336`](./compiler.md#d336)，一并纳入 `Builtin-Prep-3` 待拍板落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q1 = 1A`：新增 `swap` 与 `as_mut_slice`（`rootPath` 穿透），`as_slice` 维持跟随宿主可变权限不打 `!ro` 并登记观察项 [`AF1`](./ai_friction.md#af1)，同批落地 `elemFrozen` 根治 `D335`/`D337` 及 `D336` 回写；排入 `Builtin-Prep-3`）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：`vec.jni`/`scalars.jni` 登记 `Vec`/`[]T`/`[N]T.swap(mut self, i, j)`（`drops = "none"`，契约 `0 <= i < len && 0 <= j < len`）与 `Vec`/`[N]T.as_mut_slice(mut self) -> []T`（`ret_view = "selfPlace"`）；`ownership_checker.ts` 经 `rootPath(allowAsMutSlice)` 与 `placeWriteError` 穿透 `as_mut_slice()` 并为 `mut v.as_slice()` 发出 `AF1` 针对性 `E0106` `fixRecipe`，同批落地 `!ef` 令牌标记根治 `D335`/`D337`；`jrt.ts` 实现 `swapVec`（交换 `Cell.value` + `gen++` 保持外切片同步）、`swapSlice`（含 `arenaSliceElemWriteCheck`）、`swapArray` 及 `D336` `[N]T` `elemCells` 双向同步回写；同步 `core/01 §2`、`core/02 §3.5/§4.3`、`core/03 §3.2/§3.3`、`surface/03`、`next/10`、`builtins*.gen.ts` 与 `E0106-N82..N86/P25..P26`、`jrt_tests`、`exec_tests` #176/#180）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### BG2

> **字符串族（`str` / `String` / `literal`）UTF-8 只读字节视图与字节构造缺口**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/string.jni`](../../library/builtin/string.jni)、[`library/builtin/scalars.jni`](../../library/builtin/scalars.jni) 及编译器台账 [`compiler.md`](./compiler.md) `#d170`）
- **归属**：内建真值与运行时（`string.jni`、`scalars.jni`、`runtime/jrt.ts`）
- **阻塞范围**：`std.str`（`find` / `rfind` / `starts_with` / `ends_with` / `trim` / `split`）、`std.codec`（Hex / Base64 / UTF-8 编解码）、`std.hash`（流式字节哈希输入）、`std.fmt` / `StringBuilder`（免 $O(N^2)$ 拼接）
- **现状与死锁根因**：
  1. **读方向无字节入口**：`str`、`String`、`literal` 目前仅有解码 Unicode 标量的 `iterate(self) -> char`（无 `enumerate`，不携带字节偏移）和要求码点边界的区间切片 `s[i..j]`，**没有任何读取底层 UTF-8 字节或获取只读 `[]u8` 视图的方法**。纯 Jenny 代码既无法实现 $O(1)$ ASCII 扫描，也无法算出可供 `s[idx..]` 切分的字节下标 `idx: isize?`；
  2. **写方向无字节转串与缓冲追加**：`String` 仅提供 `String.from_str(s: str)`，缺少 `String.from_utf8(bytes: []u8) -> String ! StrError`，导致从网络、文件或编解码器产出的 `[]u8` 无法构造 `String`；同时缺少原地追加缓冲或由字节缓冲收口构造 `String` 的原语，循环拼串只能依赖 `s + part` 触发 $O(N^2)$ 分配拷贝；
  3. **`char` 缺 UTF-8 编码长度与编码辅助**：`char` 仅有 `to_string` / `as` / `try_as`，缺少 `len_utf8(self) -> isize`（`1..=4`）与向字节切片写入 UTF-8 的基础能力；
  4. **与 [`compiler.md`](./compiler.md) `D170` 的耦合约束**：`jrt` 当前对 `s.len()` 仍按 UTF-16/标量计数而非 UTF-8 字节计数（`D170` 挂账）；落地 `as_bytes(self) -> []u8`（`ensures result.len() == self.len()`）时，**必须同步关闭 `D170`**，否则非 ASCII 字符串上 `s.as_bytes().len()` 与 `s.len()` 会在 `jrt` 中失配。
- **拟补方案与关闭条件**：
  1. 为 `str`（`ret_view = "selfIn"`）、`String`（`ret_view = "selfPlace"`）、`literal`（`ret_view = "static"`）补只读字节视图 `as_bytes(self) -> []u8`（只读视图无法被写入，天然守住 UTF-8 编码不变式）、`byte_at(self, i: isize) -> u8`（越界故障 `INDEX_OUT_OF_BOUNDS`）与 `is_char_boundary(self, i: isize) -> bool`；
  2. 为 `String` 补 `from_utf8(bytes: []u8) -> String ! StrError`（校验合法 UTF-8 后拷入 RC 缓冲，非法字节序列返回 `StrError`），并评估确定 `StringBuilder` 收口缓冲原语（或 `String` 引用计数唯一时的 COW 追加）；
  3. 为 `char` 补 `len_utf8(self) -> isize`（`ensures 1 <= result && result <= 4`）与 `encode_utf8(self, mut dst: []u8) -> isize`；
  4. 同步修复并关闭 [`compiler.md`](./compiler.md) `D170`（`jrt` 字符串 UTF-8 字节长度与码点边界切片校验）。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P0 前置单；须与 `D170` 同批关闭）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1` §3.2（纳入 `Builtin-Prep-2` 待拍板与 `D170` 同批落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q2` + [`P-36` 附录 D](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-d用户拍板结论2026-12-02) `P36-Q3 = C`：落地 `as_bytes`(`!ro`)/`byte_at`/`is_char_boundary`/`from_utf8*`、`char` UTF-8 编解码及方案 C 下沉的 9 个零分配高频方法，同批关闭 `D170`；排入 `Builtin-Prep-2`）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-2`，根本修复：开放 `@builtin(builtin_fn, ret_view = "static")`；`string.jni` 登记 `StrError.InvalidUtf8`、`String.{from_utf8,from_utf8_lossy}` 与 `String`/`str`/`literal`.{`as_bytes`,`byte_at`,`is_char_boundary`,`trim`,`starts_with`,`ends_with`,`contains`,`find`}；`scalars.jni` `char` 登记 `from_u32`/`len_utf8`/`encode_utf8`/`is_ascii*`；`ownership_checker.ts` 为内建 `as_bytes()` 恒打 `!ro` 并经 `FlowImpl.retRo`/`destsRo` 跨函数透传防洗白（同步修复 S4 wrapper 漏报），同时保留 `Place(s)` 宿主冻结；`jrt.ts`/`arena_rt.ts`/`gen.ts` 全线统一 UTF-8 字节真值并同批修完 `D170`；补 `E0106-N73..N81`/`P24`、`E0202-N109..N110`、`E0207-N81..N82`/`P36`、`builtins` T32、`jrt_tests` #139 与 `exec_tests` #161～#162）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_2_acceptance.md）**（`claude-acceptance`，待验提交 `af4376aa`：`as_bytes()` `!ro` 经 30 格五维留出探针与撤回变异 V1 复核，`from_utf8*` RFC 3629 边界与最大非法子段替换经 `R01` 与 V3 复核）

### BG3

> **`SlotBuf<T>` 缺定点槽位写入与只读位置访问，阻塞 `HashMap` 与 `RingDeque`**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/slots.jni`](../../library/builtin/slots.jni)、[`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) `slotPut`/`slotTake` 与提案 [`stdlib_collections_cmp_and_mem_proposal.md`](../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md) `P-03`）
- **归属**：内建真值与运行时（`slots.jni`、`sema/builtin_sync.ts`、`verify/decl_check/`、`runtime/jrt.ts`）
- **阻塞范围**：`std.collections`（基于开放寻址 / Robin-Hood 的 `HashMap<K, V>`、`HashSet<T>`，以及环形双端队列 `RingDeque<T>`）
- **现状与死锁根因**：
  1. **写入只能进首个空槽**：[`jrt.ts`](../../compiler/runtime/jrt.ts) 中 `SlotBuf.put(mut self, own x: T)` 硬编码 `base.cells.findIndex((c) => c === null)` 顺序查找最低空闲槽，无法将元素放入调用方指定的哈希桶下标 `idx` 或环形队尾 `(head + len) % cap`；
  2. **无任何只读访问入口**：`slots.jni` 仅声明 `new`、`put`、`take(mut self, idx: isize) -> T?`、`is_occupied`、`len`、`cap`，既无 `buf[idx]`（`index_place`），也无 `get` / `get_opt`！导致 `HashMap.get(self, key: K)` 在只读 `self` 下**根本无法读取桶内键值进行哈希探测比对**（调 `take` 既要求 `mut self` 又会破坏性移出元素）。
- **拟补方案与关闭条件**：
  1. 为 `SlotBuf<T>` 补充定点写入方法 `pub fn set(mut self, idx: isize, own item: T) -> T?`（`requires 0 <= idx && idx < self.cap()`，越界触发 `INDEX_OUT_OF_BOUNDS` 故障；若原槽位非空则移出并返回旧值 `T?`，若为空则写入、`len + 1` 并返回 `null`；同时标注正确 `drops` 元数据）；
  2. 为 `SlotBuf<T>` 补充只读位置访问（如 `@builtin(builtin_op, op = "index_place", elem_mode = "trifurcate", fault = "INDEX_OUT_OF_BOUNDS")`：在 `0 <= idx < cap && self.is_occupied(idx)` 时原地三分流借用/读取槽内元素，越界或读空槽触发可恢复故障，使 `T: UniqueMove` 载荷也能在只读 `self` 下通过 `self.slots[idx]` 安全借用字段）；
  3. 可选补充槽间原地交换 `swap_slots(mut self, i: isize, j: isize)`（支持两槽含空槽或满槽时的 $O(1)$ Robin-Hood 探测置换，零析构）。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P0 前置单）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1` §3.3（纳入 `Builtin-Prep-3` 待拍板落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q3` & `P37-Q8 = A`：落地 `set`/`swap_slots`/`clear` 及已占用槽 `index_place` + `index_mut_place`；排入 `Builtin-Prep-3`）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：`slots.jni` 登记 `set(mut self, idx, own item) -> T?`（`drops = "none"`）、`swap_slots(mut self, i, j)`（`drops = "none"`）、`clear(mut self)`（`drops = "T"`）与已占用槽 `index_place`/`index_mut_place`（不开放 `slice_range`）；`builtin_sync.ts` 扩 `index_lt_cap` 单/双下标前置契约表；`decl_check/{call_sig,synth}.ts` 新增 `indexElemOf` 独立承接 `SlotBuf` 单点下标而不污染 `ForStmt` 迭代；`gen.ts` 补齐 3 处 `SlotBuf` 左值元素类型识别；`jrt.ts` 实现 `slotSet`/`slotSwapSlots`/`slotClear` 与 `elemLoc`/`uindexAt` 已占用槽读写（空槽/越界均抛 `INDEX_OUT_OF_BOUNDS`/`UNCHECKED_OOB`）并维护 `gcElemTypeIdx`/`gcElemTypeDicts`；补 `E0339-N204`/`P59`、`builtins` T32、`jrt_tests` M4 与 `exec_tests` #177/#178（含 `HashMap.modify` 故障安全与 `--gc-audit=stress` 0 漏根））
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### BG4

> **整数标量缺单指令位操作与有符号安全绝对值原语**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)）
- **归属**：内建真值与运行时（`scalars.jni`、`runtime/jrt.ts`、未来原生后端）
- **阻塞范围**：`std.hash`（位旋转混合）、`std.collections`（容量向上取 2 的幂 `next_power_of_two`、位集 `BitSet`）、`std.math` / `std.fmt`（`i64.MIN` 安全取绝对值转字符串）
- **现状与根因**：
  - 10 个定宽整数（`i8..i64`、`u8..u64`）与 `isize`/`usize` 已有 `wrapping_*`、`saturating_*`、`checked_*` 及字节序转换方法，但缺少现代 CPU 单指令级位计数与循环移位原语；用纯 Jenny 循环模拟 `leading_zeros` / `count_ones` 既有 10～60 倍指令膨胀，又容易在有符号算术右移上写错；
  - 有符号整数（`i8..i64`、`isize`）缺少 `checked_abs` / `wrapping_abs` / `unsigned_abs`（现行 [`library/std/math/mod.jni`](../../library/std/math/mod.jni) 的 `abs_i64(x: i64)` 声明了 `ensures result >= 0`，在 `x == i64.MIN` 时存在二补数上溢陷阱）。
- **拟补方案与关闭条件**：
  1. 为全体整数类型补充位操作方法：`count_ones(self) -> isize`、`count_zeros(self) -> isize`、`leading_zeros(self) -> isize`、`trailing_zeros(self) -> isize`（统一返回 `isize`，配 `ensures 0 <= result`）、`rotate_left(self, n: isize) -> Self`、`rotate_right(self, n: isize) -> Self`；
  2. 为有符号整数补充 `checked_abs(self) -> Self?`、`wrapping_abs(self) -> Self`（或 `saturating_abs(self) -> Self`）。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P1 补齐项）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1`（纳入 `Builtin-Prep-1`/`3` 待拍板落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q4`～`Q7=A`/`Q9=u32`：排入 `Builtin-Prep-1` 与 `Builtin-Prep-3` 分批落地）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-1`，根本修复：`library/builtin/scalars.jni` 为 8 定宽整数补齐 `count_ones`/`count_zeros`/`leading_zeros`/`trailing_zeros`/`leading_ones`/`trailing_ones`（返回 `isize`，`ensures 0 <= result && result <= W`）与 `rotate_left`/`rotate_right`（`n: u32`），为 4 有符号定宽整数补齐 `checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs`；`sema/builtin_target_alias.ts` + `builtin_sync.ts` + `builtin_index.ts` 扩展 `target_alias` 伴随映射使 `isize.unsigned_abs() -> usize`（64 位 `i64->u64` / 32 位 `i32->u32`）且 64 位源定位锚定保护 32 位 `usize` 移位/旋转 `u32` 形参不误改写；同步 `core/01_types.md` §1.3、`next/10`、`builtins*.gen.ts` 与 `jrt.ts` 语义；补 `E0515-P48`、`jrt_tests` FC-5/FC-8 与 `exec_tests` #158 实跑回归）
  - → **已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance.md）**
  - → 2026-12-03：合并 `develop` `e26c5ba5` 后复核，**已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance_rework.md）**

### BG5

> **浮点标量 `f32` / `f64` 缺 IEEE 754 基础数学指令与 `std.math` 超越函数支撑**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni) 与 [`library/std/math/mod.jni`](../../library/std/math/mod.jni)）
- **归属**：内建真值与标准库数学模块（`scalars.jni`、`library/std/math/`、`runtime/jrt.ts`）
- **阻塞范围**：`std.math`、数值计算与几何/统计基准
- **现状与根因**：
  - `f32` / `f64` 在 `scalars.jni` 中仅有 `is_nan`、`is_infinite`、`is_finite`、`total_cmp`、`to_bits`、`from_bits`、`to_le_bytes`、`to_be_bytes`，连硬件单指令级的 `abs`、`sqrt`、`floor`、`ceil`、`trunc`、`round` 均未提供；
  - 初等超越函数（`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`、`exp`、`ln`、`log2`、`log10`、`pow`、`hypot`）尚无宿主数学库（`libm` / JS `Math`）桥接或纯软实现定界。
- **拟补方案与关闭条件**：
  1. 将 IEEE 754 硬件单指令级无副作用操作（`abs`、`sqrt`、`floor`、`ceil`、`trunc`、`round`、`copysign`）补入 `f32` / `f64` 内建方法（或统一归口 `std.math`，评审时一并锁定边界）；
  2. 为 `std.math` 提供受控确定性的 `f64`/`f32` 超越函数底层桥接（纯计算 `Pure` 零效果标签），严格保证 IEEE 754 `NaN` / `±Inf` / `-0.0` 边界语义一致。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P1 补齐项）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1`（纳入 `Builtin-Prep-1`/`3` 待拍板落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q4`～`Q7=A`/`Q9=u32`：排入 `Builtin-Prep-1` 与 `Builtin-Prep-3` 分批落地）
  - → 2026-12-03：**已修，待验收线关闭**（`T-20261202-builtin-prep-1`，根本修复：按 `Q1=A` 确认在 `library/builtin/scalars.jni` 为 `f32`/`f64` 登记 29 个 IEEE 754 数学原语（不含 `signum`），含 `clamp(self, min_val, max_val)` 的 `requires min_val <= max_val`；`builtin_precond_hosts.ts` + `builtin_sync.ts` 接入 `f32`/`f64` `float_le` 契约前置表；`jrt.ts` 修正既有 `round`（`roundTiesToAway` + `-0.0` 保留）、`min`/`max`（`minNum`/`maxNum`）、`clamp`（`!(lo <= hi)` 报 `CONTRACT_VIOLATION`）与 `f32` `Math.fround` 窄化，连带修复 `backend/js/gen.ts` 链式/字段/下标/返回 `f32` `scalarHint` 透传；同步 `core/01_types.md` §1.3、`surface/03_stdlib_surface.md` §2、`next/10`、`builtins*.gen.ts`；补 `E0515-P48`、`jrt_tests` G-37/D283/FC-6/FC-7 与 `exec_tests` #159 实跑回归）
  - → **已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance.md）**
  - → 2026-12-03：合并 `develop` `e26c5ba5` 后复核，**已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance_rework.md）**

### BG6

> **`arena str` / `arena []T` 缺 `slice_range` 登记且 `Vec<T>` 缺批量切片追加**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/builtin/arena.jni`](../../library/builtin/arena.jni) 与 [`library/builtin/vec.jni`](../../library/builtin/vec.jni)）
- **归属**：内建真值与运行时（`arena.jni`、`vec.jni`、`sema/builtin_sync.ts`、`runtime/jrt.ts`）
- **阻塞范围**：Arena 零拷贝解析器（切取子 `arena str` / `arena []T` 存入 Arena AST 节点）、`std.io` / `std.codec` 字节缓冲批量拼接
- **现状与根因**：
  1. 规范 [`04_arena.md`](../design/archive/v0.2-working-specs/specs/next/04_arena.md) §6.5 设计了 `arena str` / `arena []T` 子区间切分能力（保持同代际胖指针 `{ idx, gen, ptr + off, sub_len }`，可继续作为非视图存入容器或 Arena 结构体），但 `arena.jni` 的 `ArenaStr`、`ArenaSlice<T>`、`ArenaMutSlice<T>` 尚未登记 `@builtin(builtin_op, op = "slice_range")`（目前只能先 `.get()?` 降级成栈视图 `str` / `[]T`，一旦变成栈视图即无法存入结构体字段）；
  2. `Vec<T>` 目前只有单元素 `push(mut self, own item: T)`，没有 `extend_from_slice(mut self, src: []T)`（当 `T: Clone` 时一次性扩容并拷入整段切片），导致 `Vec<u8>` 追加缓冲区必须写手写循环逐字节 `push`。
- **拟补方案与关闭条件**：
  1. 对齐 `04_arena.md` §6.5 在 `arena.jni` 与 `jrt.ts` 补齐 `arena str` / `arena []T` / `arena(mut) []T` 的子区间切分能力；
  2. 在 `vec.jni` 中为 `Vec<T>` 补充 `extend_from_slice`（要求 `T: NonView + Clone`，对 `TrivialCopy` 走底层块拷贝快路径）。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，定为 `std` Phase 1 P1 补齐项）
  - → 2026-12-02：已起草配套提案 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md) `v1`（纳入 `Builtin-Prep-1`/`3` 待拍板落地）
  - → 2026-12-02：**用户拍板**（[`P-37` 附录 D](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q4`～`Q7=A`/`Q9=u32`：排入 `Builtin-Prep-1` 与 `Builtin-Prep-3` 分批落地）
  - → 2026-12-03：**部分落地（后半已完成，待 `Builtin-Prep-3` 补齐 `arena` `slice_range` 后关闭）**（`T-20261202-builtin-prep-1`，根本修复：`library/builtin/vec.jni` 新增 `impl<T: NonView + Clone> Vec<T> { pub fn extend_from_slice(mut self, src: []T) }`，`jrt.ts` 实现 `extendVecFromSlice`（含 `writeGate`、GC 暂态根 `inFlightOwners` + `gcCompLink`、克隆中途故障经 `dropDetachedCells` 严格逆序回滚 0 泄漏、原子换 `buf` 自别名安全）与 `profiler.ts` `onVecExtend`；补 `E0515-N74`～`N78`/`P47`、`jrt_tests` FC-9/FC-16 与 `exec_tests` #160 含 GC `stress` 实跑回归）
  - → 2026-12-03：后半（`Vec.extend_from_slice`）**已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance.md）**；前半 `arena` `slice_range` 仍待 `Builtin-Prep-3`，条目保持开放
  - → 2026-12-03：合并 `develop` `e26c5ba5` 后复核，后半（`Vec.extend_from_slice`）**已验收（根本，报告 2026-12-02_builtin_prep_1_acceptance_rework.md）**；前半仍待 `Builtin-Prep-3`，条目保持开放
  - → 2026-12-03：**前半已修，整条待验收线关闭**（`T-20261202-builtin-prep-3`，根本修复：`rd_parser.ts` + `builtin_sync.ts` + `builtin_index.ts` + `next/09:29` 开放 `ret_view = "none"`（限定仅用于 `meta.kind === "ref_ctor"` 胖指针），`arena.jni` 为 `ArenaStr`、`ArenaSlice<T>`、`ArenaMutSlice<T>` 登记 `slice_range`（`ArenaStr` 带 `utf8_boundary_fault = "INDEX_OUT_OF_BOUNDS"`）并同步 `STRING_FAMILY_HOSTS`、`builtins*.gen.ts` 与 `next/10`；补 `builtins/run_tests.ts` T32 与 `exec_tests` #179 实跑子切片及 UTF-8 非法切分故障验证）
  - → 2026-12-03：**已验收（根本，报告 2026-12-03_builtin_prep_3_acceptance_rework.md）**（`claude-acceptance` 返工复核：待验提交 `8fe712f3`，主控实测 `regress --full --with-cli` 45/45、`impact_scan` 0 预测外、fuzz 种子 `598707007` 健全性 0/0；首轮 71 格留出探针复跑全部符合）

### BG7

> **`std` 专属宿主系统桥接原语缺失（现行 `io`/`fs`/`net`/`env`/`process` 仅为空桩）**

- **来源**：2026-12-01 标准库接口与底座清点（核对 [`library/std/io/mod.jn`](../../library/std/io/mod.jn) 及 `fs`/`net`/`env`/`process` 现行实现）
- **归属**：`STD_PKG_ID = "std"` 专属宿主原语桥接、效果门禁、`runtime/jrt.ts` 与未来 C99 运行时
- **阻塞范围**：`std` Phase 2 系统能力模块（真实终端 I/O、文件读写、路径与目录遍历、单调时钟 `std.time`、环境变量与命令行参数 `std.env`、子进程 `std.process`、网络套接字 `std.net`、加密安全随机源 `std.rand`）
- **现状与根因**：
  - 现行 `library/std/{io,fs,net,env,process}/mod.jn` 仅为 Stage 1 效果推导验证桩（例如 `io.println` 内部仅执行 `val _n: i64 = s.len()`，未真正输出到宿主流）；
  - 参考 `library/std/mem/mod.jn` 已采用编译器内部原语（`__jn_mem_swap` 等），但请注意 `resolver.ts` 当前将 `__jn_mem_*` 放入了全局 `prelude`——后续扩充系统级 `__jn_sys_*` 宿主原语时，**必须严格收紧为仅 `pkgId === STD_PKG_ID`（官方 `library/std/`）可见或受包级能力表门禁校验**，严禁普通用户包绕过 `std` 与效果系统直接裸调 `__jn_*` 内部符号！
- **拟补方案与关闭条件**：
  1. 设计并拍板 `STD_PKG_ID` 专属宿主系统原语表（最小系统调用面：流读写、文件句柄、单调/墙钟纳秒时间戳、OS 随机熵、环境变量/CLI 参数、进程退出码与孵化），每项绑定固定推导效果标签（`IO` / `FileSystem` / `Net` / `Env` / `Process`）；
  2. 在 `resolver` / `decl_check` 中锁定 `__jn_*` 内部原语仅对 `STD_PKG_ID === "std"` 开放（非 `std` 包直接调用报诊断拦截，顺带收紧既有 `__jn_mem_*` 裸调边界）；
  3. 在 `jrt`（Node 宿主）与后续 C99 运行时双端实现一致语义与沙箱开关。
- **状态轨迹**：
  - 2026-12-01：开放（标准库接口讨论首轮清点立项，归入 `std` Phase 2 前置单；Phase 1 纯算法层零依赖本项）
