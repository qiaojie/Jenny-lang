# 任务日志：T-20261128-s2-4-3-gc-jrt-runtime

- **任务**：`S2.4-3` `jrt` 托管堆运行时——统一 `rc`、`REFCOUNT_OVERFLOW`、按需弱侧表、`gc fn` / `gc dyn`、§8.4 复制型 `for` 脱糖与形式化轨迹回放（退役 `T15`）
- **批次**：`B-20261128-s2-4-3-gc-jrt-runtime`
- **工作分支**：`orch/T-20261128-s2-4-3-gc-jrt-runtime`（起点基线 `origin/develop` = `cb71eac1`）
- **交接单**：[`docs/handoff/T-20261128-s2-4-3-gc-jrt-runtime.md`](../../handoff/T-20261128-s2-4-3-gc-jrt-runtime.md)
- **前序依赖**：`S2.4-1`（[`T-20261128-s2-4-1-gc-gate-static.md`](./T-20261128-s2-4-1-gc-gate-static.md)，已合入 `develop`）；并行单 `S2.4-2`（`gc_policy`，改 `module/package.ts`、CLI 与 `verify/gc/`，与本单 `runtime/`、`backend/js/`、`tests/runtime/` 源码零重叠，仅回测清单与台账需后合入方解冲突）
- **当前状态**：第 0 步结构设计卡与触点扫描完成，待独立验收线复核（`STEP0_REVIEW`）；本阶段未修改任何编译器源码、运行时、规范或语料。

---

## 0. 总览（改什么 / 不改什么 / Fuzz 种子规划 / 规模评估）

### 0.1 起点基线现状实测（`HEAD = cb71eac1`，未改任何代码）

1. **`compiler/runtime/jrt.ts`（5,901 行）**：尚无任何 `gc` 运行期表示、`JnGcHeapDomain` 或弱侧表；`Value` 联合类型（L366-389）、`copy`（L2288）、`dropValue`（L2323）、`storage`（L5382）、`eq`（L3440）、`valHash`（L3585）、`valClone`（L4570）、`defaultOfType`（L4539）、`deref`（L1873）、`derefPlace`（L4469）、`call`（L4341）、`callFn`（L5664）、`matchAt`（L5446）、`probe`（L5627）、`ownArg`（L2707）均未覆盖 `gc` / `gc_weak`。
2. **`compiler/src/backend/js/gen.ts`（5,042 行）**：
   - `TEMP(T15)` 守卫位于 L66（import）、L409（`gcNominalDecls` 侧信道字段）、L475-476、L1254-1256、L1282-1284、L1594-1596、L2077-2079；
   - `NewExpr`（L3508）对 `gc` 抛 `Unsupported("new gc（vnext）")`；
   - `dictCode`（L4037）仅放行 `heap` / `handle` / `borrow`，对 `gc` / `gc(weak)` 返回 `null`；
   - `leafDyn`（L3550-3555）未区分 `ToDyn.to` 是否为栈 `TypeDyn`，会将 `compat.ts:198` 给 `gc T → gc dyn Trait` 挂的 `ToDyn` 误按栈 `dyn` 借用处理；`argByParam`（L4563）对所有 `TypeRef(_, TypeDyn)` 调 `dynOfExpr`，未将 `gc dyn` 与 `heap dyn` 区分；
   - `forStmt`（L2690-2728）统一走 `J.iterView(rt, src, st)` 创建切片视图，未对 `gc` 路径线性容器执行 `next/03 §8.4` 免视图槽位索引脱糖；
   - `emitGenericMethodCall`（L4141）与 `callArgParamType`（L4537）未对强 `gc T` 做一层自动脱壳剥离。
