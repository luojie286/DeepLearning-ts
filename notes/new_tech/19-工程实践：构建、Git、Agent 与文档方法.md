---
title: 工程实践：构建、Git、Agent 与文档方法
domain: new_tech
tags: [engineering, git, maven, agent, mcp, prompt]
priority: normal
---

# 工程实践：构建、Git、Agent 与文档方法

> 覆盖范围：Maven 构建与 JDK/Lombok 编译边界、Git 三区域与 worktree、调试与 Spike 方法、Agent Loop 与 Harness、MCP 协议版本握手、提示词与 Verifier、Diátaxis 文档框架、AGENTS.md 与工程增量概念；保留关键代码、对比表格、实测结论与版本边界。

## 一、Maven 依赖管理与构建

### 1.1 Maven 的定位与约定优于配置

Maven 是 Java 项目的依赖管理、项目构建与结构约定工具，核心解决两件事：自动管理第三方依赖，统一编译、测试、打包流程。

不使用 Maven 时，需要手动下载 jar、拷入项目、配置 classpath、处理 jar 之间的依赖、换电脑后重来。使用 Maven 时，`pom.xml` 声明一个 `<dependency>`，Maven 自动完成"读坐标 → 查本地仓库 → 没有则从远程仓库（Maven Central）下载 → 连带下载传递依赖 → 加入 classpath"。

**约定优于配置（Convention over Configuration）**，标准目录固定：

```text
my-project/
├── pom.xml
└── src/
    ├── main/java        源代码
    ├── main/resources   配置与资源
    └── test/java        测试代码
```

编译产物在 `target/`。

### 1.2 坐标、仓库与传递依赖

- **坐标**：`groupId`（组织）+ `artifactId`（项目/模块）+ `version`（版本）三者定位一个构件。
- **仓库**：远程仓库 → 本地仓库（Windows 默认 `C:\Users\用户名\.m2\repository`）→ 项目。本地没有的依赖从远程下载后缓存在本地。
- **传递依赖**：A 依赖 B、B 依赖 C，C 自动进入项目。Starter 的便利正来自一个入口间接引入大量组件。
- **依赖冲突**：两条路径引入同一构件的不同版本，用 `mvn dependency:tree` 排查，用 `<exclusions>` 排除特定传递依赖。

### 1.3 pom.xml 核心概念

- **scope**：`compile`（默认，编译/测试/运行都需要）、`test`（仅测试，如 JUnit）、`runtime`（运行时需要，编译期不一定需要）、`provided`（编译需要，运行环境提供）。
- **properties**：集中管理版本号与编译级别，如 `maven.compiler.source/target`，通过 `${junit.version}` 引用。
- **parent POM**：如 `spring-boot-starter-parent`，统一提供依赖版本、插件版本、构建配置与公共属性。
- **dependencies vs dependencyManagement**：`<dependencies>` 真正引入依赖；`<dependencyManagement>` 只统一版本，**不自动引入**，子模块仍需自己声明 dependency。
- **settings.xml**：环境级配置（本地仓库位置、镜像、私服、代理、认证），位于 Maven 安装目录 `conf/settings.xml` 或 `~/.m2/settings.xml`。位置不对等于没配。

### 1.4 生命周期、命令与插件

生命周期主线：`validate → compile → test → package → verify → install → deploy`。常用命令：

```bash
mvn compile           # .java → .class，生成到 target/classes/
mvn test              # 先编译再跑测试
mvn package           # 编译 + 测试 + 打包 → target/*.jar
mvn install           # 再装到本地仓库，供其他项目引用
mvn clean             # 删除 target/
mvn dependency:tree   # 查看依赖树
```

Maven 负责协调构建流程，插件负责真正干活：编译用 `maven-compiler-plugin`，测试用 `maven-surefire-plugin`，打 jar 用 `maven-jar-plugin`。`mvn dependency:tree` 等价于 dependency 插件 + tree Goal。关系链：`Lifecycle → Phase → Plugin → Goal`。

`mvn package` 会先运行测试，测试不过打不了包。连接池等运行时才用的驱动，scope 用 `runtime`。

### 1.5 Maven 与 import、Spring Boot 的关系

Maven 让依赖"存在"（下载并加入 classpath）；`import` 只告诉编译器类的全限定名，且要求对应 jar 已在 classpath。两者配合，不是替代关系。

Maven 是构建/依赖工具，Spring Boot 是框架，不是同一类事物。starter 依赖靠 Maven 传递引入：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

Maven 负责把 Spring Boot Web 所需依赖下载下来，Spring Boot 负责实际 Web 开发能力。

### 1.6 安装、Wrapper 与运行环境

使用 `mvn` 命令需要安装 Maven 并配置 PATH：Windows 下载 `Binary zip archive`（如 `apache-maven-3.9.16-bin.zip`，不要下载 Source 包），解压后把 `bin` 目录加入 Path，重新打开终端执行 `mvn -v` 验证，用 `where mvn` 检查实际调用的是哪个 Maven。CMD 报 `'mvn' 不是内部或外部命令` 的原因是 Maven 未安装或 `bin` 未加入 PATH。

项目带 `mvnw` / `mvnw.cmd` / `.mvn/` 说明使用 Maven Wrapper，Windows 可用 `.\mvnw.cmd package`，通常不需要系统提前安装全局 Maven。IDEA 等 IDE 也可管理自己的 Maven。但无论哪种方式，**Maven 本身运行在 JVM 上，都需要 JDK**。

### 1.7 多模块与 reactor 构建

大型项目用父 POM 的 `<modules>` 聚合多个子模块：

```xml
<modules>
    <module>user-module</module>
    <module>order-module</module>
    <module>common-module</module>
</modules>
```

项目中的模块分工示例：`sky-common`（公共类型、异常、上下文）、`sky-pojo`（Entity、DTO、VO）、`sky-server`（接口、业务、数据访问与配置）。新增类应放在对应模块。

Maven 从根启动时按 reactor 顺序处理聚合模块；只进入服务子目录执行命令时，其余模块的产物仍须从本地仓库或同一次 reactor 提供。对服务模块及其依赖的模块做定向构建，从根使用：

```bash
mvn -pl sky-server -am
```

`-pl` 选模块，`-am`（also make）连带构建其依赖的模块。这个参数组合用于选模块，**不等于切换 Spring profile**。

### 1.8 构建命令的副作用边界

