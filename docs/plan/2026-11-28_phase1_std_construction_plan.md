# 第一阶段标准库（`library/std`）打造与 AI 语料/摩擦积累计划

> **状态**：✅ 规划定稿 v3（已同步前序清障合入状态、评审修正与用户 Q1～Q4 拍板结论）
> **起草 / 修订日期**：2026-11-28 起草；2026-11-29 修订 `v2` → 定稿 `v3`
> **任务单**：[`T-20261128-ai-std-orch-plans`](../handoff/T-20261128-ai-std-orch-plans.md)、[`T-20261129-orch-two-stage-plan-rev`](../handoff/T-20261129-orch-two-stage-plan-rev.md)、[`T-20261129-orch-std-plan-v3`](../handoff/T-20261129-orch-std-plan-v3.md)
> **上位总纲**：[`2026-11-28_ai_model_training_master_plan.md`](./2026-11-28_ai_model_training_master_plan.md) §3.1
> **工具支撑**：[`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)
> **遵循纪律**：[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)、[`project_discipline.md`](../rules/project_discipline.md) 第 2 条、[`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) §3.2

---

## 1. 目标定位与一石三鸟策略

在暂不启动模型权重微调的第一阶段，我们以打造生产级标准库 `library/std/` 为实战主战场，依托扩展后的三角色异构编排器（**强模型设计 `.jni` $\rightarrow$ 廉价快速模型盲写 `.jn` $\rightarrow$ 强模型对抗验收**），一次性达成三项目标：

1. **交付高质量 `library/std` 基础底座**：严格遵守 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 的四阶分形闭环（`Plan Checklist -> .jni Blueprint -> .jn Implementation -> Verify`），按“正交最小完备、零隐式分配、显式内存域契约、效果最小化”原则补齐标准库；
2. **高灵敏度压测语言、诊断与 Skill**：让廉价快速大模型在完全隔离、看不到 `jenny_test` 的沙箱内实战写遍五种内存域（值域、`heap`、`BumpArena`、`handle(own)`/`borrow`、`gc`）、泛型 Trait 约束与多层错误处理，把隐藏的编译器 bug、含糊的 `fixRecipe`、Skill 盲点与反直觉语法全部逼出来；
3. **零人工标注积累黄金训练语料**：每合入一个 `std` 模块，自动沉淀高契约密度 `<.jni, .jn>` SFT 样本、真实的“编译报错 $\rightarrow$ 修复通过”自愈轨迹与 DPO 正负偏好对。

---

## 2. 现状盘点与两波次拆分依据

### 2.1 `library/std/` 当前基线（2026-11-28）

核查 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 与目录下现有文件，当前 `library/std/` 仅含 Stage 1 最小桩与基础算子（共 7 个导出模块）：
- **纯值算子（已有基础版）**：`math`（仅 `abs_i64` / `min_i64` / `max_i64` / `clamp_i64`）、`mem`（`swap` / `replace` / `take`）；
- **宿主效果最小契约桩**：`io`、`fs`、`net`、`env`、`process`（服务包效果检查门禁，尚未覆盖完整生产 API 与 C99 PAL）；
- **集合与算法提案状态**：[`P-03`（`stdlib_collections_cmp_and_mem_proposal.md`）](../design/specs/proposal/stdlib_collections_cmp_and_mem_proposal.md) 中 Part A（`Eq`/`Ord`/`Hash` 内建特征与 `std.mem` 三原语）已在 `S1` 落地，Part B（SwissTable `HashMap`/`HashSet` 与 `VecDeque` 完整契约）当前处于待修订至 `v4` 并与 `v0.3` `iter fn`/`yield` 协同拍板状态。

### 2.2 为什么拆成 Wave 1A 与 Wave 1B 两波次？

