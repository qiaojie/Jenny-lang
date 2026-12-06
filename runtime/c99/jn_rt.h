#ifndef JENNY_RT_H
#define JENNY_RT_H

/* ============================================================================
 * runtime/c99/jn_rt.h —— libjenny_rt v1 统一对外总头
 * ============================================================================ */

#include "rt_config.h"
#include "rt_core.h"

#if JENNY_RT_ENABLE_FRAME_STACK
#  include "rt_stack.h"
#endif

#if JENNY_RT_ENABLE_ARENA
#  include "rt_arena.h"
#endif

#if JENNY_RT_ENABLE_HANDLE
#  include "rt_handle.h"
#endif

#endif /* JENNY_RT_H */
