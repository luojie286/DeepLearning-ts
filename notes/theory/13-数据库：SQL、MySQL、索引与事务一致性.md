---
title: 数据库：SQL、MySQL、索引与事务一致性
domain: theory
tags: [database, sql, mysql, index, mvcc, transaction]
priority: high
---

# 数据库：SQL、MySQL、索引与事务一致性

> 覆盖范围：MySQL 与 SQL 的定位、基础 SQL 与表设计、索引与执行计划、事务 ACID 与隔离级别、InnoDB 锁范围、条件更新与幂等，以及 Spring 声明式事务的传播与回滚规则。

## 一、MySQL 与 SQL 的定位及访问链路

### 1.1 MySQL、SQL 与数据层次

MySQL 是关系型数据库管理系统（RDBMS），负责持久化存储和管理结构化数据；SQL 是与数据库交互的结构化查询语言。MySQL 是数据库软件，SQL 是操作数据库的语言。语法可以按需查阅，但表设计、索引、事务和并发一致性的思想必须真正理解。

数据层次是 `MySQL 实例 → 数据库（Database）→ 表（Table）→ 行（Row）与列（Column）`。一个应用通常有多张表，例如 `user`（用户）、`product`（商品）、`orders`（订单）、`order_item`（订单明细）。一行是一条记录，一列是一个字段（属性）。表通常设计一个主键来唯一标识一行；主键可以由一个字段组成，也可以由多个字段联合组成（联合主键）。表并非必须设主键，但实际设计中一般都会设。主键用于定位某一行记录，而不是定位字段。

与 Java 的对应关系是结构上的近似类比，不是严格的一一对应。

| Java | MySQL | 说明 |
| --- | --- | --- |
| `class User` | `user` 表 | 结构上的近似类比 |
| `User` 对象 | 一行记录 | 表中的一条用户数据 |
| 成员变量 | 列 | 数据字段 |
| `List<User>` | 查询结果的多行记录 | 查询出的数据集合 |

后端访问路径是 `Controller → Service → Mapper → MySQL`。Spring Boot、JDBC、MyBatis、MyBatis-Plus 只是连接和访问数据库的不同方式，不代表可以不懂 SQL。

MySQL 是数据管理与一致性系统，不负责全部业务功能。HTTP 接口、JWT 登录校验、WebSocket 通信主要由 Java 应用及其框架负责。

| 能力 | 典型应用 | 相关知识 |
| --- | --- | --- |
| 持久化存储 | 保存用户、订单、评论；服务重启后数据还在 | 建库、建表、类型 |
| 增删改查 | 注册账号、编辑信息、删除评论、查订单 | `INSERT` / `DELETE` / `UPDATE` / `SELECT` |
| 条件查询 | 按时间、价格、关键词筛选 | `WHERE`、`LIKE`、范围条件 |
| 排序与分页 | 最新评论、订单列表 | `ORDER BY`、`LIMIT` |
| 统计分析 | 用户数、总消费、商品销量 | `COUNT`、`SUM`、`AVG`、`GROUP BY` |
| 管理数据关联 | 用户和订单、订单和商品 | 主键、外键概念、`JOIN` |
| 约束数据合法性 | 用户名不重复、关键字段不能为空 | `PRIMARY KEY`、`UNIQUE`、`NOT NULL` |
| 事务处理 | 创建订单加扣库存需要协调成功或失败 | `COMMIT`、`ROLLBACK`、ACID |
| 并发控制 | 多人抢购最后一件商品 | 事务隔离、锁、MVCC |
| 查询优化 | 在百万行数据中快速定位用户 | 索引、B+ 树、`EXPLAIN` |
| 安全管理 | 不同数据库账号有不同权限 | `GRANT`、用户与权限 |
| 备份、恢复、复制 | 故障恢复、容灾、读写分离 | 备份、binlog、复制 |

### 1.2 一次查询从 Java 到 MySQL 的底层旅程

一次查询的链路如下，它解释了为什么框架简化了访问却不能代替对执行计划和事务的理解。

```text
Java → MyBatis → JDBC → Driver → TCP → MySQL Server
  → SQL 解析（词法分析 / 语法分析 / 语义检查 / 权限检查）
  → 优化器（"我要什么" vs "怎么拿"）
  → InnoDB（真正读写数据）
  → Buffer Pool（内存命中直接读，未命中先读盘入池）
  → B+Tree 索引定位
  → 结果原路返回，映射成 Java 对象
```

SQL 描述的是"我要什么"，优化器决定"怎么拿"。主键查询可能使用 PRIMARY 索引而不是全表扫描。MySQL Server 负责理解和优化 SQL，InnoDB 负责真正读写数据。

InnoDB 优先从内存中的 Buffer Pool 读取数据页：命中时直接从内存读；未命中时先读磁盘、放入 Buffer Pool、再读取。

```sql
UPDATE user SET age = 21 WHERE id = 10;
```

UPDATE 在查询链路上额外经历：B+Tree 找到记录 → 修改 Buffer Pool 数据页 → 写 Undo Log（事务回滚与 MVCC，保存修改前的数据版本）→ 写 Redo Log（持久性与崩溃恢复，恢复已提交但可能尚未完整刷入数据文件的修改）→ COMMIT → 脏页后续刷回磁盘。

结果返回链路是 `InnoDB → MySQL Server → MySQL Protocol → TCP → MySQL Driver → JDBC ResultSet → MyBatis → User 对象`。客户端可用 DBeaver 加命令行组合，但 SQL 本身仍要能手写。

### 1.3 DDL 与 DML、隐式提交边界

| 分类 | 命令 | 作用 |
| --- | --- | --- |
| DDL | `CREATE` | 创建数据库、表 |
| DDL | `ALTER` | 修改表结构 |
| DDL | `DROP` | 删除数据库、表 |
| DML | `INSERT` | 插入数据 |
| DML | `UPDATE` | 更新数据 |
| DML | `DELETE` | 删除数据 |

