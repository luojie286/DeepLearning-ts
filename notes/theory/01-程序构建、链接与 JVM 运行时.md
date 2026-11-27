---
title: 程序构建、链接与 JVM 运行时
domain: theory
tags: [jvm, compiler, linker, runtime]
priority: high
---

# 程序构建、链接与 JVM 运行时

> 覆盖范围：从 C/C++ 源码经预处理、编译、汇编、链接生成可执行文件，到 Java 类的加载连接与初始化、字节码与栈帧，再到这些机制在 JVM 运行时数据区与后端现象中的对应关系。

## 一、从源码到可执行文件的四步构建流程

### 1.1 四步流程与中间产物

`gcc -o hello hello.c` 一条命令内部依次调用四个程序，产生三个中间文件，最终得到可执行文件。

```text
hello.c
  │ ① 预处理（cpp）
  ↓   展开 #include、#define，处理条件编译，删注释
hello.i    （预处理后的完整源码）
  │ ② 编译（cc1）
  ↓   语法/语义分析、优化，翻译成汇编
hello.s    （汇编代码，人类可读）
  │ ③ 汇编（as）
  ↓   逐条翻译成机器指令
hello.o    （目标文件，含机器码，但地址未定）
  │ ④ 链接（ld）
  ↓   与库函数合并、重定位地址
hello      （可执行文件）
```

| 步骤 | 工具 | 输入 → 输出 | 处理内容 |
|---|---|---|---|
| 预处理 | `cpp` | `.c` → `.i` | 展开头文件与宏、条件编译、去注释 |
| 编译 | `cc1` | `.i` → `.s` | 语法/语义分析与优化，生成汇编 |
| 汇编 | `as` | `.s` → `.o` | 汇编翻译为机器码，生成可重定位目标文件 |
| 链接 | `ld` | `.o` + 库 → 可执行 | 合并目标文件与库，完成符号解析与地址重定位 |

单步观察对应的命令：

```bash
gcc -E hello.c -o hello.i     # 只执行预处理
gcc -S hello.c -o hello.s     # 只执行到编译，产出汇编
gcc -c hello.c -o hello.o     # 只执行到汇编，产出目标文件
gcc -o hello hello.o          # 只执行链接
```

目标文件 `.o` 中的地址尚未确定、外部库函数尚未合并，不能直接运行，必须经过链接。`-o` 之后的参数是输出文件名；`gcc -o hello hello.c` 中 `hello` 是产物、`hello.c` 是输入。

### 1.2 链接：与库函数合并

目标文件里只记录了对外部符号的调用，不含有该符号的实现。以 `printf` 为例，`hello.o` 中存在对 `printf` 的引用，链接器在 C 标准库中定位其实现，把相应代码或引用合并进产物，并修正所有外部地址，得到完整的可执行文件。"与 C 函数链接"指的就是把用户代码中对 `printf` 等符号的调用与标准库中的实现绑定。

| 库类型 | 链接行为 | 产物特征 |
|---|---|---|
| 静态库（Unix `.a`，Windows `.lib`） | 库中被引用的代码直接复制进可执行文件 | 体积大，运行时不依赖外部库文件 |
| 动态库（Unix `.so`，Windows `.dll`） | 只记录引用，运行时由动态链接器加载 | 体积小，运行时需要对应的共享库 |

### 1.3 链接期常见错误

```text
undefined reference to `xxx'
```

该错误表示符号未找到：函数已声明、调用点也正确，但链接时未提供实现。常见原因有四类：

1. 写了函数声明但缺少定义。
2. 未链接对应的库，例如使用数学函数时需要 `-lm`。
3. 函数名拼写不一致，或 C/C++ 混编时缺少 `extern "C"`，导致符号名修饰不匹配。
4. 多源文件构建时，未把某个 `.o` 或 `.c` 交给链接器。

```text
multiple definition of `xxx'
```

该错误表示符号被定义多次，最常见的原因是在头文件中写入了函数体，导致每个包含该头文件的 `.c` 都生成一份定义。

`undefined reference` 属于链接期错误，编译器不会报告出错行号；语法错误属于编译期错误。两者定位方向不同：链接期错误要检查实现、库与 `-l` 选项，编译期错误要检查源码本身。

### 1.4 优化级别

`gcc` 通过 `-O` 控制优化级别：

