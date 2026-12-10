# Koka 编程语言（`koka-lang/koka`）全景深度调研报告

> **调研日期**：2026-12-10
> **调研对象**：本地克隆仓库 `koka-lang/koka`（`HEAD = a73c1c10`，`v3.2.9-143-ga73c1c10` / 开发版 `3.3.0`，2026-12-01）
> **对照基线**：Spinning Jenny 现行规范（[`R01`–`R17`、`RT-Vol.1`–`07`](../design/specs/README.md)）、`libjenny_rt v1` C99 运行时与 [`MEMORY.md`](../../MEMORY.md)
> **衍生优化提案**：[`P-43`（吸收 Koka Perceus/`kklib` 工程精髓的引用计数优化、原地缓冲区复用与 C99 运行时/构建加速提案）](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)
> **定位**：外部参考语言源码级技术调研，仅作横向对照与工程启发，不构成 Jenny 语言规范或实施裁定。

---

## 1. 项目概览与工程规模实测

**Koka**（日语“効果 / こうか”，意为 Effect）是由 Microsoft Research 首席研究员 **Daan Leijen**（同时也是工业级内存分配器 `mimalloc`、Haskell `Parsec` / `PPrint` 作者）于 2012 年发起并持续深耕 14 年的**强类型函数式语言**。其核心学术与工程目标在于同时打通两件事：

1. **以行多态代数效应与处理器（Row-Polymorphic Algebraic Effects & Handlers）统一所有副作用与高级控制流**（异常、可变状态、协程/异步、生成器、回溯、概率编程均作为用户态类型化库实现）；
2. **以广义证据传递（Generalized Evidence Passing）+ Perceus 精确引用计数与原地复用（FBIP）直接编译为无追踪式 GC、无平台汇编切栈运行时的纯标准 C 代码**。

| 维度 | 本地仓库实测现状（截至 `a73c1c10`，2026-12-01） |
| :--- | :--- |
| **版本与开源协议** | 最新发布 `v3.2.9`（2026-09-17），主干开发版 `3.3.0`（`package.yaml`）；`Apache-2.0` |
| **演进跨度** | 首提 `2012-08-23`，累计 **5,867 commits**；官方定位仍为 *"research language under development and not quite ready for production use"*（`readme.md`） |
| **编译器技术栈（`src/`）** | **Haskell**（GHC + Alex 词法生成器，内置原生 LSP 语言服务器及 GHC WASM 浏览器编译目标）：共 **149 个源文件、59,949 行**（其中 `Core/` 10,917 行、`Type/` 8,938 行、`Backend/` 8,888 行、`Syntax/` 7,826 行、`Compile/` 5,421 行、`Common/` 4,583 行、`Kind/` 3,843 行、`Main/` 3,594 行） |
| **C 运行时（`kklib/`）** | **C11** + 子模块 **`mimalloc` v3.5.3**：`kklib/include` 16 个头文件（**6,400 行**）+ `kklib/src` 16 个 C 文件（**8,834 行**），合计 **15,234 行**（另含 `kklib/test` **949 行**） |
| **标准库与示例（`lib/`、`samples/`）** | `lib/` 下 **361 个 `.kk` 文件（83,229 行）** + 86 个 `.c/.h/.js/.cs` 内联外部胶水文件（**9,457 行**）；`samples/` 下 **30 个 `.kk` 示例（3,491 行）** |
| **回归与基准测试（`test/`）** | **754 个 `.kk` 测试用例（30,031 行）** + 464 个 `.out` 黄金快照，覆盖 `algeff`、`parc`、`fip`、`lazy`、`mask`、`overload`、`cgen`、`jsgen`、`async`、`bench` 等 21 个测试域（`test/Spec.hs`） |
| **目标后端** | **C 后端（主力）**：支持 `c64`、`c32`、**`c64c`（64 位下 32 位压缩堆指针）**、128 位 CHERI 及经 Emscripten 的 **Wasm/WASI**；**JavaScript 后端**（ES Module `.mjs`，Node.js / Web）；**C# 后端**（维护态） |

---

## 2. 语言表面与类型系统：四项激进的正交化设计

### 2.1 极简正交表面语法（Minimalism & Generality）

Koka 极力抗拒为特定场景添加专用语法扩展，而是通过几条高度正交的语法糖将命令式写法与高阶回调统一脱糖至极小的核心演算（`src/Syntax/Parse.hs`、`doc/spec/why.kk.md`）：

1. **点记号统一调用（UFCS）与 ADT 自动合成函数**：
   - 无类与方法表，`e.f(x, y)` 在语法层直接改写为 `f(e, x, y)`；v3.1.3 新增 `.()` Applier 语法（`s.f.(42)` 脱糖为 `(f(s))(42)`）消除结构体函数字段调用歧义（`src/Syntax/Parse.hs:2223-2261`）。
   - 编译器为所有 ADT 自动合成带 `^` 借用标记的字段访问器、构造器判别器 `is-<Con>`（`fip(0)`）及带默认参数的 `copy` 函数；写 `p(age = p.age + 1)` 在类型推导期自动改写为 `p.copy(age = p.age + 1)`（`src/Kind/Infer.hs:170-292`、`src/Type/Infer.hs:2322-2332`）。
