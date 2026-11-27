---
title: 计算机网络：分层、地址、TCP、UDP 与性能
domain: theory
tags: [network, tcp, udp, ip, performance]
priority: high
---

# 计算机网络：分层、地址、TCP、UDP 与性能

> 覆盖范围：网络分层模型与协议封装、IPv4 地址与子网转发、TCP/UDP 与 Socket 编程、网络性能指标、P2P 与传输设计的稳定知识点。

## 一、网络体系结构与分层模型

### 1.1 计算机网络的定义与功能

计算机网络是将地理位置不同、具有独立功能的多台计算机及外部设备，通过通信线路与设备连接，在网络协议和软件的管理协调下实现资源共享与信息传递的系统。构成该系统的三个必要条件是多台独立主机、连接这些主机的通信链路与设备、以及各方共同遵循的协议；单台机器带多个终端不构成计算机网络。

| 功能 | 说明 |
|---|---|
| 数据通信 | 最基本的功能，覆盖文件传输、邮件、即时通信 |
| 资源共享 | 硬件（打印机、存储）、软件与数据资源均可共享 |
| 并行与分布式处理 | 一个任务拆分给多台机器同时计算，提升整体算力 |
| 可靠性 | 多台机器互为备份，单点故障不至于整体瘫痪 |
| 可扩充性 | 需要更强能力时向网络内增加机器，而不必更换整机 |

数据通信是基础，资源共享是目的。

### 1.2 资源子网与通信子网

从功能上把网络分为两部分：资源子网面向用户，由提供资源的主机、终端、软件与数据构成，负责处理与提供资源；通信子网面向传输，由路由器、交换机与通信线路构成，负责把数据从一端送到另一端而不关心内容。

```text
资源子网（上层）   提供资源的主机、终端、软件、数据
      ↑↓
通信子网（下层）   路由器、交换机、通信线路 —— 负责数据的传输与转发
```

该划分体现分层解耦：上层更换业务不影响下层传输，下层更换传输技术不影响上层应用。资源子网与通信子网是功能划分，与 OSI 的协议层次划分不属于同一维度。

### 1.3 拓扑结构与覆盖范围分类

| 拓扑 | 结构 | 优点 | 缺点 |
|---|---|---|---|
| 总线型 | 所有节点挂在一条公共总线上 | 结构简单、布线省 | 总线断开影响全网、冲突多 |
| 星状 | 所有节点连到中心节点 | 管理方便、单点故障易隔离 | 中心节点是瓶颈与单点故障点 |
| 环状 | 节点首尾相连成环 | 传输时延确定 | 单点故障易影响全环 |
| 树状 | 星状的层叠扩展 | 易于分级管理与扩展 | 根节点故障影响大 |
| 网状 | 节点间多路径互联 | 冗余路径多、可靠性最高 | 布线成本最高、结构最复杂 |
| 混合型 | 多种拓扑组合 | 兼顾成本与性能 | 设计与维护复杂 |

现实网络基本为混合型：局域网常用以交换机为中心的星状结构，骨干网使用网状结构。星状拓扑的中心节点构成单点故障，网状拓扑因冗余路径最多而可靠性最高。

按覆盖范围从小到大分为：

| 类型 | 全称 | 覆盖范围 | 典型例子 |
|---|---|---|---|
| PAN | 个人域网 | 几米 | 蓝牙耳机、手机与手表互联 |
| LAN | 局域网 | 一栋楼或一个园区 | 家庭 Wi-Fi、公司内网、机房 |
| MAN | 城域网 | 一个城市 | 城市宽带骨干、有线电视网 |
| WAN | 广域网 | 跨城市、国家或全球 | 互联网本身 |

### 1.4 OSI 七层模型与 TCP/IP 四层模型

分层让每一层只解决一类问题、只依赖下一层提供的服务。OSI 是七层理论模型，TCP/IP 是四层实用模型，教学中也常用把物理层单独列出的五层模型。

OSI 的上三层（应用层、表示层、会话层）在 TCP/IP 中合并为一个应用层；OSI 的数据链路层与物理层在 TCP/IP 中合并为网络接口层。五层教学模型把物理层单列，并保留数据链路层。

| 层（五层口径） | 职责 | 典型协议/技术 | 数据单位与标识 |
|---|---|---|---|
| 应用层 | 面向具体业务的应用数据交换 | HTTP、DNS、SSH、Telnet、SMTP、FTP | 应用消息，HTTP 路径与应用协议字段 |
| 传输层 | 进程到进程的端到端传输 | TCP、UDP | TCP 段 / UDP 数据报，端口号 |
| 网络层 | 主机到主机的寻址与跨网络路由 | IPv4、IPv6、ICMP | IP 包，IP 地址 |
| 数据链路层 | 相邻节点间的帧传输 | Ethernet、Wi-Fi、ARP（IPv4） | 帧，MAC 地址 |
| 物理层 | 比特流在介质上的传输 | 网线、光纤、无线电 | 比特与线路编码 |

