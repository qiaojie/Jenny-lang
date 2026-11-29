# BAML Agent 原生工具链与编译器工程实践深度拆解报告

> **调研日期**：2026-11-29
> **调研对象**：本地克隆仓库 `BoundaryML/baml`（`HEAD = dd7bc974ee`，2026-11-27）
> **前置总览**：[`baml_language_survey.md`](./baml_language_survey.md)（语言定位演进、类型/并发/错误模型与运行时全景）
> **对照基线**：Jenny [`jenny.ts`](../../compiler/src/jenny.ts)、[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)、[`jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)

---

## 导言：BAML 工具链解决了什么核心工程痛点？

任何面向 AI 时代设计的新语言都会遭遇三重现实阻力：
1. **预训练语料缺失与版本漂移**：大模型权重里没有新语言的准确语法，只会按 Rust / TypeScript / Python 的肌肉记忆瞎猜 API 与关键字；即便项目提供了 `SKILL.md`，编译器迭代几周后文档也会迅速过期。
2. **Agent 迭代过程中的“面条补丁”与上下文浪费**：Agent 修 bug 时极易堆砌深层嵌套分支，且传统人类向的彩色多行源码框线报错、全量符号倾倒会迅速吞噬上下文窗口。
3. **多模块大型编译器由 Agent 协作演进时的架构腐化**：跨包辅助函数标成 `pub` 后沦为无人调用的死代码、非法跨层依赖悄然滋生、增量缓存与真实全量检查结果静默偏离。

BAML 在 `baml_language/` 工作区中用一套高度正交的机械化工程体系正面回应了上述三大痛点。本文基于源码逐模块拆解其 **8 项高价值机制**，并在第二部分给出面向 Jenny 的分级吸收路线。

---

## 第一部分：八大核心机制源码级拆解

### 1. 语言自省与零幻觉知识检索（`baml describe`）

涉及源码：`crates/baml_cli/src/describe_command.rs`、`crates/baml_ide/src/{describe.rs, search.rs}`、`crates/baml_builtins2/{src/language_docs.rs, keyword_docs/*.yaml}`。

BAML 在 `SKILL.md` 开篇立下铁律：**“The CLI is the documentation. Never guess the stdlib; run `baml describe <name>`.”** 其底层实现包含四项精巧设计：

#### 1.1 四源合一的单一查询入口与完整性单测守卫
`baml describe` 不区分“查项目代码”“查标准库”还是“查语法手册”，在单一入口按优先级解析四类对象：
1. **当前项目与标准库符号**（包、命名空间、`class`、`enum`、`interface`、函数、字段、方法）：对于自举标准库（`baml_std/*.baml`，编译期 `include_str!` 嵌入二进制），不仅打印紧凑签名（`shape`），还直接输出**完整函数实现源码（`full_body`）**、签名依赖类型（`dependencies`）、项目内引用点（`references`）以及适用于该类型的所有接口实现（含 `in-body`、`out-of-body` 与泛型覆盖实现，对齐 `rustdoc`）。
2. **语言概念与属性词条**（`baml_keywords.yaml`，1,304 行）：覆盖 `match`、`patterns`、`spawn`、`is`、`@alias` 等语法概念，由 CLI `describe` 与编辑器 LSP Hover 共享同一份编译期解析的静态表。
3. **外来语言肌肉记忆拦截表（TypeScript Crosswalk，`ts_keywords.yaml`）**：
   专门收录 Coding Agent 最常按 TS/JS/Java 习惯误搜但 BAML 不存在的 20+ 个保留字（如 `switch`、`instanceof`、`typeof`、`async`、`new`、`this`、`import`、`try`、`finally`、`undefined`、`private`、`yield`）。当 Agent 执行 `baml describe instanceof` 或 `baml describe try` 时，不报冰冷的“未找到符号”，而是直接返回精准纠偏与跳转指引：
   - `instanceof` → `"BAML uses is for type checks." (see: is)`
   - `try` → `"BAML uses postfix catch / catch_all on expressions." (see: catch)`
4. **注册表 100% 覆盖单测守卫**（`language_docs.rs:51-70`）：单测直接遍历编译器底层 `baml_base::SCHEMA_ATTRIBUTE_SPECS`、`CLIENT_CONFIG_KEY_SPECS` 与核心内建类型，强制断言每一项都存在对应的 `describe` 主题，新增属性漏写说明直接阻断 CI。

#### 1.2 面向截断预算的渐进式 Facet 披露（Progressive Facet Disclosure）
为防止大类或大接口撑爆 Agent 上下文，文本模式默认开启 `--limit 30` 行截断（末尾提示 `... N more (use --limit M for all)`）。为此，`SymbolKind::Interface`（`describe.rs:99-110`）在数据结构层将每个成员拆分为 `(declaration, docstring, body)` 三个独立切面：渲染器**先枚举完所有成员的声明签名，再展开文档注释，最后才展开默认方法体**——确保即使在 30 行预算被截断的情况下，Agent 也一定能先看到完整的接口表面契约，而不会被第一个方法的长注释挤掉后续方法名。

#### 1.3 双词表分词排序检索（`baml describe --search`）
当 Agent 只知道“想做什么”（如 `baml describe --search 'read a file'`）而不知道函数名时，`search_ranked`（`baml_ide/src/search.rs:127-260`）采用纯词法但极高信噪比的打分器：
- **跨命名风格统一分词（`haystack`）**：同时按标点与驼峰边界（`ZonedDateTime` → `" zoned date time "`）切分全词，拒绝子串匹配噪音（防止搜 `run` 命中 `trunc`）。
- **`Query { relevance, names }` 双词表分离**（`search.rs:175-220`）：像 `get`、`set`、`all`、`any`、`use` 这类高频词在文档注释里纯属噪音，若统一作为停用词过滤，搜 `get` 就找不到真正叫 `get` 的方法；若不过滤，所有含 `"get"` 的长文档都会刷屏。因此查询词被一分为二：`relevance` 过滤停用词与 $\le 2$ 字符短词用于给文档和父路径打分；`names` 保留所有 $\ge 2$ 字符词专门匹配符号本名。
- **内部符号自动隐身与视角化可粘贴路径**：除非查询词本身含 `_`，否则自动屏蔽标准库内部辅助项（`Internals::for_query`）；所有命中结果的 `path` 一律按当前包视角渲染，保证复制粘贴回 `baml describe <path>` 100% 可解析；未命中精确名称时则用 Jaro-Winkler 相似度给出 `did you mean?` 候选。

---

### 2. 脱糖前 AST 级代码质量与认知复杂度度量（`baml codequality`）

涉及源码：`crates/baml_compiler2_metrics/src/{lib.rs, structure.rs, npath.rs, calls.rs, lines.rs}`、`crates/baml_cli/src/codequality_command.rs`。

BAML 没有引入繁琐的风格 Lint 规则集，而是直接在编译器内建了毫秒级结构复杂度分析器，并在 `SKILL.md` 中要求 Agent **每写完一个函数就跑一次 `baml codequality --functions`，审视突兀的高复杂度函数并趁热简化**。

#### 2.1 为什么必须在 AST 层而非 MIR 层计算？
`baml_compiler2_metrics/src/lib.rs:3-7` 明确指出：MIR 降级会引入大量作者从未手写过的合成控制流分支（`for` 循环脱糖、空值短路分派、`catch` 类型匹配跳表、窄化分支），在 MIR 上算复杂度会严重失真。因此：
- **行数统计（`lines.rs`）** 读取保留注释的无损语法树 CST，精确剥离空行、纯注释行，并将文件外层生产代码行数（`lines`）与 `test` / `testset` 块内行数（`test_lines`）严格分开；
- **控制流指标（`structure.rs`、`npath.rs`）** 单遍扫描脱糖前的 `compiler2_ast::ExprBody`（对无手写体的 LLM 函数则按同一套规则扫描其提示词模板中的条件与循环插值段！）；
- **扇入与扇出（`calls.rs`）** 读取类型推导决议表（穿透接口调用统计所有实现目标，排除自递归调用与 `@spec` 等编译器合成伴生函数）。

#### 2.2 鼓励地道写法的认知复杂度（Cognitive Complexity）赋权细节
对比 `structure.rs:46-180` 中的 McCabe 圈复杂度（`cyclomatic`）与 Sonar 认知复杂度（`cognitive`），可以看到其权重设计完全服务于引导更清晰的编码风格：

| 语法构造 | 圈复杂度（测试用例覆盖下界） | 认知复杂度（人类/Agent 阅读负担） | 工程导向效果 |
| :--- | :--- | :--- | :--- |
| `if` / `if let` / 循环 / `catch` / `let ... else` | 每个分支 `+1` | **`+1 + nesting`**，且内部 `nesting + 1` | 严厉惩罚深层嵌套（第 3 层嵌套内的 `if` 一次罚 4 分），迫使改写为卫语句早退 |
| `else if` / `else` | `else if` 记 `+1` | 扁平 **`+1`**（不累加 `nesting`） | 平铺条件链不叠加指数级嵌套惩罚 |
| `match (x) { ... }`（含 $k$ 个分支） | `+(k - 1)`，每个 `guard` 再 `+1` | **整座 `match` 固定只记一次 `+1 + nesting`** | **强烈鼓励用穷尽 `match` 替代 `if-else` 链**——增加枚举变体分支不增加认知罚分 |
| 逻辑算符串 `a && b && c \|\| d` | 每个 `&&`/`\|\|` 均 `+1`（共 `+3`） | 同类算符连写合并记 `+1`，切换算符才累加（共 `+2`） | `a && b && c` 一眼可读不重罚，混写 `&&` 与 `\|\|` 才加罚 |
| 可选链 `?.` 与空合并 `??` | 每个记 `+1` | **`+0`（完全免费！）** | **显式奖励 `map.get(k) ?? throw ...` 的扁平链式写法** |
| 嵌套闭包 `(x) -> { ... }` | 计入外层 | 自身不加基础 `+1`，但内部 `nesting + 1`；内部 `return`/`throw` 不计入外层 `exits` | 鼓励 `map`/`filter` 小闭包，同时抑制在深层分支里再套多层大闭包 |

#### 2.3 渐进聚合与反指标异化设计
`codequality_command.rs` 默认按 `cognitive` 倒序**只展示最差的 Top 10**（`const TOP: usize = 10`），避免百行报表淹没重点；聚合到文件/项目级时，`Metric::additive`（`:119-123`）显式禁止对 `Nesting` 和 `Npath`（Nejmeh 1988 无环路径条数，用 `BigUint` 防指数溢出）做无意义的求和，改取最大值。同时在 `SKILL.md` 中明文警告 Agent：指标只用于定位值得二次审视的异常点，**严禁为了刷低数字而把内聚函数硬拆成碎片转发函数**。

---

### 3. Agent 原生 CLI 输出协议与版本锁定的 Skill 门禁

涉及源码：`crates/baml_env/src/lib.rs`、`crates/baml_cli/src/{output/mod.rs, output/report.rs, agent_command.rs, skill_check.rs}`、`crates/baml_compiler_diagnostics/src/render.rs`。

#### 3.1 “命令禁写 `stdout`”的强类型分发契约
在 `output/report.rs` 中，除透传标准流的 `lsp` 和 `run`（实现 `RawCommand`）外，所有 CLI 子命令一律实现 `Command` Trait，**严禁直接操作 `stdout`**：
- 子命令只能返回 `Outcome<Self::Output>`（其中 `Output: Report + Serialize`），由顶层分发器根据全局 `--output-format`（`text` / `json` / `jsonl`）统一写出；即使命令执行失败（如 `baml test` 存在挂掉的用例），仍正常返回携带非零 `ExitCode` 的结构化 `Outcome`，确保 `--output-format json` 永远在 `stdout` 吐出唯一合法的 JSON 文档，所有进度、状态、告警与诊断严格走 `stderr`。
- `output/mod.rs:220` 甚至将全局 `policy()` 设为模块私有：子命令的 `Report::text` 只拿到剥离了身份信息的 `Style(color, hyperlinks)`，从类型层面杜绝某个子命令私自对人类和 Agent 拼出不同语义的 `stdout` 文本。

#### 3.2 零隐私泄露的 Agent 环境探针与专属紧凑诊断格式
`baml_env::agent::detect`（`baml_env/src/lib.rs:20-85`）按确定性优先级检测运行宿主：
1. 优先读取通用显式标识 `AI_AGENT`；
2. 依次探测主流 Coding Agent 注入的环境变量：`CLAUDECODE`、`CODEX_SANDBOX`、`PI_CODING_AGENT`、`OPENCODE_CLIENT`、`CURSOR_TRACE_ID`、`REPL_ID` 及兜底布尔标记 `AGENT`（注意：对含会话 ID 或凭证路径的标记变量，**只判非空且非 `"0"`，绝不解码或上报变量原值**）。

一旦探针识别出当前处于 Coding Agent 环境，全局 `OutputPreset::Auto` 自动切换为 `Agent` 预设（`output/mod.rs:270-338`）：
- 关闭 `stdout`/`stderr` 的 ANSI 颜色与 OSC-8 终端超链接，关闭一切动态进度条（`progress: false`）；
- **诊断渲染器自动切为 `DiagnosticFormat::Agent`（`render.rs:1086-1165`）**：既不像 `Human` 模式那样用 `miette` 画满 10 行 ASCII 源码框线（Agent 本来就能按行号读文件，框线纯属浪费 Token），也不像单行 `Concise` 模式那样丢弃次要位置信息，而是输出极高信息密度的结构化坐标流：
  ```text
  baml_src/main.baml:14:12-14:25 error[E0001]: Expected int, found string
    secondary baml_src/types.baml:4:5-4:18: declared here
    related baml_src/main.baml:9:3-9:10: inferred from this binding
  ```
  且当主标注文本与顶层 `diagnostic.message` 相同时自动去重省略 `primary:` 行。

#### 3.3 工具链版本强绑定的 `SKILL.md` 自动校验门禁
这是解决“新语言演进导致 Agent 写旧语法”最干脆利落的工程方案（`agent_command.rs` + `skill_check.rs`）：
1. **二进制同源内嵌**：`skills/baml-core/SKILL.md` 通过 `include_str!` 直接编译进 `baml-cli`，构建产物导出时将模板中的 `{{BAML_TOOLCHAIN_VERSION}}` 替换为 `baml_version::CANONICAL_VERSION`；
2. **双目录原子安装与单槽备份**：`baml agent install` 自动向上定位项目根（严格以 Git 顶层目录与 `$HOME` 为安全边界，防止误污染家目录），通过临时目录原子替换同时写入 `.agents/skills/baml-core/SKILL.md`（Codex / OpenCode）与 `.claude/skills/baml-core/SKILL.md`（Claude Code），并将上一版备份至子目录 `baml-old_skills/`（深一层目录，避免被 Agent 扫描器重复加载）；
3. **人机分级的运行期门禁**：每次运行 CLI 时，`skill_check::check` 读取工作区 `SKILL.md` 头部的 `baml-toolchain-version` 与当前二进制版本比对——人类终端下策略为 `Warn`（仅打印黄字提醒），**而在 Agent 环境下自动升格为硬门禁 `Require`**（即便 Agent 显式传了 `--output-preset human` 也不豁免，`output/mod.rs:512`），版本不匹配或未安装直接报错退出，强制 Agent 先执行 `baml agent install` 刷新记忆再继续编码。

---

### 4. Salsa 防火墙“无 Span 铁律”与双轨诚实预言机

涉及源码：`baml_language/ARCHITECTURE.md`、`crates/baml_cli/src/diagnostics_cache_oracle.rs`、`baml_language/TEST_INSTRUCTIONS.md`。

1. **记忆化查询“无 Span 铁律”**：
   Salsa 依赖查询返回值的 `PartialEq` 实现 Early Cutoff（结果未变则阻断下游重算）。`ARCHITECTURE.md` 指出在查询返回值里塞源码区间 `TextRange` 是一个双输陷阱：若 `PartialEq` 比较 Span，文件头加一行注释导致后续所有声明字节偏移平移，整棵依赖树全部失效重算；若 `PartialEq` 故意忽略 Span，Salsa 判定相等直接复用旧缓存，下游诊断将**永久打印过期的错位行号**。
   BAML 的解法是：**用声明名 + 冲突序号的哈希作为位置无关主键 `LocalItemId`**，将粗粒度 `no_eq` 语法索引拆成两套平行细粒度查询——供类型检查消费的纯语义防火墙查询 `class_data` / `function_data`（完全不含任何 `TextRange`，类型引用改存局部无 Span `TypeRefId`），以及仅供报错渲染按需读取的 `class_source_map` / `function_source_map`。
2. **磁盘诊断缓存的诚实预言机（`diagnostics_cache_oracle.rs`）**：
   CLI 跨进程磁盘热缓存极易在编辑、删文件或警告跨文件依赖时漏报/多报。BAML 专门编写了端到端磁盘往返预言机测试（并内置环境变量开关 `DEV_BAML_BUILD_CACHE_VERIFY=always`）：每次热加载产出 `served_render` 后，旁路新建一个完全无缓存、无种子的空白数据库 `db_honest` 跑全量检查产出 `honest_render`，强制断言二者渲染字符串**逐字节一致**（包括 `E0146` 死代码警告等非阻断项）。
3. **预编译标准库切片提速 23 倍 + 字节码等价预言机 + Opt-in IR 快照**：
   - `cargo nextest` 每测试一进程，每次重编 50+ 个标准库文件曾耗费约 23 CPU 分钟。`baml_test_support` 在 `build.rs` 构建期一次性预编好标准库切片供单测拼接，并用 `stdlib_prefix_equivalence.rs` 在语料库上比对“拼接预编标准库”与“从头全量编译”的序列化字节码逐字节相等，将耗时压至 **1 分钟以内**且零失真（同时明确拒绝把标准库挂为无源码包，因为那会漏测穿透标准库函数体的 `SysOp` 降级与 `E0153`/`E0163` 检查）。
   - `corpus_snapshot_policy.rs` 规定全语料 100% 跑通检查与字节码生成、诊断快照全覆盖，但 **HIR/MIR/字节码快照必须按函数名显式白名单登记并写明守护的回归原因**，彻底终结“改一处编译器内部表示就要盲目 `insta accept` 几百个快照文件”的顽疾。

---

### 5. 全工作区架构与死公有符号守卫（`cargo stow` + `cargo hawk`）

涉及源码：`baml_language/stow.toml`、`crates/tools_stow/`、`baml_language/hawk.toml`、`crates/tools_size_gate/`。

当 75 个 Crate 的大型工作区频繁由多个 Agent 并发修改时，单靠代码审查很难守住模块边界与公有 API 卫生。BAML 自研并常态化运行三把静态闸门：
1. **`cargo stow`（架构依赖与命名空间闸门）**：
   在 `stow.toml` 中声明式定义每个 Crate 家族（`baml_*`、`bex_*`、`btel_*`、`bridge_*`、`sys_*`）的合法子前缀与依赖白名单（支持 `regular_deps_only` 区分生产依赖与测试依赖）：
   - 强制所有库 Crate 用 `thiserror` 建模强类型错误，仅允许 `*_cli` / `baml_exec` / `baml_pack_host` 等顶层入口依赖 `anyhow`；
   - 严禁任何 `baml_*` 编译器前端 Crate 依赖 `bex_*` 虚拟机运行时（仅允许后端 `emit` / `linker` 依赖纯数据层 `bex_vm_types`）；
   - 严禁外部模块绕过 `baml_db` / `baml_ide` 直接耦合 `baml_compiler*` 内部 Crate；
   - 同一份 `stow.toml` 还支持 `cargo stow --graph` 一键导出隐藏传递冗余边后的清晰架构图 `architecture.svg`。
2. **`cargo hawk`（跨包死 `pub` 符号猎手）**：
   Rust 内置 `dead_code` 无法发现库 Crate 中无人调用的 `pub` 符号。`cargo hawk` 在 `hawk.toml` 中只登记两个真实发布的生产二进制入口（`baml-cli` 与 `baml-pack-host`），在全工作区做跨包可达性闭包分析，拦截两类腐化：
   - `hawk::dead_public`：整个生产二进制可达图中没有任何调用方的 `pub` 项；
   - `hawk::unnecessary_public`：标了 `pub` 但实际上只在自身 Crate 内部使用的项（应收紧为 `pub(crate)`）。
   所有代码生成或条件编译特例必须在 `hawk.toml` 中以 `level = "expect"` + 必填 `reason` 逐项登记——一旦某豁免项后来被接入生产调用，`expect` 反向触发告警迫使清理过期豁免，保持零腐化（如近期提交 `969da764fa Bring cargo hawk back to zero findings`）。
3. **`cargo size-gate`（产物膨胀闸门）**：跟踪原生二进制与 `bridge_wasm` 构建体积天花板与基线增量，防止不慎拉入重型依赖（为此工作区甚至在 `forks/` 下手写了基于 `reqwest`/`serde` 的极简版 AWS Bedrock SigV4 与 Google Cloud Auth，避开庞大的官方 SDK 栈）。

---

### 6. CAS 惰性遥测、BAML 语义 SQL 与 `baml_code()` 故障反编译转单测

涉及源码：`crates/baml_query_btel/src/{lib.rs, sql.rs, functions.rs}`。

BAML 将“运行态可观测性”与“单元测试生成”打通成了一条极低开销的本地闭环：
1. **写时零 SQL 开销、读时按需惰性水合（Lazy CAS Hydration）**：
   每次 `baml run` / `baml test` 仅顺序追加轻量 BTEL 事件流与 16 字节哈希寻址的 CAS 值快照（含字段级 `@trace.redact` 脱敏标记）。首次执行 `baml local recordings query "<SQL>"` 时，才增量导入未处理事件到可随时丢弃重建的 `.baml/btel/query.sqlite`；表列中只存轻量二进制句柄 `Handle(kind, cas_id, path)`，不访问值列则**零磁盘 Blob 读取**。
2. **`sqlparser` 驱动的语言语义保真 SQL 翻译（`sql.rs`）**：
   用户的 SQL 先由 `sqlparser` 解析为 AST 再改写为底层 SQLite SQL：
   - 路径下标 `input_args['customer']['age']` 被翻译为纯内存字节追加函数 `__btel_nav(handle, 'customer', 'age')`，并在 CTE 与 `FROM` 子查询中保持 `Mode::Keep` 原样透传句柄；
   - 涉及 BAML 值的相等与大小比较全部改写为 `__btel_cmp`，严格执行 BAML 静态类型比较语义，屏蔽 SQLite 臭名昭著的文字列与数字列隐式互转陷阱。
3. **`baml_code()` 一键反编译运行期状态（`functions.rs:925-936`）**：
   自定义 SQL 标量函数 `baml_code(expr)`（底层映射 `__btel_code` → `btel_core::reader::value::render_code`）可将任意录制句柄指向的运行期复杂嵌套实例、枚举乃至**运行期动态构造的反射类型（`type_args['T']`）**直接反编译为合法的 BAML 源码块。结合编译器自动生成的伴生解析函数 `Fn@parse`，Agent 可以用三行命令把任何线上/集成失败现场提取成零网络依赖的确定性离线回归测试。

---

### 7. 容错 AST 控制流图与 `//#` 业务步骤提取（`baml_compiler2_visualization`）

涉及源码：`crates/baml_compiler2_visualization/src/control_flow/{mod.rs, from_ast.rs, flatten.rs}`。

BAML 为复杂多步工作流设计了 `//# Step title` 结构化章节注释约定（`SKILL.md` §Project layout）：
- `from_ast.rs` 直接遍历带 `Missing` 恢复哨兵的 `compiler2_ast::ExprBody`（即使代码正在编辑、存在语法或类型错误也不会崩溃），将 `//#` 注释升格为图中的容器节点 `NodeType::HeaderContextEnter`，将分支、循环与嵌套表达式内调用的所有子函数（`callee_names`）自动聚合到节点元数据上；
- 再经 `flatten.rs` 三遍折叠简化，供 IDE Playground 与调试视图渲染高层业务控制流图，并与运行期日志的 `log_filter_key` 路径精确对齐。

---

### 8. 可审计的渐进式栈逃逸提升报告（`baml_compiler2_rust/src/stack.rs`）

涉及源码：`crates/baml_compiler2_rust/src/{admit.rs, stack.rs}`。

虽然 Jenny 在语言设计上已显式划分存储域，而 BAML 选择在 MIR→Rust 后端对 GC 堆对象做透明栈提升，但 `stack.rs` 的**工程可解释性设计**非常值得未来 Jenny 做 C99 后端优化通道时借鉴：
- 优化器不仅做全程序不动点逃逸分析生成参数位掩码特化体（`{symbol}_stack{mask}`，单函数最多 8 个变体防代码膨胀），还同时产出一份结构化的 **`Vec<StackReport>` / `SiteReport`**（`admit.rs:86-89`）：对每个编译函数中的每一处类分配点，明确记录“是否成功提升为栈对象；若未提升，具体违反了哪一条规则（含可变容器字段 / 被存入堆字段 / 跨可挂起函数传递 / 参与接口动态分发等）”——使后端优化不再是黑盒，单测可直接对优化决策原因做快照断言。

---

## 第二部分：面向 Spinning Jenny 的对照评估与分级吸收建议

结合 Jenny 当前基线（S2 波次收官阶段，拥有 `next/00` 文法、`next/08` 诊断、`next/09` 属性、`library/builtin/*.jni` 内建四大单一真值源、TypeScript 编译器前端/检查器、`tools/preflight.ts` 与多 Agent 编排器 `tools/orchestrator.ts`，后续迈向 `v0.2` C99 后端与 `v0.3` `std` 标准库），可将可借鉴项按投入产出比划分为三个梯队：

### P0 梯队：低改造成本、立竿见影（纯工具链增强，零语言规范变更）

| 序号 | 借鉴机制 | Jenny 现有基础与落地方案 | 预期收益 |
| :--- | :--- | :--- | :--- |
| **1** | **`jenny describe` 统一语言自省与外来词纠偏** | Jenny 已具备四大代码生成真值源（`library/builtin/*.jni` → `builtins_ast.gen.ts`、`diagnostics/registry.gen.ts`、`attributes/registry.gen.ts`、`grammar/`）及模块配对 `.jni` 蓝图。在 `compiler/src/jenny.ts` 新增 `describe [<name \| E0xxx \| @attr>] [--search <kw>] [--limit 30] [--json]`：<br/>① 查类型/函数时输出 `.jni` 契约签名、泛型派生约束与故障码；<br/>② 查 `E0xxx` 或 `@attr` 时直接读注册表输出触发条件与 `FIX` 修复配方；<br/>③ 配一张薄 `crosswalk` 表拦截 Rust/TS 高频误写词（如 `let` → `val`/`var`、`Box` → `heap T`、`Arc` → `shared T`、`&mut` → 形参 `mut`、`::` → `.`、`Result` → `T ! E`）；<br/>④ 在 `preflight` 加守卫确保注册表条目 100% 可查。 | 大幅压缩 Coding Agent 查阅多卷 Markdown 规范的 Token 消耗，直接消灭高频跨语言语法幻觉。 |
| **2** | **`jenny-coding` Skill 版本戳与 CLI 自动校验** | Jenny 已有 `.agents/skills/jenny-coding/SKILL.md` 及 `baml_env` 同类的编排器环境变量。可在 `SKILL.md` Frontmatter 增加规范/编译器基线印章（或对四大注册表摘要算哈希），在 `jenny.ts` / `preflight.ts` 检测 Agent 环境时校验本地工作区（含编排器派生的分支工作树）中的 `SKILL.md` 是否滞后于主干规范裁定。 | 根治多波次规范迭代（如 P-33 / P-35 语法切换）后残留旧记忆引发的反复返工。 |
| **3** | **Agent 专属紧凑诊断渲染格式（`--diagnostic-format=agent`）** | `jenny.ts` 目前支持人类多行源码段渲染（`renderSpan`）与完整 `--ai-json`。可参考 BAML `render_agent`，增加零框线、带精确起止行列坐标、保留次要关联位点与 `修复建议` 的紧凑文本模式，并在检测到 Agent 环境变量时默认启用。 | 在命令行交互自检循环中兼顾可读性与最低 Token 开销。 |

### P1 梯队：中型工程增强（服务编译器防腐化、`v0.3 std` 开发与切片验收）

| 序号 | 借鉴机制 | Jenny 现有基础与落地方案 | 预期收益 |
| :--- | :--- | :--- | :--- |
| **4** | **`jenny codequality`（Surface AST 认知复杂度体检）** | 直接挂在去糖前的 `compiler/src/frontend/surface_ast.ts` 上（复用 `decl_check/context.ts` 的 `noteCall` 算扇入扇出）：<br/>① 天然区分 `.jni` 声明区、`jenny_test` 测试区与 `.jn` 实现区代码行数；<br/>② 沿用“整座 `match` 记 1 次、`?.`/`??`/`!` 错误传播不加认知罚分、深层嵌套累加惩罚”的规则，默认输出最差 Top 10 函数。<br/>（同理也可写一个轻量 TS AST 探针扫描 `compiler/src/` 自身函数复杂度。） | 在 `v0.3` 编写 `library/std/` 以及日常切片独立验收（`acceptance_sop.md`）中，机械揪出“连环补丁堆出的高嵌套面条函数”。 |
| **5** | **`stow` + `hawk` 式的编译器跨模块依赖与死导出守卫** | Jenny 已在 `compiler_architecture_guide.md` §2.4 规定了 `decl_check/` 18 个模块的严格单向层序，且有 `E37`/`E40` 守卫。可进一步在 `compiler/tools/` 中增加秒级静态扫描（集成进 `preflight`）：<br/>① 校验全仓 `compiler/src/` 子目录间的允许导入矩阵；<br/>② 以 `jenny.ts` 与测试入口为根追踪 `export` 符号可达性，自动拦截重构遗留的僵尸 `export` 与可收紧为模块私有的符号。 | 防止多 Agent 并发切片开发后 `compiler/src/` 内部接口表面无序膨胀。 |
| **6** | **测试加速与缓存/优化通道的“诚实预言机”模式** | 参考 BAML `stdlib_prefix_equivalence` 与 `diagnostics_cache_oracle`：后续 `v0.3` `library/std/` 规模扩大后，若引入标准库预解析/预检查快照加速回归，必须同步建立一条比对“热快照路径 vs 空白全量路径”诊断与生成产物逐字节一致的常驻回归项。 | 在追求毫秒级编译/测试反馈的同时，100% 守住编译检查确定性。 |

### P2 梯队：远期阶段对齐（面向 `v0.2` C99 后端优化与 IDE/调试工具链）

1. **后端优化决策的可审计报告（参考 `StackReport`）**：Jenny `ROADMAP.md` 将“零成本降级为实现期优化目标”（如按需运行期借用校验消除、RC 省略或栈上特化）。未来在 C99 后端实现任何静态消解优化时，建议同步产出类似 `SiteReport` 的结构化决策日志（明确每个位点为何消解成功或因哪条别名约束保留运行期检查），直接服务于 L2 性能实证与回归断言。
2. **Salsa 风格“无 Span 语义节点 + 平行 SourceMap”隔离**：当未来建设 Jenny 语言服务器（LSP）或包级增量编译时，直接采用“按 `DeclKey` 位置无关哈希索引 + 语义数据结构剥离 `Span`”的架构，避开增量失效抖动与陈旧行号陷阱。
3. **运行期故障快照反编译为蓝图测试（参考 `baml_code`）**：在 `jrt` 参考运行时或调试模式中，当捕获到内存域违例、契约断言失败或 Fuzz 反例时，支持将入参值自动序列化为合法的 Jenny 字面量构造代码，一键沉淀为 `.jni` 的 `#jenny_test` 回归用例。