| 选项 | 含义 |
|---|---|
| `-O0` | 不优化，默认级别，便于调试 |
| `-O1` / `-O2` / `-O3` | 逐级加强优化 |
| `-Os` | 优化产物体积 |
| `-Og` | 兼顾调试体验的优化 |

常见的优化动作包括常量折叠、循环展开、函数内联、死代码消除与寄存器分配。优化会重排与内联代码，在 `-O2` / `-O3` 下断点位置与源码行可能不再对应，需要精确调试时使用 `-O0 -g`。优化级别不改变算法复杂度，`-O3` 无法把 `O(n²)` 的算法变成更低复杂度。

### 1.5 编译期错误、链接期错误与运行时错误的区分

以 C++ 为例：声明并调用 `int add(int, int)`，只编译调用方可得到目标文件，编译通过说明编译器已掌握函数签名；随后只链接调用方，会记录未定义符号；把实现文件的目标文件加入链接后，可执行程序能够运行；再把定义中的参数类型改为不同类型，声明与定义仍无法互相匹配，这与 C++ 的名字修饰（name mangling）把参数类型编入符号名有关。该对照可用来定位"包含了头文件仍然找不到实现"一类问题。

Java 侧的对照路径不同：编译一个调用依赖类的方法后，从运行路径中移开依赖类的 `.class` 文件，会在加载或解析阶段失败；若类文件可找到但静态初始化抛出异常，则诊断路径落在初始化阶段。两类问题分别对应类路径与二进制版本检查、依赖解析结果检查和初始化栈检查。

方法调用的运行时证据通常来自线程栈。递归调用反复出现时，终止条件与输入规模是首先影响栈深度的因素。调用栈长不代表堆对象很多，堆占用高也不必然存在递归，线程转储、堆检查与构建日志分别观察不同对象。使用 `javap -c` 时应关注指令引用的字段或方法签名，不能把执行了几条字节码等同于是否原子。

## 二、Java 类的加载、连接与初始化

### 2.1 五个阶段

`.class` 进入 JVM 到可以被程序使用，经历加载 → 验证 → 准备 → 解析 → 初始化。其中验证、准备、解析合称连接（Linking）。

```text
加载 Loading
    ↓
连接 Linking ── 验证 Verification
             ├─ 准备 Preparation
             └─ 解析 Resolution
    ↓
初始化 Initialization
```

| 阶段 | 处理内容 |
|---|---|
| 加载 | 找到类的二进制字节码，转换成 JVM 内部的运行时数据结构，生成表示该类型的 `Class` 对象 |
| 验证 | 检查 `.class` 是否合法安全：文件格式、元数据、字节码、符号引用 |
| 准备 | 为类变量（`static` 字段）分配存储并设置为类型默认值 |
| 解析 | 把运行时常量池中的符号引用转换为直接引用 |
| 初始化 | 执行静态变量显式赋值与 `static {}` 块，即类初始化方法 `<clinit>()` |

`Class` 对象与实例对象是两回事：`User.class` 是类的运行时类型信息，`new User()` 才创建对象。类加载、类初始化与创建对象发生在不同的时机；`User.class` 形式的类字面量只取得类信息，不创建对象，也不触发初始化。

### 2.2 加载

加载阶段完成三件事：

1. 通过类的全限定名找到对应的二进制字节流（`.class` 文件）。
2. 把字节流中的静态存储结构转换为方法区中的运行时数据结构。
3. 生成 `java.lang.Class` 对象，作为程序访问该类元数据的入口。

加载由类加载器完成；一个类由其全限定名与加载它的类加载器共同确定身份，同一个类文件被不同类加载器加载得到的类型并不相同。

### 2.3 验证

验证阶段确保 `.class` 文件的字节流不会破坏虚拟机安全，检查内容包括文件格式是否正确、元数据是否符合 Java 语言约束、字节码是否合法、操作数栈与局部变量类型是否匹配，以及符号引用能否被正确解析。验证是连接阶段的第一个子阶段，可能触发其他类的加载，但不需要执行任何 Java 方法代码。

### 2.4 准备与 `ConstantValue` 的归属

准备阶段为类变量分配存储并设置为类型默认值（零值），不执行任何 Java 代码；显式初始化器在初始化阶段执行，不属于准备阶段。

```java
static int a = 10;
static String name = "Jack";
```

| 阶段 | `a` | `name` |
|---|---|---|
| 准备 | `0` | `null` |
| 初始化 | `10` | `"Jack"` |

