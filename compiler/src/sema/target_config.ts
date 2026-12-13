// ============================================================================
// sema/target_config —— 目标平台配置、@spin 目标属性与 gc_policy 单一真值源
//
// 规范依据：R19 §3.1–§3.2（spin.* 封闭集合与单一真值源）、R13 §11（gc_policy 优先级）。
// 零 verify/ 依赖、零 module/ 依赖、零 backend/ 依赖、零模块级可变状态（过 E37 / E43）。
// ============================================================================

import { endianness } from "node:os";

export type TargetOs = "linux" | "macos" | "windows" | "wasi" | "freebsd" | "freestanding";
export type TargetArch = "x86_64" | "x86" | "aarch64" | "arm" | "wasm32" | "riscv64";
export type TargetEndian = "little" | "big";
export type BuildProfile = "debug" | "release" | "test";
export type GcPolicy = "cyclic" | "rc_only" | "forbid";

export const SPIN_TARGET_OS_SET: ReadonlySet<string> = new Set<TargetOs>([
  "linux",
  "macos",
  "windows",
  "wasi",
  "freebsd",
  "freestanding",
]);

export const SPIN_TARGET_ARCH_SET: ReadonlySet<string> = new Set<TargetArch>([
  "x86_64",
  "x86",
  "aarch64",
  "arm",
  "wasm32",
  "riscv64",
]);

export const SPIN_TARGET_ENDIAN_SET: ReadonlySet<string> = new Set<TargetEndian>([
  "little",
  "big",
]);

export const SPIN_PROFILE_SET: ReadonlySet<string> = new Set<BuildProfile>([
  "debug",
  "release",
  "test",
]);

export const SPIN_GC_POLICY_SET: ReadonlySet<string> = new Set<GcPolicy>([
  "cyclic",
  "rc_only",
  "forbid",
]);

export function isValidTargetOs(v: string): v is TargetOs {
  return SPIN_TARGET_OS_SET.has(v);
}

export function isValidTargetArch(v: string): v is TargetArch {
  return SPIN_TARGET_ARCH_SET.has(v);
}

export function isValidTargetEndian(v: string): v is TargetEndian {
  return SPIN_TARGET_ENDIAN_SET.has(v);
}

export function isValidBuildProfile(v: string): v is BuildProfile {
  return SPIN_PROFILE_SET.has(v);
}

export function isValidGcPolicy(v: string): v is GcPolicy {
  return SPIN_GC_POLICY_SET.has(v);
}

export interface PkgBuildConfig {
  readonly gcPolicy: GcPolicy;
  readonly warnGcSelfCycles: boolean;
  readonly hasExplicitGcPolicy: boolean;
}

export const DEFAULT_PKG_BUILD_CONFIG: PkgBuildConfig = {
  gcPolicy: "cyclic",
  warnGcSelfCycles: true,
  hasExplicitGcPolicy: false,
};

/** CLI / 编程入口传入的 gc_policy 覆盖选项（无模块级状态，纯参数透传） */
export interface GcPolicyOptions {
  readonly gcPolicy?: GcPolicy;
  readonly allowGcSelfCycles?: boolean;
}

/** 经 CLI 覆盖与根包 `[build]` 合并后的本次构建有效策略 */
export interface ResolvedGcPolicy {
  readonly effectivePolicy: GcPolicy;
  readonly warnGcSelfCycles: boolean;
}

/**
 * 全仓唯一的有效 `gc_policy` 优先级求解函数（R13 §11、R19 §3.2）：
 * - 有效策略优先级：CLI `--gc-policy` > 根包 `Tapestry.toml [build].gc_policy`（仅非无清单模式）> 缺省 `"cyclic"`；
 * - 级别 2 静默开关：CLI `--allow-gc-self-cycles` 强制 `false`，否则取根包 `[build].warn_gc_self_cycles`（缺省 `true`）。
 */