2. **严格区分求值 `(e)` 与挂起 `{e}` + 尾随闭包 + `with` 延续拍平**：
   - 表达式位置的 `{ stmts }` 一律表示无参挂起闭包 `fn(){ stmts }`，使 `while { i < 10 } { i := i + 1 }` 只是普通高阶函数调用。
   - **`with` 语句**将当前块剩余全部语句打包为尾随闭包传入右侧调用（`src/Syntax/Parse.hs:1732-1760`），用同一条规则统一了资源守卫（`with finally { ... }`）、遍历（`with x <- xs.foreach`）、单操作效应拦截（`with ctl yield(x) ...`）与具名资源句柄（`with f <- file("a.txt")`）。
   - v3.2.0 新增 `_` 顺序 Eta 展开（如 `zipwith(xs, ys, _.inc.max(_))` 展开为 `fn(a, b) max(inc(a), b)`），并将构造器上下文孔洞独立为关键字 `hole`。
3. **纯词法层 110 行缩进敏感布局（`src/Syntax/Layout.hs:226-333`）**：
   - 与语法分析器完全解耦，仅凭严格递增的列号栈在词素流上自动插入 `{`、`;`、`}`；严禁显式 `{` 与隐式 `}` 交叉配对，且严禁在行首缩进空白区放置 `/* ... */` 块注释以防列宽错位。

### 2.2 彻底废除 Typeclass / Trait：静态重载 + 语法隐式参数 `?name`

与 Haskell/Rust 不同，Koka v3 **彻底从多态类型 `TForall [TypeVar] Rho` 中删除了谓词约束列表 `[Pred]`**（`src/Type/Type.hs:90`，对应 PLDI'25 / PLDI'26 成果），不存在全局 Trait 表、孤儿规则（Orphan Rules）或全局一致性（Coherence）检查：

- **局部限定名与按需双向重载消解**：允许在任意模块或局部作用域定义同名函数（如 `int/show`、`list/show`、`default/from-int`）。调用时 `src/Type/Infer.hs:1122-1312` 先尝试函数优先正向传播；若存在重载歧义，切换为**从左到右逐实参推导过滤候选集**，一旦候选收敛为唯一解，立即切回正向传播为剩余高阶闭包实参提供参数类型推导。
- **语法隐式参数 `?name` 与结构体字典解包 `.?name`**：
  - `fun show(xs : list<a>, ?show : a -> string)` 在调用点词法作用域自动解析唯一类型匹配的 `show` 并支持递归 Eta 展开组装（如自动合成 `fn(xs) list/show(xs, int/show)`）；v3.2.0 起亦支持直接作为普通位置实参显式传入（`[1].println(list/show)`）。
  - 写 `.?num : num<a>`（单构造器 `struct` 字典）自动在函数入口解包出所有成员函数与 `base*` 基类字典（`src/Type/Infer.hs:1901-1980`），零新机制即可表达多方法 Trait 与局部命名实例。
- **Phantom Implicits（幻影隐式证据）**：原本唯一残留的内置谓词 `hdiv<h,a,e>` 在 v3.2.0 中也被统一为普通 ADT 隐式参数 `?hdiv : hdiv<h,a,e>`，由编译器自动求解并在 C 层擦除（`lib/std/core/types.kk:344-373`）。
- **四重防指数搜索机制（`src/Type/InferMonad.hs:968-1186`）**：v3.2.0 废除了易引发回溯爆炸的 shortest-chain 规则，改用 **① 内层词法作用域命中立即短路外层候选** + **② 同层出现 $\ge 2$ 解（`Amb`）立即截断剩余搜索** + **③ 多隐式子参数失败早退** + **④ 同定义重复展开超 4 次强制要求类型构造器权重严格单调递减（上限深度 32）**。

### 2.3 行多态效应类型（Scoped Labels）与总体性（`:div`）自动推导

- **支持同名重复标签（Scoped Duplicate Labels）的行合一**：
  - 效应行直接用 `TCon`/`TApp` 表示（空行 `total`，扩展 `effect-extend<X, E>`），规范化时按标签名稳定排序但**保留重复标签**（如 `<raise, raise>`，`src/Type/Type.hs:585-598`）。这使得高阶效应处理器无需引入复杂的 *lacks* 谓词即具备主类型，并自然表达 `mask<eff>` 跳过内层同效应处理器。
  - `src/Type/Unify.hs:374-451` 通过双指针有序归并消去最左同名标签对；当两侧行尾共享同一未决行变量 `e` 且差集非空（如 `e ~ <div | e>`）时立即报 `Infinite` 拒绝合一，确保合一必终止。