实例变量不在此阶段分配内存，它随对象一起在堆中分配。

带 `ConstantValue` 属性的静态常量是容易混淆的一点。按 JVM 规范，准备阶段一律只设置类型默认值；读取静态字段的 `ConstantValue` 并赋值属于**初始化**流程：JVMS §5.5 的初始化步骤中，JVM 先按 `ClassFile` 结构里字段出现的顺序，为每个带 `ConstantValue` 属性的 `static final` 字段赋常量值，随后才调用该类的 `<clinit>()`。因此 `ConstantValue` 的赋值不是准备阶段的例外，而是初始化阶段中先于 `<clinit>()` 的一步。

`static final` 也不必然是编译期常量。只有类型为基本类型或 `String`、且由常量表达式（字面量、其他常量变量、常量表达式运算）直接赋值时，`javac` 才把它认定为常量变量并生成 `ConstantValue` 属性；下面的写法都不会生成 `ConstantValue`，其赋值在 `<clinit>()` 中执行：

```java
static final Integer BOXED = 42;              // 包装类型，涉及自动装箱
static final String S = new String("x");      // 对象创建表达式
static final int X = compute();               // 方法调用结果
```

编译期常量会被 `javac` 内联到调用方（常量传播），调用方字节码中直接使用字面量而不引用该字段，因此访问编译期常量不触发定义类的初始化；访问非编译期常量的静态字段通过 `getstatic` / `putstatic` 完成，会触发类初始化。

最小复现实验：

```java
class Probe {
    static final int CONST = 42;
    static final Integer BOXED = 42;
    static { System.out.println("initialized"); }
}
public class Main {
    public static void main(String[] args) {
        System.out.println(Probe.CONST);
        System.out.println(Probe.BOXED);
    }
}
```

存为 `Main.java`，在实验目录执行 `javac Main.java`。用 `javap -c Main` 对比两个访问：前者可能直接使用字面量，后者访问静态字段。用 `java Main` 运行时，先打印 `42`，随后打印初始化标记 `initialized`，最后打印第二个 `42`。该实验能观察常量读取是否触发初始化；原文对 `javap` 输出用了"可能"的表述，具体指令形式随编译器版本与代码生成策略而变，阶段定义本身由 JVMS 给出。

官方文档：[JVMS §4.7.2 ConstantValue](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.2) · [JVMS §5.4.2 与 §5.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.5)

### 2.5 解析

解析把运行时常量池中的符号引用转换为直接引用。`.class` 的常量池里记录的是名字形式的引用，例如 `com.example.User` 或 `com/example/User.getName:()Ljava/lang/String;`，并不包含目标在内存中的实际位置；解析把它定位到运行时真正对应的类、字段或方法，得到能直接定位目标的指针、偏移量或句柄。

解析的具体时机由 JVM 实现选择：可以在验证阶段一次性完成（静态解析），也可以推迟到某条指令首次使用该符号引用时才进行（延迟解析）。因此某个符号引用的解析错误可能到首次使用时才抛出。解析与类加载中的"解析阶段"是同一概念在栈帧动态链接中的对应物。

### 2.6 初始化与 `<clinit>()`

初始化阶段执行静态变量的显式赋值与 `static {}` 静态代码块。编译器按它们在源码中出现的顺序收集到类初始化方法 `<clinit>()` 中：

```java
class Test {
    static int a = 10;
    static { System.out.println(a); a = 20; }   // 打印 10，然后 a=20
    static int b = 30;
}
// 逻辑上：<clinit>() { a = 10; 打印 a; a = 20; b = 30; }  → 最终 a=20, b=30
```

`<clinit>()` 由编译器自动生成，没有参数与返回值，不是 Java 源码方法，不能被调用；它由 JVM 在初始化阶段调用一次。编译器会保证子类的 `<clinit>()` 执行前其父类的初始化已经完成。

`<clinit>()` 与 `<init>()` 的区分：`<init>()` 是对象构造器，随每次 `new` 执行；`<clinit>()` 是类初始化方法，只执行一次。

### 2.7 初始化顺序与父类优先

静态变量赋值与静态代码块按源码出现顺序混合执行，不是"先所有变量、后所有块"。父类优先于子类：

```java
class Parent { static { System.out.println("Parent"); } }
class Child extends Parent { static { System.out.println("Child"); } }
new Child();   // 输出：Parent 然后 Child
```

