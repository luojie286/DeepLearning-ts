---
title: 持久层：JDBC、MyBatis 与数据映射
domain: new_tech
tags: [jdbc, mybatis, orm, persistence]
priority: normal
---

# 持久层：JDBC、MyBatis 与数据映射

> 覆盖范围：JDBC 三件套与参数化、ResultSet 的 NULL 与生成键、SQL 注入边界、MyBatis 的 Mapper 代理与结果映射、`#{}` / `${}` 差异、MyBatis-Plus 的条件构造与版本边界，以及持久层分层调用链。

## 一、JDBC 基础

### 1.1 定位、链路与核心对象

JDBC（Java Database Connectivity）是 Java 访问关系型数据库的标准 API。它定义统一接口，不同数据库厂商提供对应的驱动实现。Java 程序通过 JDBC 接口和数据库厂商提供的驱动（如 MySQL Connector/J）与数据库通信。

```text
Java 业务代码 → JDBC API → MySQL JDBC 驱动 → TCP/MySQL 协议 → MySQL 服务器
```

| 对象 / 接口 | 作用 |
| --- | --- |
| `DriverManager` | 获取数据库连接 |
| `Connection` | 一条数据库连接；创建 SQL 执行对象、管理事务 |
| `PreparedStatement` | 执行带参数的 SQL |
| `ResultSet` | 逐行读取查询结果（游标） |
| `SQLException` | JDBC / 数据库访问异常 |

现代 JDBC 驱动通常自动注册，不必手动调用 `Class.forName(...)`。使用 Maven 时添加与 Java / MySQL 版本兼容的 MySQL Connector/J 依赖，例如 `com.mysql:mysql-connector-j:9.6.0`；版本号只是示例，实际使用前需核实可用且兼容的版本。

### 1.2 驱动、URL、端口与协议

```java
String url = "jdbc:mysql://localhost:3306/demo";
String dbUser = "root";
String dbPassword = "123456";

Connection conn = DriverManager.getConnection(url, dbUser, dbPassword);
```

`jdbc:mysql` 选择 MySQL JDBC 驱动对应的 URL 格式，`localhost` 是数据库服务器地址，`3306` 是 MySQL 常见端口，`demo` 是数据库名称。`DriverManager.getConnection(...)` 是静态方法，返回 `Connection` 对象；`Connection` 是接口，变量保存实现该接口的连接对象引用。IP 用于定位机器，端口用于定位这台机器上的哪个服务。

数据库驱动是应用程序中的一个库，它内部实现并使用数据库的应用层协议：协议是规则，驱动是实现这些规则的代码。`jdbc:mysql://localhost:3306/demo` 中的 `localhost:3306` 指向监听该端口的 MySQL Server；TCP 数据不是直接"扔到端口"，而是先建立连接再通过连接发送业务数据。JDBC URL 中的 `java_app` 则指向 MySQL 中的具体数据库。真实项目不应把敏感凭据写死到代码仓库。

### 1.3 四步流程与 CRUD

使用 JDBC 操作数据库通常分为连接数据库、准备 SQL、执行 SQL、处理结果四步。

```java
String url = "jdbc:mysql://localhost:3306/java_app";
String username = "root";
String password = "123456";

Connection conn = DriverManager.getConnection(url, username, password);
String sql = "SELECT * FROM user WHERE id = ?";
PreparedStatement stmt = conn.prepareStatement(sql);
stmt.setLong(1, 1L);
ResultSet rs = stmt.executeQuery();

if (rs.next()) {
    long id = rs.getLong("id");
    String name = rs.getString("username");
    int age = rs.getInt("age");
}

rs.close();
stmt.close();
conn.close();
```

`?` 是值占位符，表示待绑定的参数，而不是任意 SQL 语法。`conn.prepareStatement(sql)` 只创建 `PreparedStatement` 对象，并不执行查询；执行发生在 `executeQuery()` 或 `executeUpdate()`。JDBC 参数编号从 **1** 开始，`setString(1, "Tom")` 绑定第一个 `?`。常见绑定方法包括 `setString`、`setInt`、`setLong`、`setDouble`、`setBoolean` 等。