ICMP 属于网络层的控制与诊断协议，封装在 IP 包中传输，不使用 TCP/UDP 端口号。TLS 通常在应用协议与传输层之间提供安全保护，不宜机械地归入某一教学层；QUIC 把传输与 TLS 1.3 相关安全机制集成在一起。HTTP/1.1 与 HTTP/2 基于 TCP，HTTP/3 基于 UDP 之上的 QUIC，因此并非所有 HTTP 都直接走 TCP（[RFC 9000](https://www.rfc-editor.org/rfc/rfc9000.html)）。MCP 常基于其他传输机制，不属于某个固定层次。

分层的价值在于各层可独立演进（更换 Wi-Fi 不影响 HTTP）、便于分工实现、便于按层定位故障。网络层负责主机到主机（IP），传输层负责进程到进程（端口）；二层交换机按 MAC 在同一二层网络内转发帧，三层路由器按目的 IP 在不同 IP 网络间转发包。Internet 指全球最大的那个特定互联网络，internet 泛指由多个网络互联而成的网络。

### 1.5 协议的定义与自定义应用层协议

网络协议是通信双方共同遵守的数据格式、交互过程和行为规则。协议不是某个程序，操作系统、协议栈、库与服务器软件实现协议。HTTP 定义请求方法、消息格式、状态码与头部，`/user/1001` 是应用自行设计的 API 路径。

```http
GET /user/1001 HTTP/1.1
Host: localhost:8080
Accept: application/json
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"id":1001,"name":"Roger"}
```

即使通过 Java Socket 传输普通字符串，只要通信双方约定了消息格式、字段含义与处理规则，也构成一个简易应用层协议：

```text
LOGIN|Roger
CHAT|Hello
LOGOUT|Roger
```

正式设计还需解决消息边界、字符编码、最大消息长度、超时、连接复用、异常与错误响应。协议说明应写明编码（如 UTF-8）、最大消息大小、超时、连接复用和错误响应；使用长度前缀时先校验长度再分配缓冲区。

### 1.6 封装：段、包、帧、比特

```text
应用数据 → 加 TCP 头 = 段（关心端口）→ 加 IP 头 = 包（关心 IP）
        → 加链路层头/尾 = 帧（关心 MAC）→ 编码成比特发出
```

应用写入的一次大数据流不对应一个 TCP 段，更不对应一个以太网帧；TCP 是字节流，分段与帧封装由协议栈和硬件共同处理。

### 1.7 网卡与协议栈的数据收发路径

发送方向为 `应用 → Socket API → 操作系统 TCP/UDP → IP（路由选择）→ 数据链路层（下一跳 MAC）→ 网卡驱动 → TX Ring / 描述符、DMA → 网卡 MAC/PHY → 电/光/无线电信号 → 交换机与路由器`。接收方向为 `物理信号 → PHY / 网卡 → 接收缓冲 / DMA → 驱动与内核协议栈 → Ethernet → IP → TCP/UDP → 对应 Socket 接收缓冲 → 应用 read()/recv()`。

| 名词 | 用途 |
|---|---|
| 网卡驱动 | 操作系统管理特定网卡硬件的软件 |
| MAC 控制逻辑 | 处理链路层帧收发等任务 |
| PHY | 将数字数据与物理信号相互转换（实现可能是独立芯片） |
| DMA | 让设备在适当的系统配置下直接访问内存，减少 CPU 搬运数据的负担 |
| TX Ring | 用于发送数据的队列/描述符环 |
| RX Ring | 用于接收数据的队列/描述符环 |
| Interrupt / NAPI | 网卡通知内核、内核批量收包的机制（NAPI 为 Linux 常见实现） |

Socket 是程序使用网络协议栈的接口，不是网卡硬件。网卡不理解 Java `ServerSocket` 的语义，端口到 Socket 的分发由操作系统协议栈按 IP、协议、端口与连接状态完成。CPU 不一定每收到一个包就立即响应一次硬中断，高流量时 Linux 常用 NAPI 等机制降低中断负担并批量处理。

## 二、IP 地址、子网与转发

### 2.1 IPv4 地址结构与点分十进制

IPv4 地址长度固定为 32 bit，即 4 × 8 bit，通常写成四段十进制，每段取值 0–255。

```text
192      168      1        10
11000000 10101000 00000001 00001010
```

四段只是显示格式，每段固定 8 位；网络部分与主机部分是逻辑划分，边界由子网掩码或前缀长度决定，不一定与小数点对齐。

本机回环地址为 `127.0.0.1`，主机名 `localhost` 通常解析到回环地址，本地联调常使用字符串 `"127.0.0.1"`。

```java
"127.0.0.1"
```

### 2.2 子网掩码、前缀与按位与

`192.168.1.10/24` 中 `/24` 表示前 24 位属于网络部分，剩余 8 位属于主机部分，相应掩码是 `255.255.255.0`。

```text
IP:    11000000.10101000.00000001.00001010
Mask:  11111111.11111111.11111111.00000000
AND:   11000000.10101000.00000001.00000000
       → 192.168.1.0
```

网络地址为 `IP & Mask`。按位与规则是两位都为 1 时结果才为 1。对每个比特，`x & 1 = x` 保留网络位，`x & 0 = 0` 清零主机位，因此 `IP & Mask` 等价于截取网络前缀、再将剩余主机位补零。两种方法在合法连续子网掩码下等价，按位与的形式统一，不必针对 `/24`、`/26` 分别编写截取逻辑。

前三段相同不等于同一网段：`192.168.1.130/26` 的掩码为 `255.255.255.192`，网络地址是 `192.168.1.128`。

### 2.3 同子网判断与 /31、/32 例外

在同一子网划分规则下，两个地址分别与相应网络掩码运算后得到同一网络地址，则属于相同的逻辑 IP 子网。

```text
192.168.1.10 & 255.255.255.0 = 192.168.1.0
192.168.1.20 & 255.255.255.0 = 192.168.1.0
```

以 `192.168.10.34/27` 练习子网划分：每个网段含 32 个地址，`.34` 落在 `.32` 到 `.63` 这一块；按常见以太网子网口径，`.32` 是网络地址，`.63` 是广播地址，可用主机地址为 `.33` 到 `.62`。同理，`192.168.10.63/27` 是该块的广播地址，`192.168.10.64/27` 是下一块的网络地址。判断两个 IP 是否同网段要按实际掩码比较，前三段相同不能作为结论；地址保持不变、只改变掩码，同一对地址可能被判为不同网段。

「一个子网地址数减二」（`2^(主机位数) − 2`）只适用于常见带网络地址和广播地址的 IPv4 子网计算，不能机械套到 `/31` 点对点链路和 `/32` 主机路由（[RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html)）。计算网络地址可先用地址与掩码做按位与，再根据链路设计解释剩余位。仅有 IP 地址、没有前缀信息，无法确定子网归属。

### 2.4 特殊地址与私有地址

对 `192.168.1.0/24`：

| 地址 | 含义 |
|---|---|
| `192.168.1.0` | 网络地址 |
| `192.168.1.1` | 可用主机地址，常用作默认网关 |
| `192.168.1.255` | 该子网定向广播地址 |
| `192.168.1.1` ～ `192.168.1.254` | 常规可用主机地址，共 254 个 |

常见 IPv4 专用地址：

| 网段 | 用途 | 依据 |
|---|---|---|
| `10.0.0.0/8` | 私有地址 | [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918.html) |
| `172.16.0.0/12` | 私有地址 | RFC 1918 |
| `192.168.0.0/16` | 私有地址 | RFC 1918 |
| `127.0.0.0/8` | 环回地址，常见 `127.0.0.1` | — |
| `169.254.0.0/16` | 链路本地地址 | — |

私有 IPv4 是不在全球 Internet 中直接路由的保留地址；公网 IP 是全球可路由地址，仍可能受防火墙限制。

### 2.5 十进制整数与 IPv4 互转

以整数 `1707762444` 为例：

```text
十进制：1707762444
十六进制：0x65CA630C
按字节分组：65 | CA | 63 | 0C
转十进制：101 | 202 | 99 | 12
IPv4：101.202.99.12
```

这是按高位字节在前（网络字节序）解读整数。若从内存按不同字节序提取字节，顺序可能不同。

### 2.6 IP 与 MAC 的分工、ARP 与逐跳转发

电脑访问 `8.8.8.8`，第一跳发给默认网关 `192.168.1.1`：

```text
电脑 IP：192.168.1.10
默认网关 IP：192.168.1.1
目标服务器 IP：8.8.8.8

IP 包：源 192.168.1.10 → 目的 8.8.8.8（指向最终目的地）
以太网帧：源 MAC = 电脑 MAC → 目的 MAC = 默认网关 MAC（指向当前链路要交付的设备）
```

IP 目的地址指向最终目的地，以太网目的 MAC 指向当前链路要交付的接口，可能是目标主机，也可能是网关；二者要分开写。应用发送数据时保留目的 IP 用于跨网段转发，而当前帧的目的 MAC 是此跳要交付的接口。

路由器接收后基于 IP 目的地址转发，并在下一跳使用相应链路层封装；正常路由过程中源/目的 IP 通常保持不变，NAT 会改写 IP/端口，某些隧道也会增加新的头部，因此「IP 从不变化」不成立。NAT 改变报文的地址或端口映射，路由选择下一跳，二者可以出现在同一设备上。

系统根据目标 IP 与路由表判断下一跳可在本地链路直接到达时，利用 IPv4 ARP 找到下一跳 MAC 再发送以太网帧；目标在其他网络时查询下一跳/网关 MAC 并把 IP 包交给网关。

```text
同一可直达子网：查询对方 MAC → 本地发送帧
目标在其他网络：查询下一跳/网关 MAC → 把 IP 包交给网关
```

该判断由地址、子网掩码与路由表共同决定，不是「IP 前几位看着一样」。IPv6 使用 Neighbor Discovery（NDP），而不是 IPv4 ARP。

### 2.7 帧结构、MTU 与交换机/路由器

以典型以太网帧为例：

```text
┌──────────────┬──────────┬────────────┬──────────────┬────────┐
│ 目标 MAC(6B)│源 MAC(6B)│Type(2B)    │ Payload      │ FCS(4B)│
└──────────────┴──────────┴────────────┴──────────────┴────────┘
```

- 目标 MAC：本链路/广播域内的接收目的地。
- 源 MAC：发送方的链路层地址。
- Type：表明载荷类型，例如 IPv4、IPv6、ARP。
- Payload：通常是 IP 包等上层数据。
- FCS：通过 CRC 等机制检测帧传输错误。

该示意省略了 VLAN 标签等可选字段及物理层前导码。帧有明确边界，不同链路技术界定帧边界的机制不完全一样。普通以太网常见 IP MTU 为 1500 字节（不含以太网头和 FCS），具体大小可能因 VLAN、巨型帧、隧道等变化。

| 设备 | 常见职责 | 关注的信息 |
|---|---|---|
| 二层交换机 | 在同一二层网络中转发帧 | 目标 MAC 与 MAC 地址表 |
| 路由器 | 在不同 IP 网络之间转发 IP 包 | 目的 IP 与路由表 |

### 2.8 局域网、公网入口与 NAT

| 概念 | 含义 | 举例 |
|---|---|---|
| LAN（局域网） | 局部范围内互联的网络 | 宿舍/家庭网络 |
| Internet（互联网） | 连接大量不同网络的全球网络 | 访问 GitHub、Bilibili |
| 私有 IPv4 | 不在全球 Internet 中直接路由的保留地址 | `192.168.1.10`、`10.0.0.5` |
| 公网 IP | 全球可路由的地址（仍可能受防火墙限制） | 运营商分配的公网 IPv4 / 全球单播 IPv6 |

```text
你的电脑 → Wi-Fi / 家庭网关 → 运营商 → 多级路由器 → 目标服务器
```

操作系统先查询路由表选出接口和下一跳，数据包在各路由器上逐跳转发。家庭 IPv4 网络常通过 NAT 将内网私有地址及端口映射到公网出口地址及端口，运营商还可能再做一层 CGNAT。

「能上网」不等于「电脑有独立公网 IPv4」。上网本身不需要专门申请独立公网 IPv4；从外网主动连回家里服务器需要外部可达入口，传统方法是公网 IPv4 加端口转发；运营商可能提供动态公网 IPv4，也可能使用 CGNAT，固定公网 IPv4 往往更难获取；IPv6 可能提供全球可路由地址，但防火墙仍会限制外部入站访问；跨网 P2P 通常由 WebRTC 尝试 NAT 穿透，失败时使用 TURN 中继，不要求双方都申请公网 IP。

### 2.9 绑定地址与可达性

| 绑定写法 | 含义 |
|---|---|
| `127.0.0.1:8888` | 仅本机 IPv4 回环访问 |
| `192.168.1.100:8888` | 绑定对应本地局域网地址（前提是本机确有该地址） |
| `0.0.0.0:8888` | IPv4 通配地址，匹配本机所有 IPv4 接口 |
| `new ServerSocket(8888)` | 使用本地通配地址，IPv4/IPv6 细节依环境而定 |

```java
// 只监听 IPv4 本机回环地址
server.bind(new InetSocketAddress("127.0.0.1", 8888));
```

绑定 `0.0.0.0` 是 IPv4 监听地址的选择。能否从其他主机访问还要检查端口、主机防火墙、接口地址、路由和上游策略；应用只绑定回环时，外部客户端即使能 ping 到主机，也不能直接连上该监听。服务器绑定 `0.0.0.0` 只是监听全部本地接口，不等于公网可达。

以 `server.address: 0.0.0.0` 与 `port: 8080` 监听时，LAN 内客户端可用 `http://192.168.1.10:8080` 或 `ws://192.168.1.10:8080/ws` 访问。`127.0.0.1` 仅代表访问者自己的电脑，服务器仅绑定回环时其他 LAN 设备无法通过其 LAN IP 访问。「连同一个 Wi-Fi」不保证设备互通：访客网络、校园网客户端隔离（AP Isolation）、不同 VLAN 和防火墙都可能拦截连接。用一个回环实验可以验证应用协议，但不能证明公网入口、NAT 映射或对端权限正确。

## 三、TCP 与 UDP

### 3.1 传输层三要素：IP、端口、协议

| 要素 | 作用 | 类比 |
|---|---|---|
| IP 地址 | 标识哪一台主机/网络接口 | 哪栋楼 |
| 端口号 | 标识这台机器上的哪个网络服务端点 | 哪个房间 |
| 协议 | 规定按什么规则传数据 | 说什么语言 |

回环地址 `127.0.0.1`（或 `localhost`）永远指本机，是本地测试首选。常见端口：HTTP `80`、HTTPS `443`、MySQL `3306`；测试常用 `8080`、`8888`、`9999`、`12345`。端口取值 0～65535，其中 0 保留给系统分配临时端口。

### 3.2 TCP 与 UDP 对比

| 维度 | TCP | UDP |
|---|---|---|
| 是否建立连接 | 面向连接（先握手） | 无连接（拿起就发） |
| 数据形式 | 有序字节流，不保留消息边界 | 数据报，保留数据报边界 |
| 可靠性 | 提供确认、重传、有序、可靠传输机制 | 默认不保证到达、顺序及去重 |
| 流量与拥塞控制 | 具备流量控制与拥塞控制 | 不具备 |
| 开销 | 相对较大 | 相对较小 |
| Java 核心 API | `Socket` / `ServerSocket` | `DatagramSocket` / `DatagramPacket` |
| 典型场景 | 网页、文件传输、数据库、传统聊天室 | DNS、实时音视频、部分游戏 |

选择依据是要准确则用 TCP，要快且能容忍丢包则用 UDP。TCP 的「可靠」不代表连接永远不会断，也不代表业务消息已被对方成功处理；UDP 不等于「一定更快」，也不等于 UDP 天生造成丢包，丢包主要取决于网络环境。

### 3.3 TCP 三次握手、四次挥手与 TIME_WAIT

TCP 提供可靠、有序的字节流，涉及序列号、确认、重传、流量控制及拥塞控制。建立连接的三次握手：

```text
客户端                      服务端
  │ -------- SYN --------> │   客户端发送 SYN，携带客户端初始序列号 ISN(c)
  │ <----- SYN+ACK ------- │   服务端回 SYN+ACK，确认号 = ISN(c)+1，携带 ISN(s)
  │ -------- ACK --------> │   客户端回 ACK，确认号 = ISN(s)+1
```

三次握手只建立连接状态，不提供身份认证与加密；TCP 连通不等于服务器可信，也不意味着数据已加密。HTTP/3 基于 QUIC/UDP，不执行 TCP 三次握手；复用已有连接时也无需每次重新握手。终止连接的四次挥手：

```text
主动关闭方                 被动关闭方
  │ -------- FIN --------> │   主动方不再发送数据
  │ <------- ACK --------- │   被动方确认，进入 CLOSE_WAIT
  │ <------- FIN --------- │   被动方数据发完后也发 FIN
  │ -------- ACK --------> │   主动方确认，进入 TIME_WAIT
```

四次挥手中被动方的 ACK 与 FIN 通常分两次发送，因此形成四步。主动关闭方在发出最后一个 ACK 后进入 TIME_WAIT，持续时间通常为 2MSL（Maximum Segment Lifetime 的两倍）。TIME_WAIT 有两个作用：最后一个 ACK 丢失时允许被动方重传 FIN 并再次确认，保证连接可靠终止；让本次连接残留的迟到报文在网络中消散，避免被后续复用同一四元组的新连接错误接收。TIME_WAIT 出现在主动关闭方一侧，服务端在大量短连接主动关闭时会积累该状态（[RFC 793](https://www.rfc-editor.org/rfc/rfc793.html)、[RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html)）。

### 3.4 TCP 可靠字节流与全双工

连接建立后两端可同时收发，没有固定「谁只能发」的角色，TCP 通信是全双工的：

```text
客户端 ── "Hello Server" ──> 服务器
客户端 <── "收到：..." ─── 服务器
```

每个 TCP `Socket` 都有输入与输出两个方向，双方都能读、也都能写。

### 3.5 消息边界：粘包与拆包

TCP 只保证按序提供字节流，不保留应用消息边界，一次 `write()` 不对应一次 `read()`。发送 `"hello"` 与 `"world"` 两次，对方可能一次读到 `"helloworld"`（粘包），也可能分三次读到 `"hel"` / `"lowo"` / `"rld"`（拆包）。应用必须自定义 framing：

| 方式 | 做法 | 适用 |
|---|---|---|
| 分隔符协议 | 一条消息以 `\n` 结束，配 `readLine()` | 文本协议，聊天室入门 |
| 长度前缀协议 | 先传长度字段，再读指定字节 | 二进制/正式协议 |
| 固定长度协议 | 每条消息长度固定 | 适用面窄 |

聊天室文本行协议示例：

```text
LOGIN alice\n
CHAT 你好\n
ONLINE\n
```

消息本身含换行时需要转义、编码或者改用长度前缀。长度前缀必须约定长度字段大小、字节序、编码方式，并限制最大消息长度。

### 3.6 长度前缀协议与读取实现

二进制协议常在消息前写固定长度的头。接收端先累计头，再按头中长度读取正文；一次 `read` 的长度不能用作消息结束条件。下面是阻塞 socket 的最小例子，四字节头用大端无符号整数，完全没有下一个头时返回 `None`，头或正文只收到一部分即 EOF 时抛错，长度 0 仍是合法空消息，最大值由协议约定并在读到头后先检查再读正文：

```python
def read_exact(sock, size, *, allow_end=False):
    data = bytearray()
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            if allow_end and not data:
                return None
            raise EOFError("incomplete frame")
        data.extend(chunk)
    return bytes(data)


def read_frame(sock, max_size=64 * 1024):
    header = read_exact(sock, 4, allow_end=True)
    if header is None:
        return None
    size = int.from_bytes(header, "big")
    if size > max_size:
        raise ValueError("frame too large")
    return read_exact(sock, size)
```

超长或格式损坏后是否关闭连接由协议定义，这个示例只报告错误。写操作也可能只写出一部分，剩余数据要保留到下一次可写；阻塞读取要设置合理超时，以免对端一直不补全消息。

在本机 IPv4 回环 TCP 连接上的一组对照实验可以验证上述实现：

| 实验 | 可预期结果 |
|---|---|
| 发两条紧挨着的消息，读取两次 | 得到两个独立正文 |
| 读取端限制为每次最多接收一字节 | 头与正文被分割后仍能按目标长度恢复 |
| 只发半个头即 EOF | 报 `incomplete frame` |
| 只发半个正文即 EOF | 报 `incomplete frame` |
| 发长度 0 的空正文 | 返回合法空消息 |
| 声明长度超过 `max_size` | 报 `frame too large`，不分配超大缓冲区 |
| 相邻帧连续到达 | 逐帧解析，互不粘连 |

行协议的一个变体是 `readLine()`：它等待行结束符、流结束或异常；写文本但不写换行且连接仍开启时读端继续等待，关闭输出方向时读端可在流结束时得到最后一行并随后得到 EOF，配置读取超时会抛出异常，客户端迟些补发换行同样会解除等待。两端都先读再写时才构成协议层互相等待。使用 Selector 时，就绪表示可以尝试读写，并不保证一条应用消息已完整到达。

### 3.7 TCP 四元组与端口绑定判定

一个 TCP 连接由四元组唯一区分：源 IP、源端口、目标 IP、目标端口。

```text
客户端：192.168.1.10:52341  <==== TCP ====>  服务端：192.168.1.100:8888
             本地临时端口（OS 自动分配）          服务端固定监听端口
```

三个推论：

1. 服务端 8888 可以同时服务多个客户端连接，每条连接四元组不同，不需要给每个客户端开新端口。
2. 客户端也必须有自己的本地端口，由 OS 自动选临时端口；响应沿已建立的连接返回，应用层不必再指定。
3. 同一本地 IP、同一传输协议、同一端口上不可同时独占建立普通监听套接字，重复启动服务端会抛 `BindException: Address already in use`；TCP 8888 和 UDP 8888 属于不同协议空间，互不冲突。

不同本地 IP 绑定同一端口，或特定的端口复用机制（如 `SO_REUSEPORT`），可能允许多个套接字并存，具体取决于操作系统和绑定设置。一个服务端监听 `8888` 同时服务多个客户端连接不属于重复监听。

Windows 查谁占了端口：

```powershell
netstat -ano | findstr :8888
tasklist /FI "PID eq 1234"   # 换成实际 PID
```

### 3.8 UDP 数据报模型

UDP 不建连接，数据自己打包成 `DatagramPacket`，包里带目标地址；UDP 没有 `listen`/`accept`，只有 `bind → recvfrom/sendto`。

发送端：

```java
DatagramSocket socket = new DatagramSocket();
byte[] data = "hello".getBytes();
DatagramPacket packet = new DatagramPacket(
        data, data.length,
        InetAddress.getByName("127.0.0.1"), 9999);  // 目标地址写在包里
socket.send(packet);
```

接收端：

```java
DatagramSocket socket = new DatagramSocket(9999);   // 绑定端口收包
byte[] buf = new byte[1024];
DatagramPacket packet = new DatagramPacket(buf, buf.length);
socket.receive(packet);                              // 阻塞等包
```

UDP 数据报保留报文边界，一次 `receive` 对应一个数据报；超过缓冲区的数据会被截断，具体行为依实现而定。

## 四、Socket 编程与 IO 模型

### 4.1 ServerSocket 与 Socket 的职责

| 类型/方法 | 作用 |
|---|---|
| `ServerSocket` | 在指定端口监听并接受 TCP 连接 |
| `server.accept()` | 等待/取得一条新建立的 TCP 连接，返回 `Socket` |
| `Socket` | 表示 TCP 通信的一端，可获取输入输出流 |
| `socket.getInputStream()` | 读取对端发来的字节 |
| `socket.getOutputStream()` | 向对端发送字节 |
| `socket.close()` | 关闭这条通信 Socket |
| `server.close()` | 停止这个监听 Socket 接受新连接 |

`ServerSocket` 用来监听/接受连接，`Socket` 用来收发数据；`accept()` 返回的是与该客户端通信的连接 `Socket`，而不是 `ServerSocket`。客户端是主动连接方，不需要监听新连接，因此客户端没有 `ServerSocket`。TCP 客户端/服务端模型：

```text
服务端                              客户端
ServerSocket serverSocket =        Socket socket =
    new ServerSocket(9999);            new Socket("127.0.0.1", 9999);
        ↓                                  ↓
socket = serverSocket.accept();    ← 客户端 connect
（阻塞，直到有连接进来）                ↓
        ↓                           socket.getOutputStream() 写数据
socket.getInputStream() 读数据
```

### 4.2 底层四步：socket、bind、listen、accept

Java 的 `new ServerSocket(9999)` 封装了底层一套流程：

```text
socket()   创建一个套接字（通信端点）
   ↓
bind()     绑定本地 IP + 端口 ——「我占用哪个地址」
   ↓
listen()   变成监听 socket，告诉 OS「有客户端连这个端口就交给我」
   ↓
accept()   取出（阻塞等待）一个具体客户端连接
   ↓
read/write 在这条已建立的连接上收发数据
```

这里的 `socket()` 是操作系统的 Socket API，不是 Java 的 `new Socket()`。只 `bind` 不 `listen` 收不到 TCP 数据：TCP 数据不是直接扔到端口，而是先建立连接、再通过连接传数据。服务端因此有两类 socket：监听 socket（ServerSocket）负责等新连接，已连接 socket（accept 返回）负责和某个客户端 read/write。

Java 层面已封装底层创建、绑定和监听，也可以拆开写 `new ServerSocket()` 后调用 `server.bind(new InetSocketAddress(8888))`，再 `server.accept()`。

`bind()` 的作用是向操作系统指定这个监听套接字使用本机的某个 IP 地址和端口。Java `ServerSocket` API 不提供独立的 `listen()` 调用，没有必要再调用一个 `listen()` Java 方法。

### 4.3 绑定地址的选择

IP 只在指定监听哪些本地网络接口时才需要重点考虑（见 2.9 的绑定写法表）。`0.0.0.0` 是 IPv4 通配地址，`127.0.0.1` 只监听本机回环，绑定某个局域网地址则只在该接口上接收连接。

### 4.4 accept 与监听 socket 的生命周期

`accept()` 返回一个用于通信的 `Socket`，并不自动关闭 `ServerSocket`；接收到一个连接后监听 socket 保持监听。

只写一次 `accept()`，程序不会自动再次调用它，服务器主循环需要反复 `accept()`：

```java
try (ServerSocket server = new ServerSocket(8888)) {
    while (true) {
        Socket client = server.accept();
        // 应交由线程池等机制处理；这里仅展示持续 accept 的思路
        handleClient(client);
    }
}
```

若 `handleClient(client)` 在当前线程中阻塞执行，服务端无法及时回到 `accept()`；并发处理才能更好地同时服务多个连接。`handleClient` 是示意方法，并非 Java 标准 API。关闭 `ServerSocket` 不会自动关闭已经由 `accept()` 返回的连接 Socket。

### 4.5 客户端无需显式 bind

```java
Socket socket = new Socket("192.168.1.100", 8888);
```

`connect` 的目标是服务器地址和端口。客户端仍会使用自己的本地地址和端口，通常由系统隐式选择；只有要指定本地 IP 或端口时才显式 `socket.bind(...)`。隐式选择本地端口不代表实现中一定显式调用了一次底层 `bind()` 系统调用。服务器响应沿已建立的 TCP 连接返回，不需要应用层再指定一次客户端端口。

### 4.6 Java IO 装饰器与字符编码

`Socket` 是 Java 对 TCP 连接的封装，它只暴露两条流：

```java
InputStream in  = socket.getInputStream();    // 从网络读
OutputStream out = socket.getOutputStream();  // 往网络写
```

网络编程没有新的 IO 语法，装饰器套娃在这里原样适用，只是流的两端从文件换成网络连接。处理文本时指定字符集：

```java
BufferedReader reader = new BufferedReader(
        new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));

PrintWriter writer = new PrintWriter(
        new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8),
        true);
```

`InputStreamReader` / `OutputStreamWriter` 的编解码规则是「字节流 + 字符集 = 字符流」，两端字符集不一致时中文立刻变乱码，收发两端应统一 `StandardCharsets.UTF_8`。`PrintWriter` 的 `autoFlush=true` 只对 `println` / `printf` / `format` 生效，不是对所有 `write` 都自动刷新；`println()` 自动带 `\n`，与 `readLine()` 配套。`new PrintWriter(out)` 忘写第二个参数 `true` 时数据可能憋在缓冲区。`Scanner` 的 `hasNextLine()` 也可能阻塞等待数据。

### 4.7 最小可运行示例：TCP 请求与应答

服务端 `Server.java`：

```java
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

public class Server {
    public static void main(String[] args) throws IOException {
        try (ServerSocket server = new ServerSocket(8080)) {
            System.out.println("服务器监听 8080...");
            try (Socket client = server.accept();
                 BufferedReader reader = new BufferedReader(
                     new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                 PrintWriter writer = new PrintWriter(
                     new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8), true)) {

                String message = reader.readLine(); // 等待一行消息
                System.out.println("客户端：" + message);
                writer.println("收到：" + message); // 返回一行消息
            }
        }
    }
}
```

客户端 `Client.java`：

```java
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

public class Client {
    public static void main(String[] args) throws IOException {
        try (Socket socket = new Socket("127.0.0.1", 8080);
             BufferedReader reader = new BufferedReader(
                 new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
             PrintWriter writer = new PrintWriter(
                 new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true)) {

            writer.println("Hello Server");
            System.out.println("服务器：" + reader.readLine());
        }
    }
}
```

运行效果：服务器打印 `客户端：Hello Server`，客户端打印 `服务器：收到：Hello Server`；运行顺序是先启动 Server 再启动 Client。本例服务端只接受一个客户端、处理一条消息，用于认识 API。`try-with-resources` 自动关闭连接和流，`System.out.println` 打印到本地控制台而非网络发送。

单连接阻塞式服务器也可用 `Scanner.hasNextLine()` 逐行读取，`hasNextLine()` 在数据未到达时同样会阻塞；循环条件常写成短路与 `!done && scanner.hasNextLine()`，字符串内容比较使用 `equals` 而非 `==`。

### 4.8 阻塞点与多客户端并发模型

两处典型阻塞是 `accept()`（等连接）和 `read()` / `readLine()` / `hasNextLine()`（等足够数据或 EOF）。单线程服务器处理客户端 A 时，客户端 B 只能干等。`accept()` 在没有新连接时可能一直等，读取调用在没有足够数据或 EOF 时可能等待。

```text
客户端 A
↓
服务器处理 A 很久

客户端 B
↓
只能继续等待
```

一连接一线程模型：

```java
while (true) {
    Socket socket = serverSocket.accept();     // 每来一个连接
    new Thread(() -> handle(socket)).start();  // 开一个线程去处理
}
```

无限 `new Thread()` 不可取（创建开销 + 资源耗尽），实际开发用线程池：

```java
ExecutorService pool = Executors.newFixedThreadPool(10);

while (true) {
    Socket socket = serverSocket.accept();
    pool.submit(() -> handle(socket));         // 连接处理作为任务交给线程池
}
```

固定大小的线程池仍有局限：任务阻塞在 `read()` 上时排队，队列可能积压，长连接阻塞会让其他连接任务等待；生产系统还需考虑限流、超时与拒绝策略。简易聊天室在 `while (true) accept + 线程池` 之上的模型：持续 `accept()` 接收连接，每个客户端一个独立读取任务，用并发集合维护在线连接以保证线程安全，收到消息后广播给其他客户端，断开时清理资源与在线状态，并处理写入失败、慢客户端、消息长度上限与读超时。

### 4.9 BIO 与 NIO

| 维度 | BIO（阻塞 IO） | NIO |
|---|---|---|
| 表现 | `accept()` / `read()` 没有数据就阻塞当前线程 | 非阻塞 + Selector 多路复用 |
| 组件 | `ServerSocket` / `Socket` | `Channel`（传输通道）、`Buffer`（缓冲区）、`Selector`（一个线程关注多个连接的就绪事件） |
| 模型 | 一连接一阻塞线程 | 少量线程管大量连接 |

`Channel` 用于数据传输，`Buffer` 是读写数据的缓冲区，`Selector` 配合非阻塞通道在一个线程中关注多个连接的就绪事件。NIO 能减少「每个连接固定占用一个阻塞线程」的限制，同时带来事件循环、缓冲区管理等复杂度。BIO 不等于只能单客户端，配多线程照样多客户端；NIO 不等于一定单线程，它提供的是更灵活的 IO 模型。

Netty 建立在 Java NIO 等机制之上，封装了事件循环、编解码、粘包拆包处理等，用于 IM、RPC、游戏服务端等场景。

### 4.10 非阻塞 SocketChannel 的 0 与 -1

对于非阻塞 `SocketChannel`，`read()` 返回 0 表示本次没读到字节，返回 -1 才表示 EOF；二者含义不同。就绪表示可以尝试读写，并不保证一条应用消息已完整到达。写操作也可能只写出一部分，剩余数据要保留到下一次可写（[SocketChannel Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/nio/channels/SocketChannel.html)）。

## 五、网络性能指标

### 5.1 四个核心指标

| 指标 | 英文 | 核心含义 | 常见单位 |
|---|---|---|---|
| 往返时延 | RTT（Round-Trip Time） | 一次往返耗时 | ms |
| 丢包率 | Packet Loss Rate | 未成功到达的包所占比例 | % |
| 带宽 | Bandwidth | 单位时间的链路传输容量 | Mbps、Gbps |
| 抖动 | Jitter | 到达时间的变化程度 | ms |

RTT 看快慢，丢包看可靠程度，带宽看容量，抖动看稳定性；卡顿通常是四者共同作用的结果。

### 5.2 RTT 与单向时延

RTT 指一个数据包（或探测消息）发出到收到对应响应之间的时间。

```text
A —— 30 ms ——> B
A <—— 30 ms —— B
RTT ≈ 60 ms
```

RTT 不等同于单向延迟，往返两个方向的时延未必相等，也未必对称。可用 `ping` 对往返时间进行粗略观察，但 ICMP 的测量结果不一定代表应用协议的真实体验。RTT 高会使交互、请求响应、远程操作显得迟缓；服务之间网络 RTT 过高会增加远程调用和数据库访问的耗时，顺序执行的多个远程请求时延还会累加。响应时间还包含建立连接和服务器处理，不能从 RTT 一项推导整个请求时延。

### 5.3 丢包率与 TCP/UDP 应对

丢包表示发送的数据包未能成功到达接收端，或未在统计窗口内被接收。

$$\text{丢包率}=\frac{\text{丢失的数据包数量}}{\text{发送的数据包数量}}\times100\%$$

例：发送 1,000 个包，丢失 20 个，丢包率为 2%。常见原因是网络设备或链路拥塞、缓存队列溢出、Wi-Fi 信号不稳定与无线干扰、链路错误或网络设备故障。

| 协议/场景 | 丢包时的行为 |
|---|---|
| TCP | 通过确认、重传等机制尽量保证有序、可靠地交付字节流，代价是等待和整体延迟增加 |
| UDP | 协议本身不保证重传或可靠交付，应用可自行实现重传或纠错 |
| WebRTC 实时媒体 | 可能采用 NACK 重传、前向纠错 FEC 或丢帧，太晚到达的视频包已无播放价值 |

UDP 不保证可靠性，不等于 UDP 天生造成丢包，丢包主要取决于网络环境等因素。

### 5.4 标称带宽、可用带宽与吞吐量

带宽通常表示网络链路的传输容量，实际可用带宽还受共享流量、拥塞和路径瓶颈影响。

```text
链路标称带宽：100 Mbps
100 Mbit/s ÷ 8 = 12.5 MB/s（理论单位换算）
```

| 概念 | 含义 |
|---|---|
| 标称带宽 | 网络设备或套餐标注的链路速率 |
| 可用带宽 | 当前网络环境下还能提供的传输能力 |
| 实际吞吐量 | 应用实际成功传输的数据速率 |
| 视频码率 | 编码后音视频数据每秒大约需要的比特数 |

协议开销、应用处理、竞争和重传都会拉低实测值。例如视频发送需求 5 Mbps，而可用带宽只有 3 Mbps，若持续发送且无法及时调整，就会出现排队、延迟升高、丢包和卡顿。

### 5.5 带宽时延积

带宽时延积（BDP，Bandwidth-Delay Product）= 链路带宽（bit/s） × RTT（s），单位为 bit，除以 8 得到字节数。它表示一条链路上「已经发出但尚未被确认」的最大在途数据量，即填满管道所需的窗口大小。

```text
链路 100 Mb/s，RTT 80 ms：
BDP = 100 × 10^6 bit/s × 0.08 s = 8 × 10^6 bit = 1 MB
```

TCP 的发送窗口受接收窗口与拥塞窗口共同约束。窗口小于 BDP 时，发送方在等确认期间无法继续发数据，链路无法被填满，实际吞吐上限约为「窗口 / RTT」；窗口至少达到 BDP 才能充分利用带宽。传统 TCP 首部窗口字段为 16 位，最大 64 KiB，在高 BDP 的长肥网络上需要窗口缩放选项（[RFC 7323](https://www.rfc-editor.org/rfc/rfc7323.html)）。RTT 增大或带宽提高都会抬高 BDP，从而在窗口受限时压低吞吐。

### 5.6 抖动与 JitterBuffer

抖动反映连续数据包传输时延或接收时间间隔的变化程度，常见的 RTP 抖动统计反映包到达间隔相对于发送间隔的变化，并非单纯计算 RTT 的波动。音频包每隔 20 ms 发出：

```text
较稳定的到达间隔：20、21、19、20、20 ms
不稳定的到达间隔：20、80、5、65、10 ms
```

抖动大会导致语音短暂停顿或断续、视频播放不平滑，并需要更多缓冲抵消到达时间的不确定性。JitterBuffer 让接收端先缓存一小段音视频数据再按计划播放，平滑网络到达时间的波动；缓冲过小容易卡顿，缓冲过大则增加播放延迟，实时通信需要在流畅度与低延迟之间权衡。RTT 低也不代表一定没有抖动。

### 5.7 availableOutgoingBitrate 与实际速率估算

在 WebRTC 的 `RTCIceCandidatePairStats` 中，`availableOutgoingBitrate` 表示对当前候选路径可用发送比特率的估计值，单位是 bit/s。

```js
// 假设统计项包含该字段
const availableOutgoingBitrate = 5_000_000;
// 约 5 Mbps
```

它不是网卡最大带宽、不是实际发送速率，也不能保证应用必然达到该速率。实际发送速率可通过对同一统计对象记录两个时间点的 `bytesSent`，计算变化量再除以时间差估算：

```text
实际速率 ≈ (bytesSent(t2) − bytesSent(t1)) / (t2 − t1)
```

切换候选对后不要把两个不同统计对象的计数直接相减；应区分浏览器对候选对可用发送码率的估计和应用实际吞吐。

### 5.8 指标间的因果链

```text
可用带宽不足 / 发送速率过高
            ↓
          网络拥塞
            ↓
      路由器缓冲区排队
            ↓
      RTT 可能增大
            ↓
      抖动可能增大
            ↓
      队列溢出时可能丢包
            ↓
       音视频卡顿或降质
```

这是一种常见情况，不是每次拥塞都必然按此顺序发生：无线干扰也能直接引起丢包，RTT 低也不代表一定没有抖动。以约 3 Mbps 的视频流为例，`availableOutgoingBitrate ≈ 8 Mbps` 表示当前估计有余量，`≈ 2 Mbps` 已低于目标码率，发送端可能需要降低码率；RTT 升高使信令、反馈和部分重传变慢，丢包增加可能出现画面破损与音频中断，抖动增加使接收端缓冲变大、播放延迟增高。

## 六、P2P 与传输设计

### 6.1 P2P 与客户端—服务器模式

```text
传统中转：A ──数据──> 服务器 ──数据──> B     （服务器带宽是瓶颈）
P2P 直连：A <════════════════════════> B   （业务数据直传）
```

P2P 的关键是业务数据尽量直接在 Peer 之间传送。P2P 系统仍可能需要中心化服务做登录、发现、信令等，也可能因穿透失败回退为中继传输。P2P 直连和中继都可能在应用层表现为一次会话。

### 6.2 NAT 与私有地址对直连的限制

```text
A：192.168.1.20 ── 路由器/NAT ── Internet ── 路由器/NAT ── B：192.168.5.30
```

`192.168.x.x` 是私有地址，在 Internet 中不作为全局目的地址转发，对方不能仅凭这个地址跨网络找到主机。即便知道公网地址，NAT 映射、防火墙、网络策略仍可能阻止入站连接，因此「知道 IP 就能连」不成立。跨网 P2P 通常不要求双方用户都申请公网 IP。

### 6.3 WebRTC 建连的五个角色

| 概念 | 主要作用 | 约束 |
|---|---|---|
| Signaling（信令） | 交换 Offer、Answer、ICE candidate 等 | WebRTC 不规定必须采用哪种信令协议，常用 WebSocket |
| SDP Offer / Answer | 协商媒体、编解码、传输等会话参数 | 不直接负责 NAT 穿透 |
| ICE | 收集与检测候选路径，选择可用连接 | 需做连通性检查 |
| STUN | 帮助端点发现 NAT 映射等信息 | 本身不保证穿透成功（[RFC 5389](https://www.rfc-editor.org/rfc/rfc5389.html)） |
| TURN | 在不能直连时中继媒体或数据 | 会消耗 TURN 服务器带宽（[RFC 8656](https://www.rfc-editor.org/rfc/rfc8656.html)） |

信令成功只证明交换了协商信息。ICE 会测试候选路径，是否能直连取决于 NAT、防火墙和网络环境；STUN 得到映射地址不代表可连，TURN 也需要配置和可达，如果所有候选检查都失败，不会自动得到一条可用中继。观察实际路径应记录被选中的候选对及本地、远端候选类型（[RFC 8445](https://www.rfc-editor.org/rfc/rfc8445.html)）。

### 6.4 ICE 候选类型与路径选择

ICE 候选包含四类：

| 类型 | 含义 |
|---|---|
| host | 主机本地接口地址 |
| srflx（server reflexive） | 经 STUN 发现的 NAT 外网映射地址 |
| prflx（peer reflexive） | 连通性检查过程中由对端观察到的地址 |
| relay | TURN 中继分配的地址 |

RFC 8445 除 host、srflx、relay 外还定义了通过连通性检查发现的 peer-reflexive 候选。候选对按优先级做连通性检查，被选中的候选对决定实际数据路径；直连优先，失败时回退 TURN 中继。

### 6.5 媒体轨道与 DataChannel

| 路线 | 载体 | 关注点 |
|---|---|---|
| `RTCPeerConnection` 媒体轨道 | 实时音视频流 | 时延、码率、连续播放、时钟同步 |
| `RTCDataChannel` | 消息与二进制数据（基于 SCTP） | 完整性、写盘、断点续传、消息大小 |

DataChannel 通常基于 SCTP，在默认可靠、有序配置下提供可靠、有序交付，也可设置为非可靠或无序模式（[RFC 8831](https://www.rfc-editor.org/rfc/rfc8831.html)、[W3C WebRTC](https://www.w3.org/TR/webrtc/)）。「实时视频传输」（直播式、连续播放、低延迟）与「整个视频文件分块传输」（完整性、写盘、断点续传）是两条不同的产品路线，不能因为 LAN 里传文件简单就当成直播的替代。

### 6.6 DataChannel 消息上限与背压

`64 KiB` 分块是算术示例，不能直接当作 DataChannel 的通用安全负载。实际应看协商的 `RTCSctpTransport.maxMessageSize`，并预留应用帧头或封装后的大小。发送前先查通道状态，再按高、低水位管理本地缓冲：

```text
缓冲 > 高水位：停止投喂
缓冲 < 低水位：继续发送
缓冲排空到低水位：恢复发送
```

观察 `RTCDataChannel.bufferedAmount`，高于高水位暂停读取和发送，降到低水位再继续，可使用 `bufferedAmountLowThreshold` 与 `bufferedamountlow` 事件。背压控制的是「发送方不要过量排队」，不是网络本身的可靠性机制；缓冲下降只说明字节已从本地应用发送队列排出，不能用来确认对端收包或写盘（[W3C WebRTC Statistics](https://www.w3.org/TR/webrtc-stats/)）。

### 6.7 分块传输与元数据

假设发送一个 1 GiB 文件，按 64 KiB 分块：

```text
1 GiB = 1,073,741,824 B
64 KiB = 65,536 B
块数 = 1,073,741,824 / 65,536 = 16,384
```

```text
本地文件 → chunk 0 / chunk 1 / chunk 2 / ... → 网络 → 接收方按序/按偏移写入文件

文件元数据：fileId、文件大小、chunkSize、文件哈希
数据块：fileId、chunkIndex 或 offset、binary bytes
```

分块不必一次把整个文件读进内存，消息分元数据与数据块两类。

`chunkIndex` 用于定位与续传；即使底层通道可靠有序，应用仍可能需要记录块进度和完整性。块大小是示例，实现时应考虑双方支持的最大消息大小、性能和兼容性。

### 6.8 断点续传、持久化与完整性校验

```text
总块数：10000
已确认持久化：0~6347
重新连接：从 6348 继续请求
```

DataChannel 收到不等于成功写盘，续传进度应以明确的、可恢复的持久化状态为准；乱序写入需要位图维护哪些块已收到。文件续传时不能只记录最后一个收到的块，乱序和重试可能造成空洞，可维护已验证块集合，重新连接后只请求缺失块。已持久化的块应由应用确认，用文件标识、块索引和校验区分重复与新块。最终用 SHA-256 等方式核对源文件与目标文件一致，大文件算哈希也耗时；最终哈希只在预期哈希来自可信来源时才证明目标内容与预期相符，不能单独认证发送者。恢复测试可故意制造乱序、重复块、重连和未落盘即中断四种情况，检查缺块集合与最终哈希，不只检查发送进度条；最终对完整文件校验既能发现损坏，也能发现块拼接顺序错误。直播式方案不需要续传与完整性校验，两条路线的技术选择不同。

### 6.9 局域网联机的控制链路、媒体链路与自动发现

控制链路与媒体链路可以分离：房间、聊天、控制与信令走 Spring Boot + WebSocket，实时音视频走 WebRTC 媒体轨道，文件分发走 HTTP/TCP 或 DataChannel 分块。以服务端权威时钟同步播放时，可使用 `PLAY_AT` / `PAUSE_AT` 等带未来执行时间的消息；仅靠 WebSocket 广播不能保证所有设备同一瞬间播放，仍需考虑时钟偏差、解码与缓冲时延。

直播式同步观影（房主播放、房客实时接收且不能独立 Seek）的重点是 WebRTC 媒体传输、时钟同步和播放延迟；分发完整文件再本地播放的重点是传输速度、磁盘占用、续传和内容持有方式。两条路线的技术选择不同，不能直接画等号。LAN 下可先验证直连媒体传输，公网上再验证 ICE/STUN/TURN；多人时发送端上行带宽和转码能力是瓶颈。

不想手输 IP 时可用两种自动发现机制：UDP 广播在同一广播域中发送房间发现消息，路由器通常不转发广播，网络策略也可能屏蔽；mDNS / DNS-SD 在本地网络中发布和发现服务。自动发现属于体验层增强，不是联机成功的前置条件。公网联机还要求信令服务器可被双方访问：服务只放在房主 LAN 的 `192.168.x.x:8080` 时，异地客户端无法直接连接它，需要公网可访问的部署、隧道或 VPN。

### 6.10 验证限定

上述 WebRTC、ICE 候选、DataChannel 与 P2P 传输设计结论来自协议规范、统计接口定义与设计推演，未在真实 WebRTC 端到端环境与物理板卡上完成验证；实际路径选择、消息上限和恢复行为应在具体实现中实测。

## 修订记录

下表按「原表述 → 问题 → 修正 → 依据」记录本次整理发现并修正的技术问题。

| 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|
| 「发送端只写 `hello`、没写换行、也没关流 → 接收端 `readLine()` 永远卡住」；「`print()` 不配换行会让对方一直阻塞」 | 忽略流结束（EOF）、读取超时、客户端随后补发换行等解除等待的条件，把相对等待绝对化 | 表述为 `readLine()` 等待行结束符、流结束或异常；补发换行、关闭输出方向、读取超时均可解除等待；两端都先读再写才构成协议层互相等待 | `BufferedReader.readLine()` 语义；clean/15 文首审校补充 |
| 「ICE 收集并检测候选路径（host/srflx/relay）」 | 候选类型不全，遗漏通过连通性检查发现的 peer-reflexive 候选 | 补全为 host、srflx、prflx、relay 四类，并说明候选对由连通性检查选定 | [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445.html)；clean/17 审校补充 |
| 「STUN 拿到公网映射地址即可 P2P 直连」的旧简化流程 | STUN 只提供映射信息，不保证可连；穿透成功率取决于 NAT、防火墙与网络环境 | 表述为 ICE 对候选对做连通性检查后选路，失败回退 TURN 中继；所有候选检查失败不会自动得到可用中继 | [RFC 8445](https://www.rfc-editor.org/rfc/rfc8445.html)、[RFC 5389](https://www.rfc-editor.org/rfc/rfc5389.html)、[RFC 8656](https://www.rfc-editor.org/rfc/rfc8656.html)；clean/17「关键修正」 |
| 「1 GiB 文件按 64 KiB 分块」被当作 DataChannel 的通用消息大小 | 64 KiB 只是算术示例，与实现协商的最大消息尺寸无关，直接套用可能超过单次消息上限 | 以协商的 `RTCSctpTransport.maxMessageSize` 为准并预留应用帧头，配合 `bufferedAmount` 高低水位背压 | [RFC 8831](https://www.rfc-editor.org/rfc/rfc8831.html)、[W3C WebRTC](https://www.w3.org/TR/webrtc/)；clean/17 审校补充 |
| 分层与连接管理部分仅有三次握手简图，缺少连接终止与状态说明 | 主题要求的四次挥手、TIME_WAIT、2MSL 及其作用缺失 | 补全四次挥手四步流程、TIME_WAIT 出现在主动关闭方、持续 2MSL、可靠终止与消散迟到报文两项作用 | [RFC 793](https://www.rfc-editor.org/rfc/rfc793.html)、[RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html) |
| 性能指标仅列 RTT、丢包、带宽、抖动四项 | 缺少带宽时延积，无法解释窗口受限时长肥网络的吞吐上限 | 补全 BDP = 带宽 × RTT、窗口小于 BDP 时吞吐上限约为窗口/RTT、16 位窗口字段需窗口缩放 | [RFC 7323](https://www.rfc-editor.org/rfc/rfc7323.html) |
| 「一台机器上同一端口同一时刻只能被一个程序监听」 | 绝对化，忽略 TCP/UDP 协议空间独立、不同本地 IP 绑定同一端口、`SO_REUSEPORT` 等端口复用机制 | 限定为相同本地 IP + 相同传输协议 + 相同端口不可同时独占普通监听套接字，并列出例外 | Java `ServerSocket` / `BindException` 语义；clean/15 端口判定表述 |
| 「IPv4 四段十进制中前三段永远是网络号」「同一子网地址数恒为 2^主机位 − 2」 | 前者忽略掩码不对齐字节边界，后者把常见以太网口径套到 /31、/32 特殊链路 | 明确网络边界由前缀长度决定；「减二」只适用于带网络/广播地址的常见子网，/31 与 /32 需按链路设计解释 | [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html)、[RFC 1918](https://www.rfc-editor.org/rfc/rfc1918.html)；clean/14 审校补充 |

本主题源文件未包含 STM32 型号等嵌入式断言，两个知识点文件均未引入未经核实的型号结论。