DDL 管理表（对象）的结构。普通 `CREATE TABLE` 这类 DDL 会结束之前的事务并隐式提交：在隔离库中先插入测试行、再执行普通建表、再回滚，插入行仍然存在，ROLLBACK 撤不回来。隐式提交发生在建表之前就已结束事务，并非只在建表之后才生效。

`CREATE TEMPORARY TABLE` 是一个边界例外：实测前面的 INSERT 可以回滚，但临时表仍存在于创建它的会话中。"没有隐式提交"和"对象定义可回滚"是两种不同性质，临时表说明前者并不推出后者。因此课程初始化脚本这类建立测试模式的步骤，应与创建订单、更新库存等业务事务分开执行（[MySQL 隐式提交规则](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html)）。

DML 管理表中的数据，放在事务里可以通过 `ROLLBACK` 撤销。

### 1.4 常用命令与元数据

```bash
mysql -h 127.0.0.1 -P 3306 -u root -p
# -h 主机地址  -P 端口（大写）  -u 用户名  -p 之后回车再输入密码（-p 与密码之间不要空格）
```

```sql
SHOW DATABASES;              -- 查看所有数据库
SOURCE D:/xxx/xxx.sql;       -- 执行 SQL 脚本（也可写作 \. D:/xxx/xxx.sql）
USE re_learning_202611;      -- 进入（切换）数据库
SHOW TABLES;                 -- 查看当前库中所有的表
DESC dish;                   -- 查看表结构（DESCRIBE dish; 同义）
```

表结构命令里的 `DESC` 是 describe 的缩写，而 `ORDER BY ... DESC` 里的 `DESC` 表示降序，两者含义不同。

| `DESC` 输出列 | 含义 |
| --- | --- |
| Field | 字段名称 |
| Type | 字段数据类型 |
| Null | 是否允许 NULL |
| Key | 索引或键类型 |
| Default | 默认值 |
| Extra | 额外属性，例如自增（auto_increment） |

| Key 标记 | 含义 |
| --- | --- |
| PRI | 主键 |
| UNI | 唯一索引（值不能重复这一说法需要附加可空边界，见 2.7） |
| MUL | 非唯一索引（允许重复值） |

## 二、基础 SQL

### 2.1 建库建表与约束

```sql
CREATE DATABASE java_app;
USE java_app;

CREATE TABLE user (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) NOT NULL UNIQUE,
    age INT,
    email VARCHAR(100),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

`PRIMARY KEY` 唯一标识一行并且不允许 `NULL`。`AUTO_INCREMENT` 自动分配递增整数值，但不保证编号连续。`NOT NULL` 限制字段不能为空。`UNIQUE` 限制非 NULL 值不能重复；MySQL 允许唯一索引中的多个 `NULL`，需要结合业务处理（见 2.7）。

```sql
CREATE TABLE book (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    title VARCHAR(200) NOT NULL,
    author VARCHAR(100) NOT NULL,
    total_stock INT NOT NULL DEFAULT 0,
    available_stock INT NOT NULL DEFAULT 0,
    CHECK (total_stock >= 0),
    CHECK (available_stock >= 0 AND available_stock <= total_stock)
);

CREATE TABLE borrow_record (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    book_id BIGINT NOT NULL,
    borrowed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    returned_at DATETIME NULL,
    status TINYINT NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES user(id),
    FOREIGN KEY (book_id) REFERENCES book(id),
    CHECK (status IN (0, 1))
);
```

CHECK 约束须使用支持并执行 CHECK 的数据库版本（如 MySQL 8.0.16+）。约定 `status=0` 为借阅中、`status=1` 为已归还，属于教学方案；若要跟踪每一册实体书、损坏情况和条形码，需要再引入 `book_copy` 表。

### 2.2 CRUD 与 WHERE

```sql
-- C：新增
INSERT INTO user (username, age, email)
VALUES ('Roger', 20, 'roger@example.com');

-- R：查询
SELECT id, username, age FROM user WHERE age >= 18;

-- U：更新
UPDATE user SET age = 21 WHERE username = 'Roger';