遵循 [`AGENTS.md`](../../AGENTS.md) 铁律 1 与铁律 3（**拍板前不改现行规范，规范没写的不臆造**）：
- **Wave 1A（立即可开工，与主线 `v0.2` Wave 2/3 完全并行）**：只选**纯同步、零新语法依赖、零外部 C FFI 依赖、`allow_effects = []`（纯计算或仅受控容器内存操作）**的子域，100% 使用现行已落锤规范与现有 [`library/builtin/`](../../library/builtin/) 原语（`Vec<T>`、`SlotBuf<T>`、`String`、`str`、`[]T`、`BumpArena`、`handle(own) T`），在现有 `jrt` 参考执行器上即可端到端跑通全部单元测试与状态序列模糊测试，不阻塞主线编译器开发，也不等 C99 后端；
- **Wave 1B（随 `v0.3` 语言前置项合入后启动）**：承接依赖 `M0.2.3` C99 原生后端、`M0.3.1` `iter fn`/`yield`、`P-03 v4` 拍板、`P-05`/`P-06` `StringBuf`/`Format` 及 `P-02` C FFI 宿主抽象层的模块群，最终完成 [`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) `M0.3.2` 准出。

---

## 3. 前置第 0 步（Phase 1.0）：编译器与工具链清障进展

先导盲测 [`T-20261128-ai-coding-skill-v1`](../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) 暴露的 **4 项编译器/`jrt` 阻塞项已于 2026-11-29 全部修复并通过独立验收合入 `develop`**；验收期间新照出的 `.jni` 入口与 `run` 闭包检查范围缺口 `D324` 亦已派单：

| 序号 | 台账编号 | 阻塞现象 | 影响的标准库子域 | 当前状态 |
| :-: | :-: | :--- | :--- | :-: |
| **B-1** | [`D320`](../ledger/compiler.md#d320)（并 [`D290`](../ledger/compiler.md#d290)） | 用户自定义泛型 `struct` 的零参关联函数在配对 `.jn` 抛 `TyCoverageError`、在 `jenny_test` 报 `缺检查器实例化注解` | 所有泛型容器的 `.new()` / `.with_capacity()` 构造 | ✅ **已验收合入**（`T-20261129-std-prep-assoc-fn`） |
| **B-2** | [`D321`](../ledger/compiler.md#d321) | `arena str` 借用出的 `str` 与字面量判等在 `jrt` 误报 `illtyped: 跨族比较 guard == str` | `std.codec` 零拷贝文本扫描器（`BumpArena` + `arena str`） | ✅ **已验收合入**（`T-20261129-std-prep-jrt-fixes`） |
| **B-3** | [`D322`](../ledger/compiler.md#d322) | `Vec<arena T>` 调用 `Vec.new()` 在 `jrt` 报 `泛型构造注解实参无法发射字典` | Arena 节点图、AST/JSON 树容器 | ✅ **已验收合入**（`T-20261129-std-prep-jrt-fixes`） |
| **B-4** | [`D323`](../ledger/compiler.md#d323) | `jenny_test` 单行断言 `expr => err(Variant)` 作用于 Tier-2 错误并集时判等失配 | 多错误源组合模块的蓝图测试 | ✅ **已验收合入**（`T-20261129-std-prep-jrt-fixes`） |
| **B-5** | [`D324`](../ledger/compiler.md#d324) | `check x.jni` 未查配对 `x.jn` 函数体、`run` 未查导入闭包模块函数体 | `std_factory` 揭盲 `check / run` 门禁完整性 | 🚧 **已派单**（[`T-20261129-d324-check-scope`](../handoff/T-20261129-d324-check-scope.md)，`Orch-Std-3` 前合入） |

**同批顺手优化的诊断人机工程项（不改语言语法）**：
- `ConstructExpr` 结构体构造字段尾逗号（`Point { x: 1, y: 2, }`）：现行解析器将 `,` 后误入循环标签分支报 `E0105: 期望循环标签名`，对快模型极具误导性；在不改语法的前提下先优化解析器前瞻诊断提示（直接提示“结构体构造字面量不支持字段尾逗号，请移除末尾 `,`”），若 Wave 1A 统计复发率仍高，再提微提案评估放开尾逗号。

---

## 4. Wave 1A 模块打造蓝图（纯同步 · 零新语法 · 立即可建）

Wave 1A 规划为 **6 个递进批次（共 20 个模块任务单元）**，难度从纯标量函数逐步爬升到切片视图生命周期、UTF-8 字节边界、`BumpArena` 零拷贝解析以及 `handle(own)` 安全链表容器，刻意让模型完整覆盖 Jenny 现行全部核心机制：

### Batch 1A-1：比较组合子与整数/位运算原语（热身与流水线磨合批，3 单）

| 模块路径 | 核心公共契约（`.jni` `jenny_decl` 范围） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/cmp.jni` + `.jn` | 泛型 `min<T: Ord>(a: own T, b: own T) -> T`、`max`、`clamp`（对齐 `P-03` §3.2 相等时偏左契约与 `lo <= hi` 断言）；`Ordering` 链式字典序组合函数 `then_with` | 泛型约束 `T: Ord`、值/所有权形参 `own` 传递、`match Ordering` 穷尽分支 |
| `library/std/math.jni` + `.jn`（扩充） | 在现有 `i64` 四函数之上补齐：`i32`/`u64`/`usize`/`f64` 对称算子；整数安全算术（`checked_add`/`saturating_sub`/`wrapping_mul` 风格纯函数或显式错误返回）；`gcd`、`lcm`、`pow_u32` | 数值字面量自然定型（`G-41`）、显式 `.as<T>()` 强转、溢出边界防御与 `ensures` 契约 |
| `library/std/bits.jni` + `.jn` | `u32`/`u64` 位计数与位操作：`count_ones`、`leading_zeros`、`trailing_zeros`、`is_power_of_two`、`next_power_of_two`、`rotate_left`、`rotate_right` | 位运算符优先级（14 级优先级表实战压测，检验模型是否加必要括号）、无符号移位边界 |

### Batch 1A-2：切片算法与原地排序（参数三态与 `core/03` 视图规则主战场，3 单）

| 模块路径 | 核心公共契约 | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/slice/ops.jni` + `.jn` | `reverse<T: NonView>(s: mut []T)`、`rotate_left`、`rotate_right`、`fill<T: TrivialCopy + NonView>(s: mut []T, v: T)`、`starts_with<T: Eq>(s: []T, prefix: []T) -> bool`、`ends_with`、`equal`、`mismatch_index` | `[]T` 只读切片 vs `mut []T` 原地修改、`NonView` / `TrivialCopy` 特征边界（`P-33`）、`std.mem.swap` 跨模块调用 |
| `library/std/slice/search.jni` + `.jn` | `binary_search<T: Ord>(s: []T, target: T) -> SearchResult`（命中索引或插入位点）、`binary_search_by<T>(s: []T, cmp: fn(T) -> Ordering)`、`lower_bound`、`upper_bound`、`partition_point` | 高阶函数形参 `fn(...) -> Ordering`（不写形参名只写模式语法）、无隐式捕获闭包、防 `(lo + hi)` 溢出 |
| `library/std/slice/sort.jni` + `.jn` | `insertion_sort<T: Ord + NonView>(s: mut []T)`、`sort_unstable<T: Ord + NonView>(s: mut []T)`（堆排序 + 插入排序混合 PDQ/Introsort 纯安全实现）、`sort_by`、`is_sorted`、`dedup_to_vec` | 复杂嵌套 `while`/`for` 循环、同一可变切片内下标交换与借用冻结规避、`new stack` 临时小缓冲实战 |

### Batch 1A-3：ASCII 与纯字符串处理（`String` vs `str` 显式边界压测批，4 单）

| 模块路径 | 核心公共契约 | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/ascii.jni` + `.jn` | `u8` ASCII 分类（`is_ascii_digit`/`alphabetic`/`alphanumeric`/`whitespace`/`hexdigit`）、大小写转换（`to_ascii_lowercase`/`uppercase`）、`eq_ignore_ascii_case(a: str, b: str) -> bool` | `u8` 字节视图 `s.as_bytes()` 遍历、无隐式整数字面量窄化规律强化 |
| `library/std/str/search.jni` + `.jn` | `starts_with(s: str, pat: str) -> bool`、`ends_with`、`find(s: str, pat: str) -> usize?`、`rfind`、`contains`、`count_matches`（Boyer-Moore-Horspool 或双指针字节匹配 + UTF-8 码点边界断言） | 可空返回类型 `usize?`（`some(idx)` / `null` / `??`）、返回独立标量避免悬垂视图 |
| `library/std/str/transform.jni` + `.jn` | `trim(s: str) -> str`、`trim_start`、`trim_end`、`strip_prefix(s: str, p: str) -> str?`、`split_once(s: str, delim: str) -> (str, str)?`、`replace_all(s: str, from: str, to: str) -> String`、`join(parts: []str, sep: str) -> String` | **返回视图分层溯源（`core/03`：`trim`/`split_once` 从输入 `str` 安全切子串返回）**、元组 `(str, str)?`（`P-29`）、`P-25` `String` ↔ `str` 显式转换 |
| `library/std/str/num.jni` + `.jn` | `parse_i64(s: str) -> i64 ! ParseNumError`、`parse_u64`、`parse_radix_u64(s: str, radix: u32)`、`format_i64_radix(n: i64, radix: u32) -> String` | Tier-1 精确错误枚举 `ParseNumError`（空串、非法字符、正负溢出 `i64.MIN` 边界）、`?` 传播与 `ensures` 往返恒等 |

### Batch 1A-4：跨平台词法路径与结构化校验（纯逻辑业务契约批，2 单）

| 模块路径 | 核心公共契约 | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/path.jni` + `.jn` | 纯词法（零宿主 I/O，`allow_effects = []`）POSIX/Windows 路径处理：`is_absolute(p: str)`、`file_name(p: str) -> str?`、`stem`、`extension`、`parent`、`join(base: str, rel: str) -> String`、`normalize_lexical(p: str) -> String` | 复杂状态分支、`match` 穷尽与守卫、`str` 零拷贝切分与 `String` 按需构造协同 |
| `library/std/hash/fnv_sip.jni` + `.jn` | 纯 Jenny 确定性字节流哈希计算器：`Fnv1a64` 与 `SipHasher13`（`new_with_keys`、`write_bytes(mut self, b: []u8)`、`write_u64`、`finish(self) -> u64`） | 结构体方法接收者三态（`self` vs `mut self`）、位混合常量、为后续 `HashMap` 测试提供确定性预言机 |

### Batch 1A-5：编解码与 Arena 零拷贝扫描器（`BumpArena` 实战语料批，4 单）

| 模块路径 | 核心公共契约 | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/codec/hex.jni` + `.jn` | `encode(src: []u8) -> String`、`encode_upper`、`decode(s: str) -> Vec<u8> ! HexError`、`decode_into(s: str, out: mut []u8) -> usize ! HexError` | `Vec<u8>` 与 `mut []u8` 双形态无分配接口、精确错误变体诊断 |
| `library/std/codec/base64.jni` + `.jn` | 标准与 URL-Safe Base64 编解码（支持有/无 `=` 填充配置结构体 `Base64Config`） | 查表常量数组 `[N]u8` + `.as_slice()`（`P-25`）、四字节块边界状态机 |
| `library/std/codec/varint.jni` + `.jn` | 无符号 LEB128 与有符号 ZigZag 变长整数编解码（`encode_u64`、`decode_u64(buf: []u8) -> (u64, usize) ! VarintError`） | 元组解构 `val (v, consumed) = ...`、位移截断与超长编码拒绝 |
| `library/std/codec/arena_kv.jni` + `.jn` | 基于 `BumpArena` 的零拷贝行式 `key=value` / CSV 记录批量解析器：输入原始 `str` 与 `BumpArena`，输出 `arena []KvPair`（含 `arena str` 键值） | **深度锤炼 `P-35` 无品牌 `BumpArena`、`a.alloc_str(...)` / `new arena(a) T`、`arena []T` 冻结切片、`@safe` 直访与 `ArenaStorable` 约束** |

### Batch 1A-6：纯 Jenny 安全容器先行集（`SlotBuf` / `handle(own)` / `heap` 语料批，4 单）

| 模块路径 | 核心公共契约 | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/collections/bitset.jni` + `.jn` | 基于 `Vec<u64>` 的动态位集合 `BitSet`：`with_bits`、`set`、`clear`、`toggle`、`test`、`count_ones`、`union_with`、`intersect_with` | 封装结构体私有字段（不在 `.jni` 暴露内部存储表示）、集合代数恒等式 |
| `library/std/collections/ring_deque.jni` + `.jn` | 基于内建原语 `SlotBuf<T>` 的安全双端环形队列 `RingDeque<T>`：`new`、`with_capacity`、`push_back`、`push_front`、`pop_back`、`pop_front`、`get`、自定义 `drop` 逐活槽释放 | **直接验证 `P-03` 底层 `SlotBuf<T>`（`put`/`take`/`read_copy`）线性契约与 `drop` 钩子精确析构**，为 Wave 1B `VecDeque` 完整版探路 |
| `library/std/collections/flat_map.jni` + `.jn` | 基于有序 `Vec` 对的紧凑映射 `FlatMap<K: Ord, V>`：`insert(mut self, k: own K, v: own V) -> V?`、`get`、`contains_key`、`remove`、`len` | 双类型参数 `<K: Ord, V>`、所有权插入替换旧值返回（`std.mem.replace` 实战）、移动语义零泄漏 |
| `library/std/collections/handle_lru.jni` + `.jn` | 基于 `handle(own) Entry<K, V>` 主柄池 + `handle Entry<K, V>` 弱柄双向链表的定容 LRU 缓存 `HandleLru<K: Eq, V>` | **零 `raw` 指针实现经典双向链表结构**——全面压测 `next/05` `handle(own)`、`.weak()`、C15 `!= null`、`.get()`/`.get_mut()` `borrow` 守卫及时 `drop` 防 `HandleError.Borrowed` |

---

## 5. Wave 1B 模块路线图（`v0.3` 前置落地后衔接）

待主线完成 `M0.2.3`（C99 后端）与 `M0.3.1`（`P-03 v4`、`iter fn`/`yield`、`P-05`/`P-06` `StringBuf`/`Format`、`P-02` C FFI）后，无缝切入 Wave 1B，对齐 [`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md) §3.2：

