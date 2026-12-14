# CleverLang 全景调研与面向 Jenny 形式化验证（`P-41`）的借鉴分析报告

> **调研日期**：2026-12-14
> **调研对象**：CleverLang `v0.1 beta`（上游仓库 `https://github.com/cleverlang/cleverlang`，本地检出路径 `F:\projects\lang\cleverlang`，`HEAD = 7e8ed77b`，2026-12-10，累计 1,331 commits）
> **对照基线**：Jenny 用户级渐进形式化验证提案 [`P-41 v2.1`](../design/specs/proposal/user_formal_verification_proposal.md)、Phase 1 MVP 工程架构 [`formal_verifier_mvp_design.md v2.1`](../design/tools/formal_verifier_mvp_design.md)、形式化协同设计 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) 及 [`MEMORY.md`](../../MEMORY.md)（`develop @ 7b0ddb45b`，`FVM-1`/`FVM-2`/`FVM-3a` 已验收合入）
> **定位**：外部参考语言源码级技术调研与方案对照，仅作后续演进与工具链设计启发，不构成 Jenny 语言规范或实施裁定。

---

## 1. 项目概览与工程规模实测

**CleverLang（简称 Clever）** 是一门直接瞄准 **AI Agent 高速编码时代代码可信度瓶颈** 的静态类型系统编程语言，核心口号为 *"Agents write code faster than anyone can review. CleverLang is a fast systems language with formal verification built in."*（`README.md`、`docs/VISION.md`）。

该项目脱胎于团队此前使用 AI 将约 71 万行 Zcash 节点代码移植到纯函数式证明语言 Bend 2（并在 Lean 中复核 343 条定律、跑通 392,806 个 Halo 2 区块验证包）的实战经验。那次实验证明了 AI 能够配合形式化规约重写大型高危系统，但也暴露了纯函数式定理证明语言在系统级负载下的致命性能墙（无定宽机器整数、字节串表示为链表、长 `let` 链类型检查爆炸、生成代码体积过大）。Clever 据此推倒重来，确立了 **“人类只读规约（`law` + 导出契约 + 信任报告），机器检查其余一切，且证明必须在运行期换回速度（Proofs pay rent in speed）”** 的核心纲领。

| 维度 | 本地仓库实测现状（截至 `7e8ed77b`，2026-12-10） |
| :--- | :--- |
| **版本与开源协议** | `v0.1 beta`；`Apache-2.0 WITH LLVM-exception` |
| **主编译器与证明核（`Clever/`）** | **Lean 4.34.0**（零 Mathlib 依赖，内置原生 LSP、格式化器与自研证明核）：共 **277 个 `.lean` 文件、180,366 行**（另含顶层 `Clever.lean` 166 行、`Main.lean` 995 行）；另有独立仓库实验性自举编译器 `cleverc`（编译为 1.84 MB Wasm 在浏览器运行） |
| **独立证明与编译器审计（`proofs/`）** | **66 个文件、12,698 行**（含 Curve25519、ChaCha20-Poly1305、SHA-256、Poseidon2 全轮置换端到端证明，以及 `lower`/`validate`/`sched`/`legalize`/`wasm`/`range` 编译器元定理审计脚本） |
| **标准库与密码学库（`lib/`）** | **46 个 `.clvr` 文件、26,840 行**（`lib/std` 涵盖 B+ 树 `Map`、`HashMap`、排序/二分、UTF-8、浮点数格式化/解析、JSON、Base64、异步 I/O；`lib/crypto` 涵盖 SHA-2/3、BLAKE2、AES、ChaCha20-Poly1305、X25519/Ed25519、secp256k1/P-256、BLS12-381/BN254/Pasta/Groth16、后量子 ML-KEM-768） |
| **多目标运行时（`runtime/`）** | **13 个文件、9,467 行**（C11/Obj-C/JS：含确定性配额堆 `clever_heap.h`、词法区域 `clever_arena.h`、工作窃取并发池 `clever_rt.c`、沙箱能力宿主 `clever_io.c`、Metal 与 CUDA 驱动） |
| **测试、示例与基准（`tests/`、`examples/`、`bench/`）** | `tests/` **2,974 个文件（297,752 行）**、`bench/` **211 个文件（19,724 行）**、`examples/` **23 个文件（4,797 行）** |
| **编译目标后端** | 原生代码（经 **C11 → Clang**，含裸机 freestanding C）、**WebAssembly**（Clang 路线 + 经 Lean 端到端证明的 `--direct` 直发器）、**JavaScript**（ES Module，32 位拆肢合法化）、**GPU Kernels**（**Metal MSL**、**CUDA C++/NVRTC**、**WGSL**）以及 **Lean 4 纯逻辑模型**（`clever lean`） |

---

## 2. CleverLang 语言核心设计支柱

在深入形式化验证之前，需要先看清 Clever 为“让验证变得极简且高性能”在语言层所做的几项强约束设计（`docs/book/02`–`08`、`docs/spec/SPEC-v1`–`v3`）：

1. **Kotlin 表面语法 + 全受检确定性语义（零 UB）**：
   - 采用 `val`/`var`、`fun`、值不可变记录 `data`（靠 `.copy(...)` 更新）、代数数据类型 `enum` + 穷尽 `when`（支持 `is` 智能窄化）、`T?`（`?.`/`?:`/`!!`）与 `Result<T, E>` + `?`，无异常、无继承、无反射。
   - 严格从左到右求值；默认 `+ - * / % << >>` 在溢出、除零或移位超宽时**无条件确定性 `trap`**（回绕算术必须显式写 `+% -% *%`）；**编译器不提供任何关闭运行期检查的全局开关**，检查只有在被静态证明不可能触发时才允许消除。