export function resolveEffectiveGcPolicyCore(
  rootBuild: PkgBuildConfig | undefined,
  isManifestLess: boolean,
  opts?: GcPolicyOptions,
): ResolvedGcPolicy {
  const effectiveBuild = isManifestLess ? undefined : rootBuild;
  const effectivePolicy: GcPolicy = opts?.gcPolicy ?? effectiveBuild?.gcPolicy ?? "cyclic";
  const warnGcSelfCycles: boolean =
    opts?.allowGcSelfCycles === true ? false : (effectiveBuild?.warnGcSelfCycles ?? true);
  return { effectivePolicy, warnGcSelfCycles };
}

/**
 * 封闭集合目标属性取值：
 * - `kind: "ok"` 表示落在 R19 §3.1 封闭集合内；
 * - `kind: "unsupported"` 表示宿主或 `--target=<triple>` 超出当前封闭集合（如 `i686`/`armv7`/`freebsd`），
 *   按失败关闭原则记录原值，仅当 `@spin if` 条件实际求值该属性时才报 E0344，不影响非 `@spin` 构建（台账 G-65）。
 */
export type SpinTargetValue<T extends string> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "unsupported"; readonly raw: string };

export interface TargetConfig {
  readonly targetOs: SpinTargetValue<TargetOs>;
  readonly targetArch: SpinTargetValue<TargetArch>;
  readonly targetPointerWidth: 32 | 64;
  readonly targetPtrBytes: 4 | 8;
  readonly targetEndian: SpinTargetValue<TargetEndian>;
  readonly profile: BuildProfile;
  readonly gcPolicy: GcPolicy;
}

/**
 * 目标平台覆盖项（单源指针宽度由既有 `targetPtrBytes: 4 | 8` 参数承载，此处不再另设一套独立默认值）。
 */
export interface TargetConfigOverrides extends GcPolicyOptions {
  readonly targetTriple?: string;
  readonly targetOs?: TargetOs;
  readonly targetArch?: TargetArch;
  readonly targetEndian?: TargetEndian;
  readonly buildProfile?: BuildProfile;
  readonly release?: boolean;
  /** 入口默认构建档位（例如 `jenny test` 为 `"test"`，其余缺省 `"debug"`） */
  readonly defaultProfile?: BuildProfile;
  /** 是否由调用方显式指定了 `--target-bits`（用于与 `--target=<triple>` 冲突检测及覆盖优先判定） */
  readonly explicitPtrBytes?: boolean;
}

export interface ParsedTriple {
  readonly arch: SpinTargetValue<TargetArch>;
  readonly os: SpinTargetValue<TargetOs>;
  readonly ptrBytes?: 4 | 8;
  readonly endian: SpinTargetValue<TargetEndian>;
}

const KNOWN_UNSUPPORTED_OS_SEGMENTS = new Set([
  "netbsd",
  "openbsd",
  "dragonfly",
  "solaris",
  "illumos",
  "android",
  "ios",
  "tvos",
  "watchos",
  "fuchsia",
  "haiku",
  "redox",
  "aix",
  "hurd",
]);

const KNOWN_32BIT_UNSUPPORTED_ARCHS = new Set([
  "riscv32",
  "riscv32imac",
  "mips",
  "mipsel",
  "powerpc",
]);

const KNOWN_64BIT_BIG_ENDIAN_ARCHS = new Set(["aarch64_be", "mips64", "powerpc64", "s390x", "sparc64"]);

/**
 * 解析 LLVM/GNU 目标三元组（如 `x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`wasm32-wasi`、`i686-pc-windows-msvc`）。
 * 不属于 R19 §3.1 封闭集合的架构/系统绝不静默映射为封闭集合成员，而是标记为 `unsupported`。
 */
