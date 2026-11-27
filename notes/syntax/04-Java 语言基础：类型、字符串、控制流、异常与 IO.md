---
title: Java 语言基础：类型、字符串、控制流、异常与 IO
domain: syntax
tags: [java, basics, string, exception, io]
priority: high
---

# Java 语言基础：类型、字符串、控制流、异常与 IO

> 覆盖范围：Java 程序结构与基本/包装类型、String 与字符编码、控制流与文件结构、异常体系与资源管理、I/O 流、日期时间、正则、JUnit 及运行时基础的定义、原理、适用条件、版本边界、关键代码、对比表格与实测结论。

## 一、Java 程序结构与类型系统

### 1.1 跨平台原理：字节码与 JVM

```text
Hello.java ──javac 编译──> Hello.class（字节码）──> 各平台 JVM 识别并执行
```

`javac` 把 `.java` 源码编译为 `.class` 字节码；字节码不面向任何具体操作系统，只面向 JVM；Windows、Linux、macOS 各自提供 JVM 实现，能够识别同一份 `.class` 文件。跨平台成立的前提是目标平台安装了与字节码版本对应或更新的 JVM。

### 1.2 源文件结构：package、import 与顶级类

**源根目录（source root）** 是包文件夹的上层，通常是项目里的 `src`：

```text
src                    ← 源根目录
└── blackjack          ← 包 blackjack
    ├── Card.java
    ├── Deck.java
    └── Main.java
```

每个包对应源根目录下的一个文件夹。源文件第一条非注释语句用 `package blackjack;` 声明所属包，且必须与目录结构一致；一个 `.java` 文件只能有一个 `package` 声明。编译后的 `.class` 也要放在对应的包目录下，JVM 依靠这个结构定位类。

文件顺序为 `package → import → 类/接口/枚举/record → 字段 → 构造方法 → 方法`：

```java
package com.example.demo;
import java.util.List;

public class User {
    private String name;
    public User(String name) { this.name = name; }
    public void hello() { System.out.println(name); }
}
```

`import` 只缩短名字，不改变可访问性，也不影响运行性能——通配导入 `java.util.*` 在编译期解析完成；不写 `import` 时可用全限定名 `java.util.List<String> list;`。

```java
import java.util.Scanner;       // 导入单个类
import java.util.*;             // 通配导入
import static java.lang.Math.PI;         // 导入指定静态成员
import static java.lang.Math.*;          // 导入所有静态成员

double x = sqrt(PI);            // 静态导入后不必写 Math.sqrt(Math.PI)
```

全局大量使用静态导入会降低可读性。

| 场景 | 是否需要 import | 说明 |
|---|---|---|
| 同一个 package 内的类 | 通常不需要 | 同包可直接引用 |
| `java.lang` 下的类（`String`、`Math` 等） | 不需要 | 编译器自动导入 |
| 其他包中的类 | 需要 | 或写全限定名 |
| 自定义的不同包 | 需要 | 包结构与目录对应，目标类在可访问的源码路径或 classpath 内 |

跨包引用不要求两个包位于同一目录：

```java
package com.example.app;
import com.example.util.UserUtil;   // 不同包，正常 import

public class Main {
    public static void main(String[] args) { UserUtil.test(); }
}
```

一个 `.java` 文件可以有多个顶级类，其中最多一个 `public` 顶级类；若存在 `public class Main`，文件名必须是 `Main.java`（`public class Main { }` 可与多个非 public 顶级类共存）。

Java 包名用于组织类、减少命名冲突，并与源码组织、类加载及导入规则相关；它可粗略类比 C++ 的 `namespace`，但 C++ 的 `namespace` 不承担源码目录与 classpath 定位的作用。

### 1.3 注释与文件组织细则

| 类型 | 语法 | 说明 |
|------|------|------|
| 单行注释 | `// ...` | 到行尾为止 |
| 多行（块）注释 | `/* ... */` | 不可嵌套 |
| 文档注释 | `/** ... */` | 供 `javadoc` 工具生成 API 文档 |

块注释不可嵌套。被注释的代码段中只要出现 `*/`，外层块注释就提前结束，其后的内容会暴露出来并被编译：

```java
/*
   int x = 1;
   /* int y = 2; */   ← 注释在此提前结束
   int z = 3;          ← 这一行暴露出来
*/
```

注释大段代码时使用逐行行注释可以避开这一限制。

### 1.4 基本数据类型与字面量

| 类型 | 字节 | 位数 | 取值范围 | 备注 |
|------|------|------|----------|------|
| `byte` | 1 | 8 | -128 ~ 127 | |
| `short` | 2 | 16 | -32768 ~ 32767 | |
| `int` | 4 | 32 | -2³¹ ~ 2³¹-1（约 ±21 亿） | 整数默认类型 |
| `long` | 8 | 64 | -2⁶³ ~ 2⁶³-1（约 ±9.2×10¹⁸） | 字面量加 `L` |
| `float` | 4 | 32 | — | 字面量加 `F` |
| `double` | 8 | 64 | — | 浮点数默认类型 |
| `char` | 2 | 16 | 0 ~ 65535 | UTF-16 代码单元，无符号 |
| `boolean` | — | — | `true` / `false` | JVM 规范未定义具体存储大小 |

整型字面量默认是 `int`，浮点字面量默认是 `double`。`boolean` 不能与整型相互转换，条件表达式必须是 `boolean` 类型，不能写成 `if (a == 1)` 这种依赖整数转布尔的形式。

```java
long x = 100;      // 100 是 int，可自动放宽为 long
long y = 100L;     // L 把字面量本身声明为 long
float z = 3.14;    // 编译错：3.14 是 double，不能自动收窄为 float
float w = 3.14F;   // F 把字面量本身声明为 float
```

字面量加 `L` 或 `F` 是指定字面量自身的类型。仅当整数字面量本身超出 `int` 范围且未加 `L` 时才编译失败，例如 `long big = 9_000_000_000;`；`100` 未超出 `int` 范围，加与不加 `L` 都能通过编译。`long` 字面量用大写 `L`，小写 `l` 易与数字 `1` 混淆。大类型向小类型赋值需要强制转换，可能丢失精度或溢出。

`char` 是 UTF-16 代码单元，不是 ASCII 字符；遇到补充平面字符时一个用户可见字符可占用多个代码单元。长度约束先定义按字节、代码单元、码点还是用户可见字素计数，再选 API。

### 1.5 包装类、装箱与数值转换

基本类型与包装类型的对应关系为 `byte/Byte`、`short/Short`、`int/Integer`、`long/Long`、`float/Float`、`double/Double`、`char/Character`、`boolean/Boolean`。

```java
long a = 10L;       // 基本类型，不可能为 null
Long b = 10L;       // 包装类型，可以为 null
ThreadLocal<Long> id = new ThreadLocal<>();
id.set(a);          // a 自动装箱为 Long
```

Java 泛型不能写 `ThreadLocal<long>`，必须使用 `ThreadLocal<Long>`；C++ 模板可以接收基础数值类型。`setCurrentId(long id)` 与 `setCurrentId(Long id)` 均可编译，按重载解析选择。请求 DTO 中 `private Integer status;` 可以区分「字段没传」（`null`）和「传了 0」（`0`），`int status` 的默认值 `0` 无法区分这两种情形。不允许 `null` 的输入用基本类型，允许缺省值用包装类型，选择依业务约定。