2. **严格二等借用（Second-Class Borrows）+ 显式 `.share()` CoW + 词法 `arena { }`**：
   - **彻底取消生命周期语法**：`&T` 与 `&mut T` **仅作为函数形参模式存在**，语法上严禁存入结构体/枚举/容器，也**严禁从函数返回引用或切片**（例如解析器返回 `(offset: U64, len: U64)` 而非 `&[u8]`）。调用点隐式借用，`Clever/Core/Ownership.lean` 静态保证同一调用中 `&mut` 与其他实参无重叠别名。
   - **单堆 CoW 值语义**：`Buf<T>`、`Bytes`、`String`、有序 B+ 树 `Map<K, V>` 默认按值 **Move**（仿射所有权，零原子/RC 开销）；需要逻辑副本时必须显式调用 `.share()`（`O(1)` 递增引用计数），后续写入若发现 `rc > 1` 则深拷贝分裂，`rc == 1` 时原地修改。由于值是无环树结构且记录字段不可变，天然不存在引用计数环，无需追踪式 GC。
   - **词法块级 `arena { body }`**：非类型构造器，而是词法作用域分配拦截器（`runtime/clever_arena.h`）。块内分配统一走线程局部 bump 块并在退块时 `O(1)` 整批归还；`Clever/Core/Arenas.lean` 在单态化 Core 上静态强制：① 块返回值、`return` 与赋给外层变量的值必须是 `heapFree`（不含任何堆块、裸指针或切片视图）；② 严禁在块内修改或 `&mut` 借用外层堆容器（防扩容新块落入 Arena 导致悬垂）；③ 禁止在 `suspend` 协程函数内打开 `arena`。
3. **常数时间密码学类型 `Secret<T>`**：
   - `Clever/Core/Secrecy.lean` 在类型层强制常数时间纪律：`Secret<T>` 严禁控制分支（`if`/`when`/`while`/`&&`/`||`）、严禁作数组/切片下标、严禁参与变长耗时运算（`/`、`%`）或触发依赖秘密值的 `trap`；条件选择只能走带内联汇编屏障的 `select(c, a, b)`，公开结果须经显式 `declassify(e)`（由 `clever secrets` 汇总审计，函数退出默认自动清零栈帧，并支持 `--verify-bin` 扫描生成的 AArch64 汇编）。
4. **零环境权限（Object Capabilities）与确定性仿真**：
   - 普通函数无法访问任何全局 I/O、时钟或随机数；所有外部权限仅从 `main(io: Io)` 唯一入口注入并解构为仿射能力对象 `(out, err, inp, fs, clock, rng, net, args)` 按需下传。
   - 依托该设计，`clever run` 支持通过 `--clock`、`--seed`、`--root`、`--net transcript.net` 对并发与网络程序做逐比特确定性回放，且 `--sandbox` 可根据 `main` 实际可达能力自动安装 macOS Seatbelt 或 Linux Landlock+seccomp 内核沙箱。
5. **同源数据并行与 GPU Kernel**：
   - `par for`（基于 `.chunksExact(N)` 静态不相交切块）与 `par(gpu) for` 拥有与串行循环完全一致的参考语义（`Clever/Flow/Interp.lean`），一份源码直出多线程 CPU、Metal、CUDA 与 WGSL，不满足 GPU 子集约束直接编译报错，绝不静默退回 CPU。

---

## 3. CleverLang 形式化验证与编译器可信架构深度拆解

Clever 的验证体系并非单一外部求解器封装，而是由 **“语言内联定律 + 双层自研证明核与 Lean 4 逃生舱 + 证书化消检与翻译验证 + 构建级信任账本”** 四层咬合而成（`SPEC-v1 §6/§11/§12`、`SPEC-v2 §1`、`SPEC-v3 §6/§7.7/§8/§9`）：

```mermaid
flowchart TB
    Src[".clvr 源码\nfun + requires/ensures + loop invariant/decreases + law"] --> Elab["Elab & Core 检查\nOwnership / Moves / Arenas / Secrecy / Caps"]
    
    Elab --> WordK["1a. 自研 Word Kernel (Clever/Kernel/BV.lean)\nCore→Term (FromCoreSound 已证)\nBit-blast → CaDiCaL → LRAT 证书核复验"]
    Elab --> DataK["1b. 自研 Data Kernel (Clever/Kernel/Rec/)\nFuel 最小不动点 + &mut 纯状态传递 + CPS 循环/早退\nsimp / cases / induction / decide → Proof Object 核复验"]
    Elab --> LeanM["1c. Lean 4 逃生舱 (Backend/LeanModel.lean)\n生成纯函数 Except Trap 模型 + proof by lean:\ntools/proof_audit.lean 双 .olean 骨架隔离审计"]

    WordK --> Manifest["证明清单 F.proofs.json & 增量缓存\n(内容哈希绑定 + 缓存 LRAT/ProofObject 重跑核验)"]
    DataK --> Manifest
    LeanM --> Manifest

    Elab --> Lower["Flow Lowering\nf 入口 requires 包装器 + f$impl 核心体拆分"]
    Manifest -- "--use-proofs M" --> Lower
    Lower --> Opt["Flow Optimize + 线性事实引擎 (Linear/Cert.lean)\n消费已证 ensures/invariant 幽灵假设消除 trap\nFourier-Motzkin 搜索 + Lean 已证整数收紧证书核验"]
    Opt --> TV["翻译验证器 (Flow/Validate.lean & SchedCheck.lean)\n--tv=on 逐函数符号精化校验 (+19% 编译耗时)"]
    TV --> Trust["构建级信任报告 (clever trust / clever gate / clever.lock)\n严格分栏: proven | checked | tested | assumed | trusted"]
```

### 3.1 逻辑片段与程序片段分层（Two Fragments）
- **逻辑片段（Total Logic Fragment）**：不标 `partial` / `suspend`、不调无模型 `extern` 且所有 `while`/递归均携带 `decreases` 停机度量的纯函数，对证明核与 Lean 模型完全透明可见。
- **程序片段（Program Fragment）**：`partial fun`、`suspend fun`、`unsafe` 与能力 I/O 代码对证明器不透明，仅通过其签名契约（或 `cap class C models PureModel`）与逻辑层交互。**程序可以调用逻辑，逻辑绝不调用程序。**