```java
// 查询
String sql = "SELECT id, username, age FROM user WHERE id = ?";
PreparedStatement ps = conn.prepareStatement(sql);
ps.setInt(1, 1);
ResultSet rs = ps.executeQuery();
while (rs.next()) {
    int id = rs.getInt("id");
    String name = rs.getString("username");
    int age = rs.getInt("age");
}

// 插入
String sql = "INSERT INTO user(username, age) VALUES(?, ?)";
PreparedStatement ps = conn.prepareStatement(sql);
ps.setString(1, "Tom");
ps.setInt(2, 20);
int rows = ps.executeUpdate();

// 更新
String sql = "UPDATE user SET age = ? WHERE id = ?";
PreparedStatement ps = conn.prepareStatement(sql);
ps.setInt(1, 25);
ps.setInt(2, 1);
int rows = ps.executeUpdate();

// 删除
String sql = "DELETE FROM user WHERE id = ?";
PreparedStatement ps = conn.prepareStatement(sql);
ps.setInt(1, 1);
int rows = ps.executeUpdate();
```

| SQL | 常用方法 | 返回值 |
| --- | --- | --- |
| `SELECT` | `executeQuery()` | `ResultSet` |
| `INSERT` | `executeUpdate()` | `int`（影响行数） |
| `UPDATE` | `executeUpdate()` | `int`（影响行数） |
| `DELETE` | `executeUpdate()` | `int`（影响行数） |

`getInt("id")`、`getString("username")` 读取当前行的字段；也可以按从 1 开始的列序号读取，但按列名更清晰。`UPDATE`、`DELETE` 省略 `WHERE` 可能更新或删除整表数据。

### 1.4 ResultSet 游标

`ResultSet` 是具有游标的结果集。刚调用 `executeQuery()` 后，游标通常在第一行之前，不能立即 `getString(...)`，必须先 `next()` 移动到有效行。`next()` 每调用一次只向后移动一行：成功移动到一条记录返回 `true`，没有下一行时返回 `false`。

| 第几次调用 `next()` | 当前行 | 返回值 |
| --- | --- | --- |
| 1 | Tom | `true` |
| 2 | Jack | `true` |
| 3 | Alice | `true` |
| 4 | 最后一行之后 | `false` |

```java
if (rs.next()) { /* 至多处理第一条 */ }
while (rs.next()) { /* 逐行处理所有结果 */ }
```

`while` 才会反复调用 `next()`；一次 `next()` 不会遍历所有行。`ResultSet` 的逐行读取接口并不保证驱动一定逐行从服务器取数据，是否先缓存结果、是否分批获取取决于 JDBC 驱动和配置。

### 1.5 SQL 注入与参数化原理

不安全示例把用户输入拼进 SQL 文本：

```java
String sql = "SELECT * FROM user WHERE username = '" + username + "'";
```

输入为 `' OR '1'='1` 时拼接结果是 `SELECT * FROM user WHERE username = '' OR '1'='1'`，用户数据中的 `OR` 被解析成 SQL 逻辑，查询含义被改变。

```java
String sql = "SELECT * FROM user WHERE username = ?";
PreparedStatement ps = conn.prepareStatement(sql);
ps.setString(1, username);
```

参数化的核心是让用户输入始终保持为数据值，而不是 SQL 可执行结构。实现有两类：服务端预处理（SQL 模板在服务端准备、参数在执行时绑定，MySQL 协议可使用 `COM_STMT_PREPARE`、`COM_STMT_EXECUTE`）与驱动端模拟预处理（驱动按数据库规则对参数安全编码与转义后发送 SQL）。因此"防注入"不等于最终没有 SQL 文本拼接，关键是用户输入是否始终受正确的数据边界约束。

参数化不能解决所有情况：

1. 动态表名、列名、排序方向：`ORDER BY ?` 不能把 `?` 当作任意列名；不要直接拼接用户提供的列名，应使用白名单映射。
2. 部分参数化、部分直接拼接：只绑定 `username` 却拼接 `role`，后者仍有风险。
3. 数据库存储过程或下游代码再次拼接动态 SQL：即使 Java 层安全绑定，后续重新解释数据仍可能带来注入风险。
4. 其他安全问题：SQL 注入防护不能代替身份认证、对象访问权限控制和最小数据库权限。