1. **Batch 1B-1（工业级集合正式版）**：按拍板后的 `P-03 v4` 落地 SwissTable 控制字节开放寻址 `std.collections.HashMap<K: Eq + Hash, V>`、`HashSet<T: Eq + Hash>` 与正式版 `VecDeque<T>`，配备 `iter fn` 惰性迭代器与快照外部游标；
2. **Batch 1B-2（缓冲构造与格式化）**：`StringBuf` 高吞吐构建器与 `Format` trait 协议实现；
3. **Batch 1B-3（宿主系统效果层 PAL）**：通过 `Tapestry.toml` `[ffi]` 绑定 `libjenny_rt` C99 跨平台胶水层，补全 `std.io`、`std.fs`、`std.net`、`std.time`、`std.env`、`std.process` 完整实现与 `E0204` 效果越权正反例测试。

---

## 6. 三线标准作业程序（SOP）与摩擦回哺闭环

### 6.1 单个 `std` 模块的四步生产流（Worktree 原位脱敏 + 缺口直报协议）

> **模块文件布局约定**：对齐现行 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 组织（如顶层模块 `library/std/cmp/mod.jni` + `mod.jn` 或子模块 `[modules]` 显式 `path` 映射；批次立项时预先登记 `Tapestry.toml` 以防同批并行冲突）。