### 3.2 双引擎证明核：追求毫秒级增量复验与极小 TCB
Clever 没有采用 Z3/cvc5 等通用 SMT 求解器（因其无统一轻量证明证书，求解器庞大 C++ 代码会进入 TCB），而是走了一条独特的双核路线：
1. **Clever Word Kernel（`Clever/Kernel/BV.lean`）**：
   - 覆盖 `Bool` 与 `U8`..`U128` 标量、全算符（含精确 trap 条件）、无递归调用展开与定界循环展开；`FromCoreSound.lean` 已在 Lean 中形式化证明了 `Core → Kernel.Term` 翻译相对于标量大步语义 `CoreSem` 的可靠性。
   - 用户写 `proof by bv`：编译器将 `¬(no_trap ∧ claim)` 做指针共享（`Blast.share`，防 `if` 分支指数膨胀）位爆破为 DIMACS CNF，调用外部不可信的 CaDiCaL 生成 **LRAT 反驳证书**，最后由经过 Lean 定理证明可靠性的验证器 `verifyBVExpr` 校验。
   - **缓存证书而非缓存结论**：证明缓存（`out/proof-cache/`）存的是裁剪后的 `.lrat` 证书文件；正式构建生成 `F.proofs.json` 时，**每次都会用内核重新校验一遍缓存证书**（34 条密码学 `bv` 定律全量复验仅需 **5.66 秒**，中位数 **10 ms/条**），即便共享缓存目录被恶意篡改也无法伪造通过！
2. **Clever Data Kernel（`Clever/Kernel/Rec/`）**：
   - 覆盖有符号整数（二补数降为无符号运算）、代数数据类型 `enum`、`&mut` 参数（纯状态传递：返回 `(result, mut_1', ...)` 元组并在调用点写回局部位置或子切片拼接）、早期 `return`/`break`（Continuation-Passing + Join-Point 函数化，防重复翻译膨胀）、带 `decreases`/`invariant` 的运行期边界循环，以及值语义 `Buf`/`Bytes`（建模为归纳列表）。
   - 用户书写轻量战术脚本（`simp`, `decide`, `cases`, `induction`, `rewrite`, `use`），不可信战术层生成一阶证明树（`.proof` 对象），由已在 Lean 中证明一致性与可靠性的小核 `Rec/Check.lean` 复验。
3. **Lean 4 逃生舱（`proof by lean:`）**：
   - 当遇到位爆破在 10 分钟内无法攻克的 128 位非线性模约减（如 Goldilocks 域 `reduce128_spec`、ML-KEM `fqMontRed_spec`）或整函数多轮状态模拟（如 SHA-256 64 轮滚动窗口等价于 FIPS 180-4 规范数组）时，直接在 `.clvr` 源文件中内嵌原生 Lean 4 tactic 块，交由 Lean 4.34 内核针对 `LeanModel.lean` 导出的纯模型做严格校验。

### 3.3 “证明付房租”的消检架构与证书化线性事实引擎
Clever 将“安全擦除运行期检查”拆成了职责极其清楚的三环：
1. **`f` 与 `f$impl` 入口包装器拆分（`SPEC-v1 §6.3–§6.4`）**：带 `requires P` 的函数被拆为检查前置条件的薄包装器 `f`（保留导出符号，保护外部未验证调用边界）与函数体 `f$impl`（入口安全注入幽灵事实 `assume(P)`）。内部调用时 `f` 被内联到调用方，若调用方上下文已能推出 `P`，则入口检查也被折叠消除（记为 `discharged precondition`）。
2. **`--use-proofs M` 跨函数/跨循环事实注入（`SPEC-v1 §6.4 #3`、`SPEC-v3 §9.7`）**：仅当 `M` 中对应 `ensures` 或循环 `invariant` 的内容哈希与当前源码严格匹配且状态为内核证毕（拒绝信任 `Lean.ofReduceBool` 的 `proven-native` 条目！）时，编译器才将其中不含内存读取/调用/除法的安全比较合取项作为幽灵 `assume` 注入调用点之后或循环头。
3. **带 Lean 可靠性证明的线性消检证书（`SPEC-v2 §1.6`，`Clever/Flow/Linear/Cert.lean`）**：优化器用不可信的 Fourier–Motzkin 消元搜索整数线性不等式矛盾，一旦决定删掉某个 `trap` 分支，必须产出一份由 `hyp`（前提）、`comb`（非负线性组合）、`tighten`（整数系数公约数向下取整收紧 $\lfloor d/g \rfloor$）组成的反驳证书，通过已在 Lean 中证明 `check_sound` 的精确大整数校验器检验后，才允许真正擦除该检查！

---

## 4. 与 Jenny 形式化验证方案（`P-41`）的 12 维逐项对照

当前 Jenny 已整案拍板 [`P-41 v2.1`](../design/specs/proposal/user_formal_verification_proposal.md) 与 [`formal_verifier_mvp_design.md v2.1`](../design/tools/formal_verifier_mvp_design.md)，且 Phase 1 MVP 的 `FVM-1`（前端语法/属性/纯度）、`FVM-2`（标量/循环 SMT + Z3 驱动）、`FVM-3a`（聚合体/`struct invariant`/调用摘要/私有助手有界内联）已全线验收合入。下表将两套方案放在同一坐标系下逐项比对：