- **总体性（Totality）与 `:div` 四路静态推导**：
  Koka 区分真纯全函数 `total`（`<>`）与 Haskell 式 `pure`（`<exn, div>`），通过四条防线阻止非终止代码混入 `total`：
  1. **多参字典序结构归纳终止分析（`src/Core/Divergent.hs`）**：仅对归纳 `type` 的模式子绑定授予严格递减 `Lt`（支持严格正位置函数字段调用 `f(i) < Lim(f)`），枚举所有参数列排列检验字典序递减（原生证出 Ackermann 函数为 `total`），否则自动注入 `div`；
  2. **负位置自引用拦截（`src/Kind/Infer.hs:1553-1577`）**：数据类型或效应在箭头左侧负位置递归出现时（可编码无递归 Y 组合子），强制要求声明为 `div type` / `div effect`；
  3. **堆自指 Landin's Knot 拦截（`?hdiv : hdiv<h,a,e>`）**：从 `ref<h,a>` 读取的类型 `a` 若可能包含堆 `h` 自身，自动注入 `div`；
  4. **惰性构造器求值**：普通 `match` 解构 `lazy type` 时自动插入带 `div` 效应的 `lazy-force`。

### 2.4 局部可变状态双轨制与一等具名作用域处理器

- **`var x := init`（多发恢复自动回滚）vs `ref<h,a>`（跨恢复共享）**：
  - `var` **并非栈上原始变量**：解析器自动在外层包裹 Rank-2 `local-scope`，将 `var` 脱糖为 `local-var` 堆单元并在尾部挂接 `prompt-local-var`（`lib/std/core/hnd.kk:469-479`）。正常返回时 `!yielding()` 零额外动作；一旦内部触发 `ctl` 捕获延续，立即快照当前值并在每次 `resume` 时自动回滚状态。右值强制脱糖为 `local-get`，配合 Rank-2 Skolem 逃逸检查（`src/Type/InferMonad.hs:509-525`）禁止局部可变引用逃逸。
  - 一等引用 `ref<h,a>` 带 `st<h>` 效应；若堆变量 `h` 未出现在函数参数与返回类型中，编译器 `isolate` 自动消去 `st<h>`，允许纯函数内部安全使用局部可变引用（`src/Type/InferMonad.hs:217-343`）。
- **具名作用域效应处理器（Named & Scoped Handlers）**：如 `samples/handlers/named/file-scoped.kk` 中的 `named scoped effect file<s::S>`，将动态资源实例直接建模为一等证据值 `f : ev<file<s>>`（`marker < 0`，不进入全局证据向量），兼顾面向对象句柄直观性与 Rank-2 静态防逃逸保证。

---

## 3. 编译管线与广义证据传递（纯标准 C 实现代数效应）

### 3.1 端到端编译架构

```mermaid
flowchart TD
    SRC[".kk / .kk.md 源码"] --> LEX["Syntax/Lexer.x + Layout.hs (110L 词法缩进布局)"]
    LEX --> PARSE["Syntax/Parse.hs + FixityResolve.hs (UFCS / with / var 脱糖)"]
    PARSE --> KIND["Kind/Infer.hs (Kind 推导 / ADT 访问器与 lazy 间接构造器合成)"]
    KIND --> TYPE["Type/Infer.hs + Divergent.hs (行多态合一 / 重载与隐式参数消解 / div 推导)"]
    TYPE --> FBIP["Core/UnReturn + Borrowed + CheckFBIP.hs (fip/fbip 线性配额静态校验)"]
    FBIP --> OPT1["Core/Unroll + Inline + Specialize + Simplify (高阶特化与闭合效应常量折叠)"]
    OPT1 --> CTAIL["Core/CTail.hs (尾递归模构造器 TRMC / cctx 变换)"]
    CTAIL --> MON["Core/Monadic.hs + OpenResolve.hs + MonadicLift.hs (选择性单子化与快慢双路径拆分)"]
    MON --> KKI[".kki 模块接口输出 (含内联体与 borrow '^_' 签名)"]
    MON --> LOWER["Compile/Optimize.hs: coreLowerUnsafe"]
    LOWER --> JS["Backend/JavaScript (.mjs)"]
    LOWER --> CS["Backend/CSharp (.cs)"]
    LOWER --> CBOX["Backend/C/Box.hs (多态装箱/拆箱插入)"]
    CBOX --> PARC["Backend/C/Parc.hs (逆向精确末次使用 RC + Drop Specialization)"]
    PARC --> REUSE["ParcReuse.hs + ParcReuseSpec.hs (同尺寸块复用 + 字段级特化写)"]
    REUSE --> EMITC["Backend/C/FromCore.hs (.c/.h 发射) + kklib + mimalloc 链接"]
```

### 3.2 为什么 90%+ 的效应操作能原地当作普通 C 函数指针直调？

Koka 在语法和编译层将效应处理器子句显式划分为 5 档（`src/Type/Infer.hs:846-866`、`lib/std/core/hnd.kk:549-784`）：