```mermaid
sequenceDiagram
    participant D as 设计线 (前沿大模型)
    participant O as 编排器主控 (Worktree 原位管控 & 轻量门禁)
    participant C as 编码线 (廉价小模型 · 仓外空目录 + 禁访外文件提示)
    participant A as 验收线 (异构前沿大模型 · 对抗守门)

    D->>O: 1. 遵循 CHECKLIST 写 <mod>.jni (含契约 + 隐藏 jenny_test)
    O->>O: 静态校验 .jni；备份原版后写入连围栏置空脱敏版 <mod>.jni (保 STD_PKG_ID="std")
    O->>C: 2. 一次性投喂 ContextPack (预估 ~4k-7k Tokens)
    alt 模型发现上下文缺失或契约矛盾 (不强求硬凑完稿)
        C-->>O: 返回 report_issue (CONTEXT_GAP / CONTRACT_CONFLICT / SPEC_FRICTION)
        O->>O: 还原原版 <mod>.jni，记录问题点并转人工评估
    else 模型返回首稿 <mod>.jn
        C-->>O: 返回首稿 <mod>.jn (固化 snapshots/seq_001.jn)
        loop 仅 errorCount > 0 时触发编译自愈 (最多 K=3 轮，警告只记录不重跑)
            O->>O: 在任务 Worktree 跑 jenny check <mod>.jn --ai-json
            O->>C: 合并 segments 与 pairedDiagnostics 错误，注入位点与 fixRecipe
            C-->>O: 返回修复后 <mod>.jn
        end
        O->>O: 3. 还原原版 <mod>.jni (校验零 diff)，跑基础快检 + 针对性轻量测试
        alt 撞红隐藏蓝图测试 (最多 M=1 轮黑盒续聊)
            O->>C: 仅回传“断言 #k（被测函数 fn）：失败种类”(零源码/零行号泄露)
        else 预检全绿
            O->>A: 4. 注入代码 + 轻量门禁实测事实 + attempts.jsonl 轨迹
            A->>O: 写留出对抗探针(含状态序列测试) + 逐条摩擦五向归因
        end
    end
```