按 JVMS §5.5，初始化一个类会先初始化其超类，以及声明了 default 方法的父接口；初始化一个接口不要求先初始化其父接口。同一个类加载器下，一个类只初始化一次，JVM 通过初始化锁保证多线程并发请求时 `<clinit>()` 只被执行一次，其他线程阻塞等待。

### 2.8 静态代码块、普通代码块与构造方法

```java
class User {
    static { System.out.println("静态代码块"); }   // 类初始化时执行，只一次
    {        System.out.println("普通代码块"); }   // 每次 new 都执行
    User() { System.out.println("构造方法"); }     // 每次 new 都执行
}
```

连续 `new User()` 两次的输出：

```text
静态代码块
普通代码块
构造方法
普通代码块
构造方法
```

| 代码块 | 执行时机 | 执行次数 |
|---|---|---|
| `static {}` | 类初始化阶段 | 同一类加载器下一次 |
| `{}` | 每次创建对象 | 每次 |
| 构造方法 | 每次创建对象 | 每次 |

普通代码块在编译后并入构造器，位于 `super()` 调用之后、构造器其余语句之前，与构造方法一起构成对象初始化路径。

### 2.9 类初始化的触发与不触发

按 JVMS §5.5，类或接口在下列任一情形**首次发生前**被初始化：创建该类的实例；调用该类声明的静态方法；对该类声明的静态字段赋值；使用该类的静态字段且该字段不是常量变量；执行顶层类内词法嵌套的 `assert` 语句。反射调用（如 `Class.forName`）以及把某类指定为 JVM 启动时的初始类，也会触发初始化。

以下被动引用不触发类初始化：

- 通过子类引用父类定义的静态字段，只初始化父类，不初始化子类。
- 定义该类的数组，如 `User[] arr = new User[10];`，不触发 `User` 的初始化。
- 访问编译期常量，因为 `javac` 已把值内联到调用方。
- 取得类字面量 `User.class`，只得到 `Class` 对象。

### 2.10 三类类加载相关异常的区分

将 `NoClassDefFoundError` 一律解释为"类初始化失败"只覆盖了一种原因。三组实验可区分不同根因：

1. 用 `Class.forName` 主动请求一个不存在的类名，得到 `ClassNotFoundException`。
2. 在两个源类都可用时编译，再只在临时运行目录中移走被引用类的 `.class`。执行实际需要它的方法时，得到 `NoClassDefFoundError`，根因是运行时缺依赖。
3. 用非初始化形式 `Class.forName(name, false, loader)` 可以拿到类；首次主动初始化时，静态初始化逻辑抛 `IllegalStateException`，外部观察到 `ExceptionInInitializerError`；用同一加载器再次请求初始化时，则得到 `NoClassDefFoundError`。

排查 `NoClassDefFoundError` 应首先查看第一次失败的栈、缺失的类名和异常原因，再区分构建类路径与运行类路径不一致、以及静态初始化故障这两类情形；只在后续日志中看到该错误，不能据此认定 JAR 一定不存在。上述观察针对同一个 JVM 中的同一类与同一类加载器。

官方文档：[JVMS §5.3、§5.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html)

## 三、javac 与字节码

### 3.1 从源码到机器指令

```text
.java 源代码
   ↓ javac
.class 字节码（栈式指令集 + 运行时常量池）
   ↓ JVM 解释执行 / JIT 编译
机器指令
```

`javac` 把 `.java` 编译成平台无关的字节码，字节码指令面向操作数栈，不直接对应任何具体 CPU 的寄存器；JVM 解释执行或由 JIT 编译成本地机器码后，才成为特定 CPU 上的指令序列。

### 3.2 javap

`javap` 是 JDK 自带的 class 查看与反汇编工具：

```bash
javap Test        # 类结构
javap -c Test     # 方法字节码
javap -v Test     # 详细信息：常量池、版本、字段、方法、stack/locals、LineNumberTable
```

`javap -v` 输出中的 `max_stack` 是操作数栈最大深度，`max_locals` 是局部变量表所需 slot 数，`LineNumberTable` 把字节码偏移映射回源码行号。

### 3.3 加法字节码示例

```java
int a = 1; int b = 2; int c = a + b;
```

