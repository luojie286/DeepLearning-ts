---
title: Java 并发：锁、JMM、线程池与 JUC
domain: theory
tags: [java, concurrency, jmm, lock, juc, threadpool]
priority: high
---

# Java 并发：锁、JMM、线程池与 JUC

> 覆盖范围：以 JMM 的可见性、原子性、有序性与 happens-before 规则为主线，涵盖进程线程基础与中断模型、竞态条件与锁、死锁四条件与银行家算法、volatile 与 CAS 原子类、JUC 并发容器与阻塞队列、线程池核心参数与饱和行为、Future/CompletableFuture 异步编排及 ThreadLocal 存储结构与内存泄漏。

## 一、进程、线程与线程基础状态

### 1.1 进程与线程的定位

进程是资源分配与保护的基本单位，线程是进程中的一个执行流，也是 CPU 调度与执行的基本单位。一个进程至少包含一个线程，也可以包含多个线程；同一进程内的多个线程可以并发执行，并可以分别运行在不同的 CPU 核心上。

| 维度 | 进程 | 线程 |
|---|---|---|
| 定位 | 资源容器 | 执行单位 |
| 拥有 | 独立虚拟地址空间、代码段、数据段、堆、打开的文件、网络连接等系统资源 | 程序计数器 PC、寄存器、栈、运行状态与调度信息 |
| 关系 | 一个进程包含一个或多个线程 | 同一进程内的线程共享代码段、数据段、堆、全局变量与打开的文件 |

进程与线程的分工可以归纳为：进程负责资源，线程负责执行。这一分工决定了并发问题的根源——同一进程的线程共享地址空间与堆，因此多个线程无需显式传递即可读写同一份数据。

### 1.2 线程共享与独占的资源

同一进程的线程共享代码段、数据段、堆、全局变量、打开的文件与进程地址空间。每个线程独占程序计数器 PC、寄存器集合、栈与线程运行状态。

共享与独占的划分直接影响线程安全分析：局部变量存放在各线程独立的栈帧中，不被其他线程共享；堆中的对象字段、静态字段与成员变量被所有线程共享，是竞态条件与可见性问题的发生位置。多线程执行同一方法时，每个线程创建独立的栈帧（局部变量表、操作数栈、动态链接、方法返回信息），方法代码本身共享，而方法参数在每次调用中相互独立。

### 1.3 PCB 与 TCB

| 缩写 | 全称 | 描述对象 | 保存内容 |
|---|---|---|---|
| `PCB` | Process Control Block | 进程 | 进程 ID、状态、地址空间、资源信息、打开的文件 |
| `TCB` | Thread Control Block | 线程 | 线程 ID、状态、程序计数器、寄存器、栈指针、调度信息 |

```text
PCB → 描述进程
TCB → 描述线程
```

### 1.4 线程状态、start 与 run、sleep 与 join

调用 `Thread.start()` 启动新线程，使其进入可调度状态并由 JVM 调用 `run()`；直接调用 `run()` 只是普通方法调用，不会创建新线程。`start()` 之前的操作 happens-before 新线程开始执行后的操作，这一规则是线程启动可见性保证的依据。

`Thread.sleep(ms)` 使当前线程暂停指定时间，不释放已持有的锁。`thread.join()` 使当前线程等待目标线程终止；线程中的所有操作 happens-before `join()` 成功返回之后的代码，因此 `join()` 同时是一种线程间可见性同步手段，而不只是时间上的等待。

线程在其生命周期中处于新建、可运行、阻塞等待、限时等待、终止等状态；阻塞状态与等待状态的区别在于是否由显式同步原语（锁、`wait()`、`join()`、`sleep()`）引起以及是否占有监视器。

### 1.5 中断请求与 InterruptedException

`interrupt()` 向目标线程发送中断请求，而不是强制终止线程。线程收到中断后由自身逻辑决定退出、清理资源、恢复中断状态或继续运行；被中断的线程对中断的响应拥有最终决定权，这一点与强制杀死线程有本质区别。

`InterruptedException` 主要在线程处于阻塞或等待状态时被 `interrupt()` 中断而抛出。常见会抛出该异常的操作包括 `Thread.sleep()`、`thread.join()`、`object.wait()`。

```java
try {
    Thread.sleep(5000);
} catch (InterruptedException e) {
    Thread.currentThread().interrupt();   // 恢复中断状态后退出当前任务
}
```