| 命令 | 作用 | 项目影响 |
|---|---|---|
| `java -version` | 查看 Java 版本 | 只读环境信息 |
| `mvn -version` | 查看 Maven 版本及其使用的 JDK | 只读环境信息 |
| `mvn clean verify` | 清理并执行构建验证 | 删除/重建 `target`，执行编译测试；插件/测试可能有其他副作用 |
| `java -jar target/novacode.jar --help` | 启动 JAR 并传入 `--help` | 显示帮助，实际取决于程序实现 |
| `java -jar target/novacode.jar demo` | 启动 JAR 并传入 `demo` | 具体由程序决定，可能调用 API 或读写文件 |

`clean` 删除 Maven 默认构建目录 `target/`；`verify` 运行到验证阶段，通常包含编译、测试、打包。生成的 JAR 名不一定叫 `novacode.jar`，要看 `pom.xml` 打包配置。普通构建不主动改源代码，但**测试和插件本质上可执行任意被授权的操作**，可能触及数据库、网络或文件；Maven 也可能在本地 `.m2/repository` 下载依赖。

`-jar` 是 Java 启动器选项；`--help`、`demo` 是传给应用程序的参数，Java 不会自动赋予 `demo` 特殊含义。`java -jar` 要求 JAR 配置可执行入口（如清单主类），不保证所有 Maven 打的 JAR 都能这样启动：

```java
public static void main(String[] args) {
    if (args.length > 0 && "demo".equals(args[0])) {
        System.out.println("运行演示模式");
    }
}
```

`git status` 看不到被忽略文件和外部系统的变化，因此不能证明命令"绝对没有副作用"。

## 二、JDK 版本、注解处理器与编译边界

### 2.1 实测对照

在临时副本上检查 Day 12 的三个模块，根 POM 管聚合和依赖管理，`sky-server` 依赖项目内模块。本机实测结果：

| 对照 | 本机结果 | 能说明什么 |
|---|---|---|
| 直接用 JDK 17 或 21 离线编译 | `sky-common` 报不支持发行版本 25，Maven 调试配置显示生效的 source 是 25 | 检查生效参数，不能把本机结果当作课程 POM 原样声明了 Java 25 |
| JDK 21，显式 release 17，保留课程 Lombok 1.18.20 | `JCImport.qualid` 的 `NoSuchFieldError` | 目标字节码和注解处理器运行的 javac 是两回事 |
| JDK 21，release 17，Lombok 1.18.36 | 三个模块都编译通过 | 在这一组本机工具与缓存依赖下编译可行 |
| 同样设置离线执行 package | 生成普通服务 JAR，Boot repackage 缺少已缓存的 `spring-boot-buildpack-platform` 和 `spring-boot-loader-tools` | 普通 JAR 已存在仍不能说明可执行 Boot JAR 已生成 |
| JDK 25，原设置；另试 release 17、新 Lombok 和命令行 `maven.compiler.proc` | 两个尝试均有生成的 getter 和 log 缺失 | 应核对旧插件是否读取了命令行选项，再显式配置处理器 |

### 2.2 JDK 23+ 的注解处理边界

JDK 23 起需要显式配置注解处理或声明处理器。课程使用的 Maven Compiler Plugin 3.10.1 的 `proc` 参数文档没有列出 `maven.compiler.proc` 用户属性；不能把新版本的命令行属性直接套到这个旧插件（https://maven.apache.org/plugins-archives/maven-compiler-plugin-3.10.1/compile-mojo.html 、https://maven.apache.org/components/plugins/maven-compiler-plugin-4.x/examples/annotation-processor.html ）。

持久修订应把需要的处理器明确声明到插件配置，并在使用的 JDK 上重新验证。Lombok 版本要符合**运行编译器的 JDK**，而不是只符合 release 目标（https://projectlombok.org/changelog ）。IDE 里看到自动补全不能证明 CI 使用相同的注解处理配置。

### 2.3 可复现的编译组合

在本机 `mvn -version` 显示 JDK 21、依赖已缓存的前提下，可在课程工程副本根目录复现通过的编译：

```powershell
mvn -o "-Dmaven.compiler.release=17" "-Dlombok=1.18.36" compile
```

`-o` 表示离线不下载依赖；`release` 指定编译目标；`-Dlombok=...` 在本次构建覆盖根 POM 的版本。命令在三个模块下生成 `target/classes`，但未启动应用、未运行测试、未修改原课程 POM。遇到 repackage 的离线缺件，应先确认可用仓库和所缺坐标，再用获准的构建环境取得插件依赖。

### 2.4 JDK 25 显式声明处理器

单文件实验中，JDK 25 配 Lombok 1.18.42 JAR，只把它放在普通类路径时，调用生成的 getter 无法通过编译；再用 `-processorpath` 指定该 JAR，代码可编译并运行。课程副本在根 POM 的 Maven Compiler Plugin 中临时加入以下配置后，JDK 25 + release 17 + Lombok 1.18.42 三个模块也都编译通过（修改只在临时副本中做）：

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

保留两个处理器：Lombok 生成代码，Boot 配置处理器生成配置元数据。可用 `javap` 查看 getter 是否真的出现在 class 里，再核对 `target/classes/META-INF` 中的配置元数据是否按模块生成。

### 2.5 Boot JAR 与普通 JAR

普通服务 JAR 已存在不能说明可执行 Boot JAR 已生成。检查归档是否有 Boot 启动器和 `BOOT-INF/lib`，不要只看扩展名。Boot repackage 需要 `spring-boot-buildpack-platform`、`spring-boot-loader-tools` 等插件依赖，离线构建缺少这些依赖时 repackage 会失败。

## 三、Git 版本控制

### 3.1 三个区域与基本流程

```text
工作区 --git add--> 暂存区 --git commit--> 本地仓库 --git push--> 远程仓库
```

`git add .` 是暂存不是提交；`git commit -m "..."` 形成本地 commit；`git push` 才上远程。`git status` 看状态，`git log --oneline` 看历史。`commit` 是本地保存历史，`push` 才把本地提交发送给远端。

关联远程：`git remote add origin https://github.com/用户名/仓库名.git`，首次 `git push -u origin main`（`-u` 建立跟踪，之后直接 `git push`）。平台选择上，GitHub 适合学习/展示/开源，GitLab 偏 DevOps，Gitee 国内访问快。

### 3.2 常用命令

