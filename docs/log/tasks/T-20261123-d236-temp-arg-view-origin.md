# T-20261123-d236-temp-arg-view-origin：修复 D236——临时值作实参、被调方经签名契约返回视图时来源丢失

- **Agent：** agy-code
- **状态：** 🚧 进行中（第 0 步完成；用户决策 Q1 拍板选 A——按本设计卡推进 `D236`，`D247` 另开独立修复单排期，待第 0 步独立核对）
- **来源：** [交接单 `T-20261123-d236-temp-arg-view-origin`](../../handoff/T-20261123-d236-temp-arg-view-origin.md)、[复测探针与结果](../../tests/2026-11-23_d236_scope_probes/README.md)、[编译器台账 `D236` / `D247`](../../ledger/compiler.md)
- **分支和起点：** `orch/T-20261123-d236-temp-arg-view-origin`，`9b95216e`（对照基准 `origin/develop` `ab00da31`）

---

## 第 0 步：触点扫描、根因定位与结构设计卡（SOP §4.2）

### 1. 基准状态与复测探针复跑（交接单第 0 步 #1）

- **基准提交：** `9b95216e`（`orch/T-20261123-d236-temp-arg-view-origin`，merge-base `origin/develop` `ab00da31`）。
- **基线门禁实测：**
  - `cd compiler && npm run typecheck`：0 错误。
  - `cd compiler && node tools/state_guard.ts`（E37）：self-test 22 项全过；扫描 14 项模块级状态，登记 14 项（复位 11、豁免 3），一致。
  - `python3 docs/tests/patch_census.py compiler`：合计 `S=51, F=22, T=6, R=270, W=105, K=35, G=9`。
- **复跑 `node docs/tests/2026-11-23_d236_scope_probes/run_probes.mjs`（起点 `9b95216e`，15/15 与 README 基线 `7739792a` 完全一致，1a 合入无变化）：**

| 探针 | 起点 `9b95216e` 实测 | 导出副本原型修复后实测 | 与 README 期望一致 |
| :--- | :--- | :--- | :---: |
| `k01_temp_literal` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅ |
| `temp_call_result` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅ |
| `temp_enum` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_paren` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_if_arm` | `exit=0 零诊断` | `exit=1 E0207, E0202` | ✅ |
| `temp_no_mutation` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `temp_static_field` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `temp_nonview_struct` | `exit=0 零诊断` | `exit=1 E0207` | ✅ |
| `generic_temp` | `exit=0 零诊断 \| run --unchecked: UAF` | `exit=1 E0207, E0202 \| UAF` | ✅（详见 §2.3 条文判定） |
| `named_local`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `no_dyn`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `direct_method_dyn_local`（对照） | `exit=1 E0207, E0202` | `exit=1 E0207, E0207, E0202` | ✅（保留拒绝；第 2 条 `E0207` 来自 `v = d.name()` 继承 `d.origin` 里的 `temp`） |
| `temp_dyn_method_direct`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `fnvalue_temp`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |
| `generic_named`（对照） | `exit=1 E0202` | `exit=1 E0202` | ✅（不变） |

---

### 2. 根因定位与逐路径同因判定（交接单第 0 步 #2）

#### 2.1 三组对照组令牌与 `FlowImpl` 实测比对（起点 `9b95216e`）

直接对 `buildBorrowCfg` + `checkOwnership` 采集被调方 `FlowImpl` 与调用方诊断信息：

1. **`via_dyn` vs `via_gen`（及对照 `via_val` / `Tr|Holder#name`）：**
   - `bc.sigs.get("Tr.name")`：`params[0] = { name: "self", isSelf: true, mode: null, ty: { kind: "name", name: "Tr", args: [] } }`，`ret = str`。
   - `FlowImpl(via_dyn)`：`ret = ["static"]`，`dests = {}`（**丢失 `in:t`**）。
   - `FlowImpl(via_gen)`：`ret = ["static"]`，`dests = {}`（**丢失 `in:t` 与 `place:t`**）。
   - 对照 `FlowImpl(via_val)`：`ret = ["in:t"]`，`dests = {}`；`FlowImpl(Tr|Holder#name)`：`ret = ["in:self"]`，`dests = {}`。
2. **`k01_temp_literal` vs `named_local`：**
   - 两者在调用 `via_dyn` 后，`v.origin` **均为 `{ "static" }`**（`via_dyn` 的 `FlowImpl` 没有 `in:t`，调用点映射 `mapTok` 根本未被调用）。
   - **`named_local` 起点看似报出 `E0202` 是假象：** 起点诊断原文为 `位置 buf 被绑定 h 冻结，冻结期禁 赋值`——冻结 `buf` 的是同词法块内尚未死亡的具名局部 `h`，而非 `v`。一旦把 `val h` 移入内层块（`R1_dyn_named_inner`：`if true { val h = Holder { s: buf.as_str() }; v = via_dyn(h) }; buf = ...`），`named_local` 同样 **0 诊断漏放**。
