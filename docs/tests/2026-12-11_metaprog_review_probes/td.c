#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#define JN_ALIGN8 _Alignas(8)
typedef void (*fp)(void*);
typedef struct { JN_ALIGN8 uint64_t type_id; JN_ALIGN8 uint64_t size; JN_ALIGN8 uint64_t align; fp a,b,c,d,e,f; bool is_direct_gc; uint32_t pred_mask; } td;
_Static_assert(sizeof(void*)==4 ? sizeof(td)==56 : sizeof(td)==80, "size");
_Static_assert(sizeof(void*)==4 ? offsetof(td,pred_mask)==52 : offsetof(td,pred_mask)==76, "off");
_Static_assert(sizeof(void*)==4 ? offsetof(td,is_direct_gc)==48 : offsetof(td,is_direct_gc)==72, "off9");
int main(void){return 0;}