### 6.2 多模型梯度横向盲测机制（Coder Matrix）
为避免单一廉价模型的个体偏好误导语言改进决策：
- **常规模块（约 70%）**：单编码器运行（默认高性价比快模型，如 `claude-haiku-4-5` 或 `gemini-4-flash`），优先保障标准库建设吞吐与低成本；
- **标尺抽样模块（每批次抽 1～2 个代表模块，约 30%）**：开启编排器 `impl_matrix`，对同一份盲盒 `.jni` 同步盲跑 **3 个梯度模型**（例如：① 超小端侧档 `qwen2.5-coder:3b`；② 云端轻量快模型 `haiku` / `flash`；③ 中档主力模型 `sonnet-low` / `neon-medium`）。仅主编码器结果进入任务分支验收合入，其余梯度模型的完整 `attempts.jsonl` 同步汇入摩擦分析与 SFT/DPO 语料库。
- **决策价值**：若某语法点在三个梯度模型上均高频报错，说明是实打实的 **Skill 缺口或语言表面摩擦**；若仅 `3B` 写错算法而快模型与中档模型首稿全过，则准确归入 `MODEL_FLOOR`，避免对语言做过度补丁。

### 6.3 每批次摩擦五向分流与迭代节奏（Batch Retro）

每完成 1 个批次（3～4 个模块），必须执行一次 **批次摩擦复盘（Batch Retro）**，所有在 `attempts.jsonl` 中导致 `attempt > 1` 的失败事件按五类去向闭环处置，不留模糊地带：

