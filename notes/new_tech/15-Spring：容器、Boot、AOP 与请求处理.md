---
title: Spring：容器、Boot、AOP 与请求处理
domain: new_tech
tags: [spring, spring-boot, ioc, aop, mvc]
priority: high
---

# Spring：容器、Boot、AOP 与请求处理

> 覆盖范围：Spring IoC 容器与 Bean 生命周期、Spring Boot 自动配置与启动链、AOP 代理与事务的适用边界、Servlet/MVC 请求处理链、映射与参数绑定、校验与异常处理，以及 HTTP API 契约；所有结论按陈述式知识点组织，版本边界与实测数据一并保留。

## 一、容器与 Bean 生命周期

### 1.1 控制反转与依赖注入的基本形态

**IoC（Inversion of Control，控制反转）** 指对象的创建、组装与生命周期管理从业务代码转移到容器。业务类不再自行组织其依赖的构造过程，而是声明"我需要什么"，由容器决定"如何提供"。

**DI（Dependency Injection，依赖注入）** 是实现 IoC 的常见方式：容器在创建对象时，把该对象声明的依赖以参数、Setter 或字段的形式传入。IoC 回答"谁负责对象管理与依赖组装"，DI 回答"依赖如何进入对象"。

传统写法由业务类直接决定依赖的构造：

```java
public class OrderService {
    private final StockService stockService = new StockService();
}
```

改为容器管理后，依赖从外部进入：

```java
@Service
public class OrderService {
    private final StockService stockService;

    public OrderService(StockService stockService) {
        this.stockService = stockService;
    }
}
```

第二段代码中 `private final StockService stockService;` 只声明字段、不创建对象或赋值；由于字段是 `final`，必须在声明处、实例初始化块或每条正常完成的构造器路径中初始化。Spring 构造器注入的本质，是容器提供参数，再用普通 Java 赋值语句完成初始化。普通 Java 同样可以使用构造器注入：

```java
StockService service = new StockService();
OrderController controller = new OrderController(service);
```

三种常见注入方式及其适用条件：

| 注入方式 | 适用条件 | 特点 |
|---|---|---|
| 构造器注入 | 必需依赖，推荐用于新项目 | 依赖明确、支持 `final`、对象创建后即处于完整初始化状态、便于单元测试 |
| Setter 注入 | 部分可选、可重新配置的依赖 | 允许构造后替换，但对象可能短暂处于不完整状态 |
| 字段注入 | 遗留代码或简单练习 | 写法短，但隐藏依赖、不利于脱离容器做普通单元测试 |

容器不禁止业务代码使用 `new`。DTO、VO、临时计算对象通常仍由业务代码创建；不是"所有对象都要变成 Bean"。反射是 Spring 收集 Bean 定义并创建装配对象时可使用的底层技术，但反射本身不是 IoC 的定义。

### 1.2 Bean、BeanDefinition 与容器接口

**Bean** 是由 Spring IoC 容器实例化、装配或注册并管理的对象，本质仍是普通 Java 对象（可能伴随代理）。`new StockService()` 得到的局部变量不会因为类上有 `@Service` 就自动成为容器管理的 Bean。

**BeanDefinition** 是描述 Bean 元信息的数据结构，包含类型、作用域、构造参数、创建方式（构造器、工厂方法等）。注册定义不等于立即创建对象；部分 Bean 可能延迟创建，初始化顺序受依赖关系影响。

```text
组件扫描 / @Bean / @Import / 自动配置
                  ↓
            BeanDefinition
      （类型、作用域、创建信息）
                  ↓
            容器按需实例化
                  ↓
           Bean 实例及可能的代理
```

容器接口分工：

| 接口 | 定位 | 能力 |
|---|---|---|
| `BeanFactory` | 基础 Bean 管理容器接口 | 创建、查找 Bean 的最小能力 |
| `ApplicationContext` | 继承 `BeanFactory`，实际项目最常用 | 增加事件发布、资源加载、国际化、消息资源等应用级能力 |

```java
ConfigurableApplicationContext context =
        SpringApplication.run(DemoApplication.class, args);
OrderService service = context.getBean(OrderService.class);
```

日常业务优先使用依赖注入，不推荐在业务代码里到处手动调用 `getBean()`。

### 1.3 Bean 的注册：组件扫描、@Component 与 @Bean

常用 stereotype 注解均参与组件扫描，差异主要在语义：

| 注解 | 标注位置 | 语义与用途 |
|---|---|---|
| `@Component` | 类 | 通用可扫描组件 |
| `@Service` | 类 | 业务层组件，派生自 `@Component` |
| `@Repository` | 类 | 数据访问组件，可参与持久化异常转换等机制 |
| `@Controller` | 类 | MVC 控制器 |
| `@RestController` | 类 | 组合 `@Controller` 与 `@ResponseBody`，返回值默认写入响应体 |
| `@Configuration` | 类 | 配置类，本身也是组件 |
| `@Bean` | 方法 | 将方法返回对象注册为 Bean |

`@Component`、`@Service`、`@Repository`、`@Controller` 只是不同语义的组件标记，要真正注册成 Bean，类必须位于组件扫描范围内，或通过其他注册方式进入容器。仅给普通类中的任意方法加 `@Bean`，不能保证方法被 Spring 发现。

```java
@Service
class EmployeeServiceImpl implements EmployeeService { /* ... */ }

@Configuration
class AppConfig {
    @Bean
    SomeClient someClient() {
        return new SomeClient();
    }
}
```

`@Component` 与 `@Bean` 的核心区别：

| 维度 | `@Component` | `@Bean` |
|---|---|---|
| 放置位置 | 类上 | 方法上 |
| 发现方式 | 组件扫描 | 由 Spring 处理的方法返回值注册 |
| 适用场景 | 自己编写的 Controller、Service、工具类 | 第三方类实例、需要定制构造过程的对象 |
| 能否互换 | 业务类通常用它 | 无法修改源码的第三方类通常用它 |

`@Bean` 不要求必须与 `@Configuration` 同时使用，也可以出现在被 Spring 管理的其他组件类中，但两种位置语义不同：`@Configuration` 是 **full 模式**，类会被 CGLIB 增强，配置类内部一个 `@Bean` 方法调用另一个 `@Bean` 方法时，返回的是容器管理的同一个 Bean；普通 `@Component` 中的 `@Bean` 是 **lite 模式**，方法间调用就是普通 Java 调用，不保证单例语义。

组件扫描范围容易出错。Spring Boot 默认从启动类所在包及其子包扫描：

```text
com.example.demo
├── DemoApplication.java   // @SpringBootApplication
├── controller/DishController
├── service/DishServiceImpl
└── config/
```

启动类放在业务代码包根部的目的，是让 Controller、Service、配置类都落入扫描范围；放到不相关的兄弟包会导致 Bean 未注册与注入失败。可以显式调整扫描范围，但前提是理解默认规则。

Mapper 接口能够直接注入，是因为 MyBatis-Spring 为接口创建了代理对象并注册为 Bean；Service 收到的是可调用的代理引用，而不是接口本身。这要求正确配置 Mapper 扫描、数据源与 MyBatis 依赖，不是普通 Java 接口天然能执行 SQL。

同一种类型用多种方式重复注册会产生歧义。多候选 Bean 时可使用 `@Qualifier("beanName")` 按名称约束，或使用 `@Primary` 标记首选候选；一个候选都没有则启动阶段报依赖无法满足。

### 1.4 构造器注入与 @Autowired 的准确条件

`@Autowired` 从 Spring IoC 容器按类型查找并注入 Bean。**准确条件**：从 Spring 4.3 起，当类只有一个构造器时，Spring 会隐式选择该构造器完成注入，无需标注 `@Autowired`；当类存在多个构造器时，必须在一个构造器上标注 `@Autowired`（或 equivalent 的注入注解）来明确指定使用哪一个，否则容器无法判断该用哪个构造器。把"有构造器就不需要 `@Autowired`"当作无条件结论是错误的。

Lombok 常用于减少构造器样板代码：

```java
@RestController
@RequiredArgsConstructor
class DishController {
    private final DishService dishService;
}
```

`@RequiredArgsConstructor` 为未初始化的 `final` 字段及符合条件的 `@NonNull` 字段生成构造器，等价于：

```java
public DishController(DishService dishService) {
    this.dishService = dishService;
}
```

`@Data` 组合的是 `@Getter`、`@Setter`、`@ToString`、`@EqualsAndHashCode` 与 `@RequiredArgsConstructor` 的主要功能，**不是** `@AllArgsConstructor`。上面这种没有必需字段的简单类通常产生无参构造；`@Data` 默认生成的 `toString()` 可能包含密码等敏感字段，需要时用 `@ToString.Exclude` 排除。

Lombok 是编译期注解处理器，其生效边界取决于运行编译器的 JDK 与处理器配置，而不只取决于 `--release` 目标。本机编译实验结论：

| 对照条件 | 本机结果 | 说明 |
|---|---|---|
| JDK 21，显式 release 17，保留课程 Lombok 1.18.20 | `JCImport.qualid` 的 `NoSuchFieldError` | 目标字节码与注解处理器实际运行的 javac 是两回事 |
| JDK 21，release 17，Lombok 1.18.36 | 三个模块都编译通过 | 在这一组本机工具与缓存依赖下可行 |
| JDK 25，原设置；另试 release 17、新 Lombok、命令行 `maven.compiler.proc` | 两种尝试均出现生成的 getter 和 log 缺失 | 旧插件未必读取该命令行属性；需显式声明处理器 |
| JDK 25，单文件只把 Lombok 1.18.42 放普通类路径 | 调用生成 getter 无法通过编译 | 处理器未在处理器路径上被发现 |
| JDK 25，用 `-processorpath` 指定同一 Lombok JAR | 代码可编译并运行 | 显式处理器路径解决问题 |

可在 POM 的 Maven Compiler Plugin 中显式声明处理器路径：

```xml
<configuration>
    <annotationProcessorPaths>
        <path>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <version>${lombok}</version>
        </path>
        <path>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-configuration-processor</artifactId>
            <version>2.7.3</version>
        </path>
    </annotationProcessorPaths>
</configuration>
```

