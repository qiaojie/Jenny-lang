# 标准库（`library/std/`）前置地基清障、工作流重构与第一批正式版建设执行计划

- **状态**：✅ **第一阶段已 6/6 收官并已归档（2026-12-11：第一阶段 `Std-Found-1`～`5` 全部通过独立验收合入本地 `develop`；第二/三阶段及全部 `v0.3` 协同排期由已拍板的 [`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 正式接管）**
- **制定 / 刷新日期**：2026-12-08 制定；2026-12-11 第一阶段收官刷新
- **起草 Agent**：`agy-design`
- **问题诊断依据**：[`docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)（`Orch-Std-4` 试水批问题复盘、编译器缺陷三端对拍与正式版差距评估报告）
- **修订与承接关系**：
  - 正式接管并取代已归档的 [`2026-11-28_phase1_std_construction_plan.md`](./2026-11-28_phase1_std_construction_plan.md)（`v4`）§4 波次切分与执行模式；
  - 对已归档的 [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)（`v3`）追加的 **`frozen_jni`（禁用自动 `DESIGNING`、仅盲写 `.jn`）** 模式已于 `Std-Found-4` 验收落地并同步至 [`agent_orchestrator_design.md`](../../design/tools/agent_orchestrator_design.md)；
  - 模块接口清单已同步升级至 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md)（`v4`）；
  - 前置主线 [`M0.2.3`](./2026-12-07_m0_2_3_c99_backend_plan.md) / [`C99-3 清障`](./2026-12-08_c99_3_remediation_plan.md)（`v0.2.0` 已发布）与 [`Ref-0`～`Ref-4b` 排雷](./2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) 均已全线验收归档；本计划第二阶段第一批正式版（组 A～D）与 `v0.3` 入口 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md) 零文件冲突并行推进。

---

## 1. 核心背景与用户拍板的四大架构转向（2026-12-08 / 12-09 锁定）

`Orch-Std-4` 试水批（`std.cmp` + `std.math.int`）验证了打包盲写与自愈遥测机制的可行性，但也清晰暴露了两个根本问题：① **编译器与测试门禁仍有缺口**（跨模块多段路径泛型调用、`jrt` 漏织结构体 `invariant`、类型集泛型与关联投影双端未闭环、`std_test` 仅跑 64 位 `jrt` 且无复杂度红线）；② **由编排流水线自动执行 `DESIGNING` 生成 `.jni` 无法产出正式版级标准库架构**（缺乏跨模块全局视野，极易顺着底座短板定出 C 式 `_i64` 后缀或慢循环教学实现）。

为此，确立以下 **4 条硬性架构裁定**，在打牢地基前全面暂停原 `Wave 1A` 自动冲量：

### 1.1 裁定一（清障深度与模块分波）：轻量地基先行，先做零妥协基础纯计算模块群
- **前置地基范围**：聚焦 **① `M0.2.3` C99 原生后端收官（`C99-P1b` → `C99-3`）+ ② 已知及新探明的编译器泛型/不变式缺陷清零（`D415`～`D421` + 类型集泛型 3 项缺口）+ ③ `std_test` 双后端（`jrt` + `C99` 64/32 位）与复杂度/零意外分配硬门禁 + ④ 编排器 `frozen_jni` 仅实现模式**。
- **模块分波铁律（严禁制造过渡废接口）**：
  - **第一批正式版（轻量地基就绪后立即建设）**：只做**天然不依赖自定义迭代（`P-23`/`P-39`）、不依赖 `Format`/`StringBuf`（`P-06`）、不依赖宿主系统调用（`BG7`）** 的基础纯计算模块——**`std.mem`、`std.cmp`、`std.math`（泛型版 `int` + `float` + 门面）、`std.slice`、`std.hash`、`std.codec`（及纯值 `std.rand`、`std.time/duration`）**，一次性按正式版终态契约冻结 `.jni`；
  - **第二批正式版（随 `v0.3` `M0.3.1` 协议与 FFI/PAL 落地后解锁）**：凡强依赖 `iter fn` / `into_iterate` / `InlineBuf` 的有状态容器（`std.collections`）与切分迭代（`std.str` / `std.path`）、依赖 `P-06` 的格式化（`std.fmt`）、以及依赖 `P-02` + `BG7` 同步宿主 PAL 的 5 个系统模块（`std.io` / `std.fs` / `std.net` / `std.env` / `std.process` + 时钟），**严禁提前用 `*_to_vec()` 或假桩凑数**，一律等对应底座在 `M0.3.1` 合入后再人工精雕冻结 `.jni`。

### 1.2 裁定二（工作流彻底重构）：人工交互共创冻结 `.jni` + 编排器 `frozen_jni` 仅盲写 `.jn`
- **接口层（`.jni` 蓝图）全面退出自动编排流水线**：
  - 标准库接口是 Jenny 语言的长期公共表面契约（Public Surface & ABI）。所有 `.jni` 蓝图（模块划分、门面 `pub import`、泛型与扩展 Trait 签名、`--unchecked` Release 硬安全边界 vs Debug `requires`/`ensures`/`invariant`、$O(1)$ 内建指令与时间/空间复杂度红线、高强度隐藏 `jenny_test`）一律在**人工主导的交互式设计会话**中按模块域成组打磨、经静态检查与红队挑刺并由**负责人拍板后先行合入 `develop` 冻结**。
- **实现层（`.jn` 代码填充）由 `frozen_jni` 编排流水线受控执行**：
  - 编排器 `std_factory` 改造为 **`frozen_jni` 模式（彻底禁用自动 `DESIGNING` 阶段）**：`PREPARE` 硬校验基准分支已存在冻结 `.jni` → 直接进入 `IMPLEMENTING` 原位剥离 `jenny_test` 调度模型盲写 `.jn` → `PREFLIGHT` 与 `ACCEPTING` 执行 `jrt + C99 (64/32 位)` 双后端及复杂度硬门禁；
  - 全链路 `FC-3`/`FC-5` 铁锁保证 `.jni` 字节级零篡改；若实现或验收期间发现已冻结 `.jni` 确有疏漏，**严禁编排器自动退回改 `.jni`**，必须挂起 `SPEC_RULING` 交人工修订冻结。

### 1.3 裁定三（硬件不可替代性定界与存量治理）：真硬件原语下沉 `scalars.jni`，组合算术留在 `std.math` 泛型层，存量诚实挂牌
- **确立“硬件不可替代性”唯一划线准则**：
  - **必须下沉 [`library/builtin/scalars.jni`](../../../library/builtin/scalars.jni)（并兑现 C99 硬件 intrinsic）**：当且仅当 CPU 拥有**单条专用指令、进位/溢出标志位（`CF`/`OF`）、双倍位宽乘积寄存器（`RDX:RAX` / `UMULH`）或单次融合舍入电路（FMA）**，导致纯 Jenny 代码在数学精度或 64 位位宽上限下无法无损表达，或无法稳定编译为该单条硬件指令时，下沉为标量内建原语（包括：① 将 C99 后端既有 `leading_zeros`/`trailing_zeros`/`count_ones`/`swap_bytes`/`rotate_*`/`checked_*` 从 C 循环升级为真 `__builtin_*` 指令；② 精准补齐 `f32`/`f64` 的 `mul_add` FMA 与 `round_ties_even`、无符号整数的 `widening_mul`/`carrying_add`/`borrowing_sub`、全整数的 `reverse_bits` 与 `overflowing_*`）；
  - **留在 `std.math` 内纯 `.jn` 泛型化**：凡 CPU 本无独立硬件指令、由已有内建原语 2～5 步组合即可让 `clang -O2` 生成理论最优机器码的复合算术（`div_euclid`、`rem_euclid`、`midpoint`、`ilog2`、`is_power_of_two`、`next_power_of_two`、`gcd`、`lcm`、`checked_pow`），绝不塞入编译器内建表；在清零 `D421` 与类型集泛型缺口后，于 `std.math` 内采用 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` 泛型自由函数 + 扩展 Trait 双轨重写，一套纯 `.jn` 代码覆盖全 10 种整数并消灭 `_i64`/`_isize` 后缀；
- **存量模块诚实挂牌演进**：刷新 [`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)，明确标注三级成熟度 **`Stub`（效果空桩） / `Prototype`（过渡原型） / `Production`（正式版）**，不粉饰存量假桩，在原地按批次有序升格至 `Production`。