```text
iconst_1   → 常量 1 入操作数栈
istore_1   → 存入局部变量表 slot 1
iconst_2   → 常量 2 入栈
istore_2   → 存入 slot 2
iload_1    → a 入操作数栈
iload_2    → b 入操作数栈
iadd       → 弹出两个 int 相加，结果入栈
istore_3   → 存入 c
```

### 3.4 常见字节码指令

```text
iconst / bipush / sipush    加载整数常量
iload / aload               加载局部变量到操作数栈
istore / astore             把操作数栈顶保存到局部变量
iadd / isub / imul          整数算术运算
getfield / putfield         读写对象字段
getstatic / putstatic       读写静态字段
invokevirtual               调用普通实例方法（虚方法分派）
invokestatic                调用静态方法
invokespecial               构造器、private 方法、super 调用等
invokeinterface             调用接口方法
new                         创建对象
return / ireturn / areturn  方法返回
```

`new User()` 的典型字节码序列：

```text
new          → 分配对象空间，引用入栈
dup          → 复制栈顶引用，供构造器调用消耗
invokespecial User."<init>"   → 调用实例构造器
```

`invokespecial` 用于需要静态绑定、不做虚方法动态分派的特殊调用：实例构造器 `<init>()`、`super.xxx()`、`private` 方法，以及接口 default 方法的 `X.super.m()` 形式。创建 `Dog` 对象时，`Dog.<init>` 通过 `invokespecial` 调用 `Animal.<init>`，父类构造器的调用属于特殊调用。普通实例方法调用使用 `invokevirtual`，在运行时依据对象实际类型做动态分派。

## 四、栈式与寄存器式虚拟机

### 4.1 执行模型差异

栈式指令集的操作数通过操作数栈顶隐式给定，指令不带显式操作数地址；寄存器式指令集在指令中显式给出虚拟寄存器编号。

```text
栈式（JVM）：    iadd                → 弹出栈顶两数相加，结果压回栈顶
寄存器式：      ADD R3, R1, R2     → R3 = R1 + R2
```

同一段 `int c = a + b;` 在栈式模型下需要先 `iload` 两次把变量压栈，再 `iadd`，最后 `istore`；在寄存器式模型下可一条 `add-int v2, v0, v1` 完成。

### 4.2 对比

| 维度 | 栈式（JVM 字节码） | 寄存器式（Dalvik/ART） |
|---|---|---|
| 操作数指定方式 | 栈顶隐式 | 寄存器编号显式 |
| 示例 | `iadd` | `add-int v2, v0, v1` |
| 指令编码 | 简单紧凑、单条较短 | 需编码寄存器编号，较复杂 |
| 同逻辑指令数 | 更多，含大量 load/store | 更少，更接近真机 |
| 跨平台性 | 强，不依赖具体寄存器数量 | 编码与编译器实现更复杂 |

栈式模型的优点是指令简单、单条字节码紧凑、编译器生成容易、适合跨平台字节码设计；缺点是同一运算通常需要更多条指令，并伴随大量 load/store/push/pop 动作。寄存器式模型的优点是同逻辑指令更少、更接近真实 CPU；缺点是指令编码更复杂、需要显式管理寄存器编号、编译器实现更复杂。

### 4.3 JVM 栈式不等于 CPU 栈式

```text
JVM 字节码是栈式执行模型
≠
CPU 最终也按栈式执行
```

JIT 把字节码编译成本地机器码后，真实 CPU 仍大量使用通用寄存器完成运算。栈式是字节码层面的指令集架构，不是物理处理器的执行方式。早期 Android 的 Dalvik VM 是基于寄存器的虚拟机，指令形如 `add-int v2, v0, v1`，表示 `v2 = v0 + v1`；ART 沿用 dex 指令集的寄存器式设计。

## 五、栈帧

### 5.1 JVM 栈与栈帧生命周期

每个 Java 线程拥有独立的 Java 虚拟机栈，线程执行每个 Java 方法时创建一份栈帧（Stack Frame）作为运行时工作空间。被调用方法的栈帧成为当前栈帧；方法正常返回或异常退出后栈帧出栈销毁，执行流程交还调用方或异常处理流程。栈帧生命周期约等于一次方法调用的生命周期。

```text
线程 A 的 Java 虚拟机栈（栈顶在上）
┌───────────────────────┐
│ add() 栈帧  ← 当前方法 │
├───────────────────────┤
│ test() 栈帧            │
├───────────────────────┤
│ main() 栈帧            │
└───────────────────────┘
```

### 5.2 栈帧组成