export function parseTargetTriple(triple: string): ParsedTriple {
  const raw = triple.trim();
  const parts = raw.toLowerCase().split("-").filter((s) => s.length > 0);
  const archRaw = parts[0] ?? raw;

  let arch: SpinTargetValue<TargetArch>;
  let ptrBytes: 4 | 8 | undefined;
  let endian: SpinTargetValue<TargetEndian> = { kind: "ok", value: "little" };

  if (archRaw === "x86_64" || archRaw === "amd64") {
    arch = { kind: "ok", value: "x86_64" };
    ptrBytes = 8;
  } else if (archRaw === "x86" || archRaw === "i386" || archRaw === "i486" || archRaw === "i586" || archRaw === "i686" || archRaw === "ia32") {
    arch = { kind: "ok", value: "x86" };
    ptrBytes = 4;
  } else if (archRaw === "aarch64" || archRaw === "arm64") {
    arch = { kind: "ok", value: "aarch64" };
    ptrBytes = 8;
  } else if (
    archRaw === "arm" ||
    archRaw === "armv6" ||
    archRaw === "armv7" ||
    archRaw === "armv7a" ||
    archRaw === "armv7l" ||
    archRaw === "armv7s" ||
    archRaw === "thumbv6m" ||
    archRaw === "thumbv7m" ||
    archRaw === "thumbv7em"
  ) {
    arch = { kind: "ok", value: "arm" };
    ptrBytes = 4;
  } else if (archRaw === "wasm32") {
    arch = { kind: "ok", value: "wasm32" };
    ptrBytes = 4;
  } else if (archRaw === "riscv64" || archRaw === "riscv64gc" || archRaw === "riscv64imac") {
    arch = { kind: "ok", value: "riscv64" };
    ptrBytes = 8;
  } else if (KNOWN_32BIT_UNSUPPORTED_ARCHS.has(archRaw)) {
    arch = { kind: "unsupported", raw: archRaw };
    ptrBytes = 4;
    if (archRaw === "mips" || archRaw === "powerpc") endian = { kind: "ok", value: "big" };
  } else if (KNOWN_64BIT_BIG_ENDIAN_ARCHS.has(archRaw)) {
    arch = { kind: "unsupported", raw: archRaw };
    ptrBytes = 8;
    endian = { kind: "ok", value: "big" };
  } else {
    arch = { kind: "unsupported", raw: archRaw };
  }

  const rest = parts.slice(1);
  let os: SpinTargetValue<TargetOs> | null = null;
  for (const seg of rest) {
    if (seg === "linux" || seg.startsWith("linux")) {
      os = { kind: "ok", value: "linux" };
      break;
    }
    if (seg === "darwin" || seg.startsWith("darwin") || seg === "macos" || seg.startsWith("macos") || seg === "macosx") {
      os = { kind: "ok", value: "macos" };
      break;
    }
    if (seg === "windows" || seg === "win32" || seg === "mingw32" || seg === "mingw" || seg === "msvc") {
      os = { kind: "ok", value: "windows" };
      break;
    }
    if (seg === "wasi" || seg.startsWith("wasip")) {
      os = { kind: "ok", value: "wasi" };
      break;
    }
    if (seg === "freebsd" || seg.startsWith("freebsd")) {
      os = { kind: "ok", value: "freebsd" };
      break;
    }
    if (KNOWN_UNSUPPORTED_OS_SEGMENTS.has(seg) || [...KNOWN_UNSUPPORTED_OS_SEGMENTS].some((k) => seg.startsWith(k))) {
      os = { kind: "unsupported", raw: seg };
      break;
    }
  }
  if (os === null) {
    if (rest.includes("none") || rest.includes("elf") || rest.includes("eabi") || rest.includes("eabihf") || (archRaw === "wasm32" && rest.includes("unknown"))) {
      os = { kind: "ok", value: "freestanding" };
    } else {
      os = { kind: "unsupported", raw: rest.join("-") || raw };
    }
  }

  return { arch, os, ...(ptrBytes !== undefined ? { ptrBytes } : {}), endian };
}