装箱后的引用转换不会改变实例类型：

```java
Object value = 100;                // 先装箱为 Integer
// (Long) value;                   // 运行时 ClassCastException
long n = ((Number) value).longValue();
```

把装箱为 `Integer` 的引用强制转成 `Long` 会在运行时失败，因为强制引用转换只检查实际实例类型，不做数值转换。已确认输入是 `Number` 且业务允许数值转换时调用 `longValue()`；浮点或大整数转换可能丢失信息，入参校验要明确整数范围与舍入策略。

包装类的 `==` 比较要先判断是否发生拆箱：两侧都是包装引用时比较引用身份，`Integer` 对 -128 ~ 127 通过 `IntegerCache` 复用对象，该范围内 `==` 可能返回 `true`，超出范围或用 `new Integer(...)` 构造时为 `false`；一侧是基本类型时自动拆箱按数值比较，此时包装引用为 `null` 会抛 `NullPointerException`。内容相等判断统一使用 `equals`，测试需覆盖小数值、大数值与 `null`。

### 1.6 引用、默认值、final 与 this

对象、引用变量与 `new` 是三个不同概念：

```java
Student s1 = new Student();  // 创建对象，把引用赋给 s1
Student s2 = s1;             // 只复制引用，不创建第二个对象
s1 = null;                   // s1 不再指向原对象，s2 仍指向它
```

`Student s = null;` 只初始化变量，并未创建对象；`s` 为 `null` 时调用 `toString()` 抛 `NullPointerException`。`new Student[10]` 创建的是数组对象，10 个引用元素默认都是 `null`。反射、`clone()`、部分反序列化都能产生实例，各机制是否调用构造器并不相同。

局部变量与成员字段的默认值规则不同：

```java
void demo() {
    Student x;
    // System.out.println(x); // 编译错误：局部变量可能尚未初始化
}
class Holder { Student x; }   // 对象成员字段默认是 null
```

`final` 约束的是变量能否被重新赋值，不自动保证对象不可变：

```java
final int number = 10;
// number = 20; // 编译失败
final java.util.List<String> names = new java.util.ArrayList<>();
names.add("Alice");                              // 合法：修改对象状态
// names = new java.util.ArrayList<>();         // 编译失败：不能更换引用
private final PasswordEncoder encoder;          // 须在构造器或字段初始化阶段赋值一次
```

`final` 字段赋值一次后不能改指向其他对象，但所引用对象自身可以可变，`final` 也不自动阻止赋值为 `null`；`final class` 表示不能被继承，不等于类里所有数据都不能改变。

`this.jwtUtil = jwtUtil;` 左侧是当前对象字段，右侧是构造器参数。`@Override` 声明方法覆盖父类或接口的方法，签名不匹配时编译器报错；`throws IOException` 表示方法可能向调用方抛出受检异常，不表示「在这里一定抛出异常」。

工具类的防实例化写法：

```java
public final class BaseContext {
    private BaseContext() {}
    public static Long getCurrentId() { return CURRENT_ID.get(); }
}
```

`public` 使其他包在可访问的模块/类路径前提下能访问该类；私有构造器阻止其他类直接 `new`；`static` 方法通过类名调用；`final class` 不能被继承，C++ 可用 `class A final { ... };` 类比。Java 语句需要分号（`int x = 10;`），普通类定义以 `}` 收尾、右花括号后不加 `;`（C++ 通常以 `};` 收尾），`for (int i = 0; i < 3; i++)` 头部本身含分号。

### 1.7 语言特性版本、编译目标与框架基线的区别

语言特性正式成为编译目标（无需 `--enable-preview`）的最低版本，可用 `javac --release` 做相邻版本编译对照：

| 特性 | 无需预览开关的最低编译目标 | 相邻版本编译对照 |
| --- | --- | --- |
| 接口私有方法 | Java 9 | `--release 8` 拒绝，`--release 9` 通过 |
| switch 表达式 | Java 14 | `--release 13` 拒绝，`--release 14` 通过 |
| 文本块 | Java 15 | `--release 14` 拒绝，`--release 15` 通过 |
| record 声明 | Java 16 | `--release 15` 拒绝，`--release 16` 通过 |

表中是正式编译目标；这些特性在更早的 JDK 中以预览特性存在，需要预览开关，且预览 API 可能随 JDK 变化。

`javac --release N` 同时约束语言特性与可访问的 API 签名（取自 `ct.sym` 中记录的 Java N 版 API）：即便 `javac` 来自 JDK 21，以 `--release 11` 编译时也会拒绝 Java 11 之后新增的 API。早期 `-source N -target N` 只约束语言级别与 class 文件版本，不校验 API，可能编译出在 JDK N 上因缺少方法而运行失败的代码。

本文档的 API 链接以 Java 21 的 `java.base` 模块文档为基准，但各 API 可用起点不同：

| API / 特性 | 起自 |
| --- | --- |
| `Map.of(...)`、`List.of(...)`、`Set.of(...)` | Java 9 |
| `String.strip()`、`isBlank()`、`repeat(int)` | Java 11 |
| switch 表达式（`->`、`yield`） | Java 14 |
| 文本块 | Java 15 |
| record | Java 16 |

框架版本要求与语言特性版本是两条线。Spring Boot 3 选择 Java 17 作为最低基线，使用该基线上的 record 合理，但 17 是框架最低要求，不能反推 record 是 Java 17 才加入。把语言特性放进工程时，需同时检查 Maven/Gradle 编译目标、CI 的 JDK 与生产运行环境三者一致。

## 二、字符串、编码与文本处理

### 2.1 String 的不可变性

```java
String greeting = "Hello";
greeting = greeting.substring(0, 3) + "p!";   // "Help!"
```

`String` 对象本身不可修改，变量可以改变指向：`substring` 与拼接在新的内存空间创建新的 `String` 对象，再让 `greeting` 指向它，原来的 `"Hello"` 没有被改动。

### 2.2 相等比较、空串与 null

```java
s.equals(t)                        // 内容相等
"Hello".equalsIgnoreCase("hello")  // 忽略大小写
```

`==` 只判断两个引用是否指向同一对象，不能用于比较字符串内容。字符串字面量与编译期常量表达式的结果会进入字符串常量池并被复用，因此两个相同字面量的 `==` 结果为 `true`；但 `new String(...)`、运行期拼接、从 IO/网络/反序列化得到的字符串不保证复用。内容比较统一使用 `equals`，用常量调用 `equals` 可避免接收方为 `null` 时抛 NPE：`"ok".equals(incoming)`。

| 概念 | 含义 | 检查方式 |
|------|------|----------|
| 空串 | 长度为 0 的真实对象 | `str.length() == 0`、`str.isEmpty()`、`str.equals("")` |
| 空白串 | 只含空白字符 | `str.isBlank()`（Java 11+） |
| null | 变量未指向任何对象 | `str == null` |

判空顺序是先判 `null` 再调用方法，否则对 `null` 调用 `length()` 会抛 `NullPointerException`：

```java
if (str != null && str.length() == 0) { ... }
boolean blank = str == null || str.isBlank();
```

`String.valueOf` 的行为取决于重载解析：`String.valueOf((Object) null)` 返回字符串 `"null"`；直接写 `String.valueOf(null)` 时，编译器在 `valueOf(Object)` 与 `valueOf(char[])` 之间选择更具体的 `valueOf(char[])`，`new String((char[]) null)` 会抛 `NullPointerException`。