按 JVM 规范的逻辑模型，栈帧包含局部变量表、操作数栈，以及指向当前方法所属类的运行时常量池的引用（动态链接）。中文教材通常把"方法返回相关信息"也列为一部分：

| 组成部分 | 主要作用 |
|---|---|
| 局部变量表（Local Variables） | 保存方法参数、局部变量与对象引用 |
| 操作数栈（Operand Stack） | 保存字节码指令执行所需的操作数与中间结果 |
| 动态链接（Dynamic Linking） | 保有指向运行时常量池的引用，支持符号引用的使用与解析 |
| 方法返回相关信息 | 正常返回时恢复调用方的执行位置与状态 |

按 JVMS §2.6，帧由局部变量数组、操作数栈和指向当前方法所属类运行时常量池的引用构成；"动态链接""方法返回地址"等是便于理解的归纳，属于规范层面的逻辑模型，不能简单等同于 HotSpot 内部真实的内存布局。异常退出也不一定沿普通 `return` 路径返回。虚方法调用还可能涉及运行时动态分派，动态链接并非简单地在栈帧里保存被调方法的机器地址，也不是每次调用都重新解析。

### 5.3 局部变量表

局部变量表以 slot（槽）为单位编号访问，保存方法参数、局部变量、对象引用，以及实例方法中的 `this`。

- **实例方法 slot 0 是 `this`**，其后依次是参数与局部变量；static 方法没有 `this`，slot 0 直接是第一个参数。这也是 `this` 在 static 方法中不可用的原因之一。
- `int` / `float` / `reference` 等占 1 个 slot，`long` / `double` 占 2 个连续 slot。
- slot 可以被复用，因此不能机械地认为每个源码变量永久占用一个独立槽位。

```java
static void test(int a, long b, int c) { }
// slot 0 → a，slot 1 + slot 2 → b，slot 3 → c
```

```java
class User {
    void test(int x) { int y = 10; }
}
// slot 0 = this，slot 1 = x，slot 2 = y
```

对象引用与对象本身不同：局部变量表中存放的是引用值，引用指向的对象通常位于堆中；方法内的局部变量在线程私有的栈帧里，不代表堆对象也是线程私有的。

### 5.4 操作数栈

操作数栈用于字节码执行中的临时运算、方法调用传参、保存中间计算结果和接收返回值。

```text
[] → iload a → [a] → iload b → [a, b] → iadd → [a+b] → istore c → []
```

```java
static int add(int a, int b) { int c = a + b; return c; }
```

```text
iload_0     将局部变量 a 压入操作数栈
iload_1     将局部变量 b 压入操作数栈
iadd        弹出两数相加，再压入结果
istore_2    将结果从操作数栈存入局部变量 c
iload_2     将 c 压入操作数栈
ireturn     返回 int 结果
```

局部变量表保存变量的值或引用，操作数栈保存当前指令计算所需的操作数和结果，二者职责不同。

### 5.5 动态链接

`.class` 文件中不保存调用目标的固定物理地址，而是保存相关符号信息。栈帧保有指向当前方法所属类运行时常量池的引用，方法调用时据此把符号引用定位到实际的类、字段与方法。例如 `user.sayHello();` 在 class 文件中以符号引用形式记录，JVM 在运行时完成对应解析与链接。

### 5.6 方法返回与栈展开

方法正常返回对应 `return` / `ireturn` / `areturn` 等指令；被调用方法返回后，调用方从调用点后续位置继续执行，并恢复相应执行状态：

```java
void a() {
    int x = 10;
    b();
    int y = 20; // b 正常执行完后，继续这里
}
```

异常退出时，若当前方法没有捕获异常，当前栈帧退出并继续向调用者查找异常处理器，这个过程称为栈展开（stack unwinding）。

### 5.7 栈帧之间的参数与返回值传递

```text
调用者把参数压入自己的操作数栈
   ↓
创建被调用者栈帧，参数进入其局部变量表
   ↓
返回值经 ireturn / areturn 回到调用者操作数栈
   ↓
调用者把返回值存入自己的局部变量表
```

例如 `int result = add(10, 20);` 调用前调用者把 `10`、`20` 压入操作数栈，创建 `add()` 栈帧后其局部变量表为 `slot 0 = 10`、`slot 1 = 20`。

### 5.8 `javap -v` 中的 stack 与 locals

```java
static int add(int a, int b) { int c = a + b; return c; }
// stack=2, locals=3
```