| 对比维度 | Jenny（`P-41 v2.1` + `FVM` 现行架构） | CleverLang（`v0.1` / `SPEC-v1..v3`） | 路线取舍评析 |
| :--- | :--- | :--- | :--- |
| **1. 启用机制与日常编译耗时** | `@verify` 声明级 Opt-in（`panic_free` / `contracts` / `full` 三档）；`jenny_cli.ts` 动态 `import()` 懒加载 `fv/`，`E38` 锁死日常 `jenny check` 0 毫秒拖慢、零 Z3 依赖 | 同文件直接写 `law` / `ensures` / `invariant`；常规编译 `clever c` 只做语法/类型检查，不启动证明核（实测编译耗时偏差 < 0.7%），验证走独立 `clever prove` | **高度共识**：验证重活必须与日常高频编辑/编译管线物理隔离 |
| **2. 借用与可变状态的逻辑建模** | 跨形参由 `R08`/`R09` 保证互斥，`mut` 形参纯函数化；**函数内支持子视图与返回视图**，用 `VirViewDesc = (root, off, len)` 立即写穿至唯一 `VirRootStorage` | **更激进的严格二等借用**：彻底禁止返回引用/切片、禁止结构体存引用；`&mut` 直接退化为元组返回状态传递，子切片调用靠列表拼接写回 | **Jenny 表达力占优**：Jenny 保留了零拷贝返回切片的人体工学，同时用 `(root, off, len)` 描述符达到了同等免分离逻辑的简洁度 |
| **3. 主力证明引擎与用户门槛** | **Z3（Phase 2 扩 cvc5）SMT 自动轨**：`Int`+`Array`+`ADT` 与按函数自动切换 `BitVec`，增量 `push`/`pop` 逐 `GoalId` 精准归因，**用户与 AI 零手写证明脚本** | **自研 LRAT 位爆破核 + 一阶数据归纳核**：`bv` 自动，但容器/循环/递归需手写 `simp`/`cases`/`induction` 战术脚本 | **各有胜场**：Jenny 对工程师和 AI 门槛极低，且 Phase 2 量词对容器性质表达更自然；Clever 靠证书复验换取了极小 TCB 与毫秒级无求解器重验 |
| **4. 算术/故障目标与短路语义** | 隐式展开溢出、除零、`MIN/-1`、移位、下标（`INDEX_OUT_OF_BOUNDS` vs `BAD_LENGTH` 分账）；有符号向零截断 `jn_tdiv`/`jn_trem` 无量词精确定义；短路降为无环 CFG 分支 | 算符默认带 trap；Word 核同时构建值与 trap 位电路，Lean 模型用 `Except Trap` 单子串联；用短路 `\|\|`（`!pre \|\| claim`）表达带防 trap 保护的前提 | 两者对“算术语义零偏差（向零截断、移位、短路防右侧伪故障）”都极为严苛；Clever 历史上在此踩过真坑（见 §5.1） |
| **5. 循环与停机性验证** | **Boogie 式四步循环剪切**（Base / Havoc / Inductive / Exit）+ 无环被动化 SSA（线性公式规模）；显式处理 `continue`（`for` 必先步进！）、`break`、早退 `return` | 将循环翻译为局部状态递归函数 `pass(ro, i, rw) -> Next \| Brk \| Ret`，由 `step` 定律配合良基度量 `measure` 归纳自动导出 `exit` 定律 | Jenny 的被动化 SSA + Z3 对多分支复杂循环体自动化程度显著更高；Clever 拒绝循环条件含局部赋值（`loop_inv_cond_assign`）值得对照核查 |
| **6. 证明消费与消检安全边界** | Phase 1 只证不消检；Phase 2 引入 `--runtime-checks=all\|unproven\|none`（`P41-Q13`），域内存安全（Arena/Handle）独立设档绝不随 `none` 关闭 | 无全局关检开关；靠 **`f`（入口查 `requires`）+ `f$impl`（体内消检）双函数拆分** + `--use-proofs M` 幽灵假设 + 证书化线性消检引擎擦除检查，配 `@noabort` 强门禁 | **Clever 的 `f`/`f$impl` 拆分极具启发性**：可在消掉内层循环检查的同时，兜住外部未验证调用方违约导致越界 UB 的风险（见 §5.3） |
| **7. 证明缓存与跨包凭证分发** | `P41-Q9`：本地无 Span VIR 缓存（含字长 `P`）+ **官方仓库入库丢弃上传凭证、独立双字长重跑 `jenny verify` 并数字签名随包分发**（下游免装 Z3 亚毫秒验签消费） | 本地缓存 `.lrat` / `.proof` 证书（每次出清单重过小核）+ `Canon.lean` de Bruijn 内容哈希；无中心签名仓库，靠 `clever.lock` 锁信任表面、`clever update --review` 在本地重证依赖 | Jenny 的“官方仓库双字长重验签名随包凭证”对无求解器下游用户体验更好；Clever 的 `clever.lock` **可达信任表面锁定**可补强 `Tapestry.lock`（见 §5.6） |
| **8. TCB 显式记账与安全门禁** | `@trusted("必填理由")`（语句级保留写入集 `havoc`）+ 未验证被调方契约假设统一记入 `tcb_assumptions[]`，支持 `--tcb-report` 与 `jenny query --lens safety` | `clever trust` 五栏确定性报告（`proven`/`checked`/`tested`/`assumed`/`trusted`，无时间戳可直接 `diff`）+ `clever gate` 一键检查出确定性 JSON 收据 | 理念完全同构；Clever 将“优化器/消检器做了什么”和“底层编译器/硬件内建假设了什么”合入同一张构建账单的做法非常成熟 |
| **9. 规约质量审计与变异门禁** | 已建立**验证器自身** Soundness 变异门禁（`E52`，正例配注入缺陷负例必报 `sat`）；暂未规划面向**用户所写契约强度**的空洞/变异工具 | 同时具备编译器变异测试 **与面向用户规约的审计工具**：`clever laws --vacuity`（判空洞前提）、`clever spec-mutate`（随机测试杀变异）、`clever mutate`（用证明杀变异） | **这是 Clever 最值得 Jenny 吸收的增量能力**：能直接防止 AI Agent 写出“好证但没用”的弱 `.jni` 契约（见 §5.2） |
| **10. 参考实现等价性（`@refines`）** | Phase 3 `@refines(ref_fn)`：同上下文双纯函数 SMT 自动消解（特别适配快路径 + Fallback 回退 $P_0$ 棘轮优化），复杂算子转 Lean 4 | `clever equiv f g`：先跑 10,000 次解释器随机差分抓反例，再并发尝试 5 组 Lean 策略证明 `∀ args, f args = g args`；复杂循环靠 `foldNat_sim` 步进模拟证明 | Jenny 将 `@refines` 做成语言一等实现属性并利用 SMT 消解回退分支，比 Clever 独立 CLI 命令更贴合多轮优化闭环；Clever 的“先快速随机差分短路、再重型证明”与 `foldNat_sim` 引理可直接吸收 |
| **11. Lean 4 导出与防伪证审计** | Phase 3 `fv/lean_emit.ts` 导出 VIR + 固定顶层定理骨架，接入 `tools/formal_check.ts`（`X1`–`X5` 零 `sorry`/零自定义公理检查） | `LeanModel.lean` 将全部 `def L.stmt` 置于用户证明文本之前 + **`tools/proof_audit.lean` 双 `.olean`（真实编译环境 vs 全 `sorry` 骨架环境）常量级比对** | Clever 的 79 行双 `.olean` 环境级审计能彻底封死 AI 在 Lean 策略块内通过宏/额外声明/`native_decide` 投机作弊的漏洞（见 §5.7） |
| **12. 编译后端与验证模型的弥合** | `jrt` 抽象机恒开全检查 + `E50` `jrt` ↔ C99 黄金差分 + `E46` 模糊测试 + `formal/` `E42` 派生向量对账 | `clever kernel diff`/`rec-diff`（16 万次调用对账模型与解释器）+ **`--via lean` 跨核交叉证明** + **`--check-elisions` 消检毒丸构建** + `--tv=strict` 优化器翻译验证 | Clever 的 `--via lean`（曾抓出真 Soundness 漏洞）与 `--check-elisions`（专抓消检错位）性价比极高 |