3. **`generic_temp` vs `no_dyn`（及 `generic_named`）：**
   - `generic_temp`：调用 `via_gen` 后 `v.origin = { "static" }`，0 诊断，运行期 UAF。
   - `generic_named`：起点诊断原文同样为 `位置 buf 被绑定 h 冻结`（同上，内层块写法 `R2_gen_named_inner` 0 诊断漏放）。
   - `no_dyn`：调用 `via_val`（`FlowImpl.ret = ["in:t"]`），`v.origin = { "local:buf@0!ro" }`，诊断原文为 `位置 buf 被绑定 v 冻结，冻结期禁 赋值`。

#### 2.2 根因所在位置与对应规范条文

唯一根因位于 **`FlowContract(sig)` 的计算与签名形参/接收者代换缺失**，具体落在以下四处联动代码：

1. **核心缺陷 1（Trait `Self` 未代换）：**
   - `compiler/src/verify/borrow_cfg/build.ts:1372-1376`：注册 `TraitDecl` 成员签名时将 `Self`（`self` 及其他 `Self` 形参）编码为 trait 自身名 `{ kind: "name", name: U(mod, item.name), args: [] }`（如 `Tr`），且未纳入 trait 级 `item.typeParams`。
   - `compiler/src/verify/borrow_cfg/types.ts:591-608, 898-941`：`dynMethodSig` 与 `boundMethodSig` 均返回空 `substEnv`；泛型约束方法调用（`:917`）虽返回了 `substEnv: new Map([[b, autoDeref(rt)]])`，但 `ownership_checker.ts:2718-2719` 的 `callApply` 只取 `hit?.sig`，**完全丢弃了 `hit.substEnv`**。
   - 于是进入 `ownership_checker.ts:2808-2828` 的 `FlowContract` 分支后，对 `Tr.name` 的 `self: Tr` 调用 `isView(model, Tr, this.viewParams)` 得 `false`（`Tr` 既不在 `structs`/`enums`，也不在 `viewParams`），调用 `placeCanEscape(model, self: Tr, tp)` 亦得 `false`（`storageClass` 落回 `"trivial"`），**`self`（及任何 `Self` 形参）的 `In` 与 `Place` 边全部归零**。
   - 违反 **core/03 §3.6**（L196：`FlowContract(sig)` 必须包含“在某个与签名一致的实例化下合法的全部边——`In(p) → d`（`p` 的类型可能含视图，含 `Self`、类型形参、关联类型）、`Place(p) → ret`（`p` 在某个实例化下落点为调用方位置）”）。
2. **核心缺陷 2（`FlowContract` 误用调用方 `this.viewParams`）：**
   - `compiler/src/verify/ownership_checker.ts:2810, 2813` 把调用方的 `this.viewParams` 传给 `isView`，而不是 `sig.typeParams ∪ this.viewParams`。因此前向引用或纯 `.jni` 泛型函数（如 `fn ext_gen<T: Tr>(t: T) -> str`）在 `FlowContract` 中 `T` 不在调用方 `viewParams` 内，漏掉 `In(t) → ret` 与 `In(t) → mutViewDests`（仅靠 `placeCanEscape` 碰巧给了一条 `Place` 边，导致 `buf` 修改不报 `E0202`）。
3. **核心缺陷 3（`In` 与 `Place` 误写为 `else if` 互斥，且平行实现于两处）：**
   - `compiler/src/verify/ownership_checker.ts:2813-2818` 与 `compiler/src/verify/flow_summary.ts:36-39`（`contractEdges`）两处平行实现均写成 `if (isView(...)) ... else if (placeCanEscape(...)) ...`。
   - 违反 **core/03 §2**（L73：同一形参可同时提供 `In(p)` 与 `Place(p)`，如 `struct Req { s: str, buf: String }`、类型形参 `T`、`mut` 视图形参）与 **§3.6**（L196）。导致 `Req` 经函数值 / 闭包 / 前向引用 / `.jni` / 未覆盖默认方法调用时完全丢失 `Place(r) → ret`（零诊断、运行期 UAF），且 `flow_summary.ts#implWithinContract` 会把合法的 `FlowImpl(from_req) = { place:r }` 误判为越界。
4. **配套映射收口（core/03 §3.7）：**
   - `compiler/src/verify/ownership_checker.ts:2760-2769`（`mapTok("in", i)`）：当 `In(p)` 映射到非 `dyn` 形参的已知非视图具体实参（如 `via_gen(Own { n: 1 })`）时，应按 **core/03 §3.7**（L217：“实例化后 $\neg\text{IsView}(\text{Type}(a_p))$ 时为空”）直接返回 `[]`，避免对非视图调用/循环表达式误触发 `originSet(..., true)` 兜底；同时对栈 `dyn` 形参（含分支叶子带 `ToDyn` 的实参）保持完整递归。

#### 2.3 `generic_temp` 是否同时报 `E0207` 的规范条文判定