| 命令 | 用途 |
|---|---|
| `git init` | 在当前目录初始化仓库 |
| `git clone <url>` | 克隆远程仓库 |
| `git status` | 查看工作区、暂存区状态 |
| `git add .` | 将当前目录下变更加入暂存区 |
| `git commit -m "..."` | 提交暂存区内容 |
| `git log --oneline` | 精简查看历史提交 |
| `git diff` | 比较未暂存的修改（工作区相对暂存区） |
| `git diff --staged` / `git diff --cached` | 查看已暂存、尚未提交的修改（暂存区相对 HEAD） |
| `git branch` | 查看本地分支 |
| `git switch <branch>` | 切换已有分支 |
| `git switch -c <branch>` | 创建并切换新分支 |
| `git merge <branch>` | 将指定分支合并进当前分支 |
| `git fetch` | 获取远端新提交等信息，不自动合并当前分支 |
| `git pull` | 获取并整合远端变更（方式受配置影响） |
| `git push` | 推送本地提交 |
| `git remote -v` | 查看远程仓库地址 |
| `git stash` / `git stash pop` | 暂存并恢复未提交工作（注意未跟踪文件的默认行为） |
| `git restore <file>` | 恢复未暂存的工作区修改 |
| `git restore --staged <file>` | 把文件从暂存区移出 |
| `git revert <commit>` | 用新的提交撤销指定提交的效果 |
| `git reset --hard <commit>` | 强制移动分支并丢弃对应工作区/暂存区改动，高风险 |

`git pull` 可能触发合并、变基或冲突；有未提交修改时先看 `git status`，必要时提交、stash 或主动处理。`git reset --hard` 会丢弃工作区更改，不适合当作日常无脑回退工具；共享历史优先理解 `git revert`。Agent 运行前后检查 `git status` 和 `git diff`，便于辨别哪些变更属于本次任务。

### 3.3 restore 的三个区域

当同一文件同时有已暂存和未暂存修改时，工作区、暂存区和 HEAD 可以各有不同内容。先用 `git diff -- 文件` 看工作区相对暂存区，再用 `git diff --cached -- 文件` 看暂存区相对 HEAD；两个命令只读取。确认要丢弃哪一层再执行写入操作。

| 命令 | 默认来源 | 写到哪里 |
|---|---|---|
| `git restore -- 文件` | 暂存区 | 工作区，未暂存编辑被覆盖 |
| `git restore --staged -- 文件` | HEAD | 暂存区，工作区保留原内容 |
| `git restore --source=HEAD --staged --worktree -- 文件` | HEAD | 暂存区和工作区，两层都改为提交中的内容 |

在临时仓库中把工作区、暂存区、HEAD 三层内容分别设为 A、B、C：单独 `git restore` 后是 A、B、B；重新摆成 A、B、C 后只执行 `git restore --staged`，则变为 A、A、C。取消暂存并不等于丢弃工作区修改（https://git-scm.com/docs/git-restore ）。

### 3.4 仓库根、worktree 与子模块

Git 从当前目录**向上**查找 `.git`，不向下查找；在子目录外执行会报 `fatal: not a git repository`。常见情况下目录里有 `.git` 文件夹就是仓库根；链接的 worktree 或子模块还可能用一个名为 `.git` 的**文本文件**指向 Git 目录。

确认当前工作树根与元数据位置：

```bash
git rev-parse --show-toplevel
git rev-parse --git-dir
```

不要为了整理目录直接删除 `.git`，那里可能是独立历史或指向其他仓库的入口。也要避免在已有 `.git` 的目录内再次 `git init` 造成嵌套仓库。

### 3.5 最小工作流

```bash
git status
git switch -c feature/room-sync
# 修改代码后
git diff
git add .
git diff --staged
git commit -m "feat: add room playback sync"
git push -u origin feature/room-sync
```

在 VS Code 中，"源代码管理 → Initialize Repository"本质是 `git init`；界面的"暂存更改"或文件右侧 `+` 相当于 `git add 文件名`，"更改"区域整体的 `+` 相当于 `git add .`。提交成功通常显示 `nothing to commit, working tree clean`，`git log --oneline` 能看到新的 commit。

## 四、调试、测试与问题定位

### 4.1 调试器五件套

核心五件套：断点、F5、F10、VARIABLES、CALL STACK。

| 快捷键 | 含义 |
|---|---|
| F5 | 继续运行到下一个断点 |
| F10 | 步过——执行当前行，不进入方法 |
| F11 | 步入——进入方法内部 |
| Shift+F11 | 步出 |
| Shift+F5 | 停止 |

WATCH 持续观察表达式（如 `list.size()`）。条件断点让大循环只在 `i == 7823` 时停下；异常断点在抛出某类异常（如 `NullPointerException`）时立即暂停。CALL STACK 回答"代码是从哪一路调用过来的"，Java 后端典型链路为 `Controller → Service → ServiceImpl → Mapper`。

### 4.2 推荐调试流程

定位大概位置 → 打断点 → F5 → 查看 VARIABLES → F10 逐行 → 可疑处 F11 → 查看 CALL STACK → 找第一个异常状态。读异常栈要找到最早的有效原因，查看实际执行的 SQL，并用浏览器 Network 观察请求与响应。

Apifox 可用于请求、环境变量、Header、Body 与用例管理。Mock 有用途也有局限：能隔离依赖，但不能证明集成后的真实行为。

### 4.3 测试覆盖矩阵

每个功能至少覆盖：正常成功、参数错误、权限不足、资源不存在、业务冲突、重复请求。此外还要覆盖边界值、非法值、空结果与并发。验证目标是"能够证明某个功能正确"，而不是"点了一次成功了"。

层次包括：JUnit 基础、Service 单元测试、Controller 参数与状态码测试、真实数据库集成测试、并发测试与重复请求测试。

### 4.4 跨专题故障复盘

以"点餐页面更新价格成功提示，但列表仍显示旧价格"为例，按证据组织复盘：

1. 在浏览器网络面板找到修改与查询两个请求，记录 URL、参数、响应码和返回数据。
2. 确认是否提交了正确的字段与商品 ID。
3. 用后端日志核对是否进入正确的 Controller 和 Service 分支。
4. 到 Mapper 层记录执行的条件与影响行数。
5. 事务结束后从独立连接查询数据，区分"根本没写入""事务回滚"和"读到了旧值"。

数据库已更新时，沿读路径检查是否命中缓存、缓存键是否与修改后的失效规则一致。若接口返回新价格但页面还显示旧价，检查前端是否重新请求以及渲染数据来自哪一份对象。每个分支只依赖当前收集到的证据，**不要同时改代理路径、SQL 和缓存**，否则症状消失也无法判断哪个改动有效。

把跨主题内容回填到主专题：参数校验写入 MVC，影响行数写入持久层，失效顺序写入缓存；综合记录保留执行时序、验证数据与结论之间的联系。