- `locals=3`：slot 0 = `a`，slot 1 = `b`，slot 2 = `c`。
- `stack=2`：计算 `a + b` 时操作数栈最大同时需要 `[a, b]` 两个值。

`stack` 与 `locals` 由编译器在 `Code` 属性中给出，单位是 slot 与栈深度，不是字节数。

### 5.9 栈帧线程私有性与共享对象

每个线程有自己的 JVM 栈，不同线程分别调用同一方法时各自的局部变量表彼此独立：

```java
void test() { int count = 0; }
```

两个线程同时调用 `test()`，各自拥有自己的 `count`，普通局部变量不会因为多线程同时调用同一方法就自动共享。作为对照：

```java
class Counter {
    int count;
    void test() { count++; }
}
```

这里的 `count` 是对象字段，随对象位于堆中；多个线程共享同一个 `Counter` 对象时会发生并发竞争。局部变量中的引用可以指向同一个共享对象，因此"局部变量在线程私有栈上"不能推导出"通过它操作的对象绝对线程安全"；共享的是对象，而不是方法本身。

### 5.10 StackOverflowError

```java
static void test() { test(); }   // 无限递归
```

每递归一次压入一个新栈帧，同一线程里未退出的方法栈帧过多、线程栈容量不足时触发 `java.lang.StackOverflowError`。本质是调用深度与线程栈容量的关系，而不是堆对象数量；`StackOverflowError` 属于 `Error`，与 `Exception` 分层不同。

### 5.11 字节码条数与原子性

```java
count++;   // → getstatic、iconst_1、iadd、putstatic（不是一步）
```

反过来，一条字节码也不能据此断定是原子操作：它最终仍可能被解释执行或 JIT 编译成多条机器指令；对非 `volatile` 的 `long` / `double`，JLS 也允许把一次读写拆成两个 32 位操作。判断原子性依据的是 Java 内存模型与具体的同步语义（`synchronized`、`volatile`、`java.util.concurrent.atomic` 等），而不是数字节码有几条。

## 六、JVM 运行时数据区与后端现象映射

### 6.1 运行时数据区

| 区域 | 作用 | 线程共享性 |
|---|---|---|
| 堆（Heap） | 存放对象实例与数组，是 GC 管理的主要区域 | 共享 |
| Java 虚拟机栈 | 存放栈帧，保存局部变量与部分结果 | 线程私有 |
| 程序计数器 | 当前线程所执行字节码的行号指示器 | 线程私有 |
| 方法区 / 元空间 | 存放已被加载的类型信息、运行时常量池、静态变量、JIT 编译后的代码 | 共享 |
| 本地方法栈 | 为 native 方法服务 | 线程私有 |

### 6.2 后端现象与 JVM 机制的对应

| 后端现象 | 对应 JVM 机制 |
|---|---|
| 递归太深、`StackOverflowError` | 虚拟机栈、栈帧 |
| 服务内存增长、`OutOfMemoryError` | 堆、对象引用、GC、内存分析 |
| 接口偶发延迟升高 | GC 停顿、内存分配、性能分析 |
| 多线程读写不一致 | JMM、`volatile`、`synchronized`、happens-before |
| 服务 CPU 飙高、线程阻塞 | 线程状态、线程转储（thread dump） |
| 运行时对象与代理行为 | 类加载、反射、动态代理、对象生命周期 |

持续分配的推断链：

```java
List<byte[]> list = new ArrayList<>();
while (true) {
    list.add(new byte[1024 * 1024]);
}
```

持续创建 1MB 数组 → `list` 一直存活并持有引用 → 数组保持可达、无法被 GC 回收 → 堆占用持续增长 → 最终可能发生 `OutOfMemoryError`。该结论成立的条件是 `list` 本身始终可达且堆容量有限。

### 6.3 单例 Bean 字段与方法局部变量

```java
@Service
public class CounterService {
    private int count = 0;

    public void increment() {
        count++; // 被多个线程并发执行时可能发生竞态
    }
}
```

各请求线程的方法局部变量是独立的，但默认单例 Bean 的 `count` 字段被多个线程共享；`count++` 对应多条字节码与多次内存读写，不是原子操作。JVM 栈帧的线程私有性只覆盖局部变量，不改变堆中对象字段的共享属性。

## 修订记录

