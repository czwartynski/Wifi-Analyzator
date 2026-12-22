#define _WIN32_WINNT 0x0A00
#define NTDDI_VERSION 0x0A000000
#include <winsock2.h>
#include <windows.h>
#include <stdio.h>
#include <stddef.h>
#include <ws2ipdef.h>
#include <iphlpapi.h>
#include <netioapi.h>
#include <wlanapi.h>
#define O(t,f) printf(#t "." #f " %d\n",(int)offsetof(t,f));
int main(){printf("BSS %d\n",(int)sizeof(WLAN_BSS_ENTRY));O(WLAN_BSS_ENTRY,dot11Bssid)O(WLAN_BSS_ENTRY,dot11BssPhyType)O(WLAN_BSS_ENTRY,lRssi)O(WLAN_BSS_ENTRY,usBeaconPeriod)O(WLAN_BSS_ENTRY,usCapabilityInformation)O(WLAN_BSS_ENTRY,ulChCenterFrequency)O(WLAN_BSS_ENTRY,ulIeOffset)O(WLAN_BSS_ENTRY,ulIeSize)O(WLAN_BSS_LIST,wlanBssEntries)
printf("IFI %d\n",(int)sizeof(WLAN_INTERFACE_INFO));O(WLAN_INTERFACE_INFO,strInterfaceDescription)O(WLAN_INTERFACE_INFO,isState)O(WLAN_INTERFACE_INFO_LIST,InterfaceInfo)
printf("CONN %d\n",(int)sizeof(WLAN_CONNECTION_ATTRIBUTES));O(WLAN_CONNECTION_ATTRIBUTES,isState)O(WLAN_CONNECTION_ATTRIBUTES,wlanAssociationAttributes.dot11Bssid)O(WLAN_CONNECTION_ATTRIBUTES,wlanAssociationAttributes.wlanSignalQuality)O(WLAN_CONNECTION_ATTRIBUTES,wlanAssociationAttributes.ulRxRate)O(WLAN_CONNECTION_ATTRIBUTES,wlanAssociationAttributes.ulTxRate)
printf("ROW %d\n",(int)sizeof(MIB_IF_ROW2));O(MIB_IF_ROW2,InOctets)O(MIB_IF_ROW2,OutOctets)O(MIB_IF_ROW2,InErrors)O(MIB_IF_ROW2,PhysicalAddressLength)O(MIB_IF_ROW2,PhysicalAddress)O(MIB_IF_ROW2,InterfaceGuid)
printf("opcode %d\n",wlan_intf_opcode_current_connection);}
