# 编译器架构巩固、定向重构与 `v0.3`/`v0.4` 前置排雷执行计划

- **状态**：📋 **草案待用户审阅拍板（含 3 项决策 `REF-Q1`～`Q3`；拍板前不修改编译器源码、现行规范与主线排期）**；2026-12-09 `claude-code` 评审意见见[附录 A](#附录-a评审意见2026-12-09claude-code)（4 项须修改后再拍板）
- **制定日期**：2026-12-09
- **起草 Agent**：`agy-design`
- **基线提交**：`develop` @ `bb6373c6`（`M0.2.3` C99 原生后端 Linux 已验收、Windows `x64`/`i686` 真 32 位补测与 `T-20261209-v0-2-exit-check` 总出口验收在途）
- **协同与上位计划**：
  - 标准库前置地基与第一批正式版：[`2026-12-08_std_foundation_remediation_plan.md`](./2026-12-08_std_foundation_remediation_plan.md)（`Std-Found-1`～`5`、`P-42`、`P-06 v2`）
  - `v0.3` 入口 C FFI 与容器底座：[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)（`FFI-1`～`4`、`P39-1`～`2`）
  - `v0.3` 路线图（含 `P-18`、`P-23`、`M0.3.3` 静态消检与动态字典）：[`docs/roadmap/roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)
  - 远期 Wasm 托管运行时草案：[`docs/design/tools/wasm_runtime_architecture_design.md`](../design/tools/wasm_runtime_architecture_design.md)
  - 历史纯结构拆分零回归范式：[`archive/decl_check_split_design.md`](./archive/decl_check_split_design.md)（`FC-1`～`FC-4`）

---

## 1. 实测健康诊断与重构原则

### 1.1 `develop` 提交态代码健康实测基线（2026-12-09）

对 `compiler/src`、`compiler/runtime`、`compiler/tools`、`runtime/c99` 共 **202 个非生成文件（159,087 行）** 执行静态扫描、TS AST 循环依赖检测、近 100 次提交变更频次统计与 [`patch_census.py`](../tests/patch_census.py) 普查，结论为 **“骨架健康、纪律极强，但已到达定向拆巨石与补 Seam 的临界点”**：

| 维度 | 实测基线 | 诊断结论 |
| :--- | :--- | :--- |
| **类型与代码卫生** | `: any` = **0**、`as any` = **0**、`@ts-ignore` = **0**、`TODO/FIXME` = **0**；`tsc --noEmit` **19.3s** 0 错 | 🟢 底座洁净，无需大推倒 |
| **纯 C 运行时 `runtime/c99/`** | 14 文件 **7,618 行**（最大 `rt_gc.c` 2,449 行），**0 `goto`、0 `TEMP/TODO`** | 🟢 全仓最健康，仅需 1 处 3 行 `#if` 解锁 `wasm32` |
| **运行期值循环（TS AST）** | `compiler/src/` 仅 **2 处**（`call_sig <-> synth` 语言级互递归；`c99/emit_{expr,stmt,domains}` 三角循环） | 🟡 需打破 C99 三角值循环，防止 `v0.3` 蔓延 |
| **高变更巨石文件** | `jrt.ts`（**11,293 行 / 22 次改动**）、`gen.ts`（**7,217 行 / 19 次**）、`ownership_checker.ts`（**5,768 行 / `K=22, S=28`**）、`c99/emit_expr.ts`（**5,029 行 / 15 次**）+ `emit_stmt.ts`（3,046 行） | 🔴 `v0.3` 新特性将正面灌入这 4 处，须先拆层留 Seam |
| **巨型嵌套闭包单函数** | `mono.ts` `collectMonoProgram`（**1,703 行**）、`gc_roots.ts` `lowerModuleRoots`（**1,258 行**）、`gc_cycle_graph.ts`（953 行）、`resolver.ts`（907 行）、`gc_guards.ts` `analyzeGcGuards`（890 行）、`layout.ts` `lowerInternal`（759 行） | 🔴 难以独立单测，且即将承接 `InlineBuf` 第 6 类根、`@repr(C)` 布局、静态消检 |
| **三端裂隙与在用 `TEMP`** | 全仓仅 **3 项**在用临时措施（`T20`→`D413`、`T21`→`D414`、`T22`→`D424`）+ `D412`（CTFE 三份实现）+ `D190`（算符无 `implId`）+ `borrow_cfg/build.ts` 7 个模块全局变量 | 🟠 直接拦路 `P-06 v2`、`P-39`、`P-18`、`P-02` |
| **算法复杂度隐雷** | [`D393`](../ledger/compiler.md#d393)（`solver.ts` 左深链 $O(N^3)$）、[`D420`](../ledger/compiler.md#d420)（多态递归 3 分支超 120s 不终止） | 🟡 需在 `std v1` 量产前压平 |
| **监控盲区与过期地图** | `patch_census.py` 漏扫 **2.7 万行**（`backend/c99/`、`lower/{abi,cleanup,layout,mono}.ts`、`verify/{gc,arena}/`）；[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) 仍停留在 2026-11-11（4.8 万行） | 🟠 拖累全部后续 Agent 定位精度与质量守卫 |

### 1.2 四条重构铁律（防范围蔓延与防连环返工）

1. **纯结构拆分切片与行为/清债切片严格分离**：纯结构拆分（`Ref-2`、`Ref-3`、`Ref-4b`、`Ref-5a`）必须满足 **`impact_scan` 四类差异全 0、全量 `regress` 50/50 零语义漂移、零 `export ... from` 转发壳**（严格复刻 [`decl_check_split_design.md`](./archive/decl_check_split_design.md) `FC-1`～`FC-4`）；清 `TEMP`、修算法雷与行为收敛单独切片（`Ref-1`、`Ref-4a`），绝不混改。
2. **严守 `jrt` 独立审计预言机原则（`E43`）**：`jrt.ts` 与 `backend/js/gen.ts` 只做机械模块拆分与清理反向 `verify/` 白名单，**绝不**去复用 `backend/lower/mono.ts` 或 C99 代码生成逻辑，确保双后端黄金差分（`E50`）持续具备独立抓错能力。
3. **不碰健康的 `runtime/c99/` 主体**：仅在 `Ref-0` 做 `rt_stack.c:17` 一处 3 行 `#if` 头文件排雷，不做冗余重构。
4. **精准卡位排雷，不拖慢 `v0.3` 主线**：每一刀重构只清理**已排期下游特性必然撞上的真地雷**，并与 `Std-Found` / `M0.3.1` 热点文件错峰或串行衔接。

---

## 2. 后续工作 $\rightarrow$ 编译器暗雷全景映射表（为什么必须现在排）

| 即将开展的后续工作 | 将正面撞上的编译器暗雷（实测依据） | 不排雷的直接后果 | 对应排雷切片 |
| :--- | :--- | :--- | :---: |
| **① `Std-Found-2a`/`2b`（`P-42` 硬件算术）与第一批正式版 `std`**（泛型 `math`/`slice`/`hash`/`rand`/`codec`） | • `D414`/`T21`（`verify`/`jrt` 未接中立层关联投影归约）与 `D421` 同源；<br>• `P-42` 元组返回内建 `(Self, Self)` / `(Self, bool)` 触及 1,703 行 `mono.ts`；<br>• `D393`（$O(N^3)$）/`D420`（多态递归卡死）威胁标准库复杂泛型表达式；<br>• `compiler_architecture_guide.md` 过期 + `patch_census.py` 盲区 | `std.math` 泛型化反复踩三端分叉；标准库或 AI 盲写代码触发编译超时；编排 Agent 改 C99 时无架构地图且补丁指标失明 | **`Ref-0`**<br>**`Ref-1`**<br>**`Ref-4a`** |
| **② `P-39 v1.2`（`InlineBuf<T, const N>` + `into_iterate`）与 `P-18 v3`（枚举判别值 `= ConstExpr`）** | • `D412`：编译期整型常量求值三份平行实现（`ctfe.ts` / `gen.ts` / `type_id.ts`）；<br>• `gc_roots.ts` `lowerModuleRoots`（1,258 行单函数）将新增**第 6 类活前缀 `[0, len)` GC 复合根**；<br>• `ownership_checker.ts`（5,768 行，`K=22`）+ `borrow_cfg/build.ts`（7 全局变量）将承接 `yield own` 与提前退出残余析构 | `InlineBuf<T, N>` 与 `enum : u8 = K + 1` 在前端/`jrt`/C99 算错常量长度；硬塞第 6 类复合根极易漏根；`ownership_checker` 重演 8 轮返工不收敛 | **`Ref-1`**<br>**`Ref-2`**<br>**`Ref-4b`** |
| **③ `P-02 v3.2`（`FFI-1`～`4`：`raw T`、`@repr(C)` `union`/位域、`FfiLoan`、`ForeignShadowArena`、`@export_c`）** | • `ownership_checker.ts`（`K=22, S=28`）将新增 `FfiLoan` / `FlowImpl.ffiLoanRet` / `Temp_ffi` 三条追踪轴；<br>• `layout.ts` `lowerInternal`（759 行）+ `T20`(`D413`) + `T21`(`D414`) 将叠加 `@repr(C)` 联合体/位域/对齐规则；<br>• `c99/emit_expr.ts`（5,029 行 + 三角值循环）将叠加 `import c`/`@export_c`/回调防火墙；<br>• `jrt.ts`（11,293 行）将叠加 7 类故障 `ForeignShadowArena` | `ownership_checker.ts` 突破 7,000 行失控；`@repr(C)` 与 `T20` 布局双口径互相打架；`c99/emit_expr.ts` 飙升至 7,000+ 行；`jrt.ts` 飙升至 14,000+ 行 | **`Ref-1`**<br>**`Ref-2`**<br>**`Ref-3`**<br>**`Ref-4b`**<br>**`Ref-5a`** |
| **④ `P-06 v2`（$2 \times 2$ 字符串插值 + `FmtWrite` + 零拷贝 `StringBuf` + `pub`-only `Debug` 自动合成）** | • `T22`（`D424`：`compat.ts:177` 对 `heap T -> dyn Trait` 漏挂 `ToDyn`）与 `T20`（聚合含栈 `dyn` 布局双口径）正撞高频 `out: mut dyn FmtWrite` 擦除；<br>• `mono.ts`（1,703 行）与 `c99/emit_expr.ts`（5,029 行）将承接 `f"..."` 流式直写下沉与 `Debug` 自动合成 | `mut dyn FmtWrite` 擦除在 `heap`/聚合包装器路径集中爆错；流式插值代码生成塞入 5K 行巨文件难以维护 | **`Ref-1`**<br>**`Ref-3`**<br>**`Ref-4b`** |
| **⑤ `M0.3.3`（静态检查消除 `E-2`/`E-3` + Arena 消检 + `P-11` `restrict` + `R03 §3.2` 动态字典）** | • [`backend/js/arena_elide.ts`](../../compiler/src/backend/js/arena_elide.ts)（2,318 行）仍躺在 `backend/js/` 下，C99 受 `E43` 限制无法复用；<br>• `backend/lower/gc_guards.ts` `analyzeGcGuards`（890 行单函数）缺少消检插入点 | C99 被迫重抄第二份 2,300 行 Arena 消检器，破坏双后端消除等价真值源；GC `E-2`/`E-3` 消除无干净 Pass 边界 | **`Ref-4b`** |
| **⑥ 远期 `v0.4`（`C01` 无栈异步帧）与 `jenny-rt` Wasm 托管运行时** | • [`runtime/c99/rt_stack.c:17`](../../runtime/c99/rt_stack.c#L17) 非 `_WIN32` 无条件 `#include <sys/mman.h>`，32 位实际走分块帧栈却阻塞 `wasi-sysroot` 零改动编译；<br>• `borrow_cfg/build.ts` 7 个模块全局变量、`gen.ts` 反向 `verify/` 白名单与 `D190` 算符无 `implId` 制约并发编译与异步帧降级 | `wasm32` 编译每次需要手工传 `-D_WASI_EMULATED_MMAN` 绕过；`v0.4` 多线程/异步帧叠加在带全局状态的旧管道上易出隐式串态 | **`Ref-0`**<br>**`Ref-2`**<br>**`Ref-5b`** |

---

## 3. 全局执行拓扑与跨线防撞排期

```mermaid
flowchart LR
    V02["v0.2 出口验收合入\n(T-20261209-v0-2-exit-check)"]

    subgraph WaveR0 ["波次 R0：守卫、地图与三端清零 (P0 · 立即启动)"]
        direction TB
        R0["Ref-0: 架构地图刷新 + patch_census 补盲\n+ SemaDiagnostic 迁出 + rt_stack.c Wasm 排雷\n+ Windows regress 5 脚本修平"]
        R1["Ref-1: 三端裂隙与 TEMP 归零\n(关 D424/T22 + D412 CTFE 收敛\n+ D414/T21 + D413/T20 + D419)"]
        R0 --> R1
    end

    subgraph StdTrack ["并行/交错：Std-Found 清障线"]
        direction TB
        SF4["Std-Found-4\n(frozen_jni 编排器 · 零冲突并行)"]
        SF2A["Std-Found-2a\n(D415~D418 + D421 + N1~N3)"]
        SF2B["Std-Found-2b\n(emit_builtin 硬件指令 + P-42)"]
        SF35["Std-Found-3/5 + 首批正式版 std"]
        SF2A --> SF2B --> SF35
    end

    subgraph WaveR1 ["波次 R1：高变更巨石拆层与性能排雷 (P1 · 抢在 M0.3.1 前)"]
        direction TB
        R4A["Ref-4a: 算法性能排雷\n(关 D393 O(N^3) + D420 多态递归定界)"]
        R2["Ref-2: ownership_checker 拆层 (K:22->0)\n+ borrow_cfg/build.ts 去 7 全局变量"]
        R3["Ref-3: c99/emit_expr 拆薄\n+ 打破 emit_{expr,stmt,domains} 三角循环"]
        R4B["Ref-4b: backend/lower 巨函数拆解\n(mono/gc_roots/gc_guards/layout)\n+ arena_elide 平移至 lower/"]
        R4A --> R2
        R3 --> R4B
    end

    subgraph WaveR2 ["波次 R2：预言机与 JS 生成器瘦身 (P2 · 抢在 FFI-2 前)"]
        direction TB
        R5A["Ref-5a: jrt.ts (11.3K) 纯结构模块化拆分\n(抢在 ForeignShadowArena 前)"]
        R5B["Ref-5b: gen.ts (7.2K) 拆分 + impl_pat 下沉 sema/\n+ 清 E43 白名单 + 关 D190"]
        R5A --> R5B
    end

    M031["v0.3 M0.3.1 全面起跑\n(FFI-1~4 + P39-1~2 + P-06 v2 + P-18)"]

    V02 --> R0
    V02 --> SF4
    R1 --> SF2A
    R1 --> R4A
    SF2B --> R3
    R2 ==> M031
    R4B ==> M031
    R5A -.-> M031
    SF35 -.-> M031
```

**热点文件防撞规则（三条硬约束）**：
1. **`Std-Found-4`**（纯 `tools/orchestrator/`）与 **`Ref-0` / `Ref-1`** 零文件重叠，可完全并行；
2. **`Ref-1`**（`sema/type_subst.ts`、`compat.ts`、`ctfe.ts`）与 **`Std-Found-2a`**（`D421`、`D415`～`D418`）共享 `sema/type_subst.ts` 与 `decl_check/`，按 `Ref-1 → Std-Found-2a` 串行（或按 `REF-Q2` 合并 `D414`）；
3. **`Ref-2`**（纯 `verify/ownership*` + `verify/borrow_cfg/build.ts`）与 **`Std-Found-2b`**（`library/builtin/scalars.jni` + `backend/c99/emit_builtin.ts` + `jrt.ts`）**零文件重叠，可并行执行**；**`Ref-3` / `Ref-4b`** 紧接 `Std-Found-2b` 合入后串行，确保抢在 `M0.3.1`（`FFI-1`～`4`、`P39-1`～`2`、`P-06 v2`）前完成 C99 与降级层拆层。

---

## 4. 七个切片详细规格（`Ref-0` ～ `Ref-5b`）

### 4.1 `Ref-0`：监控补盲、AI 架构地图刷新、跨平台门禁修平与 Wasm 排雷（P0 · 轻量工具与文档单）

- **切片类型**：基础设施加固 + 极小局部排雷（**零语言语义变化**）
- **第 0 步设计卡**：否（改动点全部明确且彼此独立）
- **核心交付**：
  1. **刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)**（✅ **已于 2026-12-09 随本计划草案同步完成**）：按现行 159K 行实测重写全链路架构图与大文件行号地标，补齐 `verify/decl_check/solver.ts`、`verify/gc/`、`verify/arena/`、`backend/lower/`（8 文件）、`backend/c99/`（12 文件）、`runtime/c99/`（14 文件）及 `E40`–`E50` 守卫说明，并清零旧卷号标签；
  2. **补齐 [`docs/tests/patch_census.py`](../tests/patch_census.py) 盲区**：将 `backend/c99/*.ts`、`backend/lower/{abi,cleanup,layout,mono}.ts` 与 `verify/{gc,arena}/*.ts` 纳入默认扫描列表（按目录动态扫描，同 `decl_check_split_files` 机制，避免后续新增子模块再次漏扫）；
  3. **拔出 `SemaDiagnostic` 消除上游反向类型依赖**：将 `SemaDiagnostic` 定义迁至 `compiler/src/diagnostics/sema_diag.ts`（`ownership_checker.ts` 仅导入使用，不留转发壳），斩断 `decl_check/context.ts`、`syntax_checker.ts`、`type_wellformed.ts` 等 9 个上游模块反向 import `ownership_checker.ts`；
  4. **Wasm 托管运行时前置排雷（3 行）**：[`runtime/c99/rt_stack.c:17`](../../runtime/c99/rt_stack.c#L17) 将 `#include <sys/mman.h>` 收进 `#if (JN_PTR_BITS == 64) && !defined(JENNY_RT_FORCE_CHUNKED_FRAME_STACK)`，使 `wasi-sdk` 无需任何 `-D_WASI_EMULATED_MMAN` 即可零修改编通全套 `runtime/c99/`；
  5. **修平 Windows 本地 `regress.ts` 5 处脚本兼容断口**：① `E12`（`spec_audit_tests.ts` Windows 目录链接用 `"junction"`）；② `E31`（`typed_core_tests.ts` 相对路径归一 `/`）；③ `E37`（`state_scan.ts` `ts.createProgram` 与 `srcDir` 统一 `/`）；④ `E38`（`check_perf_guard.ts` 路径反斜杠转义修复）；⑤ `E49`（`tests/c99/*.ts` 在 `win32` 补 `.exe` 可执行后缀）。
- **独立归档配套（另提 1 笔纯 `docs(archive)` 提交，不与代码混提）**：按 [`archive_sop.md`](../rules/archive_sop.md) 将 [`docs/ledger/compiler.md`](../ledger/compiler.md) 已验收的 18 条条目迁入 [`compiler_archive.md`](../ledger/compiler_archive.md)，并将已完结的 `2026-12-07_m0_2_3_c99_backend_plan.md` 与 `2026-12-08_c99_3_remediation_plan.md` 归档至 `docs/plan/archive/`。
- **不做什么**：不改任何类型推导、借用检查或代码生成逻辑。
- **验收标准**：Linux + Windows 双平台 `regress.ts` **50 / 50 全绿**、`impact_scan` 0 变化、`docs_audit` 0 断链、`wasi-sdk`（若有）或 Linux/Windows `E48` 13/13 零警告。

---

### 4.2 `Ref-1`：三端平行真值收敛与在用 `TEMP(T20/T21/T22)` 全清零单（P0 · Seam 加深与清债）

- **切片类型**：三端语义 Seam 统一 + 退役全部 3 项在用临时措施
- **第 0 步设计卡**：**是**（核对 `sema/const_eval.ts` 整型子集范围、关联投影三端接入点与 `D413` 拍板口径）
- **核心交付**：
  1. **退役 `T22` / 关闭 [`D424`](../ledger/compiler.md#d424)**（排雷 `P-06 v2` `mut dyn FmtWrite`）：在 [`compiler/src/verify/decl_check/compat.ts`](../../compiler/src/verify/decl_check/compat.ts) 对 `heap T -> dyn Trait` 兼容判定统一挂接 `ToDyn` 隐式转换链（与 `arena`/`gc` 对称），删除 `backend/lower/mono.ts:1403` 与 `backend/c99/emit_expr.ts:433,444` 的 `// TEMP(T22)` 补偿分支；
  2. **关闭 [`D412`](../ledger/compiler.md#d412) + [`D419`](../ledger/compiler.md#d419)**（排雷 `P-39` `InlineBuf<T, const N>` 与 `P-18` 枚举判别值）：在中立层建立唯一编译期整型常量求值入口 `sema/const_eval.ts`（受 `E43` 中立层双向守卫，按 `DeclKey` 解析模块常量以同步根治 `D419` 同包双模块同名 `const K` 误报 `E0344`），让 `verify/decl_check/ctfe.ts` 整型子集、`sema/type_id.ts`、`backend/js/gen.ts#evalConstExpr` 与 `backend/lower/` 四端共享同一真值源；
  3. **退役 `T21` / 关闭 [`D414`](../ledger/compiler.md#d414)**（衔接 `Std-Found-2a` `D421`）：将 `verify` 与 `jrt` 接入中立层具体关联类型投影归约器（`sema/type_subst.ts`），使 `sizeof`/`alignof`/`typeid<Holder.Item>()` 三端按目标类型统一求值，移除 `sema/type_id.ts:697` `// TEMP(T21)` 临时标注（保留未归约时的防御性失败关闭兜底）；
  4. **退役 `T20` / 关闭 [`D413`](../ledger/compiler.md#d413)**（按 `REF-Q1` 拍板，排雷 `FFI-3` `@repr(C)` 布局与 `P-06 v2`）：统一聚合字段内栈 `dyn` 视图的 `sizeof`/`alignof` 口径，删除 `TypeQueryContext.allowStackDynInAggregate` 开关及 5 处 `// TEMP(T20)` 标记。
- **不做什么**：不提前改 `P-39` / `P-18` / `P-06 v2` 新语法；不扩单至浮点/字符串 CTFE（非 `D412` 范围）。
- **验收标准**：`git grep "TEMP(T"` 在 `compiler/` 下为 **0 处**；`docs/ledger/compiler.md` 临时措施在用数归零；新增三端对拍语料覆盖 `D424`/`D412`/`D419`/`D414`/`D413`；4 刀撤回变异必红；`E1`–`E50` 全绿、`E43` 0 违规。

---

### 4.3 `Ref-2`：`verify/ownership_checker.ts` 按职责拆层与 `borrow_cfg/build.ts` 消除全局状态（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化，`impact_scan` 四类差异全 0）**
- **前置与并行**：抢在 `FFI-2`（`FfiLoan`）与 `P39-2`（`yield own`）之前；可与 `Std-Found-2b` 并行
- **第 0 步设计卡**：**是**（复刻 [`decl_check_split_design.md`](./archive/decl_check_split_design.md)，用 TS AST 实测 22 个可变字段的读写矩阵、给出子模块分层 DAG 证明、显式上下文上限与每段搬迁序）
- **核心交付**：
  1. **显式上下文 `OwnershipCtx`**：将 `Checker` 类现有的 **22 个可变私有字段**（`stack`/`flow`/`loops`/`curFn`/`curRet`/视图冻结表等）按 `in` / `ledger` / `state` / `cache` 分组收敛，消除类侧信道状态（目标 `ownership` 目录 `patch_census` **`K: 22 → 0`**）；
  2. **按职责拆分为 `compiler/src/verify/ownership/` 6～7 个严格 DAG 子模块 + 薄编排入口 `ownership_checker.ts`**：
     - `context.ts`（`OwnershipCtx`、存储分类 `classify`、`Binding` 帧栈操作）
     - `origin.ts`（`Origin` 溯源、`erasedOrigin`、`E0207` 视图逃逸与 `checkRetView` —— **预留 `FFI-2` `FfiLoan` / `ffiLoanRet` 扩展 Seam**）
     - `freeze.ts`（视图冻结锁 `frozenPlace`/`E0202`、同根写入冲突、预约冲突 `reserveConflict`）
     - `move.ts`（`ownPlace`、`E0201`/`E0211`/`E0214`、绑定/赋值状态迁移 —— **预留 `P39-2` `yield own` 扩展 Seam**）
     - `call.ts`（`callApply`、`applyCallAbsorb`、`checkArg`、`checkCall`、`checkCallModes`）
     - `flow.ts`（`checkFn`、`checkBranch`、`checkLoop`、`checkExpr` 控制流主干）
     - 保持严格无环 DAG（0 新增循环依赖），不留转发壳、不留同名重复定义；
  3. **消除 [`verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) 7 个模块级全局变量**：将 `opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq` 封装为显式 `BorrowCfgBuildCtx`，并从 [`state_reset.ts`](../../compiler/src/state_reset.ts) 移除对应 7 项登记（`E37` 守卫实测通过）；
  4. 同步扩展 `patch_census.py` 动态扫描 `verify/ownership/*.ts`。
- **不做什么**：严禁借机修改任何借用/移动诊断判定规则或修复 `ownership` Minor 缺陷（保持 `impact_scan` 严格 0 差异）。
- **验收标准**：`impact_scan` 四类差异全为 **`0`**；`E1`–`E50` 全绿 + `E16x` 交叉校验 0 差异；`patch_census` 中 `ownership` 组 `K = 0`；TS AST 校验 `verify/ownership/` 0 值循环；`E37` 复位表净减 7 变量。

---

### 4.4 `Ref-3`：`backend/c99/emit_expr.ts` 拆薄与打破 C99 后端 3 文件值循环（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化）**
- **前置**：紧接 `Std-Found-2b` 合入之后，抢在 `P39-1` / `FFI-4` / `P-06 v2` 之前
- **第 0 步设计卡**：**是**（列出函数归属表、三角循环打破方案与零输出 diff 验证方法）
- **核心交付**：
  1. **按职责拆薄 `emit_expr.ts`（5,029 行 → 4 文件各 ≤ 1,600 行）**：
     - `emit_coerce.ts`（`coerceValToExpected`、可空/Result/`dyn` 擦除与向下转型）
     - `emit_call.ts`（调用分派、方法/关联函数/闭包/算符调用与实参落点编排 —— **为 `FFI-4` `import c`/`extern("C")` 与 `P-06 v2` `fmt.write` 下沉留出独立文件**）
     - `emit_agg.ts`（`ConstructExpr`、元组/数组/切片/结构体/枚举构造与字段/下标发射 —— **为 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域留出独立文件**）
     - `emit_expr.ts`（瘦身为轻量主分派 + 标量/短路/控制流表达式）
  2. **打破 `emit_expr <-> emit_stmt <-> emit_domains` 3 文件值循环**：抽出公共共享的小型辅助函数至底层 `emit_common.ts` 或经 `C99CodegenCtx` 显式持有只读发射回调表（`EmitHooks`），使 `backend/c99/` 真实值循环数为 **0**。
- **不做什么**：不改变 C99 生成的任意语义或 ABI；不在本单顺带修 `D426`/`D430` 等功能缺口。
- **验收标准**：全量 `benchmarks/seed_10` 与核心套组 `--emit-c` 产物逐字节（或确定性标准化）对比 **0 语义 diff**；TS AST 校验 `backend/c99/` **0 值循环**；`E43`/`E48`/`E49`/`E50` 全绿（含 32/64 位）。

---

### 4.5 `Ref-4a`：算法复杂度排雷单（关闭 `D393` + `D420`）（P1 · 性能与防挂死）

- **切片类型**：算法优化 + 失败关闭界定（独立小单，不与纯结构拆分混改）
- **前置**：`Ref-1` 合入后随时可插队（纯 `verify/decl_check/solver.ts`、`post_inst.ts` 与 `mono.ts` 局部保护）
- **第 0 步设计卡**：**是**（证明 `D393` 线性化后与现行求解结果等价，明确 `D420` 多态递归结构体展开上限与诊断码）
- **核心交付**：
  1. **关闭 [`D393`](../ledger/compiler.md#d393)**：消除 [`decl_check/solver.ts`](../../compiler/src/verify/decl_check/solver.ts) 对左深二元表达式链的重复左子树收集，将纯字面量/带错左深链检查耗时从 $O(N^3)$ 压至 $O(N)$；在 `E38`（`check_perf_guard.ts`）新增一条左深链性能回归守卫（如 `N = 200` 链式表达式耗时 ≤ 阈值）；
  2. **关闭 [`D420`](../ledger/compiler.md#d420)**：在 `verify/` 泛型结构体递归实例化与 `backend/lower/mono.ts` 单态化展开处增加确定性递归深度/类型节点体积上限，对 `struct P<T: Boxable> { a: heap? P<(T, T)>, b: heap? P<(T, T)>, c: heap? P<(T, T)> }` 等爆炸型多态递归在毫秒级失败关闭，杜绝超 120s 不终止。
- **验收标准**：左深链探针（原 `C-4` 验收复现件）耗时由超线性降至亚秒级并进 `E38` 守卫；`D420` 3 分支探针 `jenny check` 与 C99 编译在 < 1s 内确定性结束；`impact_scan` 无预测外诊断变化；`E1`–`E50` 全绿。

---

### 4.6 `Ref-4b`：共用降级层 `backend/lower/` 巨函数拆解 + `arena_elide` 中立化平移（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化）**
- **前置**：抢在 `P39-1`（第 6 类 `InlineBuf` GC 根）、`FFI-3`（`@repr(C)` 布局）与 `M0.3.3`（C99 静态消检）之前
- **第 0 步设计卡**：**是**（列出 4 个巨型函数阶段拆解图与 `arena_elide` 平移后 `E41`/`E43`/`E44` 路径映射）
- **核心交付**：
  1. **拆解 `backend/lower/` 4 个超长闭包单函数**（拆为同模块或子目录下的具名阶段函数 + 显式阶段上下文，单函数目标 ≤ 250 行）：
     - [`mono.ts`](../../compiler/src/backend/lower/mono.ts#L461) `collectMonoProgram`（1,703 行）→ `seedMonoRoots` / `expandWorklist` / `resolveCallAndOp` / `materializeMonoItems`；
     - [`gc_roots.ts`](../../compiler/src/backend/lower/gc_roots.ts#L261) `lowerModuleRoots`（1,258 行）→ 拆出活跃变量分析、安全点表与复合根宿主分派（**为 `P39-1` 第 6 类 `InlineBuf` 活前缀根留出清晰扩展点**）；
     - [`gc_guards.ts`](../../compiler/src/backend/lower/gc_guards.ts#L1090) `analyzeGcGuards`（890 行）→ 拆出借用路径识别、守卫区间合成与可消除候选标记 Seam（**为 `M0.3.3` `E-2`/`E-3` 静态消检留出清晰 Pass 边界**）；
     - [`layout.ts`](../../compiler/src/backend/lower/layout.ts#L360) `lowerInternal`（759 行）→ 按 `struct` / `enum` / `ref_ctor` / `array_tuple` 拆出独立布局器（**为 `FFI-3` `@repr(C)` `union`/位域/`packed`/`align` 留出独立插槽**）；
  2. **平移 [`backend/js/arena_elide.ts`](../../compiler/src/backend/js/arena_elide.ts)（2,318 行）至 `backend/lower/arena_elide.ts`**（并随 `arena_emit.ts` 接口解耦），同步更新 `E41`（`arena_elide_diff.ts`）与 `E43`（`lower_import_guard.ts`），使 `M0.3.3` C99 后端可直接消费同一套 Arena 消检分析产物而零抄写。
- **不做什么**：不在本单实现 `InlineBuf` 根、C99 Arena 消检代码生成或 `E-2`/`E-3` 消除逻辑（只留干净 Seam）。
- **验收标准**：`--dump-lower` 与 `E41`/`E44`/`E49`/`E50` 输出零差异；`E43` 0 违规；4 个目标文件最大单函数 ≤ 250 行。

---

### 4.7 `Ref-5a` & `Ref-5b`：`jrt.ts`（11.3K 行）与 `gen.ts`（7.2K 行）模块化拆分 + 清 `E43` 白名单（P2 · 渐进拆分）

- **前置**：建议 `Ref-5a` 抢在 `FFI-2`（往 `jrt.ts` 新增 7 类故障 `ForeignShadowArena`）之前完成；`Ref-5b` 视节奏排在 `M0.3.1` 前或 `v0.3` 中段
- **核心交付**：
  - **`Ref-5a`（纯结构拆 `compiler/runtime/jrt.ts`，0 语义变化）**：按职责拆为 `compiler/runtime/jrt/` 子模块（`jrt_scalars.ts` 标量与浮点内建、`jrt_collections.ts` `Vec`/`SlotBuf`/`String` 集合、`jrt_domains.ts` Arena/Handle/Stack 桥接、`jrt_error.ts` 错误/故障/契约断言、`jrt_core.ts` 求值器核心），原 `jrt.ts` 瘦身至 ≤ 2,500 行；**严守独立预言机纪律（0 `verify/` 依赖、0 `backend/lower/mono.ts` 依赖）**；
  - **`Ref-5b`（拆 `gen.ts` + 清 `E43` 白名单 + 可选另小步关 `D190`）**：
    1. 将 [`verify/decl_check/impl_pat.ts`](../../compiler/src/verify/decl_check/impl_pat.ts) 下沉至中立层 `sema/impl_pat.ts`（拔除 `E43` `BACKEND_JS_WHITELIST` 2 条之一；评估把另一条 `jenny run` 就地定型入口上移到 `backend/js/run.ts`，实现 `gen.ts` **0 条 `verify/` 白名单**）；
    2. 将 `gen.ts`（7,217 行）按 `gen_decl.ts` / `gen_stmt.ts` / `gen_expr.ts` / `gen_gc.ts` 拆薄至每文件 ≤ 2,000 行；
    3. （独立行为小步）关闭 [`D190`](../ledger/compiler.md#d190)：为 `opCall` 补挂统一 `implId` 注解，消除 `borrow_cfg` / `gen` / `jrt` 三处各自重选用户算符提供者的结构债。
- **验收标准**：`Ref-5a` `impact_scan` 0 差异、`E18`/`E20`/`E23`/`E24`/`E50` 全绿、`E43` 0 违规；`Ref-5b` 完成后 `BACKEND_JS_WHITELIST` 减至 ≤ 1 条（目标 0 条）。

---

## 5. 需要用户拍板的 3 项决策（`REF-Q1`～`REF-Q3`）

在把本计划转成具体交接单和编排批次前，请确认以下 3 项（每项均给出推荐方案）：

| 编号 | 决策议题 | 推荐方案 `A` | 备选方案 `B` |
| :---: | :--- | :--- | :--- |
| **`REF-Q1`** | **[`D413`](../ledger/compiler.md#d413) / `T20` 规范口径**：含栈 `dyn` 字段的聚合体（如 `struct Pair { d: dyn Show }`）能否求 `sizeof<Pair>()` / `alignof<Pair>()`？ | **A（推荐）：允许，统一按 `2P` 胖指针布局**。`R03 §2.2` 只禁裸 `dyn Trait`（未知实体大小），聚合内 `dyn` 字段与 `[]T`/`str` 一样恒为 `2P` 固定尺寸；同步放开 `verify` 侧 `evalLayout` 并删除 `allowStackDynInAggregate`，彻底退役 `T20`，顺畅支持 `P-06 v2` 持 `mut dyn FmtWrite` 字段的包装体。 | **B：禁止求 `sizeof`**。在 `R03 §2.2` 补明“含栈 `dyn` 字段的聚合体不可求 `sizeof`”，保留 `verify` 报 `E0340` 仅后端内部用 `2P` 布局。 |
| **`REF-Q2`** | **`Ref-1` 与 `Std-Found-2a` 的排期切分** | **A（推荐）：`Ref-0 → Ref-1` 先行，紧接 `Std-Found-2a`**。先在 `Ref-1` 把全仓 `TEMP(T20..T22)` 与 `D412` 一次性归零，再开 `Std-Found-2a` 专注 `D415`～`D418` + `D421` + `N1`～`N3`，职责清晰零撞车。 | **B：将 `D414`/`T21` 并入 `Std-Found-2a` 一起做**。因 `D414` 与 `D421` 同改 `sema/type_subst.ts`，合并省一次切换，但 `Std-Found-2a` 单片体量偏大。 |
| **`REF-Q3`** | **`Ref-5`（`jrt.ts` / `gen.ts` 拆分）的启动窗口** | **A（推荐）：`Ref-5a`（拆 `jrt.ts`）抢在 `FFI-2` `ForeignShadowArena` 前完成**，`Ref-5b`（拆 `gen.ts` + 清 `E43` 白名单 + `D190`）排在 `M0.3.1` 后视节奏推进。 | **B：`Ref-5` 整组延后至 `v0.3` 中段**，本轮仅锁定执行 `Ref-0`～`Ref-4b`，优先把日历周期留给第一批正式版 `std` 与 `M0.3.1`。 |

---

## 6. 风险控制与总体准出指标

| 指标 | 当前基线（`bb6373c6`） | 完成 `Ref-0`～`Ref-4b` 后目标 | 完成 `Ref-5` 后目标 |
| :--- | :---: | :---: | :---: |
| 在用临时措施 `TEMP(Txx)` | 3 项（`T20`～`T22`） | **0 项（目标值，待实测）** | **0 项** |
| `compiler/src/` 真实值循环 | 2 处（含 C99 三角循环） | **1 处**（仅语言级 `call_sig <-> synth`） | **1 处** |
| `ownership_checker` 可变类字段 `K` | 22（全仓最高） | **0** | **0** |
| `borrow_cfg/build.ts` 全局变量 | 7 个 | **0 个** | **0 个** |
| `patch_census.py` 源码覆盖盲区 | 2.7 万行未覆盖 | **0 行盲区** | **0 行盲区** |
| 单函数 > 750 行巨型闭包数（`compiler/src/`） | 6 个（最高 1,703 行） | **≤ 2 个**（`lower/` 4 个全部 ≤ 250 行） | **≤ 2 个** |
| Windows 本地 `regress.ts` 通过率 | 44 / 49（5 处路径脚本不兼容） | **50 / 50（目标值，待实测）** | **50 / 50** |
| `backend/js/gen.ts` `E43` 白名单条数 | 2 条 | 2 条 | **0～1 条** |
| `wasi-sdk` 编通 `runtime/c99/` 所需额外宏绕过 | 需 `-D_WASI_EMULATED_MMAN` | **0 绕过（零修改直编）** | **0 绕过** |

> **实施节奏与验收纪律**：每切片均须走 `plan → 第 0 步设计卡（按表）→ G4 导出副本自检 → 独立验收（G5）` 闭环；所有纯结构切片严禁顺手夹带行为改动，所有目标值均须以提交态实测数字回填任务日志与验收报告。

---

## 附录 A：评审意见（2026-12-09，`claude-code`）

> **评审基线**：`develop` @ `33eed879`（`v0.2` 出口条件已全部满足，`T20`～`T22` 已由用户定延期到 `v0.3` 退役）。本附录只记评审意见，正文未改；采纳与否由用户拍板后，由起草方据此修订正文。
>
> **总体结论**：方向对，§1.1 实测数字基本准确；**A.2 的 4 项须修改后再拍板**（其中 A.2-1 与本计划自定的铁律 2 冲突）。

### A.1 实测复核

| 计划说法 | 复核结果 |
| :--- | :--- |
| 巨石文件行数（`jrt.ts` 11,293 / `gen.ts` 7,217 / `ownership_checker.ts` 5,768 / `emit_expr.ts` 5,029） | ✅ 相符（差 ≤ 1 行） |
| 6 个巨型函数长度（1,703 / 1,258 / 890 / 759 / 953 / 907 行） | ✅ TS AST 逐个吻合 |
| `src/` 真实值循环 2 处 | ✅ 相符：`backend/c99/emit_{domains,expr,stmt}.ts` 与 `verify/decl_check/{call_sig,synth}.ts` |
| `TEMP(T20)` 5 处、`TEMP(T21)` 1 处、`TEMP(T22)` 3 处 | ✅ 相符 |
| `borrow_cfg/build.ts` 7 个模块级变量 | ✅ 相符（`state_reset.ts` 登记一致） |
| `patch_census.py` 盲区约 2.7 万行 | ✅ 实测 26,344 行 |
| `ownership_checker.ts` `K = 22`、`S = 28` | ✅ 相符 |
| `: any` / `as any` / `@ts-ignore` / `TODO` / `FIXME` 为 0 | ✅ 相符 |
| `SemaDiagnostic` 迁出可“斩断 9 个上游模块反向依赖” | ⚠️ 夸大：相关引用全是 `import type`，运行期本无依赖；且 `flow_summary.ts` 还引 `FlowImpl`、`effect_inferencer.ts` 引 `DropStep` / `FnDropFacts`，只迁 `SemaDiagnostic` 断不开 |
| Windows `regress.ts` “44 / 49” | ⚠️ 门禁总数为 50，与 Linux 口径不一致；本机无法实测，应标“待实测” |

### A.2 必须修改（4 项）

1. **`Ref-4b` 把 `arena_elide.ts` 平移进共用降级层，违反本计划铁律 2（`jrt` 独立预言机）。** 现在只有 `backend/js/gen.ts`（`jrt` 一侧）使用该分析；平移后让 C99 直接消费同一份消除结论，两个后端会在同一处错误消除上犯同样的错，`E50` 双后端差分从此抓不到 Arena 消除误判。须二选一并请用户裁定：C99 独立实现消除分析；或在计划中写明“Arena 消除正确性只由 `E41` 对抗差分把关”，接受 `E50` 在该维度失去独立性。
2. **`Ref-4a` 关闭 `D420` 属于语言规则变更，不是算法修复。** 引入确定性递归深度 / 类型体积上限并报新诊断，会让原本可编译的程序被拒；台账 [`D302`](../ledger/compiler.md#d302) 写明“待单态化 / 多态递归规范定界”。按 AGENTS.md 铁律 2、3，须先走提案（登记诊断码、改规范）再实施，不能放进算法切片。`D393` 部分可照原计划执行。
3. **`Ref-0` 第 4 项 Wasm 排雷结论不成立，且不应排在 P0。** `rt_core.h` 无条件 `#include <setjmp.h>`，`rt_gc.c` / `rt_handle.c` 共 8 处 `setjmp`（`wasi` 需额外异常处理编译选项）；`rt_core.c` / `rt_arena.c` 在非单线程模式下用 `pthread`。只改 `rt_stack.c` 3 行做不到“零修改编通全套 `runtime/c99/`”。此外这是 `v0.4` 以后的事，不属于“已排期下游特性必然撞上的真地雷”，与本计划铁律 4 冲突。建议从 `Ref-0` 删除，改记为 [Wasm 运行时设计稿](../design/tools/wasm_runtime_architecture_design.md)的待办；§6 对应指标行一并删除。
4. **`Ref-1` 体量过大，应拆分。** 它一次做 4 个互相独立的行为修复（`D424`、`D412`+`D419`、`D414`、`D413`），横跨 `sema` / `verify` / `jrt` / `gen` / `lower` / `c99` 六层，且 `D413` 须等 `REF-Q1`，任一项卡住都会拖住其余各项。建议拆为：
   - **`Ref-1a`**：`D424` / `T22`（改动小，可立即开工）；
   - **`Ref-1b`**：`D413` / `T20`（`REF-Q1` 拍板后）；
   - **`Ref-1c`**：`D414` / `T21`，与 `D421` 同改 `sema/type_subst.ts`，建议并入 `Std-Found-2a`（即 `REF-Q2` 选 B）；
   - **`Ref-1d`**：`D412` + `D419` 常量求值收敛。

### A.3 建议修改

5. **`Ref-2` 的“`K: 22 → 0`”指标易被数字游戏化。** `K` 统计类内非只读 `private` 字段；把 22 个字段原样搬进 `OwnershipCtx` 即可归零，可变状态并未减少。验收应改看第 0 步设计卡给出的“各子模块对每个字段的读写矩阵”是否收窄。`borrow_cfg/build.ts` 去全局变量是真实收益，保留。
6. **§3 排期图与正文不一致，且推迟已拍板排期。** 图中 `Ref-4a → Ref-2` 两者无文件重叠，找不到依赖理由，又与 §3 第 3 条“`Ref-2` 可与 `Std-Found-2b` 并行”矛盾，建议删除该边或写明理由。更重要的是：`M0.3.1` 前串起了 `Ref-0 → Ref-1 → Std-Found-2a → 2b → Ref-3 → Ref-4b`，会推迟已拍板的 [`P-02` / `P-39` 落地计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)（原定 `M0.2.3` 准出后集中落地）。计划应明说推迟幅度并同步修订该计划与[标准库前置清障计划](./2026-12-08_std_foundation_remediation_plan.md)，不能只体现在图上。
7. **基线状态过期，遗漏 `D437`。** 表头基线 `bb6373c6` 与图中 `V02` 节点仍写“出口在途”，应更新为“`v0.2` 出口条件已满足、`T20`～`T22` 定延期到 `v0.3` 退役”。[`D437`](../ledger/compiler.md#d437)（句柄运行时经只读接收者写回槽位，修好后 Clang 也可加 `-Werror=incompatible-pointer-types`）与 `Ref-1` 同属三端口径问题，建议列入或写明不在范围内。
8. **其他：**
   - `Ref-4b` “单函数 ≤ 250 行”过于激进：1,703 行闭包共享大量捕获状态，硬拆到 250 行易产生只为凑行数的上下文参数，建议改为“按阶段拆，单函数 ≤ 500 行”；
   - [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) 已在同一提交（`329868cc`）中全量重写，它是 AGENTS.md 直接引用的规则文档，本次评审未核对其内容，建议单独过一遍。

### A.4 对 `REF-Q1`～`Q3` 的建议

| 决策 | 建议 | 理由 |
| :---: | :---: | :--- |
| `REF-Q1` | **A** | `R03 §2.2` 只禁止裸 `dyn Trait`，选 A 是让编译器向现行规范看齐；选 B 才是改规范，须走提案。正文应写明这一区别。 |
| `REF-Q2` | **B**（`D414` 并入 `Std-Found-2a`） | 与 A.2-4 拆分一致：同一文件、同一机制，不必分两单切换。 |
| `REF-Q3` | **B**（`Ref-5` 整组延后） | `FFI-2` 尚远，按铁律 4 不急；待 `FFI-1` 收口时再评估是否提前拆 `jrt.ts`。 |