-- D：删除
DELETE FROM user WHERE username = 'Roger';
```

`UPDATE`、`DELETE` 不加 `WHERE` 可能操作整张表的所有行，这是写 SQL 时首先排查的风险。

### 2.3 条件查询、排序与分页

SELECT 语句的书写顺序如下；理解结果时通常按"来源 → 筛选 → 分组 → 输出 → 排序 → 限制"去推。

```sql
SELECT 字段                  -- 1. 查询哪些列
FROM 表名                    -- 2. 从哪张表查询
JOIN 其他表 ON 连接条件        -- 3. 关联其他表（属于 FROM 的一部分）
WHERE 筛选条件               -- 4. 筛选哪些行
GROUP BY 分组字段            -- 5. 按什么字段分组
HAVING 分组筛选条件           -- 6. 筛选哪些分组
ORDER BY 排序字段            -- 7. 按什么规则排序
LIMIT 数量 OFFSET 偏移量;     -- 8. 限制返回结果
```

`AS` 给字段或表临时起别名，只影响本次查询的输出。`DISTINCT` 对 SELECT 选中的整列组合去重。`BETWEEN a AND b` 是闭区间，包含两端（`a <= x <= b`）；需要左闭右开的区间时必须显式写成 `>= a AND < b`。`LIKE` 的通配符 `%` 匹配任意长度（包括 0 个）字符，`_` 恰好匹配 1 个字符；下划线是 `_` 而不是短横线 `-`，`-` 在 LIKE 里只是普通字符。

```sql
SELECT * FROM user WHERE age >= 18 AND username = 'Roger';
SELECT * FROM user ORDER BY age DESC;
SELECT * FROM user ORDER BY id LIMIT 0, 10;   -- 第一页，每页 10 条
SELECT * FROM user ORDER BY id LIMIT 10, 10;  -- 第二页
```

`ASC` 升序、`DESC` 降序，不写默认升序；多个排序字段从左到右依次比较。`LIMIT offset, count` 跳过 `offset` 行再取 `count` 行。分页最好搭配稳定排序，否则结果顺序可能不确定；大偏移量分页可能变慢。

### 2.4 聚合、分组与金额类型

```sql
SELECT COUNT(*) FROM orders;                         -- 订单数
SELECT AVG(price) FROM orders;                       -- 订单均价
SELECT user_id, SUM(price) AS total_spent
FROM orders
GROUP BY user_id;                                    -- 各用户累计消费
```

常见聚合函数是 `COUNT`、`SUM`、`AVG`、`MAX`、`MIN`。`COUNT(*)` 统计行数（含 NULL 行），`COUNT(字段)` 不统计该字段为 NULL 的行。`HAVING` 对分组后的结果再筛选，`WHERE` 在分组之前筛选行。

```sql
SELECT category_id, AVG(price) AS avg_price
FROM dish
WHERE stock > 0          -- 先筛行
GROUP BY category_id     -- 再分组
HAVING AVG(price) > 20;  -- 最后筛分组
```

个人学习库 `re_learning_202611`（InnoDB / utf8mb4）中 8 条种子数据的聚合实测：价格依次为 28、35、48、18、5、3、12、28，`COUNT(*)` 为 8，`SUM(price)` 为 177.00，`AVG(price)` 为 22.125（保留 2 位为 22.13），`MAX(price)` 为 48.00，`MIN(price)` 为 3.00。这组数值只对该数据集成立。

无记录时 `COUNT(id)` 为 0，而 `SUM(amount)` 返回 NULL。课程工作台在 Java 中把空营业额转为 0；若要保留"无记录"与"金额总和为零"的区别，应在接口合同里写清，不能把所有空值都替换成 0（[MySQL 聚合函数](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html)）。

金额统计先明确取值类型、精度、币种和退款口径。课程建表脚本的 `orders.amount` 是 `DECIMAL(10,2)`，而 `sumByMap` 声明返回 `Double`，这会在映射边界重新引入二进制浮点。核算时应保持 `BigDecimal` 或整数最小货币单位，到需要兼容旧接口时再转换。`DECIMAL(10,2)` 表示总精度 10 位、小数 2 位（[BigDecimal Java 21 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/math/BigDecimal.html)）。客单价、总金额和完成率具有不同单位，涉及除法时应明确定义小数位和舍入方式。

### 2.5 连接、外连接谓词位置与计数

`INNER JOIN` 只保留两张表匹配上的行；`LEFT JOIN` 保留左表全部记录，右表没有匹配到的部分用 NULL 填充；`RIGHT JOIN` 与左连接同理，右表记录全部展示，左表没有匹配到的部分用 NULL 填充。`ON` 指定连接条件，即行合并的条件。

```sql
SELECT u.username, o.total_amount
FROM app_user AS u
INNER JOIN orders AS o
ON u.id = o.user_id;
```

```sql
SELECT u.id, u.username, o.id AS order_id
FROM app_user AS u
LEFT JOIN orders AS o ON o.user_id = u.id
ORDER BY u.id, o.id;          -- 没有订单的用户也会保留，订单列为 NULL
```

右表条件放在 `ON` 还是 `WHERE`，决定左表未匹配行是否被保留。在独立 MySQL 9.7.2 实例的三位员工实测中：员工 1 有一条完成订单，员工 2 只有一条取消订单，员工 3 没有订单。把 `o.status = 5` 放进 `ON` 时三个员工都保留，`COUNT(o.id)` 分别为 1、0、0，而 `COUNT(*)` 都是 1；后两行虽然没有匹配订单，仍有左连接补出的行，所以 `COUNT(*)` 计入。把条件移到 `WHERE` 后结果只剩员工 1。

```sql
SELECT s.id, COUNT(o.id) AS completed_orders
FROM staff AS s
LEFT JOIN sales AS o ON o.staff_id = s.id AND o.status = 5
GROUP BY s.id
ORDER BY s.id;
```

报表查询应先写清"哪些左表对象需要保留"，再决定右表条件放在哪里。若业务还要同时统计完成与取消，可以保留全部关联后分别条件聚合。不能只给 `WHERE` 加 `OR o.id IS NULL` 就断言等价：只有不符合状态的订单时，外连接已经匹配了右表，可能不会产生 id 为 NULL 的补行，员工 2 就是反例。

### 2.6 子查询、集合与窗口函数

子查询本质是在 SQL 里嵌套 SQL，内层结果供外层使用。`EXISTS` / `NOT EXISTS` 判断"是否存在符合条件的行"，返回 TRUE 或 FALSE，但不把子查询的数据返回给外层。

```sql
SELECT id, name, price
FROM dish
WHERE price < (SELECT AVG(price) FROM dish);   -- 低于平均价的菜
```

```sql
SELECT u.username
FROM app_user AS u
WHERE EXISTS (SELECT 1 FROM orders AS o WHERE o.user_id = u.id);
-- 只判断"该用户有没有订单"，不展开订单明细
```

`UNION ALL` 保留重复行，`UNION` 对结果去重，两边列数相同且对应列类型能兼容。`CASE WHEN ... THEN ... ELSE ... END` 按条件产生标签，条件重叠时第一个满足的分支生效。窗口函数如 `ROW_NUMBER() OVER (PARTITION BY ... ORDER BY ...)` 在保留每条明细的同时附上排名，分组键与同分时排序稳定性需要明确。

时间过滤应定义成左闭右开区间 `[start, end)`，验证等于开始、等于结束和跨日的三条记录；`BETWEEN` 是闭区间，两者边界不同。聚合后用 `HAVING` 时，它筛的是组，筛明细的条件放在 `WHERE` 或连接条件里。

### 2.7 NULL、零与可空唯一键

`NULL` 表示未知或缺失，不等于 `0`、空字符串 `''` 或字符串 `'NULL'`。判断空值用 `IS NULL` / `IS NOT NULL`，写 `age = NULL` 永远查不到。

```sql
SELECT * FROM user WHERE age IS NULL;
SELECT * FROM user WHERE age IS NOT NULL;
```

唯一索引里的 `NULL` 边界有实测证据：在独立的 MySQL 9.7.2 实例中，创建主键为 id、`name` 有唯一索引且可空的表，两个不同 id 都写入 NULL 均成功。因此 UNI 标记的"值不能重复"只适用于非 NULL 值。如果某个身份必须存在且唯一，应同时声明 `NOT NULL` 和适合真实身份作用域的唯一键（[MySQL UNIQUE 约束](https://dev.mysql.com/doc/refman/8.4/en/create-table.html)）。

## 三、表设计与约束落地

### 3.1 从需求到表的设计流程

数据库设计流程依次是：先明确业务边界 → 识别业务实体（业务中需要操作的对象）→ 设计实体关系与外键（逻辑外键或物理外键）→ 再落具体表项。黑马点评把用户信息拆为基础信息表与拓展信息表，因此对应两个实体。

完整流程为：原始需求 → 提取用户行为、权限、规则 → 识别实体及关系（业务建模）→ 设计 API 初稿和数据表初稿 → 共同评审、调整 → 实现 Controller / Service / Mapper → 测试正常、异常和并发场景。通常由后端开发工程师主导业务表设计；复杂项目会由资深开发、架构师、DBA 参与设计或审核，DBA 也负责运维、性能和变更管理。

设计关注点包括：主键（每行记录的唯一标识）、外键与关联（表达用户、图书与借阅记录之间的关系）、约束（`NOT NULL`、`UNIQUE`、`CHECK`、`FOREIGN KEY`）、字段类型（ID 用 BIGINT、文本用 VARCHAR、计数用 INT、金额用 DECIMAL、时间用 DATETIME）、索引（依据真实查询条件创建，有写入和维护成本）、事务与并发（不能只依赖"先 SELECT 再 UPDATE"的非原子判断）。

### 3.2 实体关系与快照冗余

| 关系 | 示例 |
| --- | --- |
| 一对多 | 分类与菜品 |
| 多对多 | 套餐与菜品，通过组成表关联 |
| 一对多 | 订单与订单明细 |
| 快照冗余 | 订单明细保存成交时的名称和价格 |

典型实体关系是 `user（用户）1 ── N orders（订单）`、`orders（订单）1 ── N order_item（订单明细）`、`product（商品）1 ── N order_item（订单明细）`。多对多通过中间表拆分，订单明细保存成交时的名称和价格属于快照冗余：商品改名后旧订单不应跟着改名，套餐组成变化后取消旧订单也不应按新组成退库。

### 3.3 逻辑外键与物理外键

课程脚本中 `dish.category_id`、`dish_flavor.dish_id`、`setmeal.category_id`、`setmeal_dish.setmeal_id` 与 `dish_id`、`orders.user_id` 等都是逻辑外键：只在业务上维护关联，数据库层不加 `FOREIGN KEY`。图书借阅案例的 `borrow_record` 则使用物理外键 `FOREIGN KEY (user_id) REFERENCES user(id)` 和 `FOREIGN KEY (book_id) REFERENCES book(id)`，可在数据库层阻止孤立引用。

如果保留分类的硬删除，写入菜品和套餐时也应保证分类存在；限制型外键可在数据库层阻止孤立引用。若采用逻辑删除，仍要明确哪些查询过滤删除标记，以及新写入如何拒绝已删除分类。只依赖删除前两次 COUNT 时，另一请求仍可能在检查与删除之间新增关联。SQLite 隔离模型中已复现重复 OpenID 和孤立菜品，该实验验证约束缺失带来的可能性，未测试 MySQL 的实际锁行为。

判断约束有没有生效，应看 DDL 或目标库的元数据，不能只读字段注释、表格或 Service 里的校验。课程脚本对员工 `username` 和分类 `name` 建了唯一索引：分类唯一键只包含名字，因此是整个分类表范围内的唯一，不是"同一类型内唯一"。`user.openid` 虽然列注释称微信用户唯一标识，实际没有唯一索引，也允许 NULL。

若业务规定每个小程序的 OpenID 只对应一个本地账号，应先处理既有空值和重复记录，再按真实身份作用域加唯一约束。单应用可使用 OpenID 唯一键，多应用通常要把应用标识纳入身份键。并发首次登录时两条路径都可能查不到；第二次插入遇到重复键时，可以在确认是同一身份键冲突后重新查询，或用与事务设计匹配的原子写入策略，不要吞掉所有约束异常。

### 3.4 字段类型与 Java 对应

| MySQL 类型 | 常见 Java 类型 | 典型用途 |
| --- | --- | --- |
| `INT` | `Integer` | 数量、年龄 |
| `BIGINT` | `Long` | 主键 ID |
| `VARCHAR(n)` | `String` | 用户名、标题 |
| `TEXT` | `String` | 较长文本 |
| `DECIMAL(10,2)` | `BigDecimal` | 金额，避免二进制浮点误差 |
| `DATE` | `LocalDate` | 日期 |
| `DATETIME` | `LocalDateTime` | 日期时间 |
| `TIMESTAMP` | 需结合驱动时区配置处理 | 时间戳型数据 |
| `BOOLEAN` | `Boolean` | MySQL 中一般是 `TINYINT(1)` 的别名 |

### 3.5 项目表结构示例

课程数据库共 11 张表，其设计要点如下，足以覆盖实体识别、关系、逻辑外键、快照冗余与状态字段的典型取舍。

| 序号 | 数据表 | 中文名称 | 设计要点 |
| --- | --- | --- | --- |
| 1 | employee | 员工表 | `username` 唯一；`status` 1 正常 / 0 锁定 |
| 2 | category | 分类表 | `name` 整表唯一；`type` 1 菜品 / 2 套餐；`sort` 排序 |
| 3 | dish | 菜品表 | `category_id` 逻辑外键；`price DECIMAL(10,2)`；`status` 1 起售 / 0 停售 |
| 4 | dish_flavor | 菜品口味表 | `dish_id` 逻辑外键；名称与值分列 |
| 5 | setmeal | 套餐表 | `category_id` 逻辑外键；`price DECIMAL(10,2)` |
| 6 | setmeal_dish | 套餐菜品关系表 | `setmeal_id`、`dish_id` 逻辑外键；`name`、`price` 为冗余字段，`copies` 份数 |
| 7 | user | 用户表 | `openid` 注释称唯一但无唯一索引且允许 NULL；头像、实名等字段 |
| 8 | address_book | 地址表 | `user_id` 逻辑外键；省市区编码与名称；`is_default` 1 是 / 0 否 |
| 9 | shopping_cart | 购物车表 | `user_id`、`dish_id`、`setmeal_id` 逻辑外键；`number` 与 `amount` |
| 10 | orders | 订单表 | `status` 1 待付款 / 2 待接单 / 3 已接单 / 4 派送中 / 5 已完成 / 6 已取消；`pay_status` 0 未支付 / 1 已支付 / 2 退款；`amount DECIMAL(10,2)`；地址与收货人等为下单快照 |
| 11 | order_detail | 订单明细表 | `order_id`、`dish_id`、`setmeal_id` 逻辑外键；`name`、`amount` 为成交快照 |

### 3.6 接口契约与数据归属

图书借阅案例的接口清单体现了表设计与对外契约的对应关系。

| 功能 | Method | URL |
| --- | --- | --- |
| 注册 | POST | `/api/users/register` |
| 登录 | POST | `/api/auth/login` |
| 图书列表 | GET | `/api/books` |
| 图书详情 | GET | `/api/books/{id}` |
| 借阅图书 | POST | `/api/borrow-records` |
| 归还图书 | POST | `/api/borrow-records/{id}/return` |
| 我的借阅 | GET | `/api/borrow-records/me` |

单个接口文档至少包含：功能说明、HTTP 方法与 URL；认证权限要求；请求头、路径/查询参数、请求体的结构和校验规则；成功状态码及 JSON 响应示例；失败状态码、错误码和业务边界条件。借阅接口的库存不足应返回 `409 Conflict` 及 `BOOK_OUT_OF_STOCK` 错误码；当前借阅用户的 ID 应从已验证的登录身份提取，而不是直接相信前端传来的 `userId`。接口文档可用 OpenAPI / Swagger UI / Apifox 管理、展示和测试。

## 四、索引与执行计划

### 4.1 索引原理与代价

没有合适索引的查询可能发生全表扫描；InnoDB 常见索引底层采用 B+ 树，可显著缩小查找范围。后续深入的方向包括聚簇索引、二级索引、联合索引、最左前缀、回表、覆盖索引与 `EXPLAIN`。

```sql
CREATE INDEX idx_username ON user(username);
```

索引有代价：占空间，插入、更新、删除时都要维护索引。因此加索引不一定更快，需结合查询条件、数据量、选择性和维护成本判断。

### 4.2 执行计划与索引验证

验证索引要看执行计划和匹配范围，不能因为 SQL 写了某个字段就认定用了索引。`EXPLAIN` 用于观察实际选择的索引以及是否发生额外排序。执行计划受数据量、分布和成本估算影响，不能把某次本地结果当成所有环境的保证。

```sql
SELECT e.id, COUNT(o.id) AS total
FROM employee AS e
LEFT JOIN orders AS o
  ON o.employee_id = e.id AND o.created_at >= ? AND o.created_at < ?