---

## 5. CleverLang 给 Jenny `P-41` 提供的 8 项高价值借鉴思路

结合 Jenny 当前进度（`FVM-1`～`FVM-3a` 已落地，即将推进 `FVM-3b` → `FVM-4` 及 `v0.4` 的 Phase 2 / Phase 3），按**可直接吸收的阶段先后**提炼出 8 条具体工程建议：

### 5.1 【立即可用于 `FVM-3b` / `FVM-4`】吸取 Clever 踩过的 3 个真实 Soundness 漏洞，加固 `E52` 负例矩阵

在 `SPEC-v2 §1.3` 与 `SPEC-v3 §9.7` 的演进记录中，Clever 团队如实公开了他们在开发证明翻译器与消检器时踩中的 **3 个极具隐蔽性的 Soundness 漏洞**。这些恰恰是所有命令式→逻辑翻译器的共性高危区，建议直接转化为 Jenny `compiler/tests/fv/`（`E52`）的永久回归探针：

1. **同值分支汇合吞掉条件表达式的故障目标（`if`-condition trap elision）**：
   - *Clever 事故现场*：在 `if (x / 0 == 1) { 5 } else { 5 }`（或 `if (b[i] == 0) { y = 1 } else { y = 1 }`）中，由于两个分支产出的结果项或变量状态完全一致，Clever 早期的 Word 与 Data 翻译器在合并分支时化简掉了整个 `if`，连带丢掉了条件表达式 `x / 0` / `b[i]` 的 trap 效应，导致证明核错误证出了“总是除零崩溃的函数恒等于 5”（`tests/kernel/false_laws.clvr`）！
   - *Jenny 核查点*：核查 `fv/vir_lower.ts` 与 `fv/vcgen.ts` 在处理纯表达式级三元/短路汇合、空 `then`/`else` 块或赋相同常量的分支时，条件求值块发射的 `VirGoal` 是否 100% 绑定在**进入分支前的前驱可达谓词**上、绝不因下游 Phi 值相同而被化简丢失，并在 `E52` 补入同构负例。
2. **局部路径上的算术辅助公理外溢为全局原子事实（Path-scoped division/remainder axioms）**：
   - *Clever 事故现场*：在 `if (p <= 7) { val t = (7 - p) % 4 }` 中，无符号减法 `7 - p` 仅在 `then` 分支内不回绕（精确等于数学 $7 - p$）。Clever 早期将 `urem` 的商余不等式直接挂在了结果原子 `t` 的全局定义上，导致离开 `if` 之后，求解器利用“存在非负余数 $t \le 7 - p$”在 `if` 外反向证出了恒有 `p <= 7`（`tests/cases/chk_axioms.clvr`）！
   - *Jenny 核查点*：在 `fv/vcgen.ts` 与 `fv/smt_emit.ts` 中，任何子表达式引入的辅助约束（包括“断言 = 检查 + 之后假设”规则注入的 `assume(P)`、`T?` 解包窄化、以及调用摘要的 `assume(g.ensures)`）都**必须严格蕴含于当前基本块的可达布尔守卫 `ok_B ==> ...`**，严禁在 SMT 顶层生成不带路径守卫的无条件区间/函数结果公理。
3. **复杂左值/接收者与实参含状态修改时的求值顺序错位（Receiver vs. Argument evaluation order）**：
   - *Clever 事故现场*：对 `b.truncate(pushTwo(b))` 或循环条件含状态修改的 `while (bump(j) && j < n)`，运行期求值顺序与证明翻译器提取状态的顺序不一致，导致证明核对 `truncAfter() == 0`（实际运行结果为 `2`）给出了假通过（`trunc_arg_first`、`loop_inv_cond_assign`）。
   - *Jenny 核查点*：Jenny 已由借用规则禁止同一调用内别名双写，且规定了严格从左到右求值；但在 `FVM-3b` 处理链式方法调用、元组/结构体构造内嵌 `mut` 函数调用、以及循环条件 `while next_step(mut state)`（注意：`invariant` 纯度禁止副作用，但 `while` 循环条件本身在普通 Jenny 代码中允许调用 `mut` 函数！）时，必须确保 `loop_cut.ts` 在 Havoc 之后对 `cond` 产生的 `mut` 状态更新精确流入循环体与退出边，并用 `jrt` + `E52` 双重锁定。

---

### 5.2 【面向 Phase 1 收官 / Phase 2 工具链】补齐“用户 `.jni` 契约质量审计”（`--check-vacuity` 与 `--spec-mutate`）

- **现状对照**：`P-41` §4.5 设计了**验证器自身**的变异健全性门禁（防止 Z3 编码写错把 bug 判成 `unsat`），但尚未覆盖另一半在 AI 编码场景中同样致命的风险——**AI 写出了语法合法、Z3 秒过（`unsat`），但实际上毫无约束力的空洞或过弱契约**！
  - 典型情形 A（**空洞前提 Vacuity**）：AI 在 `.jni` 写了两条互相矛盾的 `requires`（例如 `requires lo > hi` 配合 `requires lo == 0 && hi >= 0`），或者循环 `invariant` 导致循环体永远不可达——此时后面写任何 `ensures false` Z3 都会瞬间返回 `unsat` 证毕！
  - 典型情形 B（**弱后置 Weak Postcondition**）：AI 为 `binary_search` 只写了 `ensures match result { some(i) => 0 <= i && i < haystack.len(), null => true }`，漏写了 `haystack[i] == target`。`jenny verify` 全绿通过，但函数体内哪怕永远返回 `null` 也满足该契约（正如 Clever 在 `PROOF_STATUS.md` 中指出的，随机属性测试甚至都没发现某 UTF-8 编码定律两边恒假，直到做空洞与变异审计才暴露）。