| 归因类别 | 判定标准 | 闭环动作与落盘位置 | 生效时点 |
| :--- | :--- | :--- | :--- |
| **`SKILL_GAP`** | 现行规范明确且合理，但 [`jenny-coding` Skill](../../.agents/skills/jenny-coding/SKILL.md) 未提及或缺少正反对照卡片 | 更新 `.agents/skills/jenny-coding/` 与 [`jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)，升小版本号 | 下一批次立即生效，观察同码复发率是否归零 |
| **`DIAG_RECIPE_WEAK`** | 编译器报错码正确，但 `message` 或 `fixRecipe` 表述抽象/误导，导致模型修错方向（`Heal` 轮数 ≥ 2） | 开编译器诊断文案优化小单，改进 `next/08` 注册表与对应 `FIX_*` 处方 | 随下一编译器批次合入 |
| **`COMPILER_DEFECT`** | 编译器内部异常、合法写法误拒、非法写法漏放或 `jrt` 假错误 | 经 `ledger_seq.ts` 领 `Dxxx` 登记 [`docs/ledger/compiler.md`](../ledger/compiler.md) 并补最小复现 | 阻塞当前批次的优先修，非阻塞项排期修 |
| **`SPEC_ERGONOMICS`** | Skill 已写明、诊断也清晰，但多模型在自然编码直觉下仍反复踩坑（铁律 5 同根因连续两批复发） | 经 `ledger_seq.ts` 领 `AFxx` 登记 `docs/ledger/ai_friction.md`，积累实测频次证据；满两批复发则起草语言微调提案报用户裁定 | 用户拍板前绝不私改规范 |
| **`MODEL_FLOOR`** | 与 Jenny 语法无关的纯算法边界失误（如二分查找死循环、Base64 填充算错） | 直接收入 `pref_dpo_pairs.jsonl` 与 `traj_self_heal.jsonl` 作为阶段二训练负样本/自愈样本 | 留供阶段二 SFT/DPO 消化 |

---

## 7. 验收质量红线（绝不因快模型编码而降格）

每个合入 `library/std/` 的模块，无论编码线用了多廉价的模型，准出时必须同时满足以下 6 条硬标准：

1. **Checklist 合规**：已在 `library/std/CHECKLIST.md`（及子域 `CHECKLIST.md`）登记，无冗余膨胀 API，命名与参数顺序全库一致；
2. **零诊断通过**：`node compiler/src/jenny.ts check` 零错误、**零警告**（`W` 码同样要求清零），配对检查 `E0107`/`E0108` 全绿；
3. **双层测试全过**：设计线预埋的基础 `jenny_test` + 验收线独立编写的留出对抗探针在 `jenny run --strict-handles` 下 100% `pass`（零 `leak`、零 `violation`、零轻微级存活 guard 事件）；
4. **容器/编解码必过状态机差分测试**：Batch 1A-5 与 1A-6 的全部编解码器与容器模块，验收探针须包含 **不少于 2,000～10,000 步确定性伪随机操作序列测试**（对比简单参考模型校验长度、元素值与析构计数恒等）；
5. **安全边界洁净**：Wave 1A 模块一律要求零 `@unsafe`；仅 `BumpArena` / 逃逸守卫模块按规范最小范围使用 `@safe`，且每处 `@safe` 须在注释写明为何满足存活不变量；
6. **语料与摩擦完整归档**：本单 `attempts.jsonl` 非空（首稿 `seq=1` 已完整捕获），验收报告已给出摩擦归因汇总，成功导出 SFT 记录。

---

## 8. 向第二阶段（外围库开放小模型自主设计 + 实现）的衔接条件

当本计划中的 `library/std` 核心模块初步建立、且小模型在 `packed_loop` 下的高频 `SKILL_GAP` 与 `DIAG_RECIPE_WEAK` 摩擦趋于收敛后，无缝切入 [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md) §3 定义的**编排器第二阶段（`pkg_factory`）**：
1. 选题扩展至标准库以外的独立生态包（如 `json`、`toml`、`cli`、`url`、`http` 等）；
2. 将已建成的 `library/std/**/*.jni` 声明摘要作为稳定依赖底座一次性打包注入，**把 `.jni` 模块蓝图设计与 `.jn` 代码实现同步开放给廉价小模型处理**；
3. 前沿大模型集中精力守住最终双向验收关口（审查契约完备性 + 运行留出对抗探针），观测小模型从“按图施工”升级到“用 Jenny 设计模块契约”的完整表现。
