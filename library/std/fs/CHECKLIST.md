# `std::fs` 子域意图蓝图与四阶段 API 检查清单 (`std/fs/CHECKLIST.md`)

> **所属层级**：Layer 3（文件句柄、目录遍历与文件元数据层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`file.jni`](./file.jni)、[`dir.jni`](./dir.jni)、[`meta.jni`](./meta.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain fs`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::fs` 是 Jenny 对文件系统的唯一受控入口，所有触达磁盘的 API 必须在签名中声明 `effects [FileSystem]`：
1. **`std::fs::file::File`**：文件句柄，`open`/`read`/`write`/`seek`/`close`；句柄以 `own self` 转移所有权关闭，杜绝重复关闭与泄漏；
2. **`std::fs::dir`**：目录创建、删除、列举与递归遍历，路径参数统一使用 `std::io::path_buf::PathBuf`；
3. **`std::fs::meta::Metadata`**：元数据、存在性与权限查询，纯数据访问器为纯函数，查询磁盘的入口声明 `effects [FileSystem]`。

所有失败以 `pub error FsError { ... }` 显式报告（`NotFound`、`PermissionDenied`、`AlreadyExists`、`InvalidSeek` 等）；路径类型与拼接/规范化逻辑归 `std::io::path_buf`，本子域不重复提供。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (扩展) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::fs::file`** | [`file.jni`](./file.jni) | `10 / 10` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **21 / 21** (`100%`) |
| **`std::fs::dir`** | [`dir.jni`](./dir.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100%`) |
| **`std::fs::meta`** | [`meta.jni`](./meta.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **16 / 16** (`100%`) |
| **子域合计** | **3 个模块** | **`26 / 26` (100%)** | **`16 / 16` (100%)** | **`8 / 8` (100%)** | **`4 / 4` (100%)** | **`54 / 54` (`100%`)** |

---

## 3. `std::fs::file` 四阶段 API 清单 (`21 / 21`)

### 🟢 Stage 1：最小契约骨架 (`10 / 10` 已完成 ✅)
* `[x]` `File.open_read(path: PathBuf) -> File ! FsError` — *契约：`requires` 路径存在且可读 else `FsError.NotFound` / `FsError.PermissionDenied`；副作用：[FileSystem]*
* `[x]` `File.create(path: PathBuf) -> File ! FsError` — *契约：创建或截断为 0 字节，`ensures result.position() == 0`；副作用：[FileSystem]*
* `[x]` `File.open_append(path: PathBuf) -> File ! FsError` — *契约：写入恒定追加于文件尾；副作用：[FileSystem]*
* `[x]` `File.read(mut self, buf: RawBuf, max: i64) -> i64 ! FsError` — *契约：`requires max >= 0 && max <= buf.cap else FsError.InvalidArgument`，`ensures result >= 0 && result <= max`，返回 0 表示 EOF；副作用：[FileSystem]*
* `[x]` `File.write(mut self, data: str) -> i64 ! FsError` — *契约：`ensures result >= 0 && result <= data.len()`；副作用：[FileSystem]*
* `[x]` `File.seek_start(mut self, offset: i64) -> i64 ! FsError` — *契约：`requires offset >= 0 else FsError.InvalidSeek`，`ensures result == offset`；副作用：[FileSystem]*
* `[x]` `File.position(self) -> i64` — *契约：`ensures result >= 0`（读取句柄内部游标，纯函数）*
* `[x]` `File.flush(mut self) -> i64 ! FsError` — *契约：返回时缓冲区已提交至操作系统；副作用：[FileSystem]*
* `[x]` `File.close(own self) -> i64 ! FsError` — *契约：消费句柄，之后不可再用（所有权转移）；副作用：[FileSystem]*
* `[x]` `File.is_open(self) -> bool` — *契约：`ensures` 句柄未关闭时为 `true`（纯函数）*

### 🟢 Stage 2：生产核心方法面补齐 (`6 / 6` 已完成 ✅)
> **意图说明**：补齐从当前位置/末尾 `seek`、全量读取、精确读写、同步落盘与长度截断，不堆叠 Rust 的 `BufReader` 等冗余包装。
* `[x]` `File.seek_end(mut self, offset: i64) -> i64 ! FsError` — *契约：`requires` 结果位置 `>= 0` else `FsError.InvalidSeek`；副作用：[FileSystem]*
* `[x]` `File.seek_current(mut self, delta: i64) -> i64 ! FsError` — *契约：`requires` 结果位置 `>= 0` else `FsError.InvalidSeek`；副作用：[FileSystem]*
* `[x]` `File.read_to_end(mut self, out: StringBuf) -> i64 ! FsError` — *契约：`ensures` 返回追加字节数，文件游标位于 EOF；副作用：[FileSystem]*
* `[x]` `File.write_all(mut self, data: str) -> i64 ! FsError` — *契约：`ensures result == data.len()`，否则 `FsError.WriteZero`；副作用：[FileSystem]*
* `[x]` `File.sync_all(mut self) -> i64 ! FsError` — *契约：数据与元数据均持久化；副作用：[FileSystem]*
* `[x]` `File.set_len(mut self, new_len: i64) -> i64 ! FsError` — *契约：`requires new_len >= 0 else FsError.InvalidArgument`；副作用：[FileSystem]*

### 🟢 Stage 3：便捷整文件操作 (`3 / 3` 已完成 ✅)
* `[x]` `File.read_string(path: PathBuf) -> String ! FsError` — *契约：`ensures` 返回整个文件内容，非法 UTF-8 时 `FsError.InvalidData`；副作用：[FileSystem]*
* `[x]` `File.write_string(path: PathBuf, data: str) -> i64 ! FsError` — *契约：覆盖写入，`ensures result == data.len()`；副作用：[FileSystem]*
* `[x]` `File.copy_file(from: PathBuf, to: PathBuf) -> i64 ! FsError` — *契约：`ensures` 返回复制字节数；副作用：[FileSystem]*

### 🟢 Stage 4：v1.0 加固：原子替换与锁 (`2 / 2` 已完成 ✅)
* `[x]` `File.write_atomic(path: PathBuf, data: str) -> i64 ! FsError` — *契约：先写临时文件再 `rename`，失败时原文件不变；副作用：[FileSystem]*
* `[x]` `File.try_lock_exclusive(mut self) -> bool ! FsError` — *契约：非阻塞，成功返回 `true`；副作用：[FileSystem]、[Sync]*

---

## 4. `std::fs::dir` 四阶段 API 清单 (`17 / 17`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `Dir.create(path: PathBuf) -> i64 ! FsError` — *契约：父目录必须存在，已存在 else `FsError.AlreadyExists`；副作用：[FileSystem]*
* `[x]` `Dir.create_all(path: PathBuf) -> i64 ! FsError` — *契约：幂等，逐级创建缺失目录；副作用：[FileSystem]*
* `[x]` `Dir.remove(path: PathBuf) -> i64 ! FsError` — *契约：`requires` 目录为空 else `FsError.DirectoryNotEmpty`；副作用：[FileSystem]*
* `[x]` `Dir.remove_all(path: PathBuf) -> i64 ! FsError` — *契约：递归删除，不跟随符号链接；副作用：[FileSystem]*
* `[x]` `Dir.open(path: PathBuf) -> Dir ! FsError` — *契约：`requires` 路径为目录 else `FsError.NotADirectory`；副作用：[FileSystem]*
* `[x]` `Dir.next_entry(mut self) -> DirEntry? ! FsError` — *契约：遍历完毕返回 `none`，不含 `.` 与 `..`；副作用：[FileSystem]*
* `[x]` `DirEntry.name(self) -> str` — *契约：`ensures result.len() > 0`（纯函数）*
* `[x]` `Dir.close(own self) -> i64` — *契约：消费目录句柄；副作用：[FileSystem]*

### 🟢 Stage 2：生产核心方法面补齐 (`5 / 5` 已完成 ✅)
> **意图说明**：补齐条目路径、条目类型、重命名与整目录列举，保持与 `PathBuf` 拼接语义一致。
* `[x]` `DirEntry.path(self) -> PathBuf` — *契约：`ensures result` 为 `Dir` 根路径拼接 `name()`（纯函数）*
* `[x]` `DirEntry.is_dir(self) -> bool` — *契约：不跟随符号链接（纯函数，类型已随条目缓存）*
* `[x]` `DirEntry.is_file(self) -> bool` — *契约：不跟随符号链接（纯函数，类型已随条目缓存）*
* `[x]` `Dir.rename(from: PathBuf, to: PathBuf) -> i64 ! FsError` — *契约：同一文件系统内原子；副作用：[FileSystem]*
* `[x]` `Dir.list(path: PathBuf) -> []DirEntry ! FsError` — *契约：`ensures` 返回全部直接子条目，顺序未指定；副作用：[FileSystem]*

### 🟢 Stage 3：递归遍历与当前目录 (`3 / 3` 已完成 ✅)
* `[x]` `Dir.walk(root: PathBuf, max_depth: i64) -> []DirEntry ! FsError` — *契约：`requires max_depth >= 0 else FsError.InvalidArgument`，不跟随符号链接防环；副作用：[FileSystem]*
* `[x]` `Dir.current_dir() -> PathBuf ! FsError` — *契约：返回绝对路径；副作用：[FileSystem]*
* `[x]` `Dir.set_current_dir(path: PathBuf) -> i64 ! FsError` — *契约：`requires` 路径为目录 else `FsError.NotADirectory`；副作用：[FileSystem]*

### 🟢 Stage 4：v1.0 加固：临时目录 (`1 / 1` 已完成 ✅)
* `[x]` `Dir.create_temp(prefix: str) -> PathBuf ! FsError` — *契约：`ensures` 返回新建且唯一的目录；副作用：[FileSystem]*

---

## 5. `std::fs::meta` 四阶段 API 清单 (`16 / 16`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `Metadata.of(path: PathBuf) -> Metadata ! FsError` — *契约：跟随符号链接，不存在 else `FsError.NotFound`；副作用：[FileSystem]*
* `[x]` `Metadata.of_link(path: PathBuf) -> Metadata ! FsError` — *契约：不跟随符号链接；副作用：[FileSystem]*
* `[x]` `Metadata.exists(path: PathBuf) -> bool` — *契约：任何错误均返回 `false`，不抛出；副作用：[FileSystem]*
* `[x]` `Metadata.len(self) -> i64` — *契约：`ensures result >= 0`（纯函数）*
* `[x]` `Metadata.is_file(self) -> bool` — *契约：与 `is_dir` 互斥（纯函数）*
* `[x]` `Metadata.is_dir(self) -> bool` — *契约：与 `is_file` 互斥（纯函数）*
* `[x]` `Metadata.is_symlink(self) -> bool` — *契约：仅对 `of_link` 获得的元数据可能为 `true`（纯函数）*
* `[x]` `Metadata.is_readonly(self) -> bool` — *契约：反映当前权限位（纯函数）*

### 🟢 Stage 2：生产核心方法面补齐 (`5 / 5` 已完成 ✅)
> **意图说明**：补齐时间戳（与 `std::time::clock::SystemTime` 集成）、权限位读写与存在类型快捷判断。
* `[x]` `Metadata.modified(self) -> SystemTime ! FsError` — *契约：平台不支持时 `FsError.Unsupported`（纯函数，数据已随元数据缓存）*
* `[x]` `Metadata.permissions_mode(self) -> i64` — *契约：`ensures result >= 0 && result <= 4095`（纯函数）*
* `[x]` `Metadata.set_permissions_mode(path: PathBuf, mode: i64) -> i64 ! FsError` — *契约：`requires mode >= 0 && mode <= 4095 else FsError.InvalidArgument`；副作用：[FileSystem]*
* `[x]` `Metadata.is_file_at(path: PathBuf) -> bool` — *契约：等价于 `exists && is_file`，失败返回 `false`；副作用：[FileSystem]*
* `[x]` `Metadata.is_dir_at(path: PathBuf) -> bool` — *契约：等价于 `exists && is_dir`，失败返回 `false`；副作用：[FileSystem]*

### 🟢 Stage 3：时间戳与路径规范化 (`2 / 2` 已完成 ✅)
* `[x]` `Metadata.accessed(self) -> SystemTime ! FsError` — *契约：平台不支持时 `FsError.Unsupported`（纯函数）*
* `[x]` `Metadata.canonicalize(path: PathBuf) -> PathBuf ! FsError` — *契约：`ensures` 返回绝对且解析符号链接的路径；副作用：[FileSystem]*

### 🟢 Stage 4：v1.0 加固：文件标识 (`1 / 1` 已完成 ✅)
* `[x]` `Metadata.same_file(a: PathBuf, b: PathBuf) -> bool ! FsError` — *契约：以设备号+inode 判断，硬链接视为同一文件；副作用：[FileSystem]*