```java
String sortColumn;
if ("age".equals(input)) {
    sortColumn = "age";
} else if ("username".equals(input)) {
    sortColumn = "username";
} else {
    throw new IllegalArgumentException("不支持的排序字段");
}
String sql = "SELECT * FROM user ORDER BY " + sortColumn;
```

这里允许拼接的内容由程序白名单决定，不直接接受任意 SQL 片段。登录查询也不应保存或直接比较明文密码，应使用加盐密码哈希（如 BCrypt）并在应用层验证。

### 1.6 NULL 映射、生成键与影响行数

游标前移之后，基本类型 getter 仍不能区分空值与零：`getInt("age")` 遇到 SQL NULL 返回 0。需要保留缺失语义时，在读取该列后立即调用 `wasNull()`，或在驱动支持的类型转换范围内用 `getObject("age", Integer.class)`。后续 getter 会改变 `wasNull()` 所指的列。用一个 NULL、一条实际为 0、一个普通正值做三个对照，才能验证映射正确（[ResultSet API](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/ResultSet.html)）。

```java
int raw = row.getInt("age");
Integer age = row.wasNull() ? null : raw;
```

插入成功也有两个独立结果：`executeUpdate()` 返回受影响行数，`getGeneratedKeys()` 返回驱动支持的生成键结果集。单行插入用 `prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)` 请求生成键，先检查影响行数，再调用生成键结果集的 `next()`。多行插入中键的数量、顺序和可用性要用实际驱动验证，不能把教学里的单行现象扩展到所有批量语句。