处置原则：当前层能完成取消处理时向上传播 `InterruptedException`；必须就地捕获且无法继续抛出时，恢复中断状态后退出当前任务，不能只打印异常后继续执行长时间工作。不同阻塞原语对中断的响应并不一致，`wait()`、`join()`、`sleep()` 会在抛出 `InterruptedException` 时清除中断标记，该行为不能推广到所有 I/O；可中断 Channel 与 Selector 各有独立的中断行为，对无法取消的操作需要明确超时、关闭与恢复策略。[Thread Java 21 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Thread.html#interrupt())

### 1.6 中断标记的检测与清除

`isInterrupted()` 是实例方法，读取目标线程的中断标记且不清除；`Thread.interrupted()` 是静态方法，读取当前线程的中断标记并清除它。两者的清除语义不同，混用会导致中断状态丢失。

在单线程执行器上的中断实验可以固定观察顺序：先对任务自身调用 `interrupt()`，连续两次调用 `isInterrupted()` 均返回 `true`；随后调用 `sleep()` 触发 `InterruptedException`，在 `catch` 内中断标记已被清除；恢复中断后调用 `Thread.interrupted()` 返回 `true` 并再次清除该标记。实验用执行器限定为单个工作线程，排除了多线程调度对读取顺序的干扰，使中断标记的读取与清除行为可重复观察。

## 二、竞态条件、临界区与原子性

### 2.1 竞态条件的来源

同一进程的线程共享数据，多个线程同时修改共享变量会产生竞态条件（Race Condition），即结果取决于线程调度的时序。`count++` 不是不可分割的操作，可拆成读取、加一、写回三步。

```text
线程A：读取 count = 0
线程B：读取 count = 0
线程A：写回 1
线程B：写回 1
→ 结果是 1，而不是预期的 2
```

用交错执行判断并发代码是否正确时，设两个线程都执行「如果库存大于零就扣减」、初始库存为 1：按 A 检查、B 检查、A 更新、B 更新的顺序，两个线程都会认为自己扣减成功，即使最终库存值看起来合理。验收此类逻辑时应同时检查成功次数与最终值。把库存标为 `volatile` 只改变读写可见性，无法把条件检查与更新连成一次原子操作。

### 2.2 锁、临界区与「拿到锁」的语义

锁用于控制多个线程对共享资源的并发访问，使某段受保护的代码在同一时刻只允许一个线程执行。临界区（Critical Section）指访问共享资源且可能产生线程安全问题的一段代码，例如被多个线程执行的 `count++`。加锁保护的是临界区，而不是把整个程序锁住。

「获取锁」「拿到锁」「持有锁」「占有锁」表达同一件事：当前线程拥有这把锁，因此获得进入对应临界区执行代码的资格。「拿到锁」不是取得某个实体对象，而是取得了执行受保护代码的资格。

```text
线程执行到 synchronized(lock)
   ↓
尝试获得 lock 的所有权
   ↓
成功 → 进入临界区
```

### 2.3 互斥成立的前提：竞争同一把锁

互斥是否成立，取决于多个线程竞争的是不是同一把锁，而不在于受保护代码写了几份。用两把不同的锁保护同一份数据没有任何互斥效果。

```java
Object lock1 = new Object();
Object lock2 = new Object();

// 线程 A                      // 线程 B
synchronized (lock1) { ... }   synchronized (lock2) { ... }
```

```java
class Counter {
    int count = 0;
    Object lock = new Object();

    void add() {
        synchronized (lock) {
            count++;
        }
    }
}
```

上面两个片段的区别在于：`lock1` 与 `lock2` 各被一个线程持有，两个线程仍能同时执行 `count++`；`Counter` 中所有线程调用 `add()` 时竞争同一个 `lock`，才形成真正的互斥。可见性保证同样以同一把锁为前提，使用两把不同的锁既不互斥，也不建立 happens-before 关系。

### 2.4 原子性的判定依据与字节码条数

原子性指一个操作或一组操作在并发语义上不可再被拆分观察、不会暴露中间状态。`count++` 由于包含读取、加一、写回三步而非原子操作；`synchronized`、`Lock` 与 `Atomic` 原子类用于保证所需的原子性。

一条字节码指令不等于一个原子操作。`count++` 可能对应多条字节码：

```text
getstatic
iconst_1
iadd
putstatic
```

即使某个 Java 操作只对应一条字节码，也不能据此判定它一定是原子操作，因为字节码还要经过 JVM 解释执行或 JIT 编译，最终可能对应多条机器指令。判断原子性的依据是 Java 内存模型与具体的同步语义，而不是数「字节码有几条」。`synchronized (lock) { count++; }` 并未把 `count++` 变成单条原子指令，而是保证同一时刻只有一个线程进入临界区，使读取、加一、写回在互斥意义上成为一个整体。

### 2.5 单次读写的原子性与 long/double 例外

对 `volatile` 变量的单次读写具有 volatile 语义；对普通 `int` 及更小的基本类型与引用类型，单次读写具有原子性保证。JLS 允许非 `volatile` 的 `long` 与 `double` 在部分实现上被拆成两次 32 位写入，因而其单次写不必然原子；需要跨平台的 64 位原子读写时应声明为 `volatile` 或使用原子类。

单次读写原子不等于「读-改-写」序列原子。下表给出判定方式：

| 操作 | 是否可仅靠 volatile 保证 |
|---|---|
| `value = 10;`（单次写） | 是 |
| `int x = value;`（单次读） | 是 |
| `value++`、`value += 10` | 否，属于复合操作 |
| `if (value == 0) value = 1;` | 否，属于判断加修改 |

## 三、synchronized 与 ReentrantLock

### 3.1 synchronized 的三种写法与锁对象

```java
// 同步代码块：锁是括号里的对象
synchronized (lock) { ... }

// 同步实例方法：锁是 this，等价于 synchronized (this) { ... }
public synchronized void add() { count++; }

// 同步静态方法：锁是该类的 Class 对象，等价于 synchronized (Counter.class) { ... }
public static synchronized void add() { }
```

`synchronized` 实例方法锁的是 `this`，静态方法锁的是 `Class` 对象，二者不是同一把锁；对静态字段与实例字段分别加锁时，它们之间不形成互斥，也不建立可见性关系。

### 3.2 ReentrantLock 与 finally 释放

```java
Lock lock = new ReentrantLock();

lock.lock();
try {
    count++;
} finally {
    lock.unlock();     // 必须写在 finally
}
```

`unlock()` 放在 `finally` 中的原因是：即使临界区抛出异常，也要保证锁被释放，否则其他线程会被永久阻塞。`synchronized` 由 JVM 在退出同步块时自动释放锁，不存在这一手工配对要求。

### 3.3 两种锁的能力对比

| 维度 | `synchronized` | `Lock` / `ReentrantLock` |
|---|---|---|
| 释放方式 | JVM 自动释放，出块即释放 | 手动 `unlock()`，必须置于 `finally` |
| 尝试拿锁 | 不支持 | `tryLock()` 拿不到立即返回 `false` |
| 可中断 | 不支持 | `lockInterruptibly()` 支持可中断等待 |
| 超时 | 不支持 | `tryLock(time, unit)` 支持超时等待 |
| 公平性 | 非公平 | 构造参数可选公平/非公平 |
| 使用难度 | 简单 | 需手动配对，功能更灵活 |
| 日常选择 | 简单场景优先 | 需要上述高级能力时使用 |

`ReentrantLock` 是可重入锁，同一线程可以多次获取同一把锁而不会自锁，释放次数必须与获取次数匹配。

### 3.4 tryLock、可中断与公平锁

`tryLock()` 在锁可用时获取锁并返回 `true`，不可用时立即返回 `false` 而不等待，使调用方可以执行降级逻辑而非阻塞。

```java
if (lock.tryLock()) {
    try {
        // 操作共享数据
    } finally {
        lock.unlock();
    }
}
// 未取得锁时的处理逻辑写在此处
```

`lockInterruptibly()` 允许在等待锁期间响应中断，`tryLock(time, unit)` 在指定时限内未取得锁则返回 `false`。公平锁按等待队列顺序分配锁，减少线程饥饿但吞吐通常低于默认的非公平策略。

### 3.5 synchronized 的 JMM 语义

`synchronized` 不只提供互斥，还同时提供可见性与有序性：

```text
互斥（同一时刻一个线程进入临界区）
+ 可见性（unlock happens-before 后续对同一把锁的 lock）
+ 有序性（临界区内的重排序受同步关系约束）
```

线程 A 在同步块内对变量的修改，对后续进入同一把锁同步块的线程 B 一定可见。这一保证来自锁规则：释放锁 happens-before 随后对同一把锁的加锁。

## 四、Java 内存模型（JMM）

### 4.1 JMM 的定义与主内存/工作内存抽象

JMM（Java Memory Model，Java 内存模型）规定一个线程对共享变量的修改在什么条件下必须被其他线程看到，以及多线程如何观察和修改共享数据。JMM 关注并发中的可见性、原子性、有序性三个问题。

```text
            主内存 Main Memory
                  │
      ┌───────────┴───────────┐
线程 A 工作内存          线程 B 工作内存
（共享变量的副本）        （共享变量的副本）
```

JMM 规定所有共享变量都存储在主内存中，每个线程有自己的工作内存，保存该线程所使用的变量的主内存副本；线程对变量的所有读取与赋值都必须在工作内存中进行，不能直接读写主内存；线程之间无法直接访问对方工作内存中的变量，线程间变量值的传递必须通过主内存完成。因此线程 A 看到 `count = 1`、线程 B 仍看到 `count = 0` 的情形是可见性问题的来源。

「主内存」「工作内存」是 JMM 的抽象概念，不等同于 CPU 的 L1/L2/L3 缓存、寄存器或物理内存。「刷回主内存」「读主内存」一类说法是帮助理解的模型化描述，不能当作某条 JVM 指令必须如何访问物理内存的要求；JMM 描述的是语言层面的规则，具体由 JVM 与硬件实现。

### 4.2 JMM 与 JVM 运行时内存区域的区分

| 维度 | 回答的问题 | 包含内容 |
|---|---|---|
| JVM 内存结构 | 运行时数据放在哪里 | 堆、虚拟机栈、程序计数器、方法区/元空间、本地方法栈 |
| JMM | 多线程如何观察和修改共享数据 | 可见性、原子性、有序性、happens-before |

JMM 是一种抽象规范，不等同于真实硬件中的 CPU 缓存或物理内存；JVM 内存区域是运行时数据存储的划分，二者回答的是不同层面的问题。

### 4.3 三大特性

| 特性 | 含义 | 典型破坏原因 |
|---|---|---|
| 可见性 | 一个线程修改共享变量后，其他线程能否及时看到 | 各线程工作内存副本未同步 |
| 原子性 | 一组操作不可被其他线程插入、看不到中间态 | `count++` 是读-改-写三步 |
| 有序性 | 代码顺序与实际执行顺序不一致时，语义仍符合预期 | 编译器、JIT 与 CPU 的指令重排序 |

可见性与原子性是两个不同维度：可见性回答「其他线程能否看到最新值」，原子性回答「一个操作能否被其他线程插入执行」。把可见性当成原子性，是 `volatile int count; count++;` 仍被误判为线程安全的根源。

### 4.4 指令重排序与 as-if-serial

编译器、JIT 与 CPU 会在不影响单线程执行结果的前提下进行指令重排序。as-if-serial 语义指：单线程下允许任意重排，只要最终结果看起来像按代码顺序执行一样。

```java
a = 1;
b = 2;
System.out.println(a + b);   // 单线程结果恒为 3，重排不影响结果
```

as-if-serial 只保证单线程语义，不足以保证多线程正确。单线程里允许的重排，在另一线程看来可能表现为错误顺序；JMM 允许一定程度的重排序，但不能破坏 JMM 规定的同步关系。

### 4.5 happens-before 的定义

A happens-before B 表示 JMM 保证 A 的执行结果对 B 可见，且 A 与 B 之间满足规定的顺序关系。happens-before 不等于「现实时间上 A 一定先跑完、B 才开始」，它是内存模型层面的可见性与顺序保证，不是墙上时钟的先后。

### 4.6 happens-before 八条规则

| 规则 | 内容 |
|---|---|
| 程序次序规则 | 同一线程内，按程序顺序，前面的操作 happens-before 后面的操作 |
| 管程锁定规则 | 对一个锁的解锁 happens-before 后续对同一把锁的加锁 |
| volatile 变量规则 | 对一个 volatile 变量的写 happens-before 后续对同一变量的读 |
| 线程启动规则 | 对 `Thread.start()` 的调用 happens-before 新线程中的每一个动作 |
| 线程终止规则 | 线程中的所有操作 happens-before 其他线程检测到该线程终止（`join()` 成功返回或 `isAlive()` 返回 `false`）之后的代码 |
| 线程中断规则 | 对线程 `interrupt()` 的调用 happens-before 被中断线程检测到中断事件（抛出 `InterruptedException` 或读到中断状态） |
| 对象终结规则 | 一个对象的构造函数执行结束 happens-before 该对象 `finalize()` 方法的开始 |
| 传递性 | 若 A happens-before B 且 B happens-before C，则 A happens-before C |

程序次序、volatile、锁、线程启动、线程终止、线程中断、对象终结七条规则建立基本的跨线程顺序，传递性把多条规则串成完整链路，是复杂可见性推导中最常用的一条。[JLS §17.4.5](https://docs.oracle.com/javase/specs/jls/se26/html/jls-17.html#jls-17.4.5)

### 4.7 基于 happens-before 的可见性推导

```java
class Demo {
    int data = 0;
    volatile boolean ready = false;   // volatile 发布标记

    void write() { data = 100; ready = true; }
    void read()  { if (ready) System.out.println(data); }
}
```

线程 A 执行 `write()`、线程 B 执行 `read()` 时，B 一旦读到 `ready == true`，必然能观察到 `data == 100`。依据不是「源码里 `data` 写在前」，而是完整的 happens-before 链：

```text
A：data = 100
     ↓ 程序次序规则
A：volatile 写 ready = true
     ↓ volatile 变量规则
B：volatile 读 ready == true
     ↓ 程序次序规则
B：读 data
     ↓ 传递性
A 对 data 的写 happens-before B 对 data 的读
```

volatile 的内存语义同时禁止把 `data = 100` 重排到 volatile 写 `ready = true` 之后，否则发布语义会被破坏。更稳妥的推导方式是：写线程先写普通字段、再写 volatile 标记，读线程读到发布标记后再读取普通字段，通过程序次序、volatile 写读到后续读的关系以及传递性得到可见性。若还存在其他线程写同一个普通字段，须另外分析数据竞争，不能由发布链直接推出该字段的最终值。

### 4.8 缺少同步关系时的可见性缺失与数据竞争

```java
int data = 0;
boolean ready = false;   // 普通变量，无 volatile
```

把 `ready` 改为普通变量后，没有跨线程的 happens-before 关系，看到 `ready == true` 推不出 `data == 100`。同理，`flag = true` 与 `data = 100` 即便在源码中按序书写，其他线程看到 `flag == true` 时也不必然看到 `data == 100`；结论成立需要同步关系（volatile、锁、线程启动/终止等）并通过 happens-before 推导。当两个线程在无同步的情况下读写同一字段，且至少一个是写操作时构成数据竞争，程序的行为不受 JMM 的顺序一致性保证覆盖。

## 五、volatile 的语义与边界

### 5.1 volatile 的可见性与禁止指令重排序

`volatile` 保证共享变量的可见性并提供特定的有序性保证，但不保证复合操作的原子性，也不提供互斥。它解决的是一个线程修改共享变量后、其他线程看不到新值而卡在旧值上的问题。

```java
class Task {
    private volatile boolean running = true;

    public void stop() { running = false; }

    public void run() {
        while (running) { /* 工作 */ }    // 能观察到其他线程写入的 false
    }
}
```

`while (running)` 中的 `running` 若为普通变量，循环线程可能一直读到自己工作内存中的旧值 `true` 而无法停止。声明为 `volatile` 后，JMM 保证对该变量的写 happens-before 后续对该变量的读，使写入的新值对其他线程可见。

`volatile` 通过 JMM 规定的读写语义建立线程间的可见性与有序性，不应机械等价为「每次一定去物理 RAM 读写」或「把变量立即刷新到主内存」。教学中的主内存图示是抽象模型，实际由 JVM 与硬件的内存屏障、缓存一致性机制实现。

volatile 写在它前面的普通写之间形成屏障语义：`data = 100` 不会被重排到 `ready = true` 之后；volatile 读之后的普通读也不会被重排到 volatile 读之前。粗略地，volatile 写把之前的所有普通写发布出去，volatile 读接收之前发布的所有写：

```text
线程 A：普通写 → 普通写 → volatile 写（发布）
线程 B：volatile 读（接收） → 普通读 → 普通读
```

### 5.2 volatile 不保证复合操作原子性

`count++` 是读、算、写三步组成的复合操作，即使 `count` 被声明为 `volatile`，交叉执行仍会丢失更新：

```java
volatile int count = 0;
count++;            // 仍然线程不安全
```

```text
A 读 0、B 读 0 → A 写 1、B 写 1 → 结果 1，不是 2
```

`volatile` 只保证「看得见最新值」，不保证「读-改-写」整段不被其他线程插入。要保证原子性需改用 `AtomicInteger.incrementAndGet()`、`synchronized` 或 `Lock`。此外，多个原子操作组合起来也不原子：`if (count.get() < 10) count.incrementAndGet();` 中 `get()` 与 `incrementAndGet()` 各自原子，但 check-then-act 整体仍有竞态。

### 5.3 单次读写与复合操作的判定表

| 操作 | 是否安全 |
|---|---|
| `value = 10;`（单次写） | 是，volatile 语义足够 |
| `int x = value;`（单次读） | 是 |
| `value++`、`value += 10` | 否，复合操作 |
| `if (value == 0) value = 1;` | 否，判断加修改 |

判定依据是操作是否包含「读 → 改 → 写」或「判断 → 修改」的多步过程，而不是变量是否声明为 `volatile`。

### 5.4 volatile 与 synchronized 对比

| 特性 | `volatile` | `synchronized` |
|---|---|---|
| 可见性 | 是 | 是 |
| 有序性 | 是（禁止特定重排序） | 是 |
| 复合操作原子性 | 否 | 是（临界区整体互斥） |
| 互斥 | 否 | 是 |
| 等待锁 | 否 | 是 |
| 典型用途 | 状态标志、单次发布 | 临界区、多步共享数据修改 |

```text
volatile      ├─ 保证可见性 ├─ 提供特定有序性保证 └─ 不保证复合操作原子性
synchronized  ├─ 互斥 ├─ 可见性 ├─ 有序性 └─ 使临界区内的复合操作具有整体原子性效果
```

### 5.5 适用条件与不适用场景

`volatile` 适用于「一个线程修改状态、一个或多个线程读取状态」且不存在读-改-写序列的场景，例如 `volatile boolean shutdown;`、`volatile boolean running;`，以及用 volatile 标记单独发布一份已构造好的状态。

`volatile` 不适用于 `volatile int money; money -= 100;` 这类复合操作，也不适用于多个字段需要作为一份约束共同变更的场景。库存和状态等多个字段要一起检查和更新时，应覆盖完整的检查与更新路径的同步方案；若内存中只有一个整数状态，可用 CAS 循环：每次读取旧值、判断是否大于零、再用比较交换从旧值扣一，CAS 失败说明状态已变，回到读取步骤重试。一次操作还需写订单、账目等其他字段时，单个原子计数器不足以保护整体约束；跨进程应用也不能用 JVM 内的锁保护数据库中的共享库存，应在数据库写入路径建立约束。

## 六、CAS 与 Atomic 原子类

### 6.1 CAS 原理

CAS（Compare And Swap / Set，比较并交换）在修改数据前先检查当前值是否仍等于此前读取到的预期值，相等才原子地更新，不相等则重新读取并重试。真实实现依赖 CPU 原子指令，而不是普通的 `if` 判断。

```java
// 逻辑近似，非真实实现
if (当前值 == 预期值) {
    当前值 = 新值;   // 成功
} else {
    // 失败：重新读取、重新尝试
}
```

```text
线程 A 读取 count = 10 ─┐
线程 B 读取 count = 10 ─┘
A：期望 10，当前仍是 10 → 改成 11，成功
B：期望 10，发现已是 11 → 失败，重新读取再试
```

`count.compareAndSet(5, 6)` 表示：若当前值仍是 5 则原子地改为 6，否则修改失败并返回 `false`。`AtomicInteger` 的 `incrementAndGet()` 主要通过 CAS 实现原子更新，比较当前值与期望值，一致才更新，不一致则重新读取并重试。

### 6.2 CAS 与 synchronized 的思想对比

| 维度 | `synchronized` | CAS |
|---|---|---|
| 思想 | 悲观：先加锁，只放一个线程进来 | 乐观：不加锁先改，失败再重试 |
| 阻塞 | 拿不到锁的线程阻塞等待 | 不阻塞，失败自旋重试 |
| 适用 | 临界区较复杂、竞争激烈 | 简单原子操作（如计数） |

高竞争下 CAS 会不停失败重试，自旋消耗 CPU；竞争激烈时 `synchronized` 或 `LongAdder` 反而更合适。CAS 常被归为乐观并发控制，`synchronized` 属于悲观并发控制。

### 6.3 Atomic 原子类与常用方法

常见原子类包括 `AtomicInteger`、`AtomicLong`、`AtomicBoolean`、`AtomicReference`；底层并发语义同样建立在 JMM 规定之上。

```java
AtomicInteger count = new AtomicInteger(0);

count.incrementAndGet();              // ++count，先加再取
count.getAndIncrement();              // count++，先取再加
count.compareAndSet(10, 20);          // 当前值为 10 就改成 20
```

| 方法 | 含义 |
|---|---|
| `get()` / `set(v)` | 读 / 写 |
| `incrementAndGet()` / `getAndIncrement()` | `++count` / `count++` |
| `decrementAndGet()` | `--count` |
| `addAndGet(5)` / `getAndAdd(5)` | 加 5 后取值 / 取值后加 5 |
| `compareAndSet(exp, new)` | CAS 的直接暴露 |

方法名中 `get` 在后表示先完成操作再取值（前缀行为），`get` 在前表示先取旧值再操作（后缀行为）。

### 6.4 ABA 问题

值经历 `A → B → A` 后，CAS 只看到「之前是 A、现在还是 A」，可能误判为没有变化过。`AtomicStampedReference` 用版本号（戳）区分值相同但版本不同的情形，是 ABA 问题的常见解决方案。CAS 在硬件层面通常只比较值本身，不带修改历史，因此 ABA 是值比较模型的固有局限。

### 6.5 多个原子操作组合不代表整体原子

```java
AtomicInteger count = new AtomicInteger();

if (count.get() < 10) {          // 判断（原子）
    count.incrementAndGet();      // 自增（原子）
}
```

两个方法各自原子，但「判断 + 修改」整体不是原子：`count = 9` 时 A、B 都判断通过，自增后变成 11。原子类只保证单个方法调用原子，不保证组合出来的逻辑原子。这类 check-then-act 场景要么用 `synchronized` 包住整段，要么改用能一次完成判断与更新的方法（循环 CAS、`updateAndGet`）。

### 6.6 CAS 循环与跨字段约束的适用边界

只对单个整数状态做条件更新时，CAS 循环是合适的：读旧值、按条件计算新值、比较交换，失败则重试。若一次操作需要同时写订单、账目或缓存中的多条记录，单次 CAS 不足以保护整体不变式，需要锁、事务或单条聚合状态设计。证明不变式需要列出所有能改变共享状态的位置，并检查它们是否使用同一套同步规则；重复运行压力测试只能增加发现错误的概率，不能替代不变式证明。临界区中不应随意加入外部调用，外部响应慢会把等待传播给其他线程。

## 七、死锁

### 7.1 死锁的定义与 Java 中的反序加锁

死锁指多个进程或线程因竞争资源相互等待，没有外部干预就无法推进。Java 层的经典情形是两个线程以相反顺序获取两把锁：

```text
线程A：先拿 lock1，再尝试拿 lock2
线程B：先拿 lock2，再尝试拿 lock1
结果：A 持有 lock1 等 lock2，B 持有 lock2 等 lock1 —— 循环等待，双双卡死
```

线程本身并不要求必须获得两把锁才能运行；只有当某段代码被设计成嵌套获取多把锁时，线程才可能同时持有多把锁：

```java
synchronized (lock1) {
    synchronized (lock2) {   // 执行到这里，线程同时持有 lock1 + lock2
        doSomething();
    }
}
```

死锁的本质不是「线程天生需要两把锁」，而是某些代码路径让线程在已持有一把锁时继续等待另一把锁，多个线程之间形成循环等待。

### 7.2 死锁、饥饿与死循环

| 维度 | 死锁 | 饥饿 | 死循环 |
|---|---|---|---|
| 本质 | 互相等资源 | 一直得不到机会 | 程序自己一直跑 |
| 状态 | 全都卡住不动 | 想跑但轮不上 | 在跑，只是停不下来 |
| 例子 | A 等 B、B 等 A | 低优先级永远被压制 | `while (true) {}` |
| 涉及方 | 至少两方互相等待 | 单方面受害 | 纯程序逻辑 |

饥饿的一方没有与别人互相等待，只是长期轮不上调度，因此不属于死锁。

### 7.3 死锁的四个必要条件

四个条件必须同时成立，缺一即不死锁：

1. 互斥条件：资源同一时刻只能被一个进程使用。
2. 请求和保持条件：进程已持有部分资源，又申请新资源，且对已持有资源不释放。
3. 不可抢占条件：已分配的资源不能被强行夺走，只能由持有者主动释放。
4. 循环等待条件：存在进程等待环 `P1 → P2 → P3 → P1`。

这四个条件构成预防死锁的攻击面，破坏任意一个即可避免死锁。CPU 使用权可以抢占，但锁保护的是临界区数据的一致性：若低优先级线程持锁修改共享数据只改到一半时被高优先级线程夺走锁，后者可能访问到中间状态，破坏互斥、临界区完整性与数据一致性，且原持锁线程仍认为自己处于临界区。因此高优先级线程一般不能直接剥夺其他线程已经持有的互斥锁。

### 7.4 处理策略总览

| 策略 | 时机 | 思路 |
|---|---|---|
| 预防 | 事前 | 破坏四个必要条件之一 |
| 避免 | 每次分配时 | 分配前判断是否仍安全（银行家算法） |
| 检测 | 运行后 | 允许死锁发生，定期查有没有环 |
| 解除 | 发现后 | 杀进程 / 抢资源 |

```text
预防：不让条件凑齐    避免：每笔分配先验安全
检测：出了事再查      解除：查到后处理
```

预防是全局性地改变资源申请规则，避免是在每次分配时做动态判断，二者时机不同。

### 7.5 死锁预防：破坏必要条件

互斥条件通常无法破坏（由资源本性决定），实际针对另外三个条件：

| 破坏对象 | 做法 | 代价 |
|---|---|---|
| 请求和保持 | 开始前一次性申请全部资源，要不全给要不全不给 | 资源利用率低，占着暂时不用的资源 |
| 不可抢占 | 申请不到新资源就释放已持有的，以后重来 | 不是所有资源可抢占（如打印机打到一半） |
| 循环等待 | 资源统一编号，所有进程按固定顺序申请 | 最常用、代价最小 |

「按序申请」是 Java 中「统一加锁顺序防死锁」的理论根据：所有线程都按 `lock1 → lock2` 的顺序申请锁，可以破坏循环等待环。

### 7.6 安全状态、不安全状态与死锁的区别

死锁避免不破坏必要条件，而是在每次分配前判断这次分出去系统是否仍安全。安全状态指存在某个执行顺序（安全序列，如 `<P1, P3, P2>`），让所有进程都能依次拿到资源并运行完成。

```text
死锁 ⇒ 一定不安全
不安全 ⇏ 已经死锁
```

不安全状态只是失去了「保证所有进程都能在各自最大需求下完成」的能力，是预警而不是事故；死锁是已经存在实际的循环等待。找不到安全序列不等于已经有进程陷入循环等待，判断实际死锁需要查看当前实际等待的请求与持有关系。

### 7.7 银行家算法

银行家算法用于死锁避免，思想是分配前先「假装分一次」，检查系统是否仍处于安全状态，安全才真正分配。

四个数据结构（各按同一资源顺序排列，输入维度一致、非负，且 `Max` 不小于 `Allocation`）：

| 结构 | 含义 |
|---|---|
| `Available` | 系统当前剩余可用资源 |
| `Max` | 每个进程最多需要的各类资源数 |
| `Allocation` | 已分配给每个进程的各类资源数 |
| `Need` | 每个进程还最多需要的各类资源数，`Need = Max − Allocation` |

`Need` 是未来还可能申请的上界，不是当前实际请求。处理一次资源请求 `Request`（进程 P 发起）的步骤：

1. 检查 `Request ≤ Need`：不能超过自身声明的最大需求，超了视为违约并拒绝。
2. 检查 `Request ≤ Available`：系统当前必须拿得出来，不够则让 P 等待。
3. 试分配：`Available −= Request`、`Allocation[P] += Request`、`Need[P] −= Request`。
4. 安全性检查：反复寻找 `Need ≤ 当前 Available` 的进程，假设它运行完成并归还全部资源，直到所有进程都能完成；找到安全序列则正式分配，中途找不下去则撤销试分配并让 P 等待。两道检查的先后顺序固定，语义不同、缺一不可。

下面的安全性检查只实现试分配后能否找到安全序列；`Work` 是 `Available` 的副本，模拟完成一项任务只把其当前占有量加回 `Work`，无需真的分配资源：

```python
def safe_sequence(available, allocation, maximum):
    work = list(available)
    remaining = list(range(len(allocation)))
    sequence = []
    while remaining:
        for index in remaining:
            need = [limit - held for limit, held
                    in zip(maximum[index], allocation[index])]
            if all(required <= free for required, free in zip(need, work)):
                for resource, held in enumerate(allocation[index]):
                    work[resource] += held
                sequence.append(index)
                remaining.remove(index)
                break
        else:
            return None
    return sequence
```

单类资源实验：总量 4，两个进程各持有 2、各自最大需要 3，此时 `Available = 0`，不存在安全序列；若两者当前都申请额外 1 且无法释放，就形成实际死锁；若两者都还没有发出请求，只能先判断为不安全。把总量改成 5 后 `Available = 1`，任一个进程模拟完成后释放当前持有的 2，另一个也能完成，从而存在安全序列。多资源情形要按列逐类判断 `Need ≤ Work`，不能用资源总和替代每类是否充足。

### 7.8 资源分配图与有环判断

资源分配图包含两类节点：进程 P 与资源 R，边方向为：`P → R` 是请求边（P 正在请求 R），`R → P` 是分配边（R 已分配给 P）。例如 `R1→P1、P1→R2、R2→P2、P2→R1` 表示 P1、P2 的循环等待。

```text
P → R：P 在请求 R（请求边）
R → P：R 已分配给 P（分配边）
```

| 资源情况 | 有环的结论 |
|---|---|
| 每类资源只有一个实例 | 存在环即可判定死锁 |
| 某类资源有多个实例 | 有环不一定死锁，环上进程可能等的是别人即将释放的实例 |

不能见环就判死锁，须先结合每类资源的实例数与剩余需求判断。

### 7.9 死锁检测与解除

死锁检测思路不预防也不避免，正常分配资源，在运行中通过资源分配图化简等方式检测，发现死锁后再解除：

```text
运行 → 可能产生死锁 → 检测 → 发现死锁 → 解除
```

解除方法包括：

1. 终止进程：杀掉一个或多个死锁进程使其释放资源，最简单直接，代价取决于被终止的是谁。
2. 抢占资源：从某些进程强行回收资源分给其他进程，需要决定抢谁的、抢什么、被抢者如何恢复以及是否回滚。

### 7.10 线程转储排死锁与统一加锁顺序

用线程转储排查死锁时，找出每个线程持有的锁与正在等待的锁，沿「线程 → 等待的锁 → 持有线程」画出有向关系；两个线程互相持有对方需要的锁时形成环，可通过统一锁顺序破坏该环。对多实例资源，资源分配图有环时仍需结合实例数与剩余需求判断，不能仅凭环下结论。

## 八、JUC 并发容器与线程协作

### 8.1 ConcurrentHashMap 与 HashMap

`HashMap` 本身不是线程安全的，多线程同时修改可能丢数据，JDK 7 及以前在扩容时还可能因链表迁移形成死循环。JUC 提供线程安全的 `ConcurrentHashMap`：

```java
ConcurrentHashMap<String, Integer> map = new ConcurrentHashMap<>();
map.put("java", 1);
map.get("java");
```

| 场景 | 选择 |
|---|---|
| 单线程或无并发 | `HashMap` |
| 多线程共享 Map | `ConcurrentHashMap` |

JDK 8 之后的 `ConcurrentHashMap` 采用 CAS 加对桶头节点加 `synchronized` 的方式实现细粒度并发控制。选择 Map 实现只解决映射本身的线程安全，不解决跨步骤业务逻辑的原子性。

### 8.2 单次映射原子操作与跨步骤不变量

并发 Map 的单次操作不能保护跨步骤业务逻辑：两个任务都读取键的计数 0、用闩锁保证两次读取完成后各自写回 1，两次读取与写入本身都通过线程安全的方法，最后仍只记一次。若只需递增单键计数，应调用 `counts.merge(key, 1, Integer::sum)`，让读取、合并、写回由一次 Map 调用完成。[ConcurrentHashMap API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html#merge(K,V,java.util.function.BiFunction))

需要同时改变两个键时，两次 `merge` 依然是两次操作；保护跨账户总额、缓存多条记录切换这类不变量，需要另外的锁、事务或单条聚合状态设计。把普通可变 `List` 放入 `ConcurrentHashMap`，只保护映射的发布与替换，之后多个线程共享并修改该 List 时仍要选用合适的数据结构或同步方法。`compute` 的回调应尽量短，不要在其中执行长时间外部请求或再次更新同一个 Map；测试时用同步点固定交错，不依靠固定 `sleep` 增大复现概率。

### 8.3 生产者-消费者模型与队列解耦

```text
生产者线程 → [ 任务1 任务2 任务3 ] → 消费者线程
```

没有队列时，生产者必须等消费者处理完才能继续，两边强耦合；有队列后，生产者只管放入、消费者只管取出，队列起解耦与缓冲作用，两边速度不必匹配。生产者负责生成数据或任务，消费者负责处理，队列暂存生产出来尚未消费的内容。该模型是理解 `BlockingQueue` 与线程池内部结构的共同基础。

### 8.4 BlockingQueue 的四类方法

`BlockingQueue` 是线程安全的队列，队列满时生产者可阻塞等待空位，队列空时消费者可阻塞等待新数据，从而封装了 `wait/notify` 的协作细节。

| 方法 | 队列满/空时的行为 | 说明 |
|---|---|---|
| `put(e)` | 阻塞等待空位 | 生产 |
| `take()` | 阻塞等待数据 | 消费 |
| `offer(e)` | 立即返回 `false` | 非阻塞生产，另有带超时重载 |
| `poll()` | 立即返回 `null` | 非阻塞消费，另有带超时重载 |

`put`/`take` 会等待，`offer`/`poll` 默认不等待；带超时的重载版本在等待指定时长后仍失败则放弃。需要「等对方」的语义时应使用 `put`/`take`，使用 `offer`/`poll` 起不到阻塞协调作用。

### 8.5 生产者-消费者示例

```java
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;

public class Demo {
    public static void main(String[] args) {
        BlockingQueue<Integer> queue = new ArrayBlockingQueue<>(5);

        Thread producer = new Thread(() -> {
            try {
                for (int i = 1; i <= 10; i++) {
                    queue.put(i);                    // 队列满则阻塞
                    System.out.println("生产：" + i);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();  // 恢复中断状态
            }
        });

        Thread consumer = new Thread(() -> {
            try {
                for (int i = 1; i <= 10; i++) {
                    int value = queue.take();        // 队列空则阻塞
                    System.out.println("消费：" + value);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });

        producer.start();
        consumer.start();
    }
}
```

`ArrayBlockingQueue<>(5)` 是有界队列；当消费速度慢于生产速度时队列填满，生产者在 `put(i)` 处阻塞，直至消费者 `take()` 腾出空位。

### 8.6 wait/notify 与 BlockingQueue 的关系

不使用 `BlockingQueue` 时，自己实现生产者-消费者需要 `synchronized` 配合 `wait()` 与 `notify()/notifyAll()`：消费者发现无数据则 `wait()`，生产者放入后 `notify()`；生产者发现队列已满则 `wait()`，消费者取走后 `notify()`。`wait/notify` 是底层线程协作思想，`BlockingQueue` 是封装好的高级并发工具；手工控制这些细节容易出错，例如把 `notify()` 写成在条件未变化时空唤醒，或漏掉中断后的状态恢复。

## 九、线程池

### 9.1 线程池的价值与任务/线程分离

每来一个任务就 `new Thread()` 会带来频繁的创建与销毁开销，线程过多还会造成内存占用上升、上下文切换频繁、CPU 调度压力增加，极端情况下资源耗尽。线程池提前准备一批可复用的工作线程，任务到来时提交给线程池，工作线程完成一个任务后不销毁而继续取下一个任务。

线程池的三个价值是复用线程、限制数量、统一管理（创建、复用、排队、回收、拒绝、工厂、调度）。使用线程池后，代码只描述「做什么」（任务），线程池决定「谁来做、什么时候做」，实现任务与线程的分离：

```java
ExecutorService pool = Executors.newFixedThreadPool(3);
pool.submit(() -> System.out.println(Thread.currentThread().getName()));
pool.shutdown();          // 不再接收新任务，等待已提交任务执行完成
```

`submit()` 不等于创建新线程，任务由池中的哪个线程执行由线程池决定；线程池用完不关闭时，非守护线程会让 JVM 不退出。

### 9.2 ExecutorService 与工厂方法

`ExecutorService` 是使用线程池的入口，`Executors` 提供若干工厂方法。`Executors.newFixedThreadPool(n)` 创建固定工作线程数的线程池，采用共享的无界 `LinkedBlockingQueue`，不提供队列容量与拒绝策略参数：

```java
ExecutorService pool = Executors.newFixedThreadPool(3);
```

因此仅固定工作线程数并不限制排队任务数：任务提交持续快于处理时会在无界队列中堆积，不能因线程数固定就认为任务数受到保护。需要确定容量与饱和行为时，应显式构造 `ThreadPoolExecutor`，配置有界队列与拒绝策略，并为调用方定义收到拒绝后的处理。[Java 21 Executors 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/Executors.html#newFixedThreadPool(int))

### 9.3 ThreadPoolExecutor 的七个核心参数

```java
new ThreadPoolExecutor(
    corePoolSize,        // 核心线程数：常驻工作线程
    maximumPoolSize,     // 最大线程数：核心线程 + 临时扩容线程
    keepAliveTime, unit, // 非核心空闲线程的存活时间
    workQueue,           // 任务队列，BlockingQueue<Runnable>
    threadFactory,       // 线程工厂
    handler              // 拒绝策略
);
```

| 参数 | 含义 |
|---|---|
| `corePoolSize` | 核心线程数 |
| `maximumPoolSize` | 最大线程数 |
| `keepAliveTime` + `unit` | 非核心空闲线程的存活时间 |
| `workQueue` | 任务队列 |
| `threadFactory` | 创建线程的方式 |
| `handler` | 拒绝策略 |

`workQueue` 是 `BlockingQueue<Runnable>`，是线程池内部生产者-消费者结构中的缓冲区；`threadFactory` 控制线程命名、优先级与守护属性；`handler` 在队列与线程数都达到上限时决定新任务的处置。

### 9.4 任务处理流程

以 `core = 2, max = 4, queue = 3` 为例，任务持续到来时的处理顺序：

```text
任务1、2 → 核心线程1、2
任务3、4、5 → 进入队列
任务6、7 → 队列已满，创建临时线程3、4
任务8 → 线程数达到 max，触发拒绝策略
```

```text
任务到来
  ↓ 核心线程未达 corePoolSize → 创建核心线程执行
  ↓ 核心线程已满、队列未满 → 进入任务队列
  ↓ 队列已满、线程数 < maximumPoolSize → 创建非核心线程执行
  ↓ 队列已满、线程数达到 maximumPoolSize → 执行拒绝策略
```

核心线程 → 任务队列 → 非核心线程 → 拒绝策略是固定顺序：队列满了才创建临时线程，不是先扩线程再入队。任务进入队列后仍需考虑执行器已经关闭等竞态。用无界队列时，仅调高最大线程数往往无法达到预想的扩容效果，因为队列不会满，`maximumPoolSize` 基本不生效。

### 9.5 四种拒绝策略

| 策略 | 行为 |
|---|---|
| `AbortPolicy`（默认） | 抛出 `RejectedExecutionException` |
| `CallerRunsPolicy` | 由提交任务的线程自己执行该任务，变相限流 |
| `DiscardPolicy` | 静默丢弃新任务 |
| `DiscardOldestPolicy` | 丢弃队列中最老的任务，再尝试提交 |

`CallerRunsPolicy` 在提交线程运行任务，会改变调用者的响应时延，是一种反压手段而非异步执行。

### 9.6 队列类型对扩容与饱和行为的影响

`workQueue` 的类型直接决定 `maximumPoolSize` 是否生效：

- 无界队列（如默认 `LinkedBlockingQueue`）永不填满，线程数最多到 `corePoolSize`，多余任务全部排队，存在内存耗尽风险。
- 有界队列（如 `ArrayBlockingQueue(capacity)`）填满后才会创建非核心线程，达到 `maximumPoolSize` 后触发拒绝策略，适合需要明确容量与饱和行为的场景。
- 同步移交队列（`SynchronousQueue`）不存储任务，每个任务必须直接交给线程，通常配合较大的 `maximumPoolSize`。

队列容量、最大线程数与拒绝策略是三种不同的约束：固定线程数不等于固定任务数，队列容量不等于线程上限，拒绝策略定义的是饱和后的行为。

### 9.7 线程池饱和时序实验

对显式配置的 `ThreadPoolExecutor`，可用一个 `CountDownLatch` 让工作线程等在确定的位置，从而固定观察饱和时序：把核心数设为 1、最大数设为 2、队列容量设为 1，提交 4 个阻塞任务。前三个任务分别占据核心线程、队列与额外线程，第四个任务触发拒绝。最后释放闩锁并关闭执行器。

实验用闩锁或栅栏把线程推到指定步骤再决定是否释放，避免用固定 `sleep` 推断任务一定已开始；若改用 `CallerRunsPolicy`，提交线程会运行任务，须注意调用者时延随之变化。该实验把「核心线程 → 队列 → 非核心线程 → 拒绝」的顺序变成可重复观察的时序，而不是依赖调度偶然性。

### 9.8 线程池与 BlockingQueue 的生产者-消费者结构

线程池内部就是生产者-消费者模型：`execute(task)` / `submit(task)` 的调用者是生产者，工作线程（Worker）是消费者，中间是构造参数里的 `BlockingQueue<Runnable> workQueue`。

```text
提交任务的线程（生产者）
   ↓
BlockingQueue<Runnable>（缓冲区）
   ↓
工作线程1、工作线程2、工作线程3（消费者）
```

`Executors.newFixedThreadPool()` 等工厂方法本质也是拼装这些参数；实际开发推荐手动 `new ThreadPoolExecutor(...)`，使线程数、队列容量、命名与拒绝策略都可控。

## 十、Future 与异步编程模型

### 10.1 Runnable、Callable 与 Future

| 接口 | 返回值 | 抛出异常 | 用途 |
|---|---|---|---|
| `Runnable` | 无 | 不能抛受检异常 | 单纯执行 |
| `Callable<V>` | 有 | 可以抛异常 | 需要结果的任务 |

`Future` 是「未来结果的凭证」，不代表结果本身：

```java
Future<Integer> future = pool.submit(() -> { Thread.sleep(2000); return 100; });
System.out.println("主线程先做别的");   // submit 不阻塞
Integer result = future.get();          // 需要结果时才阻塞
```

```java
Callable<Integer> task = () -> 1 + 2;
Future<Integer> future = pool.submit(task);
Integer result = future.get();
```

`Callable` 定义有返回值的任务，`Future` 保存未来的结果，`get()` 取出最终结果。

### 10.2 Future 常用方法与 get 的阻塞语义

| 方法 | 作用 |
|---|---|
| `get()` | 取结果，任务未完成则阻塞，另有超时重载 |
| `isDone()` | 判断任务是否完成 |
| `cancel(true)` | 尝试取消，`true` 表示允许中断正在运行的任务，不保证一定终止 |
| `isCancelled()` | 判断任务是否已被取消 |

`submit()` 通常不等待任务完成，阻塞发生在 `get()`。`Future.cancel(true)` 通过中断请求协作式取消，任务若不响应中断就不会停止；`cancel(true)` 不是强制杀死任务。该中断语义属于 `Future`，不能直接套用到 `CompletableFuture`（见 11.7）。

### 10.3 同步与异步

同步执行指调用后必须等待结果才能继续；异步执行指任务交给其他执行者，当前线程不必立即等待结果，而是把等待推迟到真正需要结果的时刻，不是「永远不等待」。

```java
Future<Integer> future = pool.submit(() -> calculate());
System.out.println("先做其他事情");
Integer result = future.get();   // 等待推迟到此处
```

多线程关注的是执行机制（是否有多个线程参与），异步关注的是编程模式（调用者是否立即等结果）。两者经常一起出现，但不是同一个概念，单线程事件循环同样可以实现异步。

### 10.4 后端异步场景与耗时对比

一个请求包含三个互不依赖的任务：查库 500 ms、调远程接口 1000 ms、读文件 300 ms。同步串行执行约需 `500 + 1000 + 300 = 1800 ms`；并行执行后理论总耗时接近最慢任务约 1000 ms，实际耗时还受线程调度、I/O 与网络影响。

```text
数据库查询 ─────────┐
远程接口 ───────────┼──> 汇总结果
文件读取 ───────────┘
```

后端常见异步场景包括发送邮件与短信、写日志、文件上传与处理、调用第三方 API、消息队列处理、并行查询多个服务、后台任务。用户注册后「立即返回注册成功、邮件由后台线程发送」是典型异步流程。直接使用 `new Thread(...)` 也能实现异步，但不便于统一控制线程数量与生命周期，后端通常采用线程池加任务的模型。

## 十一、CompletableFuture

### 11.1 Future 的局限与 CompletableFuture 定位

`Future` 表达异步结果的方式较被动，只能 `get()` 阻塞获取，面对「任务 A 完成 → 加工结果 → 再执行 B → 再执行 C」这类依赖链写起来很别扭。`Future` 更像「以后自己来取」，`CompletableFuture` 更像「结果出来后自动继续下一步」。Java 8 引入的 `CompletableFuture` 支持执行异步任务、获取结果、串联与合并多个任务、处理异常、注册完成回调。

### 11.2 异步任务创建 runAsync / supplyAsync

```java
CompletableFuture.runAsync(() -> System.out.println("无返回值"));       // Runnable 型
CompletableFuture<Integer> f = CompletableFuture.supplyAsync(() -> 100); // Callable 型
```

`runAsync()` 接收 `Runnable`，异步执行且无返回值；`supplyAsync()` 接收 `Supplier`，异步执行并返回结果。

### 11.3 结果处理三方法 thenApply / thenAccept / thenRun

```java
CompletableFuture
    .supplyAsync(() -> 10)
    .thenApply(x -> x * 2)        // 10 → 20
    .thenApply(x -> x + 5)        // 20 → 25
    .thenAccept(System.out::println);  // 消费 25
```

| 方法 | 接收前面结果 | 返回新结果 |
|---|---|---|
| `thenApply` | 是 | 是（加工） |
| `thenAccept` | 是 | 否（消费） |
| `thenRun` | 否 | 否（只在乎完成） |

`thenApply` 有输入有输出，`thenAccept` 有输入无输出，`thenRun` 无输入无输出；常见用途分别是转换、打印/保存/发送、完成通知。

### 11.4 任务链、合并与异常兜底

```java
// 两个互不依赖的任务并行，都完成后合并
userFuture.thenCombine(orderFuture, (user, order) -> user + " " + order);

// 等多个任务全部完成，返回 CompletableFuture<Void>
CompletableFuture.allOf(f1, f2, f3);

// 异常兜底：出错时返回备用值
CompletableFuture.supplyAsync(() -> 1 / 0)
                 .exceptionally(ex -> 0);
```

`thenCombine()` 在两个互不依赖的任务都完成后把结果合并；`allOf()` 只等待全部完成，返回 `CompletableFuture<Void>`，不会把各任务结果组合成集合，各结果需分别获取；`exceptionally()` 在前序任务抛异常时提供备用值。

### 11.5 默认线程池与显式执行器

不指定线程池时，`supplyAsync` / `runAsync` 使用 `ForkJoinPool.commonPool()`：

```java
CompletableFuture.supplyAsync(() -> 100);
```

后端项目通常显式传入自定义线程池，以控制线程数量、线程命名、资源隔离、队列容量与拒绝策略：

```java
ExecutorService executor = Executors.newFixedThreadPool(4);
CompletableFuture<Integer> future =
        CompletableFuture.supplyAsync(() -> 100, executor);
```

不指定线程池时可能与别的代码争抢 commonPool 的线程。

### 11.6 join/get 与回调执行线程

`join()` 与 `get()` 都能取结果：`get()` 抛受检异常需要 `try-catch`，`join()` 抛非受检异常（如 `CancellationException`），链式代码更简洁。

```java
String r = future.join();
```

非 Async 的后续阶段可能由完成前序阶段的线程运行，也可能由触发完成处理的线程运行，回调线程不由方法名决定。需要明确隔离阻塞工作时，应使用指定执行器的 `thenApplyAsync` 等 Async 形式，而不是从方法名推断实际线程。

### 11.7 取消语义与底层任务继续运行

对 `CompletableFuture`，`cancel(true)` 使结果进入取消状态，`join()` 抛出 `CancellationException`，但参数 `true` 不用于中断正在运行的底层任务，与 `Future.cancel(true)` 的中断含义不同。即使等待端马上观察到取消，后台任务仍可能继续执行外部操作。需要停止时，应为实际执行任务设计取消协作，并对无法取消的副作用采用幂等或补偿。[Java 21 CompletableFuture 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html#cancel(boolean))

下面的可运行对照用两个闩锁明确任务开始与继续的时机，避免用固定 `sleep` 猜测取消是否发生。等待方观察到取消后释放 `release`，工作线程仍能执行到 `completedWork.countDown()`，说明结果取消不等于底层任务终止：

```java
import java.util.concurrent.*;

public class CancelProbe {
    public static void main(String[] args) throws Exception {
        var executor = Executors.newSingleThreadExecutor();
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var completedWork = new CountDownLatch(1);
        try {
            var result = CompletableFuture.runAsync(() -> {
                started.countDown();
                try {
                    release.await();
                    completedWork.countDown();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, executor);

            if (!started.await(3, TimeUnit.SECONDS)) throw new AssertionError("not started");
            if (!result.cancel(true)) throw new AssertionError("cancel failed");
            try {
                result.join();
                throw new AssertionError("expected cancellation");
            } catch (CancellationException expected) {
                // 等待方观察到取消。
            }

            release.countDown();
            if (!completedWork.await(3, TimeUnit.SECONDS)) {
                throw new AssertionError("worker did not finish");
            }
        } finally {
            release.countDown();
            executor.shutdownNow();
        }
    }
}
```

## 十二、ThreadLocal

### 12.1 存储结构：Thread、ThreadLocalMap 与弱引用 key

每个 `Thread` 实例持有一个 `ThreadLocalMap`；该 map 的 key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离的值。`ThreadLocal` 本身不是「维护 map 的线程」，它只是访问当前线程 map 的入口：`get()` / `set()` 先取得当前线程，再操作该线程持有的 `ThreadLocalMap`，以 `ThreadLocal` 实例本身作为 key 存取条目。

```text
Thread 实例
   └── ThreadLocalMap
         ├── Entry(ThreadLocal<?> key 弱引用, Object value 强引用) → 当前线程的值
         └── Entry(ThreadLocal<?> key 弱引用, Object value 强引用) → …
```

每个线程看到的是自己 map 中的 value，因此 `ThreadLocal` 提供线程隔离：同一 `ThreadLocal` 对象在不同线程中关联不同的值。key 使用弱引用，使得 `ThreadLocal` 对象在外部不再被强引用时可以被 GC 回收；value 是强引用，这是内存泄漏分析的起点。

### 12.2 弱引用 key 与内存泄漏机制

当 `ThreadLocal` 对象被 GC 回收后，map 中出现 key 为 `null` 而 value 仍被强引用的 Entry；若线程长期存活且不触发 map 的清理，这些 value 无法被回收，形成内存泄漏。`ThreadLocalMap` 在 `get()` / `set()` / `remove()` 时会顺带清理 key 为 `null` 的陈旧 Entry，但仅依赖这种被动清理不可靠。

线程池场景风险最高：工作线程被复用且长期不销毁，任务结束后若不调用 `remove()`，上一任务写入的 value 会一直留在该线程的 map 中，既占用内存，又会被下一任务通过同一 `ThreadLocal` 读到，造成数据串用与敏感信息泄露。因此请求或任务结束时必须 `remove()`，清理应置于 `finally`。

```java
try {
    USER.set(currentUser);
    // 业务逻辑中从 ThreadLocal 读取用户信息
} finally {
    USER.remove();   // 线程复用前必须清理
}
```

### 12.3 单线程执行器上的 ThreadLocal 残留验证

单线程执行器复用同一个工作线程，可以直接观察残留：第一次任务写入后不 `remove()`，第二次任务在同一线程中仍能读到该值。

```java
import java.util.concurrent.*;

public class ThreadLocalLeakProbe {
    static final ThreadLocal<String> USER = new ThreadLocal<>();

    public static void main(String[] args) throws Exception {
        var executor = Executors.newSingleThreadExecutor();
        executor.submit(() -> USER.set("用户A")).get();   // 第一次任务写入后未清理
        String seen = executor.submit(USER::get).get();  // 第二次任务复用同一线程
        System.out.println(seen);                        // 输出「用户A」，发生数据串用
        executor.shutdown();
    }
}
```

两次 `submit` 由同一个工作线程执行，第二次任务的 `get()` 命中第一次任务留下的 Entry，读到「用户A」。该现象同时说明：线程复用使 value 的生命周期超出单次任务，`ThreadLocal` 的弱引用 key 只解决 `ThreadLocal` 对象本身的回收，不会自动清除 value；把清理责任交给「线程结束」在线程池中不成立，必须在任务边界显式 `remove()`。若把第一次任务改为 `try/finally` 中调用 `remove()`，第二次任务的 `get()` 将返回 `null`，不再串用。

### 12.4 Spring MVC 拦截器中的 ThreadLocal 与 token 续期

Spring MVC 的 `HandlerInterceptor` 位于 Controller 之前，通过实现接口并在 `WebMvcConfigurer#addInterceptors` 中注册；把每个 Controller 都要做的登录校验抽到拦截器是典型的横切逻辑解耦。拦截器需要配置放行路径（登录、验证码等无需登录即可访问的接口），并把用户信息存入 `ThreadLocal` 供 Controller 读取，请求结束时清理以避免线程复用导致信息残留与泄露。隐藏敏感信息应在存入 session / Redis 之前完成，通过 DTO 限定传输字段，而不直接使用数据库映射实体。

session 由服务端（Tomcat）保存，多台 Tomcat 无法共享 session 空间，这是集群下的核心缺陷。改用 Redis 时，不用手机号直接作 key，而是生成随机 `token` 作为登录令牌返回前端，用户对象以 `Hash` 结构存入 Redis 并设置有效期（课程取 30 分钟，与原 session 默认有效期一致），前端后续请求携带该 token。

双层拦截器解决 token 续期：拦截器 1 拦截所有请求，取 token 查 Redis、写入 `ThreadLocal` 并刷新有效期；拦截器 2 只检查 `ThreadLocal` 决定是否放行。这样即使某些路径被放行，只要请求携带 token 仍会触发续期。用户对象存入 `ThreadLocal` 后，请求结束仍需清理，避免 Tomcat 工作线程复用时把上一请求的用户信息带到下一请求。

## 十三、并发相关的 Spring Boot 线程模型

### 13.1 三类线程

Spring Boot 加 Tomcat 应用中并发请求涉及的线程可以分为三类：Tomcat 工作线程处理 HTTP 请求；业务线程（自定义线程池）执行异步逻辑；JVM 内部线程负责 GC、JIT 等运行时任务。Tomcat 通过线程池处理并发请求，Connector 负责网络通信与请求解析，Container 管理 Servlet 并处理请求。

### 13.2 单例 Bean 与成员变量的线程共享

多线程执行同一方法时，每线程创建独立栈帧，局部变量表、操作数栈、动态链接与方法返回信息各自独立，方法代码共享、参数每调用独立。成员变量与 Spring 默认单例 Bean 被所有线程共享，这是单例 Bean 并发安全问题的根源：无状态单例 Bean 天然线程安全，含有可变成员变量的单例 Bean 在并发请求下需要同步或使用线程封闭（如 `ThreadLocal`）保护。

## 修订记录

| 序 | 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|---|
| 1 | 增量 `1114.md`：「每个 Thread 内部有 ThreadLocalMap，ThreadLocal 作为 key」之后又写「Thread 是 key」；且把 `ThreadLocal` 描述成「维护 map 的线程」 | 同段前后矛盾，key 归属错误；`ThreadLocal` 不是持有 map 的线程 | 每个 `Thread` 实例持有一个 `ThreadLocalMap`；map 的 key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离的值；`ThreadLocal` 只是访问当前线程 map 的入口 | JDK `Thread` / `ThreadLocal` / `ThreadLocalMap` 源码；`增量知识点.md`「二、黑马点评项目 → ThreadLocal 原理」审校结论 |
| 2 | `12-锁、死锁与 Java 内存模型.md` 多处把 happens-before 规则列为「六条常用规则」，仅含程序次序、volatile、锁、线程启动、线程终止、传递性 | 规则数不完整，缺线程中断规则与对象终结规则 | 补全为八条：程序次序、管程锁定、volatile 变量、线程启动、线程终止、线程中断、对象终结、传递性，并分别给出准确内容 | [JLS §17.4.5](https://docs.oracle.com/javase/specs/jls/se26/html/jls-17.html#jls-17.4.5)、JSR-133 内存模型规范 |
| 3 | 多处写「volatile 会把变量立即刷新到主内存」「volatile 变量永远直接从物理主内存读取」，并以「刷回主内存 / 读主内存」推导可见性 | 把 JMM 的语言级语义机械等价为物理内存访问；「工作内存」被等同于 CPU 缓存或寄存器 | 改为 happens-before 语义表述：volatile 写 happens-before 后续对同一变量的读，主内存/工作内存是抽象概念，不等同于 L1/L2/L3 缓存、寄存器或物理内存 | [JLS §17.4.5](https://docs.oracle.com/javase/specs/jls/se26/html/jls-17.html#jls-17.4.5)；`12` 号「审校：用 happens-before 解释可见性」 |
| 4 | `13` 号归档先介绍 `Future.cancel(true)` 的中断含义，正文多处笼统写「`cancel(true)` 表示允许中断正在运行的任务」，未区分 `CompletableFuture` | 误把 `Future` 的中断语义套到 `CompletableFuture`；后者取消结果但不中断底层任务 | 分别表述：`Future.cancel(true)` 通过中断请求协作取消；`CompletableFuture.cancel(true)` 仅使结果进入取消状态，参数不用于中断底层任务，等待端观察到取消后底层任务仍可继续，需取消协作与幂等/补偿 | [Java 21 CompletableFuture 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html#cancel(boolean))；`13` 号 `CancelProbe` 可运行对照实验 |
| 5 | 原笔记用 `Need = Max - Allocation` 判断「试分配后能否找到安全序列」，并把它作为死锁是否发生的判断 | 该过程是银行家算法的安全性检查，不是死锁检测；找不到安全序列只能说明系统进入不安全状态，不能推出已存在循环等待 | 区分安全性检查与死锁检测：安全性检查基于未来最大需求 `Need` 与 `Work` 副本判断是否存在安全序列；实际死锁需查看当前实际等待的请求与持有关系；补充「死锁 ⇒ 一定不安全，不安全 ⇏ 已经死锁」与总量 4/总量 5 的对照实验 | `12` 号「审校：银行家算法的安全性检查与死锁检测」及安全性检查代码 |
| 6 | 以「刷回主内存 / 读主内存」加源码顺序推导 `data = 100` 必然可见，未考虑其他线程写同一普通字段 | 该推导依赖物理内存模型而非同步关系，且忽略了同一普通字段存在其他写入者时的数据竞争 | 用程序次序规则、volatile 写读到后续读的关系与传递性建立完整 happens-before 链；指出若还有其他线程写同一普通字段须另行分析数据竞争，无同步关系时看到 `ready == true` 推不出 `data == 100` | [JLS §17.4.5](https://docs.oracle.com/javase/specs/jls/se26/html/jls-17.html#jls-17.4.5)；`12` 号「审校：用 happens-before 解释可见性」 |