| 子句声明 | 恢复语义 | 运行期执行机制 | 栈/延续开销 |
| :--- | :--- | :--- | :--- |
| `val op = e` / `fun op(x) ...` | **尾恢复（Tail-resumptive）**：计算结果后必定原处继续执行一次 | 证据 `Ev` 内携带 handler 定义点外层证据向量快照 `ev.hevv`；调用点直接按固定偏移取 `ev.hnd` 闭包函数指针**在当前 C 栈顶原地直调**（子句无外层效应时化简为 `clause-tail-noopN`，连 `ctx->evv` 都不切） | **0 退栈、0 闭包分配**（等同 C++ 虚函数调用） |
| `final ctl op(x) ...` | **永不恢复**（如 `exn` 异常 `throw-exn`） | 置 `_ctx->yielding = KK_YIELD_FINAL`，沿途直接丢弃续体并先行触发 `finally` 块 | $O(D)$ 正常 C `return` 退栈，**0 延续闭包分配** |
| `ctl op(x) ...` | **一般控制效应**（隐式绑定 `resume`，可调 0/1/多次） | 置 `KK_YIELD_NORMAL` 逐帧退栈组装延续闭包链，受 `protect` 守护（未恢复返回时自动补跑 `Finalize` 清理 `finally`） | 仅触发时按深度 $O(D)$ 分配小型 `mlift` 闭包；**0 机器栈拷贝支持多发恢复** |
| `raw ctl op(x) ...` | **原始控制效应**（绑定 `rcontext`） | 无 `protect` 作用域锁，可将 `rcontext` 存入事件循环队列跨作用域异步 `.resume()` / `.finalize()`（支撑 `std/async`） | 同上 |

**证据向量（`_ctx->evv`）的 $O(1)$ 索引消解**：
- 运行期 `_ctx->evv` 对 0 个 handler 用静态单例、**1 个 handler 直接用 `Ev` 对象指针本身（免除向量外壳分配）**、$\ge 2$ 个 handler 用字典序有序数组（`lib/std/core/inline/hnd.h:64-114`）。
- 编译期只要函数效应行闭合（包括经 `src/Core/Specialize.hs` 跨模块内联特化后的 `map`/`fold`），`src/Core/Simplify.hs:466-469` 利用类型行排序与运行期字典序的严格同构，直接将 `@evv-index` **静态常量折叠为字面量整数偏移 `0, 1, 2...`**。此外声明为 `linear effect`（`handled1`）的效应静态禁绝 `ctl`，使调用链完全豁免单子化变换。

### 3.3 非尾恢复 `ctl` 的纯标准 C 编译与性能账本

为在不引入全程序 CPS 变换、也不依赖平台汇编有栈协程的前提下编译 `ctl`：

1. **快慢双路径拆分（`src/Core/Monadic.hs` + `src/Core/MonadicLift.hs:92-111`）**：
   仅对可能触发非线性 `ctl` 的调用点改写为 `yield-bind2(f(args), mlift_closure, \x -> fast_inline_body)`。二次内联后生成的 C 代码为：
   ```c
   kk_box_t x = f(args, _ctx);
   if (kk_yielding(_ctx)) { // kk_unlikely(_ctx->yielding != 0)，位于 _ctx 首字节偏移 0
     return kk_yield_extend(alloc_mlift_closure(live_locals..., _ctx), _ctx);
   }
   // 快路径：后续代码直接原地内联为顺序 C 语句，局部变量保留在寄存器/C 栈帧中，0 堆分配！
   ```
   慢路径函数 `mlift` 内部不再递归拆分双路径，从而将单子化函数的代码膨胀严格限制在 **线性 $\sim 2\times$**（避免 $O(2^n)$ 爆炸）。
2. **退栈占位与 Perceus 驱动的零栈拷贝多发恢复（`lib/std/core/inline/hnd.c:259-429`）**：
   - `kk_yield_to` 返回线程局部万能占位单例 `kk_box_any(_ctx)`（所有解箱宏遇到它均安全产出哑值，使任意返回类型的 C 函数都能合法 `return`）。前 8 层续体直接压入定长内联数组 `_ctx->yield.conts[8]`，抵达目标 `marker` 的 `prompt` 帧后打包为 `kcompose` 一等延续闭包。
   - **单发 vs 多发自动分流**：单发调用 `resume(v)` 时，`kcompose` 检测到自身 `is_unique`（`rc == 0`），直接原地消费执行各段闭包并释放；多发调用（如 `resume(True) ++ resume(False)`）时，Perceus 已在首次调用前自动插入 `dup(resume)`，`kcompose` 走非唯一分支对各段闭包做浅层 `kk_function_dup`（不可变数据共享，`var` 变量由链内 `prompt-local-var` 回滚），**无需拷贝一字节 C 调用栈即实现多发恢复**。
