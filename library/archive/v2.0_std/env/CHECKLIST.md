# `std::env` 子域意图蓝图与四阶段 API 检查清单 (`std/env/CHECKLIST.md`)

> **所属层级**：Layer 3（进程命令行参数与环境变量层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`args.jni`](./args.jni)、[`vars.jni`](./vars.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain env`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::env` 是进程与外部环境之间的只读/受控窗口，所有读写进程环境的 API 必须声明 `effects [Env]`：
1. **`std::env::args::Args`**：命令行参数快照，一次性捕获后为不可变值，访问器为纯函数；
2. **`std::env::vars`**：环境变量的读取、枚举与（受控）修改；读写进程环境声明 `effects [Env]`。

非 UTF-8 的参数/变量以 `EnvError.InvalidUnicode` 显式报告，不做有损替换；工作目录（`current_dir`）归 `std::fs::dir`，本子域不重复提供。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (扩展) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::env::args`** | [`args.jni`](./args.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **`std::env::vars`** | [`vars.jni`](./vars.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **16 / 16** (`100.0%`) |
| **子域合计** | **2 个模块** | **`15 / 15` (100%)** | **`9 / 9` (100%)** | **`4 / 4` (100%)** | **`2 / 2` (100%)** | **30 / 30** (`100.0%`) |

---

## 3. `std::env::args` 四阶段 API 清单 (`14 / 14`)

### ✅ Stage 1：最小契约骨架 (`7 / 7` 已完成)
* `[x]` `Args.capture() -> Args ! EnvError` — *契约：捕获进程启动参数快照，非 UTF-8 时 `EnvError.InvalidUnicode`；副作用：[Env]*
* `[x]` `Args.len(self) -> i64` — *契约：`ensures result >= 1`（含程序名，纯函数）*
* `[x]` `Args.is_empty(self) -> bool` — *契约：`ensures result == (self.len() == 0)`（纯函数）*
* `[x]` `Args.get(self, idx: i64) -> str ! EnvError` — *契约：`requires idx >= 0 && idx < self.len() else EnvError.IndexOutOfBounds`（纯函数）*
* `[x]` `Args.program_name(self) -> str` — *契约：`ensures result == self.get(0)`（纯函数）*
* `[x]` `Args.next_arg(mut self) -> str?` — *契约：顺序消费，耗尽返回 `none`（纯函数）*
* `[x]` `Args.rest(self) -> []str` — *契约：`ensures result.len() == self.len() - 1`，不含程序名（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`4 / 4` 已完成)
> **意图说明**：补齐存在性、标志位查询与带值选项解析，不引入完整参数解析框架（留给第三方包）。
* `[x]` `Args.contains(self, flag: str) -> bool` — *契约：精确匹配某个参数（纯函数）*
* `[x]` `Args.index_of(self, flag: str) -> i64` — *契约：不存在返回 `-1`（纯函数）*
* `[x]` `Args.option_value(self, name: str) -> str?` — *契约：识别 `--name value` 与 `--name=value` 两种形式（纯函数）*
* `[x]` `Args.positional(self) -> []str` — *契约：`ensures` 结果不含以 `-` 开头的参数（纯函数）*

### ✅ Stage 3：数值选项与 `--` 终止符 (`2 / 2` 已完成)
* `[x]` `Args.option_i64(self, name: str) -> i64? ! EnvError` — *契约：存在但无法解析为整数 else `EnvError.InvalidValue`（纯函数）*
* `[x]` `Args.after_double_dash(self) -> []str` — *契约：返回首个 `--` 之后的全部参数（纯函数）*

### ✅ Stage 4：v1.0 加固：原始字节参数 (`1 / 1` 已完成)
* `[x]` `Args.get_raw(self, idx: i64) -> []u8 ! EnvError` — *契约：不要求 UTF-8，用于路径等非文本参数（纯函数）*

---

## 4. `std::env::vars` 四阶段 API 清单 (`16 / 16`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `EnvVars.get(key: str) -> String? ! EnvError` — *契约：未设置返回 `none`，非 UTF-8 时 `EnvError.InvalidUnicode`；副作用：[Env]*
* `[x]` `EnvVars.get_or(key: str, default_val: str) -> String ! EnvError` — *契约：`ensures` 未设置时返回 `default_val`；副作用：[Env]*
* `[x]` `EnvVars.contains(key: str) -> bool` — *契约：仅检查键是否存在；副作用：[Env]*
* `[x]` `EnvVars.set(key: str, val: str) -> i64 ! EnvError` — *契约：`requires key.len() > 0 && key 不含 '=' 与 NUL else EnvError.InvalidKey`；副作用：[Env]*
* `[x]` `EnvVars.remove(key: str) -> i64 ! EnvError` — *契约：键不存在时幂等成功；副作用：[Env]*
* `[x]` `EnvVars.snapshot() -> EnvVars ! EnvError` — *契约：捕获当前全部变量的不可变快照；副作用：[Env]*
* `[x]` `EnvVars.len(self) -> i64` — *契约：`ensures result >= 0`（纯函数，作用于快照）*
* `[x]` `EnvVars.next_pair(mut self) -> EnvPair?` — *契约：顺序迭代快照，耗尽返回 `none`（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`5 / 5` 已完成)
> **意图说明**：补齐快照上的只读查询、键枚举与类型化读取，避免每次都触达进程环境。
* `[x]` `EnvVars.lookup(self, key: str) -> str?` — *契约：仅在快照内查找（纯函数）*
* `[x]` `EnvVars.keys(self) -> []str` — *契约：`ensures result.len() == self.len()`（纯函数）*
* `[x]` `EnvPair.key(self) -> str` — *契约：`ensures result.len() > 0`（纯函数）*
* `[x]` `EnvPair.value(self) -> str` — *契约：可为空串（纯函数）*
* `[x]` `EnvVars.get_bool(key: str) -> bool? ! EnvError` — *契约：识别 `1/0/true/false`，其他值 else `EnvError.InvalidValue`；副作用：[Env]*

### ✅ Stage 3：数值读取与路径列表 (`2 / 2` 已完成)
* `[x]` `EnvVars.get_i64(key: str) -> i64? ! EnvError` — *契约：无法解析 else `EnvError.InvalidValue`；副作用：[Env]*
* `[x]` `EnvVars.split_paths(key: str) -> []PathBuf ! EnvError` — *契约：按平台分隔符拆分（如 `PATH`），与 `std::io::path_buf` 集成；副作用：[Env]*

### ✅ Stage 4：v1.0 加固：作用域式临时覆盖 (`1 / 1` 已完成)
* `[x]` `EnvVars.with_override(key: str, val: str, body: fn() -> i64) -> i64 ! EnvError` — *契约：`body` 返回后恢复原值，含错误路径；副作用：[Env]*