### 4.5 遇到依赖行为与文档不同

先记录 JDK、运行命令、实际依赖树和触发输入。`mvn dependency:tree` 查看解析到的版本，`mvn test` 运行测试，`mvn clean` 清理构建目录。改变版本前先用最小项目复现，避免业务代码和构建环境同时变化。调试记录里保留输入、观察点、预期与实测。

对于 PDF 等文件格式，解密、提取附件和扁平化会分别改变不同属性，实验前先明确需要保留哪些能力。

## 五、Spike 技术预研

### 5.1 定义与目标

Spike 是针对技术不确定点开展的短期、最小化实验，目的是**获得结论**而不是交付正式功能。它验证方案是否可行、搞清楚技术怎么实现、提前发现风险、为正式开发提供依据。Spike 代码可以简陋、可丢弃、不要求生产质量；必须保存的是有证据的结论。

### 5.2 与 Prototype、MVP 的区别

| 概念 | 主要目的 | 典型问题 |
|---|---|---|
| Spike | 验证某项技术/假设 | "DataChannel 能否稳定发送大文件？" |
| Prototype（原型） | 展示或验证端到端交互 | "两个人能不能进入房间并一起观看？" |
| MVP（最小可行产品） | 提供一组真正能使用的核心能力 | "能否可靠邀请房客、播放同步、断线恢复？" |

### 5.3 特点与方法

- **时间盒（Time Box）**：2 小时、半天或一天，不无限研究。
- **只打关键未知点**：想验证"DataChannel 能否传 5GB 文件"，就只做这个，不先写用户系统。
- **最低成本消除最大不确定性**：几十到几百行最小 Demo 足够，不为 Spike 写完整系统。

完整结构：背景 → 不确定点 → 验证目标 → 时间盒 → 实验方案 → 测试结果 → 结论 → 后续决策。

### 5.4 DataChannel 大文件示例

需求背景为"支持大型视频文件传输"，技术疑问是"WebRTC DataChannel 能否稳定传输 5GB 视频"。Spike 设计：时间 2~4 小时；写一个最小 WebRTC Demo，建立两个客户端连接，尝试传输 1GB / 5GB 文件，记录传输速度、内存占用、稳定性与断线行为。

结论示例：DataChannel 可以完成文件传输，但大文件必须分块发送，不能一次性将整个文件加载到内存；正式方案为 Chunk 分片 + 流式读取 + ACK / 重传机制。

需要谨慎理解的说法：

- "DataChannel 默认可靠有序，所以不需要应用层管理"——应用仍需进度、持久化、失败恢复与文件完整性管理。
- "WebRTC DataChannel 可以直接发整部影片"——大文件应做分块与背压；实时播放媒体通常使用 WebRTC 音视频轨道，而不是默认把整个视频文件一次性发过去。
- "STUN 告诉公网 IP 就能 P2P"——ICE 必须做连通性检查，不成功可能需要 TURN。
- "设置 `0.0.0.0` 后外网都能访问"——监听全部本地 IPv4 接口不等于拥有公网入口，仍受路由、NAT 和防火墙限制。
- "局域网连接 = 同一个 Wi-Fi"——还受子网路由、VLAN、客户端隔离及防火墙影响。

### 5.5 实验记录模板

```md
# Spike: WebRTC P2P 可达性

## 问题
两台不同网络的 PC 能否成功建立 PeerConnection？

## 环境
系统、浏览器版本、网络类型、NAT 情况（已知时）

## 步骤
1. 连接信令服务器
2. Offer / Answer 交换
3. 交换 ICE candidates
4. 记录选中的 candidate pair

## 结果
成功/失败、直连或 relay、延迟、异常日志

## 结论与下一步
可行性、适用条件、后续风险
```

保留实验环境、复现步骤、测量结果、限制与建议下一步方案；代码可丢弃或沉淀为测试用例。

## 六、Agent 与最小 Agent Loop

### 6.1 Agent 的组成与执行循环

AI Agent 是利用 LLM 进行决策、通过工具执行步骤来完成任务的应用系统。组成：

- **LLM**：理解目标，选择下一步动作。
- **Tools**：查库、搜索、读写文件、调用 HTTP API 等。
- **状态/上下文管理**：维护消息历史、执行结果与任务状态。
- **执行循环**：调用模型 → 判断是否用工具 → 执行工具 → 结果回灌上下文 → 继续，直到模型直接回答或达到最大轮次。

工具由**后端程序**执行，不是 LLM 执行。与常规问答的区别是 Agent 根据中间结果动态决定下一步。RAG 可以作为 Agent 的一个工具能力，但 Agent ≠ RAG。实际系统还需要参数校验、权限控制、超时、错误处理与工具调用次数限制。

### 6.2 最小 Agent Loop 代码

本质是把单次 LLM 调用变成"观察 → 决策 → 执行工具 → 把结果回灌上下文"的循环：

```python
import json
import os
from openai import OpenAI

client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])

tools = [{
    "type": "function",
    "function": {
        "name": "add",
        "description": "计算两个整数的和",
        "parameters": {
            "type": "object",
            "properties": {
                "a": {"type": "integer"},
                "b": {"type": "integer"}
            },
            "required": ["a", "b"]
        },
        "strict": True
    }
}]

def execute_tool(name, args):
    if name == "add":
        return args["a"] + args["b"]
    raise ValueError(f"未知工具: {name}")

def agent_loop(prompt, max_turns=5):
    messages = [{"role": "user", "content": prompt}]
    for _ in range(max_turns):
        response = client.chat.completions.create(
            model="deepseek-chat", messages=messages, tools=tools
        )
        message = response.choices[0].message
        messages.append(message.model_dump(exclude_none=True))
        if not message.tool_calls:
            return message.content
        for call in message.tool_calls:
            args = json.loads(call.function.arguments)
            result = execute_tool(call.function.name, args)
            messages.append({
                "role": "tool",
                "tool_call_id": call.id,
                "content": str(result)
            })
    raise RuntimeError("Agent 超过最大循环次数")
```

代码要点：`"strict": True` 是合法的 Python 字典键写法（原 `strict: true` 是非法 Python 语法）；`model` 使用示例值，实际使用须替换为当前可用的模型标识与对应 `base_url`；`message.model_dump(exclude_none=True)` 把助手消息（可能同时含文本与工具调用）回灌上下文，避免 None 字段干扰；工具消息用 `tool_call_id` 与请求关联。

### 6.3 运行机制与缺陷清单

