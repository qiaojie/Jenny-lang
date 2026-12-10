# 编译器架构巩固、定向重构与 `v0.3`/`v0.4` 前置排雷执行计划

- **状态**：📦 **已归档（2026-12-11：计划内全部 8 切片 `Ref-0`/`1a`/`1b`/`1d`/`4a`/`2`/`3`/`4b` 均已通过独立验收合入本地 `develop`；`Ref-5` 按 `REF-Q3 = B` 延至 `FFI-1` 收口后再评估，已转记至 [`todo.md`](../todo.md) 与 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)）** *(原定案态：`v2`，2026-12-09 用户拍板 `REF-Q1 = A`、`REF-Q2 = B`、`REF-Q3 = B`)*
- **制定与定案日期**：2026-12-09（初稿 `329868cc` → `claude-code` 评审 `e0df9296` → `v2` 定案）
- **起草 Agent**：`agy-design`
- **基线提交**：`develop` @ `e0df9296`（`v0.2` 出口条件已全部满足，`T20`～`T22` 经用户裁定延期至 `v0.3` 退役，GCC 口径 [`D436`](../../ledger/compiler.md#d436) 已修复验收 `bfebdb21`，待用户合并 `master` 打 `v0.2.0`）
- **协同与上位计划**：
  - 标准库前置地基与第一批正式版：[`2026-12-08_std_foundation_remediation_plan.md`](../2026-12-08_std_foundation_remediation_plan.md)（`Std-Found-1`～`5`、`P-42`、`P-06 v2`；按 `REF-Q2 = B`，`D414`/`T21` 已并入 `Std-Found-2a`）
  - `v0.3` 入口 C FFI 与容器底座：[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)（`FFI-1`～`4`、`P39-1`～`2`；本轮前置排雷对 `M0.3.1` 的窗口影响见 §3.2 并已同步该计划）
  - `v0.3` 路线图（含 `P-18`、`P-23`、`M0.3.3` 静态消检与动态字典）：[`docs/roadmap/roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md)
  - 远期 Wasm 托管运行时草案：[`docs/design/tools/wasm_runtime_architecture_design.md`](../../design/tools/wasm_runtime_architecture_design.md)（Wasm 头文件/编译选项适配留归该草案，不挤入本计划）
  - 历史纯结构拆分零回归范式：[`archive/decl_check_split_design.md`](./decl_check_split_design.md)（`FC-1`～`FC-4`）

---

## 1. 实测健康诊断与重构原则

### 1.1 `develop` 提交态代码健康实测基线（2026-12-09）

对 `compiler/src`、`compiler/runtime`、`compiler/tools`、`runtime/c99` 共 **202 个非生成文件（159,087 行）** 执行静态扫描、TS AST 循环依赖检测、近 100 次提交变更频次统计与 [`patch_census.py`](../../tests/patch_census.py) 普查（经附录 A 复核确认），结论为 **“骨架健康、纪律极强，但已到达定向拆巨石与补 Seam 的临界点”**：

| 维度 | 实测基线 | 诊断结论 |
| :--- | :--- | :--- |
| **类型与代码卫生** | `: any` = **0**、`as any` = **0**、`@ts-ignore` = **0**、`TODO/FIXME` = **0**；`tsc --noEmit` **19.3s** 0 错 | 🟢 底座洁净，无需大推倒 |
| **纯 C 运行时 `runtime/c99/`** | 14 文件 **7,618 行**（最大 `rt_gc.c` 2,449 行），**0 `goto`、0 `TEMP/TODO`** | 🟢 全仓最健康，本轮不动 |
| **运行期值循环（TS AST）** | `compiler/src/` 仅 **2 处**（`call_sig <-> synth` 语言级互递归；`c99/emit_{expr,stmt,domains}` 三角循环） | 🟡 需打破 C99 三角值循环，防止 `v0.3` 蔓延 |
| **高变更巨石文件** | `jrt.ts`（**11,293 行 / 22 次改动**）、`gen.ts`（**7,217 行 / 19 次**）、`ownership_checker.ts`（**5,768 行 / `K=22, S=28`**）、`c99/emit_expr.ts`（**5,029 行 / 15 次**）+ `emit_stmt.ts`（3,046 行） | 🔴 `v0.3` 新特性将正面灌入这些热区，优先拆 `ownership` 与 `c99/emit_expr` |
| **巨型嵌套闭包单函数** | `mono.ts` `collectMonoProgram`（**1,703 行**）、`gc_roots.ts` `lowerModuleRoots`（**1,258 行**）、`gc_cycle_graph.ts`（953 行）、`resolver.ts`（907 行）、`gc_guards.ts` `analyzeGcGuards`（890 行）、`layout.ts` `lowerInternal`（759 行） | 🔴 难以独立单测，且即将承接 `InlineBuf` 第 6 类根、`@repr(C)` 布局、静态消检 |
| **三端裂隙与在用 `TEMP`** | 全仓仅 **3 项**在用临时措施（`T20`→`D413`、`T21`→`D414`、`T22`→`D424`，已定 `v0.3` 退役）+ `D412`（CTFE 三份实现）+ `D190`（算符无 `implId`）+ `borrow_cfg/build.ts` 7 个模块全局变量 | 🟠 直接拦路 `P-06 v2`、`P-39`、`P-18`、`P-02` |
| **算法复杂度隐雷** | [`D393`](../../ledger/compiler.md#d393)（`solver.ts` 左深链 $O(N^3)$）；另 [`D420`](../../ledger/compiler.md#d420)（多态递归不终止，属规则定界，另走提案） | 🟡 `D393` 在 `Ref-4a` 压平；`D420` 另走提案 |
| **监控盲区与过期地图** | `patch_census.py` 漏扫 **26,344 行**（`backend/c99/`、`lower/{abi,cleanup,layout,mono}.ts`、`verify/{gc,arena}/`）；[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) 已于 `329868cc` 刷新（待独立快速抽检） | 🟠 `Ref-0` 补齐 `patch_census.py` 盲区 |

### 1.2 四条重构铁律（防范围蔓延与防连环返工）

1. **纯结构拆分切片与行为/清债切片严格分离**：纯结构拆分（`Ref-2`、`Ref-3`、`Ref-4b` 及延后的 `Ref-5a`）必须满足 **`impact_scan` 四类差异全 0、全量 `regress` 50/50 零语义漂移、零 `export ... from` 转发壳**（严格复刻 [`decl_check_split_design.md`](./decl_check_split_design.md) `FC-1`～`FC-4`）；清 `TEMP`、CTFE 收敛与性能线性化拆成独立小单（`Ref-1a`/`1b`/`1d`、`Ref-4a`），绝不混改。
2. **严守 `jrt` 独立审计预言机原则（`E43`）**：`jrt.ts` 与 `backend/js/gen.ts` 只做机械模块拆分与清理反向 `verify/` 白名单，**绝不**去复用 `backend/lower/mono.ts` 或 C99 代码生成逻辑，**也不在 `Ref-4b` 中把 `arena_elide.ts` 平移进共用层让双后端共享同一份消除结论**（避免 `E50` 在 Arena 消除误判上失去独立抓错能力；`M0.3.3` 立项时再专门裁定双端消检架构）。
3. **不动健康的 `runtime/c99/`，且语言规则变更严守铁律 2/3**：本轮不触碰 `runtime/c99/`；凡涉及新增静态拒绝上限/诊断码或改写规范口径的事项（如 [`D420`](../../ledger/compiler.md#d420) 多态递归定界、[`D437`](../../ledger/compiler.md#d437) 句柄弱柄归一化写回只读接收者口径），**严禁塞入重构切片**，一律先走规范裁定/微型提案再实施。
4. **精准卡位排雷，尽量少推迟 `M0.3.1`**：每一刀重构只清理**已排期下游特性必然撞上的真地雷**；远期项（如 Wasm 适配、`Ref-5` `jrt`/`gen` 拆分）一律不挤占前置窗口。

---

## 2. 后续工作 $\rightarrow$ 编译器暗雷全景映射表（为什么必须现在排）

| 即将开展的后续工作 | 将正面撞上的编译器暗雷（实测依据） | 不排雷的直接后果 | 对应排雷切片 |
| :--- | :--- | :--- | :---: |
| **① `Std-Found-2a`/`2b`（`P-42` 硬件算术）与第一批正式版 `std`**（泛型 `math`/`slice`/`hash`/`rand`/`codec`） | • `D414`/`T21`（`verify`/`jrt` 未接中立层关联投影归约）与 `D421` 同改 `sema/type_subst.ts`；<br>• `D393`（`solver.ts` 左深链 $O(N^3)$）威胁标准库复杂泛型表达式；<br>• `patch_census.py` 存在 26,344 行盲区；Windows 50 项回归存 5 处路径脚本断口 | `std.math` 泛型化反复踩三端分叉；标准库复杂表达式触发编译超时；后续编排单改 C99 时补丁指标失明 | **`Ref-0`**<br>**`Std-Found-2a`**（并入 `D414`/`T21`）<br>**`Ref-4a`** |
| **② `P-39 v1.2`（`InlineBuf<T, const N>` + `into_iterate`）与 `P-18 v3`（枚举判别值 `= ConstExpr`）** | • `D412` + `D419`：编译期整型常量求值三份平行实现（`ctfe.ts` / `gen.ts` / `type_id.ts`）；<br>• `gc_roots.ts` `lowerModuleRoots`（1,258 行单函数）将新增**第 6 类活前缀 `[0, len)` GC 复合根**；<br>• `ownership_checker.ts`（5,768 行，22 可变字段）+ `borrow_cfg/build.ts`（7 全局变量）将承接 `yield own` 与提前退出残余析构 | `InlineBuf<T, N>` 与 `enum : u8 = K + 1` 在前端/`jrt`/C99 算错常量长度；硬塞第 6 类复合根极易漏根；`ownership_checker` 重演多轮返工不收敛 | **`Ref-1d`**<br>**`Ref-2`**<br>**`Ref-4b`** |
| **③ `P-02 v3.2`（`FFI-1`～`4`：`raw T`、`@repr(C)` `union`/位域、`FfiLoan`、`ForeignShadowArena`、`@export_c`）** | • `ownership_checker.ts` 将新增 `FfiLoan` / `FlowImpl.ffiLoanRet` / `Temp_ffi` 三条追踪轴；<br>• `layout.ts` `lowerInternal`（759 行）+ `T20`(`D413`) 将叠加 `@repr(C)` 联合体/位域/对齐规则；<br>• `c99/emit_expr.ts`（5,029 行 + 三角值循环）将叠加 `import c`/`@export_c`/回调防火墙 | `ownership_checker.ts` 突破 7,000 行失控；`@repr(C)` 与 `T20` 布局双口径互相打架；`c99/emit_expr.ts` 飙升至 7,000+ 行（`jrt.ts` 拆分按 `REF-Q3 = B` 待 `FFI-1` 收口评估） | **`Ref-1b`**<br>**`Ref-2`**<br>**`Ref-3`**<br>**`Ref-4b`** |
| **④ `P-06 v2`（$2 \times 2$ 字符串插值 + `FmtWrite` + 零拷贝 `StringBuf` + `pub`-only `Debug` 自动合成）** | • `T22`（`D424`：`compat.ts:177` 对 `heap T -> dyn Trait` 漏挂 `ToDyn`）与 `T20`（`D413` 聚合含栈 `dyn` 布局双口径）正撞高频 `out: mut dyn FmtWrite` 擦除；<br>• `mono.ts`（1,703 行）与 `c99/emit_expr.ts`（5,029 行）将承接 `f"..."` 流式直写下沉与 `Debug` 自动合成 | `mut dyn FmtWrite` 擦除在 `heap`/聚合包装器路径集中爆错；流式插值代码生成塞入 5K 行巨文件难以维护 | **`Ref-1a`**<br>**`Ref-1b`**<br>**`Ref-3`**<br>**`Ref-4b`** |
| **⑤ `M0.3.3`（静态检查消除 `E-2`/`E-3` + Arena 消检 + `P-11` `restrict` + `R03 §3.2` 动态字典）** | • `backend/lower/gc_guards.ts` `analyzeGcGuards`（890 行单函数）缺少消检 Pass 边界（注：`arena_elide.ts` 暂不平移，留待 `M0.3.3` 专项设计卡定夺“独立实现 vs `E50` 关消检预言机”） | GC `E-2`/`E-3` 消除无干净阶段接口 | **`Ref-4b`** |

> **明确不在本重构计划范围内（另道处理）**：
> - **[`D420`](../../ledger/compiler.md#d420) / [`D302`](../../ledger/compiler.md#d302)**（多态递归结构体/实例化上限）：新增拒绝与诊断码属语言规则变更，须先走微型提案定界再实现；
> - **[`D437`](../../ledger/compiler.md#d437)**（句柄运行时经只读接收者槽位写回弱柄归一化、C99 丢弃 `const` 告警）：需先请用户定规范口径（是否允许只读接收者弱柄归一化写回），再单开小单修改并向 Clang 开启 `-Werror=incompatible-pointer-types`；
> - **Wasm 运行时适配（`rt_stack.c` / `setjmp` EH / `pthread` 宏）**：留归 [`wasm_runtime_architecture_design.md`](../../design/tools/wasm_runtime_architecture_design.md) 远期专项，不占用 `v0.3` 前置窗口。

---

## 3. 全局执行拓扑、跨线防撞与对 `M0.3.1` 排期影响

### 3.1 执行拓扑图（已消除伪依赖边，按 `REF-Q2 = B` / `REF-Q3 = B` 定案）

```mermaid
flowchart LR
    V02["v0.2 出口条件已满足\n(33eed879 · 待合并 master 打 v0.2.0)"]

    subgraph WaveR0 ["波次 R0：基础守卫与轻量清债（P0 · 可立即开跑）"]
        direction TB
        R0["Ref-0: patch_census 补盲\n+ SemaDiagnostic 归位\n+ Windows regress 5 脚本修平"]
        R1A["Ref-1a: 关 D424 / 退役 T22\n(compat.ts 补 ToDyn)"]
        R1B["Ref-1b: 关 D413 / 退役 T20\n(REF-Q1=A 聚合栈 dyn 2P 布局)"]
        R1D["Ref-1d: 关 D412 + D419\n(整型 CTFE 收敛至 sema/)"]
        R4A["Ref-4a: 关 D393\n(solver.ts 左深链 O(N) + E38 锁)"]
        R0 --> R1A --> R1B --> R1D
    end

    subgraph StdTrack ["并行/衔接：Std-Found 清障线"]
        direction TB
        SF4["Std-Found-4\n(frozen_jni 编排器 · 零冲突并行)"]
        SF2A["Std-Found-2a\n(D415~D418 + D421 + N1~N3\n+ 并入 D414/T21 · REF-Q2=B)"]
        SF2B["Std-Found-2b\n(emit_builtin 硬件指令 + P-42)"]
        SF35["Std-Found-3/5 + 首批正式版 std"]
        SF2A --> SF2B --> SF35
    end

    subgraph WaveR1 ["波次 R1：高变更巨石拆层（P1 · 抢在 M0.3.1 前）"]
        direction TB
        R2["Ref-2: ownership_checker 拆层\n+ borrow_cfg/build.ts 去 7 全局变量\n(与 Std-Found-2b 零冲突并行)"]
        R3["Ref-3: c99/emit_expr 拆薄\n+ 打破 emit_{expr,stmt,domains} 三角循环"]
        R4B["Ref-4b: backend/lower 4 巨函数拆解\n(mono/gc_roots/gc_guards/layout <=500行\n不含 arena_elide 平移)"]
        R3 --> R4B
    end

    M031["v0.3 M0.3.1 全面起跑\n(FFI-1~4 + P39-1~2 + P-06 v2 + P-18)"]
    R5["延后评估 (REF-Q3=B)\nRef-5a/5b (jrt/gen 拆分 + D190)\n待 FFI-1 收口再定"]

    V02 --> R0
    V02 --> R4A
    V02 --> SF4
    R1D --> SF2A
    R4A --> SF2A
    V02 --> R2
    SF2B --> R3
    R2 ==> M031
    R4B ==> M031
    SF35 -.-> M031
    M031 -.-> R5
```

### 3.2 对原 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md) 排期的显式调整说明

- **原定排期**：`M0.2.3` 准出后立即启动 `M0.3.1`（`FFI-1`～`4` + `P39-1`～`2`）。
- **本次调整与顺延幅度**：在 `M0.3.1` 之前插入 **2 段短平快编译器巩固与标准库地基窗口**：
  1. **前端/三端地基段**：轻量清债 `Ref-0` + `Ref-1a` + `Ref-1b` + `Ref-1d` + `Ref-4a`（均属单点聚焦小单，预计总计 4～5 张短编排单）→ `Std-Found-2a`（含 `D414`/`T21`）→ `Std-Found-2b`；同期 **`Std-Found-4` 与 `Ref-2`（纯 `ownership*` + `borrow_cfg/build.ts`）全程零文件冲突并行**，不额外拉长关键路径；
  2. **C99/降级层拆层段**：紧接 `Std-Found-2b` 串行完成 `Ref-3` → `Ref-4b`（2 单纯结构拆分），立即进入 `M0.3.1`；
  3. **`Ref-5`（`jrt`/`gen` 拆分）已按 `REF-Q3 = B` 移出前置关键路径**，不再推迟 `M0.3.1` 起跑（待 `FFI-1` 收口后再评估是否在 `FFI-2` 前插队 `Ref-5a`）。
- **衔接同步**：本调整已同步回写至 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md) 与 [`2026-12-08_std_foundation_remediation_plan.md`](../2026-12-08_std_foundation_remediation_plan.md)。

**热点文件防撞规则（三条硬约束）**：
1. **`Std-Found-4`**（纯 `tools/orchestrator/`）与 **`Ref-0` / `Ref-1*` / `Ref-4a`** 零文件重叠，可立即完全并行；
2. **`Ref-2`**（纯 `verify/ownership*` + `verify/borrow_cfg/build.ts`）与 **`Ref-1*` / `Ref-4a` / `Std-Found-2b`** 除 `SemaDiagnostic` 导入外零冲突，建议在 `Ref-0` 完成 `SemaDiagnostic` 归位后立即与 `Std-Found-2a/2b` 并行起跑；
3. **`Ref-1a/1b/1d` + `Ref-4a` → `Std-Found-2a` → `Std-Found-2b` → `Ref-3` → `Ref-4b`** 按顺序共享 `decl_check/`、`sema/`、`backend/c99/`、`backend/lower/`，严禁并发碰撞。

---

## 4. 八个前置切片详细规格（`Ref-0`、`Ref-1a`/`1b`/`1d`、`Ref-4a`、`Ref-2`、`Ref-3`、`Ref-4b`）与延后项（`Ref-5`）

### 4.1 `Ref-0`：监控补盲、`SemaDiagnostic` 归位与 Windows 门禁修平（P0 · 轻量基础设施单）

- **切片类型**：基础设施加固（**零语言语义变化**）
- **第 0 步设计卡**：否
- **核心交付**：
  1. **架构图纸已完成并待抽检**：[`docs/rules/compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) 已于 `329868cc` 按 159K 行基线重写；本单验收时顺便对其核心行号与规则条文做一次快速抽检核对（回应附录 A.3-8）；
  2. **补齐 [`docs/tests/patch_census.py`](../../tests/patch_census.py) 盲区（26,344 行）**：按目录动态扫描纳入 `backend/c99/*.ts`、`backend/lower/{abi,cleanup,layout,mono}.ts` 与 `verify/{gc,arena}/*.ts`（复用 `decl_check_split_files` 机制，防止后续新增子模块漏扫）；
  3. **`SemaDiagnostic` 纯类型归位**：将 `SemaDiagnostic` 类型定义迁至 `compiler/src/diagnostics/sema_diag.ts`（不留转发壳），清理上游多处仅因取诊断类型而指向 `ownership_checker.ts` 的 `import type`（注：运行期本无循环，`flow_summary.ts` 与 `effect_inferencer.ts` 仍按需引用 `ownership_checker.ts` 导出的 `FlowImpl` / `DropStep` / `FnDropFacts`，本项仅做诊断类型归位）；
  4. **修平 Windows 本地 `regress.ts` 5 处脚本兼容断口**：① `E12`（`spec_audit_tests.ts` Windows 目录链接用 `"junction"`）；② `E31`（`typed_core_tests.ts` 相对路径归一 `/`）；③ `E37`（`state_scan.ts` `ts.createProgram` 与 `srcDir` 统一 `/`）；④ `E38`（`check_perf_guard.ts` 路径反斜杠转义修复）；⑤ `E49`（`tests/c99/*.ts` 在 `win32` 补 `.exe` 可执行后缀）。
- **独立归档配套（另提 1 笔纯 `docs(archive)` 提交，不与代码混提）**：按 [`archive_sop.md`](../../rules/archive_sop.md) 将 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 已验收的条目迁入 [`compiler_archive.md`](../../ledger/compiler_archive.md)，并将已完结的 `2026-12-07_m0_2_3_c99_backend_plan.md` 与 `2026-12-08_c99_3_remediation_plan.md` 归档至 `docs/plan/archive/`。
- **不做什么**：不改 `runtime/c99/`（Wasm 适配已移出），不改任何类型推导、借用检查或代码生成逻辑。
- **验收标准**：Linux `regress.ts` **50 / 50 全绿**（Windows 本地 50 项补测验证为**目标值（待实测）**）、`impact_scan` 0 变化、`docs_audit` 0 断链、`patch_census.py` 新纳入目录零报错。

---

### 4.2 `Ref-1a`：补挂 `heap T -> dyn Trait` `ToDyn` 转换链，关闭 `D424` 并退役 `T22`（P0 · 单点小单）

- **切片类型**：三端 Seam 补齐 + 退役临时措施 `T22`（**排雷 `P-06 v2` `mut dyn FmtWrite`**）
- **第 0 步设计卡**：否（触点精确到 3 处）
- **核心交付**：
  1. 在 [`compiler/src/verify/decl_check/compat.ts`](../../../compiler/src/verify/decl_check/compat.ts)（`:177` 附近）对 `heap T -> dyn Trait` 兼容判定统一挂接 `ToDyn` 隐式转换链（与 `arena`/`gc` 保持对称）；
  2. 删除 [`backend/lower/mono.ts:1403`](../../../compiler/src/backend/lower/mono.ts#L1403) 与 [`backend/c99/emit_expr.ts:433,444`](../../../compiler/src/backend/c99/emit_expr.ts#L433) 的 `// TEMP(T22)` 补偿分支；
  3. 补充 `heap T -> dyn Trait`（自由函数实参、字段、`if`/`match` 臂尾、带 `drop` 钩子无双释）正例与撤回变异锁，关闭 [`D424`](../../ledger/compiler.md#d424) 并退役 `T22`。
- **验收标准**：`git grep "TEMP(T22)"` 为 **0 处**；`E0203-P4`、`P1F` 与新增探针在 `jrt` 与 C99 双后端全绿；`E1`–`E50` 全绿。

---

### 4.3 `Ref-1b`：按 `REF-Q1 = A` 统一聚合内栈 `dyn` 布局口径，关闭 `D413` 并退役 `T20`（P0 · 单点小单）

- **切片类型**：编译器向现行规范 [`R03 §2.2`](../../design/specs/reference/03_traits_and_generics.md) 看齐 + 退役临时措施 `T20`（**排雷 `FFI-3` `@repr(C)` 布局与 `P-06 v2`**）
- **第 0 步设计卡**：否（已由 `REF-Q1 = A` 明确裁定）
- **核心交付**：
  1. 在 [`compiler/src/sema/type_id.ts`](../../../compiler/src/sema/type_id.ts) 放开聚合字段/枚举载荷内栈 `dyn Trait` / `mut dyn Trait` 的 `2P` 胖指针布局计算（仅继续拒绝顶层裸 `sizeof<dyn Trait>()` / `alignof<dyn Trait>()` 报 `E0340`），与现行 `R03 §2.2` 严格一致；
  2. 移除 `TypeQueryContext.allowStackDynInAggregate` 临时开关及 `sema/type_id.ts`、`backend/lower/layout.ts`、`backend/c99/context.ts` 共 5 处 `// TEMP(T20)`；
  3. 补齐 `sizeof<Pair>()` / `alignof<Pair>()`（含 `struct`/`enum` 聚合栈 `dyn`，以及裸 `dyn Trait` 仍报 `E0340` 反例）三端（`check`/`jrt`/C99 32/64 位）对拍用例，关闭 [`D413`](../../ledger/compiler.md#d413) 并退役 `T20`。
- **验收标准**：`git grep "TEMP(T20)"` 为 **0 处**；裸 `dyn` 仍报 `E0340`、聚合含栈 `dyn` 在 32 位为 `2*4=8B` / 64 位为 `2*8=16B` 三端一致；`E1`–`E50` 全绿。

---

### 4.4 `Ref-1d`：编译期整型常量求值收敛至中立层单一真值源（关闭 `D412` + `D419`）（P0 · Seam 收敛单）

- **切片类型**：消除三份平行实现（**排雷 `P-39` `InlineBuf<T, const N>` 与 `P-18` 枚举判别值**）
- **第 0 步设计卡**：**是**（明确 `sema/const_eval.ts` 整型子集与 `DeclKey` 跨模块常量解析接口、以及 `ctfe.ts` / `gen.ts` / `type_id.ts` 接入点）
- **核心交付**：
  1. 在中立层建立唯一编译期整型常量求值入口 `compiler/src/sema/const_eval.ts`（纳入 `E43` 中立层双向守卫），按模块 `DeclKey` 解析常量（同步根治 [`D419`](../../ledger/compiler.md#d419) 同包双模块同名顶层 `const K` 在 `impl` 关联常量初值处误报 `E0344`）；
  2. 将 `backend/js/gen.ts#evalConstExpr`、`sema/type_id.ts#evalConstInt` 切换为复用该中立层入口，并将 `verify/decl_check/ctfe.ts` 的整型算术/位运算/移位/内建整型常量求值子集收敛至该唯一实现（保留 `ctfe.ts` 诊断发射与非整型扩展）；
  3. 关闭 [`D412`](../../ledger/compiler.md#d412) 与 [`D419`](../../ledger/compiler.md#d419)。
- **不做什么**：不扩单至浮点/字符串 CTFE，不提前实现 `P-18` / `P-39` 新语法。
- **验收标准**：`E43` 0 违规；`D419` 探针（同包双模块同名 `const K`）双后端通过；`impact_scan` 除预期 `D419` 正例放行外 0 预测外变化；`E1`–`E50` 全绿。

> *(注：原 `Ref-1c` `D414` / `T21` 已按 `REF-Q2 = B` 并入 [`Std-Found-2a`](../2026-12-08_std_foundation_remediation_plan.md#32-std-found-2a编译器泛型结构体不变式与-stdmath-类型集泛型清障单8-项一次性根治) 与 `D421` 同单改 `sema/type_subst.ts`。完成 `Ref-1a`、`Ref-1b` 与 `Std-Found-2a` 后，全仓在用 `TEMP(Txx)` 彻底归零。)*

---

### 4.5 `Ref-4a`：算法复杂度排雷单（关闭 `D393` 左深链 $O(N^3)$）（P1 · 纯性能优化）

- **切片类型**：纯算法优化（**0 语义变化**；原 `D420` 已按附录 A.2-2 移出，另走规范定界提案）
- **前置**：可与 `Ref-0` / `Ref-1*` 错峰或在 `Ref-1d` 前独立插队
- **第 0 步设计卡**：**是**（证明线性化收集与现行 `solver.ts` 推导结果严格等价）
- **核心交付**：
  1. 关闭 [`D393`](../../ledger/compiler.md#d393)：消除 [`decl_check/solver.ts`](../../../compiler/src/verify/decl_check/solver.ts) 对左深二元表达式链的重复左子树收集，将纯字面量链与带错左深链检查耗时从 $O(N^3)$ 压至 $O(N)$；
  2. 在 `E38`（[`compiler/tools/check_perf_guard.ts`](../../../compiler/tools/check_perf_guard.ts)）新增左深链性能回归守卫（如 `N = 200` 链式表达式耗时 ≤ 阈值，具体压测生成器遵守验收 SOP §3 不入库静态巨文件）。
- **验收标准**：原 `C-4` 左深链探针耗时降至线性亚秒级；`impact_scan` 四类差异全 **`0`**；`E1`–`E50` 全绿。

---

### 4.6 `Ref-2`：`verify/ownership_checker.ts` 按职责拆层与 `borrow_cfg/build.ts` 消除全局状态（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化，`impact_scan` 四类差异全 0）**
- **前置与并行**：`Ref-0` 完成后即可启动，与 `Std-Found-2a`/`2b` 并行，抢在 `FFI-2`（`FfiLoan`）与 `P39-2`（`yield own`）之前收官
- **第 0 步设计卡**：**是**（复刻 [`decl_check_split_design.md`](./decl_check_split_design.md)，用 TS AST 实测 22 个可变字段在各目标子模块中的**读写矩阵**，证明单模块私有状态已下沉、跨模块读写面显著收窄，给出严格 DAG 证明与分段搬迁序）
- **核心交付**：
  1. **按职责拆分为 `compiler/src/verify/ownership/` 6～7 个严格 DAG 子模块 + 薄编排入口 `ownership_checker.ts`**：
     - `context.ts`（显式 `OwnershipCtx`、存储分类 `classify`、`Binding` 帧栈操作）
     - `origin.ts`（`Origin` 溯源、`erasedOrigin`、`E0207` 视图逃逸与 `checkRetView` —— **预留 `FFI-2` `FfiLoan` / `ffiLoanRet` 扩展 Seam**）
     - `freeze.ts`（视图冻结锁 `frozenPlace`/`E0202`、同根写入冲突、预约冲突 `reserveConflict`）
     - `move.ts`（`ownPlace`、`E0201`/`E0211`/`E0214`、绑定/赋值状态迁移 —— **预留 `P39-2` `yield own` 扩展 Seam**）
     - `call.ts`（`callApply`、`applyCallAbsorb`、`checkArg`、`checkCall`、`checkCallModes`）
     - `flow.ts`（`checkFn`、`checkBranch`、`checkLoop`、`checkExpr` 控制流主干）
     - 严禁仅机械搬迁 22 个字段凑数字游戏：须按第 0 步读写矩阵将仅单模块使用的临时状态留在模块内，并对跨模块字段显式区分只读输入 / 账本 / 栈状态；不留转发壳、0 值循环；
  2. **消除 [`verify/borrow_cfg/build.ts`](../../../compiler/src/verify/borrow_cfg/build.ts) 7 个模块级全局变量**：将 `opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq` 收敛为显式 `BorrowCfgBuildCtx`，并从 [`state_reset.ts`](../../../compiler/src/state_reset.ts) 移除对应 7 项登记；
  3. 同步扩展 `patch_census.py` 动态扫描 `verify/ownership/*.ts`。
- **不做什么**：严禁借机修改任何借用/移动诊断判定规则或顺手修 Minor。
- **验收标准**：`impact_scan` 四类差异全 **`0`**；第 0 步实测的**字段读写矩阵跨模块写面显著收窄**；TS AST 校验 `verify/ownership/` **0 值循环**；`E37` 复位表净减 7 个全局变量；`E1`–`E50` 全绿 + `E16x` 0 差异。

---

### 4.7 `Ref-3`：`backend/c99/emit_expr.ts` 拆薄与打破 C99 后端 3 文件值循环（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化）**
- **前置**：紧接 `Std-Found-2b` 合入后，抢在 `P39-1` / `FFI-4` / `P-06 v2` 之前
- **第 0 步设计卡**：**是**（列出函数归属表、三角值循环打破方案与零输出 diff 验证方法）
- **核心交付**：
  1. **按职责拆薄 `emit_expr.ts`（5,029 行 → 4 文件各 ≤ 1,600 行）**：
     - `emit_coerce.ts`（`coerceValToExpected`、可空/Result/`dyn` 擦除与向下转型）
     - `emit_call.ts`（调用分派、方法/关联函数/闭包/算符调用与实参落点编排 —— **为 `FFI-4` `import c`/`extern("C")` 与 `P-06 v2` `fmt.write` 下沉留出独立文件**）
     - `emit_agg.ts`（`ConstructExpr`、元组/数组/切片/结构体/枚举构造与字段/下标发射 —— **为 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域留出独立文件**）
     - `emit_expr.ts`（瘦身为轻量主分派 + 标量/短路/控制流表达式）
  2. **打破 `emit_expr <-> emit_stmt <-> emit_domains` 3 文件值循环**：抽出公共底层辅助至 `emit_common.ts` 或经 `C99CodegenCtx` 显式注入只读发射回调表，使 `backend/c99/` 真实值循环数为 **0**。
- **验收标准**：`benchmarks/seed_10` 与核心套组 `--emit-c` 产物对比 **0 语义 diff**；TS AST 校验 `backend/c99/` **0 值循环**；`E43`/`E48`/`E49`/`E50` 全绿（含 32/64 位）。

---

### 4.8 `Ref-4b`：共用降级层 `backend/lower/` 4 个巨型函数拆解（P1 · 纯结构拆分）

- **切片类型**：**纯结构重构（严格 0 行为变化；不含 `arena_elide.ts` 平移）**
- **前置**：紧接 `Ref-3` 合入后，抢在 `P39-1`（第 6 类 `InlineBuf` GC 根）与 `FFI-3`（`@repr(C)` 布局）之前
- **第 0 步设计卡**：**是**（列出 4 个巨型函数的语义阶段划分与共享上下文结构体）
- **核心交付**：按清晰语义阶段拆解 `backend/lower/` 的 4 个超长闭包单函数（务实目标：**单函数 ≤ 500 行**，避免为凑行数制造无意义传参）：
  1. [`mono.ts`](../../../compiler/src/backend/lower/mono.ts#L461) `collectMonoProgram`（1,703 行）→ `seedMonoRoots` / `expandWorklist` / `resolveCallAndOp` / `materializeMonoItems`；
  2. [`gc_roots.ts`](../../../compiler/src/backend/lower/gc_roots.ts#L261) `lowerModuleRoots`（1,258 行）→ 拆出活跃集分析、安全点表与复合根宿主分派（**为 `P39-1` 第 6 类 `InlineBuf` 活前缀根留出插槽**）；
  3. [`gc_guards.ts`](../../../compiler/src/backend/lower/gc_guards.ts#L1090) `analyzeGcGuards`（890 行）→ 拆出借用路径识别、守卫区间合成阶段（**为 `M0.3.3` `E-2`/`E-3` 静态消检留出 Pass 边界**）；
  4. [`layout.ts`](../../../compiler/src/backend/lower/layout.ts#L360) `lowerInternal`（759 行）→ 按 `struct` / `enum` / `ref_ctor` / `array_tuple` 拆出独立布局器（**为 `FFI-3` `@repr(C)` `union`/位域/`packed`/`align` 留出插槽**）。
- **不做什么**：**不平移 `backend/js/arena_elide.ts`**（留待 `M0.3.3` 专项裁定，严格守住铁律 2）；不提前实现 `InlineBuf` 根或静态消检。
- **验收标准**：`--dump-lower` 与 `E44`/`E49`/`E50` 输出零差异；`E43` 0 违规；上述 4 个目标文件最大单函数 **≤ 500 行**。

---

### 4.9 延后评估池（按 `REF-Q3 = B` 移出前置关键路径）：`Ref-5a` & `Ref-5b`

待 `M0.3.1` `FFI-1` 收口后再按当时负载评估是否启动，不阻塞当前主线：
- **`Ref-5a`（纯结构拆 `compiler/runtime/jrt.ts` 11.3K 行）**：若 `FFI-2` `ForeignShadowArena` 实评体量较大，再在 `FFI-2` 前插队按域拆为 `compiler/runtime/jrt/{scalars,collections,domains,error,core}.ts`（严守独立预言机纪律，0 `verify/` / 0 `mono.ts` 依赖）；
- **`Ref-5b`（拆 `gen.ts` 7.2K 行 + 清 `E43` 白名单 + 关 `D190`）**：将 `verify/decl_check/impl_pat.ts` 下沉至 `sema/impl_pat.ts` 消减 `BACKEND_JS_WHITELIST`，按 `decl`/`stmt`/`expr`/`gc` 拆薄 `gen.ts`，并另开独立行为小步关闭 [`D190`](../../ledger/compiler.md#d190)（算符 `implId` 注解）。

---

## 5. 用户拍板决策总表（`REF-Q1`～`REF-Q3` · ✅ 2026-12-09 全部定案）

| 编号 | 决策议题 | 选项对比 | 拍板结论（2026-12-09） |
| :---: | :--- | :--- | :--- |
| **`REF-Q1`** | **[`D413`](../../ledger/compiler.md#d413) / `T20` 规范口径**：含栈 `dyn` 字段的聚合体（如 `struct Pair { d: dyn Show }`）能否求 `sizeof`/`alignof`？ | **A（向现行规范看齐）**：允许，统一按 `2P` 胖指针布局放开 `verify` 侧 `evalLayout` 并退役 `T20`（`R03 §2.2` 本就只禁裸 `dyn Trait`）；<br>**B（改规范，须走提案）**：禁止求 `sizeof`，修订 `R03 §2.2` 补明限制 | **✅ 选 A**：不改规范，由 **`Ref-1b`** 让编译器向现行 `R03 §2.2` 看齐并退役 `T20` |
| **`REF-Q2`** | **[`D414`](../../ledger/compiler.md#d414) / `T21` 归属**：与 `D421` 同改 `sema/type_subst.ts` 关联投影归约器，独立开单还是并入 `Std-Found-2a`？ | **A**：独立开 `Ref-1c`；<br>**B**：并入 `Std-Found-2a` 与 `D421` 同单处理 | **✅ 选 B**：并入 **`Std-Found-2a`** 同单关闭 `D414` 并退役 `T21` |
| **`REF-Q3`** | **`Ref-5`（`jrt.ts` / `gen.ts` 拆分）启动窗口** | **A**：`Ref-5a` 提前至 `FFI-2` 前；<br>**B**：整组延后，待 `FFI-1` 收口时再评估是否提前拆 `jrt.ts` | **✅ 选 B**：`Ref-5` 整体移出前置关键路径，不推迟 `M0.3.1` |

---

## 6. 风险控制与总体准出指标

| 指标 | 当前基线（`e0df9296`） | 完成前置波次（`Ref-0`～`Ref-4b` + `Std-Found-2a`）目标 |
| :--- | :---: | :---: |
| 在用临时措施 `TEMP(Txx)` | 3 项（`T20`～`T22`，已定 `v0.3` 退役） | **✅ 0 项（2026-12-10 实测归零）**（`T22` 随 `Ref-1a`、`T20` 随 `Ref-1b`、`T21` 随 `Std-Found-2a` 全部验收退役，`git grep "TEMP(T" compiler/` 为 0） |
| `compiler/src/` 真实值循环 | 2 处（含 C99 三角循环） | **1 处（待 `Ref-3` 实测）**（仅语言级 `call_sig <-> synth`） |
| `ownership_checker` 跨模块状态耦合 | 单体 5.8K 行、22 个类可变字段 | **✅ 已达标（`Ref-2` `9087dc65`）**：拆为 7 子模块严格无环 DAG，消减 5 字段、14 字段单写收窄 |
| `borrow_cfg/build.ts` 全局变量 | 7 个 | **✅ 0 个（`Ref-2` `9087dc65`）**（`E37` 复位表净减 7 项） |
| `patch_census.py` 源码覆盖盲区 | 26,344 行未覆盖 | **✅ 0 行盲区（`Ref-0` `51103a29` + `Ref-2` 补入 `verify/ownership`）** |
| `backend/lower/` 4 个巨型函数长度 | 759～1,703 行 | **全部 ≤ 500 行（待 `Ref-4b` 实测）**（按语义阶段拆解） |
| `solver.ts` 左深链（`D393`） | $O(N^3)$ 超线性退化 | **✅ $O(N)$ 线性并入 `E38` 常驻守卫（`Ref-4a` `5fb53a84`）** |
| Windows 本地 `regress.ts`（50 项口径） | 5 处脚本路径兼容断口（50 项待重测） | **✅ 2026-12-10 本机实测达成 50 / 50**（全量 `regress` 49/50，`Ref-0` 5 处全绿；顺手修复 `D436` 新增 `c99_abi_lower_tests.ts` `T14` 反斜杠归一后，定向复测 `E49` **14 / 14 通过**） |

---

## 7. 具体批次拆分与可立即开工排期表

按用户 2026-12-09 拍板结论，将全部前置工作收敛为 **3 个编排波次（含并行车道）**，各批次互不撞车、可直接起草交接单与 `batch.json`：

| 批次代号 | 并行车道 / 依赖 | 包含切片与目标 | 建议单数与节奏 |
| :--- | :--- | :--- | :--- |
| **批 A：`B-20261209-ref-wave0`**<br>*(✅ 2026-12-10 5/5 验收合入 `e5399ac2`)* | **编译器轨**（与批 A′ `Std-Found-4` 零冲突并行） | `Ref-0`（`51103a29`）→ `Ref-1a`（`12cc9834`，关 `D424`/退役 `T22`）→ `Ref-1b`（`d93c7cb7`，关 `D413`/退役 `T20`）→ `Ref-1d`（`7539d195`，关 `D412`+`D419`）→ `Ref-4a`（`5fb53a84`，关 `D393` + `E38` 锁） | ✅ 5 单全部验收合入 |
| **批 A′：`B-20261209-std-found-4`**<br>*(✅ 2026-12-10 验收合入 `28ecf88b`)* | **编排工具轨**（纯 `tools/orchestrator/`，与批 A 零冲突） | `Std-Found-4`（`frozen_jni` 仅盲写 `.jn` 模式 + 尾随 LF 归一化） | ✅ 1 单验收合入 |
| **批 B：`B-20261210-std-found-2`**<br>*(✅ 2026-12-10 2/2 合入 `39319877`，[`plan.md`](../../orchestrator/batches/B-20261210-std-found-2/plan.md))* | **标准库前置轨**（与批 B′ `Ref-2` 零冲突并行） | `Std-Found-2a`（`9fc55e8e`，关 `D414`～`D418` + `D421` + `D440`～`D442` 并退役 `T21`）→ `Std-Found-2b`（`094d748b`，落地 `P-42 v1.1` 76 处硬件算术原语 + C99 硬件指令真化） | ✅ 2 单全部合入，全仓 `TEMP` 归零 |
| **批 B′：`B-20261210-ref-ownership`**<br>*(✅ 2026-12-10 合入 `9087dc65`，[`plan.md`](../../orchestrator/batches/B-20261210-ref-ownership/plan.md))* | **所有权拆层轨**（纯 `verify/ownership*` + `borrow_cfg/build.ts`） | `Ref-2`（拆 `verify/ownership/` 7 模块无环 DAG + 消除 `borrow_cfg/build.ts` 7 全局变量） | ✅ 1 单合入（0 行为变化） |
| **批 C：`B-20261210-ref-c99-lower`**<br>*(已起草待开跑，[`plan.md`](../../orchestrator/batches/B-20261210-ref-c99-lower/plan.md))* | **后端拆层轨**（与批 C′ `B-20261210-std-found-3-5` 零冲突并行；收官即解锁 `M0.3.1`） | `Ref-3`（`c99/emit_expr` 拆 4 模块 + 破三角值循环）→ `Ref-4b`（`backend/lower/` 4 巨函数拆至 ≤ 500 行，不动 `arena_elide.ts`） | 2 单（纯结构拆分，0 行为变化） |
| **批 C′：`B-20261210-std-found-3-5`**<br>*(已起草待开跑，[`plan.md`](../../orchestrator/batches/B-20261210-std-found-3-5/plan.md))* | **标准库门禁与 Skill 轨**（纯 `tools/` + `.agents/skills/`，与批 C 零冲突并行） | `Std-Found-3`（`std_test` `C6` C99 双字长 + `C5` 硬预算 + `R-Std-7` 零 CJK）→ `Std-Found-5`（刷新 `jenny-coding` Skill） | 2 单（收官即解锁第一批正式版 `.jni` 人工共创冻结） |
| **独立归档单（随时穿插）** | 纯 `docs(archive)` | `compiler.md` 已验收条目归档迁入 `compiler_archive.md` + 归档 `2026-12-07_m0_2_3_c99_backend_plan.md` 与 `2026-12-08_c99_3_remediation_plan.md` | 1 笔纯文档提交 |

> **实施节奏与验收纪律**：每切片均须走 `plan → 第 0 步设计卡（按 §4 标注）→ G4 导出副本自检 → 独立验收（G5）` 闭环；所有纯结构切片严禁顺手夹带行为改动，所有目标值均须以提交态实测数字回填任务日志与验收报告。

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
2. **`Ref-4a` 关闭 `D420` 属于语言规则变更，不是算法修复。** 引入确定性递归深度 / 类型体积上限并报新诊断，会让原本可编译的程序被拒；台账 [`D302`](../../ledger/compiler.md#d302) 写明“待单态化 / 多态递归规范定界”。按 AGENTS.md 铁律 2、3，须先走提案（登记诊断码、改规范）再实施，不能放进算法切片。`D393` 部分可照原计划执行。
3. **`Ref-0` 第 4 项 Wasm 排雷结论不成立，且不应排在 P0。** `rt_core.h` 无条件 `#include <setjmp.h>`，`rt_gc.c` / `rt_handle.c` 共 8 处 `setjmp`（`wasi` 需额外异常处理编译选项）；`rt_core.c` / `rt_arena.c` 在非单线程模式下用 `pthread`。只改 `rt_stack.c` 3 行做不到“零修改编通全套 `runtime/c99/`”。此外这是 `v0.4` 以后的事，不属于“已排期下游特性必然撞上的真地雷”，与本计划铁律 4 冲突。建议从 `Ref-0` 删除，改记为 [Wasm 运行时设计稿](../../design/tools/wasm_runtime_architecture_design.md)的待办；§6 对应指标行一并删除。
4. **`Ref-1` 体量过大，应拆分。** 它一次做 4 个互相独立的行为修复（`D424`、`D412`+`D419`、`D414`、`D413`），横跨 `sema` / `verify` / `jrt` / `gen` / `lower` / `c99` 六层，且 `D413` 须等 `REF-Q1`，任一项卡住都会拖住其余各项。建议拆为：
   - **`Ref-1a`**：`D424` / `T22`（改动小，可立即开工）；
   - **`Ref-1b`**：`D413` / `T20`（`REF-Q1` 拍板后）；
   - **`Ref-1c`**：`D414` / `T21`，与 `D421` 同改 `sema/type_subst.ts`，建议并入 `Std-Found-2a`（即 `REF-Q2` 选 B）；
   - **`Ref-1d`**：`D412` + `D419` 常量求值收敛。

### A.3 建议修改

5. **`Ref-2` 的“`K: 22 → 0`”指标易被数字游戏化。** `K` 统计类内非只读 `private` 字段；把 22 个字段原样搬进 `OwnershipCtx` 即可归零，可变状态并未减少。验收应改看第 0 步设计卡给出的“各子模块对每个字段的读写矩阵”是否收窄。`borrow_cfg/build.ts` 去全局变量是真实收益，保留。
6. **§3 排期图与正文不一致，且推迟已拍板排期。** 图中 `Ref-4a → Ref-2` 两者无文件重叠，找不到依赖理由，又与 §3 第 3 条“`Ref-2` 可与 `Std-Found-2b` 并行”矛盾，建议删除该边或写明理由。更重要的是：`M0.3.1` 前串起了 `Ref-0 → Ref-1 → Std-Found-2a → 2b → Ref-3 → Ref-4b`，会推迟已拍板的 [`P-02` / `P-39` 落地计划](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)（原定 `M0.2.3` 准出后集中落地）。计划应明说推迟幅度并同步修订该计划与[标准库前置清障计划](../2026-12-08_std_foundation_remediation_plan.md)，不能只体现在图上。
7. **基线状态过期，遗漏 `D437`。** 表头基线 `bb6373c6` 与图中 `V02` 节点仍写“出口在途”，应更新为“`v0.2` 出口条件已满足、`T20`～`T22` 定延期到 `v0.3` 退役”。[`D437`](../../ledger/compiler.md#d437)（句柄运行时经只读接收者写回槽位，修好后 Clang 也可加 `-Werror=incompatible-pointer-types`）与 `Ref-1` 同属三端口径问题，建议列入或写明不在范围内。
8. **其他：**
   - `Ref-4b` “单函数 ≤ 250 行”过于激进：1,703 行闭包共享大量捕获状态，硬拆到 250 行易产生只为凑行数的上下文参数，建议改为“按阶段拆，单函数 ≤ 500 行”；
   - [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) 已在同一提交（`329868cc`）中全量重写，它是 AGENTS.md 直接引用的规则文档，本次评审未核对其内容，建议单独过一遍。

### A.4 对 `REF-Q1`～`Q3` 的建议

| 决策 | 建议 | 理由 |
| :---: | :---: | :--- |
| `REF-Q1` | **A** | `R03 §2.2` 只禁止裸 `dyn Trait`，选 A 是让编译器向现行规范看齐；选 B 才是改规范，须走提案。正文应写明这一区别。 |
| `REF-Q2` | **B**（`D414` 并入 `Std-Found-2a`） | 与 A.2-4 拆分一致：同一文件、同一机制，不必分两单切换。 |
| `REF-Q3` | **B**（`Ref-5` 整组延后） | `FFI-2` 尚远，按铁律 4 不急；待 `FFI-1` 收口时再评估是否提前拆 `jrt.ts`。 |

---

## 附录 B：`v2` 修订对账与用户拍板结论（2026-12-09）

> 2026-12-09 用户审阅[附录 A](#附录-a评审意见2026-12-09claude-code)后全按推荐拍板，本附录记录逐条修订落点（附录 A 原文一字未改）：

| 来源条号 | 修订落点 |
| :--- | :--- |
| **A.2-1**（`arena_elide.ts` 平移违背铁律 2） | 从 §1.2、§2、§3、§4.8 全部移除 `arena_elide.ts` 平移，留待 `M0.3.3` 立项时专卡裁定 |
| **A.2-2**（`D420` 属规则变更须走提案） | 从 §4.5 `Ref-4a` 移除 `D420`（改列 §2 范围外、另走提案），`Ref-4a` 专注纯算法线性化 `D393` + `E38` 锁 |
| **A.2-3**（`Ref-0` Wasm 排雷结论不成立） | 从 §1.1、§1.2、§2、§4.1 `Ref-0` 与 §6 删除 Wasm / `rt_stack.c` 项，留归 Wasm 设计稿 §2.2 |
| **A.2-4**（`Ref-1` 过大须拆分） | 拆为 `Ref-1a`（`D424`/`T22`）、`Ref-1b`（`D413`/`T20`）、`Ref-1d`（`D412`+`D419`），`D414`/`T21` 按 `REF-Q2 = B` 并入 `Std-Found-2a` |
| **A.1**（`SemaDiagnostic` 与 Windows 计数） | 更正 `SemaDiagnostic` 为纯类型归位（非运行期断环）；Windows `regress.ts` 改标 50 项口径待实测 |
| **A.3-5**（`Ref-2` `K: 22 → 0` 防游戏化） | 验收改以第 0 步设计卡实测的字段读写矩阵收窄 + `borrow_cfg/build.ts` 净删 7 个全局变量为准 |
| **A.3-6**（排期图伪边与 `M0.3.1` 顺延） | 删除 §3 图中多余的 `Ref-4a → Ref-2` 边，新增 §3.2 显式说明对 `M0.3.1` 的排期影响并同步修订两份衔接计划 |
| **A.3-7**（基线刷新与 `D437`） | 基线刷新至 `e0df9296`（`v0.2` 出口条件已全部满足）；§2 明示 `D437` 需先定规范口径、不纳入本计划 |
| **A.3-8**（`Ref-4b` 行数目标与架构图纸复核） | `Ref-4b` 单函数目标放宽至 **≤ 500 行**；`Ref-0` 增列对 `329868cc` 重写的 `compiler_architecture_guide.md` 快速抽检核对 |
| **`REF-Q1`～`Q3` 拍板** | **`REF-Q1 = A`**（向现行 `R03 §2.2` 看齐）、**`REF-Q2 = B`**（`D414`/`T21` 并入 `Std-Found-2a`）、**`REF-Q3 = B`**（`Ref-5` 延后至 `FFI-1` 收口再评估）；新增 §7 可直接派发的批次排期表 |
