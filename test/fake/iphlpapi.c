#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <windows.h>
#include <ws2ipdef.h>
#include <iphlpapi.h>
__declspec(dllexport) DWORD WINAPI T_ConvertInterfaceGuidToLuid(const GUID*g,PNET_LUID l){if(g->Data1!=0xCAFE)return 87;l->Value=77;return 0;}
__declspec(dllexport) DWORD WINAPI T_GetIfEntry2(PMIB_IF_ROW2 r){if(r->InterfaceLuid.Value!=77)return 2;r->InOctets=5000000000ULL;r->OutOctets=123456;r->PhysicalAddressLength=6;memcpy(r->PhysicalAddress,"\xa4\x83\xe7\x01\x02\x03",6);return 0;}