### 1.4 裁定四（`P-06 v2` 字符串与格式化彻底重构）：$2 \times 2$ 引号/插值体系、`FmtWrite` 流式解耦与 `Display` / `pub`-only `Debug` 分离（2026-12-09 拍板）
废弃 [`P-06 v1`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) 中死绑堆 `StringBuf`、混淆业务展示与调试自省、伪装变参方法的 `Format` + `str.fmt` 方案，以及 `"""..."""` + `r#"..."#` 碎片化字面量设计，确立 `P-06 v2` 三层正交架构（详规见 §6.1）：
- **词法表面收敛为 $2 \times 2$ 正交体系（取消 `"""..."""`、`r"..."`、`r#"..."#` 与 `str.fmt`）**：全语言仅保留 **`"..."`（单行开启 `\` 转义）** 与 **`` `...` ``（单行+多行统一免 `\` 转义，字面 `` ` `` 用双写 ```` `` ```` 转义；多行块按独占一行的闭合 `` ` `` 列号编译期自动剥离公共缩进）** 两种引号，分别配可选 **`f` 前缀**（`f"..."` / `` f`...` ``）开启 **`{expr}` 零暗语表达式插值**（字面花括号双写 `{{` / `}}`，彻底取消 `{:06x}` 字符串暗语子语言，进制/精度/补齐/切片连接统一走 `std.fmt` 强类型栈上 `TrivialCopy` 包装器）；
- **流式汇聚层 `FmtWrite` 解绑堆分配**：以 `out: mut dyn FmtWrite`（16B 栈借用胖指针调用点零分配擦除）同时打通 ① 预置 `ptr - 8` RC 头以实现 $O(1)$ `as_str()` 与 $O(1)$ `into_string()` 零拷贝冻结的堆构建器 `StringBuf`（取代 `P-36` 二次拷贝的 `Vec<u8>` 版 `StringBuilder`）、② 基于 `P-39` `InlineBuf<u8, N>` 的零堆定容栈缓冲 `InlineTextBuf<N>`、③ `std.io.Write` 流式直写与 `fmt.write(mut out, f"...")` 零中间 `String` 编译期下沉；
- **`Display` 与 `Debug` 职责分离（方法名错开为 `fmt_display` / `fmt_debug` 遵守 `R03 IT-4(d)`）**：`Display` 绝不对用户名义 `struct`/`enum` 自动合成（`error`/`AnyError` 自动衔接 `R04` 错误链）；**`Debug` 对所有名义 `struct`（当全体 `pub` 字段满足 `Debug` 时）零注解自动合成，但仅输出 `pub` 字段**（天然隐藏私有敏感状态与内部句柄，用户需要自定义格式时显式写 `impl Debug` 覆写）。

---

## 2. 全局清障与建设推进拓扑（与主线 `M0.2.3` 错峰防撞）

```mermaid
flowchart LR
    subgraph MainC99["主线 M0.2.3 (在途，热点: backend/c99, lower)"]
        P1B["C99-P1b\n(43 项代码生成 + 关 D411\n含 && 链 is 绑定)"]
        C993["C99-3 复工\n(E50 全量差分 + 32/64 位\n+ v0.2 准出)"]
        P1B --> C993
    end

    subgraph PhaseA["第一阶段：标准库六大前置地基清障 (Std-Found-1 ~ 5)"]
        SF1["Std-Found-1 (立即可并行 · 纯文档+前端门禁)\n落盘《std 正式版工程准出规范》\n刷新 CHECKLIST 三级标签\n收紧 __jn_mem_* 仅 STD_PKG_ID 可见"]
        SF4["Std-Found-4 (立即可并行 · 纯 tools/orchestrator)\n编排器新增 frozen_jni 仅盲写 .jn 模式\n禁用自动 DESIGNING + .jn 尾随 LF 归一化"]
        SF2A["Std-Found-2a (接 C99-P1b 后 · 泛型与不变式清障)\n一次清零 D415 + D416 + D417 + D418 + D421(三端)\n+ 类型集泛型实测 3 缺口(N1/N2/N3)"]
        SF2B["Std-Found-2b (接 C99-3 / 微型提案拍板后 · 硬件算术内建)\nemit_builtin 现有位/受检指令升级真 __builtin_*\n+ scalars.jni 下沉 mul_add/round_ties_even/\nwidening_mul/carrying/reverse_bits/overflowing_*"]
        SF3["Std-Found-3 (接 C99-3 + SF2a/2b 后 · 测试门禁升档)\nstd_test 接入 --backend=c99 (64 + 32 位)\n+ C5 max_allocs / 步数倍率复杂度硬门禁"]
        SF5["Std-Found-5 (接 SF2a/2b + SF4 后)\n刷新 jenny-coding Skill\n(新硬件内建 / 类型集泛型 / O(1) 位原语规范)"]
    end

    subgraph PhaseB["第二阶段：人工交互共创冻结 .jni -> frozen_jni 盲写 .jn (第一批正式版)"]
        B1_JNI["组 A 蓝图人工精雕冻结\nstd.mem + std.cmp + 泛型 std.math(int/float/mod)"]
        B1_JN["组 A frozen_jni 实现与双后端验收\n(首批 Production 样板间落成)"]
        B2_JNI["组 B~D 蓝图分域人工精雕冻结\nstd.slice -> std.hash/rand/duration -> std.codec"]
        B2_JN["组 B~D frozen_jni 批量盲写 .jn\n与双后端 + 复杂度严苛验收"]
        B1_JNI --> B1_JN --> B2_JNI --> B2_JN
    end

    P1B --> SF2A
    C993 --> SF2B
    C993 --> SF3
    SF1 --> B1_JNI
    SF2A --> SF2B
    SF2B --> SF3
    SF2B --> SF5
    SF4 --> SF5
    SF3 --> B1_JNI
    SF5 --> B1_JN
