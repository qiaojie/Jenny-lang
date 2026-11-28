# Zed 编译器工程实践与大规模多 Agent 无锁调度深度拆解报告

> **调研日期**：2026-11-28
> **调研对象**：本地克隆仓库 `zedlanguage/zed`（`HEAD = ac8c4cfda`，2026-11-27）
> **前置总览**：[`zed_language_survey.md`](./zed_language_survey.md)（语言设计、架构水位与纯数据流表达力分析）
> **对照基线**：Jenny [`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md)、[`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)、[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 导言：为什么 Zed 的工程体系值得逐行深挖？

如前篇 [`zed_language_survey.md`](./zed_language_survey.md) 所述，Zed 在语言定位上偏向“可执行代数规格与纯数据流语言”，与 Jenny 的通用/系统工程定位不同；但其背后的**编译器工程方法论与多 Agent 自动化基础设施**完全独立于数据流语言范式，解决了 AI 时代构建高可靠复杂系统的两大共性难题：

1. **如何防止大规模 AI 编码引入隐蔽 Soundness 漏洞、$O(n^2)$ 复杂度退化与不可信诊断？**
2. **如何让数十个并发 Agent 在数千节点计划图与百万行代码库上零锁阻塞高速合入，同时守住主干质量与防幻觉底线？**

本文基于对 Zed 源码、脚本、测试与审计档案的逐行拆解，完整还原这两套体系的核心数据结构、算法公式与实战案例，并在第三部分给出面向 Jenny 的对比与可落地吸收建议。

---

## 第一部分：编译器硬核工程实践（六大支柱）

### 1. “事务回滚试编译验证”修复菜单与防爆炸诊断渲染

Zed 诊断系统的核心铁律是：**“A repair never narrows a type, and every offered repair checks as written.”** 编译器输出的每一条修复建议都不是静态字符串模板猜测，而是在当前类型检查上下文中**真正跑过试编译并通过验证**的精确补丁；若所有候选均试跑失败，则诚实输出 `No fix is offered: each one the checker tried is rejected too.`（`crates/zedc-check/src/check/mod.rs:14293`）。

#### 1.1 双层 $O(\text{局部改动})$ 事务回滚存储
若每次试修都 `clone()` 整个检查器结果与并查集，单次试修开销为 $O(|\text{Unit}|)$，$n$ 个错误即退化为 $\Theta(n^2)$。Zed 用两套正交结构将回滚成本严格压至 $O(\text{本次试修写入量})$：

1. **侧表逆操作栈（`Ck::log: Vec<Undo>` + `Mark`，`check/mod.rs:2701, 12243-12724`）**：
   - 所有对检查器结果侧表（字面量采纳 `adopt`、重载决议 `calls`、隐式适配 `fits`、推导签名 `sigs`、松散原子旁路 `passes` 等）的写入统一经过 `Ck::put` → `Ck::set`：将新值写入哈希表的同时，**把被替换的旧值封装为反向 `Undo` 变体压入 `self.log`**。
   - `Ck::mark()` 记录 `log`、`errors`、`alike_*` 等追加数组水位线；试修结束调用 `Ck::undo(&mark)` 逆序弹出 `log` 精确还原侧表并截断错误向量。
2. **无路径压缩并查集上的多层写时复制 Overlay（`probe::Classes<C>`，`check/probe.rs:566-805`）**：
   - 检查器并查集**刻意只做按秩合并（Union-by-Rank，$O(\log N)$）而不做路径压缩**（`docs/thresholds.md:93`），从而保证只读查询绝不产生父指针写操作。
   - 试探期间调用 `classes.begin_layer()` 开启覆盖层：底层已提交存储（`dense` + `sparse`）连一个字节都不触碰；首次修改等价类 `k` 时克隆进 `overlay` 并将旧覆盖项记入 `layers[d]`，退出时 `drop_layer()` 逆序弹出即可 $O(\text{修改类数})$ 无损回滚，支持任意深度嵌套试探与 `commit_layer()` 向上合并。

#### 1.2 防止试修引发 $\Theta(n^2)$ 爆炸的六大复杂度机关
1. **局部构造重跑 + `Carry` 自底向上传播（`check/walk.rs:27734-28390`）**：绝不重编整条语句。进入构造时在 `self.written` 保存原始参数快照，`Ck::written_with` 仅替换候选参数重跑**当前单个构造**；若某修复改变了子表达式返回类型（如将 `min(1.0f64, 0.5r)` 修为 `min(1.0r, 0.5r)` 使结果从 `f64` 变 `rat`），则封装为 `Carry { ty, fixes }` 沿父节点（甚至跨局部变量绑定 `y = ...` 到多处使用点汇合）向上传递一层试跑，淘汰与外层 `+ 2.5f64` 冲突的假修复。
2. **独立参数分轮批量合跑（`carried_together`，`check/walk.rs:28310-28379`）**：函数调用 `f(a_1, ..., a_n)` 有 $n$ 个错参时，若逐个参数的 `Carry` 都重跑一遍 $n$ 参调用会打出 $\Theta(n^2)$（实测 8n 指令比达 31x～48.5x）。改进后先对单形参签名 `param_alone(sig, i)` 做 $O(1)$ 独立预筛，再将各参数同轮存活的候选类型**打包进单次 `carried_check` 合跑整调用**，8n 指令比直降至 **8.0x**。
3. **无错实参短路跳过（`params_apart`，`check/walk.rs:27080-27115`）**：调用被拒时，已满足对应独立形参子类型关系的实参直接跳过试修（800 参数从 17.7s 降至线性）。
4. **语义无损优先序（`check/walk.rs:27028-27632`）**：如 `"8" < n` 优先运行解释器求值提议 `8 < n`，绝不提议篡改数值序为字典序的 `String(n)`；`k: int` 未证在 $\pm 2^{53}$ 内时绝不提议有损的 `f64(k)`，仅提议精确的 `rat(k)`；单改一侧不通时（如 `n < "1/3"`）自动触发 `N=2` 双侧联合试修 `rat(n) < rat("1/3")`。
5. **拒绝编辑距离 DP，采用 Mor-Fraenkel 单删除多项式哈希扫描线做拼写纠错（`zed-collections/src/spelling.rs`）**：注释直接援引 Backurs & Indyk (STOC 2015) SETH 下界排除二次方编辑距离，基于素数 $2^{61}-1$ 上的 Karp-Rabin 前缀哈希，对作用域可见区间做离线扫描线，$O(1)$ 计算删 1 字符或相邻交换哈希，全程零字符串分配、总复杂度严格 $O(n \log n)$。
6. **网格化“打补丁重编译”回归守卫（`tests/steps/l01_29_repairs_and_printing/offered_repairs.rs:70-241`）**：在拉丁方随机算子/操作数网格上，测试自动把检查器吐出的**每一条** `repair:` 按 `Span` 打回原源码文本并重跑完整前端，强制断言编译零错误。该守卫曾当场抓获 `k = 3000000000000; y = gr(true) ^ k` 试修误保留 `k` 正区间而推荐 `int(k)`、写回源码重编却因指数可能为负再次报错的隐蔽不一致（`FAIL-int-power-repair-may-be-negative`）。

#### 1.3 根治 $2^d$ 与 $O(n^2)$ 诊断文本雪崩
- **`Shared::of` 公共子类型局部命名（`zedc-types/src/ty.rs:25703-26000`）**：16 层嵌套集合字面量的类型树状打印曾膨胀至 **2.16 MB**（$\Theta(2^d)$）。打印前先做一次显式栈 DAG 后序遍历统计节点入度，凡非顶层出现 $\ge 2$ 次的子类型只格式化一次并自动提炼为消息内的 `type Part1 = ...;`，且跨同一诊断的多条推导步骤共享 `Settled` 记忆表。
- **`front::Quoted` 去重与树重链分解（Heavy-Light Decomposition）下划线布局（`zedc/src/front.rs:94-684`）**：
  - 同一源码行在整份报错输出中只引用打印一次；相同 `Arc<str>` 推导签名按指针地址 $O(1)$ 查表缩写；跨报错连续 $\ge 2$ 步相同推导链自动折叠为 `; the next k steps are as in the error at line:col above`。
  - **重链分解画线算法**：针对单行 `a0 + a1 + ... + an` 产生 $\Theta(n)$ 层前缀嵌套下划线导致画满 $\Theta(n^2)$ 字符的问题，`layout` 将嵌套区间建成森林，取 `2 * size[k] > size[p]` 为重儿子；重链中间节点不画满 `^^^^`，而是在同一标尺行只标首尾端点 `^---^`，从数学上保证**任意列下方的下划线行数严格不超过 $2 \log_2 s + 2 = O(\log s)$**！

---

### 2. 规范即代码（Spec-as-Code）双向死锁与分层文法工程

Zed 在规范文档与编译器代码之间建立了全自动机械校验网（`crates/zed-tools`）：
1. **多表双向保序锁**：`rejection.rs` 的 ~165 个诊断枚举 `Row::ALL` 与 `DESIGN.md` 诊断表逐行保序相等；`kernel_rules` 自动抓取规范核心演算规则名，强制测试任何用户态报错绝不泄漏内部演算术语；`build_modes` 扫描整部规范正文所有出现在 `"build(s)"` 前的词，防止散文随口发明未登记的构建模式；`cite.rs` 扫描全仓验证所有 `sec:*` 与 `Lk.n` 步骤号引用 100% 存在。
2. **单一 `syntax.peg` 引擎与 29 环语法包含模糊测试（`zed-tools/src/fuzz.rs`、`audit.rs`）**：
   - 解析器直接 `include_str!` 嵌入 `zed/grammar/syntax.peg`，用显式栈 Packrat + Squirrel 左递归生长运行（借 `reads_seed` 脏位仅使依赖左递归种子的缓存失效，消除长前缀回溯 $\Theta(n^2)$）。
   - **跨环包含 Fuzz**：用 **Knuth (1977) 广义 Dijkstra 算法**在 $O(m \log n + t)$ 内算出 29 个语法环每条规则的最浅推导高度生成合法句子，断言两个硬性质：① 满足推导路径全部 `&/!` 前瞻谓词的句子在环 $k$ 绝不被前序贪心分支截胡拒收；② 环 $k$ 解析出的语法树 $t$ 在所有更高环 $k_2 > k$ 下必须同样解析成功且语法树严格同构（保证高层新特性绝不破坏低层语法兼容性）。
   - **分支消融审计（`audit.rs`）**：逐一临时屏蔽某条 PEG 分支重解析语料，实测程序真正依赖的最小文法集并与规范表双向对账。
3. **自举准备前移至 Rust 期（`catalog.rs` + `imports.rs`）**：
   - 手写零依赖 Protobuf 解码器直读 `rust-analyzer scip` 索引，将 Rust 编译器调用的全部 **1,495 个外部函数/算子（57,704 处调用）** 双向锁定在 `zed/compiler/CATALOG.md`，并实时用 Zed 解析器校验替代列表达式语法与参数签名合法性；
   - 因 Zed 语言禁止文件间循环 `import`，`imports.rs`（3,518 行）现在就扫描 Rust 源码（含跨文件 `impl` 方法接收者推导），用 Tarjan SCC 强制全编译器文件级导入图无环（如 `zedc-check` 中 `mod.rs` 为不反向导入 `walk.rs`，专门通过函数指针字段 `check_fixes` 注入回调）。

---

### 3. 三轨差分预言机、8-bit 短哈希碰撞强测与内置变异测试

1. **三引擎差分预言机 + 倍增窗口定位（`tests/src/oracle.rs`）**：
   - 每份用例同时跑定义式解释器（`zed-kernel`）、开启引用计数融合的原生代码（`native fused`）与关闭融合的原生代码（`native unfused`），比对全部一阶绑定、端口字节流与退出码，并在每次原生运行后强制断言 `counted().left.is_empty()`（**零堆单元泄漏**）。
   - 当含 $n$ 个顶层绑定的打包元组中途遇错停机时，为避免逐一重编 $\Theta(n^2)$ 或二分重编 $\Theta(n \log^2 n)$，先按 $1, 2, 4 \dots$ 倍增前缀，锁定停机窗口后**先用解释器在每个 `let` 后插虚拟端口 `push` 下标跑一遍直接抓出停机点 `q`**，原生引擎只需验证 `..q` 与 `..=q` 两次，总开销严格 $O(n \log n)$。
2. **不到 30 行代码撬动的 `--features short-addresses`（8-bit 碰撞强测，`l01_37a_short_addresses`）**：
   - 正常构建中 64-bit 摘要与 256-bit BLAKE3 几乎永不碰撞，所有哈希冲突消解与深层结构全序比较在常规测试中全是未执行死代码。开启 `short-addresses` 后，所有摘要出口强制 `& 0xff` 截断为 **8 bits（最多 256 桶）**，且必须产出与全宽构建逐字一致的快照！
   - 该机制实战抓出了 4 个重磅隐患：① 链式哈希混合器值域坍缩（10 万个原子只落入 256 桶中的 73 个，单元素元组坍缩至 31 桶）；② 500 层嵌套类型每层哈希平局触发递归 `Type::cmp` 当场爆 256 KiB 线程栈（倒逼全序比较改写为显式栈）；③ 跨线程 drop 留下的死 `Weak` 条目桶重扫缺陷；④ BDD 递归类型空集缓存的匿名等价类碰撞漏判。
3. **编译器内置算子变异测试 `zedc test --mutate`（`crates/zedc/src/mutate.rs`）**：
   - 基于域测试理论设计 H1–H11 最小充分算子（如在 `int` 比较旁自动剔除与 `<`↔`<=` 等价的字面量 `±1` 变异，并过滤超出形参精化域的必拒变异体）；
   - 完全复用前端检查结果，变异后先经部分求值器 `mix` 正规化——**若与原定义 Kernel `Term` 相同则判为等价变异体直接 `Skipped`**；再按依赖锥反向索引仅跑可达该定义的 `test` 行（首败即停）；对变异引入自应用可能死循环的闭合项，拒绝用武断步数阈值截断，而是用 `stage::ends` 静态终止性检查拦截标为 `not run`。

---

### 4. 纯安全显式栈无递归化与运行时静态守卫

1. **150 行纯安全 `Waker::noop()` + `async fn` 堆帧栈（`zed-kernel/src/frames.rs`）**：
   - 在 `#![forbid(unsafe_code)]` 下，要把含几十个局部变量的 10 万层互递归分析（如 `zedc-preimage`）手写拆成 `enum Frame` 极易出错。`frames.rs` 利用 Rust 编译器自身的 `async/await` 状态机转换构造堆上显式调用栈 `Vec<Pin<Box<dyn Future<Output = ()>>>>`：
   - **三处精妙细节**：① `Stack<'m>` 内置 `Cell<ManuallyDrop<Option<Frame<'m>>>>` 消除析构胶水，合法绕过 Rust dropck 对帧自借用 `&'m Stack<'m>` 的限制；② 传入闭包 `FnOnce() -> F` 在 `async move` 内现场调用而非捕获已构造 `Future`，避免编译器状态机双份存储使**单帧内存减半**（从 2,272B 压至 1,120B）；③ 基本情况走 `Stack::ready` 零分配快路径，根帧 `pin!` 在系统栈上。最终在零 `unsafe` 下轻松跑通 100,000+ 层深度，平时仅增 ~11% 指令开销；配合复杂类型手写迭代 `Drop`，彻底根绝编译器栈溢出。
2. **每步增量引用计数不变量状态机（`zedc-zir/src/zir/memory.rs:1121, 2388`）**：
   - 测试专用模拟机 `Machine` 在每个 ZIR 节点执行后，仅增量核查本步触碰列表 `touched: Vec<usize>`（避免每步全堆扫描 $\Theta(\text{steps}\times\text{heap})$），强制断言每个存活 `Cell` 的 `count` 精确等于栈帧 `owned` 槽位与存活父节点引用数之和，且无任何 `borrowed` 槽位指向 `count == 0` 单元。
3. **`panic_guard.rs` 双向词法门禁（`tests/steps/m0_01_scaffolding/panic_guard.rs`）**：
   - 词法扫描原生运行时全部模块，凡出现 `panic!`、`unreachable!`、`.unwrap()`、`.expect()` **乃至任何切片/数组下标 `a[i]` / `a[i..j]`**（仅 `a[..]` 豁免），紧邻上方或行尾必须附非空 `// Cannot panic: <why>` 证明；漏写原因报错，**重构删掉下标后遗留过期注释同样报错**，并自带抠掉一行真注释验证必红的自检用例。

---

### 5. 零武断阈值纪律与零噪声复杂度物理门禁

1. **拔除 25 类魔法常数（`docs/thresholds.md`）+ Minimax 交叉点自动标定（`crossover.rs`）**：
   - 严禁任何跨越后静默改变语义或精度的迭代轮数/燃料上限。例如拔除 `REDUCTION_ROUNDS = 16` 时，当场暴露出“偶等于奇”未代换同余类导致每轮只将下界加 1 的无限下降隐藏真 Bug！唯一允许保留常数的等价双算法切换点（如 NTT 大数乘法阈值），由 `crossover` 用指令计数二分测量并在多输入形状上求 **Minimax 最坏退化最小区间**自动标定。
2. **$T(8n)/T(n) < 10.5$ 五重物理去噪闭环（`zed-testkit/src/scaling.rs`、`zed-meter-settings`、`zed-alloc-count`）**：
   - **指令 + 分配字节双卡 `< 10.5` + 强制负向对照**：防止宽 SIMD 拷贝掩盖 $O(n^2)$ 字节分配，且提交前必须用故意退化的慢版本实测跑红；
   - **`.init_array` 自重启封杀 `rep movsb` 作弊**：x86 开启 ERMS 后 `memcpy` 64 MB 硬件只计 1 条指令；测试二进制在 `main` 前自动注入 `GLIBC_TUNABLES` 关闭 ERMS/FSRM 并 `execve` 原地自重启；
   - **64 TiB 无锁尺寸类计量堆**：劫持 C 层 `malloc/free`，测量块内切入每线程独立 `mmap` 4MiB Span 自由链表（`free` 仅 1 条位掩码指令定位头部），消除并发线程对 glibc tcache 的污染，使单次运行指令数跨进程精确重现；
   - **独立子进程 `ZED_SCALING_FRESH` 冷态对齐**：消除 `OnceLock`（~630 万条初始化指令）与 `thread_local` 在 $n$ 与 $8n$ 间的不对称预热偏差（配 `PR_SET_PDEATHSIG` 防孤儿进程）；
   - **云端延迟 `dlopen` 挂载 DynamoRIO `zed_icount`**：针对无硬件 PMU 容器，等到首个测量点才动态挂载自定义 C 插件（跳过前置大输入构造的 5~7 倍翻译开销），与物理机硬件计数器比值误差仅 **0.09%**。

---

### 6. 代码注释内数学证明审计（Proofs-in-Comments Audit）

作者强制规定：凡依赖非平凡不变量、终止性、等价改写或复杂度上界的代码点，必须在紧邻注释中写出逐步证明，并注明**“测试覆盖了什么，以及测试抓不到什么（靠证明兜底的部分）”**。随后将全仓未过滤的 **809 个提交条目、1,435 条主张**分片派给互不共享上下文的独立审计 Agent（`docs/proofs-in-comments-audit.md`），强制按三态收口：
1. **Proved at the site**（核对原论文页码与 DOI，只读摘要须诚实写明）；
2. **Broken & Fixed（Red-First）**（推演抓出漏洞 → 先写红灯测试复现 → 修代码与证明）；
3. **Explicit `Not proved` + Plan Row**（严禁不懂装懂，第四轮诚实标出 50 处 `Not proved`、纠正 77 处错误论证）。

**实战战果**：直接揪出了常规测试极难触达的十余个高危 Soundness 漏洞——包括泛型命名参数重排跳过 `Fn | #none` 并集槽位导致运行时**静默传反参数算错结果**（`FAIL-reorder-union-slot`）、映射字面量多值计算键被误判必命中导致 `{ n -> 10 }[n + 1]` 逃过静态检查、ZIR 同余类未取模归约导致同一语义两个内容地址、缺页信号处理器误称 `mprotect` 异步信号安全（随即改为内联裸 `syscall` 10 号并保存恢复 `errno`）、以及类型空集快路径漏掉 0 长空元组 `()` 导致 `top & ()` 被误判为空。

---

## 第二部分：大规模多 Agent 无锁调度与对抗评审体系

2026-11-19 作者拍板 **`NO-LOCKS-optimistic`**（*“There should be no locks anywhere”*），用一套“乐观并发推进 + 精密增量门禁 + 异步主干二分自愈”架构支撑日均近 300 次提交。

### 1. 无锁事件溯源账本 `wt/ledger.jsonl` 与实时看板 `dagview`

通过精读 `tools/dagview/state.ts`（689 行）与 `server.ts`，可完整还原其本地多 Agent 协同协议：

1. **`O_APPEND` 单行事件流与 CRDT 式动态改图**：
   - 所有 Agent 与协调器以单行 JSON（`< PIPE_BUF` 原子追加）写入 `wt/ledger.jsonl`（读取端自动 `try/catch` 忽略末尾半截并发写入行）。
   - 支持无锁动态改图指令：`needs` / `feeds` 新增有向边，`unneeds` / `unfeeds` 撤回此前账本边，`outside: true` 隐藏工具类节点并通过 `replacedBy` 链式重定向下游依赖（带 `seen` 环检测）。
2. **防虚报双重终态门禁（与 Jenny 铁律 6 高度同构）**：
   - 日志标签采用 `<ID>:<role>#<attempt>`（强制 `role` 小写字母开头以消歧大写子项 ID），涵盖 `impl`、`repair`、`verify`、`probe`、`merge`、`orchestrator`、`main-watch`。
   - **实施角色禁止自判完成**：当最后状态为 `fixed` 或 `done` 时，若写入者匹配 `:(impl|repair|verify|probe)#`，除非账本行携带的所有 commit 哈希经查**均已真正出现在远端 `origin/main` 分支上**，否则看板一律降级保持为 `active`！
3. **`QUESTIONS.md` 人工裁定自动阻塞**：自动解析 `QUESTIONS.md` 表格与 `### Q<n>:` 章节，只要未出现作者 `**Answer (` 段落，受牵连的计划节点及子步骤区间自动标为 `blocked`，不可派单。
4. **共享构建缓存黑科技（`zrun` + `.build-root`）**：每个 Agent 独占 `wt/trees/<name>`，在私有 mount namespace 中挂载基于中央构建种子的 overlayfs，并统一 `--bind` 到同一虚拟路径 `/home/luke/Work/wt/.build-root`（使 `rustc` 嵌入路径完全一致，34 个并发 worktree 增量层中位数 $\le 1\text{ MB}$）；运行测试前对 ~1,900 个产物做硬链接快照隔离，防止同树重编 `ld.lld` `unlink` 旧 `.so` 引发 `exit 127`。
5. **看板毫秒级状态查询（`CommitList`）**：在内存维护双仓 `origin/main` 排序哈希表，分支前进仅跑增量 `git rev-list <old>..<new>` 归并，将 543 个账本提交在不在主干的核查从 **1,100 次 git 进程 fork / 38 秒** 压缩至 **$O(\log n)$ 毫秒级**。

---

### 2. 计划图治理与零冲突三路集合合并驱动（`plan.rs`、`plan_merge.sh`）

1. **砍掉软边 + Kahn 最长路径定级 + `MAX_NEEDS = 32` 扇入拆分**：
   - 1,134 条依赖边审计后仅留三类物理硬边：**`code`**（调用/改对方代码）、**`measure`**（测对方改动的性能）、**`files-heavy`**（重写同一批函数）；改同文件不同函数的 `files-light` 与主观顺序边全部砍掉。
   - 节点层级定义为 $\text{level}(v) = 1 + \max_{u \in \text{needs}(v)} \text{level}(u)$（根为 0），既 $O(V+E)$ 静态保证无环，又确保同层任意节点 100% 无路径可并行；超 32 个前置依赖的汇合行强制按子域拆分为树状 `*-join-*` 节点，消除单行 22,000 字符的并发写热点。
2. **剥离全局派生统计与静态冲突表（消灭 2 天 139 次纯刷数提交）**：
   - 早先 `plan_dag.md` 首段写死总节点/边数、文末附 5,442 行静态文件冲突表，导致任意两分支合入后派生值必过期，2 天内产生 **139 次**纯刷数字提交！现已从文件中彻底禁绝（出现即门禁报错），改为由 `conflicts.rs` 对未完条目路径做单次字典序排序 + 二分查找（$O(m \log m)$）按需实时打印。
3. **`.gitattributes` 自定义三路集合合并驱动 `plan_merge.sh`**：
   - 调用 `git merge-file --diff3` 后，用 `awk` 按主键 `Id` 对齐冲突块，对 `Needs` 列执行**精确三路集合合并**：
     $$S_{\text{merged}} = \big(S_A \setminus (S_O \setminus S_B)\big) \;\cup\; \big(S_B \setminus (S_O \cup S_A)\big)$$
     既保留双方各自新增的依赖边，又不会像简单并集 $S_A \cup S_B$ 那样把另一方蓄意删除的旧边复活；`Level` 取 $\max(l_A, l_B)$，彻底终结计划表并发合入冲突。

---

### 3. 合入前精准增量门禁与 Rebase 差集跳过证明（`merge_check.sh`）

1. **标识符级反向闭包窄化**：巨型测试包 `zed-tests` 链接全部库，按 Cargo 包闭包改一行 `zed-tools` 会误选 222 组测试。脚本在公共测试库 `tests/src/*.rs` 上对符号名、宏名与外部类型 `impl Trait for ForeignType` 跑 3 轮（1~2s）不动点扫描，精准缩窄至 **92 组 + 0 个 full 分片**（一旦触及 `#[no_mangle]`/`build.rs` 等全局符号包则自动安全退化全选）。
2. **`strace --seccomp-bpf` 运行期 `.reads` 追踪**：内核态过滤追踪每个测试分片运行期打开的文件与 `getdents64` 目录（每分片仅增 **~40ms**），使“仅修改 `docs/plan_dag.md` 或规范文档”也能精准命中运行期读取它的测试，并在收尾时与 `spec_groups.sh` 做双向差集反作弊校验。
3. **Rebase 后差集免重跑与 6 道健全性防线**：
   - 当乐观推送因远端 `main` 前进被拒、rebase 到新提交 $H$ 后，脚本计算旧通过提交 $T_{\text{old}}$ 到 $H$ 的差集 $D = \text{git diff } T_{\text{old}} H$，仅重跑 $S_{\text{torun}} = S_{\text{new}} \cap (S_D \cup (S_{\text{new}} \setminus S_{\text{old}}))$，每次冲突重试立省 **7～10 分钟**！
   - `touched_keys` 仅在文件增删（`A/D/T`）且子目录在 $T_{\text{old}}$ 与 $H$ 间发生生灭时才向上冒泡标脏父目录（避免了新建一篇文档误触 51 个曾 `stat(".")` 的测试组），并设软链检测、`tools/` 变动全跑、规范仓 SHA 核对等 6 道强制回退全跑防线。
4. **30s LPT 贪心装箱与超时 `2x` 指数退避拆包**：按历史最长耗时贪心打包为 $\le 30\text{s}$ 分块并按最长耗时优先（LPT）并发调度；若某块 60s 硬超时，将其未完分片预估耗时乘 2 写回，最多 $\log_2(30000) \approx 15$ 轮平滑拆细至单分片，避免雪崩裂变。

---

### 4. 乐观主干巡检、双仓二分与无锁自愈（`main_watch.sh`）

1. **15 次合入批量触发 + 四级故障分诊**：每累积 $\ge 15$ 次 landing 在独立 `setsid` 会话（结束后强杀残留孤儿进程树）中跑全量 ~6,000 个测试与基准分片。遇红依次执行：
   - **Level 1（Flake 过滤）**：单跑 `fails_twice`，不过滤真回归；
   - **Level 2（跨仓免重编 Spec 二分）**：保持编译器二进制不动、切规范仓回上轮绿基线 `S0` 重跑——若变绿则直接在 `S0..S` 规范提交链上免编译二分定位先行改坏的规范提交；
   - **Level 3（环境基线复核）**：切回 `C0` 重跑排除宿主机/容器环境退化；
   - **Level 4（两阶段代码二分）**：先在必可编译的 `landings.log` 边界上二分，再在坏 landing 内部跑 `git bisect run`（坏构建返 `125` 跳过），剥离首个罪魁提交 $C$ 与对应失败子集 $F_1$，循环剥离直至清空全部回归。
2. **`fd 9` 旧 Inode 二次重读无锁 CAS 算法（`known_edit`）**：在严禁文件锁的前提下更新共享已知故障表 `main-watch-known.txt` 时，先用 `fd 9` 持住旧文件 inode，校验路径 inode 与内容未变后 `mv -T` 原子替换；随后**立即从 `/dev/fd/9` 重读已失去文件名的旧 inode**，用字节长度切片捕获毫秒竞态窗口内其他进程 `O_APPEND` 写进旧 inode 末尾的新行并补写到新文件！
3. **自动唤起 Opus 修复 + 中央构建母版刷新**：锁定罪魁提交后可自动建 worktree 注入 diff、失败日志与 bisect 证据唤起 `claude -p --model opus` 自愈（最多 3 轮）或打回原责任人队列；全绿后调 `build-publish.sh` 刷新中央编译种子，使新 worktree 增量 clippy 从 **90.8s 压至 20.8s（4.4x 提速）**。

---

### 5. Colab 云端 VM 农场调度（`farm_run.sh`）

- **15s 对齐回收节拍抢占**：按 `hm(8c/50G) → l4(12c/52G) → v5e(24c/47G)` 租借最多 4 台 VM，满载时每 15s 重试（对齐 60s 空闲回收器，防释放机器被销毁而非热复用）。
- **确定性模 `n` 行号轮转**：按 `(NR - 1) % n == k - 1` 交错切分分片，均摊大组且免疫不同 VM 编译产物的哈希后缀差异；父目录 `R/build` 挂载 `tmpfs` 破解 Docker 容器禁止嵌套 overlayfs 的限制。
- **内核 `loadavg` 指数衰减等待单跑 + 跨小时断点续跑**：首轮超时的分片（精确区分 `rc=124` 超时与提前被杀的 `rc=137` OOM）按 Linux `kernel/sched/loadavg.c` 衰减常数计算 $t = 60 \ln(L_0 / c)$（封顶 240s），等系统 1 分钟负载回落至核数 $c$ 以下再以标准 20s 时限单跑复验；单任务满 3,600s 硬限时，`hour_settle` 提取已完结行号自动续跑剩余分片，收尾强制双向 1:1 集合对账。

---

### 6. 硬骨头难题的异构三模型对抗交叉评审（`*-xr`）

面对触及理论下界的 `Hard = yes` 算法难题（见 `docs/handoff/*-unsolved.md` 与 `docs/reviews/xe-*.md`），Zed 建立了 **Claude Opus + Codex Sol + Gemini** 三席位 3～11 轮对抗交叉评审机制：

```mermaid
sequenceDiagram
    participant Author as 作者 (拍板红线与停止点)
    participant Coord as METAn 协调器 (Orchestrator)
    participant Seats as 三异构席位 (Claude / Codex / Gemini 独立 Worktree)
    participant XV as 独立核验组 (暴力预言机 + 64万键转储 + 变异体)

    Coord->>Seats: 下发 BRIEFn.md (零阈值铁律 + 10.5x 指令/字节红线 + 统一探针)
    par 物理隔离实现与互攻
        Seats->>Seats: 1) 实现自身方案 + 2) 精读对手上轮 .diff 编写击穿对手的对抗生成器 + 3) 自曝最薄弱一步推导
    end
    Seats-->>Coord: 提交 Rn_{CLAUDE,CODEX,GEMINI}.md + .diff + 测量数据
    Coord->>XV: 独立重编四棵树 + 20万随机系统暴力真值比对 + 64万键答案翻转检查 + 变异体存活测试
    XV-->>Coord: 返回实测错判数、对抗族 T(8n)/T(n) 比值、翻转清单
    Coord->>Coord: 撰写 METAn.md + 登记 ERRORS_<SEAT>.md 违规前科 + 外科手术合成 synth 树
    Coord->>Author: 收敛落地或按四级证据标签 (confirmed / seat / argued / open) 写入 handoff
```

**四大防 AI 幻觉与自嗨制度**：
1. **互写击穿对手的对抗探针**：从第 2 轮起各席位必须精读对手 `.diff` 构造反例——实战中 Codex 的前缀字典树被列逆序输入打出 $O(c^{2.93})$ 退化；Gemini 在 `REFUSAL-front` 连报三轮 `READY` 的 CRT-NTT Hankel 矩阵方案被 Codex 构造“单壳四冷格”用例一举证伪完备性，并揪出隐式探针阈值、$n > 2^{25}$ 溢出与除零 panic 四处内伤。
2. **协调器暴力预言机 + 64 万键答案零翻转证书 + 跨模型合成（`synth`）**：协调器绝不轻信席位自报，亲自在 20 万随机系统上跑暴力枚举真值，导出全仓 **640,352 个查询键**断言 `Inhabited ↔ Empty` 零翻转，并将各模型最强部件外科手术式合成为 `synth` 树（如 `xs` 中取 Gemini 的分解骨架配协调器的 $O(\text{outdeg})$ 代数戳，将 36.92x 压至 8.01x）。
3. **`ERRORS_<SEAT>.md` 席位前科画像 + “最薄弱推导自曝”双读者变异核验**：持久化记录各模型席位漏跑测试、偷加阈值、改错参考路径等前科；强制每席位指认自己最可能错的一步推导，由另一席位独立读码并跑全量变异存活实验验证。
4. **四级证据主权标签（Epistemic Tagging）**：交接文档中每条断言与每个数字强制标注 **`confirmed`**（协调器亲自复跑或核对论文 PDF 原文）、**`computed by a seat`**（仅单席位跑出，隔离传递防脚本 bug 污染）、**`argued`**（纯纸面推理，注明何种实验可升格）或 **`open`**（未决），彻底阻断跨轮次 AI 幻觉传染。

---

## 第三部分：与 Jenny 现行工程体系对照及可落地借鉴清单

### 1. 体系架构横向对照：各自的优势边界

将 Zed 的无锁农场体系与 Jenny 现行编排及验证体系（[`agent_orchestrator_design.md`](../design/tools/agent_orchestrator_design.md) V1.1.1 + [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) `A2`）直接对比，可以看到非常清晰的互补性：

| 维度 | Zed（乐观无锁大规模吞吐流派） | Jenny（事前严控双线隔离状态机流派） | 客观评估 |
| :--- | :--- | :--- | :--- |
| **并发与合入模型** | 无锁乐观直推 `origin/main` + 事后每 15 单 `main_watch` 批量全测与二分追责 | 批内串行确定性状态机（`orch/<TaskID>`）+ 事前 `ACCEPTING` 合并预演全绿才进本地 `develop`，禁自动推远端 | **小中并发（1～4 路）Jenny 更稳**（主干永不脏）；未来 Jenny 演进 V3 多机高并发时，Zed 的计划合并驱动与差集跳过极具参考价值 |
| **异构角色分工** | 常规单由单 Agent 实现+门禁自推（靠账本防虚报与事后巡检），仅 `Hard` 题上三席位 `*-xr` | **每张常规单均强制 `agy` 实施 + `claude` 独立 worktree 验收**（五维留出探针 + 撤回变异 + `accept_rules.ts` 物理写白名单） | **单任务验收严密度 Jenny 更高**；但遇到算法/推导引擎重构硬骨头（如 `D41`、GC 原型），Zed 的三席位 `*-xr` 对抗模式更强 |
| **形式化保证手段** | 代码注释内手写自然语言数学证明 + 独立 Agent 逐行挑刺审计 | 外部独立 **`formal/`（Lean 4 定理证明 + TLA+ 模型检验 + `E42` 冻结向量预言机）** | **核心公理确定性 Jenny 更硬**（Lean 内核机器校验免疫自然语言证明漏洞，连 Zed 自己的 `proofdoc4` 都曾被 `proofdoc5` 推翻）；但 Zed 的“代码点注释证明审计”能低成本覆盖 Lean 未建模的实现细节 |
| **性能与复杂度治理** | 零武断阈值 + $T(8n)/T(n) < 10.5$ 指令与字节双门禁 + 禁用 ERMS + 确定性计量堆 | L2 实测回填纪律（禁先验性能断言），尚无常驻渐近复杂度回归门禁 | **Zed 明显领先**，可直接反哺 Jenny 编译器与运行时性能守卫 |
| **编译器 AI 友好度** | 事务回滚试编译验证修复菜单（保证推荐必编过）+ 重链分解/DAG 去重防诊断雪崩 | 蓝图/实现分离 + `--ai-json` + 关注 `Heal@k`，但修复提示尚无沙箱试编译承诺 | **Zed 的试编译验证修复菜单是提升 Jenny `Heal@k` 的绝佳利器** |

---

### 2. 面向 Jenny 的 8 项高性价比可借鉴落地建议

按“投入小、与 Jenny 现有架构正交、收益直接可测”排序，分两条线提炼如下：

#### A. 编译器与运行时工程线（4 项）

1. **轻量级“回滚试检验证”诊断修复建议（直击 `Heal@k` 指标）**
   - **落点**：`compiler/src/verify/`（借用/类型检查诊断生成处）与回归测试。
   - **做法**：无需一步到位做全 AST 搜索，可先针对 Jenny 高频 AI 易错点（如调用点漏标 `own` `E0201`、数组转切片漏写 `.as_slice()` `P-25`、参数 `mut` 模式不匹配、结构成员拼写近似），在检查器状态上加轻量快照/逆操作日志试跑候选补丁；仅当替换后本表达式零新错时输出结构化精确 Span 修复建议（同步进 `--ai-json`），并配一组“自动应用建议后重跑检查器必过”的常驻单测。
2. **8-bit 短哈希碰撞测试模式（低成本高收益防隐蔽 Bug）**
   - **落点**：未来 Jenny 编译器推导引擎重构（`D41`）、符号驻留或 C99 运行时哈希表。
   - **做法**：凡引入基于哈希摘要的缓存、驻留或等价短路处，预留一个仅测试开启的 8-bit 掩码开关（`hash & 0xff`），确保所有碰撞退避与深层等价比较分支在常规 `regress` 中 100% 成为热路径。
3. **编译器关键通道的 $n$ vs $8n$ 渐近缩放回归测试**
   - **落点**：`compiler/tools/` 性能回归（尤其针对 `D41` 约束推导引擎重构、深层嵌套类型展开 `bound_alias.ts`、大文件解析）。
   - **做法**：在纯 Node/TS 环境下无需上内核模块，可先度量**确定性逻辑计数**（如约束求解迭代步数、AST/类型节点访问次数、V8 分配对象/字节差值）在规模 $n$（如 128）与 $8n$（1024）下的比值 $< 10.5$，并严守 Zed 的“提交前用慢版本确认会红”负向对照纪律，从根源杜绝二次方退化潜入编译器。
4. **`libjenny_rt` C99 原型期的静态安全注释守卫与代码点证明审计**
   - **落点**：`v0.2` 第一版 C99 后端与 `libjenny_rt v1`（含 Arena 表、Handle 表、`gc` 根枚举与清扫）。
   - **做法**：① 借鉴 `panic_guard.rs`，在 `preflight.ts` 或 `regress.ts` 中用百行扫描脚本要求 `libjenny_rt` C 代码中的裸指针强转、无界数组偏移或 `abort` 分支必须紧邻 `/* SAFETY: ... */` 注释（且删代码留空壳注释报错）；② 在关键存储域切片验收时，让独立验收线对代码内的 `SAFETY` 与不变量注释逐条做“Proved / Red-First 反例 / 显式登记台账”三态拷问。

#### B. 多 Agent 编排与文档治理线（4 项）

5. **交接单与调研/评审文档引入“四级证据主权标签”**
   - **落点**：[`acceptance_sop.md`](../rules/acceptance_sop.md)、`docs/handoff/` 与复杂设计推演报告。
   - **做法**：在多轮返工交接或跨模型推演中，要求明确区分 `[已实测确认]`（主控脚本或验收线亲自跑出）、`[实施方单方计算]`、`[纸面推演未跑]` 与 `[未决]`，防止前一轮 Agent 的未验证推断在下一轮被当成既定事实继承。
6. **硬骨头设计/算法攻关的轻量级 `*-xr` 多席位对抗模式**
   - **落点**：面向后续高难度单据（如 GC 候选路线 A～E 原型对决、`D41` 推导引擎重构、复杂形式化引理攻关）。
   - **做法**：在日常单据继续保持现行“1 实施 + 1 独立验收”高性价比双线的基础上，可为 `orchestrator.ts` 或人工工作流增设可选的“对抗探索模式”：同一 `BRIEF` 派给 2～3 个异构模型独立 worktree 原型化，第 2 轮互读 `.diff` 专门写击穿对方的反例探针，最后由主控跑统一基准择优合成。
7. **面向并行批次（V3）的台账/计划表 `.gitattributes` 三路合并驱动与软边剥离**
   - **落点**：当未来 `orchestrator.ts` 从 `mode: "serial"` 升级为多 worktree / `SshRunner` 并行批次时，针对 `docs/ledger/*.md` 与 `plan.md`。
   - **做法**：目前 Jenny 在串行模式下靠 `alignBaseBeforeAccept` 交验收线手动解冲突很稳；一旦开启多任务并行，台账与计划表将成为必然冲突热点。届时可借鉴 `plan_merge.sh` 挂载一个百行 Node/TS Git merge driver（按条目 ID `Dxxx` / `T-xxx` 做结构化三路合并，并避免在受控正文存储易失效的全局汇总计数），即可实现零人工介入无冲突合入。
8. **基于文件读取依赖的增量重测与中央基线缓存复用**
   - **落点**：`tools/orchestrator/gates.ts` 的复核轮与多机扩展（V3）。
   - **做法**：Jenny 已经在 `2026-11-28 A2` 中落地了 `formalCacheUsable`（同提交或仅改 `docs/orchestrator/` 免重跑 `formal_check`），这与 Zed 的差集跳过思想完全一致。后续可将这一机制推广到 `regress --full --with-cli` 与长耗时 fuzz：精确登记各测试套件读取的目录前缀，当返工轮或 rebase 差集仅触及局部模块/文档时安全跳过无关重型套件。