3. **固有代价**：① 未消除多态效应的调用后每次都有 `if (kk_yielding(_ctx))` 检查，且慢路径捕获迫使跨调用局部变量保持可装箱状态、增加寄存器溢出压力；② 单子化函数 C 代码体积翻倍；③ 真正触发 `ctl` 退栈/恢复时开销与栈深成正比 $O(D)$。

---

## 4. Perceus 精确引用计数、FBIP 原地编程与 `kklib` 运行时

### 4.1 借用约定史实澄清与 Perceus（`Parc.hs`）五大机制

> [!IMPORTANT]
> **源码核查澄清（论文 vs 现行主线）**：Perceus 早期论文中的自动借用推导模块 `ParcInfer.hs` 已于提交 `5955331a6a`（2021-06-15）**从主线移除**，原因是将 `ParcReuse` 移至 `Parc` 之后运行会使借用推导与复用分析产生循环依赖，且跨模块独立编译下不可预测。现行 Koka（`src/Core/Borrowed.hs`）采用**参数默认 `Own` + 显式前缀 `^` 标注 `Borrow`（外加编译器自动合成访问器与高阶特化顺移）**，借用签名通过 `.kki` 接口中的 `borrow "^_"` 跨模块持久化。当带 `^` 参数的函数作一等闭包值传递时，编译器自动 Eta 包装为全 `Own` 闭包。

`src/Backend/C/Parc.hs` 在装箱后的 Core IR 上执行**求值逆序数据流分析**：

1. **逆向精确末次使用（Garbage-Free Precise Last-Use）**：逆序首次遇到 `Own` 变量即为该路径上的末次使用（`live == False`），直接零开销移交所有权（Move，0 `dup` / 0 `drop`）；更早的使用见到 `live == True` 自动前置 `dup`；定义后未使用的变量在作用域开头即刻 `drop`。释放永远发生在尾调用**之前**，绝不阻碍尾递归优化（TCO）。
2. **两遍路径敏感分支对齐**：某分支不使用的外部存活变量在刚踏入该分支入口时立即 `drop`，绝不拖延到词法块末尾。
3. **`dup`/`drop` 同名与穿透包装融合**：自动抵消同一变量或单字段值类型包装（`ValueOneScan`，如 `maybe<a>`）父子别名间的成对 `dup` 与 `drop`。
4. **Drop Specialization（内联析构特化，`src/Backend/C/Parc.hs:331-410`）**：解构拥有的堆构造器 `y` 时展开 `is_unique(y)` 快路径——当 `rc == 0` 时，当前分支用到的子字段与 `y` 持有的所有权直接对消（**0 次子字段 RC 读写**），未用到的子字段递归释放，外壳 `y` 直接浅释放或交给复用器。
5. **借用实参生命周期护航**：若把 `Own` 变量的末次使用传给 `^` 借用形参，调用前不 `dup`，而是自动将调用结果绑定到临时变量并在调用返回后紧跟 `drop`。

### 4.2 原地函数式编程三剑客：字段级复用、`cctx`（TRMC）与首阶惰性

1. **字节级同尺寸块复用与字段级写入特化（`src/Backend/C/ParcReuse.hs`、`src/Backend/C/ParcReuseSpec.hs`）**：
   - 按精确分配字节尺寸将解构释放点配对为 `kk_reuse_t ru` 令牌传给下游构造器（未消费分支入口自动补 `kk_reuse_drop`）。
   - **Field-level Reuse Specialization**：当复用块原模式与新构造器匹配收益达标（省下 $\ge 1/4$ 写操作）且构造器 Tag 相同时（如红黑树递归插入 `Node(color, l, k, v, insert(r, ...))`），`ru != NULL` 快路径**连 8 字节 `kk_header_t` 都不重写，仅执行单条 `con->right = new_right;` 指针写入**。
2. **一等构造器上下文 `cctx<a,b>` / `ctx<a>`（`src/Core/CTail.hs`、`src/Core/AnalysisCCtx.hs`、`lib/std/core/inline/types-cctx.h`）**：
   - 将尾递归模构造器（TRMC）推广为一等 16B 双字值类型 `{ res: kk_box_t, holeptr: kk_field_addr_t }`，其中 **`holeptr` 直接指向构造器内部孔洞字段裸地址 `&con->field` 并把最低位置 `1` 伪装成标量值**（豁免 RC 扫描），同时沿途脊柱节点在块头第 2 字节 `_field_idx` 记录通往孔洞的字段序号 `1 + idx`。
   - 唯一引用下拼接与填洞仅需 **$O(1)$ 单条内存写 `*holeptr = child`**（静态仿射效应下连 `is_unique` 检查都彻底省去）；若遇持久化共享或多发恢复（`rc != 0`），`kk_cctx_copy`（`kklib/src/refcount.c:821-853`）沿 `_field_idx` 执行 $O(\text{脊柱深度})$ 局部复制，旁支子树仅浅 `dup` 零拷贝共享。
