/* Podstawiona wlanapi.dll: sprawdza kod Windows bez karty Wi-Fi (Wine). */
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <windows.h>
#include <wlanapi.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
static int fail(const char*n){char b[16];return GetEnvironmentVariableA(n,b,16)?atoi(b):0;}
#define EX __declspec(dllexport)
EX DWORD WINAPI WlanOpenHandle(DWORD v,PVOID r,PDWORD n,PHANDLE h){if(v!=2||r)return 87;*n=2;*h=(HANDLE)0x1234;return 0;}
EX DWORD WINAPI WlanEnumInterfaces(HANDLE h,PVOID r,PWLAN_INTERFACE_INFO_LIST*l){if(h!=(HANDLE)0x1234)return 6;
 *l=calloc(1,sizeof(**l));(*l)->dwNumberOfItems=1;(*l)->InterfaceInfo[0].InterfaceGuid.Data1=0xCAFE;
 wcscpy((*l)->InterfaceInfo[0].strInterfaceDescription,L"Karta \x0142");return 0;}
EX DWORD WINAPI WlanScan(HANDLE h,const GUID*g,const PDOT11_SSID s,const PWLAN_RAW_DATA d,PVOID r){if(fail("FAKE_OFF"))return 0x80342002;if(fail("FAKE_BUSY"))return 170;return g->Data1==0xCAFE&&!s&&!d?0:87;}
EX VOID WINAPI WlanFreeMemory(PVOID p){free(p);}
EX DWORD WINAPI WlanGetNetworkBssList(HANDLE h,const GUID*g,const PDOT11_SSID s,DOT11_BSS_TYPE t,BOOL sec,PVOID r,PWLAN_BSS_LIST*out){
 int f=fail("FAKE_BSS_ERROR");if(f)return f;if(g->Data1!=0xCAFE||t!=3)return 87;
 static const BYTE rsn[]={48,20,1,0,0,15,172,4,1,0,0,15,172,4,1,0,0,15,172,8,0,0};
 DWORD size=sizeof(WLAN_BSS_LIST)+sizeof(WLAN_BSS_ENTRY)+sizeof rsn;WLAN_BSS_LIST*l=calloc(1,size);
 l->dwTotalSize=size;l->dwNumberOfItems=2;
 for(int i=0;i<2;i++){WLAN_BSS_ENTRY*e=&l->wlanBssEntries[i];const char*n="Za\xc5\xbc\xc3\xb3\xc5\x82\xc4\x87";
  e->dot11Ssid.uSSIDLength=strlen(n);memcpy(e->dot11Ssid.ucSSID,n,strlen(n));
  BYTE m[6]={0x50,0xc7,0xbf,1,2,(BYTE)i};memcpy(e->dot11Bssid,m,6);
  e->lRssi=i?-71:-48;e->ulChCenterFrequency=i?5180000:2437000;e->usBeaconPeriod=100;e->usCapabilityInformation=i?0:0x10;
  if(i&&fail("FAKE_CLONE")){e->dot11Bssid[5]=0;e->ulChCenterFrequency=2437000;e->lRssi=-40;}
  if(!i){e->ulIeOffset=(BYTE*)&l->wlanBssEntries[2]-(BYTE*)e;e->ulIeSize=sizeof rsn;memcpy((BYTE*)e+e->ulIeOffset,rsn,sizeof rsn);}}
 *out=l;return 0;}
EX DWORD WINAPI WlanQueryInterface(HANDLE h,const GUID*g,WLAN_INTF_OPCODE op,PVOID r,PDWORD s,PVOID*d,PWLAN_OPCODE_VALUE_TYPE t){
 if(op!=7)return 87;WLAN_CONNECTION_ATTRIBUTES*c=calloc(1,sizeof*c);c->isState=1;
 c->wlanAssociationAttributes.dot11Ssid.uSSIDLength=3;memcpy(c->wlanAssociationAttributes.dot11Ssid.ucSSID,"Dom",3);
 BYTE m[6]={0x50,0xc7,0xbf,1,2,0};memcpy(c->wlanAssociationAttributes.dot11Bssid,m,6);
 c->wlanAssociationAttributes.wlanSignalQuality=81;c->wlanAssociationAttributes.ulRxRate=780000;c->wlanAssociationAttributes.ulTxRate=866000;*s=sizeof*c;*d=c;return 0;}