```

**跨线热点文件防撞纪律**：
1. **`Std-Found-1` 与 `Std-Found-4`（外加 `Std-Found-2b` 的微型提案文档起草）零触碰 `compiler/src/backend/{lower,c99}/`**：现在即可与主线 `C99-P1b` / `C99-3` 完全并行推进；
2. **`Std-Found-2a` 与 `Std-Found-2b` 触及 `library/builtin/scalars.jni`、`sema/`、`verify/`、`backend/js/`、`backend/lower/` 与 `backend/c99/emit_{expr,builtin}.ts`**：因在途 `C99-P1b` 有“全程 `verify/` 零修改”硬红线且 `C99-3` 正在收口 `v0.2` 双后端黄金差分，代码实施严格排在 `C99-P1b` / `C99-3` 对应节点后串行合入，杜绝生成物与后端文件碰撞。

---

## 3. 第一阶段：六大前置地基清障切片详细规格（`Std-Found-1` ～ `Std-Found-5`）

### 3.1 `Std-Found-1`：《`library/std` 正式版工程准出规范》、`CHECKLIST` 分级与内部原语收紧
- **目标**：在写任何一行新标准库代码前，先把“什么才算 `Production` 正式版标准库”立成带机械检查锚点的硬规矩，并堵住内部原语泄漏口。
- **交付内容**：
  1. **新建 `docs/rules/std_production_bar.md`（并在 [`project_discipline.md`](../../rules/project_discipline.md) 挂链）**，锁定正式版 7 条准出红线（`R-Std-1` ～ `R-Std-7`）：
     - **红线 1（`R-Std-1` `--unchecked` 擦除安全边界）**：`requires` / `ensures` / `invariant` 仅用于表达调用方纯逻辑前置与调试期数学后置；**凡在 `--unchecked`（Release）擦除后可能引发 C99 原生后端内存越界、非法 UTF-8 切分、未初始化槽位读取或容器结构损坏的边界条件，严禁仅靠 `requires` 防御**，必须在 `.jn` 函数体内编写无条件运行期检查（返回 `T?`、`! Error` 或显式 `panic`/内建越界拦截）；
     - **红线 2（`R-Std-2` 错误返回三级正交契约）**：单原因可预期无结果/算术溢出统一返 `T?`；多原因外部输入/编解码/宿主失败统一返具名 `! DomainError`；仅调用方违反已声明 API 编程前置时触发不可恢复 `Fault`；
     - **红线 3（`R-Std-3` 硬件内建原语优先与算法复杂度红线）**：凡已有 `O(1)` 硬件级内建方法（`leading_zeros`、`trailing_zeros`、`count_ones`、`rotate_left`、`swap_bytes`、`checked_*`、`wrapping_*`），严禁用 `O(\log W)` 手写移位循环替代；每个核心算法必须在 `.jni` 标明最坏时间与额外空间复杂度，并在 `std_test` 绑定 `max_allocs`（纯标量/原地算法强制 `max_allocs = 0`）；
     - **红线 4（`R-Std-4` 零 C 式单态后缀与 `BI1` 双轨正交）**：同类标量/容器运算必须基于类型集（`SignedInt`/`UnsignedInt`/`Int`/`Float`）或泛型 Trait 一次覆盖全族类型，禁止只写 `_i64`/`_isize` 特例；按 [`BI1` 方案 C](../../ledger/builtin_inherent_impl.md) 对高影响域同步提供扩展 Trait 点号方法与自由函数；
     - **红线 5（`R-Std-5` 两级扁平门面与子模块私有封装）**：对外统一两级 `import std.<domain>`（仅 `std.codec.{hex,base64,varint}` 例外）；内部拆分子文件在 `Tapestry.toml` 一律设为 `vis = "pkg"`，由 `<domain>/mod.jni` 以显式花括号 `pub import std.<domain>.<sub>.{...}` 精确重导出；
     - **红线 6（`R-Std-6` 双后端双字长与变异必杀准出）**：必须同时通过 `jrt` 与 `--backend=c99`（64 位 + `--target-bits=32` + Linux ASan/UBSan/LSan 零泄漏），外部留出探针双端全绿，且 $\ge 5$ 刀关键语义撤回变异 100% 被击杀；
     - **红线 7（`R-Std-7` 对外发布全英文文档与注释红线）**：为方便标准库对外开源发布与跨国分发，**`library/std/` 目录下所有 Markdown 文档（`README.md`、`CHECKLIST.md` 等）、`.jni` 蓝图契约正文与表格、`.jni` / `.jn` 代码注释以及 `test "..."` 用例标题必须统一采用地道英文编写（零中日韩 CJK 字符）**；内部研发计划、编译器内部诊断与 `docs/log/` 任务日志仍保持简体中文。
  2. **刷新 [`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md) 诚实分级**：
     - 增设“成熟度等级（`Stub` / `Prototype` / `Frozen-Blueprint` / `Production`）”与“双后端 32/64 位门禁”列：将 `io`、`fs`、`net`、`env`、`process` 明确降级为 **`Stub（仅 E0204 效果门禁桩，待 M0.3.1 BG7 替换）`**；将 `mem`、`cmp`、`math`（含 `math.int`）标为 **`Prototype（待按正式版门面与泛型标尺升格）`**。
  3. **收紧 `__jn_mem_*` 内部原语可见性（落实 `BG7` 安全前置）**：
     - 在前端解析/声明检查层将 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 收紧为**仅 `pkgId === STD_PKG_ID`（官方 `library/std/`）允许调用**，非 `std` 包直接裸调内部 `__jn_*` 原语一律报静态诊断拒绝（全量核查 `compiler/tests/spec_corpus/` 确认无非 `std` 裸调后补正反例语料锁死）。

### 3.2 `Std-Found-2a`：编译器泛型、结构体不变式与 `std.math` 类型集泛型清障单（8 项一次性根治，含 `REF-Q2 = B` 并入 `D414`/`T21`）