- **结论：`generic_temp`（`val v: str = via_gen(Holder { s: buf.as_str() }); buf = ...`）按现行规范应同时报 `E0207` 与 `E0202`。**
- **条文依据：**
  1. `core/03 §3.3`（L158）：泛型默认只读形参 `t: T` 落点为调用方位置，故在 `via_gen<T: Tr>(t: T) -> str` 内 `Legal(ret) = { Static, In(t), Place(t) }`。
  2. `core/03 §3.6`（L196）：`via_gen` 体内 `t.name()` 经类型形参约束调用，选用 `FlowContract(Tr.name)`；对未知具体类型 `Self := T`，`In(self) → ret` 与 `Place(self) → ret` 均在契约内，经映射得 `FlowImpl(via_gen).ret = { Static, In(t), Place(t) }`。
  3. `core/03 §3.6`（L195）：泛型体只推导**一次**，实例化时**只丢弃去向非视图的边与映射为空的 `In`**（不丢弃 `Place` 边，保证视图流诊断与字典模式/单态化编译模式无关）。
  4. `core/03 §3.7`（L218–L228）与 `§3.1`（L122，`P-25`）：调用点 `In(t) ↦ Origin(Holder { s: buf.as_str() }) = { local:buf }`（触发改 `buf` 报 `E0202`），`Place(t) ↦ PlaceRoot(Holder { s: buf.as_str() }) = { Temp_stmt }`（混入绑定 `v` 触发 `E0207`）。

#### 2.4 逐条路径同根因判定

在 `git archive HEAD` 导出的临时副本上应用上述**同一处**统一修复（`flowContractEdges` + `substEnv` 透传），与撤回该修复逐条对照：

| 路径类别 | 撤回修复 | 应用修复 | 是否同一根因 | 处置 |
| :--- | :--- | :--- | :---: | :--- |
| 复测 9 个漏报探针（`k01_temp_literal`、`temp_call_result`、`temp_enum`、`temp_paren`、`temp_if_arm`、`temp_no_mutation`、`temp_static_field`、`temp_nonview_struct`、`generic_temp`） | 9/9 零诊断漏放 | 9/9 按规范报码 | **是** | 本单修复 |
| 内层块具名局部经 `via_dyn` / `via_gen` / `d.name()` 逃逸（`R1/R2/R6_*_inner`） | 零诊断漏放 | 报 `E0203 + E0202` | **是** | 本单修复 |
| `heap dyn Tr` 方法调用（`via_hdyn` 临时值、`h.name(); drop h`） | 零诊断漏放（UAF） | 报 `E0207` / `E0202` | **是** | 本单修复 |
| `dyn` / `T: Tr` 的 `mut` 去向吸收（`via_dyn_put`、`via_gen_put`、`via_gen_set`） | 零诊断漏放（UAF） | 报 `E0207 + E0202` / `E0202` | **是** | 本单修复 |
| Trait `Self` 作第二形参（`a.pick(b)`）与关联函数（`T.from_other(x)`） | 零诊断漏放（UAF） | 报 `E0207 + E0202` | **是** | 本单修复 |
| 复合视图+拥有结构 `Req` 经 `FlowContract`（函数值 / 闭包 / 前向引用 / `.jni` / 默认方法） | 零诊断漏放（UAF） | 报 `E0207` | **是** | 本单修复 |
| 前向引用 / 纯 `.jni` 泛型函数丢 `In` 边（`R3_fwd_gen_temp_mut`、`R10_jni_gen_temp_mut`） | 仅报 `E0207`，漏 `E0202` | 报 `E0207 + E0202` | **是** | 本单修复 |
| 跨模块 `dep.via_dyn` / `dep.via_gen` | 零诊断漏放 | 报 `E0207 + E0202` | **是** | 本单修复 |
| **`TraitDecl` 默认方法体内部经 `self` 调其他 trait 方法写 `mut` 去向（`R5_default_body_bad_mut`）** | **零诊断（`jrt` UAF）** | **仍然零诊断（`jrt` UAF）** | **否（不同根因）** | **新登台账 `D247`，`NEED_HUMAN` 报用户定排期，本单不顺手修** |

**`D247` 独立根因说明：** 在 `TraitDecl` 默认方法体（如 `trait BadDef { fn get(self) -> str; fn leak(self, mut dst: Holder) -> void { dst.s = self.get() } }`）中，`decl_check` 将 `self.src.ty` 保留为 `TypeName("Self")`，而 `borrow_cfg/build.ts:1418` 对 `TraitDecl` 成员 `pushFn` 传入 `selfTy = BadDef` 且未在 `typeParams`/`typeParamBounds` 中建立 `Self` 绑定。因此 `self.get()` 在 `builtinSig` 中按 `receiverKey(Self) = "Self"` 查找失败直接返回 `null`（根本未进入 `FlowContract`），且 `checkFn` 中 `BadDef.leak` 的 `legalRet` / `self.origin` 也缺失 `in:self` / `place:self`。实测在 `HEAD` 与 D236 修复原型上均 `jenny check` 退出码 `0`、`jenny run --unchecked --fn f` 报 `[UAF] 字符串缓冲已释放`（退出码 `1`）。