3. **`compiler/src/verify/gc/gc_runtime_guard.ts`（148 行）**：全仓检索仅在 `verify/gc/index.ts:43-44` 与 `backend/js/gen.ts:66` 被引用，只服务于 `TEMP(T15)`，随本单整体删除。
4. **`compiler/src/backend/js/run.ts`（569 行）**：L474 `if (t.ctor !== "heap") throw new NoDriver(...)` 对 `gc` 抛 `NoDriver`；`runOneInner`（L158-194）跨多个 `test` 共享同一 `Runtime`，尚未按 W2-1 隔离每 `test` 独立 `JnGcHeapDomain`。
5. **`compiler/tests/runtime/exec_tests.ts` #108（L5062-5095）**：锁定 `T15` 使 `new gc` 与含 `gc` 声明报 `unrunnable`。
6. **35 号公理语料**（[`docs/design/specs/tests/35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md) L1087、L1104）：`A16-P1` 与 `A16-N1` 均为 `mode=parse`；`compiler/tools/k0_axiom_examples.ts` 的 `HARNESS` 仅含 `A9-P1` / `A10-P1` / `A11-P1` / `A11-N2` / `A15-P1`。
7. **`S2.4-1` 写成 `exec: skip` 的 `gc` 正例**：经全仓检索共 **24 个文件**（清单见 §3.3）。
8. **形式化轨迹向量**（[`formal/vectors/gc_rc_guard_traces.json`](../../../formal/vectors/gc_rc_guard_traces.json)）：`smallWorld = { objIds:[1,2], slots:[1,2], weakEntries:[1], weakSlots:[1,2], genMax:2, maxGuards:2, rcMax:4, kbReadMax:2 }`；共 20 条轨迹，其中 `targetSlice === "S2.4"` 恰好 **10 条**（`T01`～`T04`、`T08`～`T12`、`T15`），`targetSlice === "S2.5"` 恰好 **10 条**（`T05`～`T07`、`T13`～`T14`、`T16`～`T20`）。
9. **`patch_census.py compiler` 基线**：`S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`（其中 `backend/js/gen.ts` 为 `S=9 / F=4 / T=0 / R=52 / W=14 / K=11 / G=1`，`../runtime/jrt.ts` 为 `S=0 / F=0 / T=0 / R=65 / W=1 / K=6 / G=0`）。

### 0.2 改什么

1. **新建 `compiler/runtime/gc_rt.ts`（Q9）**：集中承载托管堆抽象机全部状态与原语（`JnGcHeader` 字段与标志、`GcObj`、`GcRefV`、`GcWeakV`、`JnGcWeakTable`、`JnGcHeapDomain`、`GcHost` 接口），`jrt.ts` 只做薄接线；纳入 `E18`（`jrt_tests.ts:1921`）架构独立性导入守卫。
2. **统一引用计数与立即析构（`next/03 §2.2, §4.1–§4.3`；`GC-D1`、`GC-D3`）**：接入 `jrt.ts` 类型驱动的 `copy`（含复合值中途溢出原子回滚）、`dropValue`、`storage`、`use`、`take`、`ownArg`、`assign`、`lwrite`、`ret`、`retBinding`；实现 `rc` 归零先失效弱项 → 入显式 FIFO 析构队列迭代级联（防深链爆栈）→ 置 `DEAD` → 合成析构 → 入 `pending_free`，以及 §4.2 末段钩子故障四步拆除协议；任何对 `DEAD` 对象的访问报 `Violation("UAF")`。
3. **`REFCOUNT_OVERFLOW` 原子回滚与测试注入（`next/03 §2.2 #5`；`GC-D2`）**：在 `gcRetain` 唯一入口守住 `rc == rcMax` 原子撤回并抛可恢复级 `Fault("REFCOUNT_OVERFLOW")`；在 `RuntimeOptions` 新增仅限测试/工具的 `gcRcMax` / `gcGenMax` 注入项（默认 `0xffff_ffff`，语言层不可见）；补齐无守卫直达上限 3 种单测（`retain`、`upgrade`、覆写第 ① 步）。
4. **按需弱侧表与 C15 规范化（`next/03 §5`；`GC-D4`）**：`obj.weak()` 1:1 复用表项且不动 `rc`；销毁时 `obj = null` 并按 `gen < genMax ? gen + 1 : retired` 推进/退役；`upgrade()` / `is_alive()` / `==` / `!=` / `eq()` 遇空或失效均按 C15 规范化为内建 `null`；`gc(weak) T` 的 `Default.default()` 返回 `null`。
5. **原位覆写、`gc fn`、`gc dyn`（`core/02 §2.3.1`、`next/03 §8.6 #7`、`next/01 §2.3`；Q2、Q8、`GC-D5`）**：
   - `*g = rhs` / `*g op= rhs` / `g.f = rhs` / `g[i] = rhs` 经 `gcPlaceLoc` 改写对象槽，保持 `GcObj.id`、`rc` 与弱表项不变，遵循先写后析构旧值；
   - `new gc fn[...]` 将闭包 `{ k: "hfn", fn, env }` 装入托管对象，`[copy x]` 对 `gc` 自动 `retain`，环境销毁经 `dropValue` 逆序 `release` 全部捕获；`callFn` 校验存活后分派；
   - `gc T → gc dyn Trait` 修复 `gen.ts` `leafDyn` 与 `argByParam` 边界，保留强持有与精确 `retain`/`release`；`gc dyn` 虚方法调用与 `.dyn_type_id()` 透明穿透；`if d is Concrete(b)` 向下转型按 `storage(GcRefV) === "shared"` 经 `bindPayload` 自动 `retain` 产出独立拥有 `gc Concrete`。
6. **§8.4 槽位索引 `for` 脱糖（复制型元素，Q7）**：对 `gc` 路径上的线性容器（`Vec<T>`、`[N]T`、`String`），在 `gen.ts` `forStmt` 脱糖为免视图槽位索引循环（每轮重读 `rt.len(src)` 与 `rt.index(src, i)`，复制型元素经 `bindPayload` 拷贝/retain 建立词法根、轮末释放，别名 `push`/`clear`/`realloc` 不触发视图失效）。
7. **形式化轨迹回放（`E18`）**：在 `jrt_tests.ts` 读入 `formal/vectors/gc_rc_guard_traces.json`，从 `smallWorld` 动态读取配置，回放全部 10 条 `targetSlice === "S2.4"` 轨迹并逐歩断言全部公开观测，显式跳过并计数 10 条 `S2.5` 轨迹。
8. **退役 `T15`、正例转真跑、35 号 `A16-P1`/`A16-N1` 转 `run`、落地两个过渡窗口临时措施**：
   - 删除 `gen.ts` `TEMP(T15)` 与 `compiler/src/verify/gc/gc_runtime_guard.ts`（并移除 `verify/gc/index.ts` 重导出）；
   - `run.ts` 支持 per-test 独立 `JnGcHeapDomain` 生命周期与 `gc` 全族自动驱动；
   - 更新 `exec_tests.ts` #108 为真实执行断言；
   - 24 条 `S2.4-1` `exec: skip` 语料中 22 条转真实执行并断言有效结果/析构次数，2 条非 `gc` 阻塞（`D274`、`M6`）更新 skip 理由（详见 §3.3）；
   - 35 号 `A16-P1`、`A16-N1` 切 `mode=run` 并接入 `k0_axiom_examples.ts` 运行级驱动，同步 35 号覆盖矩阵与实测表；
   - 实施阶段通过 `node tools/ledger_seq.ts alloc T 2 --task T-20261128-s2-4-3-gc-jrt-runtime` 领 2 个 T 号，落实 `KA/KB` 窗口（随 `S2.5` 退役）与域结束残余对象窗口（随 `S2.7` 退役），配锁定探针，并在台账退役 `T15`、同步 `regression_catalog.md`。

### 0.3 不改什么

- **不改语言规范与前端静态检查器**：不碰 `docs/design/specs/` 语言正文（仅同步 35 号测试文档的 `A16-P1`/`A16-N1` 模式与实测表）、不碰 `frontend/`、`resolve/`、`verify/`（除删除仅服务 `T15` 的 `verify/gc/gc_runtime_guard.ts` 及 `verify/gc/index.ts` 中对应重导出）。
- **不做 `S2.5`**：不实现 `KA` / `KB` 隐式守卫织入、`RUNTIME_BORROW_VIOLATION`、`BORROW_COUNT_OVERFLOW`、`UniqueMove` 元素 `for` 的 `KB` 读登记、`T05`～`T07` 与其余 `S2.5` 轨迹。
- **不做 `S2.6` / `S2.7`**：不实现影子帧根布局、`trace_fn` / `detach_fn`、四项独立审计、后备追踪、两遍清扫、同步域结束第 2～7 步、`rc_only` 第 5 步环检出（`GC_CYCLE_LEAK_DETECTED`）。
- **不做 `S2.4-2`**：不碰 `gc_policy`、`module/package.ts`、CLI 策略参数。
- **不改 `fuzz` 生成器**：暂不在 `fuzz.ts` 增加 `gc` 算子（写入需留意事项）。
- **不顺手实现 `D274`（`StaticDecl` 代码生成）或 `HashMap` 内建**：均属不同根因的独立范围，保留在既有台账 / `v0.3` 路线。

### 0.4 连带修复项判定（实施 SOP §4.3）

- 扫描确认 `jrt.ts:2707` `ownArg` 遗漏 `SharedValue` 具名位置省略 `own` 时的 `copy`（会导致用户函数 `fn f(own g: gc T)` 省略 `own` 时把 `Loc` 存进拥有槽）。这本身属于本单 `gc` `CopyLike` 计数织入的核心需求，非范围外连带修复。无其他范围外既有缺陷需扩单。

### 0.5 Fuzz 种子规划（编排模式 §4b）

- 本批次号段：`[103122000, 103123000)`；经查全局 `docs/tests/fuzz_seeds.json` 的 `historical_used_seeds` 与 `allocations`，该号段内已用种子为 `[]`（0 冲突）；本批次目录下尚无 `fuzz_seeds.json`。
- **实施阶段（`IMPLEMENTING`）计划**：新建 `docs/orchestrator/batches/B-20261128-s2-4-3-gc-jrt-runtime/fuzz_seeds.json`，按标准 schema 顺序分配 `103122000`（`phase: "IMPLEMENTING"`），运行 `node tools/fuzz.ts --n 3000 --seed 103122000 --show 0` 验证健全性缺陷 0 / 0，**严禁修改全局 `docs/tests/fuzz_seeds.json`**。

### 0.6 规模评估

- 预估体量：`gc_rt.ts` 新建约 `420～500` 行；`jrt.ts` 薄接线约 `140～180` 行；`gen.ts` 净增约 `60～90` 行（含删除 `T15`）；`run.ts` 约 `90～120` 行；删除 `gc_runtime_guard.ts`（-148 行）；`jrt_tests.ts` / `exec_tests.ts` / `k0_axiom_examples.ts` / 22 条语料去 skip + 2 条更新注释 + 35 号 / 台账 / 回测清单。
- **结论：无需拆单**。模块边界清晰（`gc_rt.ts` 与 `arena_rt.ts` 同构），全单可在单次实施会话内闭环交付与充分验证。

---

## 1. 结构设计卡（`compiler/runtime/gc_rt.ts`，遵循实施 SOP §4.2）

### 1.1 依赖边界与零平行状态表核查

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 流水线逐阶段核对：

| 流水线阶段 | 读写托管堆运行期状态 | 是否存在平行表 | 依赖边界 |
| :--- | :--- | :-: | :--- |
| 前端 / 解析 / 去糖（`frontend/`、`core/`） | 不读写 | 无 | 无变更 |
| 名字解析 / 静态检查（`resolve/`、`verify/`） | 不读写（仅删 `verify/gc/gc_runtime_guard.ts` 临时模块） | 无 | 静态规则单一真值在 `verify/gc/` 与 `domains.jni` |
| 代码生成（`backend/js/gen.ts`） | **只发射** `rt.gc*` 与通用 `rt.*` 调用；不再 import `verify/gc/` | 无 | 彻底解除 `T15` 引入的 `gen.ts → verify/gc/` 临时导入 |
| 运行时宿主（`runtime/jrt.ts`） | 持有 `gcDomain: JnGcHeapDomain`，做薄胶水转发至 `gc_rt.ts` | 无 | 所有 `gc` 状态唯一存放在 `this.gcDomain`；不复用 `this.res` 混报重复泄漏 |
| 托管堆本体（`runtime/gc_rt.ts`） | **唯一状态拥有者**（对象头、弱侧表、析构队列、待归还队列、活跃对象集） | 无 | 只 import `./jrt.ts` 基础类型与异常类，**严禁 import `verify/`、`backend/`、`sema/`**；零模块级可变状态（E37 安全）；纳入 `jrt_tests.ts:1921` 导入守卫 |
| 驱动与运行器（`backend/js/run.ts`、`tools/k0_axiom_examples.ts`） | 仅调 `rt.beginGcDomain()` / `rt.endGcDomain()` / `rt.gcAlloc()` / `rt.gcWeakCreate()` / `rt.gcFn()` 与只读快照 | 无 | 只经 `jrt.ts` 公开接口 |

### 1.2 核心数据结构表示（对齐 `next/03 §2.1, §2.4, §5.1`）

```ts
// 标志位（对齐 next/03 §2.1 JnGcHeader.flags）
export const JN_GC_FLAG_MARKED   = 0x01; // 预留 S2.7 后备追踪
export const JN_GC_FLAG_HAS_WEAK = 0x02; // 曾派生弱引用：归零即失效弱项
export const JN_GC_FLAG_DEAD     = 0x04; // 已析构、待物理归还（进入析构即置位）
export const JN_GC_FLAG_ACCESSED = 0x08; // 预留 S2.5 KB 访问登记快路径
export const JN_GC_WEAK_NULL_IDX = 0xffff_ffff; // u32::MAX，内建 null 哨兵
export const JN_GC_RC_DEFAULT_MAX  = 0xffff_ffff; // u32::MAX
export const JN_GC_GEN_DEFAULT_MAX = 0xffff_ffff; // u32::MAX

/** 托管对象实体（抽象机地址稳定，id 终身恒定） */
export interface GcObj {
  readonly id: number;              // 域内从 1 递增的逻辑身份（供 == / hash / 轨迹观测）
  readonly typeName: string;        // 诊断与事件记录类型名
  readonly site: string;            // 分配点位
  readonly domain: JnGcHeapDomain;  // 归属逻辑堆域（防跨域访问）
  readonly isFn: boolean;           // true 表示 gc fn 闭包对象（禁 .weak()、不自动脱壳）
  rc: number;                       // 统一强引用计数（初始 1，上限 domain.rcMax）
  flags: number;                    // JN_GC_FLAG_*
  weakEntryIdx: number;             // -1 表示未分配弱表项；>= 0 表示 O(1) 1:1 弱表项下标
  readonly cell: Cell;              // 对象载荷槽位（*g = rhs 原位改写 cell.value，不换对象）
}

/** 强托管引用值（8B 裸指针抽象，gc T / gc dyn Trait / gc fn 统一表示；gc? T 的空值为 JS null） */
export interface GcRefV {
  readonly k: "gc";
  readonly obj: GcObj;
}

/** 弱托管引用值（8B { entry_idx, gen }，TrivialCopy；内建空值为 JS null 或 entryIdx === u32::MAX） */
export interface GcWeakV {
  readonly k: "gc_weak";
  entryIdx: number;                 // C15 观测规范化时就地写回 JN_GC_WEAK_NULL_IDX
  gen: number;                      // C15 观测规范化时就地写回 0
  readonly domain: JnGcHeapDomain;
}

/** 弱侧表项（next/03 §5.1；gen 初始 1，触顶 genMax 后永久退役） */
export interface JnGcWeakEntry {
  obj: GcObj | null;
  gen: number;
  retired: boolean;
}

export interface JnGcWeakTable {
  readonly entries: JnGcWeakEntry[];
  readonly free: number[];          // 仅存放 !retired 且 obj === null 的空闲下标
  readonly genMax: number;
}

/** 逻辑托管堆域（next/03 §2.4，每 test 独立实例，W2-1） */
export interface JnGcHeapDomain {
  readonly id: number;
  readonly rcMax: number;
  readonly weakTable: JnGcWeakTable;
  nextObjId: number;
  readonly liveObjs: Set<GcObj>;    // 未 DEAD 且 rc > 0 的活跃对象集合
  readonly allObjs: GcObj[];        // 域内全部分配记录（供轨迹回放 aliveObjs/deadObjs 观测）
  readonly destroyQueue: GcObj[];   // 显式 FIFO 析构队列（防深链递归爆栈，§4.2）
  readonly pendingFree: GcObj[];    // 待归还队列：尸体唯一所有者（§4.3）
  destroying: boolean;              // 正在排空 destroyQueue，防重入
  inFinalizer: boolean;             // 析构期间置位（§4.2）
  teardownFaulting: boolean;        // 钩子故障四步拆除态（§4.2 末段）
  closed: boolean;                  // 域已结束标记
  lastOverflow: { readonly objId: number; readonly rc: number; readonly rcMax: number; readonly site: string } | null;
}

/** 宿主 Runtime 向 gc_rt 暴露的最小原语接口（照 ArenaHost 范式，零循环依赖） */
export interface GcHost {
  nextCellId(): number;
  dropValue(v: Value, site: string): void;
  coerceSlot(v: Value, ty: string | null, site: string): Value;
  coerceCellWrite(c: Cell, v: Value, site: string): Value;
  recordDropEvent(typeName: string, site: string): void;
  assertion(msg: string): never;
}
```

### 1.3 `gc_rt.ts` 对外原语清单

| 原语 | 签名 | 核心语义与防线 |
| :--- | :--- | :--- |
| `createGcDomain` | `(id, opts?) -> JnGcHeapDomain` | 按 `opts.gcRcMax ?? 0xffff_ffff`、`opts.gcGenMax ?? 0xffff_ffff` 初始化空域（零成本） |
| `gcAlloc` | `(host, domain, typeName, val, site, innerTy?, isFn?) -> GcRefV` | 检查域未封闭；创建 `GcObj`（`rc = 1`, `flags = 0`, `weakEntryIdx = -1`），入 `liveObjs` |
| `gcRetain` | `(ref, site) -> GcRefV` | 检 `DEAD` / 域已闭（报 `UAF`）；若 `obj.rc >= domain.rcMax` 记 `lastOverflow`、不动 `rc` 抛 `Fault("REFCOUNT_OVERFLOW")`；否则 `obj.rc++` 返回 `{ k: "gc", obj }` |
| `gcRelease` | `(host, ref, site) -> void` | 检 `DEAD` / `rc <= 0`（内部断言防下溢/双释）；`obj.rc--`；若 `> 0` 返回；归零瞬间：① 若 `HAS_WEAK` 立即 `gcWeakInvalidate`；② 推入 `destroyQueue`；③ 若 `destroying` 已真则由外层循环接手；④ 外层迭代循环：`inFinalizer = true` → 出队 `cur` → 置 `DEAD`、移出 `liveObjs`、记 drop 事件 → 合成析构 `host.dropValue(cur.cell.value, site)`（捕获可恢复 `Fault` 时执行 §4.2 末段四步拆除：完成 `cur` 剩余字段与入 `pendingFree`、置 `teardownFaulting`、排空 `destroyQueue`、复位 `destroying/inFinalizer` 后重抛首次故障；拆除中再故障升格 `Fault("FAULT_DURING_TEARDOWN")`）→ 置 `cur.cell.dead = true` → 推入 `pendingFree` |
| `gcCheckAlive` | `(ref, site) -> GcObj` | 域已闭或 `(obj.flags & JN_GC_FLAG_DEAD) !== 0` 或 `obj.rc <= 0` 立即抛 `Violation("UAF")` |
| `gcDerefVal` | `(ref, site) -> Value` | 经 `gcCheckAlive` 后返回 `obj.cell.value` |
| `gcPlaceLoc` | `(ref, site, hostRoot?) -> Loc` | 经 `gcCheckAlive` 后返回指向 `obj.cell` 的 `Loc`（与 `boxLoc` 同构，透传 `root`；标 `// TEMP(Txx1)` 注记 `S2.5` 接 `KA/KB`） |
| `gcOverwriteInPlace` | `(host, ref, newVal, site) -> void` | 经 `gcCheckAlive` 校验；`coerceCellWrite` 定型新值 → 暂存 `old = obj.cell.value` → 写入 `obj.cell.value = next`（保持 `id`/`rc`/`weakEntryIdx` 不变）→ `host.dropValue(old, site)` |
| `gcWeakCreate` | `(ref, site) -> GcWeakV` | 经 `gcCheckAlive`；若 `obj.isFn` 抛 `TypeConfusion`；不动 `rc`；若 `obj.weakEntryIdx >= 0` 直接 1:1 复用返回快照 `{ entryIdx, gen }`；否则优先从 `weakTable.free` 弹出非退役空闲项（或追加新项 `gen = 1`），写 `entry.obj = obj`、`obj.weakEntryIdx = idx`、置 `HAS_WEAK`，返回快照 |
| `gcWeakInvalidate` | `(obj) -> void` | 若 `obj.weakEntryIdx < 0` 返回；取 `entry` 置 `entry.obj = null`、`obj.weakEntryIdx = -1`；若 `entry.gen < weakTable.genMax` 则 `entry.gen++` 且压回 `free`，否则 `entry.retired = true`（不递增、不入 `free`、永不复用） |
| `gcWeakUpgrade` | `(w, site) -> GcRefV | null` | `w === null` 或 `w.entryIdx === JN_GC_WEAK_NULL_IDX` 返回 `null`；查表项若 `entry.obj === null || entry.gen !== w.gen || (entry.obj.flags & DEAD) !== 0` 则 C15 规范化 `w.entryIdx = u32::MAX; w.gen = 0` 并返回 `null`；否则调 `gcRetain({ k: "gc", obj: entry.obj }, site)` 返回强引用 |
| `gcWeakIsAlive` | `(w, site) -> boolean` | 同上校验（不动 `rc`），空或失效时 C15 规范化并返回 `false`，存活返回 `true` |
| `gcWeakEq` | `(a, b, site) -> boolean` | 先对 `a`、`b` 各自执行 C15 规范化判活；均空/失效返回 `true`，一空一活返回 `false`，均活比较 `a.entryIdx === b.entryIdx && a.gen === b.gen && a.domain === b.domain` |
| `gcRefEq` | `(a, b, site) -> boolean` | 均 `null` 返回 `true`；一 `null` 一强引用返回 `false`；均强引用比较 `a.obj === b.obj`（即 `id` 身份相等，不解引用内容） |
| `gcRefHash` | `(ref, site) -> bigint` | 经 `gcCheckAlive` 后按终身恒定的 `BigInt(obj.id)` 混入 `FNV64` 计算 64 位非碰撞散列（与 `gcRefEq` 恒一致） |
| `endGcDomain` | `(domain, site) -> { residual: GcObj[] }` | 第 6 步：排空 `pendingFree`；检查 `liveObjs` 收集残余存活对象（标 `// TEMP(Txx2)`）；第 7 步：清空弱表、置 `domain.closed = true`；返回残余列表供 `runOneInner` 报告失败 |
| `gcDomainSnapshot` | `(domain) -> GcDomainSnapshot` | 只读观测：`{ aliveIds, deadIds, liveCount, pendingFreeCount, weakEntries, retiredWeakCount, lastOverflow }` |

### 1.4 测试注入办法（列入 `## 请验收线确认项`）

在 `compiler/runtime/jrt.ts:703` `RuntimeOptions` 中新增两个与既有 `genCap` / `borrowCap` / `arenaGenCap` / `arenaBorrowCap` 完全同构的可选字段：

```ts
export interface RuntimeOptions {
  readonly strict?: boolean;
  readonly genCap?: number;
  readonly borrowCap?: number;
  readonly arenaGenCap?: number;
  readonly arenaBorrowCap?: number;
  readonly arenaAllocCap?: number;
  readonly gcRcMax?: number;   // 仅测试/工具注入，默认 0xffff_ffff（u32::MAX）
  readonly gcGenMax?: number;  // 仅测试/工具注入，默认 0xffff_ffff（u32::MAX）
}
```

- **不可见性保证**：不新增任何语言语法、内建函数、CLI 开关或环境变量；普通 `jenny run` 与全部规范语料均使用默认值 `0xffff_ffff`。
- **使用点**：
  1. `jrt_tests.ts` 轨迹回放：从 `formal/vectors/gc_rc_guard_traces.json` 的 `smallWorld.rcMax`（`4`）与 `smallWorld.genMax`（`2`）动态读取并注入（不在测试中硬编码常量，`B1` 告知 3）；
  2. `jrt_tests.ts` 无守卫溢出 3 种单测与弱表退役单测：注入小上限（如 `gcRcMax: 3`, `gcGenMax: 2`）；
  3. `compiler/tools/k0_axiom_examples.ts` 的 `A16-N1` harness：经 `load(..., { gcRcMax: 8 })` 注入，使 `while true { keep.push(n) }` 在 8 次迭代内确定性抛 `REFCOUNT_OVERFLOW` 并观测到 `lastOverflow.rc === 8`（详见 §6.3）。

### 1.5 `gen.ts` 与 `jrt.ts` 调用点清单

#### A. `compiler/src/backend/js/gen.ts` 改动点

| 位置 | 现状 | 本单改动 |
| :--- | :--- | :--- |
| L66, L409, L475-476, L1254-1256, L1282-1284, L1594-1596, L2077-2079 | `TEMP(T15)` 导入与四处 `findRuntimeGcUsage` 守卫 | **全部删除**（退役 `T15`，`K` 净减 1，解除 `gen.ts → verify/gc/` 导入） |
| L3473-3524 `NewExpr` | L3508 仅允许 `heap` / `handle`（`stack`/`arena` 在前），对 `gc` 抛 `Unsupported` | 新增 `e.head.ctor === "gc"`：① 操作数为 `ClosureExpr` 时调 `this.closure(e.operand, true)` 并发射 `rt.gcFn(cl.fn, cl.env ?? "[]", st)`；② 其余构造事务先求值操作数 `v = this.gv(e.operand, newInnerTy)`，再发射 `rt.gcAlloc(tn, v, st, innerSlotArg)` |
| L3550-3555 `leafDyn` | `e.coerce?.find((x) => x.kind === "ToDyn")` 未检查 `c.to` | 改为仅匹配栈 `dyn` 擦除：`c.kind === "ToDyn" && c.to.kind === "TypeDyn"`；从而 `gc T → gc dyn Trait` 不误走栈 `dynOf`，自动经普通 `gv` → `rt.use`（`retain`）/ `rt.take`（零计数易主）/ 右值移入 |
| L4563 `argByParam` | `if (w?.kind === "TypeRef" && w.inner.kind === "TypeDyn")` 笼统走 `dynOfExpr` | 收窄为 `w.ctor === "heap"`（`heap dyn` 借壳）；`gc dyn` 形参走常规 `this.arg(a)`（只读传 `Loc` 零计数借用，右值进临时，`own` 移交/retain） |
| L4034-4042 `dictCode` | L4037 `if (r.ctor !== "heap" && r.ctor !== "handle" && r.ctor !== "borrow") return null` | 放行 `r.ctor === "gc"`，产出头名 `"gc"` / `"gc(weak)"` 字典（支撑 `Vec<gc T>`、`<T: Eq + Hash>`、`<T: Default>` 泛型字典） |
| L4141 `emitGenericMethodCall` 与 L4537 `callArgParamType` | 仅对 `heap`（与 `arena`）脱壳取内层类型名 | 对强 `gc`（`ctor === "gc" && !params.includes("weak")`）且方法名不在 `GcRef` 闭集 `{ weak, clone, eq, hash }` 内时，同样脱壳一层取内层类型 |
| L2581-2729 `forStmt` | 非 range、非 arena 路径一律走 `J.iterView` | 新增 `isGcPathExpr(it)` 判断（复用单一真值源 `verify/gc/gc_typing.ts` 的 `isStrongGc`；脱糖放在 `gen.ts` 是因为 `core/lower.ts` 运行在定型之前、拿不到类型信息）：当迭代源路径经过强 `gc` 边时（在 `iterSig` 解包 `.iterate()` / `.enumerate()` 之后判），按 `next/03 §8.4` 发射**免视图槽位索引循环**（不调 `J.iterView`，每轮重读 `rt.len(src, st)` 与 `rt.index(src, rt.int(i, "i64"), st)`，再由 `rt.bindPayload` 复制/retain 复制型元素并建词法根、轮末 `rt.exit` 释放；`UniqueMove` 元素走同路径按借用位置绑定，不挂 `KB`，标 `TEMP(T16)`） |

#### B. `compiler/runtime/jrt.ts` 薄接线点

1. `Value`（L366）：并入 `GcRefV | GcWeakV`；导出 `GcRefV` / `GcWeakV` / `GcObj` / `JnGcHeapDomain` 等类型；
2. `Runtime` 构造与域管理（L792）：持有 `gcDomain: JnGcHeapDomain`、`gcHost: GcHost`、`gcOpts`；提供 `beginGcDomain()` / `endGcDomain(site)` / `gcAlloc` / `gcFn` / `gcRetain` / `gcRelease` / `gcWeakCreate` / `gcWeakUpgrade` / `gcWeakIsAlive` / `gcWeakEq` / `gcOverwriteInPlace`；
3. **统一值消费点（全量清点，见 §2.2 FC 清单）**：
   - `copy(v)`（L2288）：`case "gc"` 调 `gcRetain`；`case "gc_weak"` 返回纯值副本 `{ ...v }`；`case "rec"` / `case "enum"` 增加中途 `Fault("REFCOUNT_OVERFLOW")` 回滚已复制前序字段的逻辑；
   - `dropValue(v, site)`（L2323）：`case "gc"` 调 `gcRelease`；`case "gc_weak"` 空操作返回；
   - `storage(v)`（L5382）：`case "gc"` → `"shared"`；`case "gc_weak"` → `"trivial"`；
   - `ownArg(a, site)`（L2707）：对 `storage(v) === "trivial" || storage(v) === "shared"` 具名位置返回 `this.copy(v)`（支撑 `gc` 省略 `own` 传入用户 `own` 形参做 `retain`，同时 `Vec.push` 的 `this.use(this.ownArg(...))` 对非 `Loc` 原样返回、绝不重复 `retain`）；
   - `deref(v, site)`（L1873）与 `derefPlace(p, site)`（L4469）：`case "gc"` 分别走 `gcDerefVal` 与 `gcPlaceLoc`；`gc_weak` 在 `derefPlace` 抛 `TypeConfusion`；
   - `call`（L4341）与 `callForType`（L4425）与 `builtin`（L4711）：
     - 先于 `deref` 处理 `GcRefV` 的闭集内建方法 `{ weak, clone, eq, hash }`（`weak` 调 `gcWeakCreate`、`clone` 调 `gcRetain`、`eq` 调 `gcRefEq`、`hash` 调 `gcRefHash`）；
     - 若为 `GcRefV` 且 `obj.isFn`：其余方法名直接抛 `TypeConfusion`（不脱壳，对齐 `G-44` / `D297`）；
     - 其余方法名在 `GcRefV` 上透明脱壳一层，构造 `place = gcPlaceLoc(v0, site, recvPlace)` 派发到内层 `T` / 虚表方法；若命中 `own self` 方法，直接抛 `TypeConfusion`（防御绕检）；
     - `GcWeakV` 与空值 `null`（遇 `upgrade` / `is_alive`）：仅处理闭集 `{ upgrade, is_alive, eq, clone }`，其余方法名直接抛 `TypeConfusion`（不落通用兜底）；
   - `eq`（L3440）、`valCmp`（L3513）、`valHash`（L3585）、`valClone`（L4570）、`defaultOfType`（L4539）：
     - `eq`：`GcRefV` 只允许与 `GcRefV` 或 `null` 比较（`gcRefEq`），`GcWeakV` 只允许与 `GcWeakV` 或 `null` 比较（`gcWeakEq`，C15 规范化），跨族一律 `TypeConfusion`；
     - `valCmp`：`GcRefV` / `GcWeakV` 一律抛 `TypeConfusion`（禁 `Ord`）；
     - `valHash`：`GcRefV` 在 `deref` **之前**拦截调 `gcRefHash`（按指针身份散列，不解引用内容！）；`GcWeakV` 抛 `TypeConfusion`（禁 `Hash`）；
     - `valClone`：`GcRefV` 调 `gcRetain`，`GcWeakV` 返回 `{ ...d }`；
     - `defaultOfType`：`head === "gc(weak)"` 或 `td?.name?.startsWith("gc(weak)")` 返回 `null`；
   - `matchAt`（L5446）：
     - `case "null"` / `case "some"`：仅 `gc? T` 的 `null` 走普通 `v === null`（`gc(weak)` 的 `is null` 已被静态 `E0345` 拦截，运行期若绕检遇 `GcWeakV` 需按失效态防御不静默误判）；
     - `case "variant"`：`dynConcreteMatch` 命中 `GcRefV` 时 `subPat.k === "bind"` 产出 `place = tp`（指向 `GcRefV` 槽），交 `bindPayload` 经 `storage === "shared"` 自动 `retain` 产出独立拥有 `gc Concrete`（对齐 `next/03 §8.6 #7`、`next/01 §2.3`）；
     - `case "record"` / `case "tuple"`：遇 `GcRefV` / `GcWeakV` 返回 `false`（禁隐式脱壳匹配，对齐 `core/02 §2.3.1 #5` 与 `FC-17`）；
   - `dynCast`（L2277）：遇 `GcRefV` 时返回 `ok(gcRetain(v, site))`；
   - `callFn`（L5664）：遇 `GcRefV` 先 `gcDerefVal` 检存活，内层为 `HfnV` 则调用 `inner.fn(...args)`；
   - `probe`（L5627）：`case "gc"` 校验存活并递归 `probe(gcDerefVal(v0, site))`（靠 `seen` 防环无限递归）；`case "gc_weak"` 空操作；
   - `prepOpSelf`（L3222）：遇 `GcRefV` 时 `place = gcPlaceLoc(v0, site, recv)`，`own self` 抛 `TypeConfusion`；
   - `valueTypeName`（L2218）与 `valueStorage`（L2254）与 `describe`：补 `gc` / `gc_weak` 分支（确保 `.dyn_type_id()` 经 `deref` 正确读出 `gc dyn` 具体类型指纹）。

---

## 2. 必做防线清单（`GC-D1`～`GC-D5` 对照 + AST/Value 消费点失败关闭清单）

### 2.1 形式化必做防线对照表（[`formal/tla/README.md`](../../../formal/tla/README.md) §3）

| 编号 | 归属 | 必做防线要求 | 本单落地位置（规划，G4 回填行号） | 验证方式 |
| :-: | :-: | :--- | :--- | :--- |
| **`GC-D1`** | `S2.4` | 步进精确 `rc`（初始 1、复制 `++`、`own` 零计数、销毁 `--`） | `gc_rt.ts`: `gcAlloc` / `gcRetain` / `gcRelease`；`jrt.ts`: `copy` / `dropValue` / `storage` / `ownArg` / `use` / `take` / `ret` / `retBinding` | `T01`～`T03` 轨迹回放、`A16-P1`、撤回 `retain` 变异 |
| **`GC-D2`** | `S2.4` | `RC_MAX` 溢出原子回滚（`REFCOUNT_OVERFLOW`），零脏状态、永不回绕、含复合值中途失败回滚 | `gc_rt.ts`: `gcRetain`（上限检查）；`jrt.ts`: `copy` 复合值回滚 | 无守卫溢出 3 种单测（`retain`/`upgrade`/覆写第 ① 步）+ 复合值中途溢出单测、`A16-N1`、撤回溢出回滚变异 |
| **`GC-D3`** | `S2.4` | `rc == 0` 先失效弱项、入显式析构队列迭代级联（防深链爆栈）、置 `DEAD`、进 `pending_free`、钩子故障四步拆除 | `gc_rt.ts`: `gcRelease` + `gcWeakInvalidate` | `T04` / `T09` 回放、深链（10,000 节点）迭代析构单测、钩子故障四步单测、撤回“先失效弱项”与“迭代改递归”两刀变异 |
| **`GC-D4`** | `S2.4` | 按需弱侧表 1:1 复用、`gen` 递增、`gen == genMax` 永久退役永不复用、C15 观测规范化（失效与 `null` 互判相等） | `gc_rt.ts`: `gcWeakCreate` / `gcWeakInvalidate` / `gcWeakUpgrade` / `gcWeakIsAlive` / `gcWeakEq`；`jrt.ts`: `eq` / `defaultOfType` / `builtin` | `T08`～`T12` 回放、退役单测、撤回 `gen` 递增变异 |
| **`GC-D5`** | `S2.4`（`KB` 归 `S2.5`） | `*g = rhs` / 字段覆写保持对象地址、`rc` 与弱表项不变；强 `gc` 边覆写按“① `retain` 新值 → ② 写入 → ③ `release` 旧值”，自覆写安全 | `gc_rt.ts`: `gcPlaceLoc` / `gcOverwriteInPlace`；`jrt.ts`: `assign` / `lwrite` / `compoundAssign`；`gen.ts`: `assign` | `T15` 回放、自覆写单测、撤回原位覆写保身份变异 |

### 2.2 编号失败关闭防线清单（按 AST 与 `jrt` 消费点系统清点，FC-1～FC-14）

- **FC-1（托管对象存活与域封闭守卫）**：`gcCheckAlive` 对任何 `DEAD`、`rc <= 0` 或 `domain.closed` 对象的读取、写入、方法调用、闭包调用、`retain`、`.weak()`、`.hash()` 一律抛 `Violation("UAF")`，绝不静默返回旧载荷。
- **FC-2（`rc` 溢出原子回滚与复合值中途回滚）**：`gcRetain` 在 `obj.rc >= domain.rcMax` 时不修改 `obj.rc`、记录 `lastOverflow` 并抛 `Fault("REFCOUNT_OVERFLOW")`；`jrt.copy` 复制 `Rec` / `EnumV` 过程中若第 `k` 个字段 `retain` 溢出，立即在 `catch` 中对 `0..k-1` 已复制字段调 `dropValue` 回滚后重抛，确保零幽灵计数。
- **FC-3（归零下溢与重复释放守卫）**：`gcRelease` 遇 `DEAD` 或 `rc <= 0` 立即调 `host.assertion("gcRelease 遇已销毁或计数非正对象")`，绝不允许计数变负或重复入队。
- **FC-4（归零先失效弱项再析构顺序）**：`gcRelease` 在 `rc` 归零入队**前**先调 `gcWeakInvalidate`，使析构队列中后续运行的非 `gc` 字段 `drop` 钩子调用 `w.upgrade()` 恒得 `null`，绝不能复活已归零对象。
- **FC-5（钩子故障四步拆除守卫，`next/03 §4.2`）**：`gcRelease` 迭代循环中 `host.dropValue(cur.cell.value)` 抛可恢复 `Fault` 时，不直接跳出破坏 `destroying = true` 状态：先确保 `cur` 剩余字段已由 `dropValue` 析构并推入 `pendingFree`，置 `teardownFaulting = true` 排空 `destroyQueue`（期间再故障升格 `Fault("FAULT_DURING_TEARDOWN")`），最后在 `finally` 复位 `destroying = false` / `inFinalizer = false` / `teardownFaulting = false` 后重抛首次故障。
- **FC-6（弱表代际饱和永久退役与跨域拦截）**：`gcWeakInvalidate` 在 `entry.gen >= weakTable.genMax` 时置 `entry.retired = true` 且绝不压回 `free`；`gcWeakCreate` 分配新槽若从 `free` 弹出已退役项则 `host.assertion`；弱操作校验 `w.domain === currentDomain` 失败抛 `Violation("UAF")`。
- **FC-7（`gc` / `gc(weak)` 方法分派闭集与防脱壳）**：`GcRefV` 先查 `{ weak, clone, eq, hash }`；`isFn === true` 时 `.weak()` 与任何非闭集方法抛 `TypeConfusion`；强 `gc` 自动脱壳后命中 `own self` 方法抛 `TypeConfusion`；`GcWeakV` 仅放行 `{ upgrade, is_alive, eq, clone }`，任何其他方法名抛 `TypeConfusion`（不落通用 `builtin`）。
- **FC-8（比较 / 排序 / 哈希跨族隔离）**：`eq` 拦截 `GcRefV` 与非 `GcRefV`/`null`、拦截 `GcWeakV` 与非 `GcWeakV`/`null`（均抛 `TypeConfusion`）；`valCmp` 拒绝 `GcRefV` / `GcWeakV`（`TypeConfusion`）；`valHash` 在 `deref` 之前拦截 `GcRefV` 按身份散列，拒绝 `GcWeakV`（`TypeConfusion`）。
- **FC-9（`gc dyn` 擦除与向下转型所有权守恒）**：`gen.ts` `leafDyn` 仅认 `c.to.kind === "TypeDyn"`（栈 `dyn`），`argByParam` 仅对 `heap dyn` 走 `dynOfExpr`；`gc dyn` 擦除必经 `gv`（产生强持有或零计数易主）；`matchAt` 仅在 `variant` 的 `dynConcreteMatch` 下对 `GcRefV` 产出向下转型绑定并由 `bindPayload` `retain`，`record` / `tuple` 模式遇 `GcRefV` / `GcWeakV` 返回 `false`（禁隐式脱壳）。
- **FC-10（`ownArg` `SharedValue` 省略 `own` 归一）**：`jrt.ownArg` 对具名 `Loc` 且 `storage(v) === "shared"` 调 `this.copy(v)`（`retain`），杜绝把 `Loc` 错存入 `owned = true` 的形参槽。
- **FC-11（§8.4 `for` 脱糖零视图创建与元素词法根）**：`gen.ts` `forStmt` 检测到 `gc` 路径线性容器时绝不调用 `J.iterView`，每轮重读 `rt.len(src)` 与 `rt.index(src, i)`，复制型元素经 `bindPayload` 建立独立拥有根并在轮末 `rt.exit` 精确 `release`。
- **FC-12（`jrt.dropValue` / `jrt.storage` 穷尽性）**：`GcRefV` 与 `GcWeakV` 显式接入 `dropValue`、`storage`、`copy`、`probe`，保留既有 `default: this.assertion(...)` 失败关闭兜底。
- **FC-13（轨迹回放器失败关闭校验）**：回放 `formal/vectors/gc_rc_guard_traces.json` 时，遇未识别的 `targetSlice` 或未识别的 `step.action` 立即 `assert.fail` 抛错；强制断言 `replayed === 10 && skippedS25 === 10`。
- **FC-14（架构独立性导入守卫）**：`jrt_tests.ts:1921` 将 `runtime/gc_rt.ts` 纳入守卫，断言 `gc_rt.ts` 零 `verify/`、`backend/`、`sema/` 导入，同时断言 `backend/js/gen.ts` 零 `verify/gc/` 导入（验证 `T15` 临时导入已彻底清零）。

---

## 3. 全链路触点清单与检索口径

### 3.1 检索口径（供验收线同口径复核）

- **检索目录**：`compiler/runtime/`、`compiler/src/backend/js/`、`compiler/src/verify/gc/`、`compiler/tests/runtime/`、`compiler/tests/spec_corpus/`、`compiler/tools/`、`docs/design/specs/tests/`、`docs/ledger/`。
- **检索命令**：
  1. `T15` 与 `gc_runtime_guard` 全量引用：`grep -rn "T15\|gc_runtime_guard\|findRuntimeGcUsage\|collectGcNominalDecls" compiler/ docs/ledger/compiler.md`
  2. `gc` / `S2.4` 相关 `exec: skip` 语料全量清单：`grep -rn "exec:.*skip" compiler/tests/spec_corpus/ | grep -iE "S2\.4|gc" | sort`
  3. `jrt.ts` 全量 `Value` 种类分派点：`grep -n 'case "box"\|case "handle"\|case "arena_ptr"\|isBox(\|isHandleV(\|isArenaPtr(' compiler/runtime/jrt.ts`
  4. `gen.ts` 全量 `TypeRef` / 构造器分派点：`grep -n 'case "TypeRef"\|isHeap\|ctor === "heap"\|ctor === "handle"\|ctor === "arena"' compiler/src/backend/js/gen.ts`
  5. 轨迹向量动作全集：Node 读取 `formal/vectors/gc_rc_guard_traces.json` 过滤 `targetSlice === "S2.4"` 提取全部 `(action, Object.keys(args))`。

### 3.2 源码与测试触点表

| 文件 / 模块 | 动作 | 归属与说明 |
| :--- | :-: | :--- |
| `compiler/runtime/gc_rt.ts` | **新建** | 本单：托管堆抽象机本体（Q9） |
| `compiler/runtime/jrt.ts` | **改** | 本单：薄胶水接线、`RuntimeOptions` 注入项、全部 `Value` 消费点覆盖（§1.5 B） |
| `compiler/src/backend/js/gen.ts` | **改** | 本单：删 `TEMP(T15)`、`NewExpr`/`gc fn`/`gc dyn`/`dictCode`/`forStmt` §8.4 脱糖/脱壳辅助（§1.5 A）；`KA`/`KB` 织入归 `S2.5`；影子帧与 `trace_fn`/`detach_fn` 归 `S2.6` |
| `compiler/src/backend/js/run.ts` | **改** | 本单：`runOneInner` 接入 per-test `beginGcDomain` / `endGcDomain`（W2-1 + 窗口 2）；`sampleValue` 支持 `gc` / `gc(weak)` / `gc dyn` / `gc fn` 与别名展开 |
| `compiler/src/verify/gc/gc_runtime_guard.ts` | **删** | 本单：仅服务 `T15`，退役时整文件删除 |
| `compiler/src/verify/gc/index.ts` | **改** | 本单：删除对 `gc_runtime_guard.ts` 的重导出（L43-44） |
| `compiler/src/verify/gc/{gc_typing.ts,gc_ownership.ts}` | **不改** | `S2.4-1` 静态规则已完备；`gc_policy` 归 `S2.4-2` |
| `compiler/src/module/package.ts`、`compiler/src/jenny.ts` | **不改** | `gc_policy` 归 `S2.4-2`；`jenny.ts run` 通过 `runOne` 自动获得 per-test 独立 `JnGcHeapDomain` |
| `compiler/tests/runtime/jrt_tests.ts` | **改** | 本单：新增 `S2.4` 10 条轨迹回放、无守卫溢出 3 种 + 复合值回滚、弱表 1:1 / C15 / 退役、深链迭代析构、钩子故障四步、域结束残余检查、导入守卫纳入 `gc_rt.ts` |
| `compiler/tests/runtime/exec_tests.ts` | **改** | 本单：更新 #108（原 `T15` 锁定用例改真跑断言）；新增窗口 1 UAF 锁定探针、窗口 2 强环残余锁定探针、`gc fn`/`gc dyn`/原位覆写/§8.4 `for` 脱糖（含别名 `push`/`clear`）端到端测试（全部内置 `jenny check` 零诊断前置校验，SOP §5 G2 ③） |
| `compiler/tools/k0_axiom_examples.ts` | **改** | 本单：`HARNESS` 新增 `A16-P1`（含分步计数与两对象各析构 1 次断言）与 `A16-N1`（注入 `{ gcRcMax: 8 }` 断言 `REFCOUNT_OVERFLOW` 且故障时 `rc === 8`） |
| `docs/design/specs/tests/35_k0_axiom_examples.md` | **改** | 本单：`A16-P1` / `A16-N1` 切 `mode=run` 并挂 `rt=A16-P1` / `rt=A16-N1`，同步覆盖矩阵与实测表 |
| `compiler/tests/spec_corpus/`（24 文件） | **改** | 本单：22 条去 `exec: skip` 转真跑并补可区分对错的断言，2 条（`D274`、`M6`）刷新 skip 理由（见 §3.3） |
| `docs/ledger/compiler.md` | **改** | 本单：退役 `T15`（指向新 #108 断言）；新登记窗口 1（`S2.5` 退役）与窗口 2（`S2.7` 退役）两条临时措施（实施时经 `ledger_seq.ts` 领号） |
| `docs/design/specs/tests/regression_catalog.md` | **改** | 本单：按提交态实测更新 `E14`、`E16`、`E18`、`E20` 行 |
| `compiler/tools/fuzz.ts` | **不改** | 本单不加 `gc` 算子（交接单“不做什么”，写入需留意事项） |

### 3.3 `S2.4-1` 24 条 `exec: skip` 语料逐文件清理清单

检索命令：`grep -rn "exec:.*skip" compiler/tests/spec_corpus/ | grep -iE "S2\.4|gc" | sort`（实测 24 条）：

| # | 文件路径 | 本单动作 | 说明与断言策略 |
| :-: | :--- | :-: | :--- |
| 1 | `compiler/tests/spec_corpus/E0106/E0106-P19.jn` | **去 skip 转真跑** | 跨 `gc` 穿透写；给 `xs` 加非空保护或自构造 `Vec` 并返回修改后累加值校验，避免 `variant=1` 空 `Vec` 假越界 |
| 2 | `compiler/tests/spec_corpus/E0106/E0106-P20.jn` | **保留 skip（更新理由）** | 含 `@tls static`，受既开放台账 **`D274`**（`jrt` 未实现 `StaticDecl`）阻塞；理由改为 `jrt 未实现 StaticDecl 代码生成（台账 D274）` |
| 3 | `compiler/tests/spec_corpus/E0106/E0106-P21.jn` | **去 skip 转真跑** | 别名 `type G = gc Node` 穿透写，补返回修改后字段值 |
| 4 | `compiler/tests/spec_corpus/E0106/E0106-P22/case.jn` | **去 skip 转真跑** | 跨包 `lib.a` `gc a.S`；`spec_corpus.ts` 已走 `dependencyInputs`，扩 `run.ts` 跨包 `gc` 驱动 |
| 5 | `compiler/tests/spec_corpus/E0106/E0106-P23/case.jn` | **去 skip 转真跑** | `.jni` 配对 + 泛型 `set_box`，`use_all` 为非泛型入口 |
| 6 | `compiler/tests/spec_corpus/E0205/E0205-P4.jn` | **去 skip 转真跑** | `new gc fn[copy g]` / `[copy w]` / `[own s]`；调用 `cb1`/`cb2` 并验证结果 |
| 7 | `compiler/tests/spec_corpus/E0208/E0208-P2.jn` | **去 skip 转真跑** | `*g` 读 `gc i64` 返回 `*g + x` |
| 8 | `compiler/tests/spec_corpus/E0208/E0208-P3.jn` | **去 skip 转真跑** | `*g` 读 `gc String` 按 retain 复制 |
| 9 | `compiler/tests/spec_corpus/E0208/E0208-P4.jn` | **去 skip 转真跑** | `val x: i64 = g.n` 返回 `x` |
| 10 | `compiler/tests/spec_corpus/E0213/E0213-P2.jn` | **去 skip 转真跑** | 含 `gc(weak)` 的结构体与 `Box<gc(weak) Node>` 用户 `drop` 钩子真实执行 |
| 11 | `compiler/tests/spec_corpus/E0215/E0215-P1.jn` | **去 skip 转真跑** | `d.title` 复制 `String` 返回 |
| 12 | `compiler/tests/spec_corpus/E0215/E0215-P2.jn` | **去 skip 转真跑** | `count(d.items)` + §8.4 `for x in d.items` 求和返回 |
| 13 | `compiler/tests/spec_corpus/E0215/E0215-P3.jn` | **保留 skip（更新理由）** | `async fn` + `Fiber<i64>`，归 M6；理由精简为 `async 执行归 M6` |
| 14 | `compiler/tests/spec_corpus/E0215/E0215-P4.jn` | **去 skip 转真跑** | `gc Btn` 擦除 `gc dyn Show` + `if d is Btn(b)` 向下转型 retain |
| 15 | `compiler/tests/spec_corpus/E0307/E0307-P1.jn` | **去 skip 转真跑** | `new gc` + `g.weak()`，验证 `w.is_alive()` |
| 16 | `compiler/tests/spec_corpus/E0335/E0335-P2.jn` | **去 skip 转真跑** | 补 `impl Show for Node { fn show(self) -> i64 { return self.v } }` 使驱动可构造 `G<dyn Show>` 实参，不改变静态规则检验 |
| 17 | `compiler/tests/spec_corpus/E0339/E0339-P50.jn` | **去 skip 转真跑** | `weak`/`clone`/`is_alive`/`upgrade`/`xs[0]`/`(*g).weak(1)`；保护 `xs` 非空并验证返回值 |
| 18 | `compiler/tests/spec_corpus/E0345/E0345-P105.jn` | **去 skip 转真跑** | `if`/`??`/默认字段/`drop local` |
| 19 | `compiler/tests/spec_corpus/E0353/E0353-P1.jn` | **去 skip 转真跑** | `val w: gc(weak) Node = null; return w == null` |
| 20 | `compiler/tests/spec_corpus/E0515/E0515-P42.jn` | **去 skip 转真跑** | 补具体 `impl Show for Unbound` 使驱动可构造 `d: gc dyn Show` 实参并真跑返回 `bool` |
| 21 | `compiler/tests/spec_corpus/E0515/E0515-P43.jn` | **去 skip 转真跑** | 别名 `type G = gc Item`、`type W = gc(weak) Item` 满足自动 trait |
| 22 | `compiler/tests/spec_corpus/E0515/E0515-P44/case.jn` | **去 skip 转真跑** | 跨包 `lib.a` 同名异源 `Item` / `a.Item` 经 `dependencyInputs` 装载真跑 |
| 23 | `compiler/tests/spec_corpus/E0515/E0515-P45/case.jn` | **去 skip 转真跑** | `.jni` 配对泛型 `mk<T: Boxable>`；在 `case.jni` / `case.jn` 补一个非泛型调用入口 `pub fn run_mk() -> bool` 调用 `mk` 并验 `is_alive()` |
| 24 | `compiler/tests/spec_corpus/E0515/E0515-P46.jn` | **去 skip 转真跑** | `new gc own *p1` 与 `new handle own *p2` 拆盒移入真跑 |

---

## 4. 计数织入点对照表（`next/03 §4.1` 逐行映射）

计数完全按**运行期值类型**统一驱动（`jrt.ts` 的 `copy` / `dropValue` / `storage` / `use` / `take` / `ownArg` / `assign` / `lwrite` / `ret` / `retBinding`），与 `String` 共用同一套机制，不按语法点逐条手写：

| # | `next/03 §4.1` 计数事件 | `gen.ts` 发射点 | `jrt.ts` / `gc_rt.ts` 原语 | `rc` 变化 |
| :-: | :--- | :--- | :--- | :-: |
| 1 | 创建 `new gc T { … }` / `new gc fn[…]` | `gpPlain` `NewExpr`（先求值全部字段/捕获到临时，遵循构造事务 `core/02 §3.2`） | `rt.gcAlloc` / `rt.gcFn` → `gcAlloc` | 初始 `1` |
| 2 | 复制到任何持有位置（局部、字段、数组、元组、枚举、容器元素、`Vec.push`/`insert`、`SlotBuf.put`、闭包 `[copy x]`、`gc dyn` 擦除、省略 `own` 传入 `own` 形参、`for` 复制型提取、`g.clone()`） | `gv` → `rt.use`；`bindPayload`；`closure` `[copy]`；`declParams` `stabilizeOwn`；`call("clone")` | `rt.copy`（递归 `Rec`/`EnumV` + 中途溢出回滚）→ `gcRetain`；`rt.ownArg`（`shared` 具名位调 `copy`） | `+1` |
| 3 | `own` 移交（`own x`、返回拥有局部 `return x`、移入容器 `v.push(own x)`、闭包 `[own x]`） | `OwnExpr` → `rt.take`；`retValue` → `rt.retBinding`；`closure` `[own]` | `rt.take` / `rt.move` / `rt.retBinding`（源槽置 `moved`，不调 `copy`/`drop`） | `0` |
| 4 | 借用：源为直接、具名、借用期不变的 owning 局部 | `arg` / `gplace` 传 `Loc`；`declParams` 建 `owned = false` 槽 | `rt.place` / `rt.loc` / `rt.decl(..., false)` | `0` |
| 5 | 借用：源为投影位置（`KA` 隐式守卫） | **归 `S2.5`**（本单过渡窗口按用户已定选 A，由 `DEAD` UAF 兜底） | **归 `S2.5`** | 归 `S2.5` |
| 6 | 任一 `++` 将越过上限 `rcMax` | 所有经 `gcRetain` 路径（`copy`/`clone`/`upgrade`/覆写第 ① 步） | `gcRetain` 检查 `obj.rc >= domain.rcMax` → 原子抛 `Fault("REFCOUNT_OVERFLOW")`；复合值 `copy` 捕获后回滚前序字段 | 不变 |
| 7 | 覆写（`g = rhs`、`s.f = rhs`、`v[i] = rhs`、`*g = rhs`、`*g op= rhs`） | `assign`（先求值右值含 `retain` → 定位左值含 `*g` `derefPlace` → 写） | `rt.store` / `rt.assign` / `rt.lwrite` / `rt.compoundAssign` / `gcOverwriteInPlace`（先写新值，后 `dropValue(old)` → `gcRelease`） | 新 `+1`、旧 `-1`（自覆写安全） |
| 8 | 持有位置销毁（作用域退出、`return`/`?` 展开、`drop x`、容器移除/清空、宿主 `Box`/`Handle`/`HfnV`/`GcObj` 析构） | `exit` / `unwindTo` / `tend` / `dropCell` / `discard` | `rt.dropValue`（递归 `Rec`/`EnumV`/`Vec`/`SlotBuf`/`HfnV`/`Box`/`ResV`）→ `gcRelease` | `-1`，归零即 §4.2 |
| 9 | `w.upgrade()` 成功 | `call` 命中 `upgrade` | `gcWeakUpgrade` → 有效则 `gcRetain`（溢出报 `REFCOUNT_OVERFLOW`） | `+1` |
| 10 | `obj.weak()` | `call` 命中 `weak` | `gcWeakCreate`（1:1 复用弱表项、置 `HAS_WEAK`） | `0` |

---

## 5. 形式化轨迹回放设计（`E18`，`jrt_tests.ts`）

1. **向量读取与小世界配置**：
   - 从 `formal/vectors/gc_rc_guard_traces.json` 读入 JSON；
   - 读取 `data.smallWorld`（`rcMax = 4`、`genMax = 2`、`slots = [1, 2]`、`weakSlots = [1, 2]`），**绝不在测试里硬编码常量**（`B1` 告知 3）；
   - 每条轨迹创建全新 `new Runtime(100_000, { gcRcMax: sw.rcMax, gcGenMax: sw.genMax })`，初始化槽映射 `slots: Map<number, GcRefV | null>` 与弱槽映射 `weakSlots: Map<number, GcWeakV | null>`。
2. **`S2.4` 全部 10 类动作到 `gc_rt` 原语映射**：

| 轨迹动作（`step.action`） | 参数（`step.args`） | `gc_rt` / `jrt` 执行逻辑 | 返回断言（`expectReturn`） |
| :--- | :--- | :--- | :--- |
| `Alloc` | `initVal, slot` | `slots[slot] = rt.gcAlloc("Node", rt.rec("Node", { child: null, opt_val: rt.int(BigInt(initVal), "i64") }, S), S)` | `obj.id === expectReturn.obj` |
| `Retain` | `srcSlot, dstSlot` | `slots[dstSlot] = rt.gcRetain(slots[srcSlot]!, S)` | `{}` |
| `MoveOwn` | `srcSlot, dstSlot` | `slots[dstSlot] = slots[srcSlot]; slots[srcSlot] = null`（零计数易主） | `{}` |
| `ReleaseSlot` | `slot` | `const r = slots[slot]!; slots[slot] = null; rt.gcRelease(r, S)` | `{}` |
| `OverwriteChild` | `ownerSlot, srcSlot` | ① `const retained = rt.gcRetain(slots[srcSlot]!, S)`（溢出原子抛 `REFCOUNT_OVERFLOW`）→ ② 写 `ownerRec.f.child = retained` → ③ 若 `oldChild !== null` 调 `rt.gcRelease(oldChild, S)` | `{}` |
| `WeakCreate` | `srcSlot, wSlot` | `weakSlots[wSlot] = rt.gcWeakCreate(slots[srcSlot]!, S)` | `{}` |
| `WeakUpgrade` | `wSlot, dstSlot` | `const up = rt.gcWeakUpgrade(weakSlots[wSlot], S)`; 非空写 `slots[dstSlot] = up` | `(up ? up.obj.id : null) === expectReturn.obj` |
| `WeakIsAlive` | `wSlot` | `const alive = rt.gcWeakIsAlive(weakSlots[wSlot], S)` | `alive === expectReturn.alive` |
| `WeakEq` | `wSlot1, wSlot2` | `const eq = rt.gcWeakEq(weakSlots[wSlot1], weakSlots[wSlot2], S)` | `eq === expectReturn.equal` |
| `WriteInPlace` | `ownerSlot, newVal` | 保持 `child` 不变、原位覆写 `opt_val` 为 `newVal`（调 `rt.gcOverwriteInPlace` 验证保身份、`rc` 与弱项不变） | `newVal === expectReturn.newVal` |

3. **逐步公开观测断言（`expectObserve`）**：
   每步执行后立即核对：
   - `expectOutcome`（`"OK"` 或故障码）；
   - `aliveObjs` === `gcDomainSnapshot(rt.gcDomain).aliveIds`；
   - `deadObjs` === `gcDomainSnapshot(rt.gcDomain).deadIds`；
   - `weakAlive[k]` === 不破坏状态的只读活性查询（对 `weakSlots.get(k)` 判有效且目标未 `DEAD`）；
   - `weakIsNull[k]` === C15 观测等价判空（`w === null` 或 `entryIdx === u32::MAX` 或表项已失效）；
   - `activeGuardCount === 0`。
4. **跳过 `S2.5` 轨迹与失败关闭**：
   - 遍历 `data.traces`：若 `targetSlice === "S2.4"` 则回放并 `replayed++`；若 `targetSlice === "S2.5"` 则跳过并 `skippedS25++`；遇其他 `targetSlice` 立即 `assert.fail`；
   - 末尾断言 `replayed === 10` 且 `skippedS25 === 10` 且 `replayed + skippedS25 === data.traces.length`。

---

## 6. 两个过渡窗口落实方案、35 号公理接法与撤回变异规划

### 6.1 窗口 1：`KA` / `KB` 守卫窗口（用户已定选 A，随 `S2.5` 退役）

- **措施**：退役 `T15` 后，`S2.4-1` 日志 §4.2 列出的 8 类经 `gc` 路径借用（含 `UniqueMove` 元素 `for` 遍历）照常放开执行；实施阶段经 `node tools/ledger_seq.ts alloc T 2 --task T-20261128-s2-4-3-gc-jrt-runtime` 领第 1 个 T 号，在 `gc_rt.ts` `gcPlaceLoc` 处标 `// TEMP(Txx1)` 并登记于 `docs/ledger/compiler.md`（退役切片：`S2.5`）。
- **锁定探针（`exec_tests.ts`，内置 `jenny check` 零诊断前置校验）**：
  - 构造 `struct Box { child: gc? Node }; struct Node { v: i64 }`，在经 `gc` 路径借用 `b.child` 传参/方法期间，由别名将 `b.child = null` 使目标 `Node` `rc` 归零销毁，随后被调方读取 `self.v`；
  - 断言当前 `jrt` 确定性检出 `outcome.kind === "violation"`（`UAF`，绝不静默读到脏值），注释注明 `S2.5` 接入 `KA` 保活 / `KB` 写检查点后该探针将改报 `Fault("RUNTIME_BORROW_VIOLATION")` 或由 `KA` 保活。

### 6.2 窗口 2：域结束残余对象窗口（用户已定按推荐，随 `S2.7` 退役）

- **措施**：在 `run.ts` `runOneInner` 中按 W2-1 为每次 `test` / 驱动执行提供独立 `JnGcHeapDomain`（入口 `rt.beginGcDomain()`，正常返回且 `rt.discard(r)` 完成主帧 LIFO 析构后调 `rt.endGcDomain("<驱动>")`）；若 `residual.length > 0`，返回 `TestOutcome { name, kind: "fail", detail: "域结束时存在 N 个残余 gc 对象（可能来自强引用环，后备追踪与域结束第 2～7 步随 S2.7）：..." }`；在 `gc_rt.ts` `endGcDomain` 标 `// TEMP(Txx2)` 并登记于 `docs/ledger/compiler.md`（退役切片：`S2.7`）。
- **锁定探针（`exec_tests.ts` + `jrt_tests.ts`）**：
  - 构造最小 2 节点强引用环 `a.next = b; b.next = a`，函数正常返回退出作用域；
  - 断言 `runOne` 返回 `kind === "fail"` 且 `detail` 含 `"残余"` 与 `"S2.7"`。

### 6.3 35 号 `A16-P1` 与 `A16-N1` 接法（交接单 §8 第 3 条）

- **`A16-P1`**（`35_k0_axiom_examples.md:1087`）：
  - 围栏头改为 `mode=run expect=- rt=A16-P1`；
  - `k0_axiom_examples.ts` `HARNESS["A16-P1"]` 运行 `build_and_drop_dom()` 并断言：① 返回值 `"1"`；② 退出后 `rt.gcDomain.liveObjs.size === 0`；③ `rt.events.filter(e => e.what === "gc" && e.type === "DomNode").length === 2`（两对象各析构恰好 1 次）；④ 追加分步观测驱动验证创建 `root`（`rc=1`）、`root.weak()`（`rc` 仍 `1`）、`push(own child)`（`child.rc` 仍 `1`）每步计数等于存活强持有位置数。
- **`A16-N1`**（`35_k0_axiom_examples.md:1104`）：
  - 围栏头改为 `mode=run expect=REFCOUNT_OVERFLOW rt=A16-N1`；
  - 扩展 `k0_axiom_examples.ts` `Harness` 支持可选 `opts?: RuntimeOptions` 与 `expectFault?: string` / `postCheck?: (ld: Loaded) => string | null`；
  - `HARNESS["A16-N1"]` 注入 `opts: { gcRcMax: 8 }`，追加无参驱动 `fn __rt_a16_n1() -> void { val n: gc Node = new gc Node { v: 7 }; many(n) }`；
  - 断言运行结果为 `kind === "fault" && fault === "REFCOUNT_OVERFLOW"`，且 `postCheck` 断言 `rt.gcDomain.lastOverflow?.rc === 8`（故障后该对象 `rc` 仍为上限 `8`，未回绕、未归零）。

### 6.4 撤回变异规划（G4 在 `/tmp` 导出副本执行，每刀仅动一处，至少 6 刀）

1. **`M1`（撤回 `retain`）**：`gc_rt.ts` `gcRetain` 不增 `obj.rc` → 轨迹 `T02`/`T04`/`T08` 与正例语料变红（报 `UAF`）；
2. **`M2`（撤回溢出回滚）**：`gc_rt.ts` `gcRetain` 去掉 `rc >= rcMax` 检查（允许越界/回绕）→ 无守卫溢出 3 单测与 35 号 `A16-N1` 变红；
3. **`M3`（撤回“归零先失效弱项”）**：`gc_rt.ts` `gcRelease` 把 `gcWeakInvalidate` 移到 `dropValue` 之后（或删去）→ 析构钩子中 `w.upgrade()` 复活入队对象的单测与 `T09` 变红；
4. **`M4`（撤回 `gen` 递增与退役）**：`gc_rt.ts` `gcWeakInvalidate` 不递增 `entry.gen` → 轨迹 `T12`（ABA 升级到新对象）与退役单测变红；
5. **`M5`（撤回迭代析构队列改递归）**：`gc_rt.ts` `gcRelease` 改为直接递归调用 `dropValue` → 深链（10,000 节点）用例触发 JS `RangeError` / `STACK_OVERFLOW` 变红；
6. **`M6`（撤回原位覆写保身份）**：`gc_rt.ts` `gcOverwriteInPlace`（或 `*g = rhs` 路径）新分配 `GcObj` 替换旧对象 → 轨迹 `T15` 弱引用失效变红；
7. **`M7`（撤回 §8.4 免视图 `for` 脱糖）**：`gen.ts` `forStmt` 对 `gc` 路径回退 `J.iterView` → 别名 `push` 触发 `Vec` `realloc` 的 §8.4 端到端用例报 `STALE_REF` 变红。

---

## 7. 影响面预测（`impact-predict`）

- 本单**零修改静态检查器**（仅删除仅服务 JS 后端 `T15` 的 `verify/gc/gc_runtime_guard.ts` 及对应导出，不影响任何 `jenny check` 行为）。
- 24 条修改 `exec: skip` 注释或补入口的 `gc` 语料文件与 `35_k0_axiom_examples.md` 因两端内容不同，在 `impact_scan` 中归入 `contentDiffers`；全仓其余全部未改动文件（含 `library/`、`benchmarks/`、`compiler/tests/`、`docs/tests/`）的静态诊断预期**零变化**。
- 运行期面：`S2.4-1` 的 22 条 `gc` 正例由 `skip` / `unrunnable` 转为真实执行 `clean`；35 号 `A16-P1` / `A16-N1` 由 `parse` 转为 `run` 通过。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无（两个过渡窗口已由用户于 2026-11-28 在交接单拍板确认；统一引用计数可按运行期值类型统一生成、测试注入沿用既有 `RuntimeOptions` 不触及语言层、规范条款齐全、规模无需拆单，无触发 `NEED_HUMAN` 的事项）。

---

## 请验收线确认项

以下 4 项均有现行规范或交接单明确依据，仅请核对线确认工程口径：

1. **测试注入机制与 `A16-N1` 接法**（依据：交接单 §3、§8 第 3 条；先例 `jrt.ts:703` `genCap`/`arenaGenCap`）：在 `RuntimeOptions` 新增仅限测试与工具使用的 `gcRcMax?: number` 与 `gcGenMax?: number`（默认 `0xffff_ffff`，对语言层、CLI 与普通语料不可见）；`k0_axiom_examples.ts` 的 `A16-N1` harness 通过 `load(..., { gcRcMax: 8 })` 触发 `REFCOUNT_OVERFLOW` 并断言故障时 `rc === 8`。
2. **`S2.4-1` 24 条 `exec: skip` 语料的 2 条非 `gc` 阻塞与 3 条入口补齐**（依据：交接单 §8 第 2 条；台账 `D274`；`E0215-P3` 既有头注释）：`E0106-P20.jn`（`@tls static`，受 `D274` 阻塞）与 `E0215-P3.jn`（`async fn` / `Fiber`，归 M6）保留 `exec: skip` 并刷新理由去掉 `S2.4-3` 引用；其余 22 条全部转真实执行（`E0515-P45` 补非泛型调用入口、`E0335-P2` / `E0515-P42` 补 `impl Show` 以便驱动构造 `gc dyn Show` 并校验返回值，不改变静态校验目标）。
3. **§8.4 槽位索引 `for` 脱糖的容器覆盖范围**（依据：交接单 §6、`next/03 §8.4`、现行 `library/builtin/` 清单）：现行内建与 `jrt` 仅实现了线性容器（`Vec<T>`、`[N]T`、`String`），尚未实现关联容器 `HashMap` / `Map`（归 `v0.3` 标准库）；本单完成全部线性容器的免视图槽位索引脱糖并预留同一判别入口，关联容器待其落地时沿同入口接入。
4. **`endGcDomain` 残余对象在 `runOneInner` 中的归类**（依据：交接单“开跑前待用户确认”第 2 项用户已定结论）：主帧 LIFO 析构后仍存活的 `gc` 对象归 `TestOutcome.kind = "fail"`（诊断写明“残余 `gc` 对象，后备追踪随 `S2.7`”），在 `jenny run` 与 `spec_corpus` 中按失败拦截，但不混记为普通 `jrt` 内存健全性泄漏违例 `leak`（避免在 `S2.7` 前误将预期强环归为 `V2` 内存缺陷）。

---

## 8. 实施记录（编码阶段，2026-11-28）

### 8.1 实施前 TDD 跑红基线

先落测试与语料变更，再写运行时实现：
- `compiler/tools/k0_axiom_examples.ts` + `docs/design/specs/tests/35_k0_axiom_examples.md`：`A16-P1` 与 `A16-N1` 翻 `mode=run` 并补齐 `rt=A16-P1` / `rt=A16-N1` harness 后先跑红：`run 43/45`（`A16-P1`、`A16-N1` 均命 `T15 unrunnable`）；其中 `A16-N1` 按 `core/02 §2.1` 与 `S2.4-1` Q2 裁定将 `keep.push(n)` 迁为 `keep.push(n.clone())`（此前 `jenny check` 报 `E0211_IMPLICIT_MOVE_FORBIDDEN`）。
- `compiler/tests/spec_corpus/` 24 条 `S2.4-1` `exec: skip` 语料：22 条去 `skip` 并补齐驱动入口/断言后先跑红（抽检子集 11/11 静态 0 诊断、执行均命 `T15 unrunnable` 或 `NoDriver`）；`E0106-P20`（`D274`）与 `E0215-P3`（`async` M6）保留 `skip` 并刷新理由。

### 8.2 实施内容、防线行号回填与修法性质

| 项目 | 改动文件与核心符号（行号） | 修法性质 | 说明 |
| :--- | :--- | :---: | :--- |
| 托管堆运行时本体（`GC-D1`～`GC-D5`、`FC-1`～`FC-6`） | 新建 `compiler/runtime/gc_rt.ts`：`createGcDomain`、`closeGcDomain`、`endGcDomain`（L187 `// TEMP(T17)`）、`gcCheckAlive`（L230）、`gcAlloc`（L249）、`gcRetain`（L274）、`gcRelease`（L289）、`gcDerefVal`（L366）、`gcPlaceLoc`（L372 `// TEMP(T16)`）、`gcOverwriteInPlace`（L381）、`gcWeakCreate`（L396）、`gcWeakInvalidate`（L430）、`gcWeakUpgrade`（L463）、`gcWeakIsAlive`（L479）、`gcWeakEq`（L494）、`gcRefEq`（L512）、`gcRefHash`（L519） | **根本解决**（过渡窗口 `T16` / `T17` 按 Wave 2 拆分登记临时措施） | 零 `verify/`/`backend/`/`sema/` 导入、零模块级可变状态；迭代 FIFO 析构队列防万级深链爆栈；钩子前先失效弱表项；4 步钩子故障拆除与 `FAULT_DURING_TEARDOWN` 升格；DEAD 对象 `gcRelease` 报 `Violation("DOUBLE_DROP")`、`gcRefEq` 先 `gcCheckAlive` 报 `UAF`（核对补充 #8） |
| `jrt.ts` 薄接线（`FC-2`/`FC-7`/`FC-8`/`FC-9`/`FC-12`） | `compiler/runtime/jrt.ts`：`Value` / `RuntimeOptions`（`gcRcMax`/`gcGenMax`）、`beginGcDomain`/`closeGcDomain`/`endGcDomain`/`gcSnapshot`/`gcWeakLiveReadOnly`（L1299–1375）、`copy`（复合 `Rec`/`EnumV` 中途 `REFCOUNT_OVERFLOW` 原子回滚）、`dropValue`（`rec` 钩子故障拆除态继续释字段）、`deref`/`derefPlace`/`dynCast`/`call`/`callForType`/`builtin`/`eq`/`valCmp`/`valHash`/`valClone`/`defaultOfType`/`matchAt`/`probe`/`callFn`/`prepOpSelf`/`storage`/`valueStorage` | **根本解决** | 按 `StorageClass`（`gc`=`shared`、`gc(weak)`=`trivial`）统一消费，零平行状态表 |
| `ownArg` `shared` 归一（`FC-10`、核对补充 #10） | `compiler/runtime/jrt.ts` `ownArg`：`storage === "trivial" \|\| storage === "shared"` 具名位置走 `this.copy(v)` | **连带根本解决（SOP §4.3）** | 符合 `next/03 §2.2 #1` 与 `String` 同机制；已补 `jrt_tests.ts` #106 与 `exec_tests.ts` #113 `String` 回归探针（调用后原绑定可读、副本独立释放一次、零泄漏零双释） |
| `Vec.push` / `reserve` / `insert` 重分配计步修复 | `compiler/runtime/jrt.ts` `tick(cost = 1)`（L990）与 `push`/`reserveVec`/`insertVec`（L2760/L2808/L2846）：按 `old.cells.length` 计步 | **连带根本解决（SOP §4.3）** | `A16-N1` 翻 `run` 后进入 `ref_exec.ts`（默认 `budget=200_000`），`while true { keep.push(n.clone()) }` 因 `jrt.push` 每轮复制全部 `old.cells` 却只计 1 步导致 O(N²) 挂起；按实际复制单元数计步后 13s 跑完全仓 `ref_exec`，且不影响正常 `Vec` 与 `A16-N1` 注入上限触发 `REFCOUNT_OVERFLOW` |
| `T15` 退役与 `gen.ts` 接入（`FC-9`/`FC-11`/`FC-14`） | 删除 `compiler/src/verify/gc/gc_runtime_guard.ts`；改 `compiler/src/verify/gc/index.ts`；改 `compiler/src/backend/js/gen.ts`：删全部 `TEMP(T15)`，导入 `isStrongGc`（核对补充 #5 单一真值源），接 `NewExpr`（`gcAlloc` / `gcFn`）、`leafDyn`（仅栈 `TypeDyn`）、`argByParam`（仅 `heap dyn`）、`dictCode`（放行 `gc`）、`emitGenericMethodCall`/`callArgParamType`、`patNames`（`gc dyn` 下转型类型为 `gc Concrete`）、`forStmt`（§8.4 `isGcPathExpr` 免视图槽位索引循环，覆盖 `Vec`/`[N]T`/`String` UTF-8/`.iterate()`/`.enumerate()` 及 `UniqueMove` `TEMP(T16)`） | **根本解决**（`forStmt` `UniqueMove` 不挂 `KB` 标 `TEMP(T16)`） | `gen.ts` `K` 从 11 回落至 10（`-1`） |
| 域管理与自动驱动 | `compiler/src/backend/js/run.ts`：`runOneInner` 每 test 启 `beginGcDomain`，所有异常出口调 `closeGcDomain`（跨 test 必报 `UAF`，核对补充 #4），正常出口调 `endGcDomain` 检残余强环归 `kind: "fail"`（`// TEMP(T17)`）；`collectDecls` 收集 `traitImpls`；新增 `isGcTargetType`/`sampleGcLike` 驱动 `gc` / `gc?` / `gc(weak)` / `gc fn` / `gc dyn` / 单目标别名 / 跨模块类型 | **根本解决**（残余强环归 `fail` 标 `TEMP(T17)`） | 22 条 `S2.4-1` 正例全部真跑通过（18 直接真跑 + 4 含泛型辅助函数标 `exec: driver` 且非泛型入口真跑通过） |
| 轨迹回放、单测、端到端与 35 号公理 | `compiler/tests/runtime/jrt_tests.ts`（#90 导入守卫纳 `gc_rt.ts` 并禁 `gc_runtime_guard`；新增 #101–#106 共 6 组）、`compiler/tests/runtime/exec_tests.ts`（更新 #108 为 `T15` 退役回归；新增 #109–#113 共 5 组，全部正例夹具经 `compileChecked` 内置 `jenny check` 零诊断前置校验）、`compiler/tools/k0_axiom_examples.ts`（`A16-P1`/`A16-N1`）与 `docs/design/specs/tests/35_k0_axiom_examples.md` | **测试与验证** | `E14` `45/45`（M5 14/14 全部实跑），`E18` `106 passed`，`E20` `113 passed` |
| 台账、回测清单与批次 fuzz 种子 | `docs/ledger/compiler.md`（退役 `T15`，新登 `T16` / `T17`，经 `ledger_seq.ts alloc T 2` 取号）、`docs/design/specs/tests/regression_catalog.md`（更新 `E14`/`E16`/`E18`/`E20`/`E23`）、新建 `docs/orchestrator/batches/B-20261128-s2-4-3-gc-jrt-runtime/fuzz_seeds.json`（登记 `103122000`） | **文档与台账闭环** | 台账状态列只追加，通过 `preflight` 核对 |

### 8.3 撤回变异实测（`/tmp` 导出副本，7 刀全绿转红）

| 编号 | 撤回内容（仅动一处） | 执行命令 | 实测捕获结果 |
| :-: | :--- | :--- | :--- |
| **`M1`** | `gc_rt.ts` `gcRetain` 注释掉 `obj.rc += 1` | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: T02#3 aliveObjs 不符` |
| **`M2`** | `gc_rt.ts` `gcRetain` 关闭 `obj.rc >= obj.domain.rcMax` 检查 | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: 应报故障 REFCOUNT_OVERFLOW` |
| **`M3`** | `gc_rt.ts` `gcRelease` 将 `gcWeakInvalidate` 移到 `host.dropValue` 之后 | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: 钩子运行前弱侧表项 entry.obj 必须已清空并完成失效`（首跑发现 `JN_GC_FLAG_DEAD` 掩盖了弱项未清空，收紧 `jrt_tests.ts` #104 直接断言 `weakTable.entries[idx].obj === null && weakEntryIdx === -1` 后实抓） |
| **`M4`** | `gc_rt.ts` `gcWeakInvalidate` 去掉 `entry.gen += 1` 与 `retired = true` | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: T12#5 weakAlive[1] 不符` |
| **`M5`** | `gc_rt.ts` `gcRelease` 去掉 `if (domain.destroying) return` 改为递归销毁 | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`RangeError: Maximum call stack size exceeded`（10,000 节点深链） |
| **`M6`** | `gc_rt.ts` `gcOverwriteInPlace` 写入前失效弱表项（模拟非原位替换） | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: T15#3 weakAlive[1] 不符` |
| **`M7`** | `gen.ts` `forStmt` 撤回 `this.isGcPathExpr(it)` 分支退回 `J.iterView` | `node tests/runtime/exec_tests.ts` | ✅ 捕获：`AssertionError: test_gc_for_desugar 须正常运行通过，实得 violation: [STALE_REF] 切片视图的缓冲区...已重新分配或释放` |
| **`M8`（返工 / 验收 X1）** | `jrt.ts` `ownArg` 撤回 `st === "shared"` 分支（撤回 FC-10） | `node tests/runtime/jrt_tests.ts` | ✅ 捕获：`AssertionError: FC-10：ownArg 对 shared String 具名位置不得原样返回 Loc` |

### 8.4 提交态实测与门禁汇总

- **实现提交**：`4a5ecb02`（`[agy-code] feat(compiler): S2.4-3 落地 jrt 托管堆运行时与 10 条形式化轨迹回放（退役 T15）`）。
- **四真值源与类型检查**：`npm run typecheck` 0 错误；`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全部零漂移。
- **全量回归（`node tools/regress.ts` + `--catalog`）**：**42 / 42 项通过**，`--catalog` 309 / 309 ID 一致；关键项：`E14` 74 条（run 45/45、gap 3、parse 26/26）、`E16` 2702 条（run 2680/2680、gap 18、known 4）、`E18` 106 passed、`E20` 113 passed、`E23` 接受且干净 520 / 健全性缺陷 0（内存）/ 0（类型）、`E24` 默认种子 0/0、`E34` capability 跳过 0 次。
- **批次 Fuzz 回归**：`node tools/fuzz.ts --n 3000 --seed 103122000 --show 0`（登记于 `docs/orchestrator/batches/B-20261128-s2-4-3-gc-jrt-runtime/fuzz_seeds.json`，`phase: "IMPLEMENTING"`）：语料种子 2410，变异体 2022（跳过 978），参考执行累计 285,873 步，R5b 不可达变多 0，接受 311（干净 227、未验证 84），**健全性缺陷 0（内存）/ 0（类型）**。
- **`impact_scan`（经 `preflight.ts` 全仓实跑）**：可比文件 **6,400** 个，**0 个预测外诊断变化**（`expected_new_reject` / `expected_new_accept` / `expected_other_change` 均为空数组，与第 0 步预测 100% 吻合）。
- **`patch_census`（当前树 vs `origin/develop`）**：合计 **`S=54 / F=22 / T=7 / R=282 / W=113 / K=39 / G=9`**（净变化 `Δ=0`）：`backend/js/gen.ts` `K: 11 → 10 (-1)`（退役 `T15` 删除 `gcNominalDecls`）；`runtime/jrt.ts` `K: 6 → 7 (+1)`（`Runtime` 新增 `private nextGcDomainId = 1` 支撑 W2-1 每 test 独立托管堆域 ID）；其余六项全为 `0`。
- **`docs_audit`**：核心文档失效链接 **0 个**（171 个文件）；注：`MEMORY.md §1` 为既有基线超限，不在本单修改范围。

### 8.5 没做 / 交接给后续切片

- `S2.5`：`KA`/`KB` 隐式守卫、`RUNTIME_BORROW_VIOLATION`、`UniqueMove` 元素 `for` 的 `KB` 读登记、`T05`–`T07`/`T13`–`T14`/`T16`–`T20` 10 条轨迹，并退役 `T16`。
- `S2.6` / `S2.7`：影子帧根布局、`trace_fn`/`detach_fn`、后备标记清除与完整域结束第 2～7 步，并退役 `T17`。
- `S2.4-2`：`gc_policy` 与相关静态诊断；`fuzz.ts` 暂不新增 `gc` 算子。

### 8.6 返工记录（2026-11-28，回应验收报告 §7 两项必改）

1. **锁住 FC-10（必改 1）**：收紧 `compiler/tests/runtime/jrt_tests.ts` #106（选用方案 a），对 `String` 与 `gc Node` 具名位置调用 `rt.ownArg` 分别断言：返回值不为 `Loc`（分别为 `"str"` / `"gc"`）、底层计数递增 `1 → 2`、被调方重赋 `own` 形参槽后释放副本（计数 `2 → 1`）且不改写调用方原绑定，作用域退出零泄漏。在 `/tmp` 副本撤回 `jrt.ts` `ownArg` 的 `st === "shared"` 分支（见 §8.3 `M8`），实测 #106 立即报 `AssertionError: FC-10：ownArg 对 shared String 具名位置不得原样返回 Loc`。
2. **清理合并 `S2.4-2` 带入的 5 条过期 `exec: skip`（必改 2）**：
   - `W0308-P2/case.jn`、`W0308-P4/case.jn`、`E0520-P2/case.jn`：删去 `// exec: skip`，直接真跑通过；
   - `W0308-P5/case.jn`：删去 `// exec: skip`，补无副作用非泛型入口 `pub fn ok() -> i64` 构造本包 `Node` 验证，静态检验目标不变且直接真跑通过；
   - `W0308-P3/case.jn`：正例本身构造闭包捕获强环，`// exec: skip` 理由改指 `T17` / `S2.7`（窗口 2 域结束按残余 `gc` 对象判 `fail`）；
   - 同步更新 `docs/design/specs/tests/regression_catalog.md` `E16` 与 `E18` 行；全仓 `grep -rn "S2\.4-3" compiler/tests/spec_corpus/` 已清零。
3. **返工实测与台账说明**：
   - `npm run typecheck` 0 错误；`node tools/regress.ts` **42 / 42 通过**（`E16` 2750 条 run 2728/2728、gap 18、known 4；`E18` 106 passed；`E20` 113 passed；`E23` 接受且干净 531、健全性缺陷 0/0；`E24` 健全性缺陷 0/0；`E34` capability 跳过 0 次）；`node tools/regress.ts --catalog` 309 / 309 一致；
   - 本轮返工不涉及新台账条目、不改动 `T15`/`T16`/`T17` 状态（仍为待独立验收），无需更新台账。

---

## 需留意事项（告知）

- **台账变更**：已退役 **`T15`**（删除 `verify/gc/gc_runtime_guard.ts` 与 `gen.ts` 全部 `// TEMP(T15)`），经 `ledger_seq.ts` 领号新登记两条过渡窗口临时措施：**`T16`**（KA/KB 守卫过渡窗口，归 `S2.5` 退役）与 **`T17`**（域结束残余 `gc` 强环归 `fail` 过渡窗口，归 `S2.7` 退役）。
- **`A16-N1` 源码与 `core/02 §2.1` 对齐迁写**：原 `35_k0_axiom_examples.md` `A16-N1` 写 `keep.push(n)`，在 `S2.4-1` Q2 裁定后静态报 `E0211_IMPLICIT_MOVE_FORBIDDEN`；参照 `S2.3-3` `A11-P1` 先例改写为 `keep.push(n.clone())`，不改变 `A16-N1` 的 `REFCOUNT_OVERFLOW` 检验目标。
- **两项连带根本修复（SOP §4.3）**：① `jrt.ts` `ownArg` 对 `storage === "shared"` 具名位置按值 `copy`（与 `gc` 同源机制，已补 `String` 单测与端到端回归，零泄漏零双释）；② `jrt.ts` `Vec.push` / `reserveVec` / `insertVec` 每次重分配按 `old.cells.length` 计步（`tick(cost)`），根治 `A16-N1` 等无限 `push` 循环在 `ref_exec` 中因 O(N²) 复制挂死预算的问题。
- **24 条 `S2.4-1` `exec: skip` 语料清理口径**：22 条 `gc` 正例已全数真实执行通过（18 条去掉 `exec:` 直接真跑；4 条含泛型辅助函数的 `E0106-P23`、`E0515-P42`、`E0515-P43`、`E0515-P45` 标 `exec: driver` 且其非泛型入口全跑 4 变体通过）；2 条非 `gc` 阻塞（`E0106-P20` 受 `D274` 阻塞、`E0215-P3` 归 M6 `async`）保留 `exec: skip` 并刷新原因。
- **`fuzz.ts` 暂不新增 `gc` 算子**：按交接单“不做什么”，本单未在模糊生成器中新增 `gc` 算子，仅以批次新种子 `103122000`（`n=3000`）验证既有模糊测试 0/0 健全性缺陷。
- **关联容器 `HashMap` §8.4 脱糖待 `v0.3` 补齐**：现行内建尚无 `HashMap`/`Map`，本单 §8.4 免视图槽位索引 `for` 脱糖覆盖全部线性容器（`Vec<T>` / `[N]T` / `String` UTF-8），关联容器待标准库落地时沿同一入口接入。
- **与 `S2.4-2` 并行合入提醒**：本单与 `S2.4-2` 源码零重叠，仅会共同触碰 `docs/ledger/compiler.md` 与 `docs/design/specs/tests/regression_catalog.md`。

---

## 流程摩擦

无