3. **`fip(n)` / `fbip(n)` 编译期线性配额检查器（`src/Core/CheckFBIP.hs`）**：
   - `fip` 静态强制：**0 释放（`mayDealloc = False`）、0 非尾递归（含 TMC）、0 隐式 `dup`、0 闭包分配、所有解构块按字节尺寸以概率 `1%1` 被构造器 100% 配对消费**，且仅允许 `total`/`div`/`exn` 效应；`fbip` 放宽允许释放未配对节点与非尾递归，但同样严禁隐式 `dup`、闭包与循环内未配对分配。
4. **首阶惰性构造器 `lazy type`（ICFP'25，`src/Kind/Infer.hs:318-471`、`kklib/include/kklib/lazy.h`、`kklib/src/lazy.c`）**：
   - 去函数化惰性构造器按 `strictCons < @Indirect < lazyCons` 分区排布 Tag，单次整数比较 `tag < indirect_tag` 即可判定 WHNF。
   - **三级求值与保 RC 原地记忆化**：唯一引用（`rc == 0`）无锁直算复用；单线程共享（`rc > 0`）用非原子字节写 `_field_idx = 0xFF` 判黑洞重入；跨线程共享（`rc < 0`）对整个 8B `kk_header_t` 做 **64-bit 原子 CAS** 加锁等待。求值出同类型更小/等大严格构造器时，**原封不动保留 `header.refcount` 原地覆写 Tag 与字段**；尺寸不足或返回单例时原地改写为 `@Indirect(res)` 并在后续读取时执行 `kk_indirect_compress_all` 两遍路径压缩。

### 4.3 `kklib` C 运行时的四大底层工程绝技

1. **全平台恒定 8 字节对象头 `kk_header_t` 与扫描字段置顶重排（`kklib/include/kklib.h:136-162`、`src/Kind/Repr.hs:181-240`）**：
   - 布局为 `{ uint8_t scan_fsize; uint8_t _field_idx; uint16_t tag; _Atomic(int32_t) refcount; }`（共 8B）。`refcount` 置于高 32 位，使小端架构新块初始化（`rc = 0`）仅需单条 32 位立即数零扩展为 64 位的写指令；所有需 RC 扫描的 `kk_box_t` 字段被编译器重排紧挨块头，运行时无需查类型表即可按 `scan_fsize` 线性扫描。
2. **有符号 32 位 `refcount` 五区间编码——单条 `if (rc <= 0)` 统揽所有慢路径（`kklib/include/kklib.h:733-805`、`kklib/src/refcount.c:140-L215`）**：
   - `0` = **单线程唯一引用**；`1 .. INT32_MAX` = **单线程共享**（`N+1` 个持有者，纯非原子普通整数加减）；`-1 .. -0x5FFFFFFF` = **跨线程共享**（按位取反 `~rc` 编码为 `-K`，向下递减 `atomic_dec` 为 `dup`、向上递增 `atomic_inc` 为 `drop`）；`-0x60000000 .. -0x7FFFFFFF` = 半粘滞/全粘滞溢出缓冲带；`INT32_MIN` = **编译期静态不朽常量**（0 原子操作）。
   - 由此，热路径 `kk_block_drop` 内联代码仅需**单次有符号比较 `if (rc <= 0) kk_block_check_drop(b, rc, ctx); else b->rc = rc - 1;`**，一举将“唯一引用释放”、“跨线程原子递减”与“静态常量免释放”全部赶入同一条 `noinline cold` 分支。跨线程派发时通过“深度 $\le 100$ C 栈递归 + 超深窃取 `rc` 低 8 位作游标的指针反转”按需递归将可达子图翻转为 `~rc`。
3. **无栈指针反转释放 `kk_block_drop_free_recx`（`kklib/src/refcount.c:43-95, 370-454`）**：
   - `scan_fsize <= 1` 及标量单链表 `Cons(scalar, tail)` 走纯寄存器 `goto tailcall` 紧循环；多分支树遇最后一个字段先 `free(b)` 再尾跳下降（右倾深树零反转），遇中间多分支子节点则将 `parent` 临时塞入已扫完的 `b->fields[0]`、游标 `i` 塞入 `b->header._field_idx` 原地反转指针，无需任何堆上辅助队列即在严格 $O(1)$ C 栈空间内析构任意深图。
4. **Pointer Tagging、免拆箱算术与 `mimalloc` 五层共生（`kklib/src/box.c`、`kklib/include/kklib/integer.h`、`kklib/src/init.c`）**：
   - 堆指针最低位恒 `0`（装拆箱 0 指令）；标量与无参构造器最低位 `1`；默认任意精度 `int` 小整数采用 `4n + 1`（低 2 位 `01`）编码，直接带 Tag 相加做溢出与指针双检（62-bit `OVF` 或单比较 `SOFA`）；64 位 `double` 旋转阶码将 $[2^{-510}, 2^{512})$ 内 99%+ 浮点数压入 63-bit Tag 值免堆分配。
   - 深度绑定 `mimalloc`：① 强制 `MI_MAX_ALIGN_SIZE = 8`（使 24B `Cons` 节点不被 libc 16B 对齐圆整到 32B，省 25%~33% 内存）；② `_ctx->heap` 寄存器直传绕过 TLS；③ `mi_free_small_nonnull` 极速释放；④ 借 `mi_usable_size` 省去块头字节长度字段；⑤ 借 `mi_reserve_os_memory_ex` 预留连续虚拟地址池实现 **`--target=c64c` 64 位下的 32 位压缩指针**（`Cons` 进一步缩至 16B）及 CHERI 128 位指针压缩。