1. **`ConstantValue` 归属与准备阶段例外**
   - 原表述：`static final int MAX = 100;` 可能通过 class 的 `ConstantValue` 属性"在准备阶段"就直接得到 100，因此"准备阶段一定只给默认值"不是绝对的；原文多处提示段落把 `static final` 编译期常量列为准备阶段的例外。
   - 问题：与 JVMS 的阶段划分不符。准备阶段只为类变量分配存储并设置类型默认值，不执行任何 Java 代码；`ConstantValue` 的赋值按 §5.5 属于初始化流程中先于 `<clinit>()` 的一步。此外原文把 `static final` 直接等同于编译期常量，忽略了包装类型、`new String(...)`、方法调用结果等写法不会生成 `ConstantValue`。
   - 修正：准备阶段一律设默认值；带 `ConstantValue` 的静态常量在初始化阶段、执行 `<clinit>()` 之前由 JVM 按字段顺序赋值；`static final` 是否为编译期常量取决于类型与初始化表达式是否为常量表达式；编译期常量被 `javac` 内联，访问它不触发类初始化。正文 2.4、2.9 按此改写，并保留 `CONST` / `BOXED` 复现实验及其"可能直接使用字面量"的编译器版本限定。
   - 依据：[JVMS §4.7.2 ConstantValue](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html#jvms-4.7.2)、[JVMS §5.4.2 Preparation 与 §5.5 Initialization](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html#jvms-5.5)；清洗稿顶部《审校：编译期常量与 JVM 初始化》已给出该阶段区分与最小复现实验。

2. **栈帧结构与动态链接的表述**
   - 原表述："栈帧（局部变量表 + 操作数栈 + 动态链接 + 返回信息）"，并把动态链接描述为"帮助方法把符号引用定位到实际的类/字段/方法"，未区分规范定义与教材归纳。
   - 问题：JVMS §2.6 把帧定义为局部变量数组、操作数栈与指向当前方法所属类运行时常量池的引用；"方法返回地址/返回信息"是中文教材的归纳而非规范中的独立组成部分。动态链接也容易被误解为在栈帧中保存被调方法的机器地址。
   - 修正：正文 5.2 给出四部分对照表，同时明确这是规范层面的逻辑模型、不等同于 HotSpot 内部真实内存布局，并说明动态链接是保有指向运行时常量池的引用、并非保存被调方法机器地址、也并非每次调用都重新解析；5.5 补充解析时机可由实现选择（静态解析或延迟解析）。
   - 依据：JVMS §2.6 Frames、§5.4.3 Resolution；清洗稿《一、JVM 栈帧（Stack Frame）》已载明"逻辑模型，不能简单等同于 HotSpot 内部真实的内存布局"及动态链接的精确说明。

3. **字节码条数与原子性**
   - 原表述：`count++` 展开为 `getstatic、iconst_1、iadd、putstatic`；另有"一条字节码 = 一个原子操作"的常见断言散见于原文提示段落。
   - 问题：把"执行了几条字节码"当作原子性判据；一条字节码经解释或 JIT 后仍可能对应多条机器指令，非 `volatile` 的 `long` / `double` 还允许被拆成两个 32 位操作。
   - 修正：正文 5.11 明确原子性依据是 JMM 与具体同步语义，而非字节码条数，并补充 `long` / `double` 的 JLS 边界；删除原文中所有提示式钩子，保留结论本身。
   - 依据：JLS §17.7 non-atomic treatment of `double` and `long`；清洗稿《23-JVM 字节码与栈帧》第七节与区分编译/链接/运行时错误的实验结论中"不能把执行了几条字节码等同于是否原子"。

4. **`NoClassDefFoundError` 的根因归类**
   - 原表述：用"类初始化失败"区分 `NoClassDefFoundError`。
   - 问题：只覆盖了一种原因，会把运行时缺依赖与静态初始化故障混为一谈。
   - 修正：正文 2.10 按三组实验列出 `ClassNotFoundException`、运行时缺依赖导致的 `NoClassDefFoundError`、以及 `ExceptionInInitializerError` 后同一加载器再次初始化得到的 `NoClassDefFoundError`，并给出按首次失败栈、缺失类名、异常原因排查的顺序，保留"同一个 JVM 中同一类与加载器"的限定条件。
   - 依据：[JVMS §5.3、§5.5](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-5.html)；清洗稿《复现 ClassNotFoundException 与两种 NoClassDefFoundError》。