### 2.3 码点、代码单元与长度口径

`String` 内部以 UTF-16 代码单元（`char`）存储，不是直接的 Unicode 码点：一个 `char` 是一个 2 字节码单元；BMP 内常用字符占一个代码单元，补充平面字符（部分 emoji、生僻字）需要两个代码单元组成代理对；`length()` 返回代码单元个数，不一定等于码点个数或用户可见字符数。

```java
String chinese = "你好";
chinese.length();                                    // 2 个 UTF-16 代码单元
chinese.getBytes(StandardCharsets.UTF_8).length;     // 6 字节
String emoji = "😀";
emoji.length();                                      // 2，代理对
emoji.codePointCount(0, emoji.length());             // 1 个 Unicode 码点
emoji.getBytes(StandardCharsets.UTF_8).length;       // 4 字节
```

码点数仍未必等于「用户眼中的字符数」，某些 emoji 由多个码点组合而成（如带肤色修饰、家庭组合、国旗）。按码点遍历用 `codePointCount(0, length())`、`charAt(0)`（代码单元）、`offsetByCodePoints(0, i)` 与 `codePointAt(index)`。字符长度与 UTF-8 字节长度是不同口径，长度约束要按业务先定义计数单位。

### 2.4 trim 与 strip 的空白边界

`trim()` 去除两端字符值不大于 U+0020 的字符；`strip()`（Java 11 起）依据 `Character.isWhitespace` 判断，另有 `stripLeading()`、`stripTrailing()`。`strip()` 也不是「删除所有 Unicode 空格」：全角空格 U+3000 会被 `strip()` 去掉，不换行空格 U+00A0 会保留。

```java
public class WhitespaceProbe {
    public static void main(String[] args) {
        if (!"　x　".strip().equals("x")       // U+3000 被 strip 去掉
                || "　x　".trim().equals("x")  // trim 不去 U+3000
                || " x ".strip().equals("x")) { // U+00A0 被 strip 保留
            throw new AssertionError("unexpected whitespace behavior");
        }
    }
}
```