---

## 5. 客观局限与工程短板审计（源码实证）

在惊叹于 Koka 在 ADT 与控制流抽象上的精妙之余，深入源码也能清晰看到其架构取舍带来的**五大硬伤**：

1. **命令式数组与可变容器性能严重滞后**：
   - `lib/std/data/array.kk` 全文仅 13 行 `/* Mutable arrays: Todo. */`；主力数组 `vector<a>` 元素统一装箱为 `kk_box_t`，无单态化紧凑内存布局（自定义结构体数组仍需逐元素堆装箱）。
   - 局部可变数组下标更新 `v[i] := x` 对应 `kk_ref_vector_assign_borrow`（`kklib/src/vector.c:53-74`）：需穿透 `kk_ref_s -> kk_vector_t` 两层堆间接寻址，且每次写入均在运行期检查 `kk_datatype_is_unique(v)`——**只要外部多留了一个未死引用（如快照读取），单次下标赋值立即在运行期静默退化为 $O(n)$ 全数组拷贝 `kk_vector_copy`**；若该 `ref` 跨线程共享，更直接触发 `kk_unsupported_external` 报错终止。作者也在 `readme.md:250-253` 坦承无法高效写出原地 B-Tree 与命令式数组算法。
2. **切片（`sslice` / `bslice`）持有宿主强引用，非零开销借用视图**：
   - `lib/std/core/sslice.kk:36` 定义为 `value struct sslice(str : string, start : int, len : int)`（64 位下占 24B），内部持有原字符串的强引用计数句柄：既带来每次复制非借用切片时的 RC 开销，又存在“保留一个小切片导致整块大字符串无法释放”的滞留隐患。
3. **`ref<h,a>` 引用环无任何回收兜底**：
   - 尽管 `?hdiv` 保住了类型系统的终止性逻辑自洽，但核查 `kklib/src/` 全部源码确认其**没有任何环检测器或后备追踪式 GC**。一旦通过可变 `ref` 构造双向结构或自指闭包环且未手动断环，引用计数停留在正值，必然产生永久内存泄漏。
4. **多核并行尚处粗糙实验态，缺乏静态并发安全边界**：
   - `lib/std/os/task.kk:10-15` 标注 *"very experimental and may not work as intended"*，`lvar` 甚至标注 *"currently unsafe in the pure effect"*；语言无 `Send`/`Sync` 类型约束（仅靠限制 `task` 闭包为 `total` 间接规避共享 `ref`，一旦混入 `unsafe-total` 或外部句柄即裸奔）；基于 libuv 的单线程事件循环 `std/async` 刚在 v3.2.9 起步。
5. **装箱多态（Boxed Polymorphism）与单子化双路径的系统级税负**：
   - Koka 采用统一装箱多态编译而非 Rust/C++/Jenny 式的全单态化：虽然 63-bit Tagging 挽救了小整数与常见 `float64`，但大于 1 个机器字的 `value struct` 传给多态容器或高阶函数时仍由 `src/Backend/C/Box.hs` 自动堆分配 `Box` 包装与拆箱；未特化的效应多态高阶调用则须持续支付 `if (kk_yielding(_ctx))` 与 ~2x C 代码体积税。

---

## 6. 与 Spinning Jenny（`Jenny`）的深度路线对照与工程启示

### 6.1 核心架构逐维对照

