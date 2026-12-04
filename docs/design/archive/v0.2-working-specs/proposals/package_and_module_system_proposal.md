# 白盒包管理、模块映射与三平面产物体系重构提案（Package, Module Mapping & Three-Plane Artifact Proposal）

> **待定增补（2026-11-11）**：§5 收录尚未拍板的后续增补（§5.1 `[workspace]` 项目根锚点）。**§5 不属于 `v1.3` 已合入范围，不是现行规则**，编译器与规范都不按它实现。
> **状态（2026-11-10 核对）**：**已拍板并合入**（`v1.3`；S1.4b-1～S1.4b-4 回填 surface/02、core/03、core/04、next/08）。公共 Registry、SemVer 解析器与构建工具链（§2.5 远端部分、§2.6、§2.7）不在阶段 2。下一行是此前的状态记录。
> **状态**：**已拍板（经两轮独立评审修订终稿）**（v1.3，2026-10-31）
> **优先级**：**P0（阶段 1 `S1.4b` 规范缺口门禁核心议题 `T-2` & `T-3`）**
> **建议实施阶段**：**阶段 1 `S1.4b-2`（包与模块核心 §2.1–§2.3 及 §2.5 本地 `pkg_id`）/ `S1.4b-4`（跨包能力双门禁与 `[ffi]` 强制登记 §2.4）回填 [`surface/02`](../specs/surface/02_modules_and_blueprint.md)；公共 Registry、SemVer 多版本解析器/`Tapestry.lock` 生成器（§2.5 远端部分、§2.6）及 CMake/`jndylib` 构建工具链（§2.7）作为工具链规范回填 `surface/02 §4.4–§4.5` 并在阶段 4 落地**
> **关联规范卷**：[`../surface/02_modules_and_blueprint.md`](../specs/surface/02_modules_and_blueprint.md)（主改卷）、[`../core/03_views_and_origin.md`](../specs/core/03_views_and_origin.md) §3.6–§3.7、[`../core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md) §5.1–§5.2、[`../next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §1.4、[`../next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)
> **覆盖缺口台账**：`G-14`、`G-20`、`G-21`、`G-25`、`G-26`、`G-27`、`G-28` 及 `S1.4` 验收 `M6`

---

## 1. 背景与痛点剖析

在 `S1.4`（模块图、可见性与效果推导）实施与三轮验收中，现行 [`surface/02_modules_and_blueprint.md`](../specs/surface/02_modules_and_blueprint.md) 暴露出多处结构性摩擦：

1. **物理目录树与逻辑模块树的概念缠绕（`G-21`、`G-25`、`M6`）**：
   * 原设计初衷是将“逻辑模块路径（`module a.b`）”与“磁盘目录结构”解耦，但现行实现混用了 `Tapestry.toml`、`pkg.jni`、`mod.jni` 三种标志来猜测包边界，并递归盲扫整个目录树（`treeIndex`）；
   * 导致：① 包内子文件夹放一个 `mod.jni` 就被误判为外部独立包；② 从子目录文件运行 `jenny check sub/x.jn` 时找不到外层包根（`M6`）；③ 单文件无清单测试时把临时目录下无关子目录的错误全部吸进当前包（`G-25`）。
2. **`pkg.jni` 与 `mod.jni` 双门面冗余，以及可见性职责重叠**：
   * 既规定了 `pub` / `pkg` / 私有三级可见性，又规定必须通过 `pkg.jni` 写 `pub import` 才能对包外公开，导致模块内写 `pub` 实际退化成了 `pkg`。
3. **非根包禁写 `[package]` 导致库包无法独立检查（`G-26`）与 FFI 权限黑盒（`G-14`、`G-20`）**：
   * 规定非根包写 `[package]` 报 `E0514`，导致任何使用了 `IO`/`Net` 的库包在单独执行 `jenny check` 时因缺省空集 `{}` 必败；
   * 链接原生 C 库（`import c`）时，用 `mask [Unsafe]` 消解后丢失了 C 库实际触及的系统权限（如 `Net` / `FileSystem`）。
4. **模块“第三平面（编译产物派生元数据 `FlowImpl` / `EffectSummary`）”在包规范中缺失（`G-27`）**：
   * `core/03 §3.6` 定义了跨模块视图流摘要 `FlowImpl`，但 `surface/02` 未定义编译产物元数据平面，且编译器 `S1.4` 跨模块调用尚未打通 `FlowImpl` 与 `FlowContract`。

---

## 2. 核心架构法则：以 `Tapestry.toml` 为单一真值源的“包-模块-三平面”体系

### 2.1 法则一：`Tapestry.toml` 是包的唯一物理边界与模块索引中枢

1. **包的唯一物理根标志 = `Tapestry.toml`**：
   * 废除靠 `pkg.jni` / `mod.jni` 猜测包边界的规则。一个有清单的 Jenny 包，严格由其根目录下的 **`Tapestry.toml`** 唯一界定；
   * **向上查找包根**：当对任意文件 `F` 执行 `jenny check` / `jenny run` 时，编译器从 `dirname(F)` 向父目录逐级上溯，找到第一个含 `Tapestry.toml` 的目录即为当前包根目录 `pkgRoot`；
   * **无清单单文件模式（关闭 `G-25`）**：若上溯至工作区或文件系统根均未找到 `Tapestry.toml`，则进入**无清单轻量模式**——仅以入口文件 `F` 为根，按 `F` 中使用标准 `import <mod>` 语法（不改变 `next/00` 文法）显式引用的模块名加载同目录下的配对 `<mod>.jni` + `<mod>.jn`，**严禁递归扫描子目录**。
2. **`Tapestry.toml` 的 `[modules]` 表统一管理“逻辑模块 $\leftrightarrow$ 物理 `.jni` 路径 + 模块级可见性”**：
   * 编译器不再递归盲扫磁盘目录树，而是直接由 `Tapestry.toml` 的 **`[modules]`** 表索引到每个模块的 `.jni` 蓝图文件（并自动配对同目录同名的 `.jn` 实现文件）；
   * **模块定义文件统一约定为 `mod.jni`（配对 `mod.jn`）**：淘汰 `pkg.jni` 特殊文件名。当 `[modules]` 中填写的路径指向一个目录（如 `path = "client"`）时，按约定自动索引到该目录下的 **`client/mod.jni`**（及 `client/mod.jn`）；当指向具体文件（如 `path = "router.jni"`）时，直接索引该文件（及 `router.jn`）；
   * **零配置默认约定与默认可见性（修复 `R2-M4`）**：若单模块包省略了 `[modules]` 表（或未在 `[modules]` 中显式列出根模块），编译器默认将 `[package].name` 的短名 `<short_name>` 映射到包根目录下的 **`mod.jni`**（及 `mod.jn`），**包根模块默认可见性为 `vis = "pub"`**；而在 `[modules]` 表中声明的**子模块**（`<short_name>.<sub>`）若省略 `vis` 字段，按最小暴露原则**默认可见性为 `vis = "pkg"`**（包内私有，对外公开子模块必须显式写 `vis = "pub"`）。

### 2.2 法则二：清晰正交的“两级可见性模型”（模块级配置 + 成员级关键字）

将可见性控制解耦为上下两层，彻底消除 `pkg.jni` 白名单与 `pub`/`pkg` 关键字的冲突：

| 层级 | 控制位置 | 取值 | 语义规则与诊断码 |
| :--- | :--- | :---: | :--- |
| **第 1 层：模块级可见性**<br>*(Module Visibility)* | `Tapestry.toml` 的 `[modules]` 表 | **`vis = "pub"`**<br>*(根模块默认)* | **公开模块**：允许本包模块及任何依赖本包的外部包通过 `import <pkg>.<mod>` 导入。 |
| | | **`vis = "pkg"`**<br>*(子模块默认)* | **包内模块**：仅允许同一 `Tapestry.toml` 包内的模块导入；**外部包一旦尝试 `import` 该模块，直接报 `E0504_UNEXPORTED_MODULE`**。 |
| **第 2 层：模块内成员可见性**<br>*(Member Visibility)* | `.jni` 与 `.jn` 源码声明头 | **`pub`** | 声明在 `.jni` 中：若所在模块为 `vis = "pub"`，则对包内外均可见；若所在模块为 `vis = "pkg"`，则随模块限制仅在包内可见。 |
| | | **`pkg`** | 声明在 `.jni` 中：即使所在模块本身是 `vis = "pub"`，该特定成员也**仅供本包内部其他模块访问**；外部包导入该成员报 `E0504`。 |
| | | **无修饰符** | 仅写在 `.jn` 中（严禁出现在 `.jni`）：**当前模块私有**，其他任何模块导入均报 `E0504`。 |

* **`pub import` 的纯粹定位（路径聚合与符号重导出）**：
  * 在 `vis = "pub"` 的根模块 `mod.jni` 中编写 `pub import <pkg>.<sub_mod>.{TypeA, fn_b}`，可将子模块（无论该子模块自身是 `vis = "pub"` 还是 `vis = "pkg"`）中的 `pub` 符号重导出到根模块命名空间下；
  * 当重导出一个类型 `TypeA` 时，该类型的所有 `pub` 固有方法（`impl TypeA`）、关联函数及本包为其实现的公开 `Trait` 自动随 `TypeA` 对导入方可见。

### 2.3 法则三：模块的“三平面模型”与编译产物派生元数据（`G-27`）

每个 Jenny 模块在架构上由三个职责严格正交的平面组成：

```mermaid
flowchart LR
    subgraph P1 ["平面 1：文学化蓝图 (<mod>.jni)"]
        D1["jenny_decl：公开类型 / 签名 / 契约 (requires/ensures/invariant)"]
        D2["jenny_test：零信任验收断言与测试"]
    end
    subgraph P2 ["平面 2：幕后实现 (<mod>.jn)"]
        I1["公开函数体实现 + 模块内私有辅助函数/类型"]
    end
    subgraph P3 ["平面 3：编译产物派生元数据 (Artifact Metadata)"]
        M1["1. jni_abi_hash：jenny_decl 规范化指纹 (源自 .jni)"]
        M2["2. FlowSummary：每函数精确视图流边集 FlowImpl + K1-I0 验真位 (源自 .jni + .jn)"]
        M3["3. EffectSummary：能力标签集 + 域局部事实集 + rcheck 借用类型集 (源自 .jni + .jn)"]
        M4["4. GenericCtorFacts：泛型形参禁嵌套引用构造器派生约束 (源自 .jni + .jn)"]
    end
    P1 -->|"E0501 模块配对 / E0104 签名全等校验"| P2
    P1 & P2 -->|"jenny check / build 自动推导产出"| P3
```

* **模块配对与签名校验诊断码分工（闭合 `M3`）**：
  * **`E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`**：缺失配对的 `.jni` 或 `.jn` 文件、配对的 `.jni` 与 `.jn` 顶部 `module` 路径不一致、文件顶部 `module` 路径与 `Tapestry.toml` `[modules]` 逻辑全名不一致、或同包内逻辑模块名重复；
  * **`E0104_MISSING_FUNCTION_IMPLEMENTATION`**：`.jni` 中声明的 `pub`/`pkg` 函数、方法、结构体或枚举在 `.jn` 中缺失对应实现，或实现与蓝图在可见性、类型参数、形参模式（只读/`mut`/`own`）、形参类型、返回类型、字段/变体定义上不一致。
* **跨模块调用时的视图流（`FlowImpl` / `FlowContract`）传递规则**：
  1. 当模块 `A` 直接调用被导入模块 `B` 的函数 `f` 时，若 `B` 的 `.jn` 实现或编译产物 `FlowSummary` 可用，检查器精确应用 **`FlowImpl(f)`**（避免对未流入返回值的临时实参误报 `E0207`）；
  2. 若 `B` 仅有 `.jni` 蓝图（无 `.jn` 实现或产物），检查器自动按 `.jni` 签名应用保守契约 **`FlowContract(f)`**；
  3. 相邻构建对比同一函数的 `FlowImpl(f)`，若边集扩大（新增了来源令牌）则报 **`W0202_FLOW_IMPL_WIDENED`** 提示可能影响下游。

### 2.4 法则四：统一包能力上限、依赖边授权与原生 C 库强制显式登记（`G-14`、`G-20`、`G-26`）

1. **所有包均可声明 `[package] allow_effects`（`E0514` 锁定为 `E0514_INVALID_PACKAGE_MANIFEST`）**：
   * 无论是可执行根包还是依赖库包，其 `Tapestry.toml` 的 `[package] allow_effects = [...]`（缺省 `[]`）统一表示**本包自身及传递调用的能力上限**；
   * 单独对库包运行 `jenny check` 时按其 `[package] allow_effects` 核对；跨包检查 `impl Trait` 效果上限（`E0506`）时直接读取 Trait 所属包的 `[package] allow_effects`。
2. **跨包调用双重门禁**：
   * 包 `P` 调用直接依赖包 `D` 的函数时，触及的能力标签既须落在 `P` 的 `[dependencies] D = { allow_effects = [...] }` 授予集内（门禁 1），又传递并入 `P` 的推导集并受 `P` 自身 `[package] allow_effects` 约束（门禁 2）。
   * 高阶函数回调闭包的能力标签在闭包构造点并入**调用方**，不污染被调纯算法库。
3. **原生 C 库与系统 API 的 `[ffi]` 强制显式登记与头文件核对（封闭 `B1` 与 `R2-B1` 逃逸通道）**：
   * **源码级核对（复用 `next/08` 既有码 `E0505_UNDECLARED_FFI_IMPORT`）**：源码中出现任何 `import c "<header>" as <alias>` 时，必须同时满足：① 当前包存在 `Tapestry.toml`（**无清单单文件模式下使用 `import c` 直接报 `E0505_UNDECLARED_FFI_IMPORT`**，因为无清单模式无 `[ffi]` 审计载体）；② `Tapestry.toml` 的 `[ffi]` 表中存在键 `<alias>`；③ 源码写的字符串 `"<header>"` 精确出现在 `[ffi].<alias>.headers` 列表中。违反任一条件（缺清单、缺 `<alias>` 或 `<header>` 不匹配）均直接报 **`E0505_UNDECLARED_FFI_IMPORT`**，**严禁对未登记或头文件不匹配的 `import c` 赋予默认空权限 `effects = []`**；
   * **清单级校验（`E0514_INVALID_PACKAGE_MANIFEST`）**：若 `Tapestry.toml` 的 `[ffi]` 表中存在重复别名、`headers` 为空数组、或声明了包内任何源码均未使用的冗余 `[ffi].<alias>` 条目或冗余 `headers` 项，直接报 **`E0514_INVALID_PACKAGE_MANIFEST`**；
   * 包进入公共库或 Code Review 时由 AI + 人工审计核准 `[ffi]` 中的 `effects`，且发布验真分别独立校验：① 从配对 `.jni + .jn` 源码重推的四项元数据与编译产物完全一致（不一致属构建工具链篡改拒绝）；② `rederivedEffects ⊆ package.allow_effects`（越界直接报既有码 **`E0204_EFFECT_GRANT_VIOLATION`**，真子集静默合法，修复 `M1` & `R2-M8`）；编译器直接将 `[ffi].<alias>.effects` 注入调用函数推导集，且不受 `mask [Unsafe]` 消解影响。

### 2.5 法则五：全局包命名空间（`@scope/name`）、本地路径包与三层包名冲突消解

当包发布到公共包管理器（Package Registry）或在大型依赖图中组合时，通过**“全局注册名带命名空间、`Tapestry.toml` 键名做本地映射、编译器按 `pkg_id` 隔离符号”**的三层解耦机制彻底解决包名冲突，且**无需修改 `.jni` / `.jn` 的任何语法**：

1. **第一层（防公共仓库撞名与抢注）：全局包 ID 采用 `@scope/name`，源码内保持纯标识符短名**：
   * 发布到公共仓库的包，其 `[package].name` 必须采用带组织/作者命名空间的 **`@<scope>/<short_name>`** 格式（如 `@acme/http`、`@alice/ring_buffer`；无前缀的 `std` 保留给官方标准库）；
   * **源码与组织前缀解耦**：在该包自身的 `.jni` / `.jn` 代码中，`module` 声明与包内模块导入**只使用斜杠后的 `<short_name>`**（如 `module http`、`import http.client`），绝不在 `.jni` / `.jn` 源码中出现 `@acme/`。包迁移组织或 Fork 时源码零改动。
2. **第二层（解同项目引入两个同名包）：`[dependencies]` 左侧键名即“本地导入别名（Local Alias）”**：
   * 在消费方的 `Tapestry.toml` 中，`[dependencies]` 表的**左侧键名（Key）**定义该依赖在当前包代码中的本地模块根名，右侧 `package = "@scope/name"` 指向公共仓库的全局包 ID（或 `path = "..."` 指向本地路径包）：
     * **无冲突常规写法**：`http = { package = "@acme/http", version = "0.2.0", allow_effects = ["Net"] }`（本地写 `import http.{...}`）；
     * **同名包消歧写法**：当同时依赖 `@acme/json` 与 `@simd/json`（或两个不同路径下短名都叫 `json` 的本地包）时，在 `[dependencies]` 中分别绑定为 `acme_json = { ... }` 与 `simd_json = { ... }`，代码内直接写 `import acme_json.{...}` 与 `import simd_json.{...}`。
3. **第三层（解传递依赖撞名、本地路径包碰撞与底层链接冲突，修复 `R2-M5`）：包级私有导入作用域 + 按来源区分的 `pkg_id` 符号重整**：
   * 每个包的 `import` 仅在**本包自身的 `Tapestry.toml` `[dependencies]` 键名空间**内解析（依赖包 `A` 用的 `http` 与依赖包 `B` 用的 `http` 互不串线）；
   * 编译器内部在计算类型唯一身份、检查 Trait 孤儿规则（`E0513`）及生成 C99 后端符号名（Name Mangling）时，均绑定**全局唯一指纹 `pkg_id`**：
     * **公共仓库包（Registry Package）**：`pkg_id = hash("registry", "@scope/name", version)`；
     * **本地路径依赖包（Path Package）**：`pkg_id = hash("path", canonical_pkg_root_path, name, version)`（纳入规范化包根物理路径，确保即使两个不同目录下的本地路径包短名同为 `json`、版本同为 `0.1.0`，仍派生出互不相同的 `pkg_id`，严防类型身份混淆与符号碰撞）。

### 2.6 法则六：版本管理、依赖解析与锁文件机制（可落地基线 vs 契约兼容演进目标，阶段 4 工具链落地）

> **吸取 v2.0 纸面推演教训**：v2.0 曾设想过“用 `.jni` 契约逻辑蕴涵自动判定多版本兼容并静默合并不同大版本”，但经纸面推演证实该设想存在三大不可逾越的实现缺口：① 一般算术/容器不变式的 SMT 蕴涵（$\text{requires}_{v2} \implies \text{requires}_{v1}$）静态不可完备判定；② `.jni` 签名相同不代表结构体私有字段物理布局（ABI）或内部状态机兼容，强行混用实例会导致内存损坏；③ 契约公式未覆盖的运行期行为（如排序稳定性、`FlowImpl` 边集扩大）无法靠公式等价保证替换安全。
> 因此，本提案严格区分**“现行规范的确定性工程基线”**与**“未来工具链想要达到的契约辅助目标”**，绝不在规范中主张无法落地的黑盒自动合并。

1. **可落地的版本管理工程基线（Normative Baseline）**：
   * **语义化版本（SemVer 2.0）与兼容版本约束交集归一（修复 `M6` & `§8.4 #6`）**：
     * 包版本遵循 `MAJOR.MINOR.PATCH`；`[dependencies]` 支持标准 SemVer 版本约束（如 `"1.2.0"` 默认代表兼容区间 `^1.2.0` 即 `>= 1.2.0, < 2.0.0`；`"0.2.0"` 默认代表 `^0.2.0` 即 `>= 0.2.0, < 0.3.0`；或显式写区间/精确版本 `"= 1.2.3"`）；
     * 在同一依赖图中，对于同一全局包 `@scope/name` 的多个版本约束请求，当且仅当**所有 SemVer 兼容版本约束的交集非空**（例如模块 `A` 请求 `^1.2.0`、模块 `B` 请求 `^1.4.0`，交集为 `[1.4.0, 2.0.0)`；而 `^0.2.0` 与 `^0.3.0` 交集为空，绝不合并）时，包管理器将其确定性解析并归一为满足该交集的**最高可用版本（Highest Available Compatible Version）**，并写入 `Tapestry.lock` 固化，全图共享同一份编译实例。
   * **跨无交集不兼容版本（如 `v1.x` 与 `v2.x`，或 `0.2.x` 与 `0.3.x`）的并存隔离与边界检查**：
     * 当依赖图中同一包的多个版本约束交集为空时，允许二者作为具有不同 `pkg_id` 的独立包在依赖图内部并存（或在严格单版本策略下直接报依赖冲突错误）；
     * 不同 `pkg_id` 的同名类型在编译器中互不相容：若某库包将不同 `pkg_id` 版本的依赖类型暴露在公开 `.jni` 签名中导致调用方跨版本混传，类型检查器直接拦截并在诊断信息中打印完整 `@scope/name@version` 路径。
   * **`Tapestry.lock` 确定性锁文件**：
     * 依赖解析完成后生成 **`Tapestry.lock`**，固化每个解析节点的精确全局包名 `@scope/name`、精确版本号 `version`、源码包 SHA-256 哈希 `checksum`、蓝图指纹 `jni_abi_hash` 及经核准的 `allow_effects`，保障可重现构建（Reproducible Builds）。
2. **想要达到的演进目标（Target Goals —— 工具链与 AI 辅助方向，不做编译器隐式承诺）**：
   * **目标一（`jenny semver-check`：基于三平面元数据的破坏性变更自动审计）**：
     * 利用 `.jni` 与第三平面编译产物元数据（`jni_abi_hash`、`FlowSummary`、`EffectSummary`），在包作者发布新版本时自动比对新旧版本：① 公开签名与类型布局是否改变；② `FlowImpl` 借用来源边集是否扩大（`W0202`）；③ 推导出的能力标签 `EffectSummary` 是否新增；④ `requires` / `ensures` 契约子句是否发生破坏性收紧。据此自动给出版本升级建议（应升 `MAJOR` 还是 `MINOR`/`PATCH`），从源头减少错标版本号导致的依赖事故。
   * **目标二（基于 `.jni` 文学化契约差异的跨大版本 AI 自动迁移与适配器生成）**：
     * 当工程确实遇到钻石依赖大版本冲突（`v1` vs `v2`）时，不由编译器在后台冒险做隐式类型合并，而是由工具链读取 `v1` 与 `v2` 的 `.jni` 蓝图差异，辅助开发者或 AI Agent 自动生成调用点升级补丁或显式薄适配层（Adapter），将多版本冲突透明、安全地消解在源码层。

### 2.7 法则七：包定义的平台无关性与目标构建机制彻底剥离（阶段 4 工具链落地）

1. **`Tapestry.toml` 严格保持 100% 平台无关与构建无关**：
   * 包（Package）只定义**逻辑模块拓扑、蓝图契约、依赖关系与系统权限上限**，其 `Tapestry.toml` 仅包含四张纯语义表：
     1. **`[package]`**：仅含 `name`、`version`、`allow_effects`（**不含** `targets`、`gc_policy`、`panic` 等编译期/目标产物选项）；
     2. **`[modules]`**：模块逻辑名到 `.jni` 路径的索引及模块级可见性 `vis = "pub" | "pkg"`；
     3. **`[dependencies]`**：依赖包版本约束、本地别名映射与 `allow_effects` 授权；
     4. **`[ffi]`**：逻辑原生接口的头文件声明 `headers` 与经审计权限 `effects`（**不含** `link = "static" | "dynamic"` 或平台特定库名 `-lz` / `zlibstatic.lib`）。
   * **架构收益**：
     * **根包与依赖包语义 100% 同构**：包中的每一行配置在本地单独开发与发布到公共库被他人依赖时语义完全一致，不存在“公共包里的 `[build]` 表被静默忽略或污染宿主工程”的矛盾；
     * **跨平台零污染**：同一个 Jenny 包无需修改 `Tapestry.toml` 即可在 Linux、macOS、Windows 或嵌入式目标上被引用。
2. **平台相关的目标文件构建（Build & Target Toolchain）由独立机制承载，第一阶段充分复用 CMake 工具链**：
   * **两阶段构建流水线（不重复造跨平台构建轮子）**：
     * **阶段 A（Jenny 编译器前端与 C99 生成器）**：读取平台无关的 `Tapestry.toml` 与 `.jni`/`.jn` 依赖图，产出**标准可移植 C99 源码包（`.c` + `.h`）**、按全程序 `EffectSummary` 自动裁剪出的 `libjenny_rt` 组件清单（见 [`P-12`](../../../specs/proposal/runtime_library_architecture_proposal.md)）及自动生成的 **`CMakeLists.txt`**；
     * **阶段 B（CMake 原生工具链驱动与顶层 `Spindle.toml` 平台映射）**：直接调用工业界成熟的 **CMake 工具链**（或由宿主 CMake 工程通过 `add_subdirectory` 直接集成）完成跨平台编译与链接（处理 Linux `pkg-config`、macOS Framework、Windows MSVC `/MT`/`/MD` 与 `.lib`/`.dll` 差异）；工程级的编译参数（`gc_policy`、`panic`、第三方 C 源码同编或平台库路径映射）统一放在顶层工程独立的构建配置（如 `Spindle.toml` 或 `CMakeLists.txt`）中，绝不污染 `Tapestry.toml`。
3. **动态链接库演进路线：第一阶段标准 C ABI（`cdylib`）$\rightarrow$ 远期标准 Jenny ABI（`jndylib`）**：
   * **第一阶段（当前至阶段 4）**：动态库聚焦于导出标准 C ABI（`cdylib` + `@export_c` + `@repr(C)`），跨动态库边界仅传递 `FfiSafe` 类型，快速实现跨语言与跨平台落地；
   * **远期目标（原生 `jndylib` 与《Standard Jenny ABI》）**：后期支持 Jenny 主程序动态加载 Jenny 原生动态库（跨 `.so`/`.dll` 直接传递 `String`、`Vec<T>`、`T ! E`、`dyn Trait` 及域对象）时，将在 C99 ABI 基础上冻结 **《标准 Jenny ABI》**，锁定 5 项契约：① 普通 `struct`/`enum` 字段排布的唯一确定性算法；② `T ! E` 按值返回结构体布局；③ 标准符号 Name Mangling 规则；④ 基于 `"@scope/pkg@major::module::Type"` 的 64 位确定性哈希 `type_id`（防独立编译动态库之间类型 ID 碰撞）；⑤ 全进程强制动态共享单一 `libjenny_rt.so` / `jenny_rt.dll`（统一分配器与线程局部 `HandleTable` / `ArenaTable` / `GcDomain`）。

---

## 3. 六大典型使用场景具象化示例（包长什么样？）

下面通过 6 个由浅入深的具体场景，直观展示在这套规范下 Jenny 代码与包的物理形态。

---

### 场景一：无清单单文件 / 算法验证脚本（Zero-Manifest Script）

> **适用场景**：快速编写单文件算法、教学示例、或者临时目录下的独立测试探针。无需创建 `Tapestry.toml`。

**目录结构**：
```text
scratch/
└── fib.jn
```

**[`fib.jn`]**（若不触及外部 I/O 能力，直接 `jenny check fib.jn` 或 `jenny run fib.jn --all`）：
```jenny
module fib

pub fn fib(n: i64) -> i64
    requires n >= 0
    ensures  result >= 0
{
    if n <= 1 { return n }
    return fib(n - 1) + fib(n - 2)
}
```
* **装载行为**：向上找不到 `Tapestry.toml`，进入**无清单单文件模式**——只加载 `fib.jn`（若同目录有配对 `fib.jni` 则自动配对），绝不递归扫描 `scratch/` 下的其他子目录。

---

### 场景二：单模块轻量库包（Single-Module Package —— 零冗余约定）

> **适用场景**：只包含一个核心模块的轻量级数据结构库（如 `ring_buffer`）。利用**默认约定**，根模块直接命名为 `mod.jni` + `mod.jn`，`Tapestry.toml` 甚至无需手写 `[modules]` 表！

**目录结构**：
```text
ring_buffer/
├── Tapestry.toml        # 极简清单（自动索引同目录 mod.jni + mod.jn）
├── mod.jni              # 文学化蓝图（契约 + 验收测试）
└── mod.jn               # 幕后实现
```

**1. [`ring_buffer/Tapestry.toml`]**：
```toml
[package]
name = "ring_buffer"
version = "0.1.0"
allow_effects = []       # 纯内存数据结构，零外部系统权限
# 省略 [modules] 时，默认等价于：
# [modules]
# ring_buffer = { path = "mod.jni", vis = "pub" }
```

**2. [`ring_buffer/mod.jni`]**（对外契约与验收测试）：
````markdown
# 定长环形缓冲区（`ring_buffer`）

```jenny_decl
module ring_buffer

pub error RingError { InvalidCapacity, BufferFull }

pub struct RingBuffer {
    cap: i64,
    len: i64 = 0,
    invariant self.cap > 0
    invariant self.len >= 0 && self.len <= self.cap
}

impl RingBuffer {
    pub fn with_capacity(cap: i64) -> RingBuffer ! RingError
        requires cap > 0 else RingError.InvalidCapacity
        ensures  result.len == 0

    pub fn push(mut self, val: i64) -> void ! RingError
        requires self.len < self.cap else RingError.BufferFull
        ensures  self.len == old(self.len) + 1
}
```

```jenny_test
RingBuffer.with_capacity(0) => err(RingError.InvalidCapacity)
```
````

**3. [`ring_buffer/mod.jn`]**（私有实现）：
```jenny
module ring_buffer

// 模块内私有辅助函数：不写进 mod.jni，外部不可见
fn next_index(i: i64, cap: i64) -> i64 {
    return (i + 1) % cap
}

impl RingBuffer {
    pub fn with_capacity(cap: i64) -> RingBuffer ! RingError {
        return new RingBuffer { cap: cap, len: 0 }
    }

    pub fn push(mut self, val: i64) -> void ! RingError {
        val _ = next_index(self.len, self.cap)
        self.len = self.len + 1
    }
}
```

---

### 场景三：多模块中型库包（Multi-Module Package —— 含公开子模块與 `pkg` 内部子模块）

> **适用场景**：包含多个子模块的标准库或业务中间件（如 `http` 库），既有对外公开的子模块（`http.client`、`http.router`），也有仅供包内共享的私有子模块（`http.hpack`）。展示 `[modules]` 如何统一管理目录映射与模块可见性。

**目录结构**（支持目录 `mod.jni` 约定与单文件 `<name>.jni` 灵活混用）：
```text
http/
├── Tapestry.toml        # 统一声明包信息与全部模块索引、模块可见性
├── mod.jni              # 根模块 module http（重导出常用符号）
├── mod.jn
├── router.jni           # 单文件公开子模块 module http.router
├── router.jn
├── client/              # 目录型公开子模块 module http.client
│   ├── mod.jni
│   └── mod.jn
└── internal/            # 包内私有实现目录
    ├── hpack.jni        # 包内子模块 module http.hpack (vis = "pkg")
    └── hpack.jn
```

**1. [`http/Tapestry.toml`]**：
```toml
[package]
name = "http"
version = "0.2.0"
allow_effects = ["Net"]

[dependencies]
std = { allow_effects = ["Net"] }

[modules]
# 根模块（对外公开）
http = { path = "mod.jni", vis = "pub" }

# 公开子模块：path 填目录 "client" 时自动索引到 "client/mod.jni"
"http.client" = { path = "client", vis = "pub" }
"http.router" = { path = "router.jni", vis = "pub" }

# 包内私有模块（vis = "pkg"）：仅 http 包内部模块可 import；外部包 import 直接报 E0504！
"http.hpack" = { path = "internal/hpack.jni", vis = "pkg" }
```

**2. [`http/internal/hpack.jni`]**（包内模块，`vis = "pkg"`）：
````markdown
```jenny_decl
module http.hpack

// 因为 http.hpack 在 Tapestry.toml 中配置为 vis = "pkg"，
// 这里的函数对同包的 http.client 可见，但对 http 包外的任何调用方绝对不可见！
pub fn encode_header(key: str, val_str: str) -> str
```
````

**3. [`http/client/mod.jni`]** & **`[`http/client/mod.jn`]`**（公开子模块，内部调用 `http.hpack`）：
````markdown
```jenny_decl
module http.client

pub struct Client { timeout_ms: i64 }

impl Client {
    pub fn get(self, url: str, hdr_val: str) -> str
}
```
````
```jenny
// http/client/mod.jn
module http.client
import std.net
import http.hpack.{encode_header}   // ✅ 同包内合法导入 vis = "pkg" 模块

impl Client {
    pub fn get(self, url: str, hdr_val: str) -> str {
        val hdr: str = encode_header("Host", hdr_val)
        net.connect(url)            // 触发 Net 能力标签
        return hdr                  // FlowImpl(Client.get): { In(hdr_val) -> ret }（url 未流入返回值！）
    }
}
```

**4. [`http/mod.jni`]**（根模块通过 `pub import` 提供顶层便捷入口）：
````markdown
```jenny_decl
module http

// 重导出 Client 与 Router，下游既可 import http.{Client}，也可 import http.client.{Client}
pub import http.client.{Client}
pub import http.router.{Router}
```
````

---

### 场景四：绑定原生 C 库并支持导出 C ABI 的桥接包（FFI & C-Export Package）

> **适用场景**：封装底层原生 C 库（如 `zlib`、`libcurl`）供 Jenny 调用，或标注 `@export_c` 供构建时导出为 C 静态库/动态库/C99 源码包。`Tapestry.toml` 保持 100% 平台无关，只声明逻辑头文件与权限契约。

**目录结构**：
```text
net_codec/
├── Tapestry.toml
├── mod.jni
└── mod.jn
```

**1. [`net_codec/Tapestry.toml`]（纯平台无关的逻辑契约与权限声明）**：
```toml
[package]
name = "net_codec"
version = "0.1.0"
allow_effects = ["Net"]

[modules]
net_codec = { path = "mod.jni", vis = "pub" }

[ffi]
# 源码 import c "zlib.h" as zlib -> 经入库审计确认纯内存压缩无外部 OS 权限 (effects = [])
zlib = { headers = ["zlib.h"], effects = [] }

# 源码 import c "curl/curl.h" as curl -> 经入库审计确认触及 Net 权限
# （具体在 Linux/macOS/Windows 下如何寻址并静态或动态链接 libcurl，由独立构建机制决定，不污染包清单）
curl = { headers = ["curl/curl.h"], effects = ["Net"] }
```

**2. [`net_codec/mod.jn`]**：
```jenny
module net_codec
import c "zlib.h" as zlib
import c "curl/curl.h" as curl

// 1. 供 Jenny 调用的函数：mask [Unsafe] 消解裸调用义务；
//    因为 [ffi].zlib.effects = []，本函数推导集为 ∅（纯函数）！
pub fn crc32_hash(seed: u32) -> u32 {
    var res: u32 = 0
    mask [Unsafe] {
        res = zlib.crc32(seed, null, 0)
    }
    return res
}

// 2. 供 Jenny 调用的网络函数：mask [Unsafe] 消解 Unsafe，
//    但编译器根据 [ffi].curl.effects 自动为本函数注入不可抹除的 "Net" 标签！
pub fn fetch_status(url_code: i32) -> i32 {
    var code: i32 = 0
    mask [Unsafe] {
        code = curl.easy_perform(url_code)
    }
    return code
}

// 3. 反向导出给外部 C / Python 调用的 C ABI 函数（自动生成到 net_codec.h）
@export_c("jn_crc32_hash")
pub fn export_crc32(seed: u32) -> u32 {
    return crc32_hash(seed)
}
```

---

### 场景五：多包工程与主程序消费依赖包（Application & Workspace）

> **适用场景**：顶层应用 `app` 依赖上面定义的 `ring_buffer` 和 `http` 两个库包。展示权限双重门禁、可见性拦截与跨模块 `FlowImpl` 传递。

**目录结构**：
```text
workspace_demo/
├── Tapestry.toml            # 主程序 app 的包清单
├── mod.jni                  # 主程序入口模块蓝图
├── mod.jn                   # 主程序入口模块实现
└── libs/
    ├── ring_buffer/         # 依赖包 1（场景二）
    │   ├── Tapestry.toml
    │   ├── mod.jni
    │   └── mod.jn
    └── http/                # 依赖包 2（场景三）
        ├── Tapestry.toml
        ├── mod.jni
        ├── mod.jn
        ├── client/...
        └── internal/...
```

**1. [`workspace_demo/Tapestry.toml`]（主程序清单）**：
```toml
[package]
name = "app"
version = "0.1.0"
# 全进程总权限上限（SBOM）：一眼看出整个程序只会使用 Net 和 IO，绝不会碰 FileSystem 或 Process
allow_effects = ["Net", "IO"]

[dependencies]
std = { allow_effects = ["IO"] }
ring_buffer = { path = "./libs/ring_buffer", allow_effects = [] }
http = { path = "./libs/http", allow_effects = ["Net"] }
```

**2. [`workspace_demo/mod.jn`]（主程序实现）**：
```jenny
module app
import std.io
import ring_buffer.{RingBuffer}
import http.{Client}                // ✅ 经 http 根模块重导出
// import http.hpack.{encode_header} // ❌ 若取消注释：编译期直接报 E0504（http.hpack 在 http/Tapestry.toml 中为 vis = "pkg"）

pub fn main() -> void! {
    var rb: RingBuffer = RingBuffer.with_capacity(8)?
    rb.push(42)?

    val cli: Client = new Client { timeout_ms: 1000 }
    val host: String = String.from_str("example.com")

    // 跨包调用 http.client.Client.get：
    // 1. 视图流（FlowImpl 跨包传递）：编译器读取 http.client 的 FlowSummary，
    //    得知 get(url, hdr_val) 的返回值只借自第 2 个参数 hdr_val（host.as_str()），
    //    与第 1 个临时字符串参数无关，因此零误报通过！
    // 2. 效果流（EffectSummary 跨包传递）：get() 携带 Net 标签 ->
    //    核对 [dependencies].http 的 allow_effects 含 "Net" ✅ ->
    //    并入 app.main 推导集，核对 [package].allow_effects 含 "Net" ✅！
    val resp_hdr: str = cli.get(String.from_str("https://example.com").as_str(), host.as_str())
    io.println(resp_hdr)
}
```

---

### 场景六：从公共包管理器引入同名依赖、本地别名消歧与 `Tapestry.lock` 版本锁定

> **适用场景**：应用包 `@my_team/gateway` 发布在包管理器上，同时依赖了公共仓库中两个短名都叫 `json` 的第三方包（`@acme/json` 与 `@simd/json`），以及 `@acme/http`。展示 `@scope/name` 全局标识、`[dependencies]` 本地别名消歧与 `Tapestry.lock` 版本锁定。

**目录结构**：
```text
gateway/
├── Tapestry.toml            # 声明依赖、本地别名与权限授予
├── Tapestry.lock            # 包管理器自动生成的确定性版本与哈希锁文件
├── mod.jni
└── mod.jn
```

**1. [`gateway/Tapestry.toml`]**：
```toml
[package]
name = "@my_team/gateway"    # 公共仓库中的全局唯一包名（源码内仍写 module gateway）
version = "1.0.0"
allow_effects = ["Net", "IO"]

[dependencies]
std = { allow_effects = ["IO"] }

# 常规远端依赖：本地导入名 `http` 指向公共仓库 `@acme/http` 的 ^0.2.0 兼容版本
http = { package = "@acme/http", version = "0.2.0", allow_effects = ["Net"] }

# 同名包冲突消歧：两个远端包的短名都叫 `json`，直接在左侧键名赋予不同本地别名！
acme_json = { package = "@acme/json", version = "1.2.0", allow_effects = [] }
simd_json = { package = "@simd/json", version = "2.0.1", allow_effects = [] }
```

**2. [`gateway/mod.jn`]（源码内只用短名与本地别名，零 `@scope/` 语法侵入）**：
```jenny
module gateway
import std.io
import http.{Client}
import acme_json.{Value}
import simd_json.{parse_fast}

pub fn handle(payload: str) -> void {
    val fast_ok: bool = parse_fast(payload)
    if fast_ok {
        val v: Value = acme_json.from_str(payload)
        io.println(v.summary())
    }
}
```

**3. [`gateway/Tapestry.lock`]（包管理器生成的确定性锁文件）**：
```toml
# This file is automatically @generated by Tapestry.
version = 1

[[package]]
name = "@acme/http"
version = "0.2.4"
checksum = "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
jni_abi_hash = "sha256:4a1b2c3d..."
allow_effects = ["Net", "IO"]

[[package]]
name = "@acme/json"
version = "1.2.3"
checksum = "sha256:3c2b1a09..."
jni_abi_hash = "sha256:7e8f9a0b..."
allow_effects = []

[[package]]
name = "@simd/json"
version = "2.0.1"
checksum = "sha256:8d7c6b5a..."
jni_abi_hash = "sha256:1f2e3d4c..."
allow_effects = []
```

---

## 4. 总结：新模型解决了哪些核心问题？

| 痛点 / 台账编号 | 旧模型的问题 | 新提案的解决方式 |
| :--- | :--- | :--- |
| **`G-21` / `M6`**（包根与子目录混乱） | 靠 `Tapestry.toml` / `pkg.jni` / `mod.jni` 三者猜包根，子目录 `mod.jni` 把包切碎 | **包根唯一标志 = `Tapestry.toml`**；从任意文件向上找最近的 `Tapestry.toml`；淘汰 `pkg.jni`，统一用 `mod.jni` |
| **`G-25`**（递归盲扫目录污染） | 对入口目录执行 `treeIndex` 递归扫描全部子目录 | **不再盲扫目录树**！有清单时只加载 `[modules]` 索引的模块（及默认根 `mod.jni`）；无清单时只加载单文件与同目录标准 `import <mod>` 引用的配对模块 |
| **`G-26`**（库包无法单独 `jenny check`） | 非根包禁写 `[package]`（`E0514`），单独检查时缺省为空集必败 | **所有包均写 `[package] allow_effects`** 声明自身能力上限，库包独立检查与被依赖检查完全一致（`E0514` 锁定改义为 `E0514_INVALID_PACKAGE_MANIFEST`） |
| **`G-14` / `G-20`**（跨包与 C 库权限来源） | `import c` 经 `mask [Unsafe]` 后权限消失，编译器无法扫描 C 库 | **任何 `import c "<header>" as <alias>` 必须在 `Tapestry.toml` `[ffi].<alias>.headers` 中精确登记 `<alias>` 与 `"<header>"` 并声明 `effects`**（无清单、缺 `<alias>` 或 `<header>` 不匹配直接报 `E0505_UNDECLARED_FFI_IMPORT`，冗余/重复 `[ffi]` 项报 `E0514`，严禁默认空权限），入公共库时由 AI+人工审计，编译期确定性注入 |
| **`G-27`**（`FlowImpl` 跨模块断层） | `surface/02` 未定义编译产物元数据，`checkOwnership` 只跑单文件 | 确立 **`.jni` + `.jn` + 编译产物四项元数据（`jni_abi_hash` / `FlowSummary` / `EffectSummary` / `GenericCtorFacts`）三平面**，跨模块直接调用精确传递 `FlowImpl` |
| **`G-28`**（可见性冗余与重导出不清） | 写了 `pub` 还要去 `pkg.jni` 登记，否则报 `E0504` | **模块级可见性由 `Tapestry.toml` `[modules]` 的 `vis = "pub" \| "pkg"` 决定（根模块默认 `pub`，子模块默认 `pkg`）**，代码级成员可见性由 `pub` / `pkg` / 无修饰决定，配对与签名错误明确由 `E0501` / `E0104` 分工承载 |
| **公共库包名冲突与版本管理** | 短名易抢注撞车；本地同名路径包碰撞；v2.0“靠契约自动合并多版本”存在不可判定与内存布局不兼容缺口 | **`@scope/name` 全局标识 + `[dependencies]` 键名本地别名 + 按来源区分的 `pkg_id`（路径包纳入规范化根路径）符号隔离**；版本管理以 **SemVer 兼容交集非空时归一为最高可用版本 + 无交集版本 `pkg_id` 隔离 + `Tapestry.lock`** 为可落地基线 |
| **包配置与平台构建职责混杂** | 把 `targets`、`gc_policy`、`link = "static"\|"dynamic"` 塞进 `Tapestry.toml`，导致公共包污染宿主构建与跨平台冲突 | **将 `build` 从 `Tapestry.toml` 彻底剥离**：`Tapestry.toml` 保持 100% 平台无关与构建无关；目标产物构建第一阶段复用 **CMake 工具链**，远期 `jndylib` 制定《标准 Jenny ABI》 |

---

## 5. 待定增补（未拍板，不属 `v1.3` 已合入范围）

> 本节只做登记，供后期评审。拍板并按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) 回填规范之前，编译器和规范都不按本节实现。

### 5.1 `[workspace]` 项目根锚点与跨构建稳定的包标识（2026-11-11 登记）

**来源：** [S2.1c T3a 设计卡](../../../../plan/archive/s2_1c_t3_pkg_identity_design.md) §9 `R3` 的选项 C（`antigravity` 提出）。用户 2026-11-11 裁定：`R3` 先用选项 B（相对本次构建入口包根），选项 C 写入本提案，后期再合入规范。评审意见见[验收报告](../../../../tests/2026-11-11_s2_1c_t1_t2_t3a_acceptance.md) §6.2。

**要解决的问题：** `surface/02` §4.3 规定本地路径包的 `pkg_id` 是 `path:<规范化绝对路径>`，`next/01` §2.2 又要求 `typeid<T>()` 跨构建确定。选项 B 让散列输入相对入口包根，同一入口在不同机器上结果一致；但同一个子库“单独构建”（`path:.`）和“被上层应用依赖着构建”（`path:deps/acme`）时结果不同。两次构建的产物需要互相比对时（分离编译、缓存的编译产物元数据），这个差异才成为问题。

**方案草稿：**

1. **锚点：** 项目根目录的 `Tapestry.toml` 可以写一个可选的空表段 `[workspace]`。这份清单可以同时含 `[package]` 等表段（嵌套工程的顶层主包），也可以只含 `[workspace]`（平级多包仓库的纯锚点）。
2. **查找 `project_root`：** 从入口包根起（含自身）沿父目录向上找 `Tapestry.toml`，取最近一层含 `[workspace]` 的目录；一路都没有时 `project_root` 等于入口包根（即选项 B）。不依赖当前工作目录，也不依赖 `.git`。
3. **散列键：** 编译器内部查表、声明身份键、`E0513` 仍用绝对路径的 `pkg_id`；只在计算 `typeid<T>()` 与错误码（core/04 §1.1）的散列输入时，把本地路径包换算成相对 `project_root` 的正斜杠路径（`project_root` 自身为 `path:.`）。

**与选项 B 的关系：** 没有 `[workspace]` 时两者结果相同，所以先落选项 B、以后再加 `[workspace]`，不会改变任何没写 `[workspace]` 的工程的散列值。

**拍板前要补的内容（评审已指出）：**

- **按提案流程走：** `[workspace]` 是新的清单语法，要按 `spec_change_sop.md` §3 第 1 步写全（取舍、影响面、正反例、诊断），不能当作回填。
- **依赖包在 `project_root` 之外：** 能写成 `../` 相对路径时怎么算；无法表示成相对路径时（如 Windows 下不同盘符）报错还是退回别的标识。
- **纯锚点清单不算包根：** 这会改变“向上找最近的 `Tapestry.toml` 作包根”（§2.1）的逻辑；纯锚点被 `[dependencies]` 指向、`[workspace]` 里出现未知键时的诊断（草稿建议 `E0514`）。
- **嵌套 `[workspace]`：** 取最近一层的理由，以及内外两层同时存在时子库单独构建与联编是否仍然一致。
- **消费方：** 写明哪一个切片引入了跨构建比对的需求（分离编译产物、增量缓存），以此决定何时合入。
- **实现量：** 草稿估计“清单解析与向上探根约 20 行”，没有实测。