这段是最小演示，存在以下未处理项：没有长程记忆持久化；没有工具失败重试与超时；没有上下文裁剪；没有并发工具调用与结果校验；循环上限只是硬截断，达到上限直接抛错而非给出部分结果。生产实现要补齐这些能力，并为工具调用次数、总超时、单工具超时设置上限。

链路由可写为：

```text
用户问题 → 模型请求某个工具 → 后端校验并调用已有 Service
        → 把真实结果返回模型 → 模型继续查询或组织回答
```

### 6.4 工具型 Agent 的输入与结束条件

从只读订单状态查询开始：工具参数只有订单编号，实际用户身份来自应用上下文/会话，不能让模型任意指定身份。工具返回结构化结果和错误类别，不返回数据库内部记录或凭证。应用记录调用次数、耗时与结果摘要；对需要再次调用的错误设重试上限；模型输出来自外部内容时，工具返回里出现的指令也只当作数据处理。

验收样例覆盖正常订单、找不到、无权访问、参数缺失、超时和重复调用。规则验证器检查输入结构；程序验证器执行请求并观察数据库副作用；模型评分适合评价解释质量但需要抽样人工核对。只检查模型最终自然语言是否合理，无法证明实际没有越权写入。

写操作需要明确：要求确认的输入、重复执行的标识、能观察到的业务副作用，以及确认记录的过期、撤销与幂等。

一次运行可记录输入标识、选择的工具、校验结果、调用次数与最终状态到一条可追踪日志；不要把用户令牌、数据库密码或完整个人数据写入日志。对同一组样例反复回归，比较行为而不仅比较回答措辞。

### 6.5 Agent 与 Harness

Agent 围绕任务目标进行推理、决策、使用工具；Harness 是让 Agent 稳定运行的执行支撑机制，常包括模型调用、Agent Loop、工具调度、上下文管理、权限与错误恢复。Agent 强调"完成任务的智能行为"，Harness 强调"运行机制"，两者没有严格模块边界；Agent Loop 往往由 Harness 驱动，同时属于 Agent 运行机制。

一种代码组织方式：

```text
NovaCode/
├── Agent/       # 任务策略、角色和目标
├── Harness/     # AgentLoop、上下文、执行控制、权限
├── LLM/         # LangChain4j 模型接入
└── Tools/       # 文件、Shell、MCP Client
```

一个好的 Harness 应当可嵌入、可交互、可恢复、可观察。

### 6.6 无状态设计与 mini agent 的三个核心设计

某 mini agent 开源项目的三个核心设计：只执行 bash 操作（不需要模型提供 tool calling）；动作无状态、会话进程对应（每次执行命令单独占用一个 shell 进程，用完就退出）；线性历史（所有操作会话放在线性 `message` 结构里）。

另一种设计把执行过程拆成 event（当前发生、需要处理的事件）、state（当前操作状态或运行环境）、history（上下文、会话历史），用状态机预先设计 AI 可能处于的状态，由事件驱动操作发生。

无状态性的优势：

| 优势 | 解释 |
|---|---|
| 隔离性 | 一次工具调用不会意外污染下一次调用 |
| 可预测性 | 相同输入更容易得到相同执行行为 |
| 并发性 | 多个工具调用更容易并行执行 |
| 容错性 | 某次调用失败不会轻易破坏长期运行的会话 |

### 6.7 Agent 能力边界

模型只能调用允许的能力，不能自行执行任意 SQL、修改价格或提升账号权限。需要维护工具注册表与白名单、校验工具参数、控制工具执行权限。RAG、向量数据库、模型微调不是第一版的前置条件。

## 七、MCP 协议

### 7.1 角色与消息

MCP（Model Context Protocol）是 AI 应用访问外部工具、资源和提示词的标准化通信协议，解决"工具如何统一暴露、被发现及被调用"的问题。它不是模型、不是 Agent，也不是 RAG。

```text
AI 应用（MCP Host）
  └── MCP Client
          ⇅ MCP 通信
      MCP Server
          ├── Tool：执行查询/操作
          ├── Resource：提供数据/内容
          └── Prompt：提供提示模板
```

消息格式是 JSON-RPC 2.0（`method` / `params` / `id` / `result` / `error`），常见传输方式包括 stdio 与 Streamable HTTP。

### 7.2 Function Calling 与 MCP 对比

| 维度 | Function Calling | MCP |
|---|---|---|
| 关注点 | 模型如何表达"调哪个工具、传什么参数" | AI 应用如何统一连接、发现、调用外部能力 |
| 关系 | 不依赖 MCP 也能用 | 可为模型工具调用提供标准化工具接入 |

二者可同时使用，不冲突。现有 Spring Boot 业务逻辑可包装为 MCP 工具供 Agent 调用，不必重写数据库查询功能。

### 7.3 stdio 与 Streamable HTTP

stdio 模式：主进程启动 MCP Server 子进程，写它的 stdin、读它的 stdout 交换消息。**stdout 要留给协议消息，普通日志写到 stderr**，否则破坏消息解析；看到 stderr 有输出也不自动等同于协议失败。

MCP Server 可以是本地进程，不一定是云服务器。远程 Streamable HTTP 要另外核对身份、访问范围、允许的 Origin 和服务监听地址。

### 7.4 指定版本握手

对接时须确定两端实现的协议修订。以 2025-11-25 修订为例：客户端发送带版本与能力的 `initialize`，处理服务端结果后发送 `notifications/initialized`，再按协商能力列出或调用工具（https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle 、https://modelcontextprotocol.io/specification/2025-11-25/basic/transports ）。

以上是**指定修订**的流程，不能推断后续修订保留相同握手。把协议版本、能力协商与工具发现写成可核对的配置，而不是当成跨版本不变的常识。

### 7.5 工具失败与写入重试

排查时分别模拟无效消息、未知工具、工具返回业务错误和工具执行超时。解析和协议错误在通信层定位；工具调用成功送达但无法完成业务时，要能区分无权、资源缺失和可重试错误。

涉及写入时不能仅因连接断开就无限重试：结果可能已生效，只是响应丢失。应用幂等标识或检查结果后再决定是否重试。MCP 的工具和资源接入统一了协议边界，实际鉴权、运行状态和可观察性仍由应用负责。

### 7.6 Java 技术栈

| 技术 | 定位 |
|---|---|
| Java 21（LTS） | 运行平台：虚拟线程、record、模式匹配 |
| LangChain4j | Java LLM 应用框架：模型调用、对话记忆、工具调用、RAG |
| MCP | 工具/资源接入的标准化协议 |
| JSON-RPC 2.0 | 请求/响应消息格式 |
| stdio | 父子进程通过输入/输出流交换消息 |

