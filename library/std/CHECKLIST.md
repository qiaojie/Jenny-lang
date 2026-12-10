# `library/std/` Standard Library Maturity Checklist

This checklist tracks the architectural status and verification gates of every module in `library/std/`. All blueprints (`.jni`), implementations (`.jn`), comments, test descriptions, and Markdown documentation under `library/std/` must be written strictly in **English** (`R-Std-7`) for direct open-source publication.

> **Historical Archive**: The legacy v2.0 standard library is archived read-only under [`../archive/v2.0_std/`](../archive/v2.0_std/).

## Maturity Tier Definitions

- **`Stub`**: Effect-gate placeholder only (`E0204` capability verification); returns hardcoded dummy values and awaits host OS PAL (`BG7` + `P-02` C FFI) replacement.
- **`Prototype`**: Functional transitional implementation (e.g., monomorphic `_i64` suffixes, software bit-shift loops, single-backend coverage, or legacy non-English comments) awaiting domain-wide blueprint redesign.
- **`Frozen-Blueprint`**: Human-reviewed, zero-CJK English `.jni` contract frozen on `develop`, satisfying all 7 production red lines (`R-Std-1` through `R-Std-7`) and ready for `frozen_jni` `.jn` implementation.
- **`Production`**: Complete `.jni` + `.jn` module passing `jrt` + `C99` (64-bit & 32-bit, zero leak), `C5` allocation/complexity budgets, independent holdout probes, and >= 5 mutation-kill checks.

## Module Status Matrix

| Module | Capability Effect | Tier | Blueprint (`.jni`) | Impl (`.jn`) | `jrt` (64-bit) | `C99` (64/32-bit) | Production Upgrade Blocker / Next Action |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `std` (root facade) | — | `Prototype` | [`mod.jni`](./mod.jni) | [`mod.jn`](./mod.jn) | Pass | Pending Gate | Export `std.cmp` & Group A–D facades; rewrite comments in English |
| `std.mem` | Pure | `Frozen-Blueprint` | [`mem/mod.jni`](./mem/mod.jni) | [`mem/mod.jn`](./mem/mod.jn) | Pass | Pending 32-bit Gate | Batch S0: frozen English blueprint (`max_allocs=0`); awaiting 64/32-bit & holdout acceptance to promote to `Production` |
| `std.slice` | Pure | `Frozen-Blueprint` | [`slice/mod.jni`](./slice/mod.jni) (`ops`/`search`/`sort` `pkg`) | Pending (`frozen_jni`) | Pending | Pending | Batch S0: frozen English facade + `ops`/`search`/`sort` (`vis = "pkg"`); ready for `frozen_jni` `.jn` implementation |
| `std.cmp` | Pure | `Prototype` | [`cmp/mod.jni`](./cmp/mod.jni) | [`cmp/mod.jn`](./cmp/mod.jn) | Pass | Pass | Group A: translate `.jni`/`.jn` to English + lock single key-eval contract + wire into `std/mod.jni` |
| `std.math` | Pure | `Prototype` | [`math/mod.jni`](./math/mod.jni) | [`math/mod.jn`](./math/mod.jn) | Pass | Pass | Group A: replace monomorphic `*_i64` stubs with type-set generic `int`/`float` + facade re-exports |
| `std.math.int` | Pure (`pkg` target) | `Prototype` | [`math/int.jni`](./math/int.jni) | [`math/int.jn`](./math/int.jn) | Pass | Holdout Blocked (`C99-P1b`) | Group A: generalize across all 10 integer types (`Int`/`SignedInt`/`UnsignedInt`), enforce $O(1)$ intrinsics, set `vis = "pkg"`, English prose |
| `std.io` | `IO` | `Stub` | [`io/mod.jni`](./io/mod.jni) | [`io/mod.jn`](./io/mod.jn) | Stub | Stub | Blocked on `M0.3.1` (`P-02` FFI + `BG7` host OS PAL + `P-06 v2` `FmtWrite`) |
| `std.fs` | `FileSystem` | `Stub` | [`fs/mod.jni`](./fs/mod.jni) | [`fs/mod.jn`](./fs/mod.jn) | Stub | Stub | Blocked on `M0.3.1` (`P-02` FFI + `BG7` host OS PAL + `std.path`) |
| `std.net` | `Net` | `Stub` | [`net/mod.jni`](./net/mod.jni) | [`net/mod.jn`](./net/mod.jn) | Stub | Stub | Blocked on `M0.3.1` (`P-02` FFI + `BG7` synchronous socket PAL) |
| `std.env` | `Env` | `Stub` | [`env/mod.jni`](./env/mod.jni) | [`env/mod.jn`](./env/mod.jn) | Stub | Stub | Blocked on `M0.3.1` (`P-02` FFI + `BG7` process environment PAL) |
| `std.process` | `Process` | `Stub` | [`process/mod.jni`](./process/mod.jni) | [`process/mod.jn`](./process/mod.jn) | Stub | Stub | Blocked on `M0.3.1` (`P-02` FFI + `BG7` structured `Command` PAL) |