GROUP BY e.id
ORDER BY total DESC, e.id ASC;
```

为验证左连接计数与过滤位置，测试库准备三类员工：范围内有订单、仅范围外有订单、完全没订单。预期三人都出现，后两人的计数为 0。若把右表时间条件放到 `WHERE`，未匹配行可能被筛掉；若把计数改成 `COUNT(*)`，未匹配补齐的行也会被计入。

按时间倒序查看某一用户订单，并在相同时间下按主键倒序时，可写带用户条件、`ORDER BY created_at DESC, id DESC` 和 `LIMIT` 的查询，再用 `EXPLAIN` 对比有无适当复合索引时实际选择的索引与是否额外排序。

### 4.3 稳定分页与游标分页

排序列重复时要加唯一的次级键，例如 `ORDER BY created_at DESC, id DESC`。比较偏移分页和游标分页时，要观察插入新记录之后翻页是否重复或跳过数据。

游标分页记住上一页末尾的 `created_at` 和 `id`，下一页使用"时间更早，或时间相同且 ID 更小"的条件。只使用时间当游标会遗漏同一时间的部分记录。应在上一页与下一页之间新增订单，观察偏移分页与游标分页的差别。游标分页也不能保证在行被删除或排序字段被修改时获得完整历史快照。

## 五、事务原理与 ACID

### 5.1 ACID 与转账示例

事务强调 ACID：

- **Atomicity（原子性）**：一组操作作为整体提交或回滚。
- **Consistency（一致性）**：事务前后满足定义的约束和业务规则。
- **Isolation（隔离性）**：并发事务之间的影响受隔离级别约束。
- **Durability（持久性）**：成功提交的数据在系统故障后仍具有持久性保障。

```sql
START TRANSACTION;
UPDATE account SET balance = balance - 100 WHERE id = 1;
UPDATE account SET balance = balance + 100 WHERE id = 2;
COMMIT;   -- 出错则 ROLLBACK
```

数据库不会自动保证"任意业务 SQL 写错就全部回滚"。需要正确的事务边界、错误处理、业务校验与回滚机制，并使用支持事务的表引擎（如 InnoDB）。在 Spring 中使用 `@Transactional` 管理事务，仍须理解其生效条件和回滚规则（见第七章）。

### 5.2 事务边界与业务写入

以创建订单为例，先列出必须一起成功的写操作，例如插入订单头和订单明细，再把事务边界放在能覆盖这些操作的业务方法上。库存扣减还要检查并发条件和受影响行数。事务的原子性不能替代库存检查、状态约束和幂等规则。

| 概念 | 含义 |
| --- | --- |
| 隔离级别与传播行为 | 隔离级别规定并发事务之间能观察到什么；传播行为规定被调用的方法怎样参与已有事务 |
| `REQUIRED` 与 `REQUIRES_NEW` | 前者加入当前事务或新建事务；后者挂起外层事务并开启独立事务，内层已提交的写入不会因外层回滚而自动撤销 |
| 声明式与编程式事务 | 声明式用 `@Transactional` 标记边界；需要在一段代码内精确控制边界时可用 `TransactionTemplate` |
| 异常与回滚 | 回滚规则由配置决定；业务代码吞掉异常并正常返回时，事务管理器无法按该异常触发回滚 |
| 代理与同类调用 | 默认代理模式下经代理进入的方法才能应用事务拦截；同类内部直接调用不经过代理 |

### 5.3 可重复读下的普通读与锁定读

在独立 InnoDB 实例中，A 在事务里第一次普通 `SELECT` 读到 1；B 修改为 2 并提交；A 在 `REPEATABLE READ` 下再次普通读仍是 1，同一事务里改用 `SELECT ... FOR UPDATE` 则读到 2。把 A 换成 `READ COMMITTED`，第二次普通读和锁定读都得到 2。这与一致性读的快照语义吻合（[InnoDB 一致性非锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html)）。

不能用某一次普通读的旧值判定后续 `UPDATE` 必然针对同一版本，也不能把 `FOR UPDATE` 当成普通读取的同义词。

隔离级别的基本差别是：读未提交可能读到其他事务尚未提交的数据；读已提交避免脏读但同一事务两次读可能不同；可重复读在同一事务的一致性读中看到同一快照；串行化通过加锁使事务串行执行。上述实测只覆盖当前独立 InnoDB 实例的普通读与锁定读行为，不推广到其他配置。

### 5.4 InnoDB 锁范围与扫描索引

InnoDB 的锁与实际扫描的索引、匹配条件、隔离级别有关。不能从 `WHERE` 语句只写了一个条件就推断只锁一行。做两个会话的对照实验时，应分别记录执行计划、隔离级别以及第二个会话是阻塞还是成功，结束时用 `ROLLBACK` 或 `COMMIT` 释放测试事务（[InnoDB 语句加锁规则](https://dev.mysql.com/doc/refman/8.0/en/innodb-locks-set.html)）。

死锁的基础处理思路是固定加锁顺序和有限重试；唯一索引在并发下提供最终保障。

## 六、并发控制与业务一致性

### 6.1 超卖、条件更新与影响行数

假设库存只剩一件、两人同时下单，仅在 Java 中"先查询库存，再分别扣减"可能出现超卖。基础思路是原子条件更新：

```sql
UPDATE product SET stock = stock - 1 WHERE id = 1001 AND stock > 0;
```

应用检查受影响行数是否为 1，并把订单创建纳入同一事务。受影响行数为 0 表示不存在或库存不足。重复借阅还需要数据库约束或正确的锁/并发方案，单独 `SELECT` 检查不可靠。进阶再学习锁、隔离级别、MVCC 与死锁。

### 6.2 双会话锁竞争实测

在只监听回环的独立 MySQL 9.7.2 实例里，使用全新的临时数据目录和一行初始库存 1。A 开启事务并扣减但不提交，B 执行相同的条件更新。第三个会话从 `performance_schema.data_lock_waits` 观察 B 正在等锁，再让 A 提交或回滚；用等待关系判断是否真的被阻塞，比用固定 sleep 猜测时序更可靠（[MySQL data_lock_waits 文档](https://dev.mysql.com/doc/refman/8.4/en/performance-schema-data-lock-waits-table.html)）。

| A 的结束方式 | B 在锁释放后影响的行数 | 库存终值 |
| --- | ---: | ---: |
| COMMIT | 0 | 0 |
| ROLLBACK | 1 | 0 |

两轮库存终值相同，成功扣减的请求却不同。业务不能通过最后库存值推断当前请求成功；应立即读取本次语句的影响行数，只有自己扣到才继续写相应订单，并在同一事务内处理后续写入。此实验使用主键定位同一库存行，未验证范围锁、死锁重试或不同生产索引的范围。

### 6.3 转账：第二条 SQL 影响 0 行也必须回滚

旧 JDBC 例子在扣款、入账后直接 commit，没有检查收款记录是否存在。若第二条 `UPDATE` 找不到目标，它可以正常返回 0，不会抛 `SQLException`；按旧写法提交会只留下扣款。下面的独立实验用整数分表示金额、使用新建的非池化连接，并把余额条件放到扣款 SQL，用于说明单库事务边界；业务系统还需设计操作标识、审计和并发冲突处理。

```java
import java.sql.*;