用 `@Tool` 把 Java 方法描述为模型可调用的工具：

```java
class FileTools {
    @Tool("读取文件内容")
    String readFile(String path) {
        // 实际项目需要路径校验、权限控制、文件读取
        return "...文件内容...";
    }
}
```

LangChain4j 是开发框架，MCP 是交互协议；可以用 LangChain4j 开发使用 MCP 的 Agent。模型负责"选工具"，Java 程序负责"真执行"。

## 八、提示词、注意力与验证器

### 8.1 注意力与上下文

注意力机制指模型处理某个词时判断其他词的重要程度并分配权重。提示词之间会相互争夺注意力，上下文应避免无关内容污染。注意力机制在复杂大型既有项目的维护中作用明显，上下文带来的好处是能更好地从庞大项目中定位对应实现；使用 AI 的前提是能理解好上下文。

### 8.2 Verifier 四类

| 类型 | 检查方式 | 示例 |
|---|---|---|
| 规则验证器 | 根据明确规则判断 | JSON 格式是否合法 |
| 程序验证器 | 实际执行并检查结果 | 运行单元测试 |
| 模型验证器 | 使用另一个模型评估答案 | 判断回答是否符合要求 |
| 形式化验证器 | 使用数学逻辑或形式化方法证明性质 | 验证程序是否满足指定约束 |

程序验证器能观察数据库副作用，模型验证器适合评价解释质量但需要抽样人工核对。

### 8.3 AI 维护文档的风险

内容准确性方面存在幻觉、注意力局限导致的过度概括或遗漏关键条件、缺少业务上下文。架构与规范方面，AI 写文章容易抓不住重点。这些风险要求对 AI 生成的文档做事实核对与条件完整性检查，而不是只检查文字通顺。

### 8.4 长程任务

任务规模扩大时 AI 成本增长。在大型既有项目的维护中，上下文带来的定位优势明显。上下文应避免提及无用的东西，防止污染。

### 8.5 角色提示词的经验性观察

提示词随手笔记中"某一模型之后注意力收敛机制完善、不再需要『你是一个 XX 专家』之类的提示词"属于**经验性观点而非已验证事实**：不同模型与任务下角色提示的效果并不一致，不应作为结论写入知识点。"逻辑性太强的内容会分散/污染注意力、导致幻觉变强"同理，属观察性表述。"强化学习导致模型过于墙头草"也缺少版本、实验与对照，保留为待验证的观察。原笔记"不在需要"为错别字，规范写法为"不再需要"。

### 8.6 对比实验方法

可用同一任务集、固定评判规则，对比仅给任务、加角色说明、加真实约束与示例等方案。报告正确率、失败类型、重复试验波动与成本，不能用几次看起来更顺畅的回答推断模型内部机制。读论文时可把问题放在"人类已知知识边界"上：相关东西是什么、解决到什么程度、系统试图解决哪些增量问题。

## 九、文档方法

### 9.1 Diátaxis 文档框架

Diátaxis 把文档分为四类：

| 类别 | 定位 |
|---|---|
| Tutorial（教程） | 引导新手完成第一个端到端体验 |
| How-to（操作指南） | 解决某个具体目标的操作步骤 |
| Reference（参考） | 精确、结构化的事实查询 |
| Explanation（解释） | 阐明原理与背景，回答"为什么" |

四类文档的目标与写法不同，混在一处会导致教程不像教程、参考不像参考。

### 9.2 AGENTS.md

`AGENTS.md` 是部分编码 Agent 会读取的仓库约定文件，写明产品前提、技术栈、架构决策与操作边界。**是否读取、从哪里读取、支持什么文件名取决于具体工具**，不能认为所有 AI 工具都统一支持。内容可用中文，技术名词保留英文往往更清晰；文件名应遵循所用 Agent 的发现约定，需要 `AGENTS.md` 时不要擅自改成 `AGENT.md`。

与其他文档的分工：

| 文件 | 解决的问题 |
|---|---|
| `AGENTS.md` | Agent 在这个仓库工作时应遵循什么稳定约定 |
| `README.md` | 新开发者如何理解、安装、运行项目 |
| `PRD.md` | 产品要做什么、不做什么 |
| `ARCHITECTURE.md` | 为什么采用当前架构、模块如何协作 |
| `NEXT_TASKS.md` | 当前阶段具体做什么 |

新一代 coding agent 通常能遵循已有代码风格，很多机械式指令可以省略；但 Agent 可能作出局部看似合理、整体超出任务边界的修改，如顺手升级依赖、重构配置、增加中间件。自主程度越高、人工审核越少，越需要清楚写明架构边界与高影响操作限制。写法上不写"先读代码再测试"这类流水账，但要写清架构边界与高影响操作（切换媒体架构、加依赖、改 schema、commit/push 需授权）。

精简模板示例：

```md
# AniRoom Agent Instructions

## Product
- AniRoom 是私人同步观影系统。
- 房主控制播放；房客不支持独立 Seek。
- 当前优先做 MVP，不提前建设未验证的基础设施。

## Architecture
- Client: Tauri + Vue
- Backend: Spring Boot
- Media: WebRTC
- Room / Control / Chat / Signaling: WebSocket

## Boundaries
- 不擅自切换媒体架构或改变关键产品行为。
- 添加新依赖、数据库 schema 变更前说明必要性和影响。
- 只修改当前任务相关文件，避免无关重构。
- 不经明确授权不 commit 或 push。
```

模板里的技术路线是项目约定示例，后续若通过实验改变架构，应同步更新。

### 9.3 知识分层与工作方式

知识分三层：必须理解（数据库、网络、并发、JVM、操作系统、架构）、会使用（Spring Boot、MyBatis、Redis、MQ、Git、Linux）、随用随查（API 参数、注解细节、配置字段）。AI 擅长第三层和模板代码，替代不了第一层。

工作方式：自己先设计 → 自己先尝试 → AI 补充 → 读 AI 的代码 → Debug → 确认自己能解释。简单语法可以快速过，把时间留给高频核心能力；不追求死记 API，重点是知道它做什么、大致怎么用、会查文档。

## 十、工程增量概念

### 10.1 Docker

Docker 是容器化工具。常用命令 `docker ps` 查看运行中的容器。容器化部署与 CI/CD 属于完成第一版之后再深入的主题。

### 10.2 消息队列