账号、标签与导入文本对空白的处理规则可能不同，先定义规则再选 API。[String Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/String.html#strip())

### 2.5 字符串拼接与 StringBuilder / StringBuffer

编译期常量拼接会折叠，例如 `"a" + "b"` 在编译后就是一个字面量。对普通表达式，编译器与运行时可以选择不同实现（Java 9 起通常走 `invokedynamic` 拼接），不会「每次都构建新 String 对象」。需要避免的是循环里反复构造不断增长的不可变结果：`String s = ""; for (String item : items) { s += item; }` 每轮复制已有内容，整体 O(n²)。单次小表达式直接写 `+` 更清楚；累积许多段文字时用一个局部 `StringBuilder` 追加、最后调用一次 `toString()`。

| 场景 | 类 | 说明 |
|---|---|---|
| 单线程局部构建 | `StringBuilder` | 无同步开销，较快 |
| 多线程共享同一构建器 | `StringBuffer` | 方法带 `synchronized`，较慢 |

`StringBuffer` 的方法级同步不能推导组合操作安全：多步 `append` 若必须作为整体，仍需外部同步或其他协调手段。

### 2.6 String 常用 API

| 方法 | 作用 |
|------|------|
| `length()` | 长度（UTF-16 代码单元数） |
| `charAt(int)` | 指定位置的代码单元 |
| `codePointAt(int)` / `codePointCount(int, int)` | 码点 / 区间内码点个数 |
| `offsetByCodePoints(int, int)` | 从 start 偏移 count 个码点后的索引 |
| `substring(int, int)` | 子串 `[begin, end)` |
| `equals(Object)` / `equalsIgnoreCase(String)` | 内容比较 |
| `compareTo(String)` | 按字典序比较，返回差值 |
| `indexOf(String)` / `lastIndexOf(String)` | 查找子串位置，找不到返回 -1 |
| `replace(CharSequence, CharSequence)` | 按字面替换所有匹配 |
| `trim()` | 去除两端 ≤ U+0020 的字符 |
| `strip()` / `stripLeading()` / `stripTrailing()` | 按 `Character.isWhitespace` 去空白（Java 11+） |
| `repeat(int)` | 重复 n 次（Java 11+） |
| `split(String regex)` | 按正则拆分为 `String[]` |
| `isEmpty()` / `isBlank()` | 长度为 0 / 只含空白（`isBlank` Java 11+） |
| `String.valueOf(x)` | 各类型转字符串，行为见 2.2 |
| `matches(String regex)` | 对整个字符串做正则匹配 |

`trim()` 与 `strip()` 的差异见 2.4；`replace` 是字面替换，`replaceAll` 的第一个参数是正则。

### 2.7 BigDecimal 与随机标识

金额使用 `BigDecimal`，避免二进制浮点误差：

```java
BigDecimal a = new BigDecimal("10.50");
BigDecimal b = new BigDecimal("2.00");
a.add(b);  a.subtract(b);  a.multiply(b);
a.divide(b, 2, RoundingMode.HALF_UP);   // 除，保留两位小数
a.compareTo(b);                          // 比大小
a.setScale(2, RoundingMode.HALF_UP);    // 舍入
```

从字符串构造或用 `BigDecimal.valueOf(0.1)`，`new BigDecimal(0.1)` 会把 `double` 的二进制误差带入；`BigDecimal` 不可变，计算结果必须接收返回值；比较数值大小用 `compareTo`，`equals` 还会比较标度，`new BigDecimal("1.0").equals(new BigDecimal("1.00"))` 为 `false`；除法可能得到无限小数，未指定舍入策略时抛 `ArithmeticException`；金额舍入方式按业务或财务规则决定，不能所有业务都固定选 `HALF_UP`。单价 × 数量的订单总额用 `BigDecimal` 计算；手机号是字符串，不参与加减运算。

```java
String id = UUID.randomUUID().toString();   // 随机 v4 UUID
SecureRandom sr = new SecureRandom();
byte[] tokenBytes = new byte[32];          // 256 bit
sr.nextBytes(tokenBytes);
String token = Base64.getUrlEncoder().withoutPadding().encodeToString(tokenBytes);
```

`UUID.randomUUID()` 基于 `SecureRandom` 产生 v4 UUID，适合多数随机唯一标识场景，不保证绝对唯一。安全敏感的 Token 采用 `SecureRandom` 生成足够长度字节再做 Base64URL 编码，并配合过期、存储/校验、撤销与防泄漏设计。JWT 是带签名声明的 Token 格式，不等同于随机不透明 Token。

### 2.8 编码、哈希与加密的概念区分

| | 目的 | 能否还原原文 |
|---|---|---|
| 编码（Base64） | 换一种表示形式 | 任何人都能解码 |
| 哈希（SHA-256） | 生成数据「指纹」 | 不可逆 |
| 加密（AES / RSA） | 保护内容不被看到 | 用密钥可以还原 |

Base64（`hello → aGVsbG8=`）只是编码，不能保护敏感数据；哈希（`MessageDigest.getInstance("SHA-256")`）生成固定长度不可逆摘要，`MD5`/`SHA-1` 已不适合安全用途；HMAC 是带密钥的哈希。AES 是对称加密（同一密钥，问题是密钥交换），RSA / ECC 是非对称体系（公钥公开、私钥自存），数字签名「私钥签名，公钥验证」解决来源与篡改，加密解决「别人能不能看」。Diffie-Hellman / ECDH 协商共享秘密，数字证书含 CA 签名证明公钥归属，Bouncy Castle 是 Java 第三方密码学库 / Provider。

密码不能明文保存，也不宜直接 `SHA-256(password)`；密码存储用 bcrypt / Argon2 / PBKDF2 / scrypt 等 KDF 结合随机 `salt`（`password + salt → hash`），相同密码加不同 salt 后哈希不同，可抵抗预计算攻击。密码学算法由成熟库实现。

## 三、控制流与基础语法

### 3.1 switch 表达式（Java 14）

switch 表达式在 Java 14 正式引入：

```java
String seasonName = switch (seasonCode) {
    case 0 -> "Spring";
    case 1 -> "Summer";
    case 2 -> "Fall";
    case 3 -> "Winter";
    default -> "???";
};
```

| 特性 | 传统 switch | switch 表达式 |
|------|------------|---------------|
| 语法 | `case x: ... break;` | `case x -> ...;` |
| fall-through | 默认贯穿，靠 `break` 阻断 | 没有 fall-through |
| 是否有返回值 | 否，是语句 | 是，可直接赋给变量 |
| 穷尽要求 | 无 | 必须穷举所有可能或写 `default` |

多个值合并、多行分支与 `yield`：

```java
int days = switch (month) {
    case 1, 3, 5, 7, 8, 10, 12 -> 31;
    case 4, 6, 9, 11            -> 30;
    case 2                      -> {
        System.out.println("平年还是闰年？");
        yield 28;
    }
    default -> throw new IllegalArgumentException();
};
```

`yield` 用于 case 分支需要多行语句算出结果的情形，只能在 switch 表达式中使用；`case 1, 2, 3 -> "Q1";` 是多个值合并到一个分支。箭头语法与传统 `: break` 语法不能混用；switch 表达式未穷举且无 `default` 时编译期报 non-exhaustive switch 错误。

### 3.2 局部变量捕获与 effectively final

被 Lambda 或局部/匿名类捕获的局部变量必须声明为 `final`，或实际上从未被重新赋值（effectively final）：

```java
int n = 10;
Function<Integer, Integer> f = x -> x + n;   // 正确：n 未被重新赋值
// n = 20; // 若有这行赋值，前面的 Lambda 捕获 n 将不能通过编译
```

该约束限制的是变量重新赋值，不禁止修改被引用对象的内部状态；涉及共享可变状态与并发时仍需要独立的同步设计。

### 3.3 基础语法细节：值传递、访问控制与接口实现

Java 方法参数按值传递：传入对象引用时，方法内可以修改被引用对象的状态，但对参数重新赋值不会改变调用方的引用变量。接口中的默认方法允许实现类只重写需要的回调，例如实现 Spring MVC 的 `HandlerInterceptor` 时可只覆盖 `preHandle`：

```java
@Override
public boolean preHandle(...) throws IOException { ... }
```

`@Override` 帮助编译器发现签名不匹配；`throws IOException` 声明可能向调用方传播受检异常（例如写 HTTP 响应时的 I/O 错误）。

## 四、异常体系与处理

### 4.1 异常分类与强制处理规则

```text
Throwable
├── Error（OutOfMemoryError、StackOverflowError）
└── Exception
    ├── RuntimeException（NPE、IndexOutOfBoundsException、IllegalArgumentException → NumberFormatException）
    └── 受检异常（IOException、SQLException、ParseException、TimeoutException 等）
```

| 类别 | 编译器是否强制处理 | 典型例子 |
|------|----------|----------|
| 受检异常（`Exception` 及其子类，不含 `RuntimeException`） | 必须 `try-catch` 或在方法上 `throws` 声明 | `IOException`, `SQLException`, `ParseException`, `UnsupportedEncodingException` |
| `RuntimeException` 及其子类 | 不强制 | `NullPointerException`, `IndexOutOfBoundsException`, `NumberFormatException` |
| `Error` 及其子类 | 不强制 | `OutOfMemoryError`, `StackOverflowError` |

「受检异常必须捕获」的准确含义是调用代码要捕获，或在可合法传播时用 `throws` 声明。`Error` 不要求编译期处理，语法上仍可捕获；把 JVM 级故障当作可恢复业务分支通常不合适。严格讲 `Error` 也属于非受检的 `Throwable`，但不属于 `RuntimeException`。

### 4.2 try-catch-finally 与 catch 顺序

`String.getBytes(String charsetName)` 声明抛出 `UnsupportedEncodingException`（受检异常）。调用方不处理且不声明传播时编译失败：

```java
public class Main {
    public static void main(String[] args) {
        byte[] bs = toGBK("中文");   // 编译错：Unhandled exception
    }
    static byte[] toGBK(String s) { return s.getBytes("GBK"); }
}
```

三种处理方式：

```java
static byte[] toGBK(String s) throws UnsupportedEncodingException {
    return s.getBytes("GBK");               // 由调用方处理
}
try {
    byte[] bs = toGBK("中文");
} catch (UnsupportedEncodingException e) {
    e.printStackTrace();                     // 调用方捕获
}
static byte[] toGBK(String s) {
    try { return s.getBytes("GBK"); }
    catch (UnsupportedEncodingException e) {
        throw new RuntimeException(e);       // 包装成非受检异常，保留 cause
    }
}
```

多个 `catch` 时子类必须写在前面，父类写在后面：

```java
try {
    ...
} catch (IOException e) {     // 子类先
    ...
} catch (Exception e) {       // 父类后
    ...
}
```

反过来写时子类 `catch` 永远不会被执行，编译器报 unreachable catch block 错误。

### 4.3 finally 的执行条件与限制

结构化控制流在离开 `try` / `catch` 时通常执行 `finally`，包括 `try` 里 `return` 的情形：

```java
try { return 1; }
finally { System.out.println("finally"); }   // 仍然会执行
```

`finally` 不是无条件保证执行：进程被 `System.exit()` 终止、线程一直停在 `try` 里没有离开、JVM 崩溃或断电等情形都不保证收尾。`finally` 中再抛异常或使用 `return` 会替代原有的控制结果和异常，手写 `finally` 时若再抛异常容易覆盖更早的错误。[Java 语言规范 §14.20](https://docs.oracle.com/javase/specs/jls/se21/html/jls-14.html#jls-14.20.2)

### 4.4 throw、throws 与异常传播

| 语法 | 位置 | 实际作用 |
|---|---|---|
| `throw` | 方法体 | 真正抛出某个 `Throwable` 对象 |
| `throws` | 方法声明 | 声明可能抛出的异常类型，对受检异常尤其重要 |

```java
public void read() throws IOException {       // 声明可能传播 IOException
    throw new IOException("文件读取失败");     // 主动抛出异常对象
}
```

无需主动 `throw` 也可能产生异常：下层抛出的异常若本层不捕获，会沿调用栈继续传播（`Mapper → Service → Controller → Spring MVC 异常解析 → HTTP 错误响应`）。传播是沿调用栈寻找处理者，不是「必须层层显式写 `throws`」：运行时异常可自动沿栈传递；下层抛受检异常而本层不捕获时，本层需 `throws` 或按规则处理。

### 4.5 捕获决策、业务错误与系统故障

捕获异常的条件：

1. 当前层可以恢复，例如读配置失败后使用默认配置。
2. 需要转换异常语义，例如把数据库唯一键冲突转换为「用户名已存在」的业务错误，同时保留原始异常作为 cause。
3. 需要清理外部资源，优先 `try-with-resources` 或 `finally`，而非单纯 `catch`。
4. 当前层无法处理时不要捕获后仅 `printStackTrace()` 就吞掉，交给统一异常处理器；捕获异常后不应仍返回成功结果。

| 类型 | 例子 | 常见响应策略 |
|---|---|---|
| 业务错误 | 余额不足、库存不足、用户名冲突、权限不足、请求字段不合法 | 4xx 或定义好的业务错误码及明确消息 |
| 系统故障 | 数据库连接失败、NPE、网络服务不可用 | 5xx、服务器记录日志、必要时告警 |

并非所有业务错误都用 HTTP 400，也不是所有系统故障都只能是 500；按 API 语义在 400、401、403、404、409、500、503 等状态中选择。业务日志应携带操作标识与原始异常，不记录密码、令牌或敏感请求体。

### 4.6 自定义异常

自定义异常通常继承 `Exception`（受检）或 `RuntimeException`（非受检），构造器用 `super(...)` 调用父类构造器：

```java
public class MyException extends Exception {
    public MyException(String message) { super(message); }
}
throw new MyException("出错了");
```

### 4.7 Spring DataAccessException

`DataAccessException` 是 Spring DAO 异常体系的根类（`org.springframework.dao.DataAccessException`），属于 `RuntimeException`，因此是非受检异常。它统一表达 SQL 执行失败、主键/唯一键冲突、连接异常等数据访问故障，屏蔽不同持久层技术的原生异常类型。Spring JDBC、JPA 与 MyBatis-Spring 通过异常翻译把原生异常（如 `SQLException`、`PersistenceException`）转换为该体系下的子类；Spring Data Redis 的连接失败等异常也在这一体系内。常见子类包括 `DataIntegrityViolationException`、`DuplicateKeyException`、`DataAccessResourceFailureException`、`TransientDataAccessException`。

## 五、I/O 与资源管理

### 5.1 四个核心抽象类与流的选择

| | 输入 | 输出 |
|---|---|---|
| 字节流 | `InputStream` | `OutputStream` |
| 字符流 | `Reader` | `Writer` |

```text
文本数据   → 字符流（Reader / Writer）
二进制数据 → 字节流（InputStream / OutputStream）
```

一切底层都是字节，字符流是按字符集完成编解码的包装层。字节流典型实现是 `FileInputStream` / `FileOutputStream`，适合图片、视频、音频、压缩包、PDF 等二进制数据；字符流典型实现是 `FileReader` / `FileWriter`，用于文本。编码（encode）是 `char → byte`，解码（decode）是 `byte → char`；中文乱码多数源于写入与读取时用的字符集不一致。

### 5.2 字节流：read 的返回值与有效长度

`read()` 返回 `-1` 表示读完；`read(byte[])` 返回本次实际读取的字节数，不是数组长度；最后一次读取通常不会填满整个数组。分块处理必须按本次有效长度取值，否则会把上一轮残留在缓冲区的数据带出来。复制二进制时直接按每次读取的有效长度写出字节，不做字符解码：

```java
try (FileInputStream fis = new FileInputStream("a.bin");
     FileOutputStream fos = new FileOutputStream("b.bin")) {
    byte[] buffer = new byte[1024];
    int len;
    while ((len = fis.read(buffer)) != -1) {
        fos.write(buffer, 0, len);   // 按有效长度写出
    }
}
```

### 5.3 UTF-8 分块解码与字符集

把每块分别交给 `new String(buffer, 0, len)` 会损坏文本：一个 UTF-8 字符可跨两次 `read`，若把两段独立解码，解码器无法知道下一块的后续字节。另一风险是构造器未指定字符集时结果取决于运行环境的默认字符集。

```java
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public class EncodingProbe {
    public static void main(String[] args) throws Exception {
        byte[] bytes = "中".getBytes(StandardCharsets.UTF_8);
        String split = new String(bytes, 0, 1, StandardCharsets.UTF_8)
                + new String(bytes, 1, bytes.length - 1, StandardCharsets.UTF_8);
        if (split.equals("中")) throw new AssertionError("expected split corruption");
        try (var reader = new InputStreamReader(
                new ByteArrayInputStream(bytes), StandardCharsets.UTF_8)) {
            if (reader.read() != 0x4e2d || reader.read() != -1) {
                throw new AssertionError("stream decoding");
            }
        }
    }
}
```

此例把三字节字符故意拆开，排除「代码只在某些缓冲大小碰巧正确」的情况。读文本用持续的 `Reader` 并显式指定字符集，实际可用 `Files.newBufferedReader(path, StandardCharsets.UTF_8)`；严格拒绝坏字节需明确解码错误处理策略（如 `CodingErrorAction.REPORT`）。

### 5.4 字符流、转换流、缓冲流与装饰器模式

转换流是字节与字符之间的桥，同时可指定字符集：

```java
InputStreamReader reader = new InputStreamReader(
        new FileInputStream("a.txt"), StandardCharsets.UTF_8);
```

`InputStreamReader` 是字节 → 字符（解码），`OutputStreamWriter` 是字符 → 字节（编码）。`FileReader` / `FileWriter` 使用平台默认字符集，跨平台或处理中文时应显式用转换流加 `StandardCharsets.UTF_8`；Java 11 起它们也提供了带 `Charset` 的构造器。

缓冲流 `BufferedInputStream` / `BufferedOutputStream` / `BufferedReader` / `BufferedWriter` 在内存中加一层缓冲区，把零散的小读写攒成批量大读写，减少系统调用。`BufferedReader` 按行读取用 `while ((line = br.readLine()) != null)`，结束标志是 `null`；`InputStream.read()` 的结束标志是 `-1`。缓冲流不 `flush()` 或不 `close()` 时数据可能还留在内存里没落盘；`flush()` 只把缓冲数据推出，`close()` 会先刷新再释放资源。

Java IO 的典型写法是层层包装，每层只增加一种能力：

```java
BufferedReader br = new BufferedReader(
        new InputStreamReader(
                new FileInputStream("a.txt"), StandardCharsets.UTF_8));
```

```text
FileInputStream     → 从文件读字节
InputStreamReader   → 字节按 UTF-8 解码成字符
BufferedReader      → 加缓冲 + 提供 readLine()
```

这是装饰器模式：不改变原对象，通过包装叠加能力；从里到外读类名，能力是累加的。

### 5.5 try-with-resources 的反向关闭与受抑制异常

```java
try (FileInputStream fis = new FileInputStream("a.txt")) {
    // 使用资源
}
// 离开 try 块自动调用 close()
```

- 适用于所有实现 `AutoCloseable` 的资源（流、`Connection`、`Scanner` 等）。
- 多个资源写在同一个括号里用 `;` 分隔，关闭顺序与声明顺序相反（后声明的先关闭）。
- 即使抛异常也会关闭，且能正确处理「关闭时也抛异常」的抑制场景。

用两个关闭时都抛 `IOException` 的资源（声明顺序 A、B）实测：

| 业务体结果 | 主异常 | 抑制列表（`getSuppressed()`） |
|---|---|---|
| 业务体也失败 | 业务错误 | 按反向关闭顺序记录 B、A 的关闭异常 |
| 业务体成功 | B 的关闭异常 | A 的关闭异常被抑制 |

手写普通 `finally` 抛出清理异常时，原业务异常不会因此自动进入抑制列表，反而可能被覆盖。优先使用 `try-with-resources`；排查时查看主异常、`cause` 与 `suppressed` 三者。

### 5.6 流的方向、Socket 输出流与 TCP 消息边界

输入和输出相对于「当前程序」而言：`客户端 OutputStream → 服务端 InputStream`，`客户端 InputStream ← 服务端 OutputStream`。接收到数据并不会自动产生业务回复，是否回复、回复什么由业务代码决定：

```java
byte[] buffer = new byte[1024];
int len = is.read(buffer);
if (len != -1) {
    String request = new String(buffer, 0, len, StandardCharsets.UTF_8);
    os.write(("收到：" + request).getBytes(StandardCharsets.UTF_8));
}
```

TCP 是字节流，没有天然的消息边界，一次 `read()` 不保证得到完整的一条业务消息；实际项目需要设计协议（定长、分隔符或长度字段等），并在解码时处理跨包的字符边界（见 5.3）。

`OutputStream os = socket.getOutputStream();` 不需要 `new`，它返回与已建立 Socket 连接关联的输出流；`OutputStream` 是抽象类，无法无关联地创建「网络输出流」。`os.write(...)` 是提交字节发送，不代表对端已读到。字符流链为 `Socket InputStream → InputStreamReader → BufferedReader.readLine()`，输出为 `String → OutputStreamWriter → Socket OutputStream`；编码要两端一致，新项目优先 UTF-8，一端 GBK 发送、另一端默认编码接收可能乱码。

### 5.7 Scanner、PrintWriter 与其他读取入口

```java
Scanner in = new Scanner(System.in);                              // 键盘输入
Scanner file = new Scanner(Path.of("myfile.txt"), StandardCharsets.UTF_8);  // 文件
in.nextLine();    // 读一行；next() 读单词，nextInt() / nextDouble() 读数值
in.close();       // 用完释放资源
```

`Scanner` 实现了 `AutoCloseable`，可放入 `try-with-resources`。`PrintWriter` 的构造参数 `true` 启用自动刷新，调用 `println()`、`printf()`、`format()` 可触发刷新；`PrintWriter` 的常规写入错误不会像多数 IO API 那样直接抛 `IOException`，必要时用 `checkError()` 检查。IO 测试可用临时目录写入含中文和换行的文本，再指定相同字符集读回。

## 六、日期时间 API

### 6.1 java.time 核心类型

现代 Java 日期时间 API 位于 `java.time` 包：

| 类 | 职责 / 包含什么 | 典型用途 |
|---|---|---|
| `LocalDate` | 日期（年月日） | 生日、日历日期 |
| `LocalTime` | 时间（时分秒） | 当地时刻 |
| `LocalDateTime` | 日期 + 时间，无时区/偏移 | 当地日程 |
| `Instant` | 时间轴上的绝对时刻 | 日志、事件时间、时间戳 |
| `Duration` | 秒/纳秒级时间量 | 时间差 |
| `Period` | 年月日级日期间隔 | 日期间隔 |
| `DateTimeFormatter` | 格式化 / 解析 | 格式转换 |
| `OffsetDateTime` | 日期时间 + UTC 偏移 | 带 `+08:00` 等偏移的时间 |
| `ZonedDateTime` | 日期时间 + 地区时区规则 | 涉及夏令时、未来跨时区预约 |

```java
LocalDate date = LocalDate.of(2026, 10, 23);
LocalDateTime local = LocalDateTime.of(2026, 10, 23, 10, 30);
Instant moment = Instant.now();
ZonedDateTime shanghai = moment.atZone(ZoneId.of("Asia/Shanghai"));
```

典型用途包括用户注册时间、订单创建时间、会员过期时间、定时任务、日志时间、数据库时间字段、时间比较与计算：

```java
LocalDate today = LocalDate.now();
LocalDate sevenDaysLater = today.plusDays(7);   // 返回新对象
today.isAfter(expireDate);
today.isBefore(expireDate);
```

`LocalDate`、`LocalDateTime`、`Instant` 等都是不可变对象，`plusDays(7)` 返回新对象，必须接收返回值。新代码优先使用 `java.time`；旧的 `Date` / `Calendar` 与 `SimpleDateFormat`（非线程安全）不作为首选。

`+08:00` 是 UTC 偏移，`Asia/Shanghai` 是地区时区标识；有夏令时的地区偏移随日期可能变化。时间戳通常从 `1970-01-01T00:00:00Z` 起算，`getEpochSecond()` 是秒，`toEpochMilli()` 是毫秒。`LocalDateTime` 不带时区，未约定时区前不能转换成绝对时间；业务时间统一使用业务时区（例如上海时区），不跟随运行机器的当前时区。事件发生时刻与门店「营业日」可能使用不同字段。

### 6.2 格式化符号：uuuu、yyyy 与 YYYY

```java
DateTimeFormatter formatter = DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss");
String text = local.format(formatter);       // local 是 LocalDateTime
LocalDateTime parsed = LocalDateTime.parse("2026-10-23 10:30:00", formatter);
```

格式符号区分：`MM` 月份、`mm` 分钟、`HH` 24 小时制小时、`ss` 秒。`uuuu` 是年份（proleptic year）；`yyyy` 是纪元年（Year of Era），配合 `ResolverStyle.STRICT` 解析时因缺少 Era 信息会失败；`YYYY` 是基于周的年份（week-based-year），周规则随区域设置变化。

`LocalDate` 不含时、分、秒，用含 `HH:mm:ss` 的格式器格式化会抛 `UnsupportedTemporalTypeException`。纯日期用 `DateTimeFormatter.ISO_LOCAL_DATE` 或 `uuuu-MM-dd`；需要显示日期与时间时，应从 `LocalDateTime`、`ZonedDateTime` 或合适的时钟取得时间部分，把日期临时补成零点是显式的业务决定。

在 `Locale.UK` 下以 `YYYY-MM-dd` 格式化 2021 年 1 月 1 日，结果为 `2020-01-01`，因为该日属于上一周历年，周历年与公历月日被拼在了一起。[DateTimeFormatter Java 21 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/format/DateTimeFormatter.html)

### 6.3 严格解析与 ResolverStyle

```java
DateTimeFormatter calendarDate = DateTimeFormatter.ofPattern("uuuu-MM-dd")
        .withResolverStyle(ResolverStyle.STRICT);
LocalDate date = LocalDate.parse("2024-02-29", calendarDate);
```

默认 `ResolverStyle.SMART` 会把非法日期调整到合法值：实验中的 `2023-02-30` 被调整为 2 月 28 日，`STRICT` 解析则拒绝它。严格校验公历日期用 `uuuu-MM-dd` 配 `ResolverStyle.STRICT`。仅用正则确认 `2023-02-30` 的形状通过格式检查，也不能判断该日期实际存在，格式校验之后仍需校验业务含义。

### 6.4 本地日、时区与夏令时

按业务日查库使用半开区间 `[from, until)`，两个边界分别从各自的本地日期推导：

```java
ZoneId zone = ZoneId.of("America/New_York");
Instant from = date.atStartOfDay(zone).toInstant();
Instant until = date.plusDays(1).atStartOfDay(zone).toInstant();
```

统计某个本地日时，先用业务时区得到该日的开始和下一日的开始，再转成数据库使用的时间基准；不能先转成 `Instant` 再固定加 24 小时，也不能用「开始加固定 24 小时」替代跨时区或夏令时下的日历运算。

在 `America/New_York` 的时区规则下，2026 年 3 月 8 日（夏令时开始）相邻两次本地日界相隔 23 小时，11 月 1 日（夏令时结束）相隔 25 小时。落库、报表过滤和界面显示应约定时间基准；日期测试至少覆盖跨日、空结果与恰好等于右边界（半开区间的 `until` 不应被包含）。

## 七、正则表达式

### 7.1 入口 API 与 Java 字符串转义

```java
"123".matches("\\d{3}");                  // 整体匹配：恰好 3 个数字
"abc123def456".replaceAll("\\d+", "#");  // 搜索替换 → "abc#def#"
```

Java 字符串本身用 `\` 转义，正则里的 `\d` 必须写成 `\\d`；`"\d"` 在 Java 中是非法转义，编译期就报错。`matches()` 判断整个输入是否与正则匹配，`Matcher.find()` 寻找匹配片段：`"abc123".matches("\\d+")` 为 `false`，查找子串要用 `Pattern` + `Matcher.find()`。`replaceAll()` 的第一个参数是正则，不是普通字符串；替换 `.` 这类元字符需要写成 `"\\."`。

### 7.2 常用规则、分组与贪婪

```text
.        任意字符（默认不含换行）
\d       数字            \w   字母/数字/下划线      \s   空白字符
\D       非数字（\d 的反义）
*        0 次或多次      +    1 次或多次      ?    0 次或 1 次
{3}      恰好 3 次       {2,5}    2 ~ 5 次
[abc]    a、b、c 中任意一个      [a-z]    小写字母
^  $     字符串开头 / 结尾（$ 的精确语义见 7.3）
```

分组 `(\d{4})-(\d{2})-(\d{2})` 把一部分规则当作整体并捕获结果：匹配 `2026-09-14` 时产生三组捕获 `2026` / `09` / `14`，可用于反向引用与提取。量词默认是贪婪的，`.*` 尽可能多匹配，`.*?` 尽可能少匹配。

### 7.3 四个常见边界

| 检查 | 实测结论 |
| --- | --- |
| 点号与换行 | 默认 `a.b` 不匹配中间有换行的字符串；启用 `DOTALL` 后可以 |
| 终点锚 | 用 `find()` 时 `x$` 可在末尾换行前匹配；必须匹配绝对结束用 `x\z`（Java 字符串里写 `"x\\z"`） |
| 数字字符 | 默认 `\d` 不匹配阿拉伯-印度数字 U+0661；启用 `UNICODE_CHARACTER_CLASS` 后可匹配 |
| 整体与子串 | `matches()` 判断整个输入，`Matcher.find()` 寻找匹配片段 |

`^` 与 `$` 在多行模式（`MULTILINE`）下还会匹配每行的开头/结尾；默认 `\d` 只覆盖 ASCII 数字，不是全部 Unicode 数字。[Pattern Java 21 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/regex/Pattern.html)

### 7.4 字面替换与 quote 处理

Java 的正则替换参数也有转义语义：替换文本中的 `$` 是分组引用前缀，`\` 是转义符。把用户给出的文本当作字面查找和替换时，简单替换优先用 `String.replace`。仍需正则查找时，用 `Pattern.quote` 保护模式文本，用 `Matcher.quoteReplacement` 保护替换文本，两者职责不同：

```java
String literal = Pattern.quote(userPattern);
String replacement = Matcher.quoteReplacement(userText);
result = input.replaceAll(literal, replacement);
```

实测替换值同时包含美元符和反斜杠，正确引用后字符原样保留。

## 八、测试、日志与运行时基础

### 8.1 JUnit 5 注解体系

单元测试自动验证代码是否符合预期，核心流程是「准备数据 → 调用被测试方法 → 得到实际结果 → 断言 → 判断是否符合预期」。JUnit 5（Jupiter）常用注解：

| 注解 | 作用 |
|---|---|
| `@Test` | 标记测试方法 |
| `@BeforeEach` | 每个测试方法前执行一次 |
| `@AfterEach` | 每个测试方法后执行一次 |
| `@BeforeAll` | 整个测试类执行一次，方法须为 `static` |
| `@AfterAll` | 整个测试类最后执行一次，方法须为 `static` |
| `@DisplayName` | 自定义测试类或方法的显示名称 |
| `@Disabled` | 禁用测试类或方法 |
| `@ParameterizedTest` | 参数化测试，配合 `@ValueSource` / `@CsvSource` 提供多组输入 |
| `@RepeatedTest` | 重复执行指定次数 |
| `@EnabledOnOs` | 仅在指定操作系统下运行 |

```java
@Test
void testAdd() { assertEquals(5, 2 + 3); }
```

`@BeforeAll` 与 `@BeforeEach` 的区别是作用范围：前者整个类只跑一次且必须是 `static`，后者每个测试方法前都跑一次。

### 8.2 断言、Fixture 与测试类型

```java
assertEquals(expected, actual);
assertTrue(condition);  assertFalse(condition);
assertNull(obj);  assertNotNull(obj);
assertThrows(IllegalArgumentException.class, () -> divide(10, 0));
```

`assertThrows` 把「抛出异常」本身作为预期结果，被测试调用必须包在 lambda `() -> ...` 里，否则异常在断言之前就抛出去了。没有断言的测试等于没有验证，必须校验返回值。Fixture 指测试前后准备或清理环境：

```java
@BeforeEach
void setUp() { calculator = new Calculator(); }   // 每个测试方法前执行
@AfterEach
void tearDown() { /* 清理资源 */ }
```

执行关系为 `@BeforeEach → 某个 @Test → @AfterEach`，每个测试方法都会走一遍。参数化测试让同一套逻辑跑多组输入：

```java
@ParameterizedTest
@ValueSource(ints = {2, 4, 6, 8})
void testEven(int n) { assertTrue(n % 2 == 0); }
```

多列参数用 `@CsvSource({"2, 4", "3, 9"})` 提供。条件测试按环境决定运行与否，例如 `@EnabledOnOs(OS.WINDOWS)` 仅在指定条件下运行。

### 8.3 日志级别

日志级别由细到粗为 `trace`、`debug`、`info`、`warn`、`error`：

| 级别 | 用途 |
|---|---|
| `trace` | 最细粒度的执行跟踪 |
| `debug` | 开发调试信息 |
| `info` | 正常业务流程节点 |
| `warn` | 潜在问题，尚未导致错误 |
| `error` | 程序错误或失败 |

配置某一输出级别后，只输出该级别及更粗级别的日志。业务日志应携带操作标识和原始异常，不记录密码、令牌或敏感请求体。

### 8.4 Jackson：ObjectMapper 与 TypeReference

`ObjectMapper` 是 Jackson 的核心类，负责 Java 对象与 JSON 的双向转换；Spring MVC / Spring Boot 默认使用 Jackson 处理 HTTP 请求与响应体的 JSON。`TypeReference` 用于带泛型的反序列化，通过匿名子类保留泛型信息，绕过类型擦除：

```java
ObjectMapper mapper = new ObjectMapper();
String json = mapper.writeValueAsString(user);              // 对象 → JSON
User user = mapper.readValue(json, User.class);             // JSON → 对象
List<User> users = mapper.readValue(jsonArray,
        new TypeReference<List<User>>() {});                // 带泛型参数
```

`readValue(json, List.class)` 只能得到元素为 `LinkedHashMap` 的 `List`，需要 `TypeReference` 才能还原元素类型；`ObjectMapper` 的配置（如 `FAIL_ON_UNKNOWN_PROPERTIES`、JavaTimeModule）决定未知属性与日期格式的处理行为。

### 8.5 Map.of 与不可修改集合

```java
Map<String, Integer> m = Map.of("a", 1, "b", 2);
```

`Map.of(...)`（Java 9 起）是静态工厂方法，创建不可修改的 Map：`put` / `remove` / `clear` 抛 `UnsupportedOperationException`；键和值都不允许 `null`，构造时即抛 `NullPointerException`；最多 10 个键值对，更多用 `Map.ofEntries(...)`，`Map.copyOf(...)` 可从已有 Map 创建不可修改副本。`List.of(...)` / `Set.of(...)` 同理。需要可变集合时用 `new HashMap<>(Map.of(...))` 再包一层。

### 8.6 Servlet 规范与 Tomcat 组件

Servlet 是处理 HTTP 请求与响应的组件规范，生命周期由 Tomcat（Servlet 容器）管理，不由业务代码直接 `new` 与销毁。

| API | 角色 |
|---|---|
| `Servlet` | 接口，定义生命周期方法 `init` / `service` / `destroy` |
| `HttpServlet` | 基类，按 HTTP 方法分派到 `doGet` / `doPost` 等 |
| `HttpServletRequest` | 封装请求信息 |
| `HttpServletResponse` | 封装响应信息 |

| 组件 | 职责 |
|---|---|
| `Connector` | 网络通信，接收并解析请求 |
| `Container` | 管理 Servlet、处理请求 |
| `Jasper` | JSP 编译 |

并发请求由线程池中的工作线程处理，请求从 `Connector` 进入，经 `Container` 分派到对应 Servlet，再由业务代码生成响应。

### 8.7 Web 应用的线程模型与共享状态

Spring Boot + Tomcat 应用有 Tomcat 工作线程、自定义业务线程与 JVM 内部线程（GC / JIT）三类。多线程执行同一方法时各自创建独立栈帧（局部变量表、操作数栈、动态链接、方法返回信息），方法代码共享、参数每调用独立；成员变量与 Spring 默认单例 Bean 被所有线程共享，这是单例 Bean 并发安全问题的根源，实例字段与静态字段需按共享状态处理。请求结束时清理 `ThreadLocal`，避免线程复用导致信息残留与泄露。

### 8.8 热重载

热重载指程序运行期间修改代码或配置后自动检测并动态加载，无需整体重启进程。Spring Boot Devtools 用双类加载器实现：第三方 jar 由 base 类加载器加载，开发者编写的类由 restart 类加载器加载，classpath 变化后丢弃并重建 restart 类加载器，属于「快速重启」而非 JVM 字节码热替换。JVM 的 Instrumentation / HotSwap 只能替换方法体字节码，不能新增字段或方法。

## 修订记录

| 编号 | 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|---|
| 1 | `int` 取值范围「±2¹⁵（≈ ±21 亿）」 | 位数与范围矛盾（±2¹⁵ 属 16 位） | `-2³¹ ~ 2³¹-1`（约 ±21 亿） | JLS 4.2.1；同文件另一版表格 |
| 2 | `long y = 100L; // 否则超过 int 范围报错` | 因果错误，`100` 未超范围 | `L` 指定字面量类型；仅字面量本身超 `int` 范围且未加 `L` 才失败 | JLS 3.10.1 |
| 3 | 「`+` 拼接每次都构建新 String」 | 绝对化，与常量折叠不符 | 常量表达式折叠；运行期实现可选；避免循环内构造增长结果 | JLS 15.18.1 / JEP 280 |
| 4 | 「字面量 interned，`==` 可能是 true，是巧合」 | 「可能/巧合」不准确 | 字面量与常量表达式入池复用；`new String(...)` 等不保证，一律 `equals` | JLS 3.10.5 |
| 5 | 「`String.valueOf(null)` 返回 `"null"`，不抛 NPE」 | 重载选中 `valueOf(char[])` | `String.valueOf((Object) null)` 返回 `"null"`；直接调用抛 NPE | JLS 15.12.2；`String` API |
| 6 | 「`strip()` 支持 Unicode 空白」 | 笼统 | `trim()` 去 ≤ U+0020；`strip()` 用 `Character.isWhitespace`；U+3000 去除、U+00A0 保留 | String Java 21 API（见 2.4）；WhitespaceProbe |
| 7 | 「`finally` 唯一例外是 `System.exit()`」 | 「唯一」不完整 | 结构化离开才执行；进程终止、线程未离开不保证；`finally` 抛异常/`return` 替代原结果 | JLS §14.20（见 4.3） |
| 8 | 字节流分块 `new String(buffer, 0, len)` 读文本 | UTF-8 字符跨 `read` 被拆，且依赖默认字符集 | 二进制按有效长度写出；文本用持续 `Reader` 并显式 UTF-8 | EncodingProbe / `CharsetDecoder` |
| 9 | `LocalDate today` 用 `yyyy-MM-dd HH:mm:ss` 格式化 | 无时分秒，抛 `UnsupportedTemporalTypeException` | 纯日期用 `ISO_LOCAL_DATE`/`uuuu-MM-dd`；含时分秒须 `LocalDateTime`/`ZonedDateTime` | DateTimeFormatter Java 21（见 6.2） |
| 10 | 「`yyyy`/`YYYY` 不同，统一用 `yyyy-MM-dd`」 | `yyyy` 纪元年缺 Era 失败；`YYYY` 随 locale 变 | `uuuu` 年份、`yyyy` 纪元年、`YYYY` 周历年；严格校验用 `uuuu-MM-dd`+`STRICT`；`Locale.UK` 下 2021-01-01 得 `2020-01-01` | DateTimeFormatter Java 21 / 实测 |
| 11 | 「`UUID.randomUUID()` 在 JDK 21 用强随机」 | 版本绑定不确切 | 基于 `SecureRandom` 产生 v4 UUID，不保证唯一，与 JDK 版本无绑定 | `java.util.UUID` API |
| 12 | `DataAccessExcpetion` | 拼写错误 | `DataAccessException` | `org.springframework.dao` |
| 13 | `edisTemplate` | 拼写错误 | `RedisTemplate` | `org.springframework.data.redis.core` |
| 14 | 「有构造器就不需要 `@Autowired`」 | 条件不完整 | Spring 4.3 起仅单构造器可隐式注入；多构造器须 `@Autowired`（仅收录审校结论，容器与 mapping 注解留别主题） | Spring Framework 文档 |

核查说明：`Arrays.asList` 定长视图、ArrayList 迭代器 fail-fast、`intern()` 常量池等断言，经逐行核对三份源材料均未出现（前两项归属集合专题），本文件不涉及。`javac --release` 相邻版本对照、WhitespaceProbe、EncodingProbe、`YYYY-MM-dd` 输出 `2020-01-01`、SMART 调整 `2023-02-30`、纽约夏令时 23/25 小时、正则四项边界、双资源关闭的 suppressed 顺序、UTF-16 长度与 UTF-8 字节数等实测数据均保留并陈述化。