/** 宿主 Node 进程的目标属性显式映射（不猜测、不静默映射到封闭集合） */
export function detectHostTarget(): {
  readonly targetOs: SpinTargetValue<TargetOs>;
  readonly targetArch: SpinTargetValue<TargetArch>;
  readonly targetEndian: SpinTargetValue<TargetEndian>;
} {
  let targetOs: SpinTargetValue<TargetOs>;
  switch (process.platform) {
    case "linux":
      targetOs = { kind: "ok", value: "linux" };
      break;
    case "darwin":
      targetOs = { kind: "ok", value: "macos" };
      break;
    case "win32":
      targetOs = { kind: "ok", value: "windows" };
      break;
    case "freebsd":
      targetOs = { kind: "ok", value: "freebsd" };
      break;
    default:
      targetOs = { kind: "unsupported", raw: process.platform };
      break;
  }

  let targetArch: SpinTargetValue<TargetArch>;
  switch (process.arch) {
    case "x64":
      targetArch = { kind: "ok", value: "x86_64" };
      break;
    case "ia32":
      targetArch = { kind: "ok", value: "x86" };
      break;
    case "arm64":
      targetArch = { kind: "ok", value: "aarch64" };
      break;
    case "arm":
      targetArch = { kind: "ok", value: "arm" };
      break;
    case "riscv64":
      targetArch = { kind: "ok", value: "riscv64" };
      break;
    default:
      targetArch = { kind: "unsupported", raw: process.arch };
      break;
  }

  const hostEndian = endianness();
  const targetEndian: SpinTargetValue<TargetEndian> =
    hostEndian === "LE"
      ? { kind: "ok", value: "little" }
      : hostEndian === "BE"
        ? { kind: "ok", value: "big" }
        : { kind: "unsupported", raw: String(hostEndian) };

  return { targetOs, targetArch, targetEndian };
}

/**
 * 求解单源 `TargetConfig`：
 * - `targetPtrBytes` 直接承接既有单源指针宽度参数（`frontendRun` / `prepareCheckedCoreProgram` / `loadPackage`），
 *   仅在传入 `targetTriple` 且未显式指定 `--target-bits` 时由 triple 推导覆盖；
 * - `profile` 优先级：`--build-profile` > `--release` (`"release"`) > 入口默认 (`defaultProfile`, 如 `jenny test` 为 `"test"`) > `"debug"`；
 * - `gcPolicy` 严格委托 `resolveEffectiveGcPolicyCore`。
 */
export function resolveTargetConfig(
  targetPtrBytes: 4 | 8 = 8,
  overrides?: TargetConfigOverrides,
  rootBuild?: PkgBuildConfig,
  isManifestLess = false,
): TargetConfig {
  const host = detectHostTarget();
  const parsedTriple = overrides?.targetTriple !== undefined ? parseTargetTriple(overrides.targetTriple) : null;

  const targetOs: SpinTargetValue<TargetOs> =
    overrides?.targetOs !== undefined
      ? { kind: "ok", value: overrides.targetOs }
      : parsedTriple !== null
        ? parsedTriple.os
        : host.targetOs;

  const targetArch: SpinTargetValue<TargetArch> =
    overrides?.targetArch !== undefined
      ? { kind: "ok", value: overrides.targetArch }
      : parsedTriple !== null
        ? parsedTriple.arch
        : host.targetArch;

  const targetEndian: SpinTargetValue<TargetEndian> =
    overrides?.targetEndian !== undefined
      ? { kind: "ok", value: overrides.targetEndian }
      : parsedTriple !== null
        ? parsedTriple.endian
        : host.targetEndian;

  const effectivePtrBytes: 4 | 8 =
    overrides?.explicitPtrBytes === true
      ? targetPtrBytes
      : parsedTriple?.ptrBytes !== undefined
        ? parsedTriple.ptrBytes
        : targetPtrBytes;

  const profile: BuildProfile =
    overrides?.buildProfile ??
    (overrides?.release === true ? "release" : undefined) ??
    overrides?.defaultProfile ??
    "debug";

  const { effectivePolicy } = resolveEffectiveGcPolicyCore(rootBuild, isManifestLess, overrides);

  return {
    targetOs,
    targetArch,
    targetPointerWidth: effectivePtrBytes === 4 ? 32 : 64,
    targetPtrBytes: effectivePtrBytes,
    targetEndian,
    profile,
    gcPolicy: effectivePolicy,
  };
}