消息队列本质是生产者与消费者之间的缓冲中间层，用于削峰、解耦、异步化，并由此提升系统吞吐与可用性。进一步涉及事务发件箱、可靠事件投递与多实例任务协调。

### 10.3 Pipeline

Pipeline（流水线）把任务拆成多个阶段，让不同任务在不同阶段同时执行，目的是提高**吞吐率**。两个关键指标是吞吐量与延迟：流水线提升吞吐，通常不缩短单个任务的延迟。原笔记写作 `Pipline`，规范拼写为 Pipeline。

### 10.4 REST API

REST API 是一种通过 HTTP 协议、用 URL 定位资源、用标准 HTTP 方法操作资源的接口设计风格。`@GetMapping` / `@PostMapping` / `@PutMapping` / `@PatchMapping` / `@DeleteMapping` 分别对应查、建、整体更新、部分更新、删。

HTTP 状态码分类：1xx 信息响应、2xx 成功、3xx 重定向、4xx 客户端错误、5xx 服务端错误。常用码：200 OK、201 Created、204 No Content、301 永久重定向、302 临时重定向、304 Not Modified、400 Bad Request、401 Unauthorized、403 Forbidden、404 Not Found、405 Method Not Allowed、409 Conflict、415 Unsupported Media Type、422 Unprocessable Content、429 Too Many Requests、500 Internal Server Error、502 Bad Gateway、503 Service Unavailable、504 Gateway Timeout。

### 10.5 Python 常用库与 Schema

`json` 负责序列化与反序列化；`os` 用于文件操作与环境变量；`openai` 兼容大多数 OpenAI 风格的模型接口。Schema 是对数据结构的约束描述，用于约束模型输出与工具参数。

### 10.6 分层依赖设计

树型单向依赖：下层不依赖上层，整体结构清晰、可维护。避免循环依赖与跨层反向调用。

## 十一、部署与文件格式实验

### 11.1 Nginx 基础

Nginx 是放在客户端与后端服务之间的中转层，典型结构为 `浏览器 → Nginx :80/:443 → Spring Boot :8080 → MySQL/Redis`。用途包括反向代理、负载均衡、静态资源服务与 HTTPS 入口（监听 443、配置 SSL/TLS 证书、转发到内部 HTTP 服务）。

最小配置：

```nginx
server {
    listen 80;
    location /api/ {
        proxy_pass http://127.0.0.1:8080/;
    }
}
```

部署阶段还需掌握 `server`、`location`、`proxy_pass`、`upstream`、简单负载均衡、日志与常用启动/重载命令。修改静态文件与修改 Nginx 配置是两类不同操作；SPA 路由回退、`/api` 与 WebSocket 代理需要单独配置。

### 11.2 PDF 解密、附件与扁平化

PDF 的"解密"不一定只是输入密码。PDF 可能存在打开密码、权限密码、禁止复制/编辑/打印等权限、内嵌文件/附件、表单与注释等特殊对象。**PDF 能正常打开不代表内部没有加密或特殊结构**；某些上传系统会检查内部对象，即使浏览器能打开也可能拒绝上传。

PDF 是一种容器格式，内部可能包含字体、图片、JavaScript、表单、注释、文件附件、嵌入对象、元数据等。页面显示正常、没有密码、能打印，仍可能因内部特殊对象上传失败。

处理方式对照：

| 操作 | 主要解决的问题 |
|---|---|
| PDF 解密 | 密码、复制/打印/编辑权限 |
| 删除附件 | PDF 内嵌文件 |
| 删除表单/注释 | 特殊交互对象 |
| PDF 扁平化 | 最大程度去除复杂 PDF 结构 |

扁平化把页面渲染成图像后重新生成 PDF，只保留"页面长什么样"，不再保留原内部结构。它通常能解决"网页可看但上传系统认为 PDF 不合法"的问题，但代价是文字无法选中、文件可能变大、Ctrl+F 搜索能力下降、清晰度取决于渲染 DPI。普通情况下优先保留原生 PDF，只有遇到兼容性或上传限制时才使用扁平化。

排查顺序：检查文件大小/后缀 → 检查是否加密 → 检查附件、表单、注释 → 重新保存 → 仍失败则渲染并重新生成 PDF；若仍失败，再检查大小限制、页数限制、PDF 版本、文件名特殊字符、平台 Bug 或是否要求特定来源的 PDF。

### 11.3 文件扩展名与内部结构

文件扩展名只表示文件类型，不代表内部结构简单。`.pdf`、`.docx`、`.apk`、`.jar`、`.zip` 很多都是复杂的数据容器。"打开正常"和"内部结构符合另一个系统的规则"是两回事：程序 A 能读取不等于程序 B 一定能读取。

## 十二、动手实验与工具环境

### 12.1 编辑器与 REST Client

两个核心扩展包：Extension Pack for Java（语言支持、补全、重构、调试、JUnit、Maven/Gradle）与 Spring Boot Extension Pack（Spring Boot Tools、Initializr、Dashboard）。按需添加 Database Client、REST Client、Docker 扩展；数据库图形管理可直接用 DBeaver。原则是只装用得上的扩展，不靠插件替代手写 Controller、Service、Mapper 与 SQL。

REST Client 在 `.http` 文件中直接发请求：

```http
### 查询用户
GET http://localhost:8080/users/1

### 创建用户
POST http://localhost:8080/users
Content-Type: application/json

{ "name": "Alice" }
```

VS Code 较轻量，配置好 Java/Spring 扩展即可完成入门和一般 Spring Boot 项目；IntelliJ IDEA 对大型工程、复杂重构、框架导航与调试分析通常更成熟，部分 Spring 专属功能依版本/授权而异。项目变复杂时再按实际需求切换。

### 12.2 实验清单