public final class TransferProbe {
    static void move(String url, String user, String password,
                     long from, long to, long cents) throws SQLException {
        if (cents <= 0 || from == to) {
            throw new IllegalArgumentException("invalid transfer");
        }
        try (Connection connection = DriverManager.getConnection(url, user, password)) {
            connection.setAutoCommit(false);
            try (PreparedStatement debit = connection.prepareStatement(
                         "UPDATE account SET balance = balance - ? WHERE id = ? AND balance >= ?");
                 PreparedStatement credit = connection.prepareStatement(
                         "UPDATE account SET balance = balance + ? WHERE id = ?")) {
                debit.setLong(1, cents);
                debit.setLong(2, from);
                debit.setLong(3, cents);
                if (debit.executeUpdate() != 1) throw new SQLException("debit rejected");
                credit.setLong(1, cents);
                credit.setLong(2, to);
                if (credit.executeUpdate() != 1) throw new SQLException("credit rejected");
            } catch (SQLException | RuntimeException failure) {
                rollback(connection, failure);
                throw failure;
            }
            try {
                connection.commit();
            } catch (SQLException failure) {
                rollback(connection, failure);
                throw failure;
            }
        }
    }

    private static void rollback(Connection connection, Throwable failure) {
        try {
            connection.rollback();
        } catch (SQLException rollbackFailure) {
            failure.addSuppressed(rollbackFailure);
        }
    }
}
```

此处捕获并保留回滚异常，不让它覆盖首个故障。若 commit 因网络中断报错，不能只凭异常判定数据库一定没提交，应按持久化操作标识核对结果，再决定是否重试。JDBC 的 `setAutoCommit(true)` 如果改变当前模式且还有活跃事务，会提交它；因此回滚失败后不能用无条件恢复 auto-commit 当成清理方案（[Connection API](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/Connection.html#setAutoCommit(boolean))）。原示例若移入 Spring 已管理的事务，应让事务管理器统一控制连接，不应在 Mapper 内自行提交或切换模式。

### 6.4 幂等、状态条件更新与快照

幂等指同一次操作重试不重复生效。实现需要定义同一请求如何识别：支付通知可使用事件唯一键或原状态条件更新；成功提交一笔事务本身并不会阻止相同请求执行第二次。更新时检查预期旧状态，状态条件更新的语义是：

```sql
UPDATE orders
SET status = ?
WHERE id = ? AND status = ?
```

影响行数为 0 时，应结合最终状态区分重复、目标缺失与状态冲突。履约状态与支付状态分开维护；失败后查询结果，区分补偿与重试；幂等键与请求摘要用于区分重复请求和真正的新操作。调用方应读取本次语句的影响行数，只有确实改变了旧状态才继续后续动作；编程接口侧的 Mapper 契约见持久层主题文件。

快照保存当时的事实：订单明细保存成交时的名称与价格，因此商品改名后旧订单不跟着改名，套餐组成变化后取消旧订单不能按新组成退库。连续点击下单要避免重复订单；支付成功但响应丢失时，重试应能识别已处理；订单已取消后再次取消不能再次退库存。事务和唯一约束可保护本地数据；涉及远程通知时，还要保证外部系统重试、断开或重复确认后的结果可恢复。

### 6.5 业务事务边界的验证

创建订单时，扣库存与写订单应放在同一合适的事务内。验证方法是在应用层先写订单头，再故意插入违反约束的订单明细，观察日志中的业务入口是否通过 Spring 代理、异常是否到达事务边界，最后查询数据库验证两张表的数据。若测试框架自带外层事务，应确认测试本身的回滚不会掩盖生产入口未生效的情况；可以在事务结束后从独立连接观察最终数据。

重复事件测试在第一次处理成功后重新发送同一个事件 ID，预期确认已处理且订单和下游副作用只推进一次；再测试重复请求与另一种状态转换同时到达。

## 七、Spring 声明式事务

### 7.1 代理边界与生效条件

Spring 代理模式中，外部调用经代理才会应用目标方法的事务配置。同类内部调用无法凭内层注解开启新事务；若外层已处于事务中，内部代码继续运行在外层事务里。默认代理模式只拦截通过代理进入的调用，目标对象内部的 `this.b()` 是普通 Java 调用，可能绕过事务拦截。使用独立 Service、重新组织事务边界等方式往往更清晰（[Spring 声明式事务说明](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)、[Spring 事务传播](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)）。

声明式事务需要合适的 `PlatformTransactionManager`、数据源等基础设施；在纯 `ConcurrentHashMap` 服务上加注解并不会让 Map 操作具备数据库事务回滚能力。事务仅对参与该事务并受到事务管理的资源产生效果，不是分布式原子性的万能开关，支付、消息等跨系统动作需要另外设计。

### 7.2 默认回滚规则与 Spring 版本差异

使用 Spring 5.3.22、6.2.15 的 CGLIB 代理、`DataSourceTransactionManager` 与 H2 分别运行相同测试。每个方法先插入带编号的记录，调用结束后从事务外用 JdbcTemplate 查实际结果。表中两版都指默认回滚规则，除非另有说明。

| 场景 | Spring 5.3.22 | Spring 6.2.15 | 说明 |
| --- | --- | --- | --- |
| 被代理方法写入后抛 `IOException` | 调用方收到异常，记录仍提交 | 相同 | 受检异常默认不导致回滚 |
| 同一异常加 `rollbackFor = IOException.class` | 回滚 | 回滚 | 给业务受检异常显式定义规则 |
| 写入后抛 `IllegalStateException` | 回滚 | 回滚 | 默认运行时异常触发回滚 |
| 外层事务通过同类调用执行标注 `REQUIRES_NEW` 的内层，再抛异常 | 内外写入都回滚 | 相同 | 同类调用没有建立新的事务边界 |
| 外层事务通过另一 Bean 执行 `REQUIRES_NEW`，内层返回后外层抛异常 | 内层记录保留，外层回滚 | 相同 | 独立事务已提交 |
| 另一 Bean 的 `REQUIRED` 抛运行时异常，外层捕获后正常返回 | 外层提交阶段抛 `UnexpectedRollbackException`，两条写入都回滚 | 相同 | 共享事务已被内层标记为只能回滚 |
| 写入后返回已经异常完成的 `CompletableFuture` | 记录提交 | 回滚 | Spring 6.1 起会检查返回时已异常完成的 Future |
| 写入后返回尚未完成的 Future，调用方随后令其失败 | 记录提交 | 记录提交 | 失败到达时方法事务已结束 |

Spring 6.2.15 还另测了 `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)`：默认规则切换后，受检异常也触发回滚。这是 Spring 6.2 的配置项，课程工程所在的 Spring 5.3 不能直接使用；需要兼容旧版本时，可在具体业务方法上指定异常类型（[Spring 回滚规则](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html)、[Spring 6.2 回滚配置](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html#transaction-declarative-attransactional-settings)）。

Spring 6.1 的 Future 行为变化对应官方变更"failed CompletableFuture triggers rollback for async transactional method"；晚到失败不回滚属于该检测的时序边界，不等同于异步线程继承事务。

### 7.3 捕获异常仍不能提交的复现

```java
// 两个类必须是由 Spring 管理的不同 Bean。省略构造器与字段初始化。
class OuterService {
    private JdbcTemplate db;
    private InnerService inner;