| 设计维度 | Koka（`v3.2.9` / `3.3.0-dev`） | Spinning Jenny（`v0.2` 现行规范 + `libjenny_rt v1`） | 路线取舍评析 |
| :--- | :--- | :--- | :--- |
| **核心范式与生态位** | 纯函数式内核 + 代数效应控制流（ADT 变换极强，命令式数组/内存布局弱） | 面向 AI 编码的通用/系统工程语言（保留命令式直觉、单态化紧凑布局与分层静态安全） | 生态位截然不同：Jenny 面向确定性工程与系统级控制，不宜走纯函数式装箱路线 |
| **参数所有权与借用默认** | **默认 `Own`（RC 消费）**，显式前缀 `^` 标借用（自动借用推导因与 Reuse 循环依赖已移除） | **默认只读借用**，`mut` / `own` 显式三态（调用点 `own` 显式）+ CoreIR `FlowImpl` 不动点溯源 | Koka 移除 `ParcInfer` 的史实从反面印证了 Jenny **在签名层显式固定借用/消费三态契约**的正确性 |
| **切片与视图模型** | 24B 值结构体持有宿主强引用（有 RC 开销与宿主滞留风险） | `IsView` 零开销静态借用视图（`str` / `[]T` / `mut []T`，16B）+ 五条静态封锁公理 | Jenny 在切片零成本与防悬垂/防宿主滞留上全面占优 |
| **动态与图结构内存管理** | 单一 Perceus RC + `fip` 原地复用（`ref` 成环直接泄漏，无 Arena/Handle） | **五存储域按职责分层**：栈/视图、`arena`（批量无析构）、`handle`+`rcheck`、`heap`（独占）、`gc`（统一 RC + 影子帧精确追踪清扫成环） | Jenny 用显式存储域彻底解决了 Koka 在可变图结构、引用环与数组原地修改上的短板 |
| **错误与 Effect 系统** | 统一为行多态代数效应（`exn` 是 `final ctl`，支持多发恢复 `ctl`，引发单子化双路径） | **正交拆分**：错误走 `T ! E` 16B 同构值返回 + `?` 早退；能力审计走 6 标签编译期自动推导 + 模块边界授予（[`R04`](../design/specs/reference/04_errors_and_effects.md)） | Jenny 剥离控制流捕获与权限审计，实现了 **0 单子化代码翻倍、0 `yielding` 分支税、100% 保留原生 C 栈帧与可变借用** |
| **多态与 Trait 机制** | 无 Trait/Typeclass，靠局部限定名静态重载 + `?name` 隐式参数 + 统一 `kk_box_t` 装箱 | 显式 Trait + 不相交特化（`E0317`）+ 泛型单态化 / 6 槽 `jn_vtable_hdr_t` `dyn` | Koka 的 `?name` 灵活但对 AI 编码易产生作用域隐式解析心智负担；Jenny 的显式 Trait 更可预测 |
| **契约与文学化源码** | 单文件 `.kk` 或 `.kk.md` 文学化源码 + `.kki` 编译器生成接口；支持 `wrong/...` 负向示例 | **`.jni` 文学化蓝图（人工/共创契约与测试）与 `.jn` 实现物理分离** + `.jnsum` 跨模块摘要 | Jenny 的 `.jni`/`.jn` 分离天然支持 `frozen_jni` Agent 盲写实现与防篡改验收 |

### 6.2 面向 Jenny 后续演进的 5 项高价值可借鉴清单（已成案为 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)）

在不触动 Jenny 现行冻结公理（**绝不引入多发恢复代数效应 `ctl`、绝不改为装箱多态、绝不破坏 `R08` 确定性 LIFO 析构与 `R13` BFS `destroy_queue` K7 异常续点语义**）的前提下，Koka 的底层编译器与 `kklib` C 运行时有 5 项工程精髓可直接反哺 Jenny `v0.3`～`v0.4` 演进，已系统整理为候选提案 **[`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)**：

1. **`libjenny_rt` `RT-02`（协同 `P-02` FFI 与 `v0.4` `C01` 并发）的 `jn_str_hdr_t` 双模态线程局部-共享引用计数**：在 `JENNY_RT_SINGLE_THREADED == 0` 下，新分配 `String` 默认走线程局部非原子快路径，仅在 L0 静态可识别的 `Send` 跨线程发布与外部 C FFI 逃逸边界执行 $O(1)$ 置位升级为原子共享态，彻底免除 95%+ 局部 `String` 的总线原子指令税。
2. **C99 降级层对无析构副作用 `String` 隐式共享拷贝的逆向末次使用 Move 化与 `rc == 1` 原地扩容（Perceus Elision & COW Reuse）**：消除局部 `String` 在结构体构造、隐式拷贝赋值等末次使用处的冗余 `retain + 块末 release` 对，并在 `rc == 1` 时为 `String.push_str` / `push_char`（及 `P-06` `StringBuf` 双向转换）解锁 `__jn_realloc` 原地追加快路径。
3. **`RT-08` `jn_gc_hdr_t` 静态布局元数据下沉 `jn_gc_type_desc_t`（Release 对象头 `40B → 24B`）**：借鉴 `kklib`“对象头不重复存静态类型尺寸”原则，将 `payload_offset`、`total_alloc_size`、`total_alloc_align` 下沉至只读类型描述符表，在 100% 保持侵入式 `queue_next` BFS `destroy_queue` 与 `E50` 黄金事件流不变的前提下将 64 位 Release `gc` 对象头缩减 40%。
4. **C99 编译驱动（`driver.ts`）的内容不变免覆写与 `.jenny-cache/obj/` 按 TU 哈希原子缓存 + 并行编译**：消除多模块（尤其是 `v0.3` 19 模块标准库）每次重复覆写 `.c`/`.h` 与串行全量重编 `.o` 的构建瓶颈。
5. **协同 `P-41` `@verify` / `spec fn` 的零 SMT 字典序结构/数值递减自动推导器**：借鉴 `Divergent.hs` 的轻量关系矩阵与列排列枚举，为绝大多数常规结构/整数递归自动合成默认 `decreases` 停机度量。