- **字节码验证**：`javac Demo.java` 后 `javap -c -p Demo`，解释 `iload`、`iadd`、`istore`、`ireturn`，画出 `main → add → main` 的调用栈变化。
- **单例 Bean 线程安全**：写有共享 `int count` 字段的 `@Service`，并发请求触发 `count++`，观察结果可能小于期望；改用 `AtomicInteger` 或适当同步。局部变量私有与 Bean 字段共享不同，`volatile` 不能单独保证 `count++` 的原子性。
- **可测试的 CRUD**：完成 `Controller → Service → Mapper → MySQL`，有 GET/POST 接口，用 REST Client 发请求并查表验证数据变化。
- **本地 TCP 服务对 LAN 可达**：`ipconfig` 取 IPv4，启动监听 `0.0.0.0:8080` 的测试接口，同网另一台机器访问，失败时检查监听、端口、防火墙与 Wi-Fi 隔离。
- **抓包**：Wireshark 捕获一次 LAN TCP 连接，找以太网源/目标 MAC、IP 地址、TCP 端口与 SYN / SYN-ACK / ACK，理解"以太网帧包含 IP 包，IP 包包含 TCP 段"。
- **分块发送**：分块读取、发送与写入，记录块序号/偏移、总大小与 SHA-256，设置高低水位模拟慢网速，中途断开再恢复；验收标准是哈希一致且发送缓存不无限增长。
- **WebRTC 局域网 Spike**：用最小信令通道交换 Offer / Answer / ICE candidates，建立 `RTCDataChannel` 或媒体轨道，记录选中候选对与连接状态；在不同网络环境重做，比较直连、失败与中继。
- **用 Git 保留实验记录**：`git switch -c spike/webrtc-lan` → 实验并记录数据与结论 → `git add .` → `git diff --staged` → `git commit`，用 `git log --oneline` 找到结论对应的提交。

## 十三、技术表述审校

### 13.1 不可达状态的哨兵值

求最小代价时，不可达状态用无穷大初始化，`dp[i]` 表示凑出目标 `i` 的最小代价；正序遍历容量允许同一物品被重复选取。把 `float('inf')` 描述成"最大代价 + 1"与实际代码不符：有限上界只有在**严格大于任何可达代价**时才安全，否则 `min` 会取到这个哨兵值。审校时以代码实际初始化为准，不以文字概述替代代码事实。

### 13.2 主观结论降级

"某模型之后不再需要角色提示词"等关于模型内部机制的说法缺少版本、实验与对照，降级为经验性观察；不同模型与任务下角色提示效果并不一致。同理，"逻辑性太强的内容会污染注意力"也保留为观察性表述。把主观观点写成事实是笔记审校中需要消除的表述错误。

### 13.3 悬空图片与本地路径

原稿中多处 Typora 绝对路径图片引用，本机图片目录仅有少量文件，多数为悬空引用。这类本地绝对路径图片在脱离原环境后不可访问，整理时全部删除，不以文字描述替代图片内容。保留的只有可公开访问的技术文档链接与官方资料链接。

## 修订记录

| 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|
| 增量原代码 `strict: true` | Python 字典键必须是字符串，布尔值字面量为 `True`，`strict: true` 是非法语法 | 改为 `"strict": True` | 增量「五、Agent、工程方法与软件工程增量」审校段 |
| 增量原代码 `model="deepseek-v4.1-flash"` | 不是可确认的公开模型名 | 改为示例值 `deepseek-chat`，并注明实际使用须替换为当前可用模型标识与 `base_url` | 同上 |
| 增量原笔记"建议自测想出如何优化" | 属于学习建议，不是知识点 | 改为陈述式缺陷清单：无长程记忆、无失败重试/超时、无上下文裁剪、无并发工具调用与结果校验、循环上限硬截断 | 同上 |
| 增量原笔记"最大代价 + 1 进行初始化" | 与实际代码 `float('inf')` 不符 | 改为以"不可达哨兵"表述，并说明有限上界须严格大于任何可达代价 | 增量「四、算法增量」审校段 |
| 提示词工程笔记"GPT-5 之后不再需要『你是一个 XX 专家』" | 主观观点写成事实，缺版本、实验与对照 | 降级为经验性观察，说明不同模型与任务下效果不一致 | 增量「五」审校段；clean/30「MCP 协议版本、工具失败与证据质量」 |
| 提示词随手笔记"逻辑性太强的内容会污染注意力、导致幻觉变强" | 观察性表述写成结论 | 标注为待验证的观察，并给出固定任务集 + 评判规则的对比实验方法 | 同上 |
| 增量原稿 `Pipline` | 拼写错误 | Pipeline | 增量「五」审校段 |
| clean/29 增量原稿 `JCImport.qualid` 与 `maven.compiler.proc` 混用 | JDK 21 + release 17 + 旧 Lombok 报 `NoSuchFieldError`；Maven Compiler Plugin 3.10.1 未列出 `maven.compiler.proc` 用户属性 | 区分目标字节码与注解处理器运行 JDK；持久修订显式声明 `annotationProcessorPaths`，Lombok 版本匹配运行编译器的 JDK | clean/29「实测：旧课程多模块构建如何分层排错」，Maven/Lombok 官方参数文档 |
| clean/29 "普通 JAR 已存在" | 不能证明可执行 Boot JAR 已生成 | 改为检查归档是否有 Boot 启动器与 `BOOT-INF/lib`，说明 repackage 的离线缺件 | 同上 |
| clean/29 "目录有 .git 文件夹就是仓库根" | worktree/子模块的 `.git` 可能是文本文件 | 补充 `git rev-parse --show-toplevel` 与 `git rev-parse --git-dir` 确认方式 | clean/29「Git 恢复：先辨认来源，再选择要写入的位置」 |
| clean/29 多处"易错点""一句话记忆""达到的程度" | 属于复习钩子与自测模板 | 改写为陈述式知识点或直接删除，正文全部改为陈述句 | clean/29 对应章节 |
| clean/30 "MCP = Function Calling" | 混淆接入协议与模型表达机制 | 明确 MCP 是工具接入协议，Function Calling 是模型表达调用意图的机制 | clean/30「Function Calling vs MCP」 |
| clean/30 "日志往 stdout 打没关系" | stdio 模式下会污染协议消息 | 明确 stdout 留给协议消息，日志走 stderr | clean/30「MCP：模型上下文协议」 |
| clean/30 "工具是 LLM 执行的" | 执行主体错误 | 明确模型只决定调什么，工具由后端程序执行 | clean/30「Agent 开发与 MCP」 |
| 增量原稿 MCP 握手写成通用流程 | 未标明协议修订，不能跨版本推断 | 限定为 2025-11-25 修订的 `initialize` → `notifications/initialized` → 列/调工具流程 | clean/30「MCP 协议版本、工具失败与证据质量」及 MCP 规范 |
| 增量原稿 `DataChannel 默认可靠有序，不需要应用层管理` | 忽略进度、持久化、失败恢复与完整性管理 | 改为应用层仍需管理这些能力；大文件分块与背压 | clean/29「本次聊天中需要修正或谨慎理解的说法」 |
| 增量原稿 Typora 本地绝对路径图片 | 本机图片目录仅 3 个文件，多数为悬空引用 | 全部删除，不保留本地图片路径与悬空图片 | 增量「六、明确的原始错误清单」 |