影响行数为 0 不总表示目标不存在。MySQL 9.7.2 命令行实测中，`UPDATE records SET value = value WHERE id = 1` 匹配已有记录但值未变化，紧接的 `SELECT ROW_COUNT()` 返回 0。客户端的 FOUND_ROWS 选项可能改为统计匹配行而非实际变化行。因此使用 Mapper 或 JDBC 返回值时，要在本项目的连接配置下做"目标存在且值相同"的测试，不能只依据另一客户端的经验。对于库存扣减或状态推进，写入语句本身应有业务条件且成功分支确实改变值；要区别"不存在""条件失败""已到同一状态"，还需结合接口合同与当前数据（[MySQL ROW_COUNT 文档](https://dev.mysql.com/doc/refman/8.4/en/information-functions.html#function_row-count)）。

### 1.7 事务与资源管理

```java
try {
    conn.setAutoCommit(false);   // 关闭自动提交
    // ... 多条 SQL ...
    conn.commit();
} catch (SQLException e) {
    conn.rollback();             // 出错回滚
    throw e;
}
```

`setAutoCommit(false)` 关闭自动提交，由程序控制事务；`commit()` 提交事务；`rollback()` 回滚未提交的事务修改。简化示例没有检查余额、影响行数与并发安全；生产环境还必须在连接归还连接池前正确恢复连接状态，并确保数据库表和存储引擎支持事务（InnoDB）。

资源用 try-with-resources 自动关闭，`Connection`、`PreparedStatement`、`ResultSet` 都实现 `AutoCloseable`。

```java
String sql = "SELECT username FROM user WHERE id = ?";

try (Connection conn = DriverManager.getConnection(url, dbUser, dbPassword);
     PreparedStatement ps = conn.prepareStatement(sql)) {

    ps.setInt(1, 1);
    try (ResultSet rs = ps.executeQuery()) {
        while (rs.next()) {
            System.out.println(rs.getString("username"));
        }
    }
} catch (SQLException e) {
    e.printStackTrace();
}
```

关闭 `Connection` 并不是关闭 MySQL 服务；使用连接池时，`close()` 通常意味着归还连接给池，事务代码归还前要恢复连接状态。实际 Spring Boot 项目常使用数据库连接池（如 HikariCP）复用连接，而不是每次查询都重新进行数据库 TCP 握手。

### 1.8 从 Mapper 调用到结果映射的链路

```java
User user = userMapper.selectById(10L);
```

```sql
SELECT id, username, age FROM user WHERE id = 10;
```

```text
Java
↓
MyBatis（处理映射、参数与结果）
↓
JDBC（通常由连接池获取或复用 Connection）
↓
MySQL JDBC Driver
↓
TCP
↓
MySQL Server（SQL 解析 → 优化器 → InnoDB → Buffer Pool → B+Tree 索引）
↓
结果返回 → ResultSet → Java 对象映射
```

JDBC 是底层数据库访问 API，负责连接、参数绑定、SQL 执行、结果读取；MyBatis 在其上封装 SQL 参数映射、执行和结果对象映射，减少手写模板代码；Spring Boot 负责整合数据源、连接池与 MyBatis / JDBC 等组件，Spring 的声明式事务在更高层封装事务管理。

## 二、MyBatis

### 2.1 定位与 Mapper 代理

MyBatis 是建立在 JDBC 之上的持久层框架，常被称为 SQL Mapper 框架或半自动 ORM 框架：SQL 仍由开发者编写和控制，MyBatis 完成连接管理、参数绑定、结果映射和资源释放。它没有取代 JDBC，底层最终仍要通过 JDBC 与驱动通信。

纯 JDBC 每次都要重复 `Connection → PreparedStatement → 绑定 → 执行 → ResultSet → 逐字段 set 进对象 → 关资源`，项目变大后全是模板代码。MyBatis 把这部分封装掉，例如 `User user = userMapper.selectById(1L);` 一行即可完成查询与映射。

Mapper 接口没有自己写实现类仍可调用，是因为 MyBatis（与 Spring 集成后）在运行时为接口生成代理对象，由代理根据 SQL 映射执行数据库操作。注解适合简单 SQL，复杂动态 SQL 仍常用 XML Mapper。

### 2.2 注解 CRUD 与参数绑定

```java
@Mapper
public interface UserMapper {
    @Select("SELECT * FROM user WHERE id = #{id}")
    User selectById(Long id);

    @Insert("INSERT INTO user(username, age) VALUES(#{username}, #{age})")
    int insert(User user);

    @Update("UPDATE user SET username=#{username}, age=#{age} WHERE id=#{id}")
    int update(User user);

    @Delete("DELETE FROM user WHERE id=#{id}")
    int deleteById(Long id);
}
```

增删改返回的 `int` 是影响行数。`@Insert("""...""")` 中的 `"""..."""` 是 Java 文本块（Text Block），本质还是 String，方便写多行 SQL。`#{username}` 是 MyBatis 参数占位符：在 `insert(User user)` 中对应 `user.getUsername()`，底层转成 `?` 走 `PreparedStatement` 绑定。

多参数 Mapper 用 `@Param` 明确名字，避免仅依赖参数位置或编译器保留参数名。

```java
int markPaid(@Param("id") long id,
             @Param("oldStatus") int oldStatus,
             @Param("newStatus") int newStatus);
```

### 2.3 结果映射与 XML Mapper

数据库一行映射到 Java 对象时，MyBatis 按列名与字段名对应。不一致时有两条路：开启驼峰映射使 `user_name → userName`；或使用 SQL 别名 `SELECT user_name AS userName FROM user`。

```java
@Select("""
SELECT
    id,
    user_name AS userName
FROM user
""")
List<User> selectAll();
```

复杂 SQL 使用 XML Mapper，注解方式与 XML 方式按 SQL 复杂度选择。

```xml
<select id="selectById" resultType="User">
    SELECT * FROM user WHERE id = #{id}
</select>
```

`id` 对应接口方法名，调用 `userMapper.selectById(1L)` 即执行对应 SQL（[MyBatis Mapper XML 文档](https://mybatis.org/mybatis-3/sqlmap-xml.html)）。结果字段与 Java 属性不一致时用显式别名或结果映射，并用含 null 的列校验类型转换；不要仅凭 Entity 能实例化就认定所有列正确填充。对分页查询确认排序在数据库中执行，转换 VO 时只暴露契约需要的字段。

### 2.4 `#{}` 与 `${}` 的差异和安全边界

`#{value}` 通常生成 JDBC 参数占位符，应用值在绑定阶段传入。参数可以表达值，不能随意替换表名、列名和排序方向。若接口允许用户选择排序字段，应把输入映射成代码内部的固定列名，避免把原请求字符串交给 `${...}`。

`${}` 是字符串替换，不可直接拼接不可信输入。`#{}` 的参数绑定解决的是这一处 SQL 结构与数据混淆的问题，不能代替权限校验、约束与动态 SQL 的白名单。参数化解决不了动态表名/列名/排序方向、部分拼接、存储过程或下游代码再次拼接动态 SQL 等情形，也不代替认证与对象权限控制。

### 2.5 Mapper 返回值契约与状态条件更新

课程 Day 12 的 `OrderMapper.update(Orders)` 返回 `void`，XML 更新条件是 `where id = #{id}`，可按对象非空字段拼接更新语句。若要落实"只允许从待支付推进到待接单"，应单独定义带旧状态条件的语句，并让 Mapper 返回 `int`。只改 Java 返回类型而不改 `WHERE`，两个先后到达的写入仍都可能成功。

```java
int markPaid(@Param("id") long id,
             @Param("oldStatus") int oldStatus,
             @Param("newStatus") int newStatus);
```

```sql
UPDATE orders
SET status = #{newStatus}
WHERE id = #{id} AND status = #{oldStatus}
```

这段 SQL 只演示状态转换条件；实际支付还要在合适的事务内处理支付状态、时间和幂等标识。SQL 中的 `#{...}` 由 Mapper 绑定，直接在 MySQL 客户端执行时需使用客户端参数或测试字面量。返回 0 时应结合最终状态判断重复、目标缺失或冲突。

Mapper 返回影响行数时，接口要明确 0 的含义：可能是目标不存在，也可能是条件不满足或语义由驱动设置影响。写接口测试时同时检查输入、影响行数和最终库状态。若开启批量执行，执行结果的获得时机也可能与逐条执行不同，测试应使用项目实际驱动和配置。

## 三、MyBatis-Plus 与数据映射

### 3.1 Entity 映射注解

```java
@Data
@TableName("`user`")
public class User {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String username;
    private String password; // 实际存储应为安全的密码哈希
}
```

`@TableName` 指定实体映射的表名。反引号是 MySQL 标识符引用语法（如 `` `user` ``），不是 Java 注解的特殊语法；并非所有数据库都使用 MySQL 式反引号，且 `user` 在不同数据库上下文中的关键字地位可能不同，加引号主要用于避免标识符与保留字冲突。MyBatis-Plus 一般默认支持驼峰映射，如 `UserInfo` 对应 `user_info`，通常不必为了这一点强制写 `@TableName("user_info")`；只有实际表名不同或全局配置修改过时，显式声明才很有帮助。

`@TableId(type = IdType.AUTO)` 说明 `id` 是主键并使用数据库生成的自增主键策略，数据库主键列也应相应支持自增。其他常见策略有 `IdType.ASSIGN_ID`（框架分配 ID，默认采用雪花算法相关生成器）与 `IdType.INPUT`（插入前由应用提供 ID）。注解描述的是 MyBatis-Plus 的映射策略，不会单凭这行 Java 代码把现有数据库列改成自增。

### 3.2 BaseMapper 与 Mapper 注册

```java
@Mapper
public interface UserMapper extends BaseMapper<User> {
}
```

`extends BaseMapper<User>` 继承通用 CRUD 方法，例如 `selectById`、`selectList`、`insert`、`updateById`、`deleteById`。`@Mapper` 让接口被 MyBatis 的 Mapper 注册机制发现，前提是扫描配置正确；启动类上的 `@MapperScan("com.sky.mapper")` 是另一种注册方式，正常配置下不需要每个接口同时重复配置。没有手写 `UserMapperImpl` 也能调用，是因为框架在运行时创建 Mapper 代理对象。

`userMapper.selectById(1L)` 概念上执行"按主键查 `User` 对应表"，但具体 SQL 字段、逻辑删除条件等受配置影响，不能保证固定生成某一条字面完全相同的 SQL。复杂 SQL 可自定义 Mapper 方法，并用 SQL 注解或 XML 映射实现；声明一个方法本身不会自动让任意复杂查询获得实现。

Spring AOP 代理与 MyBatis Mapper 代理都涉及代理，但职责不同：Spring AOP 代理拦截 Spring Bean 的方法调用，用于事务、切面增强等；MyBatis Mapper 代理把 Mapper 接口调用转换成 MyBatis 执行流程。

### 3.3 LambdaQueryWrapper 条件构造

```java
LambdaQueryWrapper<User> wrapper = new LambdaQueryWrapper<>();

wrapper.eq(User::getAge, 18)
       .like(User::getName, "张")
       .ge(User::getScore, 90);
```

对应的逻辑条件是 `WHERE age = ? AND name LIKE ? AND score >= ?`，参数示意依次为 `18`、`%张%`、`90`。这只是便于理解的 SQL 示意；真实打印 SQL、占位方式、表名依赖具体 MyBatis-Plus 配置与执行环境。`eq` 表示相等（`=`），`like` 默认在关键词两侧加 `%`，`ge` 表示大于等于（`>=`），不显式连接时多数链式条件默认使用 `AND`。

`User::getName` 是方法引用：普通 `QueryWrapper` 传数据库字段名字符串 `eq("name", "张三")`，`LambdaQueryWrapper` 传实体方法引用 `eq(User::getName, "张三")`。后者借助 MyBatis-Plus 的字段解析机制和实体映射提高类型检查与重构支持，不表示 Java 此刻对某个 `User` 对象执行了 getter；字段实际如何对应数据库列仍受实体映射、注解、命名规则影响。

条件参数为 `false` 时该查询条件不加入；条件可嵌套形成括号。

```java
String keyword = "张";
Integer minAge = 18;

LambdaQueryWrapper<User> query = new LambdaQueryWrapper<User>()
    .like(keyword != null && !keyword.isEmpty(), User::getName, keyword)
    .ge(minAge != null, User::getAge, minAge);

LambdaQueryWrapper<User> nested = new LambdaQueryWrapper<User>()
    .eq(User::getAge, 18)
    .and(w -> w.like(User::getName, "张")
               .or()
               .like(User::getName, "李"));
```

后一段逻辑上相当于 `age = 18 AND (name LIKE '%张%' OR name LIKE '%李%')`。

`selectCount` 的典型用法如下，常用 MyBatis-Plus 版本返回 `Long`。

```java
Long count = employeeMapper.selectCount(
    new LambdaQueryWrapper<Employee>()
        .eq(Employee::getUsername, username)
);
```

类似 SQL 是 `SELECT COUNT(*) FROM employee WHERE username = ?`，参数一般交由 ORM 预编译绑定。`count > 0` 只用于用户体验层面的"用户名已存在"检查；数据库应设置 `UNIQUE(username)` 并处理重复键异常，以防并发注册（[MyBatis-Plus 条件构造器](https://baomidou.com/guides/wrapper/)）。

### 3.4 Lambda、方法引用与集合 API 的版本边界

Lambda 需要具有兼容的目标函数式接口类型。函数式接口的关键是只有一个抽象方法，允许 `default` 和 `static` 方法；`Consumer`、`Supplier`、`Function`、`Predicate` 是四种常用核心接口，并非 Java 中仅有的四种。`->` 表示 Lambda，`::` 表示引用已有方法或构造器，两者都需要兼容的目标类型；`User::getName` 是可以被框架检查、解释的引用，不会立即调用某个对象上的 `getName()`。

`filter`、`map` 属于 Stream 中间操作；`List.forEach`、`List.sort` 与 Stream 的方法不要混为一谈，`forEach` 是执行操作，`map` 才是元素转换。Lambda 捕获局部变量时必须为 `final` 或 effectively final，该限制只针对被捕获的局部变量与方法参数，不等于 Lambda 内无法修改任何对象的状态。

版本边界影响示例能否运行：

| 写法 | 版本要求 | 行为 |
| --- | --- | --- |
| `Stream.toList()` | Java 16+ | 返回不可修改的 List；Java 8 用 `collect(Collectors.toList())` |
| `List.of("Alice", "Bob")` | Java 9+ | 返回不可修改的 List；Java 8 用 `Arrays.asList(...)` |
| `Arrays.asList(5, 2, 8, 1, 9)` | Java 8+ | 返回长度固定的 List，允许修改已有元素或排序，不能 `add` / `remove` |

官方资料：[Lambda Expressions](https://docs.oracle.com/javase/tutorial/java/javaOO/lambdaexpressions.html) · [Method References](https://docs.oracle.com/javase/tutorial/java/javaOO/methodreferences.html) · [Java 16 Stream API](https://docs.oracle.com/en/java/javase/16/docs/api/java.base/java/util/stream/Stream.html) · [Java 9 List API](https://docs.oracle.com/en/java/javase/9/docs/api/java/util/List.html)。

### 3.5 数据访问异常与映射性能

`DataAccessException` 是 Spring 的持久层异常体系，统一封装 SQL 执行失败、主键冲突、连接异常，以及 Redis、Spring JDBC、MyBatis 等数据访问异常。应用可以针对该体系统一处理持久层失败，而不必分别处理各框架异常类型。

N+1 查询指查询主记录后再逐条发起关联查询，产生额外数据库往返。处理思路是通过连接查询或批量映射一次取得所需数据，具体方案依 ORM 配置与查询结构而定。

## 四、分层架构与调用链

### 4.1 各层职责

```text
Controller → Service → Mapper → MyBatis → JDBC → MySQL Driver → MySQL
```

| 层 | 职责 | 不应误解为 |
| --- | --- | --- |
| Controller | 接收 HTTP 请求、参数绑定、组织响应 | 网络服务器本身 |
| Service | 组织业务规则、必要的事务边界 | 必须只做简单转发 |
| Mapper | 把 Java 方法映射为数据库操作 | 真正存数据的数据库 |
| MyBatis | SQL 映射、参数绑定、结果映射 | JDBC 的网络协议实现 |
| JDBC | Java 访问关系型数据库的 API 规范 | MySQL 本身 |
| JDBC Driver | 实现 JDBC，与数据库协议通信 | Spring MVC 的一部分 |
| MySQL Server | 存储数据并执行 SQL | Java 代码的一部分 |

认证授权优先考虑 Spring Security 等安全框架，不要仅靠 MVC 拦截器构建完整安全边界。Controller 处理协议层，Service 处理业务规则与事务，Mapper 只做数据访问，数据库负责持久化与约束。

### 4.2 一组连贯代码示例

以下代码表达流程，省略 import 与构造器细节，需要配置相容的 Spring Boot、MyBatis、数据源和 `users` 表才能实际运行。

```java
// 实体/响应数据
public record User(Long id, String name) {}
```

```java
@RestController
@RequestMapping("/api/users")
public class UserController {
    private final UserService service;

    public UserController(UserService service) {
        this.service = service;
    }

    @GetMapping("/{id}")
    public ResponseEntity<User> getUser(@PathVariable("id") Long id) {
        User user = service.getById(id);
        return user == null
            ? ResponseEntity.notFound().build()
            : ResponseEntity.ok(user);
    }
}
```

```java
@Service
public class UserService {
    private final UserMapper mapper;

    public UserService(UserMapper mapper) {
        this.mapper = mapper;
    }

    public User getById(Long id) {
        return mapper.findById(id);
    }
}
```

```java
@Mapper
public interface UserMapper {
    @Select("SELECT id, name FROM users WHERE id = #{id}")
    User findById(@Param("id") Long id);
}
```

调用 `UserMapper.findById(123)` 后，MyBatis 处理映射、参数与结果，JDBC 通常由连接池获取或复用 `Connection`，MySQL JDBC Driver 通过网络与 MySQL Server 通信执行 `SELECT`，结果再映射为 `User` 返回给 Service 与 Controller。

## 五、限定与未验证项

- 影响行数的实验结论限定在 MySQL 9.7.2 命令行环境；客户端 FOUND_ROWS 选项会改变 `ROW_COUNT()` 的口径，结论不能跨客户端直接套用。
- 单行插入的生成键现象不推广到多行批量语句；批量场景的键数量、顺序和可用性要用实际驱动验证。
- `ResultSet` 是否先缓存结果、是否分批获取取决于 JDBC 驱动和配置，逐行读取接口不保证逐行从服务器取数。
- MyBatis-Plus 打印 SQL、占位方式、表名依赖具体配置与执行环境；`@TableId` 等注解只描述映射策略，不修改数据库列定义。
- 状态条件更新的 SQL 片段只演示条件本身，实际事务、幂等和支付状态处理属于业务设计。
- 参数绑定保护正确绑定的值，动态 SQL 结构仍需白名单等控制；防注入不代替认证、对象权限与最小数据库权限。

## 修订记录

下表按「原表述 → 问题 → 修正 → 依据」记录本次整理发现并修正的技术问题。

| 原表述 | 问题 | 修正 | 依据 |
| --- | --- | --- | --- |
| `getInt("age")` 等基本类型 getter 能表达 SQL NULL | 基本类型 getter 遇 NULL 返回 0，混淆空值与零 | 用 `wasNull()` 或 `getObject(col, Integer.class)` 保留缺失语义；说明后续 getter 会改变 `wasNull()` 所指列 | clean/19 JDBC 读取实验；[ResultSet API](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/ResultSet.html) |
| `executeUpdate()` 返回插入记录的主键 | 实际返回影响行数，主键需另行请求 | 用 `Statement.RETURN_GENERATED_KEYS` 加 `getGeneratedKeys()`，先查影响行数再读键；多行键顺序需驱动验证 | clean/19 审校补充 |
| `UPDATE` 影响行数为 0 表示目标不存在 | 匹配但值未变化时也为 0，客户端选项还会改口径 | 保留 MySQL 9.7.2 命令行实测与 FOUND_ROWS 限定，要求结合最终状态区分不存在、条件失败、已到同一状态 | clean/19 实测；[MySQL ROW_COUNT 文档](https://dev.mysql.com/doc/refman/8.4/en/information-functions.html#function_row-count) |
| `#{}` 天然防注入，因此任何拼接都安全 | 把值绑定安全扩大到 SQL 结构 | `#{}` 只绑定值；`${}` 是字符串替换；动态表名/列名/排序方向用白名单；防注入不代替认证与权限 | clean/19 审校补充；[MyBatis Mapper XML 文档](https://mybatis.org/mybatis-3/sqlmap-xml.html) |
| 课程 `OrderMapper.update` 返回 `void` 即可验证状态推进 | XML 条件只有 `where id = #{id}`，只改返回类型无效 | 定义带旧状态条件且返回 `int` 的语句，返回 0 时结合当前状态判断重复、缺失或冲突 | clean/19 课程订单更新章节 |
| 必须写 `@TableName("user_info")` 才能做驼峰映射 | MyBatis-Plus 默认支持驼峰映射 | 默认 `UserInfo → user_info`，仅当实际表名不同或全局配置变更时显式声明 | clean/19 纠错段落 |
| `@TableId(type = IdType.AUTO)` 会把数据库列改成自增 | 注解只描述映射策略，不改数据库对象 | 数据库主键列需自行支持自增；补充 `ASSIGN_ID`、`INPUT` 策略 | clean/19 MyBatis-Plus 注解章节 |
| `Stream.toList()`、`List.of()` 在 Java 8 可用 | 忽略版本边界与不可修改性 | `toList()` Java 16+、`List.of()` Java 9+，均返回不可修改 List；Java 8 用 `collect(Collectors.toList())` 与 `Arrays.asList(...)` | clean/19 核对表；Oracle Java 16 / Java 9 API 文档 |
| `Arrays.asList` 返回的 List 可 `add` / `remove` | 实际是长度固定的 List | 允许修改已有元素或排序，不能增删 | clean/19 核对表 |
| `User::getName` 是立即调用 getter | 方法引用用于让框架识别实体属性，不立即执行 | 说明方法引用与 Lambda 的符号差异、可被框架解释的性质；字段到列仍受映射配置影响 | Oracle Method References；[MyBatis-Plus 条件构造器](https://baomidou.com/guides/wrapper/) |
| `count > 0` 检查即可防并发重复注册 | 只是用户体验层检查，存在并发竞态 | 数据库设置 `UNIQUE(username)` 并处理重复键异常才是最终保障 | clean/19 `selectCount` 示例 |
| 连接池下 `close()` 会关闭 MySQL 服务或真实断开连接 | 连接池中 `close()` 通常只是归还连接 | 区分逻辑归还与物理断开，事务代码归还前要恢复连接状态 | clean/19 资源管理章节 |
| `prepareStatement()` 执行查询、JDBC 参数从 0 开始 | 混淆准备与执行、参数编号起点 | 执行发生在 `executeQuery()` / `executeUpdate()`；`setXxx(1, ...)` 对应第一个 `?` | clean/19 JDBC 基本用法章节 |