    @Transactional
    public void outer() {
        db.update("INSERT INTO notes VALUES (?)", 1);
        try {
            inner.fail();
        } catch (IllegalStateException expected) {
            // 异常从 inner 的代理边界出来时，共享事务已被标记。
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

实验使用 `CREATE TABLE notes(id INT PRIMARY KEY)`，在没有外层测试事务的调用方取得代理 Bean，再调用 `outer`。预期调用方收到 `UnexpectedRollbackException`，事务外读取为空。把内层改为 `REQUIRES_NEW` 后，内层失败可独立回滚，外层是否提交由外层控制。真实连接池中这通常需要额外连接，不应为了隐藏一个错误而无条件切到 `REQUIRES_NEW`。

这些实验验证代理边界和 JDBC 提交结果；它们没有证明异步线程继承事务，也没有测试远程调用、副作用回滚或 MySQL 锁行为。处理异步结果时，先确定事务究竟在哪个线程开启、何时结束，再分别处理晚到失败与重试。

## 八、版本边界与实测限定

- CHECK 约束执行需要 MySQL 8.0.16+。
- 可空唯一键多 NULL、外连接计数、DDL 隐式提交、事务影响行数与双会话锁等待，均限定在独立 MySQL 9.7.2 实例（只监听回环、全新临时数据目录）上的实测；结论保留"实测环境"限定，不推广到所有生产配置。
- 聚合数值来自个人学习库 `re_learning_202611`（InnoDB / utf8mb4）的 8 条种子数据。
- 事务回滚规则表来自 Spring 5.3.22 与 6.2.15、CGLIB 代理、`DataSourceTransactionManager` 与 H2 的对照实验。
- SQLite 隔离模型只复现约束缺失带来的可能性，未测试 MySQL 的实际锁行为。
- `performance_schema.data_lock_waits` 实验使用主键定位同一库存行，未验证范围锁、死锁重试或不同生产索引的范围。

## 修订记录

下表按「原表述 → 问题 → 修正 → 依据」记录本次整理发现并修正的技术问题。

| 原表述 | 问题 | 修正 | 依据 |
| --- | --- | --- | --- |
| `UNI` 标记"值不能重复" | 忽略 MySQL 唯一索引允许多个 NULL | 补充可空唯一键实测：不同 id 写入 NULL 均成功；要求身份存在且唯一需 `NOT NULL` 加作用域唯一键 | clean/18 独立 MySQL 9.7.2 实测；[MySQL UNIQUE 约束](https://dev.mysql.com/doc/refman/8.4/en/create-table.html) |
| "DDL 执行后隐式提交，不能靠 ROLLBACK 撤销"作为无例外规则 | 遗漏 `CREATE TEMPORARY TABLE` 的边界 | 普通建表结束此前事务且不可回滚；临时表不隐式提交但其对象定义也不回滚，两类性质分开表述 | clean/20 DDL 实验；[MySQL 隐式提交规则](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html) |
| 把右表过滤条件写在 `WHERE` 并用 `COUNT(*)` 统计保留行 | 外连接未匹配补行被筛掉或被计入，结果口径错误 | 过滤条件放 `ON` 保留左表全部；用 `COUNT(o.id)` 得到 0，并说明 `COUNT(*)` 会计入补行；附三员工实测数据 | clean/18 外连接实测 |
| `OR o.id IS NULL` 可等价替代"按状态过滤"的断言 | 右表已匹配但不符状态时不会产生 NULL 补行 | 以"员工 2 仅有取消订单"为反例否定该等价，改用工条件聚合 | clean/18 外连接实测 |
| "分类 name 唯一表示同一类型内唯一""openid 注释唯一即唯一" | 只读注释与表格，未核对 DDL | 明确分类名为整表唯一、`openid` 实际无唯一索引且允许 NULL；以 DDL/元数据为判断依据 | clean/18 建表脚本分析 |
| "先 SELECT 再 UPDATE 判断库存/重复"作为可靠方案 | 检查与写入之间存在竞态 | 改为原子条件更新加影响行数检查，并纳入同一事务；重复借阅需数据库约束或正确锁方案 | clean/18、clean/20 并发章节 |
| "用事务就能自动解决并发""业务 SQL 写错自动全部回滚" | 混淆事务原子性与隔离、锁、影响行数、业务校验 | 明确事务不替代库存检查、状态约束与幂等；需正确边界、错误处理及 InnoDB 引擎 | clean/18 ACID 关键纠正 |
| 金额映射返回 `Double`、空营业额直接置 0 | 二进制浮点误差；混淆"无记录"与"总和为零" | 金额用 `DECIMAL` / `BigDecimal` 或整数最小单位；`SUM` 无记录返回 NULL，口径写进接口合同 | clean/18 金额与聚合章节；[BigDecimal Java 21 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/math/BigDecimal.html) |
| 时间范围用 `BETWEEN` 闭区间 | 与左闭右开接口口径冲突，边界记录归属不明 | 明确 `[start, end)` 与 `>= start AND < end`，验证等于开始、等于结束、跨日三条记录 | clean/18 审校补充 |
| "可重复读下普通读旧值代表后续 UPDATE 针对同一版本""FOR UPDATE 是普通读同义词" | 混淆一致性读与锁定读 | 按 A/B 双会话实测区分快照读与当前读，并给出 RC 对照与版本限定 | clean/20 实测；[InnoDB 一致性非锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html) |
| "WHERE 只有一个条件就只会锁一行" | 忽略实际扫描索引、匹配条件与隔离级别 | 改为按执行计划与双会话阻塞结果判断锁范围，保留未验证范围锁的限定 | clean/20；[InnoDB 语句加锁规则](https://dev.mysql.com/doc/refman/8.0/en/innodb-locks-set.html) |
| 转账示例第二条 `UPDATE` 不检查影响行数直接提交 | 目标不存在时返回 0 且不抛异常，会只扣款不入账 | 用 `TransferProbe` 示例检查两条语句影响行数，保留回滚异常，按操作标识处理提交结果不确定 | clean/20 转账实验 |
| "各 Spring 版本事务行为相同" | 漏掉受检异常默认提交、同类自调用、`REQUIRED` 共享事务标记与 6.1 Future 变更 | 用 5.3.22 与 6.2.15 对照表逐项限定；注明 6.2 的 `rollbackOn=ALL_EXCEPTIONS` 在 5.3 不可用 | clean/20 实测表；[Spring 回滚规则](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) |
| "回滚失败后无条件 `setAutoCommit(true)` 清理连接" | 该调用在改变模式且存在活跃事务时会提交事务 | 改为按操作标识核对结果后决定重试，并说明 Spring 管理事务下不应在 Mapper 内切换模式 | clean/20；[Connection API](https://docs.oracle.com/en/java/javase/21/docs/api/java.sql/java/sql/Connection.html#setAutoCommit(boolean)) |
