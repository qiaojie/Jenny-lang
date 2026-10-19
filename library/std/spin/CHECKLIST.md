# `std::spin` 子域意图蓝图与四阶段 API 检查清单 (`std/spin/CHECKLIST.md`)

> **所属层级**：Layer 0（纯编译期 `@spin` AST / Token 反射与代码生成层，无运行期副作用）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`reflect.jni`](./reflect.jni)、[`tokens.jni`](./tokens.jni)、[`emit.jni`](./emit.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain spin`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::spin` 是 `@spin fn` / `@spin dsl { ... }` / `@spin if` 在编译期使用的标准库，全部为**纯函数**（无 `effects`），产物落盘于 `.spun/`：
1. **`std::spin::reflect`**：对 AST 节点（结构体、枚举、函数签名、契约）的只读反射查询，供 `@spin` 展开时读取字段、变体与参数；
2. **`std::spin::tokens`**：Token 流的构造、游标式消费与匹配，是 `@spin dsl` 解析自定义 DSL 的基础；
3. **`std::spin::emit`**：以缓冲区方式生成 Jenny 源码片段并校验卫生性（hygiene），一键产出可注入 AST 的 Token 流。

边界：不得访问文件系统、网络、时钟或随机源；同一输入必须产出字节级一致的结果（构建可复现）。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (进阶) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::spin::reflect`** | [`reflect.jni`](./reflect.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100%`) |
| **`std::spin::tokens`** | [`tokens.jni`](./tokens.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100%`) |
| **`std::spin::emit`** | [`emit.jni`](./emit.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **16 / 16** (`100%`) |
| **子域合计** | **3 个模块** | **`24 / 24` (100%)** | **`15 / 15` (100%)** | **`8 / 8` (100%)** | **`3 / 3` (100%)** | **`50 / 50` (`100%`)** |

---

## 3. `std::spin::reflect` 四阶段 API 清单 (`17 / 17`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `AstNode.kind(self) -> AstKind` — *契约：纯函数，`ensures result` 为 `AstKind` 的合法变体*
* `[x]` `AstNode.name(self) -> str?` — *契约：`ensures` 无名节点返回 `none`*
* `[x]` `AstNode.span(self) -> Span` — *契约：`ensures result.start <= result.end`*
* `[x]` `AstNode.child_count(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `AstNode.child_at(self, idx: i64) -> AstNode ! ReflectError` — *契约：`requires idx >= 0 && idx < self.child_count() else ReflectError.IndexOutOfRange`*
* `[x]` `AstNode.is_pub(self) -> bool` — *契约：纯函数，仅读取可见性修饰符*
* `[x]` `AstNode.attr(self, key: str) -> str?` — *契约：`ensures` 属性不存在时返回 `none`*
* `[x]` `AstNode.parent(self) -> AstNode?` — *契约：`ensures` 根节点返回 `none`*

### ✅ Stage 2：结构体 / 枚举 / 函数签名反射 (`5 / 5` 已完成)
* `[x]` `StructInfo.field_count(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `StructInfo.field_name(self, idx: i64) -> str ! ReflectError` — *契约：`requires idx >= 0 && idx < self.field_count() else ReflectError.IndexOutOfRange`*
* `[x]` `StructInfo.field_type(self, idx: i64) -> TypeRef ! ReflectError` — *契约：`requires idx >= 0 && idx < self.field_count() else ReflectError.IndexOutOfRange`*
* `[x]` `EnumInfo.variant_count(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `FnInfo.param_count(self) -> i64` — *契约：`ensures result >= 0`；参数模式（只读 / `mut` / `own`）由 `FnInfo.param_mode` 区分*

### ✅ Stage 3：契约与效应反射 (`3 / 3` 已完成)
* `[x]` `FnInfo.param_mode(self, idx: i64) -> ParamMode ! ReflectError` — *契约：`requires idx >= 0 && idx < self.param_count() else ReflectError.IndexOutOfRange`*
* `[x]` `FnInfo.effects(self) -> []str` — *契约：纯函数，返回声明的 `effects [...]` 名称列表*
* `[x]` `FnInfo.requires_count(self) -> i64` — *契约：`ensures result >= 0`*

### ✅ Stage 4：类型引用与 trait 实现查询 (`1 / 1` 已完成)
* `[x]` `TypeRef.implements(self, trait_name: str) -> bool` — *契约：纯函数，仅依据编译期已解析的 `impl` 表*

---

## 4. `std::spin::tokens` 四阶段 API 清单 (`17 / 17`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `TokenStream.new() -> TokenStream` — *契约：`ensures result.len() == 0`*
* `[x]` `TokenStream.len(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `TokenStream.push(mut self, tok: Token) -> i64` — *契约：`ensures self.len() == old(self.len()) + 1`*
* `[x]` `TokenStream.get(self, idx: i64) -> Token ! TokenError` — *契约：`requires idx >= 0 && idx < self.len() else TokenError.IndexOutOfRange`*
* `[x]` `Token.kind(self) -> TokenKind` — *契约：纯函数*
* `[x]` `Token.text(self) -> str` — *契约：`ensures` 返回源码原文切片*
* `[x]` `Token.span(self) -> Span` — *契约：`ensures result.start <= result.end`*
* `[x]` `Token.is_kind(self, kind: TokenKind) -> bool` — *契约：`ensures result == (self.kind() == kind)`*

### ✅ Stage 2：游标式消费与匹配 (`5 / 5` 已完成)
* `[x]` `TokenCursor.from_stream(s: TokenStream) -> TokenCursor` — *契约：`ensures result.pos() == 0`*
* `[x]` `TokenCursor.peek(self) -> Token?` — *契约：`ensures` 到达末尾返回 `none`，且不移动游标*
* `[x]` `TokenCursor.advance(mut self) -> Token ! TokenError` — *契约：`requires !self.at_end() else TokenError.UnexpectedEnd`，`ensures self.pos() == old(self.pos()) + 1`*
* `[x]` `TokenCursor.at_end(self) -> bool` — *契约：`ensures result == (self.pos() >= stream.len())`*
* `[x]` `TokenCursor.expect(mut self, kind: TokenKind) -> Token ! TokenError` — *契约：`requires` 下一个 Token 种类等于 `kind` else `TokenError.UnexpectedToken`*

### ✅ Stage 3：分隔符平衡与子流切分 (`3 / 3` 已完成)
* `[x]` `TokenCursor.skip_balanced(mut self) -> i64 ! TokenError` — *契约：`requires` 当前为开分隔符 else `TokenError.UnexpectedToken`；`ensures` 括号配对完整*
* `[x]` `TokenStream.slice(self, start: i64, end: i64) -> TokenStream ! TokenError` — *契约：`requires 0 <= start && start <= end && end <= self.len() else TokenError.IndexOutOfRange`*
* `[x]` `TokenStream.split_on(self, sep: TokenKind) -> []TokenStream` — *契约：`ensures` 各子流拼接（含分隔符）等于原流*

### ✅ Stage 4：字面量解码 (`1 / 1` 已完成)
* `[x]` `Token.decode_str_lit(self) -> str ! TokenError` — *契约：`requires self.is_kind(TokenKind.StrLit) else TokenError.UnexpectedToken`*

---

## 5. `std::spin::emit` 四阶段 API 清单 (`16 / 16`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `EmitBuf.new() -> EmitBuf` — *契约：`ensures result.len() == 0`*
* `[x]` `EmitBuf.len(self) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `EmitBuf.put_str(mut self, s: str) -> i64` — *契约：`ensures self.len() == old(self.len()) + s.len()`*
* `[x]` `EmitBuf.put_ident(mut self, name: str) -> i64 ! EmitError` — *契约：`requires` `name` 为合法标识符且非关键字 else `EmitError.InvalidIdent`*
* `[x]` `EmitBuf.put_i64(mut self, v: i64) -> i64` — *契约：`ensures` 追加十进制字面量*
* `[x]` `EmitBuf.newline(mut self) -> i64` — *契约：`ensures self.len() == old(self.len()) + 1`*
* `[x]` `EmitBuf.indent(mut self, levels: i64) -> i64 ! EmitError` — *契约：`requires levels >= 0 else EmitError.InvalidIndent`*
* `[x]` `EmitBuf.as_str(self) -> str` — *契约：`ensures result.len() == self.len()`*

### ✅ Stage 2：代码块与卫生标识符 (`5 / 5` 已完成)
* `[x]` `EmitBuf.begin_block(mut self, header: str) -> i64` — *契约：`ensures` 输出 `header {` 并增加缩进层级*
* `[x]` `EmitBuf.end_block(mut self) -> i64 ! EmitError` — *契约：`requires` 当前缩进层级 > 0 else `EmitError.UnbalancedBlock`*
* `[x]` `EmitBuf.fresh_ident(mut self, prefix: str) -> str` — *契约：`ensures` 同一 `EmitBuf` 内永不重复，且不与用户标识符冲突*
* `[x]` `EmitBuf.put_str_lit(mut self, s: str) -> i64` — *契约：`ensures` 对引号与控制字符正确转义*
* `[x]` `EmitBuf.to_tokens(self) -> TokenStream ! EmitError` — *契约：`requires` 块已全部闭合 else `EmitError.UnbalancedBlock`；`ensures` 结果可被 `std::spin::tokens` 无损重解析*

### ✅ Stage 3：声明级生成辅助 (`2 / 2` 已完成)
* `[x]` `EmitBuf.put_fn_sig(mut self, name: str, params: str, ret: str) -> i64 ! EmitError` — *契约：`requires` `name` 为合法标识符 else `EmitError.InvalidIdent`；参数遵循 v2.0 `x: T` / `mut x: T` / `own x: T` 写法*
* `[x]` `EmitBuf.put_derive_eq(mut self, info: StructInfo) -> i64` — *契约：`ensures` 生成的相等函数逐字段比较，且无副作用*

### ✅ Stage 4：确定性与源码映射 (`1 / 1` 已完成)
* `[x]` `EmitBuf.source_map(self) -> []Span` — *契约：`ensures` 每个生成字节区间都映射回一个原始 `@spin` 调用点 Span*
