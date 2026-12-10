# Jenny AI 编码语法卡与 Skill 干净沙箱盲测及摩擦迭代自检报告

- **日期**：2026-11-28
- **任务 ID**：`T-20261128-ai-coding-skill-v1`
- **执行方**：`agy-code`（自检通过，待独立验收）
- **基准提交**：`develop` @ `318dcbd3d`（工作树分支 `ai-skill-v1`）
- **关联计划**：[`docs/plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md`](../plan/archive/2026-11-28_ai_coding_skill_and_trial_plan.md)
- **交付产物**：
  - 核心 Skill 包：[`.agents/skills/jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)、[`references/memory_domains.md`](../../.agents/skills/jenny-coding/references/memory_domains.md)、[`references/builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
  - 单文件极简语法卡：[`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)

---

## 1. 实验设计与干净上下文隔离方案

为真实模拟外部开发者 / 编码 Agent 在**不接触 Jenny 编译器源码、不读 19 卷语言规范、不看历史语料答案**的前提下使用 Jenny 编码，本实验采用严格的物理与上下文双重隔离：

1. **仓库外临时沙箱**：在系统临时目录构建独立沙箱，仅拷贝 `skills/jenny-coding/` 三份文档与任务输入文件（无 `AGENTS.md`、无 `MEMORY.md`、无规范卷、无参考 `.jn`）。
2. **零历史子 Agent 盲测**：使用专用 `jenny-cleanroom-coder` 角色启动无对话历史的独立子 Agent，系统提示词禁止访问主仓库任何路径，仅把 `jenny_cli.mjs` 当作黑盒编译器调用。
3. **首稿自动遥测快照（防自愈掩盖首轮摩擦）**：`jenny_cli.mjs` 包装器在子 Agent 第 1 次执行 `check`（`seq=1`）时自动将首稿 `.jni`/`.jn` 落盘快照并记录退出码与全部诊断码，确保 100% 客观统计真实的 `Pass@1` 与首轮报错分布。
4. **A 组物理盲测隔离**：A 组（取自 `benchmarks/seed_10`）在沙箱内物理剥离 `.jni` 中的 `jenny_test` 围栏；子 Agent 完稿后，由外层评估脚本合并完整官方 `.jni` 执行 `node compiler/src/jenny.ts run` 盲测验收。

---

## 2. 前置探针与示例自证中的先行发现（构建 `v1.0` 阶段）

在正式启动子 Agent 盲测前，通过核查现有内部文档并对初版示例执行 `jenny.ts run` 自检，先行拦截了 **3 项高频隐藏陷阱**（已直接写入 `v1.0`）：

| 编号 | 先行发现 | 规范依据与编译器实测现象 |
| :---: | :--- | :--- |
| **P1** | 内部选型手册存在旧语法残留（已随本单补充对齐） | [`memory_domains_best_practices.md`](../design/memory/memory_domains_best_practices.md) 原文残留了 `match` 臂 `=>`、隐式脱壳传参、`guard val ...` 非法语法、裸块 `{ ... }` 建议及已随 `P-35` 废除的 `BumpArena<'a>` 品牌记号；已全卷对齐现行规范且全部同步示例经 `jenny.ts run` 实测通过。 |
| **P2** | Jenny 无独立裸块语句 `{ ... }` | 依 `next/00` 附录 A `Stmt` 产生式，函数体内写 Rust 风格的裸作用域块 `{ var g = h.get_mut()?; ... }` 报 `E0105_JN_PARSE_ERROR`；提前归还 `borrow` 守卫须使用 **`drop g`** 语句或内联位置调用 `h.get_mut()?.field = v`。 |
| **P3** | `match` 臂右侧是 `Expr \| Block` | `Pat -> return v` 或 `Pat -> raise Err.Bad` 因 `return`/`raise`/`=` 属 `Stmt` 而非 `Expr` 触发 `E0105`；必须写为值表达式 `return match x { Pat -> v }` 或加花括号 `Pat -> { return v }`。 |

---

## 3. 第 1 轮干净沙箱盲测实测结果（`Skill v1.0`，共 8 题）

### 3.1 逐题实测矩阵

| 题号 | 题型与考察特性 | `seq=1` 静态 `check` (`Pass@1`) | 首稿诊断码 (`seq=1`) | 自愈至 `check` 全绿轮数 | `jenny run` 验收结果 |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **`A1`** (`B02_http_parser`) | `.jni -> .jn` 盲写：`str` 视图、`invariant`、`requires ... else` | ✅ **通过** | `[]`（0 错 0 警） | 0（`Pass@1`） | 官方盲测 `2/2` 通过 |
| **`A2`** (`B05_order_pipeline`) | `.jni -> .jn` 盲写：三层错误截断 `T ! E` / `T ! (E\|AnyError)` / `T!`、`.as<i64>()` | ✅ **通过** | `[]`（0 错 0 警） | 0（`Pass@1`） | 官方盲测 `1/1` 通过 |
| **`A3`** (`B08_storage_decorator`) | `.jni -> .jn` 盲写：`mut self` 配额不变量与 `old()` 后置契约 | ✅ **通过** | `[]`（0 错 0 警） | 0（`Pass@1`） | 官方盲测 `2/2` 通过 |
| **`B1`** (`expr_tree_heap`) | 从零写 `.jni+.jn`：递归 `enum` + `heap Expr` + `*` 显式解引用 + `match` + `Vec` | ✅ **通过** | `[]`（0 错 0 警） | 0（`Pass@1`） | `3/3` 通过（`Pass@1`） |
| **`B2`** (`generic_kv_table`) | 从零写 `.jni+.jn`：`KvTable<K, V>` 泛型、`Tuple` `.p0/.p1`、`Trait` 与 `dyn` | ❌ 未过 | `[E0108_MISSING_ENSURES_FIELD_MUTATION]` | **1 轮**（`Heal@2`） | 避开编译器 `KvTable.new()` 缺陷后 `2/2` 通过 |
| **`B3`** (`handle_session_lru`) | 从零写 `.jni+.jn`：`handle(own)` + 弱柄 `handle` + `borrow(mut)` + `drop` 双向链表 LRU | ❌ 未过 | `[E0105_JN_PARSE_ERROR]`（构造式尾逗号） | **1 轮**（`Heal@2`） | `3/3` 通过（零所有权/句柄语义错误） |
| **`B4`** (`arena_doc_builder`) | 从零写 `.jni+.jn`：无品牌 `BumpArena` + `arena T`/`arena str`/`arena []T` + `@safe` | ✅ **通过**（0 错 1 警） | `[W0306_ARENA_MUT_SLICE_NARROWING]` | 0（消警 + 避 `jrt` `Vec<arena T>` 1 轮） | `2/2` 通过 |
| **`B5`** (`pipeline_closure_stats`) | 从零写 `.jni+.jn`：`new stack`、栈闭包 `fn[threshold, mut count]`、`|>`、具名布尔实参 | ✅ **通过** | `[]`（0 错 0 警） | 0（`Pass@1`） | `5/5` 通过（`Pass@1`） |

**第 1 轮汇总指标（提交态编译器实测）**：
- **静态检查 `Pass@1`**：**`6 / 8`（`75.0%`）**（其中 A 组蓝图盲写 **`3 / 3 = 100%`**，B 组从零双平面构建 **`3 / 5 = 60.0%`**）；
- **静态检查 `Heal@2`**：**`8 / 8`（`100.0%`）**（两道未首轮通过的题目均仅用 1 次编辑即清零静态错误）；
- **跨语言禁用语法幻觉率（SHR：`&T` / `&mut` / `<'a>` / `let` / `::` / `Option` / `Result` / `match =>`）**：**`0 / 8`（`0.0%`）**。

---

## 4. 首轮暴露的四类核心摩擦根因与 `v1.1` / `v1.2` 改进闭环

| 摩擦编号 | 触发题目 | 真实根因分析 | `Skill` / 语法卡针对性升级措施 |
| :---: | :---: | :--- | :--- |
| **F1** | `B3` | **构造表达式尾逗号陷阱（语法不对称 + 误导性报错）**：`StructDecl`/`EnumDecl` 允许尾逗号，但 `next/00` EBNF 中 `ConstructExpr` 的 `InitList` **不允许尾逗号**。子 Agent 写出 `return HandleLru { ..., tail: null, }` 时，解析器试探解析失败回溯为 `HandleLru` + `{`，报出误导性的 `期望表达式，得到 '{'` 与 `期望循环标签名`。 | 在 `SKILL.md` §2 幻觉禁忌表与 `jenny_syntax_card.md` 显式加粗禁止构造表达式/实参列表尾逗号，并指明该误导性报错特征。 |
| **F2** | `B2` | **`pub fn (mut self)` 字段直改强制 `ensures`（`E0108`）**：子 Agent 在 `KvTable.put` 中写了 `self.entries[i] = ...` 但未在 `.jni` 为 `put` 写 `ensures`，触发 `E0108`（`v1.0` 未提及 `E0108` 触发条件）。 | 在 `SKILL.md` §1 霍尔契约节与语法卡补入强制规则：凡 `pub fn (mut self)` 通过 `=`/`+=`/`self.f[i] = ...` 直接修改字段，必须在 `.jni` 声明至少一条 `ensures`。 |
| **F3** | `B5` | **`new stack` 切片原位可写性误解**：`v1.0` `builtins_and_stdlib.md` 将 `[]T` 笼统标为“只读元素”，误导子 Agent 以为 `new stack [n]i64 { fill: 0 }` 无法写 `scratch[i] = v` 而额外申请了 `Vec<i64>`（实测 `next/07 §2.6` 在 `var scratch` / `mut s: []T` 下完全支持 `scratch[i] = v`）。 | 修正 `memory_domains.md` §3.4、`builtins_and_stdlib.md` §3 与语法卡：明确 `var buf = new stack [n]T { fill: 0 }` 支持原位下标写入 `buf[i] = v`。 |
| **F4** | `B2`/`B4`/`B5` + 次轮 `R2` | **表面细节澄清**：① `.jn` 是否重述 `.jni` 的 `pub struct`/`enum`；② 非空值 `v: T` 向 `T?` 隐式拓宽免 `some(v)`；③ `a.empty_slice()` 返回 `arena(mut) []T` 赋给 `arena []T` 触发 `W0306`；④ **C15 弱柄判空语义**：`handle T` 销毁后按 C15 规范化等于 `null`，故 `w != null` 判断的是“当前仍存活”而非“曾经传入过依赖”。 | 全数合入 `SKILL.md` §1/§3.3/§3.4 与 `memory_domains.md` §3.2/§3.3（最终定稿为 `v1.2`）。 |

---

## 5. 第 2 轮干净沙箱留出复测结果（升级后，4 道全新高难留出题 `R1`–`R4`）

为检验改进是否真正消除摩擦（而非过拟合原题），设计了 4 道专门精准打击首轮全部摩擦点且不给契约提示的全新双平面编程题（`R1`～`R4`），由 2 个全新零历史子 Agent 执行：

| 留出题号 | 针对性压力点（全部从零写 `.jni` + `.jn`） | `seq=1` 静态 `check` (`Pass@1`) | 首稿诊断码 (`seq=1`) | `.jn` 实现修改次数 | 最终 `jenny run` 结果 |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **`R1`** (`generic_prio_queue`) | 泛型 `PrioQueue<T: NonView + Clone>`、`mut self` 直改字段与 `self.items[i] = ...`（不提示 `ensures`，测 `E0108`）、`Tuple`、`Trait` + `dyn`、自由泛型构造器 `make_prio_queue<JobTag>(4)` | ✅ **通过** | `[]`（**0 错 0 警**） | **0 次**（`Pass@1`） | `1/1` 通过（`Pass@1`） |
| **`R2`** (`handle_dag`) | `handle(own) TaskNode` + 双弱柄依赖图、多字段构造式（测尾逗号 `E0105`）、`mut self` `completed_count`（测 `E0108`）、取消节点致弱柄失效 | ✅ **通过** | `[]`（**0 错 0 警**） | 1 次（补布尔位区分未设依赖与 C15 已销毁依赖，已回填 `v1.2`） | `2/2` 通过 |
| **`R3`** (`arena_sexpr`) | 无品牌 `BumpArena` S-表达式树、`arena str`、`arena []arena Sexpr`（测零 `W0306` 警告与无 `Vec<arena T>`）、`@safe`、双错误联合 `! (SexprError \| ArenaError)` | ✅ **通过** | `[]`（**0 错 0 警**） | **0 次**（仅调 `.jni` 1 行单行断言绕开 `jrt` 缺陷） | `7/7` 通过 |
| **`R4`** (`stack_hist`) | `var buckets = new stack [num_buckets]i64 { fill: 0 }` **原位 `buckets[b] += 1` 零堆分配**、多可变捕获栈闭包、`|>` 占位符、单行 `=>` 断言 | ✅ **通过** | `[]`（**0 错 0 警**） | **0 次**（`Pass@1`） | `8/8` 通过（`Pass@1`） |

**两轮对比总结**：
- 从零编写复杂 `.jni + .jn` 双平面模块的**首稿静态零错误零警告率**从第 1 轮 B 组的 **`2 / 5`（40% 零警零错，`60%` 零错）** 提升至第 2 轮留出集的 **`4 / 4`（`100.0%` 首稿 `0` 错误、`0` 警告）**；
- 首轮出现的 `E0108`、`E0105`（尾逗号）、`W0306` 以及退化使用 `Vec` 替代 `new stack` 的现象在第 2 轮 **100% 归零**。

---

## 6. 实战试用顺带照出的编译器 / `jrt` 既有问题清单（供后续排单参考）

干净沙箱里真实 AI 编码的组合方式跳出了人工单测套路，顺带暴露出 **4 项编译器 / `jrt` 既有缺陷与 2 项语言人体工学改进建议**（本单按边界不改编译器、未动台账，汇总如下供用户决定是否登记排期）：

1. **[编译器 + `jrt` 缺陷] 用户泛型结构体的零参关联函数缺失实例化注解（`B2` 撞出，关联 `D41`）**：
   - **复现**：为 `pub struct KvTable<K: NonView + Eq + Hash, V: NonView + Clone>` 实现 `pub fn new() -> KvTable<K, V>`，在 `.jn` 内写 `val t: KvTable<String, i64> = KvTable.new()` 触发检查器内部崩溃 `TyCoverageError`（`CallExpr` 未定型）；在 `jenny_test` 内同样写法通过 `check`，但 `jenny run` 报 `unrunnable: 泛型关联函数 KvTable.new 缺检查器实例化注解`（内建 `Vec.new()` 有特判，用户泛型类型未接通期望类型下推）。
2. **[`jrt` 缺陷] `arena str` 借出 `str` 与字符串字面量做 `==` 触发跨族比较 `illtyped`（前置探针撞出，B2a 交互回归）**：
   - **复现**：`val a = BumpArena.new(64); val lbl: arena str = a.alloc_str("item"); val s: str = lbl.get()?; return s == "item"`（以及 `@safe` 下 `*lbl == "item"`）静态 `check` 零错误，`jenny run` 报 `illtyped: jrt：跨族比较 guard == str`（`jrt.ts` `eq()` 未解开 `ArenaStr` 的 `KR` 读守卫包装）。
3. **[`jrt` 缺陷] `Vec<arena T>` 调用 `Vec.new()` 无法发射运行时字典（`B4` 撞出）**：
   - **复现**：`var sub: Vec<arena DocNode> = Vec.new()` 静态 `check` 零诊断通过（`arena DocNode: ArenaStorable` 自动满足 `NonView`），`jenny run` 报 `unrunnable: 泛型构造注解实参无法发射字典`。
4. **[`jrt` 缺陷] `jenny_test` 单行断言 `=> err(...)` 在错误联合 `! (UserErr | ArenaError)` 上比对失败（`R3` 撞出）**：
   - **复现**：`eval_sexpr(null)` 返回 `i64 ! (SexprError | ArenaError)`，在 `test` 块内 `assert(eval_sexpr(null) is err(ArenaError.Invalid))` 通过，但单行断言 `eval_sexpr(null) => err(ArenaError.Invalid)` 报 `蓝图断言不成立`。
5. **[语法/诊断人体工学建议，供后续评估]**：
   - **构造表达式尾逗号**：目前 `struct` / `enum` / `error` 声明均允许尾逗号，唯独 `ConstructExpr`（`Point { x: 1, y: 2, }`）不允许，且回溯后报误导性的 `期望循环标签名`；若未来允许 `InitList` 尾逗号（或在解析器给出明确尾逗号提示），对人类与 AI 多行代码编辑都更友好。
   - **`BumpArena.empty_slice()` 返回类型**：0 长切片无任何可写元素，目前返回 `arena(mut) []T` 导致赋给只读 `arena []T` 字段时报 `W0306` 窄化警告（实践中改用内建 `null` 可零警告替代）。