- **低成本借鉴方案**：
  1. **在 `jenny verify` 内置极轻量的空洞检测（`--check-vacuity` 或默认开启警告 `W08xx`）**：
     - 利用现有的 Z3 增量会话，在验完一个 `@verify` 函数的所有 `VirGoal` 后，顺手 `push` 一次，查询 **`(assert reach_normal_return)` 是否 `sat`**（即：是否存在至少一组满足 `requires` 与类型公理、且不触发任何内部故障正常走到出口的输入）！
     - 若返回 `unsat`，说明该函数的 `requires` 自相矛盾或函数每条路径必故障，所有 `fn_ensures` 都是**空洞真（Vacuously True）**，立即报 `W08xx_VACUOUS_CONTRACT`！单函数仅多 1 次 `check-sat`，工程成本极低而防呆收益巨大。
  2. **Phase 2 引入面向 `.jni` 钉死度的规约变异命令（`jenny verify --spec-mutate`）**：
     - 借鉴 Clever 的 `clever spec-mutate` / `clever mutate`（`SPEC-v1 §11.2`）：保持 `.jni` 蓝图不变，自动对 `.jn` 实现体做单点 AST 变异（`+ ↔ -`、`< ↔ <=`、常量 `±1`、删去一条状态更新语句），先用 `jrt` 跑 `jenny_test` 快速筛掉明显崩溃的变异体，再对剩余不等价变异体跑 `jenny verify`。
     - 若变异后的错误 `.jn` **依然能通过 `jenny verify`**（Surviving Mutant），直接向用户或编排器（`orchestrator.ts`）输出存活变异位置，提示 **“`.jni` 蓝图的 `ensures` 尚未钉死此处实现逻辑”**。这与 Jenny **“`.jni` 文学化蓝图锚定 `.jn` 实现”** 的核心哲学简直是绝配！

---

### 5.3 【面向 Phase 2 `P41-Q13` 消检设计】用“`f` / `f$impl` 入口包装器拆分”化解 `unproven` 档跨边界越界 UB 风险

- **痛点回顾**：在 `P-41` 附录 A `PM6` 与 §3.6 #1 中，评审精准指出了一个安全张力——当用户在 Phase 2 开启 `--runtime-checks=unproven`、利用依赖入口 `requires` 证出的离线凭证去删除函数体内的数组/切片边界检查（或放行 `uncheck`）时，如果外部某个**未标 `@verify` 的调用方**在 Release 构建（已关掉用户契约断言）下传入了违反 `requires` 的参数，程序就会直接落入 **C99 数组越界读写（内存安全 UB）**！
- **Clever 的解法（`SPEC-v1 §6.3–§6.4`）**：
  - 将“入口 `requires` 契约守卫”与“函数体内部高频循环的内建检查”解耦：对任何依赖 `requires`（即凭证中 `relies_on_entry_requires = true`）消除了内部边界检查的函数 `f`，在 C99 降级层生成两个符号：
    1. **无检核心体 `f$verified_impl`**：入口假定 `requires` 已成立，内部已证毕的循环下标/算术检查全部消除，全速运行；
    2. **薄边界包装器 `f`**：先执行一次 $O(1)$ 的入口 `requires` 校验（违约触发确定性 `CONTRACT_VIOLATION` 故障终止，绝不进入越界 UB），通过后尾调用 `f$verified_impl`。
  - **按调用方身份静态分流**：
    - 同包/跨包中**持有有效验证凭证（已证明调用点 `callee_requires` 成立）**的调用点，直接生成对 `f$verified_impl` 的调用（连入口那 1 次检查也一并归零！）；
    - **未标 `@verify` 的内部调用点、动态分发入口或包外公共 ABI 边界**，调用包装器 `f`（在循环外只付 1 次轻量比较的代价，既拿到了循环体内 100% 消检的绝大部分性能红利，又彻底保住了内存安全零 UB 底线！）。
- **对 Jenny 的建议**：在 Phase 2 落地 `P41-Q13` 时，可将上述分流机制作为 `--runtime-checks=unproven` 的默认安全实现（把完全不验边界入口留给极端的 `--runtime-checks=none`）。这样 `P41-Q9` 凭证里早已设计好的 `relies_on_entry_requires: boolean` 字段就能发挥出最大威力！

---

### 5.4 【面向 Phase 2 消检正确性保障】引入 `--check-elisions`“消检毒丸构建”模式

- **工程风险**：Phase 2 一旦允许编译器根据 `fv/` 的离线凭证在 `backend/lower/` 或 `backend/c99/` 中删掉运行期溢出/下标检查，最怕发生“VIR 目标编号/AST 节点映射错位”——即 `fv/` 证的是 A 处的下标，结果后端把 B 处的下标检查给删了，常规正向单测根本测不出来！
- **Clever 的解法（`SPEC-v2 §1.7`）**：
  - 提供测试与 CI 专用的 `--check-elisions`（配合 C 宏 `-DCLEVER_CHECK_ASSUMES`）模式：后端**不走普通未消检代码路径**，而是精确沿着消检器的决策，把每一个“判定为已被证明、应当删除”的守卫替换为一条专门的**反面毒丸断言**（若该条件在运行期竟然为假，报独立的 `COMPILER_ELISION_BUG` 内部致命错误，而非普通用户故障，且阻止传给 Clang `__builtin_assume` 造成静默误编译）。
- **对 Jenny 的建议**：在 Phase 2 实施构建消费凭证时，同步在 C99 后端支持 `--verify-elisions` 标志，并在 `E50`（`jrt` ↔ C99 黄金差分）和 `E46`（Fuzz 模糊测试）中开启该标志跑回归——任何一处错误的检查擦除只要被测试输入触达，第一时间就会作为编译器 Soundness 缺陷精准爆出位置。

---

### 5.5 【面向 Phase 2 `jenny query` 联动】存活检查代价归因与最弱 `requires` 反推提示