`-processorpath` 与 `annotationProcessorPaths` 解决的是"处理器是否被执行"，Lombok 版本解决的是"处理器能否在当前 JDK 上运行"；二者不能互相替代。JDK 23 起需要显式配置注解处理或声明处理器，Maven Compiler Plugin 3.10.1 的 `proc` 参数文档未列出 `maven.compiler.proc` 用户属性，不能把新版本命令行属性套到旧插件。可用 `javap` 检查生成的 class 中是否确实出现 getter，IDE 自动补全不能证明构建配置一致。相关依据：[Maven Compiler Plugin 3.10.1 参数说明](https://maven.apache.org/plugins-archives/maven-compiler-plugin-3.10.1/compile-mojo.html)、[Maven 注解处理说明](https://maven.apache.org/components/plugins/maven-compiler-plugin-4.x/examples/annotation-processor.html)、[Lombok 变更记录](https://projectlombok.org/changelog)、[Lombok `@RequiredArgsConstructor`](https://projectlombok.org/features/constructor)。

### 1.5 Bean 作用域与单例的准确含义

| Scope | 含义 |
|---|---|
| `singleton` | 一个容器中、每个 Bean 定义共享一个实例；默认作用域 |
| `prototype` | 每次向容器获取通常创建新实例 |
| `request` | Web 环境中每个 HTTP 请求一个实例 |
| `session` | Web 环境中每个 HTTP Session 一个实例 |

准确的单例限定是：**每个 Spring 容器、每个 Bean 定义一份实例**。这不等于"一个 Java 类在整个 JVM 中只能有一个对象"：业务代码仍可手动 `new`，也可为同一个类声明多个不同 Bean 定义。把 prototype 注入 singleton 后，singleton 不会在每次使用时自动拿到新的 prototype 对象；需要时应使用方法注入、ObjectProvider 或查找方法等机制。容器默认也不为 prototype Bean 执行完整的销毁回调管理。

### 1.6 Bean 生命周期的阶段划分

```text
BeanDefinition 已注册
        ↓
实例化 Bean（构造器 / 工厂方法）
        ↓
属性注入、依赖填充与相关 Aware 回调
        ↓
BeanPostProcessor.postProcessBeforeInitialization(...)
        │
        └─ @PostConstruct 由 CommonAnnotationBeanPostProcessor 在此阶段调用
        ↓
InitializingBean.afterPropertiesSet() / 自定义 init-method
        ↓
BeanPostProcessor.postProcessAfterInitialization(...)
        │
        └─ 部分 AOP 代理在此后处理机制中生成
        ↓
Bean 对外提供服务
        ↓
容器正常关闭：执行适用的销毁回调
```

`@PostConstruct` 并非在所有前置处理器执行完后的独立阶段触发，而是由 `CommonAnnotationBeanPostProcessor` 在初始化前处理机制中调用；不同 BeanPostProcessor 有各自的排序。代理也可能提前暴露或不在固定步骤生成，因此这张图是典型流程的简化，不代表每个 Bean 严格按同一路径执行。依据：[Spring BeanPostProcessor](https://docs.spring.io/spring-framework/reference/core/beans/factory-extension.html)。

### 1.7 单例 Bean 的并发安全

默认 Controller、Service 是 singleton，多个请求线程使用同一个 Bean 实例：

```text
请求 A（Tomcat 工作线程 A）──┐
请求 B（Tomcat 工作线程 B）──┼─→ 同一个 DishController Bean
请求 C（Tomcat 工作线程 C）──┘
```

这是传统同步 MVC 的典型并发情况，不能引申为"每个 TCP 连接一定创建一个线程"。多个请求可能并发执行，单例 Bean 中的实例字段会被所有线程共享。

有风险的代码：

```java
@RestController
public class CounterController {
    private int count = 0;

    @GetMapping("/count")
    public int count() {
        return ++count;
    }
}
```

`++count` 是非原子复合操作，多线程调用可能丢失更新。相对安全的是无状态写法：

```java
@RestController
public class HelloController {
    @GetMapping("/hello")
    public String hello() {
        int count = 0;
        count++;
        return "count=" + count;
    }
}
```

方法局部变量不会因为 Controller 是单例就变成共享实例字段。请求级数据应放在方法参数、局部变量或明确管理的请求上下文中；`private Long currentUserId;` 这类字段放在单例 Service 中会被多个请求共享。共享计数器、缓存等状态应交给适当的并发数据结构、缓存或数据库，并按需要设计一致性策略。`ConcurrentHashMap` 只保证单次 Map 操作的并发安全，不自动保证跨多个操作的业务原子性。

## 二、Spring Boot：Starter、自动配置与启动链

### 2.1 Spring Framework、Spring MVC、Spring Boot 与 Tomcat 的分工

| 组件 | 主要职责 | 不能误解成 |
|---|---|---|
| Spring Framework | IoC 容器、DI、AOP、事务、事件等基础设施 | "负责直接监听 HTTP 端口" |
| Spring MVC | HTTP 请求映射、参数绑定、Controller 调用、响应处理 | "就是 Tomcat" |
| Spring Boot | 启动引导、自动配置、Starter、嵌入式服务器集成、配置管理 | "取代 Spring Framework" |
| Tomcat | Servlet 容器、HTTP 连接与请求处理 | "自动理解所有 `@GetMapping`" |
| Jackson | Java 对象与 JSON 的序列化/反序列化 | "Boot 核心代码自己解析 JSON" |
| Maven | 构建、依赖解析与打包 | "在运行时判断自动配置条件" |

Maven 在构建期解析依赖；Spring Boot 在运行期通过自动配置按条件注册 Bean。Spring Boot 不等于 Spring MVC，也不等于 Tomcat；它负责把组件整合、配置好并启动。Spring 应用不一定是 Web 应用，也不一定使用 Spring Boot。SSM 是 Spring Framework + Spring MVC + MyBatis 的组合名称，Spring Boot 不替代 MyBatis。

完整主线：**Maven 准备依赖 → Spring Boot 引导并组装应用 → Spring IoC 创建管理 Bean → Tomcat 接收 HTTP 请求 → Spring MVC 调用 Controller → Service 执行业务 → 序列化 JSON 返回**。该链路以 Servlet 栈（Spring MVC + Tomcat）为准，WebFlux 的处理模型不同。

### 2.2 @SpringBootApplication 三件套与默认扫描

```java
@SpringBootApplication
public class DemoApplication {
    public static void main(String[] args) {
        SpringApplication.run(DemoApplication.class, args);
    }
}
```

`@SpringBootApplication` 组合三类能力：

```text
@SpringBootApplication
   ├── @SpringBootConfiguration  // 声明 Spring Boot 配置类
   ├── @EnableAutoConfiguration  // 启用自动配置
   └── @ComponentScan            // 启用组件扫描
```

`@SpringBootConfiguration` 声明配置类；`@ComponentScan` 默认从启动类所在包及子包扫描受支持的 Spring 组件；`@EnableAutoConfiguration` 允许加载候选自动配置类并按条件选择生效配置。把启动类放在业务包根部，是为了覆盖所有需要扫描的组件。依据：[Spring Boot `@SpringBootApplication`](https://docs.spring.io/spring-boot/reference/using/using-the-springbootapplication-annotation.html)。

### 2.3 Spring Boot 启动链

宏观执行链如下，注意它是逻辑阶段，不是 `refresh()` 内部方法的一一对应源码调用图：

```text
JVM 启动，执行 main()
        ↓
SpringApplication.run(FoodApplication.class, args)
        ↓
准备 Environment / 属性来源 / Profile
        ↓
根据应用类型创建 ApplicationContext
        ↓
注册主配置类及相关引导信息
        ↓
ApplicationContext.refresh()
        ├─ 处理配置类、组件扫描、自动配置与 BeanDefinition
        ├─ 注册 BeanPostProcessor 等容器扩展点
        ├─ Web 容器创建、初始化及 Servlet 注册
        └─ 实例化并初始化非懒加载单例 Bean
        ↓
完成 WebServer 启动与容器刷新
        ↓
调用 ApplicationRunner / CommandLineRunner（如果定义）
        ↓
发布 ApplicationReadyEvent 等启动完成信号
        ↓
应用持续接受请求
```

`SpringApplication` 是引导入口，不是 IoC 容器本身；它负责准备环境、选择上下文类型、驱动容器刷新并触发启动生命周期。常见 Web 上下文实现为 `AnnotationConfigServletWebServerApplicationContext`，底层通过 `ServletWebServerFactory` 创建内嵌服务器。Web 服务器出现的条件是 Web Starter 提供相关类路径依赖、Boot 判断当前为 Servlet Web 应用、自动配置 `ServletWebServerFactory`、注册 `DispatcherServlet` 与 Filter 等组件。Tomcat 的实现由依赖提供，Boot 负责配置、创建和管理；Jetty 等可替换，非 Web 应用不必启动 Web 服务器。

### 2.4 Starter、传递依赖与版本边界

Starter 是为特定功能组织好的依赖入口，通过 Maven/Gradle 传递依赖引入组件。例如 Web Starter 通常带入 Spring MVC、Spring Core、Jackson、Tomcat、Logging。Maven 传递依赖与 Spring Boot 自动配置是两个阶段：前者确定 JAR 是否进入类路径，后者在运行时根据条件配置 Bean。

Web MVC Starter 存在版本差异：

| Spring Boot 主版本 | Web MVC Starter | AOP Starter |
|---|---|---|
| 3.x | `spring-boot-starter-web` | `spring-boot-starter-aop` |
| 4.x | `spring-boot-starter-webmvc`（推荐） | `spring-boot-starter-aspectj` |

Boot 4 的 `spring-boot-starter-web` 在官方文档中已标记弃用，不能把 Boot 3 教程中的依赖名不加区分地当作永久适用。Boot 3.0 最低要求 Java 17，基于 Spring Framework 6，Servlet API 包名从 `javax.servlet.*` 迁往 `jakarta.servlet.*`；迁移要同时核对依赖、导入、容器与测试配置。课程 Day 1/Day 12 使用 Boot 2.7.3 与 `javax.servlet.http.*`，个人实战记录使用 Boot 3 与 Jakarta 包名，复现时必须沿用对应版本线。Boot 3.5.16 是官方公告的 3.5.x 最后一版 OSS 发布，用于和聊天示例对照，不代表新项目生产选型。依据：[Spring Boot Starter 与版本差异](https://docs.spring.io/spring-boot/reference/using/build-systems.html)、[Boot 3.0 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide)、[Boot 4.0 迁移指南](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)。

循环依赖方面，Spring Boot 默认 `spring.main.allow-circular-references=false`。遇到循环依赖首先应改设计消除；构造器循环依赖不能简单依赖"三级缓存"解决。依据：[Spring Boot 配置属性](https://docs.spring.io/spring-boot/appendix/application-properties/)。

### 2.5 自动配置原理与条件装配

自动配置不是"Boot 看到一个配置文件就创建全部对象"。典型流程：

```text
@EnableAutoConfiguration
        ↓
AutoConfigurationImportSelector 读取候选自动配置类
        ↓
检查类路径依赖 → 检查配置属性 → 检查用户是否已有相关 Bean
        ↓
条件成立 → 注册相应 BeanDefinition
条件不成立 → 跳过该项配置
```

Boot 3.x 候选自动配置类登记在 JAR 内资源文件：

```text
META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

常用条件注解：

| 注解 | 条件含义 |
|---|---|
| `@ConditionalOnClass` | 类路径存在指定类 |
| `@ConditionalOnMissingBean` | 容器缺少匹配 Bean 时才创建默认方案 |
| `@ConditionalOnProperty` | 配置项满足要求 |
| `@ConditionalOnWebApplication` | 当前应用满足 Web 应用条件 |

条件装配的核心思想是：**条件成立时提供默认实现；用户自己声明合适的 Bean 时，自动配置主动退让**。因此"只配 `spring.datasource.url` 不一定自动生成 `JdbcTemplate`"——还需要驱动、属性、已有 Bean 等全套条件。自动装配 JDBC 相关设施通常需要 JDBC 依赖、驱动与正确的数据源属性。

演示片段（不含 `MyClient` 定义，不能单独编译）：

```java
@AutoConfiguration
@ConditionalOnClass(MyClient.class)
public class MyClientAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean(MyClient.class)
    MyClient myClient() {
        return new MyClient();
    }
}
```

可用 `java -jar app.jar --debug` 输出自动配置条件评估报告（需先 `mvn package`），观察某些自动配置为何生效或不生效。Actuator 提供 `/actuator/conditions`、`/actuator/beans`、`/actuator/mappings` 等端点，但并非所有端点默认暴露在 HTTP 上；默认 HTTP 暴露的通常只有健康端点，开放其他端点必须显式配置并评估认证、网络隔离与敏感信息泄露风险。依据：[Spring Boot 开发自动配置](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)、[Boot 3.5 Actuator 端点暴露](https://docs.spring.io/spring-boot/3.5/reference/actuator/endpoints.html)。

### 2.6 外部化配置：YAML、占位符、profile 与属性绑定

YAML 常见扩展名为 `.yml`、`.yaml`，Spring Boot 常用 `application.yml`，核心语法是 `key: value`，用缩进表示层级：

```yaml
spring:
  datasource:
    username: root
    password: 123456
server:
  port: 8080
```

等价理解为 `spring.datasource.username = root`、`server.port = 8080`。`server.port` 控制内嵌 Web 服务器监听端口；`spring.application.name` 是应用名称。

占位符与环境变量：

```yaml
spring:
  datasource:
    url: jdbc:mysql://localhost:3306/java_app
    username: ${DB_USERNAME:root}
    password: ${DB_PASSWORD}
```

`${DB_USERNAME:root}` 优先读取环境变量，缺失时取默认值 `root`；`${DB_PASSWORD}` 从环境变量读取密码，真实密码不应提交到 Git。仅配置数据源不会自动 CRUD，还需要数据库、驱动、MyBatis/JDBC 及相应代码。

profile 用不同环境使用不同配置，例如 `bootstrap` 表示基础环境启动、`local` 表示连接本地数据库和 Redis。诊断配置时先确认实际启用的 profile，再看属性值来源，避免只改一个未加载的 YAML 文件。"未找到占位符"与"找到了但值为空"是不同问题。

配置位置方面，Boot 2.7.3 中 `spring.config.location` 指定的位置会**替换**默认位置，`spring.config.additional-location` 则是在默认位置基础上**追加**。隔离实验若要避免加载 dev 配置，应使用独立配置位置，并同时检查环境变量、命令行或激活的 profile 是否覆盖值。只写一个新 YAML 文件而不让应用读取，不能保证切断原配置。依据：[Spring Boot 2.7.3 外部配置](https://docs.spring.io/spring-boot/docs/2.7.3/reference/html/features.html#features.external-config.files)、[Spring Boot 外部化配置](https://docs.spring.io/spring-boot/reference/features/external-config.html)。

属性来源有优先级：命令行参数通常覆盖配置文件值。

```bash
java -jar food-demo.jar --server.port=9090
```

`@Value` 读取单个配置值时要注意默认值不保证作为属性显式存在于 `Environment` 中；若配置文件没有设置 `server.port`，`@Value("${server.port}")` 可能解析失败，应写 `@Value("${server.port:8080}")`。这里读到的是配置期望值，不保证等于服务器实际分配的端口（例如 `server.port=0` 的随机端口场景），查询实际监听端口应使用 WebServer API 或启动事件。

成组配置更适合 `@ConfigurationProperties`，但它需要注册为配置属性 Bean：

```java
@ConfigurationProperties(prefix = "food.order")
public record OrderProperties(int timeout) {}
```

主类可显式启用扫描：

```java
@SpringBootApplication
@ConfigurationPropertiesScan
public class FoodApplication { /* ... */ }
```

也可通过 `@EnableConfigurationProperties` 或已注册的 `@Bean` 完成注册；仅标注注解而不注册不会自动注入。

日志方面，`trace` 为最细执行跟踪、`debug` 为开发调试、`info` 为正常业务流程、`warn` 为潜在问题、`error` 为程序错误。排查日志不要输出敏感配置值。创建工具 Bean 时如果把整个属性对象传给日志，而属性类由 Lombok 生成 `toString` 且含访问密钥字段，即使只是启动、没有实际调用上传也会造成泄露；应只记录端点类型与是否配置，不记录整个属性对象。

## 三、AOP 与代理

### 3.1 AOP 术语与通知类型

**AOP（Aspect-Oriented Programming，面向切面编程）** 把日志、权限、事务、耗时统计等横跨多个业务方法的关注点独立出来，在目标方法运行的相应时机统一执行。

| 术语 | 含义 |
|---|---|
| Aspect（切面） | 组织横切逻辑的类 |
| Advice（通知） | 实际执行的增强逻辑 |
| Pointcut（切点） | 匹配哪些方法需要增强的规则 |
| Join Point（连接点） | Spring AOP 中通常是方法执行 |
| Proxy（代理） | 在不修改原业务代码的前提下拦截受支持的方法调用 |

通知类型：

| 写法 | 执行时机 |
|---|---|
| `@Before` | 匹配方法调用前执行 |
| `@After` | 方法执行结束时执行，即使方法抛出异常 |
| `@AfterReturning` | 方法正常返回后执行 |
| `@AfterThrowing` | 方法抛出异常后执行 |
| `@Around` | 环绕控制目标方法执行，可决定何时调用 `proceed()` |

切点表达式示例 `execution(* com.example.service.UserService.*(..))`：第一个 `*` 表示任意返回类型，类名后的 `*` 匹配任意方法名，`(..)` 表示任意参数。`@Aspect` 声明切面，`@Component` 把切面注册为 Spring Bean，前提是项目已引入 AOP/AspectJ 依赖并启用自动代理机制。

### 3.2 @Around 通知的正确写法

`@Around` 通知必须接收 `ProceedingJoinPoint` 并通过它继续执行目标方法，不能写成凭空调用未定义的 `method.invoke()`：

```java
@Aspect
@Component
public class TimeCostAspect {

    @Around("execution(* com.example.demo.service..*.*(..))")
    public Object measure(ProceedingJoinPoint joinPoint) throws Throwable {
        long start = System.nanoTime();
        try {
            return joinPoint.proceed(); // 执行真正的目标方法
        } finally {
            long elapsed = System.nanoTime() - start;
            System.out.println(joinPoint.getSignature() + " cost(ns)=" + elapsed);
        }
    }
}
```

`proceed()` 继续执行目标调用链；若环绕通知没有调用它，目标方法可能根本不会执行。正确做法还要返回结果、传播异常，并用 `finally` 保证耗时统计在异常路径也执行。

### 3.3 JDK 动态代理与 CGLIB 代理的差异

Spring AOP 主要依赖动态代理，两种机制差异如下：

| 维度 | JDK 动态代理 | CGLIB 代理 |
|---|---|---|
| 实现方式 | 基于接口，代理类实现目标接口 | 基于子类，生成目标类的子类 |
| 前提 | 目标类至少实现一个接口 | 不需要接口 |
| 代理对象可见类型 | 接口类型，不能赋值给实现类类型 | 目标类的子类，可赋值给实现类类型 |
| `final` 限制 | 接口方法不受 final 影响 | `final` 类无法被继承、`final` 方法无法被重写，因而无法被增强 |
| 增强范围 | 只能拦截接口中声明的方法 | 可拦截可重写的类方法 |

"有接口就必然使用某一种代理"是错误结论。Spring Framework 的默认策略与 Spring Boot 默认配置可能不同，Boot 可通过 `spring.aop.proxy-target-class` 选择代理方式。验证时应查看实际 Bean 类型与调用路径，而不是从接口存在与否推断；项目声明与实际类路径也是两份证据，依赖版本受 Maven 解析结果影响。

调用流程为：

```text
调用方 → Spring 代理对象 → AOP 通知 → 原始目标方法 → AOP 后续通知
```

写事务或日志切面时，应分别测试外部调用、同类调用与异常路径，明确每种调用是否经过增强；排查时同时核对 Bean 是否来自 Spring、调用者持有的是目标对象还是代理，以及当前调用是否穿过代理。仅看注解或某一行日志不足以分辨，可用事务之后的最终数据结果判断。

### 3.4 同类内部调用失效

```java
@Service
public class PaymentService {
    public void outer() {
        inner();  // 同一对象内的自调用，可能绕过代理增强
    }

    @Transactional
    public void inner() {
        // 数据库操作
    }
}
```

默认代理模式下，通过 `this.inner()`（包括省略 `this`）发起的调用不会重新经过代理，因此 `inner()` 上的事务/AOP 增强不生效。若外层已开启事务，内部代码仍可能运行在外层事务中。应优先重新设计调用边界，例如由另一个 Spring 管理的 Bean 通过代理调用目标方法；不能把"写了 `@Transactional` 就必定生效"当结论。该限制属于代理式 AOP，不能外推到 AspectJ weaving。

### 3.5 声明式事务的代理前提与回滚规则

`@Transactional` 生效需要：适用的事务管理基础设施、受支持的受事务管理的资源，以及经过代理的调用路径。纯内存 `Map` 示例没有数据库事务，不能用于验证回滚。

默认回滚规则：

- 默认对 `RuntimeException` 与 `Error` 回滚。
- 受检异常（checked exception）默认不触发回滚，需要按需配置 `rollbackFor`。
- 自调用绕过代理时，被调用方法上的事务注解不生效。

事务边界通常放在 Service 层完整业务操作上，但 `@Transactional` 不是给所有外部系统提供原子性的万能开关：第三方支付、远程服务调用不会仅凭本地数据库事务自动一起回滚。

### 3.6 实测：Spring 5.3.22 与 6.2.15 的事务行为对照

用 Spring 5.3.22、6.2.15 的 CGLIB 代理、`DataSourceTransactionManager` 与 H2 分别运行相同测试。每个方法先插入带编号的记录，调用结束后从事务外用 JdbcTemplate 查实际结果。表中两版都指默认回滚规则，除非另有说明。

| 场景 | Spring 5.3.22 | Spring 6.2.15 | 为什么要测 |
|---|---|---|---|
| 被代理方法写入后抛 `IOException` | 调用方收到异常，记录仍提交 | 相同 | 受检异常默认不导致回滚 |
| 同一异常加 `rollbackFor = IOException.class` | 回滚 | 回滚 | 给业务受检异常显式定义规则 |
| 写入后抛 `IllegalStateException` | 回滚 | 回滚 | 默认运行时异常触发回滚 |
| 外层事务通过同类调用执行标注 `REQUIRES_NEW` 的内层，再抛异常 | 内外写入都回滚 | 相同 | 同类调用没有建立新的事务边界 |
| 外层事务通过另一 Bean 执行 `REQUIRES_NEW`，内层返回后外层抛异常 | 内层记录保留，外层回滚 | 相同 | 独立事务已提交 |
| 另一 Bean 的 `REQUIRED` 抛运行时异常，外层捕获后正常返回 | 外层提交阶段抛 `UnexpectedRollbackException`，两条写入都回滚 | 相同 | 共享事务已被内层标记为只能回滚 |
| 写入后返回已经异常完成的 `CompletableFuture` | 记录提交 | 回滚 | Spring 6.1 起会检查返回时已异常完成的 Future |
| 写入后返回尚未完成的 Future，调用方随后令其失败 | 记录提交 | 记录提交 | 失败到达时方法事务已结束 |

Spring 6.2.15 还另测了 `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)`，默认规则切换后受检异常也触发回滚。这是 Spring 6.2 的配置项，课程工程所在的 Spring 5.3 不能直接使用；需要兼容旧版本时，可在具体业务方法上指定异常类型。依据：[Spring 回滚规则](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html)、[Spring 6.2 事务注解设置](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html#transaction-declarative-attransactional-settings)。

"捕获了异常还是不能提交"的根因是共享事务已被内层标记为回滚，外层即使捕获异常，提交阶段仍会抛 `UnexpectedRollbackException`。复现时两个类必须是 Spring 管理的不同 Bean：

```java
class OuterService {
    private JdbcTemplate db;
    private InnerService inner;

    @Transactional
    public void outer() {
        db.update("INSERT INTO notes VALUES (?)", 1);
        try {
            inner.fail();
        } catch (IllegalStateException expected) {
            // 异常从 inner 的代理边界出来时，共享事务已被标记
        }
    }
}

class InnerService {
    private JdbcTemplate db;

    @Transactional
    public void fail() {
        db.update("INSERT INTO notes VALUES (?)", 2);
        throw new IllegalStateException("test");
    }
}
```

### 3.7 公共字段自动填充切面的适用边界

课程 AutoFill 切面只对命中切点与注解的调用填充 `createTime`、`updateTime`、`createUser`、`updateUser` 等审计字段。它取第一个方法参数作为实体，并用 `getDeclaredMethod` 按指定名称和参数类型查找 setter。因此以下情况需要单独处理：继承来的 setter、`long` 与 `Long` 类型不一致、空实体、多参数签名。切面中捕获反射异常后若只打印，原 Mapper 调用仍可能继续；出现部分字段填上、部分未填时，要看异常发生在准备阶段还是调用阶段，不能仅凭数据库最终写入成功认定审计字段齐全。

若创建人或修改人属于必填审计字段，设计上应明确失败策略，例如拒绝写入，而非让反射失败静默通过。多个服务复用时可考虑显式接口或集中组装审计信息，减少字符串方法名与类型约定。批量 SQL、自定义 SQL 是否经过同一填充路径需按实际切点验证；系统任务没有在线用户时需明确定来源。

## 四、Web 请求链：从 Socket 到 Controller

### 4.1 Socket、HTTP、Tomcat 与 Servlet 的分层

```text
业务代码：@GetMapping("/user")
            ↓
         Spring MVC
            ↓
     Tomcat 等 Web 服务器
            ↓
       Socket / NIO
            ↓
          TCP/IP
            ↓
           网络
```

各层职责：

- **TCP**：传输层协议，负责可靠、有序的字节流传输。
- **Socket**：Java 程序使用传输层服务的编程接口。
- **HTTP**：应用层协议，规定请求与响应的组织形式。
- **Tomcat**：Web 服务器 + Servlet 容器，负责连接管理、HTTP 解析与 Servlet 生命周期，使业务代码通常不必亲自调用 `ServerSocket`。
- **Spring MVC**：把 HTTP 请求映射到控制器方法，例如 `@GetMapping`。

上述链路针对常见 **HTTP/1.1、HTTP/2 over TCP**；**HTTP/3 基于 QUIC，而 QUIC 使用 UDP**，不能笼统地说所有 HTTP 都运行在 TCP 上。

端口用于区分一台机器上多个网络服务。`http://localhost:8080/hello` 表示访问本机 8080 端口 HTTP 服务的 `/hello` 路径；Spring Boot 中的 `server.port` 只是告诉应用启动时使用哪个端口，不是"创建服务器"的代码。

Servlet 是 Java Web 规范及 API，核心接口包括 `Servlet`、`HttpServlet`、`HttpServletRequest`、`HttpServletResponse`。容器按规则管理其生命周期：

```text
加载/创建 → init() → 多次 service() → destroy()
```

创建可发生在启动期或首次请求；通常不是每次请求创建一个 Servlet。原生 Servlet 已免去手写 HTTP 服务器，但路径匹配、参数转换、JSON 响应仍繁琐；Spring MVC 在其上再封装一层，`DispatcherServlet` 本身就是 Servlet，属于前端控制器（Front Controller）模式的实现。

```java
@WebServlet("/hello")
public class HelloServlet extends HttpServlet {
    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp)
            throws IOException {
        resp.setContentType("text/plain;charset=UTF-8");
        resp.getWriter().write("Hello World");
    }
}
```

Boot 3+ 中上述 Servlet 类应导入 `jakarta.servlet.http`；Boot 2.x 使用 `javax.servlet.http.*`。使用 `@WebServlet` 往往还需启用对应的 Servlet 组件扫描或注册机制。依据：[Spring MVC Servlet Request Processing](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/sequence.html)。

### 4.2 三种"容器"不是一回事

| 名称 | 管理对象 | 提供的服务 |
|---|---|---|
| Servlet 容器（Tomcat） | Servlet、Filter | 生命周期、请求调度、Web 运行环境 |
| Spring IoC 容器（`ApplicationContext`） | Spring Bean（Controller、Service 等） | 对象创建、依赖注入、生命周期管理 |
| Docker 容器 | 应用进程及相关运行环境 | 操作系统层面的进程隔离 |

名字相同但不是一个技术概念。"服务器"一词也多义：可指硬件/主机、服务器程序（Tomcat、Nginx、MySQL Server）或服务端应用。"Nginx + Spring Boot 是不是两个服务器"从服务进程角度算两个，但它们完全可能部署在同一台机器甚至同一个 JVM 中。

### 4.3 完整请求链与关键组件

```text
客户端 HTTP 请求
    ↓
Servlet 容器（例如嵌入式 Tomcat）
    ↓
Servlet Filter 过滤器链
    ↓
DispatcherServlet（Spring MVC 前端控制器）
    ↓
HandlerMapping 选择处理器、关联的 HandlerInterceptor
    ↓
Interceptor.preHandle(request, response, handler)
    ├─ true  → Controller 方法 → 响应
    └─ false → 停止后续 Handler 执行（需妥善设置响应）
    ↓
HandlerAdapter 绑定参数、校验并调用 Controller
    ↓
Controller → Service → Mapper/Repository → MySQL/Redis
    ↓
返回值处理 / 消息转换器写响应体 / 异常解析
    ↓
Interceptor 完成回调 / Filter 出站 / Tomcat 发响应
```

组件职责：

| 组件 | 职责 |
|---|---|
| `DispatcherServlet` | 请求处理的总调度入口，典型分发入口为 `doDispatch()` |
| `HandlerMapping` | 根据请求寻找匹配的处理器及拦截器链 |
| `HandlerAdapter` | 适配并调用处理器，如 `@RequestMapping` 方法 |
| `HandlerMethodArgumentResolver` | 解析控制器方法参数 |
| `HandlerInterceptor` | 在 MVC 处理链中执行前后置逻辑 |
| `HttpMessageConverter` | 请求体反序列化、响应体序列化 |
| `HandlerExceptionResolver` | 参与异常到响应的解析 |
| `ViewResolver` | 视图型 MVC 返回中解析视图；REST JSON 响应通常不走模板视图解析 |

`RequestMappingHandlerMapping` 在初始化时建立注解请求映射关系，例如 `GET /api/dishes/{id} → DishController.getById(...)`；每个请求并不是重新扫描全部 Controller 源码，而是依据已注册的映射信息匹配路径、方法与约束，同时定位拦截器链。这是逻辑示意，不是所有组件按图中顺序逐个执行一次的精确源码追踪；JSON 写出与拦截器回调的时序需单独关注。依据：[Spring MVC 特殊组件](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/special-bean-types.html)。

### 4.4 Filter、Interceptor 与 AOP 的层次差异

| 项目 | Servlet Filter | Spring MVC Interceptor | AOP |
|---|---|---|---|
| 所属层 | Servlet 容器链 | Spring MVC Handler 链 | 被代理的方法调用 |
| 进入时机 | 通常早于 `DispatcherServlet` | 定位 Handler 之后、调用 Handler 之前 | 穿过代理的方法调用 |
| 是否了解 Controller 处理器 | 一般不了解 | 可获得 `handler` 信息 | 以方法/切点为粒度 |
| 覆盖范围 | 所有经该 Filter 映射的请求，含静态资源 | MVC 映射到的 Handler | 受代理且匹配切点的方法 |
| 常见功能 | 安全过滤链、编码、通用请求处理 | MVC 层日志、预处理与业务拦截 | 事务、日志、审计等横切逻辑 |

认证放在哪一层，要先考虑覆盖范围、失败响应与异步行为。Spring 官方指出 MVC Interceptor 并不是理想的完整安全层，因为其匹配逻辑可能与 Controller 路由产生偏差；正式项目应优先使用 Spring Security 的 `SecurityFilterChain`。JWT 由 Filter 还是 Interceptor 校验，取决于认证方案；公开路径可跳过校验。依据：[Spring MVC Handler Interception](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/handlermapping-interceptor.html)、[Spring MVC Interceptor 配置](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config/interceptors.html)。

### 4.5 HandlerInterceptor 三个回调与方法签名

```java
@Component
public class LogInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(HttpServletRequest request,
                             HttpServletResponse response,
                             Object handler) {
        System.out.println("开始处理: " + request.getRequestURI());
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request,
                                HttpServletResponse response,
                                Object handler,
                                Exception ex) {
        System.out.println("处理结束");
    }
}
```

三个回调的准确签名与时机：

| 方法 | 签名 | 时机与用途 |
|---|---|---|
| `preHandle` | `boolean preHandle(HttpServletRequest, HttpServletResponse, Object handler)` | Controller 调用前运行，返回 `true` 继续、`false` 中断；适合鉴权预检查、审计开始 |
| `postHandle` | `void postHandle(HttpServletRequest, HttpServletResponse, Object handler, ModelAndView)` | Handler 正常执行后回调；传统 MVC 中处理 ModelAndView |
| `afterCompletion` | `void afterCompletion(HttpServletRequest, HttpServletResponse, Object handler, Exception ex)` | MVC 请求处理完成后回调，常用于清理资源 |

Boot 3.x 的 `HttpServletRequest`/`HttpServletResponse` 来自 `jakarta.servlet.http`。`preHandle` 返回 `false` 只表示不继续执行当前 Handler，**不会自动返回 401**，必须由代码设置状态码或使用异常处理机制；拒绝请求时还要按接口约定完成响应。`afterCompletion` 只对已成功通过对应 `preHandle` 的拦截器回调，受 `preHandle` 是否通过、异步调度与异常流程限制，不是任何情况下都执行。多个拦截器时 `preHandle` 按注册顺序执行，`postHandle` 与 `afterCompletion` 按相反顺序回调。

对于 `@ResponseBody` / `ResponseEntity`，响应体通常在 `HandlerAdapter` 内就已写出或提交，`postHandle` 往往太晚，不能作为统一修改 JSON 响应或追加 Header 的位置；需要统一处理响应体时可学习 `ResponseBodyAdvice`。

### 4.6 拦截器注册与放行路径

拦截器负责"拦截时做什么"，`WebMvcConfigurer` 负责"在哪些 MVC 请求上生效"：

```java
@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final LogInterceptor logInterceptor;

    public WebConfig(LogInterceptor logInterceptor) {
        this.logInterceptor = logInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(logInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/auth/login");
    }
}
```

`addPathPatterns` 指定匹配路径，`excludePathPatterns` 配置放行路径。登录、验证码等无需登录即可访问的接口必须列入放行路径，否则会被登录校验拦截器拦下。拦截器类所在包需位于组件扫描范围内。双层拦截器可用于 token 续期：拦截器 1 拦截所有请求，取 token 查 Redis、写入 ThreadLocal 并刷新有效期；拦截器 2 只检查 ThreadLocal 决定是否放行。这样即使某些路径被放行，只要携带 token 仍会触发续期。

### 4.7 ThreadLocal 在拦截器与 Controller 之间的传递

在同步请求中，拦截器 `preHandle` 验证凭据后把用户 ID 写入 ThreadLocal，Controller 通过 `BaseContext.getCurrentId()` 取得，请求完成时 `afterCompletion` 调用 `remove()` 清理：

```text
Tomcat 接收 HTTP 请求
    ↓
Spring MVC 匹配请求并调用 Interceptor.preHandle()
    ↓
验证 token 签名 / 时间等条件
    ↓
解析 userId → ThreadLocal.set(userId)
    ↓
Controller → Service → 数据访问层
    ↓
业务代码通过 ThreadLocal.get() 取得 userId
    ↓
返回 HTTP 响应
    ↓
请求完成时 ThreadLocal.remove()
```

`JwtUtil.parseAndVerify(token)` 是项目自行实现的工具方法，不是 Java 或 Spring 内置 API；这里只关注它在请求链中的位置，认证与授权的具体机制由另一个主题负责。

ThreadLocal 的准确模型：每个 `Thread` 实例持有一个 `ThreadLocalMap`；map 的 key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离的值。`ThreadLocal` 只是访问当前线程 map 的入口，不是"维护 map 的线程"。key 为弱引用、value 为强引用，线程池线程会被复用，因此请求结束不 `remove()` 会造成信息残留、数据串用与内存泄漏。ThreadLocal 是线程级存储，不是用户级存储，也不适合默认跨线程传递。

拦截器示例（只保留与请求链相关的机制）：

```java
@Component
public class LoginInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(HttpServletRequest request,
                             HttpServletResponse response,
                             Object handler) {
        BaseContext.removeCurrentId(); // 避免当前线程保留先前请求的数据
        // 校验凭据，失败则设置 401 并返回 false
        Long userId = JwtUtil.parseAndVerify(request.getHeader("Authorization"));
        if (userId == null) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            return false;
        }
        BaseContext.setCurrentId(userId);
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request,
                                HttpServletResponse response,
                                Object handler,
                                Exception ex) {
        BaseContext.removeCurrentId();
    }
}
```

Controller 不必自行解析凭据：

```java
@RestController
@RequestMapping("/user")
public class UserController {
    @GetMapping("/info")
    public String getInfo() {
        Long userId = BaseContext.getCurrentId();
        return "当前用户ID：" + userId;
    }
}
```

### 4.8 DTO 与敏感信息隐藏

DTO（Data Transfer Object）用于层间或前后端数据传递，可附带校验；DTO 是边界数据传输模型，不是 Java/Spring 强制规定的层级归属，不固定属于 Controller 层。不直接用数据库映射实体承载请求/响应，是因为实体字段过多且可能包含密码等敏感信息。隐藏敏感信息应在存入 session / Redis 之前完成：定义 DTO 限定传输字段，只暴露允许客户端提交的字段。

常见模型的职责：

| 类型 | 主要用途 | 例子 |
|---|---|---|
| DTO | 接收或传递特定业务数据，通常带请求校验 | `EmployeeCreateDTO` |
| Entity / DO / PO | 数据持久化模型，通常映射数据库表 | `Employee` |
| VO | 返回给客户端的展示数据 | `EmployeeVO` |

这些是常见命名约定，不是框架强制语法；是否需要单独定义取决于系统规模与数据边界。后端绝不应把密码哈希、密钥、内部状态等作为普通用户信息返回。

### 4.9 Nginx 反向代理与路径前缀

Nginx 常见用途是反向代理、负载均衡、静态资源服务与 HTTPS 入口（443 监听 + SSL 终止）；它不限于代理 Java，也可代理 Python、Go、Node.js，不是 Java Web 项目必需的一层。学习阶段直接访问内嵌 Tomcat 的 `localhost:8080` 即可。

课程 Nginx 在 `location /api/` 中配置 `proxy_pass http://localhost:8080/admin/`。按这条前缀规则，外部 `/api/employee/login` 映射到上游 `/admin/employee/login`；若误用 `/api/admin/employee/login`，上游会得到 `/admin/admin/employee/login`，与课程路由不匹配。联调时记录浏览器完整 URL、上游实际 URI 与 Controller 路由；改变 `proxy_pass` 时先检查语法，再用同一个方法和请求体对照。去掉 `proxy_pass` 的 URI 部分可能保留传入路径，尾部斜杠会影响匹配结果。若只有经代理的请求失败，应查路径是否被改写、协议头是否丢失、上游连接是否正确，不要在同一轮同时更改请求路径、认证配置和业务 SQL。依据：[Nginx proxy_pass 规则](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass)。

### 4.10 按现象定位失败阶段

| 现象 | 先查什么 |
|---|---|
| 404 | 后端实际收到的路径，包括代理前缀、应用上下文与类级映射 |
| 405 | HTTP 方法与 Mapping 注解 |
| 415 | 请求的 `Content-Type` 与接口支持的媒体类型 |
| 400 | 路径参数类型、JSON 语法、字段类型及 DTO 校验 |
| 401 | 是否缺少有效身份认证凭证 |
| 403 | 是否通过认证但无相应权限 |
| 成功响应但没写入 | Service 是否执行、是否走预览分支、Mapper 影响行数及事务结果 |

代理链路出现 404 时应同时核对代理前后的路径，不能先假定后端没有映射。

## 五、MVC 映射、参数绑定与返回值

### 5.1 @RequestMapping 与派生注解族

`@RequestMapping` 告诉 Spring MVC：符合哪些条件的 HTTP 请求交给哪个 Controller 方法。除路径外，还可用 HTTP 方法、查询参数、请求头、请求/响应媒体类型等条件匹配请求；不指定 `method` 时默认不限具体 HTTP 方法。类上的 `@RequestMapping` 是共享路径/条件，方法上的映射进一步细化接口。

```java
@RestController
@RequestMapping("/api/admin/employee")
public class EmployeeController {

    @GetMapping("/list")
    public String list() { return "员工列表"; }

    @PostMapping("/save")
    public String save() { return "保存员工"; }
}
```

`@GetMapping("/list")` 与 `@RequestMapping(value = "/list", method = RequestMethod.GET)` 在该示例的映射语义上等价。派生注解族及其典型业务用途：

| 注解 | 映射的 HTTP 方法 | 典型业务（不是强制规则） |
|---|---|---|
| `@RequestMapping` | 默认不限方法，可自行限定 | 通用/共享映射 |
| `@GetMapping` | GET | 查询 |
| `@PostMapping` | POST | 创建、提交、触发处理 |
| `@PutMapping` | PUT | 整体替换或更新资源 |
| `@PatchMapping` | PATCH | 部分更新 |
| `@DeleteMapping` | DELETE | 删除 |

`@GetMapping` 等是限定 HTTP 方法的派生映射注解，以 `@RequestMapping` 为基础。同一个方法上不要叠加多个 `@GetMapping`/`@PostMapping`/`@RequestMapping` 来企图合并处理；它们都是请求映射注解，不会按这种方式同时生效。要处理多种 HTTP 方法，可在一个 `@RequestMapping(method = {...})` 中声明，或用不同方法分别映射。

注解括号语法：`@RequestMapping("/user")` 等价于 `@RequestMapping(value = "/user")`，因为只指定 `value` 属性时可省略 `value =`。并非所有注解都有 `value` 元素，只有注解确实声明了 `value()` 时才可使用或省略，例如 `@Size(50)` 就是错误的。依据：[Spring MVC Mapping Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html)。

### 5.2 HTTP 方法的语义、安全性与幂等性

| 方法 | 通常用途 | HTTP 语义上的安全性 | HTTP 语义上的幂等性 |
|---|---|---|---|
| GET | 读取资源 | 是 | 是 |
| POST | 提交或创建资源 | 否 | 不保证 |
| PUT | 替换目标资源状态 | 否 | 是 |
| PATCH | 部分修改 | 否 | 不保证 |
| DELETE | 删除资源 | 否 | 是 |

**安全**指按方法语义不要求改变资源状态；**幂等**指对目标资源多次执行相同请求的预期效果与执行一次一致，不意味着每次 HTTP 响应完全相同。第一次 DELETE 返回 `204`、第二次返回 `404`，不妨碍 DELETE 在方法语义上具备幂等性。

POST 不只用于"新增"：登录就是 POST 的典型用法，它也常用于提交任务、复杂查询或执行动作。把 POST 说成"更新"不准确：PUT 通常用于整体替换或更新，PATCH 用于部分更新。HTTP 方法表达语义，具体业务行为取决于接口设计。

### 5.3 参数绑定：@PathVariable、@RequestParam、@RequestBody 与 @RequestHeader

```java
@GetMapping("/{id}")
public String detail(@PathVariable("id") Long id) {
    return "员工ID=" + id;
}

@GetMapping("/list")
public String list(@RequestParam(defaultValue = "1") int page) {
    return "第" + page + "页";
}

@PostMapping("/users")
public String create(@RequestBody UserDTO dto) {
    return dto.name();
}
```

| 注解 | 数据来源 | 主要用途 |
|---|---|---|
| `@PathVariable` | URI 模板 `{id}` | 指定资源，如 `/employees/1001` 中的 `1001` |
| `@RequestParam` | Query / 表单参数 | 分页、筛选，如 `/list?page=1`；也处理 `multipart/form-data` 中的文件字段 |
| `@RequestBody` | HTTP Body | JSON DTO，通过消息转换器读取并转换 |
| `@RequestHeader` | HTTP 请求头 | 如 `Authorization` |
| `@RequestPart` | multipart 部件 | 文件与元数据混合上传 |

`@RequestParam` 不只处理 URL query，还可处理 Servlet 表单参数。`@RequestBody` 不等于自动完成所有验证；字段必填、数值范围等需要 Bean Validation。路径参数、查询参数的类型不匹配可能在调用 Controller 之前报错（如 `MethodArgumentTypeMismatchException`），不能指望进入方法后手动判断。为避免依赖 Java 方法参数名的编译保留设置，初学阶段建议明确写 `@PathVariable("id")`、`@RequestParam("id")`。

POST 请求的常见传参方式可与 `@PostMapping` 自由组合：

```java
@PostMapping("/json")
public String json(@RequestBody CreateUserRequest request) { /* ... */ }

@PostMapping("/form")          // application/x-www-form-urlencoded
public String form(@RequestParam("name") String name) { /* ... */ }

@PostMapping("/{id}/activate") // POST /api/users/15/activate
public String activate(@PathVariable Long id) { /* ... */ }

@PostMapping(value = "/upload", consumes = "multipart/form-data")
public String upload(@RequestParam("file") MultipartFile file) {
    return "文件名：" + file.getOriginalFilename();
}
```

`@PostMapping` 不能与 `@RequestBody` 画等号：请求体可以是 JSON、表单或 multipart 文件，也可以通过 URL 查询参数传参；`@PostMapping` 只负责把请求映射到 Java 方法，不会自动把数据存入数据库，也不会自动把响应状态码设为 201。

### 5.4 @RequestBody、HttpMessageConverter 与 Jackson

```text
请求 JSON（Body）
  → Tomcat 接收 HTTP
  → @RequestBody 参数解析
  → HttpMessageConverter（例如 MappingJackson2HttpMessageConverter）
  → DTO → Controller

Controller 返回对象
  → HttpMessageConverter / Jackson
  → JSON 响应 Body
```

Spring MVC 通过 HTTP 消息转换机制把 JSON 与 Java 对象互转。`ObjectMapper` 是 Jackson 的核心类，负责 Java 对象与 JSON 的双向转换；`TypeReference` 用于带泛型的反序列化。`jackson-annotations` 提供注解，`jackson-core` 实现基础 JSON 流处理，`jackson-databind` 处理数据绑定；单独引入注解模块不能完成对象转换。Boot 3.x 的 `spring-boot-starter-web` 已引入 JSON/Jackson 能力，通常无需单独加 `jackson-annotations`，也不必为了演示 `@Bean` 另注册一份 `ObjectMapper`；若自行注册需了解对自动配置的影响。

常用 Jackson 注解：

```java
@JsonProperty("employee_name")  // 改变 JSON 字段名
private String name;

@JsonIgnore                     // 忽略该属性的 JSON 映射
private String password;

@JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
private LocalDateTime createTime;
```

Java 17+ 可用 `record` 写 DTO：

```java
public record LoginRequest(String username, String password) {}
```

### 5.5 JSON 序列化与密码字段泄露

真实登录接口不要把密码放在 URL 查询串中：URL 可能进入历史记录与日志。应使用 HTTPS 并妥善保护凭据，实现规范的身份验证机制；密码字段只在请求体中传输，服务端存储强密码哈希而非明文或可逆编码。

响应侧不得泄露密码哈希、密钥与内部状态：

- 用 DTO/VO 限定返回字段，不把 Entity 所有字段直接暴露给前端。
- 对确需存在于对象中的敏感属性用 `@JsonIgnore` 排除序列化映射。
- `@Data` 默认生成的 `toString()` 可能打印密码；日志中尤其要小心，可用 `@ToString.Exclude` 排除。
- 创建工具 Bean 时不要把含访问密钥的整个属性对象传给日志，只记录端点类型与是否配置。

未知字段的处理取决于 ObjectMapper 配置：Spring Boot 3 + 常见 Jackson 自动配置默认忽略未知字段，严格模式可拒绝；`@Valid` 不会自动把额外字段当成非法字段。`@JsonAnySetter` 可接收未显式映射的属性，但收集之后仍需按业务规则验证输入。字段缺失不一定导致反序列化失败，可能保留 `null` 或默认值，再由 `@NotNull` 等约束判断。依据：[Spring MVC `@RequestBody`](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/requestbody.html)。

### 5.6 返回值、媒体类型与状态码

`@RestController` 组合 `@Controller` + `@ResponseBody`，使方法返回值通常直接写入 HTTP 响应体，但**不保证一定返回 JSON**：`String` 返回值通常写成文本，对象返回值在配置了相应消息转换器后通常序列化为 JSON；字节流等也取决于返回值类型、媒体类型协商与转换器配置。普通 `@Controller` 还可能进行视图解析。Java 方法返回对象与浏览器收到 JSON 文本不是一回事，中间经过消息转换器。

`ResponseEntity` 可显式控制状态码与响应体：

```java
@PostMapping
public ResponseEntity<Dish> create(@RequestBody CreateDishRequest request) {
    Dish dish = dishService.create(request.name(), request.price());
    return ResponseEntity
            .status(HttpStatus.CREATED)
            .body(dish);
}
```

新增资源**可以**返回 `201 Created`，但 `@PostMapping` 不会自动设置 201，是否设置取决于代码。`ResponseStatusException` 也可表达状态：

```java
throw new ResponseStatusException(HttpStatus.NOT_FOUND, "菜品不存在");
```

通常转成 HTTP 404；异常响应体的具体字段和形式取决于 Boot 错误处理配置、是否启用 Problem Details，不能默认断言一定出现某一套 JSON 字段。

媒体类型由请求 `Content-Type`、`Accept`、`consumes`/`produces` 与消息转换器共同决定：

- 路由声明 `consumes = "application/json"` 却收到 `text/plain` → 415 `HttpMediaTypeNotSupportedException`。
- 未知媒体类型或字段类型转换失败 → 400。
- `@JsonInclude` 控制序列化时的字段包含策略；接口是否允许缺字段由契约决定。

依据：[Spring MVC `@ResponseBody` 与消息转换](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/responsebody.html)。

## 六、校验与异常

### 6.1 Jakarta Validation 约束注解

Spring Boot 3.x 使用 `jakarta.validation.*`，旧 Boot 2.x 项目常见 `javax.validation.*`，不要混用。Spring Boot 3.x 通常需加入校验实现：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

```java
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

public class UserRegisterDTO {
    @NotBlank(message = "用户名不能为空")
    @Size(max = 50, message = "用户名不能超过50个字符")
    private String username;

    @NotNull(message = "年龄不能为空")
    @Min(value = 18, message = "年龄不能小于18岁")
    private Integer age;

    @NotBlank(message = "邮箱不能为空")
    @Email(message = "邮箱格式错误")
    private String email;
}
```

常用约束：

| 注解 | 检查内容 | 注意 |
|---|---|---|
| `@NotNull` | 不能为 `null` | `""`、`"   "` 仍可能通过 |
| `@NotEmpty` | 非 `null` 且非空 | `"   "` 不是空字符串，可能通过 |
| `@NotBlank` | 非 `null`，且至少含一个非空白字符 | 适合用户名等文本；`"   "` 不通过 |
| `@Size(min=6,max=20)` | 字符串长度/集合或数组大小在区间内 | 单独使用时允许 `null` |
| `@Email` | 邮件地址格式 | `null` 默认通过；如必填需结合 `@NotBlank` |
| `@Pattern` | 正则匹配 | `null` 默认通过；如必填需结合非空约束 |
| `@Min` / `@Max` | 数值下限/上限 | 用于数值，`null` 默认合法 |
| `@DecimalMin` | 精确小数边界 | 可用于 `BigDecimal` |

`message` 是校验不通过时的约束错误提示，不是自行向前端发送响应的代码。校验 DTO 不能取代 Service 业务校验、权限校验和数据库约束；例如 `selectCount` 检查不存在后仍可能因并发竞态重复，数据库唯一约束才是防止重复用户名的关键。依据：[Jakarta Validation 约束注解规范](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1.pdf)。

### 6.2 @Size 的属性边界

标准 `@Size` 只有 `min`、`max`、`message` 等属性，**没有 `value` 属性**：

```java
@Size(max = 50)             // 正确：最多 50
@Size(min = 6, max = 20)   // 正确：6 至 20
@Size(min = 50, max = 50)  // 正确：恰好 50
@Size(value = 50)          // 错误：标准 @Size 没有 value 属性
@Size(50)                  // 错误：不能用位置参数代替 max
```

Java 注解并非都有 `value` 属性；只有注解确实声明了 `value()` 元素，且符合省略条件时才能写成 `@Xxx(...)`。例如 `@GetMapping("/login")` 可以，`@Size(50)` 不行。依据：[Jakarta `@Size` API](https://jakarta.ee/specifications/bean-validation/4.0/apidocs/jakarta.validation/jakarta/validation/constraints/size)。

### 6.3 @Valid 与 @Validated

| 比较 | `@Valid` | `@Validated` |
|---|---|---|
| 来源 | `jakarta.validation.Valid` | `org.springframework.validation.annotation.Validated` |
| 主要作用 | 触发级联/对象校验 | Spring 扩展，支持校验分组，常用于开启方法级校验 |
| 分组选择 | 不直接指定分组 | 可指定校验组，如 `@Validated(CreateGroup.class)` |
| 常见位置 | `@RequestBody` DTO 参数、对象字段 | Controller 分组校验参数、Service 类上的方法级校验 |

嵌套对象校验需要两个注解配合：

```java
public class OrderDTO {
    @NotNull
    @Valid
    private AddressDTO address;
}
```

`@NotNull` 保证 `address` 本身不缺失；`@Valid` 表示继续校验其内部约束。仅用 `@Valid`，`null` 引用通常不会因级联校验失败。

Spring Framework 6.1+ 内置 Controller 方法级校验，可直接把 `@NotBlank`、`@Min` 等约束写在方法参数上；此时异常类型与 DTO 对象校验不同。官方建议在这种机制下不要在 Controller 类上额外保留用于 AOP 方法校验的类级 `@Validated`。该机制不能直接套在 Boot 2.7 的旧 MVC 上。依据：[Spring MVC Validation](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)。

### 6.4 校验触发时机与异常类型

```text
客户端发送 JSON
    ↓
@RequestBody 使用消息转换器生成 DTO
    ↓
@Valid 触发 DTO 字段约束校验
    ├─ 通过 → 进入 Controller 方法 → 业务处理
    └─ 不通过 → 进入校验错误处理流程
```

不同输入落在不同阶段，异常类型不同：

| 输入情形 | 典型结果 |
|---|---|
| JSON 语法错误 | 400 `HttpMessageNotReadableException`，未进入方法体 |
| JSON 合法但 DTO 字段约束不通过 | 400 `MethodArgumentNotValidException`，未进入方法体 |
| 路由声明 JSON 但收到 `text/plain` | 415 `HttpMediaTypeNotSupportedException`，未进入方法体 |
| 查询参数非数字 | 400 `MethodArgumentTypeMismatchException`，未进入方法体 |
| 直接对方法参数加 `@Min(1)` 且值为 0 | 400 `HandlerMethodValidationException`（Spring 6.1+），未进入方法体 |
| 未知字段 | 取决于 Jackson 配置，Boot 3 常见默认忽略；不触发校验异常 |
| 字段缺失 | 可能保留 `null`/默认值，再由 `@NotNull` 等判断 |

非法 JSON 与字段约束不通过不是同一个问题：前者在消息转换环节失败，后者通过 Bean Validation 处理。"`@Valid` 失败都抛 `MethodArgumentNotValidException`"只在典型 `@Valid @RequestBody DTO` 对象参数场景成立，方法级校验会抛 `HandlerMethodValidationException`。

校验失败也**不意味着会自动返回自定义 `{code:400,msg:...}` JSON**；默认结果是框架处理的 HTTP 400，统一错误结构需要约定响应模型并配置异常处理。依据：[Spring MVC 对象校验与方法级校验](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)、[Spring Boot 3.5 Validation](https://docs.spring.io/spring-boot/3.5/reference/io/validation.html)。

### 6.5 BindingResult 与自定义处理

如果在该参数**紧邻其后**声明 `BindingResult` / `Errors`，可以在 Controller 方法中自行处理该参数的绑定和校验错误：

```java
record Input(@NotBlank String name) {}

@PostMapping(path = "/local", consumes = "application/json")
ResponseEntity<Void> local(@Valid @RequestBody Input input, BindingResult errors) {
    return errors.hasErrors()
        ? ResponseEntity.unprocessableEntity().build()
        : ResponseEntity.ok().build();
}
```

这里的 422 是控制器主动选择的状态码，不是框架默认。`BindingResult` 只能接住已经产生的绑定或字段校验结果；请求还未成功反序列化成目标对象时，不能用它兜底处理坏 JSON。

### 6.6 全局异常处理

`@RestControllerAdvice` + `@ExceptionHandler` 用于统一异常响应：

```java
@RestControllerAdvice
public class GlobalExceptionHandler {
    // 使用 @ExceptionHandler 处理指定异常
}
```

Mapper 的运行时异常可沿 Service → Controller 调用链传播，由 MVC 异常解析器或 `@RestControllerAdvice` 在适用范围内处理，转换为规范的 HTTP 错误响应。边界是：Filter 中、DispatcherServlet 之外发生的异常不一定能被 ControllerAdvice 接住；安全过滤器也可能有自身的异常处理策略。做统一异常处理时要结合 Spring 版本覆盖相应的异常类型（如 `MethodArgumentNotValidException` 与 `HandlerMethodValidationException`），并明确 HTTP 状态码与统一响应内业务码的关系——HTTP 403 与 JSON 中的 `code: 0` 是两层信息。

### 6.7 实测：MockMvc 八种请求的状态、异常与是否进入方法体

用 Spring MVC 6.2.15、MockMvc、Jackson 消息转换器及 Bean Validation 建立独立控制器，不启动外部 HTTP 服务。测试对照状态、异常类型与是否进入方法体，避免只看 HTTP 数字。两个 JSON 路由都声明 `consumes = "application/json"`，请求模型的 `name` 标注 `@NotBlank`。

| 输入 | 实际结果 | 控制器是否进入 |
|---|---|---|
| JSON 正文只有一个未闭合花括号 | 400，`HttpMessageNotReadableException` | 否 |
| JSON 合法，但 name 只有空格 | 400，`MethodArgumentNotValidException` | 否 |
| 路由声明 JSON，但收到 text/plain | 415，`HttpMediaTypeNotSupportedException` | 否 |
| name 缺失，方法在请求对象后紧接 `BindingResult` | 方法自己返回 422，无全局校验异常 | 是 |
| name 合法，另有未知字段，测试 mapper 关闭未知属性报错 | 200，额外字段未触发约束 | 是 |
| 查询参数 number 是非数字 | 400，`MethodArgumentTypeMismatchException` | 否 |
| 查询参数 number 可转整数但为 0，直接声明 `@Min(1)` | 400，`HandlerMethodValidationException` | 否 |
| 查询参数 number 为 1 | 200 | 是 |

结论：422 是该控制器主动选择的状态码；`BindingResult` 不能兜底坏 JSON；额外字段是否报错是转换器配置；字段约束还需要配置对应的验证器；对 controller 参数直接加约束使用的是 Spring 6.1 起内建的方法校验，不应直接套在 Boot 2.7 的旧 MVC 上。复习表单、JSON 与 multipart 时，可用相同字段名分别提交三种媒体类型，对照控制器读取的是 `@RequestParam`、`@RequestBody` 还是 `@RequestPart`。不要把 400 都写成"参数没填"：正文解析、类型转换、字段约束与业务规则是不同阶段，只有业务规则需要访问已有状态。依据：[Spring `@RequestBody`](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/requestbody.html)、[Spring MVC 校验](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)。

## 七、API 契约

### 7.1 HTTP 请求与响应的组成

HTTP/1.1 请求可分为请求行、请求头与请求体：

```http
POST /api/orders HTTP/1.1
Host: localhost:8080
Content-Type: application/json
Authorization: Bearer <access-token>

{
  "dishId": 1001,
  "quantity": 2
}
```

- **请求行**：方法、目标、版本。
- **请求头**：内容类型、认证凭证、`Accept`（客户端希望接收的响应媒体类型）等。
- **请求体**：具体业务数据，并非所有请求都有。

URL 结构示例：

```text
https://api.example.com:8443/employees/1001?detail=true
  └协议┘ └────域名────┘ └端口┘ └───路径────┘ └─查询参数─┘
```

域名通过 DNS 解析得到 IP；HTTP 默认端口 80、HTTPS 默认 443、8080 常用于开发；Query 需正确 URL 编码。IP 决定与哪台主机通信，端口决定与该主机上的哪个网络服务通信。HTTP 是通信协议，不是某个框架专有的技术；前后端不是直接共享 Java 对象，通常要序列化为 JSON 等可传输数据。

### 7.2 状态码语义

| HTTP 状态码 | 重点含义 |
|---|---|
| 200 | 成功 |
| 201 | 创建资源成功 |
| 204 | 成功但无响应体 |
| 400 | 错误请求 |
| 401 | 缺少有效身份认证凭证 |
| 403 | 拒绝访问、没有相应权限 |
| 404 | 未找到目标资源 |
| 405 | 目标资源不允许该方法 |
| 409 | 资源冲突 |
| 415 | 不支持的媒体类型 |
| 422 | 语义有误、无法处理所包含指令（常见为自定义校验失败响应） |
| 429 | 请求过多 |
| 500 | 服务器内部错误 |
| 502 | 网关收到无效上游响应 |
| 503 | 服务不可用 |

HTTP 的 `401` 不应直接理解成"权限不足"；权限问题常见返回 `403`。实际状态码还取决于认证方案与安全设计。状态码与具体原因不是严格一一对应，表格列的是常见情形，实际应结合日志判断。

### 7.3 OpenAPI、Swagger UI 与 Apifox

- **OpenAPI**：描述 HTTP API 的规范，涵盖路径、参数、请求体、响应等。
- **Swagger UI**：把 OpenAPI 描述呈现为可阅读、可尝试发送请求的文档界面；Swagger 生态不等同于 OpenAPI 规范本身。
- **Apifox**：可导入/管理接口定义、发送调试请求，并提供 Mock、测试流程与协作功能，具体取决于产品版本。

导入 Apifox 之后完全可以在其中测试接口，不必再用 Swagger UI 重复发送同一请求；但接口文档不会代替后端实现、服务器启动或数据库配置，导入后也要注意同步接口变更。文档可能来自代码生成的 OpenAPI，也可能由团队先行设计，二者都是可行流程。Swagger UI 地址与项目集成方式有关，不能一概认定为 `/swagger-ui.html`。

### 7.4 接口文档应记录的契约字段

向前端给出接口文档时，至少记录：

- 请求方法、路径与是否需要认证。
- 请求字段的空值与缺省含义、媒体类型（如 `application/json`）。
- 成功响应的结构与示例数据。
- 失败返回：HTTP 状态码、统一响应内的业务码、客户端如何区分重试、登录失效与参数错误。
- 代理场景下的完整外部 URL 与上游实际 URI。

API 文档中明确是否使用 HTTP 状态码、业务码或二者，以及客户端如何区分不同失败类别，是契约设计的一部分。

### 7.5 JSON 的六类值

```json
{
  "id": 1001,
  "name": "Tom",
  "skills": ["Java", "SQL"],
  "active": true,
  "email": null,
  "department": { "name": "研发部" }
}
```

JSON 的六类值：对象 `{}`、数组 `[]`、字符串（双引号）、数字（不带引号，JSON 本身不区分 Java 的 `int` 与 `double`）、布尔（小写 `true`/`false`）、空值（小写 `null`，与字符串 `"null"` 不同）。标准 JSON 不允许注释或末尾多余逗号；根值并不必须是对象，也可以是数组或标量。

### 7.6 实测：GET 请求失败与空响应关闭

课程 `HttpClientUtil.doGet` 只有 HTTP 200 才取正文。遇到 503 会返回空字符串，上层无法区分非 200 与其他空结果。若 URI 构建或执行请求在得到响应前失败，`finally` 中无条件调用 `response.close()` 会产生新的空指针异常，后面的客户端关闭也不会执行。用课程原 Java 文件和本机回环服务，已验证正常 200、503 正文丢失以及非法 URI 后空响应关闭三种情况。

工具中定义了五秒超时配置，源码中的 POST 路径调用了 `setConfig`，GET 路径没有应用这份配置；不能从常量名推断所有请求都受五秒约束。Apache HttpClient 4.5 的连接池取连接超时、建连超时与等待数据超时分别约束不同阶段，不能简单等同为一次业务调用的总耗时上限。客户端应保留 HTTP 状态与可控的错误分类，并在资源获取成功后用 try-with-resources 关闭响应；共享连接池客户端通常在应用生命周期结束时关闭，而非每次请求重建。

回归至少覆盖：正常响应、HTTP 非成功、响应体损坏、建连失败、读取超时。对带凭证的请求不要输出完整 URL 或正文，日志只记录必要的错误类别与请求标识。业务层应区分外部系统暂时故障与用户凭证被拒，不能把网络失败统一伪装成账号不存在。第三方响应 5xx 能否重试，要结合操作是否可安全重试、失败是否暂时性以及重试预算判断；创建类操作通常要先设计幂等约束。依据：[Apache HttpClient 4.5 RequestConfig](https://hc.apache.org/httpcomponents-client-4.5.x/current/httpclient/apidocs/org/apache/http/client/config/RequestConfig.html)。

### 7.7 官方参考资料

- [Spring Framework：IoC 容器与 Bean](https://docs.spring.io/spring-framework/reference/core/beans/introduction.html)
- [Spring Framework：依赖注入与构造器注入](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html)
- [Spring Framework：AOP Around Advice](https://docs.spring.io/spring-framework/reference/core/aop/ataspectj/advice.html)、[AOP 代理与自调用](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html)
- [Spring Framework：组件扫描与 stereotype 注解](https://docs.spring.io/spring-framework/reference/core/beans/classpath-scanning.html)
- [Spring Framework：Servlet Request Processing](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/sequence.html)、[特殊组件](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/special-bean-types.html)
- [Spring Framework：Mapping Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html)、[`@RequestBody`](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/requestbody.html)、[MVC Validation](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)
- [Spring Framework：Handler Interception](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet/handlermapping-interceptor.html)、[Interceptor 配置](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config/interceptors.html)
- [Spring Framework：事务注解、代理与回滚规则](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
- [Spring Boot：`@SpringBootApplication`](https://docs.spring.io/spring-boot/reference/using/using-the-springbootapplication-annotation.html)、[构建系统与 Starter 列表](https://docs.spring.io/spring-boot/reference/using/build-systems.html)、[代码结构](https://docs.spring.io/spring-boot/reference/using/structuring-your-code.html)、[自动配置开发](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)、[外部化配置](https://docs.spring.io/spring-boot/reference/features/external-config.html)
- [Lombok：`@Data`](https://projectlombok.org/features/Data)、[`@RequiredArgsConstructor`](https://projectlombok.org/features/constructor)、[变更记录](https://projectlombok.org/changelog)
- [Jakarta Validation `@Size`](https://jakarta.ee/specifications/bean-validation/4.0/apidocs/jakarta.validation/jakarta/validation/constraints/size)、[Bean Validation 3.1 规范](https://jakarta.ee/specifications/bean-validation/3.1/jakarta-validation-spec-3.1.pdf)

## 修订记录

| 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|
| "有构造器就不需要 `@Autowired`" | 条件不完整，多构造器场景会注入失败 | Spring 4.3 起仅当类只有一个构造器时可隐式注入；存在多个构造器时必须用 `@Autowired` 明确指定使用哪一个 | 增量「三、Java / Spring 基础增量」审校；Spring 依赖注入文档 |
| ThreadLocal "Thread 是 key" | 与同段前半句自相矛盾，概念错误 | 每个 `Thread` 持有 `ThreadLocalMap`，key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离的强引用值 | 增量「二、黑马点评项目」审校 |
| "有接口就必然使用 JDK 代理" | 把框架默认策略当成不变规则 | 代理类型取决于框架版本与配置，Boot 可配置 `spring.aop.proxy-target-class`；以实际 Bean 类型与调用路径为准 | clean/21「审校补充」；Spring AOP 代理文档 |
| `@Around` 通知写 `return method.invoke()` | 示例调用了未定义的 `method`，缺少必要参数 | 接收 `ProceedingJoinPoint` 并调用 `joinPoint.proceed()`，正确返回结果并传播异常 | clean/21「核对结论」；AOP Around Advice 文档 |
| "`@PostConstruct` 在 BeanPostProcessor 前置全部完成后单独执行" | 生命周期阶段描述错误 | `@PostConstruct` 由 `CommonAnnotationBeanPostProcessor` 在初始化前处理阶段调用，不同处理器各有排序 | clean/22「核对结论」；BeanPostProcessor 文档 |
| "`@Bean` 必须与 `@Configuration` 同时使用" | 过度限定 | `@Bean` 也可出现在其他受 Spring 管理的组件中；区别是 full 模式的 CGLIB 增强与 lite 模式的普通方法调用 | clean/21「核对结论」；组件扫描文档 |
| "只有一个匹配 Bean 才能注入" | 遗漏多候选消歧机制 | 多候选时可用 `@Qualifier`、`@Primary` 或名称匹配消歧；无候选时启动报依赖无法满足 | clean/21「核对结论」 |
| "组合就是一个对象持有另一个对象" | 严格 UML 中只能说明关联/has-a | 组合强调强整体—部分关系与生命周期归属；Controller 持有单例 Service 通常不按严格组合解释 | clean/21「核对结论」 |
| "`@Data` 自动生成全参构造方法" | 注解功能错误 | `@Data` 组合的是 `@Getter`、`@Setter`、`@ToString`、`@EqualsAndHashCode`、`@RequiredArgsConstructor`，无必需字段时通常产生无参构造 | clean/21「核对结论」；Lombok `@Data` 文档 |
| "`@Size(value = 50)` / `@Size(50)` 表示恰好 50" | 标准 `@Size` 没有 `value` 属性 | 写 `@Size(min=50,max=50)` 才是恰好 50 | clean/21「核对结论」；Jakarta `@Size` API |
| "`@Valid` 失败都抛 `MethodArgumentNotValidException`" | 版本与场景限定缺失 | 典型 `@Valid @RequestBody DTO` 抛该异常；Spring 6.1+ 方法级校验抛 `HandlerMethodValidationException`；紧邻 `BindingResult` 可自行处理 | clean/21、clean/22 核对；MVC Validation 文档 |
| "`@Valid` 失败后自动返回自定义 `code/msg` JSON" | 不严谨 | 通常发生校验异常并返回框架默认错误；统一格式由 `@RestControllerAdvice` 等配置决定 | clean/21「核对结论」 |
| "`preHandle` 返回 `false` 就自动返回 401" | 拦截器返回值的语义被误解 | `false` 只中断 Handler，需代码设置 401 或使用异常处理机制 | clean/22「易错点」 |
| "任何情况下 `afterCompletion` 都会执行" | 执行条件缺失 | 只对已通过 `preHandle` 的拦截器回调，受异常、异步调度与多拦截器顺序影响 | clean/22「易错点」；Handler Interception 文档 |
| "响应体可在 `postHandle` 统一修改" | 写出时机误判 | `@ResponseBody`/`ResponseEntity` 的响应可能在 HandlerAdapter 内已写出或提交，应使用 `ResponseBodyAdvice` | clean/21、clean/22 核对 |
| "Spring MVC 负责 Controller → Service → DAO → 数据库" | 职责混淆 | 三层是常见项目分层；Spring MVC 负责 Web 处理，不强制业务与持久化层 | clean/21、clean/22 核对 |
| "只配 `spring.datasource.url` 就自动生成 `JdbcTemplate`" | 条件缺失 | 自动配置还依赖类路径、驱动、属性与用户已定义 Bean 等条件 | clean/21、clean/22 核对；自动配置文档 |
| "Spring Boot 自带 Tomcat / 等于 Tomcat" | 过度简化 | 常见 Servlet Web Starter 默认引入内嵌 Tomcat，可替换为其他服务器；非 Web 应用不启动 Web 服务器 | clean/21、clean/22 核对 |
| "传统 Spring MVC 必须使用 XML" | 过时表述 | 非 Boot 的 Spring MVC 也可用 Java 配置与注解，XML 是历史常见方式而非必需 | clean/21「核对结论」 |
| "Web Starter 永远叫 `spring-boot-starter-web`" | 版本差异缺失 | Boot 3 常用 `spring-boot-starter-web`；Boot 4 推荐 `spring-boot-starter-webmvc`，旧名已弃用 | clean/21、clean/22 核对；Starter 列表 |
| "`@RestController` 一定返回 JSON" | 返回值类型被忽略 | 返回值可为文本、对象或字节流，取决于类型、消息转换器与内容协商 | clean/21、clean/22 核对 |
| "`@Value("${server.port}")` 默认就是 8080" | 隐含解析风险 | 属性可能未显式存在，应写 `@Value("${server.port:8080}")`；配置值也不保证等于实际监听端口 | clean/22「核对结论」 |
| "`@ConfigurationProperties` 注解一加就能注入" | 注册步骤缺失 | 需通过 `@ConfigurationPropertiesScan`、`@EnableConfigurationProperties` 或 `@Bean` 注册为配置属性 Bean | clean/22「核对结论」 |
| "未知 JSON 字段一定不会出错" | 配置依赖被忽略 | Boot 3 常见 Jackson 配置默认忽略未知字段，但取决于 ObjectMapper 配置；严格模式可拒绝 | clean/21「核对结论」 |
| "DTO 固定属于 Controller 层" | 层级归属被绝对化 | DTO 是边界数据传输模型，常用于 Controller ↔ Service，不是框架强制的层级归属 | clean/21「核对结论」 |
| "POST 就是更新" | HTTP 语义错误 | POST 常用于创建/提交/触发处理；PUT 通常整体替换或更新，PATCH 用于部分更新 | clean/21、clean/22 核对 |
| "单例 Bean 意味着整个 JVM 只有一个该类对象" | 作用域范围被夸大 | 是每容器、每 Bean 定义一份实例；业务代码仍可 `new`，同一类可声明多个 Bean 定义 | clean/21、clean/22 核对 |
| "Lombok 升级到新版本即可修复 release 17 编译失败" | 混淆目标字节码与处理器运行环境 | 需显式配置注解处理器路径，Lombok 版本须与运行编译器的 JDK 匹配；`release` 只指定目标字节码 | clean/29 编译实验；Maven Compiler Plugin 文档 |