---

### 3. 正交扫描实测（交接单第 0 步 #3）

说明：下表在起点 `9b95216e` 与导出副本原型修复版上逐格实测，覆盖全部 10 类被调方形态、实参形态（含形参位与接收者位）与 4 类去向（新绑定、已有绑定赋值、`mut` 去向、`return`）。`HEAD` 起点漏报格标 **❌ 漏报**；`R1`–`R8` 共享夹具文件内因 `PRE` 辅助函数名 `mk_opt` 位置无影响诊断已剔除噪声，仅记录所有权/视图诊断。

| 组别（被调方形态） | 格 ID | 写法概要（位置 / 去向） | 规范期望（条文） | 起点 `9b95216e` | 原型修复后 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 具名函数（`dyn` / `heap dyn` 形参）** | `R1_dyn_named_ok` | 具名局部 `h` 不改源（新绑定） | 通过（core/03 §3.1/§3.2） | 通过 | 通过 | 正例 |
| | `R1_dyn_named_inner` | 内层块具名局部 `h` → 外层赋值，改 `buf` | `E0203 + E0202`（§3.1/§3.2/§3.7） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R1_dyn_struct_lit` | 结构体字面量 `Holder{…}`，改 `buf` | `E0207 + E0202`（§3.1/§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_enum_lit` | 枚举字面量 `E.A(…)`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_call_res` | 调用结果 `mk(…)`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_paren` | 括号 `(Holder{…})`，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_match_arm` | `match` 分支临时，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_coalesce` | `??` 分支临时，改 `buf` | `E0207 + E0202`（§3.1/§3.4） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_own_temp` | `own` 移交临时 `id_own(own ob)` | `E0207`（§3.1/§3.4） | **❌ 通过** | `E0207` | 同因 |
| | `R1_dyn_str_lit_ok` | 字符串字面量 `via_dyn("hello")` | 通过（§3.1 `PlaceRoot(lit)=Static`） | 通过 | 通过 | 正例 |
| | `R1_dyn_nonview_temp` | 不含视图临时 `Own { n: 1 }` | `E0207`（§3.1 `Origin=Temp_stmt`） | **❌ 通过** | `E0207` | 同因 |
| | `R1_dyn_dest_assign` | 已有绑定赋值 `v = via_dyn(temp)` | `E0207 + E0202`（§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_dest_mut` | `mut` 去向 `via_dyn_put(temp, mut dst)` | `E0207 + E0202`（§3.3a/§3.4/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R1_dyn_dest_return` | `return via_dyn(Holder { s: buf.as_str() })` | `E0207`（§3.3/§3.4） | **❌ 通过** | `E0207` | 同因 |
| | `R1_hdyn_temp` | `via_hdyn(new heap OwnedBuf{…})` | `E0207`（§2 所有权边 + §3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R1_hdyn_named_ok` | `val h: heap dyn Tr = …; via_hdyn(h)` | 通过（§2/§3.2） | 通过 | 通过 | 正例 |
| **2. 具名函数（泛型形参 `T: Tr`）** | `R2_gen_named_ok` | 具名局部 `h` 不改源 | 通过（§3.6/§3.7） | 通过 | 通过 | 正例 |
| | `R2_gen_named_inner` | 内层块具名局部 `h` → 外层赋值，改 `buf` | `E0203 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R2_gen_struct_lit` | 结构体字面量，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_enum_lit` | 枚举字面量，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_call_res` | 调用结果 `mk(…)`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_own_temp` | `own` 移交临时 `id_own(own ob)` | `E0207`（§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen_nonview_temp` | 不含视图临时 `OwnedBuf { buf: … }` | `E0207`（§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen_dest_assign` | 已有绑定赋值 `v = via_gen(temp)` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen_dest_mut_put` | `mut` 去向 `via_gen_put(temp, mut dst)` | `E0202`（`In(t)→dst`，`mut` 去向不含 `Place`） | **❌ 通过** | `E0202` | 同因 |
| | `R2_gen_dest_mut_self` | `mut self` 接收者 `via_gen_set(mut h, buf.as_str())` | `E0202`（§3.3a/§3.6/§3.7） | **❌ 通过** | `E0202` | 同因 |
| | `R2_gen_dest_return` | `return via_gen(Holder { s: buf.as_str() })` | `E0207`（§3.3/§3.6/§3.7） | **❌ 通过** | `E0207` | 同因 |
| | `R2_gen2_self_second_param` | `trait Tr2 { fn pick(self, other: Self) -> str }` 第二个 `Self` 形参 | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R2_gen2_bound_assoc` | 约束关联函数 `T.from_other(x)`（`x: Self`） | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| **3. 具名函数（具体形参 / 前向引用）** | `R3_val_struct_lit` | `via_val(Holder{…})`（`FlowImpl`） | `E0202`（§3.6） | `E0202` | `E0202` | 正常 |
| | `R3_req_temp` | `via_req(Req{…})`（`FlowImpl`） | `E0207`（§3.6） | `E0207` | `E0207` | 正常 |
| | `R3_fwd_req_temp` | 前向引用 `fwd_req(Req{…})`（`FlowContract`） | `E0207`（§2/§3.6 `In` 与 `Place` 并存） | **❌ 通过** | `E0207` | 同因 |
| | `R3_fwd_gen_temp_mut` | 前向引用泛型 `fwd_g(Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 仅 `E0207`（漏 `E0202`）** | `E0207, E0202` | 同因 |
| **4. 静态解析方法（接收者位）** | `R4_static_holder_temp` | `(Holder{…}).name()`，改 `buf` | `E0202`（`FlowImpl`） | `E0202` | `E0202` | 正常 |
| | `R4_static_req_temp` | `(Req{…}).name()` | `E0207`（`FlowImpl`） | `E0207` | `E0207` | 正常 |
| | `R4_static_own_ok` | `(Own { n: 1 }).name()`（返回 `"k"`） | 通过（`FlowImpl = {Static}`） | 通过 | 通过 | 正例 |
| **5. 未覆盖 trait 默认方法** | `R5_default_holder_temp` | `(Holder{…}).alias()`，改 `buf` | `E0202` | `E0202` | `E0202` | 正常 |
| | `R5_default_req_temp` | `(Req{…}).alias()`（回退 `FlowContract`） | `E0207`（§3.6） | **❌ 通过** | `E0207` | 同因 |
| | `R5_default_dyn_temp` | `via_alias(Holder{…})`（经 `dyn` 调默认方法） | `E0207 + E0202`（§3.6） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R5_default_body_bad_mut` | **默认方法体内 `dst.s = self.get()`** | `E0203`（§3.3a，`Place(self)` 禁入 `mut` 去向） | **❌ 通过（`jrt` UAF）** | **❌ 通过（`jrt` UAF）** | **不同根因 → `D247`** |
| **6. `dyn` 方法直接调用（接收者位）** | `R6_dyn_direct_inner` | 内层块 `val d: dyn Tr = h; v = d.name()`，改 `buf` | `E0203 + E0202`（§3.1/§3.6） | **❌ 通过** | `E0203, E0202` | 同因 |
| | `R6_dyn_outer_host_ok` | 外层 `o: Own`，内层 `d: dyn Tr = o; v = d.name()` | 通过（§2 视图边，不借 `d` 自身槽） | 通过 | 通过 | 正例 |
| | `R6_hdyn_direct_drop` | `val h: heap dyn Tr = …; val v = h.name(); drop h` | `E0202`（§2 所有权边 + §3.2） | **❌ 通过（UAF）** | `E0202` | 同因 |
| **7. 函数值** | `R7_fnval_holder_temp` | `g: fn(Holder) -> str` | `E0202`（§3.6） | `E0202` | `E0202` | 正常 |
| | `R7_fnval_req_temp` | `g: fn(Req) -> str` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |
| | `R7_fnval_dyn_temp` | `g: fn(dyn Tr) -> str` | `E0207 + E0202`（§3.1/§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| **8. 闭包** | `R8_closure_dyn_temp` | `val g = fn(t: dyn Tr) -> str { … }; g(temp)` | `E0207 + E0202`（§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| | `R8_closure_req_temp` | `val g = fn(r: Req) -> str { … }; g(Req{…})` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |
| **9. 跨模块函数（有 `.jn`）** | `R9_xmod_dyn_temp` | `dep.via_dyn(dep.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6） | **❌ 通过** | `E0207, E0202` | 同因 |
| | `R9_xmod_gen_temp` | `dep.via_gen(dep.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 通过** | `E0207, E0202` | 同因 |
| **10. 纯 `.jni` 外部函数** | `R10_jni_dyn_temp` | `ext.ext_dyn(ext.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6） | `E0207, E0202` | `E0207, E0202` | 正常 |
| | `R10_jni_gen_temp_mut` | `ext.ext_gen(ext.Holder{…})`，改 `buf` | `E0207 + E0202`（§3.6/§3.7） | **❌ 仅 `E0207`（漏 `E0202`）** | `E0207, E0202` | 同因 |
| | `R10_jni_req_temp` | `ext.ext_req(ext.Req{…})` | `E0207`（§2/§3.6） | **❌ 通过（UAF）** | `E0207` | 同因 |

---

### 4. 全流水线触点与平行状态核对（SOP §4.2 第 2、3 项）

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 逐阶段核对：

| 流水线阶段 | 涉及模块 | 本单改动 / 下游影响 | 是否引入平行表或模块级状态 |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 | `lexer.ts`、`rd_parser.ts`、`feature_gate.ts`、`syntax_checker.ts` | 零改动 | 否 |
| 2. Core 去糖与名字解析 | `core/lower.ts`、`resolve/resolver.ts`、`resolve/module_paths.ts` | 零改动 | 否 |
| 3. 定型与声明检查 | `verify/decl_check/*.ts` | 零改动（实测 `k01`、`temp_call_result`、`temp_enum`、`temp_paren`、`temp_if_arm`、`temp_nonview_struct` 全部已正确挂载 `e.src.coerce = [ToDyn]`） | 否 |
| 3. 借用 CFG 构造与类型谓词 | `verify/borrow_cfg/build.ts`、`verify/borrow_cfg/types.ts` | `build.ts:1374` 为 `TraitDecl` 成员签名补入 trait 级 `typeParams`；`types.ts` 中 `dynMethodSig` / `boundMethodSig` 返回 `{ sig, traitName }` 以填充 `substEnv`，并新增 `FlowContract` 唯一实现 `flowContractEdges` | **净消除 1 处平行实现**，零新增模块级状态与旁注表 |
| 3. 所有权检查与流摘要产物 | `verify/ownership_checker.ts`、`verify/flow_summary.ts` | `ownership_checker.ts:2808-2828` 与 `flow_summary.ts:32-41` 均删除各自手写循环，统一委托给 `flowContractEdges`；`mapTok("in")` 按 core/03 §3.7 过滤已知非视图非 `dyn` 实参 | 否（`Checker` 成员字段不变，`FC-10` 自检全过） |
| 3. 边界 / 效果 / 包检查 | `bounds_prover.ts`、`effect_inferencer.ts`、`module/package.ts` | 零改动 | 否 |
| 4. 参考后端与运行时 | `backend/js/gen.ts`、`runtime/jrt.ts` | 零改动 | 否 |
| 规范 / 生成物 / 库 / 基准 | `docs/design/specs/`、四大 `*.gen.ts`、`library/`、`benchmarks/` | 零改动 | 否 |

- **AST 节点构造 / 浅拷贝触点（SOP §4.2 第 3 项）：** 本单不增删改任何 Surface/Core AST、IR（`BcModule`/`BcFn`/`BcExpr`）或 `FlowImpl`/`FlowSummaryFile` 节点/结构字段，无浅拷贝丢键风险。

---

### 5. 结构设计卡（改什么 / 不改什么 / 修法性质 / 规模评估）

#### 5.1 改什么

1. **`compiler/src/verify/borrow_cfg/types.ts`：**
   - `dynMethodSig`（`:591`）与 `boundMethodSig`（`:600`）返回 `{ sig: FnSig; traitName: string } | null`，使 `callSig` 与 `builtinSig` 分别构造 `substEnv: new Map([[traitName, rt]])`（保留 `rt` 以区分栈 `dyn`/`mut dyn` 与 `heap dyn`）和 `substEnv: new Map([[traitName, name(owner)]])`。
   - 新增唯一真值实现 `flowContractEdges(model, sig, opts)`（core/03 §3.6）：
     - 形参有效类型 `effTy(p)`：对 `p.isSelf` 优先取实际接收者类型 `opts.recvTy`（如 `dyn Tr`、`mut dyn Tr`、`heap dyn Tr`、`T`、`heap T`），其余经 `opts.substEnv` 代换（覆盖 `other: Self`、`T.from_other(x: Self)` 等）；
     - `allTp = sig.typeParams ∪ callerTypeParams`（用于 `placeCanEscape`），`viewTp = sig.typeParams ∪ callerViewParams`（用于 `isView`）；
     - `retMayBeView = effRet !== null && isView(model, effRet, viewTp)`（非视图返回值不产 `→ ret` 边）；
     - `mutViewDests` 覆盖 `p.mode === "mut"` 或 `mut dyn` 形参且满足 `isView(model, effTy(p), viewTp)`；
     - **`In(p)` 与 `Place(p)` 两条独立 `if`（非 `else if`）：**
       - 若 `isView(model, ty, viewTp)`：加 `in(i) → ret`（当 `retMayBeView`）与 `in(i) → d`（对所有 `d ∈ mutViewDests`）；
       - 若 `retMayBeView && !isStackDynSelf && placeCanEscape(model, { mode: p.mode, ty }, allTp)`：加 `place(i) → ret`。其中 `isStackDynSelf`（`p.isSelf` 且 `ty` 为栈 `dyn`/`mut dyn`）对应 core/03 §2 路径规则第 2 条——栈 `dyn` 解引用经视图边，底层对象位置已由 `Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)` 经 `In(self)` 承载，不得误借 16B 胖指针自身槽位 `Place(recv)`；而 `heap dyn` 是所有权边（`star(dyn)`，非视图），自然走 `Place(self)`；
     - `hasEnv === true` 时加 `env → ret` 与 `env → d`。
2. **`compiler/src/verify/flow_summary.ts`：**
   - `contractEdges(model, sig)`（`:33`）删除重复循环，直接委托 `flowContractEdges(model, sig, { hasEnv: true })`。
3. **`compiler/src/verify/ownership_checker.ts`：**
   - `callApply`（`:2808-2828`）删除手写 `FlowContract` 循环，统一调用 `flowContractEdges(this.model, sig, { substEnv: hit?.substEnv, recvTy, callerTypeParams: this.curTypeParams, callerViewParams: this.viewParams, hasEnv: closureTy !== null })`。
   - `mapTok("in", i)`（`:2760-2769`）：按 core/03 §3.7，当实参静态类型非空且 `¬isViewTy(aTy)`、无 `ToDyn` 且代换后形参非栈 `dyn` 时返回 `[]`（不再走 `originSet(..., true)` 误补 `unknown` 或串入非视图调用源）。
4. **`compiler/src/verify/borrow_cfg/build.ts`：**
   - `registerSig`（`:1150`）增加可选 `ownerTypeParams: readonly TypeParam[] = []` 并在 `TraitDecl`（`:1374`）传入 `item.typeParams`，确保泛型 trait 成员的 `sig.typeParams` 完整。
5. **语料、测试与台账（编码阶段）：**
   - 按交接单要求先红后绿，补齐 9 个复测漏报反例、6 个对照组、正交扫描漏报格、近邻正例与同构探针，登记回测清单并追加 `D236` 台账状态。

#### 5.2 不改什么

- 不改 core/03、next/01 或任何现行规范文字与四大生成物。
- 不改 `FlowImpl` 与 `FlowSummaryFile` 的公共数据结构与序列化格式。
- 不碰 Arena 与 `jrt`；不做 `D127`、`D232`、`D241`。
- **不顺手修复不同根因的 `D247`**（`TraitDecl` 默认方法体内部 `self.src.ty = Self` 导致 `builtinSig` 失效与 K1-I0 漏检）——用户已于 2026-11-24 在 Q1（`7f0f1bde`）拍板选 A：本单按当前设计卡推进 `D236`，`D247` 保持台账登记并另开独立修复单排期。

#### 5.3 修法性质与规模评估（SOP §4.1）

- **修法性质：根本解决。** 规则唯一收口在 `borrow_cfg/types.ts#flowContractEdges`，消除 `ownership_checker.ts` 与 `flow_summary.ts` 两份平行实现，不按 `dyn`、泛型、函数值或具体类型打补丁；导出副本原型实测 `patch_census` 7 项指标（`S/F/T/R/W/K/G`）全为 `+0`（`51/22/6/270/105/35/9` 持平）。
- **规模评估：** 仅涉及 4 个既有 `verify/` 文件内的局部函数收口，不改动 `FlowImpl` 推导公共结构或跨模块摘要格式，无需大改架构；但因合并了两处 `FlowContract` 平行实现，已按 SOP §4.2 交付本结构设计卡与失败关闭防线清单。

---

### 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 环节 | 防线要求与失败关闭判定 |
| :--- | :--- | :--- |
| **FC-D236-1** | `FlowContract` 边集生产者（`borrow_cfg/types.ts`、`ownership_checker.ts`、`flow_summary.ts`） | `ownership_checker.ts#callApply` 与 `flow_summary.ts#contractEdges` 均唯一调用 `flowContractEdges`；`In(p)` 与 `Place(p)` 必须为两条独立 `if`（禁止 `else if` 互斥），确保同时具备视图与调用方落点的形参（泛型 `T`、`Req`、`mut` 视图形参）不丢任一边。 |
| **FC-D236-2** | Trait 方法与约束调用签名消费点（`CallExpr` 方法调用 / 关联函数调用 `dynMethodSig`、`boundMethodSig`、`tpBounds`、`registerSig`） | 凡解析到 `TraitDecl` 签名的入口均须传递 `substEnv` 将 trait 名（`Self`）代换为实际接收者/类型形参，且 `TraitDecl` 的 trait 级 `typeParams` 进入 `sig.typeParams`；禁止把未代换的 trait 名直接送入 `isView`/`placeCanEscape` 滑进 `"trivial"` 放行。 |
| **FC-D236-3** | 接收者存储类别消费点（栈 `dyn`/`mut dyn` vs `heap dyn` vs `T`/`heap T`） | 栈 `dyn`/`mut dyn` 接收者按视图边走 `In(self)`（吸收 `Origin(dyn(x)) = PlaceRoot(x) ∪ Origin(x)`），不叠加 `Place(recv)`（避免合法 `via_dyn`/`d.name()` 误报）；`heap dyn` 接收者保留 `star(dyn)` 按所有权边走 `Place(self)`，拦截临时 `heap dyn`（`E0207`）与 `drop h`（`E0202`）。 |
| **FC-D236-4** | `mut` 去向吸收消费点（`mut` 形参、`mut self` 接收者、`mut dyn` 形参：`applyCallAbsorb` → `absorbDest`） | `mutViewDests` 覆盖 `p.mode === "mut"` 与 `mut dyn` 且使用 `viewTp = sig.typeParams ∪ callerViewParams` 判定，保证 `via_dyn_put`、`via_gen_put`、`via_gen_set`、`via_mdyn_set` 等 `mut` 去向完整吸收并即时触发 `E0202`/`E0203`/`E0207`。 |
| **FC-D236-5** | 调用返回值 4 类去向消费点（`checkBind` 新绑定、`checkAssign`/`absorbAssign` 赋值、`checkRetView` 返回、`originOf` 嵌套表达式/复合构造/分支臂尾） | 4 类消费点全部读取同一 `callApply` 产出的 `result` 与 `viaContract`：`Temp_stmt` 混入绑定/赋值/返回均报 `E0207`，源修改均报 `E0202`，寿命越界均报 `E0203`，经契约路径产出的令牌继续附“此处使用签名契约”。 |
| **FC-D236-6** | 实参形态消费点（字面量 / 枚举 / 调用 / 括号 / `if` / `match` / `??` / 管道 `|>` / `own` 临时 / 字符串字面量 / 非视图临时） | `mapTok("in")` 按 core/03 §3.7 对非 `dyn` 形参且 `¬isViewTy(aTy)` 的实参返回 `[]`，但对栈 `dyn` 形参（即使 `ToDyn` 挂在 `if`/`match`/`??` 分支叶子上）必须完整递归 `originOf`；`mapTok("place")` 统一经 `placeRoots` 对所有非位置右值临时产出 `temp`。 |
| **FC-D236-7** | 跨模块与外部声明消费点（跨模块 `FlowImpl`、纯 `.jni`、前向引用、函数值、闭包、未覆盖 trait 默认方法调用） | 跨模块有 `.jn` 的 `via_dyn`/`via_gen` 推导出的 `FlowImpl` 在依赖侧即经 `flowContractEdges` 完整保留 `in`/`place` 边；无 `FlowImpl` 的纯 `.jni`/前向引用/函数值/闭包/默认方法调用回退同一 `flowContractEdges`，不遗漏 `sig.typeParams` 或 `Place` 边。 |
| **FC-D236-8** | 范围隔离防线（不同根因 `D247`） | `TraitDecl` 默认方法体内部 `self.src.ty = Self` 导致的 `builtinSig` 失效（`D247`）不在本单静默打补丁，已独立登记台账并经用户 Q1（`7f0f1bde`）拍板选 A 另开独立修复单排期。 |

---

### 7. 探针维度与撤回变异计划（编码与 G4 用）

1. **语料与单测维度：**
   - **D236 复测 9 反例 + 6 对照组**全量入库（`mode: run` 验证 `check` 拒绝且 `--unchecked` 复现 UAF）；
   - **正交扩展反例：** 内层块 `named_local`/`generic_named`/`d.name()`、`heap dyn` 临时与 `drop`、`via_dyn_put`/`via_gen_put`/`via_gen_set` `mut` 去向、`Req` 经函数值/闭包/前向引用/纯 `.jni`/默认方法、`Self` 第二形参与 `T.from_other` 关联函数、跨模块 `dep.via_dyn`/`dep.via_gen`、括号/别名/管道同构对；
   - **近邻正例：** 具名局部不改源、`via_dyn("hello")` 字符串字面量、`R6_dyn_outer_host_ok` 外层宿主 + 内层 `dyn`、返回 `Static` 来源、实参拥有值且返回非视图、`T: Tr + NonView` 合法用法。
2. **撤回变异计划（编码阶段 G4 在导出副本上至少 4 刀）：**
   - **刀 1：** 撤回 `dynMethodSig` 的 `substEnv` 透传 → `k01` 及全部 `dyn` / `heap dyn` 新增反例全红；
   - **刀 2：** 撤回 `flowContractEdges` 中 `effTy` 对 `substEnv`/`recvTy` 的应用 → `generic_temp`、`R2_*` 新增反例全红；
   - **刀 3：** 把 `flowContractEdges` 中 `Place` 的独立 `if` 改回 `else if` → `Req`（函数值/闭包/前向引用/纯 `.jni`/默认方法）及 `generic_temp` 的 `E0207` 变红；
   - **刀 4：** 把 `viewTp` 改回只用 `callerViewParams`（不含 `sig.typeParams`）→ 前向引用 / 纯 `.jni` 泛型函数的 `E0202` 变红。

---

### 8. 影响面预测清单（`impact-predict`，交接单第 0 步 #5）

在 `git archive HEAD` 导出的两份独立临时副本上应用本设计卡方案并实跑 `node compiler/tools/impact_scan.ts <基准副本> <原型副本> --report-only`（全仓含 `compiler/tests/spec_corpus/`、`docs/tests/`、提案探针、规范示例与 `library/`）：

- **实测汇总：** 当前树 **4,430** 个 `.jn`/`.jni` 文件，可比 **4,430** 个；**相同 4,430，新增拒绝 0，新增接受 0，其他诊断变化 0**（总耗时 109.9 秒；零误拒）。
- **原型自检附加实测：** `npm run typecheck` 0 错；`node tests/sema/run_tests.ts` 与 `node tests/sema/m2_gate.ts` 全过；`patch_census.py` 7 列增量全为 `0`。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 流程摩擦

无。