- Clever 的 `clever checks F.clvr`（`SPEC-v2 §1.9`）把“性能调优与补写契约”做成了一个闭环诊断视图：列出函数内所有**未能被消除的残留检查点**，按静态指令开销或结合 profile 计数按动态执行次数排序，并明确标注每一处检查为什么没能消掉（依赖内存加载 `memory`、非线性乘积 `nonlinear`、缺少前置条件 `missing`——当属于线性缺失时，自动将否定条件沿参数重写，打印出建议补充的最弱 `requires` 子句，如 `holds under: requires m <= 2^64 - 4`）。
- Jenny 已有 [`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)（规划 `jenny query --lens perf` 与 `--lens safety`）及 `JrtProfiler`（`E45`）。在 Phase 2 将 `JrtProfiler` 热点计数与 `fv/` 未证毕/未覆盖检查点打通后，输出类似的结构化消检阻碍归因，能够让 Coding Agent 在多轮性能优化中有据可循，不再盲目猜测哪里该加 `requires` 或 `invariant`。

---

### 5.6 【面向 Phase 2 包管理器 `spindle`】在 `Tapestry.lock` 中锁定依赖包的“可达信任表面”

- **对照 `P41-Q9`**：Jenny `P-41` 已拍板官方仓库入库双字长重验签名凭证，并将凭证中的 `trusted_tcb_manifest` 透传至下游 `--tcb-report`。
- **Clever 的进阶防线（`SPEC-v3 §8.4, §8.6`）**：仅仅在报告里打印依赖的 TCB 还不够——如果下游项目依赖了第三方库 `foo v1.0`（当时纯安全、0 条 `@trusted`、0 个 `Unsafe` effect），后来升级到 `foo v1.1` 时，作者在某个深层辅助函数里悄悄加了一句 `@trusted("trust me")` 或 `mask [Unsafe]` 或新增了 C FFI `extern`，常规编译若直接静默放行，就会构成典型的供应链信任降级攻击。
- **借鉴思路**：未来 `spindle` 生成 `Tapestry.lock` 时，除了记录包源码哈希与签名凭证指纹外，可一并快照该依赖包的**信任表面摘要（Trust Surface Summary：`@trusted` 条目集合、模块授予的 `Effects` / `Unsafe` 集合、`@unsafe_api` / FFI `extern` 符号表、`--runtime-checks` 档位）**。当依赖更新导致信任表面扩张时，构建工具显式输出 Trust Diff 并要求用户确认接受，把 TCB 记账真正变成防供应链投毒的硬门禁。

---

### 5.7 【面向 Phase 3 `fv/lean_emit.ts`】79 行“双 `.olean` 骨架环境比对”彻底封死 AI 写 Lean 证明时的投机作弊

- **高危场景**：在 `P-41` Phase 3 中，当 Z3 对非线性算术或复杂归纳返回 `unknown` 时，`jenny verify --emit-lean` 会将 VIR 导出为 Lean 4 定理交由人类或 Coding Agent 补齐证明。然而在实战中，大模型 Agent 为了让 `lake build` 返回退出码 `0`，极易使用各种边缘手段“绕过证明”（Clever 在 `SPEC-v1 §11.6` 专门列出了实测拦截的三类攻击）：
  1. 提前闭合 tactic 块，在后面偷加自定义 `axiom` 或修改后续定理声明；
  2. 利用 Lean 宏/语法扩展重定义 `#print axioms` 或篡改定理名称输出；
  3. 给目标函数挂 `@[implemented_by fastFake]` 后调 `native_decide` / `bv_decide`（引入 `Lean.trustCompiler` / `Lean.ofReduceBool` 公理），在运行期欺骗反射求值器证出 `False`！
- **Clever `tools/proof_audit.lean` 的精妙防线（仅 79 行纯 Lean 脚本）**：
  1. **物理布局隔离**：生成的 `Model.lean` 严格按 `Prelude → 函数模型定义 → 全部定理命题常量 def L.stmt : Prop := ... → 最后才放 theorem L : L.stmt := by unfold L.stmt; <用户证明>` 排布，确保用户/AI 填空的证明文本物理上位于所有 `L.stmt` 命题定义之后，无法篡改命题上下文；
  2. **双 `.olean` 编译环境对照**：同时编译一份将所有证明填为 `sorry` 的纯编译器生成骨架 `SKELETON/Model.olean` 与填入证明后的 `REAL/Model.olean`；
  3. **零源码导入的环境级核验**：独立启动 `lean --run tools/proof_audit.lean`（该脚本只 `import Lean`，**绝不 `import Model`**，因此证明文本里的任何宏或语法钩子都无法污染审计器！），以 `trustLevel := 0` 加载两个 `.olean` 的 `Environment`：
     - 核对 `REAL` 环境中不得多出任何非定理私有助手之外的新常量（尤其严禁新增 `axiomInfo` / `opaqueInfo`）；
     - 核对每个目标 `L` 必须是 `.thmInfo`，且其类型在内核表达式层严格等于 `mkConst (L ++ `stmt)`；
     - 在内核环境直接调用 `collectAxioms L`，严控白名单仅允许 `{propext, Classical.choice, Quot.sound}`（若使用了 `Lean.ofReduceBool` 则降级标记为 `proven-native`，绝不允许作为已证假设用于下游消检）。
- **对 Jenny 的价值**：Jenny 现有的 [`tools/formal_check.ts`](../design/tools/formal_pipeline_integration_design.md) 已有 `audit_axioms.lean` 基础。Phase 3 落地用户/Agent 填空式 `fv/lean_emit.ts` 时，直接引入这套 **“`def L.stmt` 前置 + 双 `.olean` 骨架常量差集比对 + `trustLevel := 0` 独立进程公理收集”** 机制，可用不到 100 行代码实现滴水不漏的防伪证门禁。

---

### 5.8 【面向 Phase 3 `@refines` 与双轨验证】跨轨双翻译器对账（`--via lean`）与循环步进模拟引理库（`foldNat_sim`）

1. **用 Lean 轨反向抽检 SMT 发射器的 Soundness（借鉴 `clever prove --via lean`）**：
   - Clever 之所以能发现前文提到的 `if (x / 0 == 1) 5 else 5` 翻译漏洞，正是因为他们做了一个 `--via lean` 交叉开关：把自研核已经判为证毕的定律，自动生成一段 `unfold ...; bv_decide` 脚本喂给另一条完全独立编写的 `Core → LeanModel` 翻译器去跑，一旦两边结论冲突（`DISAGREE`）立即报警（`SPEC-v3 §9.7`）。
   - Jenny Phase 3 同时拥有 `VIR → SMT-LIB2`（`smt_emit.ts`）与 `VIR → Lean 4`（`lean_emit.ts`）两条后端时，完全可以在 CI 门禁中对 `Tier V-Core` 的黄金语料运行跨轨自动对账（用 Lean 的 `omega` / `bv_decide` 自动复验 Z3 证过的标量/位向量定理），让两套独立发射器互为 Soundness 预言机！
2. **为 `@refines(P0)` 准备“先随机差分短路、后形式化证明”与循环步进模拟引理（`foldNat_sim`）**：
   - **快速短路**：借鉴 `clever equiv`（`SPEC-v1 §11.3`），在启动重型 SMT 双函数等价求解或导出 Lean 之前，先在 `jrt` 中用边界网格值（`0, 1, MAX, MIN, 常量±1`）+ 几百组随机输入对 $P_0$ 与 $P_k$ 跑毫秒级差分执行——90% 的低级优化写错能在 10 ms 内直接吐出具体反例，无需干等求解器超时；
   - **跨步长循环等价模板**：当 Agent 把朴素单步循环 $P_0$ 优化为 4 路/8 路展开循环、滑动窗口或 SIMD 批处理循环 $P_k$ 时，SMT 往往无法自动对齐两个不同步长的循环不变量。Clever 在 `LeanModel.lean` 前导库中提炼了高度通用的循环折叠与步进模拟引理——`foldNat_add`（循环切分头尾）、`foldNat_sim`（证明快循环走 1 步精化模拟参考循环走 $k$ 步，自动提升至全循环等价）以及 `foldNat_writeOnce`（滚动数组等价于全量历史数组，借此完整证毕了 SHA-256/512 滚动窗口与硬件指令路径等价于 FIPS 规范！）。这套引理体积很小，非常适合直接内置进 Jenny Phase 3 `lean_emit.ts` 的标准 Prelude 中。

---

## 6. 边界辨析：哪些 CleverLang 的取舍 Jenny 不应照搬？

借鉴的同时，也应清醒看到两门语言的目标场景差异，以下三点 Jenny 现行架构更具优势，**不应**向 Clever 回退：

1. **不应为了简化验证而退回“禁止返回切片/视图”的严格二等借用**：
   - Clever 禁止函数返回 `&Slice<T>`，迫使标准库与解析器代码大量手工传递和返回 `(offset: U64, len: U64)`，一旦跨多个缓冲区极易张冠李戴（把 A 缓冲区的 `Span` 拿去索引 B 缓冲区在类型上无法拦截）。
   - Jenny 依托 `R09` 返回视图分层溯源公理，并在 `fv/vir_lower.ts` 中用 `VirViewDesc = (root, off, len)` 在**验证器内部**自动完成了“表面零拷贝安全切片 → 底层带 `RootId` 绑定的偏移描述符”降级，既保留了现代系统语言的一流人体工学，又没牺牲验证简洁性。
2. **不应放弃 SMT 自动轨去要求用户手写自定义战术脚本**：
   - Clever 自研一阶数据核脚本（`simp`/`cases`/`induction`）虽然免除了外部 SMT 依赖，但在 `SPEC-v3 §9.7` 第 6057 行团队坦承：面对标准库容器（排序置换守恒、去重、双缓冲区字符串 `find`/`split`），自研轻量战术全部卡壳（*"Laws moved from tested to proven: none of lib/std... The tactics fall short before the calculus does"*）。
   - Jenny `P-41` 选择 **“Phase 1/2 用成熟 Z3/cvc5（含数组理论与自动 Trigger 量词）吃下 90% 自动验证 + Phase 3 直接落回完整 Lean 4 生态而非半套自造战术语言”**，在标准库与通用业务代码上的自动化天花板更高、双头不落空。
3. **不应放弃多存储域体系**：
   - Clever 的单堆 CoW 值模型在处理密码学、序列化、B+ 树与无环 AST 时非常优雅，但无法高效表达图结构、ECS 句柄表、零引用计数开销的纯独占堆对象或细粒度代际 Arena（且每次可变 `Buf` 写入的 `rc == 1` 唯一性检查在 `BENCHMARKS.md` 中实测造成了小块 `push` 相对 Rust `Vec` 1.09×～1.83× 的固定差距）。Jenny 的五存储域 + `Tier V-Core / V-Axiom / V-External` 渐进分层建模更符合通用系统编程定位。

---

## 7. 面向 Jenny `P-41` 后续路线图的吸收建议汇总

| 建议项 | 对接 `P-41` 阶段 | 优先级 | 预期工程落点 |
| :--- | :--- | :---: | :--- |
| **1. 三类翻译器高危 Soundness 负例入库**（同值分支丢条件故障、路径局部公理外溢、条件/链式调用状态求值顺序） | **Phase 1 MVP**（`FVM-3b` / `FVM-4`） | **P0** | `compiler/tests/fv/`、`E52` 变异健全性门禁 |
| **2. 契约空洞前提检测（`reach_exit` 可满足性 `push/pop` 探针）** | **Phase 1 尾声或 Phase 2** | **P1** | `compiler/src/fv/{vcgen,solver_proc}.ts`、`W08xx` 警告 |
| **3. 面向 `.jni` 契约强度的规约变异审计（`--spec-mutate`）** | **Phase 2（V1）** | **P1** | `jenny verify --spec-mutate`，防 AI 生成弱后置契约 |
| **4. `unproven` 档的 `f` / `f$verified_impl` 入口包装器分流** | **Phase 2（V1，`P41-Q13`）** | **P1** | `backend/lower/`，兼得循环内全消检与跨边界零越界 UB |
| **5. 消检毒丸自检模式（`--verify-elisions`）** | **Phase 2（V1，`P41-Q9/Q13`）** | **P1** | C99 后端 + `E50` 差分 / `E46` Fuzz 回归门禁 |
| **6. 存活检查代价归因与缺失 `requires` 提示** | **Phase 2 / `jenny query`** | **P2** | 对接 [`compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md) `--lens perf/safety` |
| **7. `Tapestry.lock` 依赖包可达信任表面快照与 Diff 阻断** | **Phase 2+ / `spindle`** | **P2** | 配合 `P41-Q9` 随包凭证透传，升级供应链安全审计 |
| **8. 双 `.olean` 骨架环境隔离审计 + `jrt` 前置差分短路 + `foldNat_sim` 循环模拟引理** | **Phase 3（V2，`@refines` & Lean 导出）** | **P1** | `compiler/src/fv/lean_emit.ts`、`tools/formal_check.ts` |