为确保裁定三（在 `std.math` 内用 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` + 扩展 Trait 彻底消灭 `_i64` 后缀）零阻碍落地，我们在制定本计划前用真实泛型探针对 `check × jrt × C99` 做了全路径预演，**除已立账的 `D415`～`D418`、`D421` 外，又提前揪出 3 处之前未登记的类型集泛型拦路虎（下表 `N1`～`N3`），并按 2026-12-09 用户拍板 `REF-Q2 = B` 将同改 `sema/type_subst.ts` 关联投影归约器的 `D414`/`T21` 一并纳入本单（共 8 项）一次性清零**：

| 序号 | 台账 / 代号 | 三端实测症状 | 精确根因与根本修法 |
| :-: | :--- | :--- | :--- |
| 1 | **[`D415`](../../ledger/compiler.md#d415)** | `import std.cmp` 后调 `std.cmp.min(10, 20)`：`check` 过、`C99` 过、**`jrt` 报 `unrunnable: 缺检查器实例化注解`** | 多段嵌套 `FieldExpr` 模块限定路径在 `verify` 回写 / `backend/js/gen.ts` `genericFnLead` 读取 `e.inst.call` 时仅匹配了单段 `cmp.min`；统一多段模块路径实例化挂接与读取，顺带移除 `gen.ts:5881` 仅针对 `std.mem` 的局部特判兜底 |
| 2 | **[`D416`](../../ledger/compiler.md#d416)** | `.jni` `jenny_decl` 含 `import` 且 `jenny_test` 含辅助 `struct` 时：`check` 过、`C99` 过、**`jrt` 报 `unrunnable: 未知的记录变体 cmp.Reverse`**（且混跑被导入包测试） | 修复 `backend/js/gen.ts` 合并 `.jni` 的 `jenny_decl` 与 `jenny_test` 时的模块导入作用域覆盖问题；同步对齐 `jenny run <entry.jni>` 在 `jrt` 侧仅收集入口模块自身的 `BlueprintTestBlock` |
| 3 | **[`D417`](../../ledger/compiler.md#d417)** | `pub type Rev<T> = Reverse<T>` 后调 `val d: Rev<i64> = Rev.default()`：**`check` 误报 `E0348`** | `verify/decl_check/` 解析关联函数路径头 `Alias.assoc()` 时先展开泛型类型别名至目标名义类型，再与期望返回类型合一推导类型实参 |
| 4 | **[`D418`](../../ledger/compiler.md#d418)** | 结构体声明 `invariant` 违例：`C99` 报 `CONTRACT_VIOLATION`、**`jrt` 静默判 `pass`（零织入）** | 在 `backend/js/` 为结构体构造完成点及 `pub fn` 入口/出口完整织入 `InvariantClause` / `InvariantBlock` 运行期断言，违例抛出 `CONTRACT_VIOLATION` 与 C99 1:1 对齐 |
| 5 | **[`D421`](../../ledger/compiler.md#d421)**<br>*(三端同修)* | 原语标量 `impl SignedMathExt for i64 { type Unsigned = u64 }` 后，在泛型体内把 `T.Unsigned` 传给 `<U: UnsignedInt>`：`check` 过、**`jrt` 报 `字典名 Unsigned 不在候选`**、**`C99` 报 `[ASSOC_PROJ_UNRESOLVED] i64.Unsigned`** | ① **中立层 `sema/type_subst.ts`**：扩展具体关联类型投影归约器覆盖原语标量宿主（`TypeInt`/`TypeFloat`/`TypeBool`/`TypeChar` 等）上的 `impl Trait for Scalar`；<br>② **`backend/js/gen.ts`**：泛型调用实参类型为 `T.Assoc` 时从外层见证/类型字典解引槽位真实字典（禁发字面名 `"Assoc"`）；<br>③ **`backend/lower/mono.ts`**：单态化代换后确保 `i64.Unsigned → u64` 彻底归约 |
| 6 | **[`D414`](../../ledger/compiler.md#d414) / 退役 `T21`**<br>*(2026-12-09 `REF-Q2 = B` 并入)* | `sizeof`/`alignof<Holder.Item>()` 暂以 `T21` 在 `sema/type_id.ts` 失败关闭报 `E0340`（`verify` 与 `jrt` 未接入中立层具体关联类型投影归约器） | 与上条 `D421` 共用中立层 `sema/type_subst.ts` 关联投影归约器：将 `verify/decl_check/decl_index.ts:160` 与 `backend/js/gen.ts` 接入该归约器，使 `sizeof`/`alignof`/`typeid<Holder.Item>()` 三端按目标类型放行求值，移除 `sema/type_id.ts:697` `// TEMP(T21)` 临时标注并关闭 `D414` |
| 7 | **[`D440`](../../ledger/compiler.md#d440)**<br>*(原 `N1`)* | 在 `fn ilog2<T: UnsignedInt>(n: T) -> isize` 内调用 `n.leading_zeros()`：`check` 过、`C99` 过、**`jrt` 报 `illtyped: 整数 isize 不能隐式进入 u8`**（当 `T = u8` 时） | **本次计划预演新检出**：`scalars.jni` 中 `count_ones`/`count_zeros`/`leading_zeros`/`trailing_zeros`/`leading_ones`/`trailing_ones` 返回固定类型 `isize`（而非 `Self`），但 `backend/js/gen.ts` 对类型集接收者 `n: T` 的标量方法调用误将结果按 `T`（`__td.T`）做 `coerce` 定型；改为严格按内建签名真实返回类型（非 `Self` 时取固定返回类型 `"isize"`）定型 |
| 8 | **[`D441`](../../ledger/compiler.md#d441) + [`D442`](../../ledger/compiler.md#d442)**<br>*(原 `N2` + `N3`)* | ① **`D441`**：在 `<T: UnsignedInt>` / `<T: SignedInt>` 内读 `T.BITS` / `T.MAX` / `T.MIN`：`check` 过、`jrt` 过、**`C99` 报 `[UNRESOLVED_IDENT] 未解析标识符 T`**；<br>② **`D442`**：在 `<T: Int>` 内调 `T.default()` 报 `E0339`（须额外叠写 `+ Default`） | **本次计划预演新检出**：<br>① `backend/c99/emit_expr.ts`（`emitFieldExpr`）：单态化函数体内对已绑定为具体标量的类型形参访问内建关联常量 `.MIN`/`.MAX`/`.BITS`（及浮点常量）时，直接发射具体标量常量值而非按局部变量名查找 `T`；<br>② `verify/decl_check/`：核查类型集（`Int`/`SignedInt`/`UnsignedInt`/`Float`/`Numeric`）全体候选成员共有的内建协议特征（`Default`/`Clone`/`Eq`/`Ord`/`Hash`）静态关联调用 `T.default()` 支持，使 `<T: Int>` 无需冗余叠写 `+ Default` 即可调用 `T.default()`（双后端同步跑通） |

### 3.3 `Std-Found-2b`：标量硬件内建指令真化（`emit_builtin.ts`）与 `scalars.jni` 不可替代硬件算术原语补齐（已拍板 [`P-42 v1.1`](../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md)）

遵循铁律 2（单一真值源）与铁律 3（改语言先提案拍板、再同批切换规范/生成物/编译器/语料），本切片由**零规范改动的后端指令真化**与**微型提案驱动的 4 组真硬件原语下沉**两部分组成：

#### 1. C99 后端现有标量内建从“C 循环软模拟”升级为真硬件指令（零规范变更）
- **核查触点**：[`compiler/src/backend/c99/emit_builtin.ts`](../../../compiler/src/backend/c99/emit_builtin.ts) L1439–L1541。当前 `leading_zeros`、`trailing_zeros`、`count_ones`、`swap_bytes` 全部发射的是最多 64 步的 C `for`/`while` 移位循环，`rotate_*` 含 `n == 0u` 分支，`checked_add`/`sub` 为多分支大小比较。
- **根本升级（`#if defined(__GNUC__) || defined(__clang__)` 走编译器硬件内建 + 标准 C99 无 UB 回退）**：
  - `leading_zeros` / `leading_ones` → `__builtin_clz` / `__builtin_clzll`（**防 UB 硬约束**：`v == 0` 时必须先短路返回 `bits`，因 `__builtin_clz*(0)` 在 C 中为未定义行为；`8`/`16` 位无符号扩展至 32 位后减去 `32 - bits`）；
  - `trailing_zeros` / `trailing_ones` → `__builtin_ctz` / `__builtin_ctzll`（同样 `v == 0` 短路返回 `bits` 防 UB）；
  - `count_ones` / `count_zeros` → `__builtin_popcount` / `__builtin_popcountll`；
  - `swap_bytes`（16/32/64 位） → `__builtin_bswap16` / `__builtin_bswap32` / `__builtin_bswap64`（x86 `BSWAP` / ARM64 `REV` 单指令）；
  - `rotate_left` / `rotate_right` → Clang `__builtin_rotateleft*`/`__builtin_rotateright*` 或标准无分支掩码式 `(v << (n & (bits - 1))) | (v >> ((-n) & (bits - 1)))`（100% 折叠为单条 `ROL`/`ROR`）；
  - `checked_add` / `checked_sub` / `checked_mul` → `__builtin_add_overflow` / `__builtin_sub_overflow` / `__builtin_mul_overflow`（直接读取 CPU `CF`/`OF` 标志位）。

#### 2. `library/builtin/scalars.jni` 精准下沉 4 组不可替代硬件算术原语（微型提案拍板后同批落地）
仅纳入纯 Jenny 代码在**单次舍入精度**、**64 位位宽天花板**或**专用单指令映射**上无法替代的原语（`div_euclid`/`midpoint`/`ilog2`/`next_power_of_two`/`gcd`/`checked_pow` 明确**不进** `scalars.jni`，留在 `std.math`）：

| 组别 | 挂载宿主 | 新增内建方法签名 | 硬件指令与双后端同构实现要点 |
| :---: | :--- | :--- | :--- |
| **组 1：IEEE 754 硬件单次舍入与无偏舍入** | `f32`, `f64`<br>（及 `Float` 类型集） | • `pub fn mul_add(self, a: Self, b: Self) -> Self`<br>• `pub fn round_ties_even(self) -> Self` | • `mul_add`：硬件 `FMADD`/`VFMADD*`（C99 `<math.h>` `fma`/`fmaf`），中间积无限精度**仅做 1 次舍入**；**`jrt` 同构防分叉要求**：JS 无原生 `Math.fma`，`jrt.ts` 须用精确 `BigInt` 尾数乘加单次舍入实现 IEEE 754 精确 `fma`（处理 `NaN`/`±Inf`/`±0.0`），确保 `E50` 双后端差分 0 ULP 分叉；<br>• `round_ties_even`：硬件 `ROUNDSD`/`FRINTN`（C99 `rint`/`rintf` 或无 `FE_INEXACT` 副作用的 `nearbyint`），半整数向偶数舍入并保留 `-0.0` 符号位（与既有远离零舍入 `.round()` 互补）。 |
| **组 2：全宽双字乘法与进位/借位算术** | `u8`, `u16`, `u32`, `u64`<br>（经 `target_alias` 覆盖 `usize` 及 `UnsignedInt`） | • `pub fn widening_mul(self, rhs: Self) -> (Self, Self)`<br>• `pub fn carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`<br>• `pub fn borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)` | • 突破 `u128` 未开放前的 64 位位宽封顶：`widening_mul` 返回 `(low, high)`（x86 `MUL r64 -> RDX:RAX`，ARM64 `MUL + UMULH`；64 位 C99 用 `__uint128_t`，32 位目标用确定性 32×32→64 四乘拼装辅助函数），直接解锁 `std.rand` Lemire 无除法无偏采样、`std.hash` 高速乘法散列、`std.str` Eisel-Lemire `parse_f64` 与 `Duration` 换算；<br>• `carrying_add` / `borrowing_sub` 计算 $a + b + c$ / $a - b - c$ 并返回 `(wrapped, carry_or_borrow_out)`，支撑多字大整数运算。 |
| **组 3：位序反转硬件原语** | 全体 10 个整数<br>（`i8..i64`, `u8..u64`, `isize`, `usize`, `Int`） | • `pub fn reverse_bits(self) -> Self` | • 与 `swap_bytes` 严格对称：Clang 直发 `__builtin_bitreverse8/16/32/64`（ARM64 单条 `RBIT` 指令），GCC/标准 C 回退常数时间分治位掩码反转。 |
| **组 4：溢出标志直出算术族** | 全体 10 个整数<br>（有符号额外含 `overflowing_abs`） | • `pub fn overflowing_add(self, rhs: Self) -> (Self, bool)`<br>• `pub fn overflowing_sub(self, rhs: Self) -> (Self, bool)`<br>• `pub fn overflowing_mul(self, rhs: Self) -> (Self, bool)`<br>• `pub fn overflowing_neg(self) -> (Self, bool)`<br>• `pub fn overflowing_shl(self, rhs: u32) -> (Self, bool)`<br>• `pub fn overflowing_shr(self, rhs: u32) -> (Self, bool)`<br>• `pub fn overflowing_abs(self) -> (Self, bool)` *(仅 `SignedInt`)* | • 与既有 `checked_*` / `wrapping_*` / `saturating_*` 组成完整正交四件套；C99 直接复用 `__builtin_{add,sub,mul}_overflow` 一次指令同时产出回绕结果与硬件溢出布尔位，消除“`checked_*` 判空失败再调 `wrapping_*` 算两遍”的开销。 |

- **类型集元组返回联动核验（防踩坑硬要求）**：组 2 与组 4 的返回类型为含 `Self` 的元组 `(Self, Self)` 与 `(Self, bool)`。实施时必须同步确保在 `isize`/`usize` 目标别名及 `<T: UnsignedInt>` / `<T: Int>` 类型集泛型内调用它们时：
  1. `sema/builtin_target_alias.ts`（`mapTargetAliasType`）与 `builtin_index.ts` 递归映射元组返回类型（使 `usize.widening_mul` 映射为 `(usize, usize)`、`isize.overflowing_add` 映射为 `(isize, bool)`）；
  2. `verify/decl_check` 将元组分量中的 `Self` 递归替换为类型形参 `T`（候选一致性检查通过）；
  3. `backend/js/gen.ts` 元组槽位定型正确展开动态字典类型 `(${__td.T}, bool)` / `(${__td.T}, ${__td.T})`（不重犯 `N1` 定型错误）；
  4. `backend/lower/mono.ts` + `backend/c99/emit_builtin.ts` 正确生成单态化 2 元组结构体并做 32/64 位 `E50` 双后端对拍；
  5. 同批运行 `builtin-sync` 更新 `builtins*.gen.ts` 与 `R17`、`R02 §1.3`，确保四大 `*-check` 与 `E42` 零漂移。

### 3.4 `Std-Found-3`：`tools/std_test.ts` 正式版门禁升档（双后端 64/32 位 + 复杂度/分配硬红线）
- **前置**：主线 `C99-P1b` / `C99-3` 与 `Std-Found-2a` / `2b` 合入 `develop`。
- **交付内容**：
  1. **新增 `C6` 原生 C99 双字长硬门禁**：
     - 在 `std_test` 的 `preflight` 与 `accepting` 阶段，除既有 `jrt` 执行外，强制对目标模块蓝图及 `--holdout` 外部留出探针执行 **`--backend=c99`（64 位）** 与 **`--backend=c99 --target-bits=32`（32 位，环境具备 32 位工具链时必跑，缺失时在 `accepting` 失败关闭或显式报错，绝不静默跳过）**，同时开启 `--strict-handles` 与 `--rt-audit=alloc`（Linux 运行机支持 `--sanitize=address,undefined` 选开档），要求双端通过数、契约违例与零内存存活 100% 一致；
  2. **升级 `C5`（`JrtProfiler`）为可声明硬预算守卫与 `R-Std-7` 全英文零 CJK 机械门禁**：
     - 支持在 `.jni` 蓝图头部元数据注释（或测试命名约定 / 模块预算表）中声明硬性资源上限：`max_allocs`（例如 `std.cmp` 纯标量测试、`std.math`、`std.hash`、`std.slice.sort_unstable` 强制 `max_allocs = 0`）与规模探针步数倍率上限（例如验证 `ilog2` / `next_power_of_two` 为 $O(1)$ 常数步数，当场拦截 60+ 步移位慢循环！），超标直接判 `C5` 硬门禁失败并把脱敏性能超标诊断回喂编码环自愈；
     - 对正式版受检模块（`library/std/` 目标 `.jni` / `.jn` 及包级文档）增加 **`R-Std-7` 零 CJK 字符静态门禁**，防止编码模型在 `.jn` 注释或断言文本中混入中文。

### 3.5 `Std-Found-4`：编排器 `frozen_jni` 仅盲写 `.jn` 模式改造与落盘卫生加固
- **目标**：在代码层彻底封死“编排流水线自动生成或擅改标准库 `.jni` 接口”的路径，把编排器收敛为纯粹的“冻结蓝图 → `.jn` 实现盲写与双后端严苛核验机”。
- **交付内容（仅改 `tools/orchestrator/` 与 `tools/tests/`）**：
  1. **新增 `blueprint_mode: "frozen" | "design"`（`BatchDefaults` / `TaskSpec`）**：
     - 当 `workflow === "std_factory"` 且 `blueprint_mode === "frozen"`（官方 `library/std/` 正式批次强制使用 `"frozen"`）时：
       - `validateBatchDir` 静态校验 `<target_module>.jni` 在仓库中已存在且通过 `validateBlueprintFile`（`FC-1` 非空 `jenny_decl` + 非空 `jenny_test`）；
       - `PREPARE` 校验基准分支上 `<target_module>.jni` 存在并直接流转至 **`IMPLEMENTING`**（完全跳过 `DESIGNING` 与 `BLUEPRINT_REVIEW`）；
       - `FC-3` / `FC-5` 强化断言：相对基准分支（merge-base），工作树与提交中的 `<target_module>.jni`、`library/std/Tapestry.toml`、`library/std/mod.jni` 及其他模块 `.jni` **必须保持 0 字节改动**（只允许新建或替换本单 `<target_module>.jn` 与任务日志/交接单/验收产物）；
       - `ACCEPTING` 返工路由收紧：`frozen` 模式下拒绝 `rework_target: "DESIGNING"`——若验收线认定已冻结 `.jni` 自身存在契约缺陷，必须返回 `verdict: "NEED_HUMAN"`（`gate_type: "SPEC_RULING"`）停单交人工交互会话修订冻结蓝图；
  2. **落盘代码卫生归一化**：`compiler_loop.ts` 在写入 `<target_module>.jn` 及快照时统一规范化为 LF 行尾并以单个 `\n` 结尾（UTF-8 无 BOM）；
  3. **兼容保留 `"design"` 模式仅供未来二期第三方非标包实验（`Orch-Pkg-5`）或离线自动化探索使用**，官方 `library/std/` 一律禁用 `"design"`。

### 3.6 `Std-Found-5`：刷新 `jenny-coding` Skill 知识包
- 在 `Std-Found-2a` / `Std-Found-2b` 合入后，更新 [`.agents/skills/jenny-coding/SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)：
  - 增补新下沉的 4 组硬件算术内建（`mul_add` FMA、`round_ties_even`、`widening_mul`/`carrying_add`/`borrowing_sub`、`reverse_bits`、`overflowing_*`）以及类型集泛型（`<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` / `<T: Float>`）中读取 `T.BITS` / `T.MIN` / `T.MAX`、`T.default()`、`(0).as<T>()` 与关联类型扩展 Trait 的标准范式；
  - 明确写入**标准库实现性能与全英文文档纪律**：① 凡能用 `leading_zeros` / `trailing_zeros` / `count_ones` / `rotate_left` / `reverse_bits` / `widening_mul` / `mul_add` / `checked_*` / `overflowing_*` $O(1)$ 内建硬件原语表达的运算，严禁手写逐位循环或有精度损失的双次舍入乘加；② 编写 `library/std/` 下的 `.jni` 文档与 `.jn` 注释时一律使用英文（遵守 `R-Std-7`）。

---

## 4. 第二阶段：人工交互共创冻结第一批正式版 `.jni` 蓝图（4 组基础模块）

### 4.1 标准库接口（`.jni`）人工精雕四步标准流程（替代原自动 `DESIGNING`）

每一个模块域在进入 `.jn` 编码前，必须走完以下 **4 步人工交互冻结闭环**：
1. **第 1 步（域级全局接口共创）**：在交互会话中把该域全部子文件与门面 `mod.jni` 放在一起整体设计（绝不单文件割裂凑签名），一次性对齐泛型约束、扩展 Trait 点号体验、门面 `pub import` 与 `Tapestry.toml` `vis = "pkg"` 封装；
2. **第 2 步（正式版七条红线逐项过筛）**：逐函数审查 `--unchecked` 擦除安全边界、$O(1)$ / 最优渐进复杂度预算（写入蓝图契约与 `C5` 预算）、32/64 位 `isize` 边界、高强度隐藏 `jenny_test`（含 `UniqueMove` 所有权/零泄漏与四象限极值网格）以及全英文文档/注释/测试标题（`R-Std-7` 零 CJK 字符）；
3. **第 3 步（静态预检 + 负责人拍板）**：配对最小类型桩或既有原型实跑 `jenny check --gc-policy=forbid` 确认 0 错误 0 警告，交负责人审阅拍板；
4. **第 4 步（蓝图冻结入库）**：将定稿 `.jni`、`Tapestry.toml` 门面可见性与 `CHECKLIST.md`（标为 `Frozen-Blueprint`）先行提交合入 `develop`——自此 `.jni` 成为只读法律契约，再交由 `frozen_jni` 编排批次放手让模型实现 `.jn`。

### 4.2 第一批正式版（零迭代/零 `Format`/零 `BG7` 依赖）模块重构与冻结规划

| 模块组 | 包含物理单元（相对 `library/std/`） | 相比原型态的核心正式化重构动作 | 性能 / 资源硬门禁 |
| :--- | :--- | :--- | :--- |
| **组 A：核心样板组**<br>*(最先冻结并跑通)* | • `mem/mod.{jni,jn}`<br>• `cmp/mod.{jni,jn}`<br>• `math/int.{jni,jn}` (`pkg`)<br>• `math/float.{jni,jn}` (`pkg`)<br>• `math/mod.{jni,jn}` (`pub` 门面)<br>• `mod.jni`（补 `pub import std.cmp`） | 1. **`std.mem`**：补齐 32/64 位双后端留出验证与 `STD_PKG_ID` 原语边界核验，升格 `Production`；<br>2. **`std.cmp`**：补强 `min_by_key`/`max_by_key` 单次求键说明与蓝图锁、补齐尾随 LF、正式挂入 `std/mod.jni` 顶层门面；<br>3. **`std.math` 彻底去 C 后缀泛型化**：废弃 `math/int` 原型中的 19 个 `_i64`/`_isize`/`_u64` 单态重复函数，重构为覆盖**全 10 种整数**的 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` 泛型函数（`div_euclid`、`rem_euclid`、`midpoint`、`gcd`、`gcd_signed`、`lcm`、`checked_pow`、`ilog2`、`is_power_of_two`、`next_power_of_two`、`clamp`）+ `IntMathExt`/`SignedMathExt`/`UnsignedMathExt` 点号扩展 Trait；`ilog2` 与 `next_power_of_two` 强制 $O(1)$ `leading_zeros`；同批设计 `math/float`（`<T: Float>` 泛型的 `lerp` 强制走新内建 `mul_add` 单次舍入 FMA、`to_radians`/`to_degrees`、`expm1`/`ln_1p` 及数学常量）并由 `math/mod.jni` 统一显式花括号重导出，`Tapestry.toml` 中 `"std.math.int"` 与 `"std.math.float"` 收紧为 `vis = "pkg"`（同步迁移仓内引用旧 `std.math.abs_i64` 等 4 桩的测试或仅在门面保留明示弃用兼容层） | 全模块 `max_allocs = 0`；`ilog2` / `next_power_of_two` / `lerp` 步数恒定 $O(1)$ |
| **组 B：切片算法组** | • `slice/ops.{jni,jn}` (`pkg`)<br>• `slice/search.{jni,jn}` (`pkg`)<br>• `slice/sort.{jni,jn}` (`pkg`)<br>• `slice/mod.{jni,jn}` (`pub` 门面) | 1. 导出 `SearchResult`、`SliceExt<T>`（覆盖 `[]T`/`Vec<T>`/`[N]T` 只读点调用）与 `MutSliceExt<T>`（覆盖 `mut []T` 原地可写点调用）；<br>2. **剔除过渡妥协接口**：将原清单草案中强制分配 `Vec` 的 `dedup_to_vec` 替换为零分配原地去重 `dedup_in_place<T: Eq>(s: mut []T) -> isize`（返回去重后前缀长度，与切片纯视图定位 100% 正交）；<br>3. `split_at` / `copy_from_slice` / `rotate_*` 严格遵守红线 1：在函数体内确保对 `--unchecked` 无内存越界风险；`sort_unstable*` 强制 Introsort/PDQ $O(N \log N)$ 最坏复杂度且 0 堆分配 | `ops` / `search` / `sort_unstable*` 强制 `max_allocs = 0`；排序退化输入（全等/逆序/管风琴）防 $O(N^2)$ 步数门禁 |
| **组 C：哈希、随机与纯值时间组** | • `hash/mod.{jni,jn}`<br>• `rand/mod.{jni,jn}`<br>• `time/duration.{jni,jn}` (`pkg`) + `time/mod.{jni,jn}` (`pub`) | 1. **`std.hash`**：严格按已落地 `P-40 v1.1` 冻结双层协议（32 位 `Hasher.finish -> u32` / `Fnv1a32` / `fmix32` / `mix32` + 64 位 `Fnv1a64` / `SipHasher13`）；<br>2. **`std.rand`**：仅包含纯确定性算法 `Rng`、`SplitMix64`、`Xoshiro256PlusPlus`、基于新内建 **`u64.widening_mul`** 的 Lemire 无除法无模偏置区间采样 `gen_range<T: Int>` 与原地 Fisher-Yates `shuffle`（不混入依赖 `BG7` 的系统熵源）；<br>3. **`std.time`（纯值先行）**：冻结零效果 `Duration`（利用 `widening_mul` / `checked_*` 防换算溢出，带结构体 `invariant self.nanos < 1_000_000_000u32`，由 `Std-Found-2a` 修通的 `D418` 在 `jrt` + `C99` 双端强核验；宿主时钟 `Instant`/`SystemTime` 明确留待 `BG7` 后扩充） | 全组 `max_allocs = 0`；`Duration` `invariant` 双后端违例必拦 |
| **组 D：二进制与文本编解码组** | • `codec/hex.{jni,jn}`<br>• `codec/base64.{jni,jn}`<br>• `codec/varint.{jni,jn}`<br>• `codec/mod.{jni,jn}` | 三级子模块隔离同名 `encode`/`decode`；每个子模块同时提供零分配缓冲写入版 `encode_into` / `decode_into(..., dst: mut []u8) -> isize ! *Error`（函数体内硬检查 `dst.len()` 不足返 `OutputBufferTooSmall`，绝不依赖可擦除 `requires`！）与拥有型 `String` / `Vec<u8>` 便捷包装版 | `*_into` 与 `varint` 强制 `max_allocs = 0` |

---

## 5. 第三阶段：`frozen_jni` 模型盲写生产与正式版金集沉淀

1. **样板间验收先行（组 A）**：
   - 在组 A（`mem` + `cmp` + 泛型 `math`）的 `.jni` 人工冻结入库后，启动首张 **`frozen_jni` 生产批次**；
   - 验证点：① 廉价快模型在已冻结泛型 `.jni` + 刷新后 `full_skill` 下能否一次写出 $O(1)$ `leading_zeros` 版泛型 `std.math`；② `std_test` 双后端（`jrt` + `C99` 64/32 位）与 `C5` `max_allocs = 0` 硬门禁全绿；③ 替换/废弃旧单态 `math/int` Pilot 原型语料，重新导出首份 **`Production` 级洁净 SFT / DPO 金集**，并将组 A 在 `CHECKLIST.md` 正式升格为 **`Production`**。
2. **组 B → 组 C → 组 D 滚动推进**：
   - 样板组 A 达标后，按“人工精雕冻结一组 `.jni` → `frozen_jni` 编排器放手跑一组 `.jn` + 双后端独立验收”的节奏滚动完成组 B（`std.slice`）、组 C（`std.hash` / `std.rand` / `Duration`）、组 D（`std.codec`）。

---

## 6. 延后模块硬门禁表（地基未到位前严禁抢跑）

以下模块在 `v0.3` `M0.3.1`（[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)）对应语言/运行时底座验收合入前，**禁止冻结 `.jni` 或启动编码**，从源头杜绝过渡废接口：

| 暂缓模块域 | 必须先到位的 `M0.3.1` 硬地基 | 为什么要等（若提前抢跑会留下的架构债务） |
| :--- | :--- | :--- |
| **`std.collections`**<br>（`BitSet`、`VecDeque`、`BinaryHeap`、`FlatMap`、`HashMap`、`HashSet`、`LruCache`） | **`P-23`（`iter fn` 借用遍历）+ `P-39`（`into_iterate` 消费遍历 + `InlineBuf<T, N>`）** | 若不等迭代协议就冻结接口，所有容器都无法支持 `for x in map/deque`，被迫暴露 `keys_to_vec()` 等堆分配妥协接口；等 `P-23`/`P-39` 落地后可一步到位设计标准迭代 + 万步有状态 C99 ASan 差分 Fuzz |
| **`std.str` / `std.fmt` / `std.path`** | **`P-06 v2`（$2 \times 2$ 字符串与插值 + `FmtWrite` + `Display`/`Debug` + $O(1)$ 零拷贝 `StringBuf`）+ `P-23`（借用迭代）** | ① 避免在 `std.str` 先造一个 `Vec<u8>` 二次拷贝的过渡 `StringBuilder` 再被 `P-06 v2` 预置 RC 头的 `StringBuf` 推翻；<br>② 让 `std.fmt` 直接按 `FmtWrite` + `Display`/`Debug` + 强类型格式包装器一步到位定型（联动 `P-39` `InlineTextBuf<N>` 与 `std.io.Write`）；<br>③ 让 `split`、`lines`、`split_whitespace`、`path.components` 一步到位做成零分配惰性迭代器，彻底取消 `*_to_vec` |
| **`std.io` / `std.fs` / `std.net` / `std.env` / `std.process` / `std.time`（时钟）** | **`P-02 v3.2`（`FFI-1`～`4`、`C02 → R18`）+ `BG7`（跨平台同步宿主 OS PAL，`jrt` + `libjenny_rt` 双端）** | 现行 5 个模块均为 `Stub` 假桩；等 `FFI` 与同步 OS PAL 落地后，直接一次性设计真实的 `Read`/`Write` 流、`File`、阻塞 `TcpStream`/`TcpListener`/`UdpSocket`、`Instant`/`SystemTime` 与结构化 `Command` 并彻底拔除全部假桩 |

### 6.1 `P-06 v2`（字符串字面量与流式格式化）拍板重构基线（供独立提案修订与 `M0.3.1` 落地对齐）

为在启动 `P-06 v2` 提案修订时保持 100% 零偏差，将 2026-12-09 逐项对齐确认的设计决策冻结如下：

1. **$2 \times 2$ 正交字符串字面量与 `{expr}` 零暗语插值**：
   - **`"..."`**：单行字符串，开启 `\` 转义（`\\` `\"` `\'` `\n` `\t` `\r` `\0`），静态类型为 `literal`；
   - **`` `...` ``**：单行与多行统一的免反斜杠转义字符串（`\`、`"`、`'` 原样保留；字面反引号写为双反引号 **```` `` ````**，单字符前瞻 LL(1) 无回溯：空串为 ```` `` ````，单反引号串为 ```` ```` ````）。单行原样保留全部空白；多行块（起始 `` ` `` 后仅空白直达换行、闭合 `` ` `` 独占一行）在编译期剥离首尾定界换行，并以**闭合 `` ` `` 所在列**为基准剥离每行公共缩进（闭合 `` ` `` 顶第 0 列即零剥离），静态类型为 `literal`；
   - **`f"..."` 与 `` f`...` ``**：编译期表达式插值字面量。两种引号的转义/缩进规则与无 `f` 版严格一致，串内以 **`{expr}`** 嵌入标准 Jenny 表达式（字面 `{` 与 `}` 统一写为 **`{{`** 与 **`}}`**；无插值槽时退化为 `literal`），**彻底废除 `str.fmt(...)` 伪方法变参宏与 `{:06x}` 字符串内嵌暗语子语言**；
   - **`.jni` 围栏兼容说明**：[`compiler/src/frontend/fence_extractor.ts`](../../../compiler/src/frontend/fence_extractor.ts) 仅在整行仅有 `>= 3` 个反引号时闭合 Markdown 围栏，常规 `` `...` `` 与 ```` `` ```` 完全兼容（若 `.jni` 测试串某行恰好仅有纯反引号，按 CommonMark 将外层围栏扩为更多反引号即可）。
2. **`FmtWrite` 流式汇聚口、零拷贝 `StringBuf` 与强类型格式包装器**：
   - **汇聚协议**：定义 `FmtError { CapacityExceeded, SinkFailed }` 与 `FmtWrite { fn write_str(mut self, s: str) -> void ! FmtError ... }`；格式化方法统一接收 `out: mut dyn FmtWrite`（16B 栈借用胖指针，调用点零堆分配隐式擦除，且保持上层 `Display`/`Debug` 自身满足 `dyn` 对象安全）；
   - **三端汇聚**：① `StringBuf`（底层预置 [`R02 §3.2`](../../design/specs/reference/02_type_system.md) `ptr - 8` `{ rc: u32, hash_cache: u32 }` 头并按目标字长 $W = 8P$ 维护 `is_ascii` 位，同时支持 $O(1)$ `as_str(self) -> str` 与 $O(1)$ `into_string(own self) -> String` 零拷贝冻结，正式统一取代 `P-36` 基于 `Vec<u8>` 二次拷贝的 `StringBuilder`；`f"..." -> String` 主路径按静态字面量长+槽位预估容量单次分配并冻结，对外无 `! FmtError` 负担）；② `InlineTextBuf<const N: isize>`（基于 `P-39` `InlineBuf<u8, N>`，纯栈 0 堆分配，超容返 `FmtError.CapacityExceeded`）；③ `std.io.Write` 流适配器及 `fmt.write(mut out, f"...")` 编译期流式直写下沉（0 中间 `String` 分配）；
   - **强类型零分配包装器（`std.fmt`）**：以返回栈上 `TrivialCopy` 包装值（均实现 `Display`）的函数/扩展方法承载格式控制——如 `fmt.hex(n)`、`fmt.hex0(n, width)`、`fmt.hex_upper(n)`、`fmt.bin(n)`、`fmt.fixed(x, prec)`、`fmt.exp(x, prec)`、`fmt.pad_left(v, w, ch)`、`fmt.join(slice, sep)`（流式直写零中间分配）、`fmt.debug(v)`（在插值槽显式桥接 `Debug`），内建与用户自定义类型完全平权。
3. **`Display` 与 `pub`-only `Debug` 双特征分离**：
   - **方法名错开**：遵守 [`R03 §1.5 IT-4(d)`](../../design/specs/reference/03_traits_and_generics.md) 同类型双 Trait 同名方法 `E0317` 禁令，`Display` 方法定为 `fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError`，`Debug` 方法定为 `fmt_debug(self, out: mut dyn FmtWrite) -> void ! FmtError`；
   - **`Display`（业务/协议规范文本）**：内建标量、`str`/`String`/`literal`（无引号原样输出）、全体 `error` 与 `AnyError`（自动委托 [`R04 §1.1`](../../design/specs/reference/04_errors_and_effects.md) 错误链格式 `outer: inner`）内建满足；**用户名义 `struct` / `enum` 绝不自动合成 `Display`**，仅在具备明确文本语义时由用户显式 `impl Display`；
   - **`Debug`（诊断/测试结构自省，仅输出 `pub` 字段的自动合成）**：标量、字符串/字符（带引号与转义）、数组/切片/元组/可空/结果及内建容器内建满足；对未显式编写 `impl Debug` 的**所有名义 `struct`**，只要其**全体 `pub` 字段**类型递归满足 `Debug` 即零注解自动合成 `Debug`，且**仅输出 `pub` 字段**（自动跳过非 `pub` 私有字段，存在隐藏私有字段时尾随 `, ..` 提示——既根除私有口令/内部句柄泄漏，又避免私有不可 `Debug` 字段阻塞外层结构体合成）；`enum` 在全体变体载荷类型满足 `Debug` 时自动合成；用户显式编写 `impl Debug for T` 即覆写自动合成。

---

## 7. 进度对账与下一阶段立即执行排期（2026-12-11 更新）

### 7.1 第一阶段前置地基（6/6 全部验收合入 ✅）

1. **`Std-Found-1`（✅ 已验收合入 `d0fbcd81`）**：[`docs/rules/std_production_bar.md`](../../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）、纯英文 [`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md) 四级标签、`__jn_mem_*` 仅 `STD_PKG_ID === "std"` 可见；
2. **`Std-Found-4`（✅ 已验收合入 `28ecf88b`）**：编排器 `blueprint_mode: "frozen"`（`frozen_jni` 仅盲写 `.jn`、锁死 `.jni` 零改动）与 `.jn` 尾随 LF 归一化；
3. **`Std-Found-2a`（✅ 已验收合入 `9fc55e8e`）**：根治 `D414`～`D418`、`D421`、`D440`～`D442` 并退役编译器最后一项 `T21`；
4. **`Std-Found-2b`（✅ 已验收合入 `094d748b`）**：[`P-42 v1.1`](../../design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md) 4 组 76 处硬件算术原语 + C99 `__builtin_*` 统一收口至 `runtime/c99/rt_core.h` §7；
5. **`Std-Found-3`（✅ 已验收合入 `4918bbb4`）**：`tools/std_test/` 落地 `C6`（C99 64/32 位 + ASan/UBSan + `--rt-audit=alloc`）、`C5`（文档顶可声明 `max_allocs`/`max_step_ratio` 硬预算）与 `R-Std-7` 零 CJK 门禁（附注：远程 `aarch64` 缺 32 位工具链，模块升格 `Production` 时须在支持真 32 位的宿主如本机 Windows Clang 上验真 `--c99-bits32 on`；工具侧登记 `T23`/`T24` 待后续退役）；
6. **`Std-Found-5`（✅ 已验收合入 `999f8cdf`）**：刷新 [`.agents/skills/jenny-coding/`](../../../.agents/skills/jenny-coding/SKILL.md) 全部三份文件，同步 `P-42`、类型集泛型、`R-Std-1`～`7` 与 `std_test` 新门禁。

### 7.2 下一阶段立即执行（当前焦点）

1. **启动第二阶段组 A（样板间）**：在人工交互会话中整体共创并冻结 **`std.mem` + `std.cmp` + 泛型 `std.math`（`int`/`float`/`mod`）** 全英文 `.jni` 蓝图（先入库冻结并核验 `Tapestry.toml` `vis = "pkg"` 与 `CHECKLIST.md` `Frozen-Blueprint`）；
2. **首张 `frozen_jni` 生产批次**：将组 A 冻结蓝图交由编排器 `frozen_jni` 盲写 `.jn`、跑通双后端（含本机 Windows `--c99-bits32 on` 真 32 位验真）与 `C5` `max_allocs = 0` 硬门禁，升格首批 **`Production`** 模块并导出首份正式版洁净语料；
3. **滚动推进组 B → 组 C → 组 D**（`std.slice` → `std.hash`/`std.rand`/`std.time/duration` → `std.codec`），同时推动 [`P-06 v2`](../../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) 评审拍板以衔接 `M0.3.1` 后的第二批正式版。
