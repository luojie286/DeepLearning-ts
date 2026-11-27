---
title: Redis 缓存、订单与业务一致性
domain: project
tags: [redis, cache, distributed-lock, order, consistency]
priority: high
---

# Redis 缓存、订单与业务一致性

> 覆盖范围：Redis 数据结构与 key 设计、缓存更新策略与一致性边界、缓存穿透/雪崩/击穿、Java 客户端与序列化、分布式锁、Spring Cache、购物车先查后写、订单金额与订单号、支付回调与状态条件更新、超时关闭任务、WebSocket 通知、统计口径与 Excel 导出；保留关键代码、SQL、实测数据与未验证限定条件。

## 一、Redis 基础与数据结构

### 1.1 Redis 的定位与特点

Redis 是一个基于**内存**的 key-value 结构数据库，是互联网技术领域使用广泛的存储中间件。Redis 用 C 语言开发，官方给出的性能指标可达 100000+ QPS（每秒查询次数）；value 类型较丰富，也被称为结构化的 NoSQL 数据库。

官网：https://redis.io ，中文网：https://www.redis.net.cn/ ，数据类型官方资料：https://redis.io/docs/latest/develop/data-types/ 。

主要特点：基于内存存储、读写性能高；适合存储热点数据（热点商品、资讯、新闻）；在企业中应用广泛。

**NoSQL（Not Only SQL）** 泛指非关系型数据库，它并不是要取代关系型数据库，而是作为关系型数据库的补充。常见关系型数据库（RDBMS）包括 MySQL、Oracle、DB2、SQLServer；常见非关系型数据库包括 Redis、MongoDB、MemCached。

### 1.2 五种常用数据类型

Redis 存储的是 key-value 结构数据，其中 key 为字符串类型，value 有五种常用类型：

| 类型 | 结构特点 | 类比 Java |
|---|---|---|
| 字符串 string | 普通字符串，最简单的数据类型 | — |
| 哈希 hash | field 与 value 的映射表，适合存储对象 | HashMap |
| 列表 list | 按插入顺序排序，可含重复元素 | LinkedList |
| 集合 set | 无序集合，成员唯一 | HashSet |
| 有序集合 sorted set / zset | 每个元素关联一个 double 类型 score，按 score 升序排序，成员唯一 | — |

### 1.3 常用命令

字符串：

```
SET key value                    设置指定 key 的值
GET key                          获取指定 key 的值
SETEX key seconds value          设置值并指定 seconds 秒后过期
SETNX key value                  仅在 key 不存在时设置值
```

哈希（hash 是 string 类型 field 与 value 的映射表，适合存储对象）：

```
HSET key field value             设置哈希表字段的值
HGET key field                   获取字段的值
HDEL key field                   删除字段
HKEYS key                        获取所有字段
HVALS key                        获取所有值
```

列表：

```
LPUSH key value1 [value2]        将一个或多个值插入列表头部
LRANGE key start stop            获取指定范围内的元素
RPOP key                         移除并获取最后一个元素
LLEN key                         获取列表长度
BRPOP key1 [key2] timeout        阻塞式移出并获取最后一个元素
```

集合：

```
SADD key member1 [member2]       添加一个或多个成员
SMEMBERS key                     返回所有成员
SCARD key                        获取成员数
SINTER key1 [key2]               返回交集
SUNION key1 [key2]               返回并集
SREM key member1 [member2]       移除一个或多个成员
```

有序集合：

```
ZADD key score1 member1 [...]    添加一个或多个成员及其分数
ZRANGE key start stop [WITHSCORES]  按索引区间返回成员
ZINCRBY key increment member     对成员分数加增量
ZREM key member [...]            移除一个或多个成员
```

通用命令（不分数据类型）：

```
KEYS pattern                     查找符合模式的所有 key
EXISTS key                       检查 key 是否存在
TYPE key                         返回 key 所存值的类型
DEL key                          删除 key
```

### 1.4 安装、启动与配置

Windows 版属于绿色软件，解压即可使用；Linux 版安装步骤为：上传安装包 → `tar -zxvf redis-4.0.0.tar.gz -C /usr/local` 解压 → `yum install gcc-c++` 安装依赖 → 进入 `/usr/local/redis-4.0.0` 执行 `make` 编译 → 进入 `src` 执行 `make install`。安装后重点文件为 `src/redis-server`（服务启动脚本）、`src/redis-cli`（客户端脚本）、`redis.conf`（配置文件）。

服务启动与连接：

```
redis-server.exe redis.windows.conf     启动服务，默认端口 6379，Ctrl + C 停止
redis-cli.exe                           客户端连接本地 6379
redis-cli.exe -h localhost -p 6379 -a 123456   指定地址、端口与密码
```

在 `redis.windows.conf` 中设置 `requirepass 123456` 可为服务设置密码；修改后需重启服务生效，配置文件中 `#` 表示注释。Redis 服务启动后默认有 16 个数据库，编号 0 到 15，可通过配置文件修改数量；`database` 配置指定使用哪个库。

### 1.5 key 层级与 KEYS / SCAN 边界

key 用冒号组织层级，例如 `user:1001:name`、`user:1001:age`、`user:1001:token`。这种命名使键空间可按前缀分组，便于按业务实体归类与失效。

**生产环境不要用 `KEYS` 遍历键空间**。`KEYS` 一次性扫描整个数据库并返回结果，在大键空间下会阻塞 Redis 主线程，影响所有在线请求；不应把它放在常规请求路径中。需要批量扫描时改用 `SCAN` 渐进式遍历（https://redis.io/docs/latest/commands/keys/ 、https://redis.io/docs/latest/commands/scan/ ）。

`SCAN` 基于游标分批返回，每次只处理一小部分 key，不会长时间阻塞主线程。使用时需注意两点：`SCAN` 可能在不同批次**重复返回**同一个 key，调用方要去重；`SCAN` 遍历期间键空间可能发生变化（新增、删除、过期），结果不保证反映某一时刻的完整快照。因此基于 `SCAN` 的批量失效不能假定"一次遍历即覆盖全部目标"。

## 二、缓存更新策略与一致性目标

### 2.1 缓存的价值与一致性目标

缓存的价值体现在提高访问速度、降低数据库压力、减少 I/O 与系统成本、提升高并发能力。

Redis 与数据库的一致性指两者数据保持同步。实际工程中多为**最终一致**，需要明确的更新策略，而不是用"同步更新"一句话带过。缓存系统必须回答三个问题：写入后何时让旧缓存失效、失效动作与数据库提交的顺序、并发下旧值回填如何处理。

### 2.2 三种缓存更新策略

三种基本策略及其代价：

| 策略 | 做法 | 代价 |
|---|---|---|
| 内存淘汰 | 依赖 Redis 自身的淘汰策略 | 一致性最弱，旧值存活到被淘汰 |
| 超时剔除 | 写入时附加 TTL | 到期前可能读到旧值 |
| 主动更新 | 数据库变更时主动处理缓存 | 维护成本最高，一致性最好 |

评判维度是一致性与维护成本。主动更新通常配合超时剔除作为兜底：TTL 保证即使主动失效失败，旧值也不会永久存在。

### 2.3 删除缓存而非更新缓存

主动更新采用**删除缓存**而非更新缓存。改动一次数据库就同步改一次缓存，会产生大量无效写：例如某字段在一个业务动作中被连续修改多次，每次都重算并写入缓存，而其间并没有查询发生。删除后等下次查询再回填（懒加载）可避免这类无效写，且回填的是数据库最新值。

### 2.4 先删缓存与先库后删的概率差异

两种常见顺序的不一致成因相同：线程可被挂起，且回填的是旧值。

- **先删缓存再更新数据库**：线程 1 删缓存后、更新数据库前被挂起；线程 2 查询未命中，从数据库读到旧值并回填缓存；线程 1 随后才写数据库。结果是缓存长期存旧值，不一致概率较高。
- **先更新数据库再删缓存**：同样存在线程交错（线程 2 读到旧值、线程 1 删缓存、线程 2 再回填旧值），但要求"读旧值 + 回填"恰好发生在写库与删缓存之间，概率更低。

两者都无法在并发下**完全**规避不一致，结论应表述为概率差异，而不是"有无线程安全问题"。前提都是线程可被挂起且回填旧值。

### 2.5 额外一致性手段

要进一步降低不一致概率，需要额外手段：

- **延时双删**：先删缓存、更新数据库，休眠一小段时间后再删一次缓存，清除第一次删除后由并发读回填的旧值。
- **消息队列补偿**：把缓存失效动作作为消息投递，由消费者重试处理，保证失效动作最终执行。
- **订阅 binlog**：通过订阅数据库变更日志触发缓存失效，使失效与数据变更解耦，也能覆盖绕过应用层的直接数据库修改。

## 三、缓存穿透、雪崩与击穿

### 3.1 三类问题对照

| 问题 | 成因 | 解决 |
|---|---|---|
| 穿透 | 查询数据库中本不存在的数据，缓存永远不命中，请求全部打到数据库 | 缓存空对象（带较短 TTL）；布隆过滤器前置拦截 |
| 雪崩 | 大量 key 同时失效，或 Redis 宕机 | TTL 加随机值错峰；集群/主从提高可用；服务降级与限流 |
| 击穿 | 单个热点 key 过期，大量并发直击数据库 | 互斥锁重建；逻辑过期 |

缓存空对象要设置较短 TTL，避免大量无效 key 长期占用内存，并注意业务新增该数据后空对象的存在时间。TTL 加随机值用于打散集中过期时间，防止同一时刻大量 key 集体失效。

### 3.2 布隆过滤器

布隆过滤器是概率型结构，空间占用小，判定规则为：**判定不存在则一定不存在，判定存在则可能不存在**。因此它适合放在查询链路最前面，拦截确定不存在的请求；判定存在时仍需走后续查询，可能存在误判。

### 3.3 互斥锁重建

互斥锁方案只让获得锁的线程查库回填，其余线程休眠重试。代价是线程等待、重试延迟和锁竞争。流程要点：

1. 查缓存，命中直接返回。
2. 未命中尝试加锁（`SETNX`；Java 侧 `opsForValue().setIfAbsent()`）。
3. 成功者查库并回填缓存，最后释放锁。
4. 失败者休眠后重试，直到命中缓存。

互斥锁方案保证只有一次数据库重建，但并发线程要等待，吞吐下降；同时必须给锁设置过期时间，防止持锁线程崩溃后锁无法释放。

### 3.4 逻辑过期

逻辑过期方案不设置物理 TTL，在 value 中存逻辑过期时间；发现过期后尝试获取锁（`SETNX`），由获锁线程异步重建，其余线程直接返回旧值。流程：查缓存 → 判断是否空值 → 尝试加锁 → 失败则休眠重试 → 成功后二次检查缓存 → 查库回填 → 释放锁。

二次检查缓存是必要的：等待锁期间可能已有其他线程完成重建，获锁线程不应再重复查库。逻辑过期以"短暂返回旧值"换取不阻塞绝大多数请求，适合对一致性要求可放宽的热点数据。

### 3.5 分布式锁与 Lua 原子释放

加锁使用 `SET key value NX EX ttl`（Java 侧 `setIfAbsent` 加过期时间）。**必须设置过期时间**，否则持锁进程崩溃后锁永不释放。value 应写入唯一的持有者标识（如 UUID），用于释放时校验。

释放锁先比对持有者标识再删除，且两步必须原子，否则会出现"校验通过后、删除前锁到期被他人获取，随后误删他人锁"的问题。用 Lua 脚本保证原子性：

```lua
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
end
return 0
```

`RedisTemplate` 常用方法：`delete`、`hasKey`、`expire`、`getExpire`、`persist`、`type`、`execute(script, keys, args)`、`executePipelined(...)`。其中 `execute` 用于执行 Lua 脚本，`executePipelined` 用于管道批量命令。

## 四、项目缓存实践与失效边界

### 4.1 菜品缓存的键与实现

用户端菜品列表按分类缓存，key 规则为 `dish_分类ID`。查询流程：先按 key 读 Redis，命中则直接返回；未命中则查询数据库（只查起售中的菜品），把结果写入 Redis 再返回。每个分类下的菜品保存一份缓存数据，数据库中菜品数据有变更时清理缓存。

用户端查询的关键代码：

```java
String key = "dish_" + categoryId;
List<DishVO> list = (List<DishVO>) redisTemplate.opsForValue().get(key);
if (list != null && list.size() > 0) {
    return Result.success(list);
}
Dish dish = new Dish();
dish.setCategoryId(categoryId);
dish.setStatus(StatusConstant.ENABLE);
list = dishService.listWithFlavor(dish);
redisTemplate.opsForValue().set(key, list);
return Result.success(list);
```

管理端抽取清理方法，通过 `keys(pattern)` 找键后删除：

```java
private void cleanCache(String pattern) {
    Set keys = redisTemplate.keys(pattern);
    redisTemplate.delete(keys);
}
```

需要清理缓存的管理端操作：新增菜品（按 `dish_分类ID` 精确清理）、修改菜品、批量删除菜品、起售/停售菜品（后三者清理 `dish_*`）。

### 4.2 套餐缓存与 Spring Cache

套餐浏览使用 Spring Cache 按分类 ID 读取，key 规则为 `setmealCache::分类ID`，通过 `@Cacheable(cacheNames = "setmealCache", key = "#categoryId")` 实现。管理端新增套餐按分类 ID 失效对应键（`@CacheEvict(cacheNames = "setmealCache", key = "#setmealDTO.categoryId")`），批量删除、修改、起售停售清空整个套餐缓存区域（`allEntries = true`）。

因此项目中同时存在两套缓存机制：菜品用 `RedisTemplate` 手工管理、key 为 `dish_分类ID`；套餐用 Spring Cache 注解管理、key 为 `setmealCache::分类ID`。两者的创建者与失效调用者不同，核对失效逻辑时要分别追踪。

### 4.3 菜品停售同时影响两类缓存

菜品按 `dish_分类ID` 缓存，套餐浏览使用 `setmealCache`。管理员停售菜品时，Service 同时停售关联套餐；但随后菜品控制器只清理 `dish_*`，这条调用链上未看到同时失效套餐缓存。结果是已缓存的在售套餐可能继续出现在查询结果里，即使数据库中的套餐已经停售。

复现路径：先请求两类列表并确认命中缓存，再停售关联菜品，查库核对两个状态都已改变，然后分别请求菜品与套餐列表；若只有套餐返回旧值，检查相关套餐分类键是否收到失效通知。

修订方向是收集同一次业务动作影响的分类与缓存区域，在确认数据库提交后统一处理。`当前结论来自源码调用链，未启动 Redis 实测`，属于源码审校结论而非实测数据。

### 4.4 修改菜品分类的新旧键失效

修改菜品分类时，旧分类与新分类都可能有缓存。能得到两边的分类 ID 时，优先直接失效这两个键，避免全量清理 `dish_*`。若确实需要批量扫描，按 1.5 节的 `SCAN` 约束处理。失效应与数据库提交结果协调，避免事务尚未提交时查询回填旧值。

### 4.5 大键空间下的批量扫描

`cleanCache("dish_*")` 使用 `KEYS` 扫描，适合教学与小键空间。在大键空间下不宜把遍历整个键空间放进常规请求：一是 `KEYS` 阻塞主线程，二是扫描期间键空间变化会带来遗漏或重复。批量失效要能给出明确的键集合（已知分类 ID 时直接失效具体键），无法给出时才用 `SCAN` 游标分批并自行去重。

### 4.6 事务提交后再处理缓存

缓存失效动作要与数据库提交结果协调。若在事务提交前删除缓存，其他查询可能在旧事务仍未提交时回填旧值，且该旧值在事务提交后长期留存。可靠做法是在确认数据库提交成功后再失效缓存；更复杂的场景借助消息队列或 binlog 订阅，把失效动作放在提交后的异步路径中。

## 五、Spring Cache 注解

### 5.1 注解与底层抽象

Spring Cache 是一个基于注解的缓存框架，提供一层抽象，底层可切换不同缓存实现，包括 EHCache、Caffeine、Redis（常用）。起步依赖：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-cache</artifactId>
</dependency>
```

常用注解：

| 注解 | 说明 |
|---|---|
| `@EnableCaching` | 开启缓存注解功能，通常加在启动类上 |
| `@Cacheable` | 方法执行前先查缓存，命中直接返回；未命中则执行方法并把返回值放入缓存 |
| `@CachePut` | 将方法返回值放入缓存，每次都执行方法（不存在则写入） |
| `@CacheEvict` | 从缓存中删除一条或多条数据 |

使用 Redis 作为缓存实现时，还需引入 `spring-boot-starter-data-redis`。配置类应在启动类上加入 `@EnableCaching`。

`@CachePut` 示例：

```java
@PostMapping
@CachePut(value = "userCache", key = "#user.id")
public User save(@RequestBody User user) {
    userMapper.insert(user);
    return user;
}
```

`@CacheEvict` 示例：

```java
@DeleteMapping
@CacheEvict(cacheNames = "userCache", key = "#id")
public void deleteById(Long id) { userMapper.deleteById(id); }

@DeleteMapping("/delAll")
@CacheEvict(cacheNames = "userCache", allEntries = true)
public void deleteAll() { userMapper.deleteAll(); }
```

### 5.2 SpEL key 表达式

key 支持 Spring 表达式语言（SpEL），常用写法：

| 表达式 | 含义 |
|---|---|
| `#user.id` | 形参 `user` 的 `id` 属性 |
| `#result.id` | 方法返回值的 `id` 属性（`@CachePut` 可用） |
| `#p0.id` | 第一个参数的 `id` 属性 |
| `#a0.id` | 第一个参数的 `id` 属性 |
| `#root.args[0].id` | 第一个参数的 `id` 属性 |

`value` / `cacheNames` 是缓存名称，每个名称下可有多个 key；`allEntries = true` 清空该名称下的全部缓存。

### 5.3 套餐缓存的注解配置

```java
@GetMapping("/list")
@Cacheable(cacheNames = "setmealCache", key = "#categoryId")
public Result<List<Setmeal>> list(Long categoryId) { ... }

@PostMapping
@CacheEvict(cacheNames = "setmealCache", key = "#setmealDTO.categoryId")
public Result save(@RequestBody SetmealDTO setmealDTO) { ... }

@DeleteMapping
@CacheEvict(cacheNames = "setmealCache", allEntries = true)
public Result delete(@RequestParam List<Long> ids) { ... }
```

## 六、Redis Java 客户端与序列化

### 6.1 客户端对比

| 客户端 | 特点 | 适用 |
|---|---|---|
| Lettuce | 异步、线程安全、连接可复用 | Spring Boot 常规业务首选 |
| Jedis | API 贴近 Redis 原生命令 | 学习、轻量应用 |
| Redisson | 分布式锁、分布式集合等高级抽象 | 分布式系统 |

### 6.2 Jedis 线程安全与连接池

Jedis 实例维护可变的连接状态，**线程不安全**；多线程共享会导致命令与响应错乱。解决方式是使用 `JedisPool` 连接池，每个线程借用独立连接：先配置 `JedisPoolConfig`，再构造 `JedisPool`，用完归还。

### 6.3 Spring Data Redis 与调用链

Spring Data Redis 是 Jedis / Lettuce 之上的中间层，提供 `RedisTemplate` 统一 API，支持哨兵与集群。官方地址：https://spring.io/projects/spring-data-redis 。

调用链为：`RedisTemplate → RedisConnectionFactory → 获取连接 → 发送命令 → Redis Server`。

Spring Boot 提供 starter：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

`RedisTemplate` 按数据类型把操作封装为 operation 接口：`ValueOperations`（string）、`HashOperations`（hash）、`ListOperations`（list）、`SetOperations`（set）、`ZSetOperations`（zset），分别通过 `opsForValue()`、`opsForHash()`、`opsForList()`、`opsForSet()`、`opsForZSet()` 获取。

数据源配置示例：

```yaml
sky:
  redis:
    host: localhost
    port: 6379
    password: 123456
    database: 10
```

### 6.4 RedisTemplate 序列化配置

Spring Boot 会自动装配 `RedisTemplate`，但默认 key 序列化器为 `JdkSerializationRedisSerializer`，写入的数据与原始数据有差别、可读性差、内存占用大。自定义 `@Configuration` 注册 Bean 时应改用 `StringRedisSerializer`：

```java
@Configuration
public class RedisConfiguration {
    @Bean
    public RedisTemplate redisTemplate(RedisConnectionFactory factory) {
        RedisTemplate redisTemplate = new RedisTemplate();
        redisTemplate.setConnectionFactory(factory);
        redisTemplate.setKeySerializer(new StringRedisSerializer());
        return redisTemplate;
    }
}
```

Java 对象可用 `ObjectMapper` 手动序列化/反序列化为 JSON 字符串存储。若依赖 JSON 序列化器写入 `@class` 字节码辅助反序列化，会带来额外空间开销。序列化方案决定写入 Redis 的实际字节内容，也决定读回时能否正确还原对象，配置需与写入方保持一致。

### 6.5 RedisTemplate 常用 API

字符串：

```java
redisTemplate.opsForValue().set("name", "小明");
String v = (String) redisTemplate.opsForValue().get("name");
redisTemplate.opsForValue().set("code", "1234", 3, TimeUnit.MINUTES);
redisTemplate.opsForValue().setIfAbsent("lock", "1");   // 分布式锁基础
```

哈希、列表、集合、有序集合分别对应 `put/get/keys/values/delete`、`leftPush/range/rightPop/size`、`add/members/size/intersect/union/remove`、`add/range/incrementScore/remove`。

通用命令：`keys("*")`、`hasKey("name")`、`type(key)`、`delete("mylist")`。其中 `keys` 仅适合键空间很小的场景，生产环境遵循 1.5 节约束。

### 6.6 营业状态存储

营业状态只有"营业中"与"打烊中"两值，用一张表存储只有一个字段，意义不大；项目基于 Redis 字符串存储，约定 `1` 表示营业、`0` 表示打烊，key 为 `SHOP_STATUS`。

管理端与用户端查询营业状态技术上可由一个接口实现，但项目约定管理端请求统一用 `/admin` 前缀、用户端统一用 `/user` 前缀，访问路径不同，故分为两个接口实现，并各自注册 `@RestController("adminShopController")` 与 `@RestController("userShopController")` 以避免 Bean 名称冲突。接口文档通过两个 `Docket` Bean 分别扫描 `com.sky.controller.admin` 与 `com.sky.controller.user` 包实现分组展示。

## 七、购物车：先查后写与并发边界

### 7.1 业务键与并发问题

购物车的业务键应包含用户和能区分规格的字段。相同菜品但口味不同是否合并，由业务规则确定；项目以 `user_id + dish_id/setmeal_id + dish_flavor` 作为区分依据。

加购实现是"先查询，再决定插入或增加数量"。这种写法在并发下有两个典型问题：两个请求同时查不到同一规格，会插入重复行；两个请求同时读到旧数量，各自加一后写回会丢失更新。要可靠处理并发，先定义能区分用户、商品与规格的唯一业务键，再让数据库唯一约束与原子更新（`UPDATE ... SET number = number + 1`）共同处理。**只在服务中先查不能保证唯一**。

### 7.2 表结构

`shopping_cart` 表：

| 字段名 | 数据类型 | 说明 | 备注 |
|---|---|---|---|
| id | bigint | 主键 | 自增 |
| name | varchar(32) | 商品名称 | 冗余字段 |
| image | varchar(255) | 商品图片路径 | 冗余字段 |
| user_id | bigint | 用户 id | 逻辑外键 |
| dish_id | bigint | 菜品 id | 逻辑外键 |
| setmeal_id | bigint | 套餐 id | 逻辑外键 |
| dish_flavor | varchar(50) | 菜品口味 | — |
| number | int | 商品数量 | — |
| amount | decimal(10,2) | 商品单价 | 冗余字段 |
| create_time | datetime | 创建时间 | — |

购物车数据关联用户；菜品存 `dish_id`、套餐存 `setmeal_id`；同一商品选择多份不新增记录，只增加 `number`。

### 7.3 先查后写的实现

```java
public void addShoppingCart(ShoppingCartDTO shoppingCartDTO) {
    ShoppingCart shoppingCart = new ShoppingCart();
    BeanUtils.copyProperties(shoppingCartDTO, shoppingCart);
    shoppingCart.setUserId(BaseContext.getCurrentId());
    List<ShoppingCart> list = shoppingCartMapper.list(shoppingCart);
    if (list != null && list.size() == 1) {
        shoppingCart = list.get(0);
        shoppingCart.setNumber(shoppingCart.getNumber() + 1);
        shoppingCartMapper.updateNumberById(shoppingCart);   // 非原子，需数据库约束配合
    } else {
        if (shoppingCartDTO.getDishId() != null) {
            Dish dish = dishMapper.getById(shoppingCartDTO.getDishId());
            shoppingCart.setName(dish.getName());
            shoppingCart.setImage(dish.getImage());
            shoppingCart.setAmount(dish.getPrice());
        } else {
            Setmeal setmeal = setmealMapper.getById(shoppingCartDTO.getSetmealId());
            shoppingCart.setName(setmeal.getName());
            shoppingCart.setImage(setmeal.getImage());
            shoppingCart.setAmount(setmeal.getPrice());
        }
        shoppingCart.setNumber(1);
        shoppingCart.setCreateTime(LocalDateTime.now());
        shoppingCartMapper.insert(shoppingCart);
    }
}
```

`list` 查询按 `user_id`、`dish_id`、`setmeal_id`、`dish_flavor` 动态拼接条件，并按 `create_time desc` 排序。

### 7.4 查看、清空与减一

查看购物车：按 `BaseContext.getCurrentId()` 构建条件查询当前用户记录。清空购物车：按 `user_id` 删除全部记录 (`delete from shopping_cart where user_id = #{userId}`)。删除购物车中一个商品：查询该商品，份数为 1 时删除记录，否则数量减一 (`number - 1`)。

### 7.5 结算时的重新校验

Redis 缓存与购物车快照都只适合读优化，**结算仍应重新校验商品可售性、价格和数量**，以数据库写入及业务规则保证正确性。购物车中的 `amount` 是冗余快照，用户此前的选择只能通过校验流程说明意图，不能直接作为最终成交价。

## 八、微信登录与身份边界

### 8.1 登录流程与身份字段

微信小程序登录流程：小程序调用 `wx.login()` 获取临时登录凭证 `code` → 通过 `wx.request()` 携带 code 请求开发者服务器 → 服务端用 HttpClient 请求微信接口服务，携带 `appid + secret + code` → 接收 `session_key`、`openid` 等 → 服务端自定义登录态，生成 token 与 openid 返回 → 小程序存储 token，后续业务请求携带 → 服务端解析 token 得到用户 id 并执行业务。

接口：https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html ，`wx.login()`：https://developers.weixin.qq.com/miniprogram/dev/api/open-api/login/wx.login.html ，`auth.code2Session`：https://developers.weixin.qq.com/miniprogram/dev/api-backend/open-api/login/auth.code2Session.html 。

`code` 每次只能使用一次，重复使用会得到 `code been used` 错误，测试需重新获取。

身份字段含义：

| 名称 | 含义 |
|---|---|
| 微信登录 code | 临时登录凭证 |
| openid | 某应用下的微信用户标识 |
| unionid | 满足条件时用于跨应用关联的标识 |
| session_key | 微信会话相关密钥，留在服务端 |
| 本站 userId | 本站数据库中的用户 ID |
| 本站 JWT | 调用本站后端的登录凭证 |

个人主体注册的小程序无法获取用户手机号，企业主体才能拿到；用户表 `phone` 字段因此可能为空。

### 8.2 上游错误分类与密钥保护

后端把临时 code 发送到配置的微信服务，再从 JSON 中取 `openid`。这里要区分：传输失败、HTTP 非成功、上游业务错误、响应结构不符、身份字段缺失或空白。只有确认响应成功且身份有效后才进入本地注册。

应用自己签发的凭证属于本地登录体系，上游的应用密钥与会话秘密不应送给客户端或进入日志。首次登录的先查后插在数据库无唯一约束时允许重复记录：两个独立请求得到同一测试身份，若两边都完成查询后再写入，会生成两条账号记录。引入唯一键后要预先定义冲突后如何返回已有用户，不能把所有数据库异常都当作可重试的重复注册。

`当前核对以课程源码和模拟响应为边界，没有请求真实微信接口`。

### 8.3 HttpClient 客户端

HttpClient 是 Apache Jakarta Common 下的子项目，提供支持 HTTP 协议的客户端编程工具包。作用：发送 HTTP 请求、接收响应数据。

核心 API：`HttpClient`（客户端对象类型）、`HttpClients`（构建器）、`CloseableHttpClient`（实现类）、`HttpGet`、`HttpPost`。发送请求步骤：创建 HttpClient 对象 → 创建 Http 请求对象 → 调用 `execute` 发送请求 → 解析结果 → 关闭资源。

GET 示例要点：`HttpGet httpGet = new HttpGet("http://localhost:8080/user/shop/status");`，通过 `response.getStatusLine().getStatusCode()` 获取状态码，`EntityUtils.toString(entity)` 读取响应体。

POST 携带参数需封装请求体：

```java
HttpPost httpPost = new HttpPost("http://localhost:8080/admin/employee/login");
JSONObject jsonObject = new JSONObject();
jsonObject.put("username", "admin");
jsonObject.put("password", "123456");
StringEntity entity = new StringEntity(jsonObject.toString());
entity.setContentEncoding("utf-8");
entity.setContentType("application/json");
httpPost.setEntity(entity);
```

HttpClient 依赖常由 `aliyun-sdk-oss` 间接传入，也可单独声明 `org.apache.httpcomponents:httpclient:4.5.13`。

### 8.4 拦截器与 ThreadLocal

JWT 校验拦截器实现 `HandlerInterceptor`，在 `preHandle` 中判断 handler 是否为 `HandlerMethod`，非动态方法直接放行；从请求头取 token → `JwtUtil.parseJWT` 校验 → 取 `USER_ID` 声明 → `BaseContext.setCurrentId(userId)`（ThreadLocal）→ 放行；异常则响应 401。

拦截器在 `WebMvcConfiguration#addInterceptors` 注册，并配置放行路径，例如用户端：

```java
registry.addInterceptor(jwtTokenUserInterceptor)
        .addPathPatterns("/user/**")
        .excludePathPatterns("/user/user/login")
        .excludePathPatterns("/user/shop/status");
```

请求结束时必须清理 ThreadLocal，避免线程复用导致信息残留与泄露。隐藏敏感信息应在存入 session / Redis 之前完成，定义 DTO 限定传输字段，不直接用数据库映射实体，因为实体字段过多且可能包含密码等敏感信息。

关于对象存储上传，按最后一个点截取文件后缀在无后缀名时会抛出下标异常；空文件和无法识别的内容应在调用存储前拒绝。捕获 OSS 服务异常和客户端异常后仍拼接并返回对象 URL，会导致失败与成功返回同一 URL。修订方式：限制文件大小和允许类型、检查内容、采用服务端生成的对象键；确认 `PutObject` 成功后再记录对象引用；私有桶的读取与上传权限分别验证；调用失败时区分拒绝、超时与结果未知，响应丢失时按对象键核对状态再决定是否重试。

## 九、订单：金额、订单号与快照

### 9.1 订单表与明细表

`orders` 与 `order_detail` 是一对多关系：一个订单关联多条明细。

`orders` 表关键字段：`number`（订单号）、`status`（1待付款 2待接单 3已接单 4派送中 5已完成 6已取消）、`user_id`、`address_book_id`、`order_time`（下单时间）、`checkout_time`（付款时间）、`pay_method`（1微信支付 2支付宝支付）、`pay_status`（0未支付 1已支付 2退款）、`amount`（订单金额）、`phone`/`address`/`consignee`（冗余字段）、`cancel_reason`、`rejection_reason`、`cancel_time`、`estimated_delivery_time`、`delivery_status`（1立即送出 0选择具体时间）、`delivery_time`、`pack_amount`、`tableware_number`、`tableware_status`。

`order_detail` 表关键字段：`name`、`image`、`order_id`、`dish_id`、`setmeal_id`、`dish_flavor`、`number`、`amount`。用户提交订单时，向 `orders` 插入一条记录，向 `order_detail` 插入一条或多条记录。

`OrdersSubmitDTO` 含 `BigDecimal amount`。`OrderSubmitVO` 含 `id`、`orderNumber`、`orderAmount`、`orderTime`。

### 9.2 下单 DTO 复制与服务端重算

课程 `submitOrder` 的实现是：`BeanUtils.copyProperties(ordersSubmitDTO, order)` 复制属性，然后设置用户、收件信息、初始状态、订单号、下单时间。该过程**未展示基于可信商品和费用规则重算金额**，`amount` 直接来自客户端 DTO。

正确做法：购物车能说明用户此前选择，提交时必须核对商品状态、数量、配送与费用，按服务端计算的价格快照落库。客户端传入的金额只能作为对照或校验项，不能作为成交金额来源，否则可被篡改为任意值。

### 9.3 毫秒订单号的唯一性

课程以 `order.setNumber(String.valueOf(System.currentTimeMillis()))` 生成订单号。毫秒时间戳不能单独保证并发唯一：同一毫秒内多次提交会得到相同订单号。可靠做法是结合数据库唯一约束与编号策略（如雪花 ID、带序列的复合编号），并针对同一毫秒内的多次提交做并发测试。

### 9.4 下单事务

`submitOrder` 标注 `@Transactional`，步骤为：

1. 按 `addressBookId` 查收货地址，为空抛 `AddressBookBusinessException`。
2. 按当前用户查购物车，为空抛 `ShoppingCartBusinessException`。
3. 构造 `Orders`，复制 DTO 属性，设置收货信息与初始状态（`PENDING_PAYMENT`、`UN_PAID`、`orderTime`），生成订单号。
4. `orderMapper.insert(order)` 利用 `useGeneratedKeys="true" keyProperty="id"` 回填主键。
5. 遍历购物车构造 `OrderDetail`，批量插入明细。
6. `shoppingCartMapper.deleteByUserId(userId)` 清理购物车。
7. 封装 `OrderSubmitVO` 返回。

购物车删除与订单保存若必须同时成功，由同一个事务保证；若另有远程服务参与，需设计重复、超时和中间失败后的补偿或恢复路径。

### 9.5 订单快照

下单时保留快照，商品现价变化不改历史展示。`order_detail` 中的 `name`、`image`、`amount` 都是下单时刻的冗余值；重新购买应按当前商品状态重新计算，而不是复用历史快照。

## 十、支付回调与状态条件更新

### 10.1 微信支付时序与准备

微信支付需企业资质注册商户号；个人不具备资质，学习重点是支付流程、阅读官方接口文档与第三方对接方式。项目选择小程序支付。关键接口：`JSAPI下单`（商户系统调用，在微信支付后台生成预支付交易单）、`小程序调起支付`（用 `prepay_id` 调起支付）。

两个关键步骤的数据安全要求高：商户系统调用微信下单接口生成预支付交易单；支付成功后微信后台向商户系统推送结果。微信通过加密、解密、签名多种方式保证安全，需提前准备微信支付平台证书与商户私钥文件。

商户系统需在公网上可被微信后台回调，课程用 cpolar 内网穿透获取临时域名：下载安装 → 指定 authtoken → 获取临时域名 → 用接口文档验证域名有效性。验证只读流程时不加载真实密钥，不记录密钥内容。

支付相关配置包括 `appid`、`secret`、`mchid`、`mchSerialNo`、`privateKeyFilePath`、`apiV3Key`、`weChatPayCertFilePath`、`notifyUrl`、`refundNotifyUrl`，由 `WeChatProperties`（`@ConfigurationProperties(prefix = "sky.wechat")`）读取。

### 10.2 回调处理链路

`PayNotifyController` 的处理步骤：读取请求正文 → 解密 `resource.ciphertext`（`AesUtil`，使用 `apiV3Key`、`associated_data`、`nonce`）→ 解析出 `out_trade_no`（商户订单号）与 `transaction_id`（微信支付交易号）→ 调用 `orderService.paySuccess(outTradeNo)` → 给微信响应 `SUCCESS`。

课程实现的边界：控制器只把商户订单号传给 `paySuccess`，没有展示按微信支付签名头校验原始报文，也没有把金额等信息传给订单处理方法核对。`paySuccess` 读取 `BaseContext.getCurrentId()`，按订单号和用户 ID 查询订单；但课程用户拦截器只匹配 `/user/**`，支付平台回调走 `/notify/**`。没有绑定用户时该查询找不到订单，后续 `getId()` 失败。修订方式：按验签后的商户订单号定位记录，再核对商户、状态、金额和渠道交易号。参考 https://pay.wechatpay.cn/doc/v3/merchant/4012791902 、https://pay.wechatpay.cn/doc/v3/merchant/4012791861 。

### 10.3 验签与解密分离

解密和 HTTP 报文验签是两个步骤。验签使用**原始请求正文**与签名所需的请求头；重新序列化 JSON 或重组换行可能改变被签名的数据，导致验签失败或被绕过。因此应保留原始 body 字节/字符串用于验签，解密只作用于 `resource` 内的密文。

### 10.4 幂等与恢复

重复通知应能确认是已处理的同一交易：以商户订单号与渠道交易号、事件号联合判断，业务处理必须幂等。若先应答再异步处理，应设计持久化接收与失败恢复；漏收或迟到时通过查单对账。条件更新只保护本地状态，不能代替资金结果核对；本地状态正确与资金实际到账是两件事。

`小程序显示支付调用成功 ≠ 后端已经可靠确认收到款项`。支付、退款和回调分别定义请求确认、响应验签和状态推进，不能用单次提交成功代替对账与幂等验证。

### 10.5 退款金额边界

课程退款示例用固定小额 `new BigDecimal(0.01)`，实际金额应从可信订单和退款记录计算，采用明确的十进制值（如 `BigDecimal.valueOf` 或字符串构造）或最小货币单位（整数分）。`new BigDecimal(double)` 会引入二进制浮点误差，不适用于金额。退款申请、退款处理中、退款成功是三个状态，需唯一退款号保证幂等。

## 十一、订单状态机与超时关闭任务

### 11.1 状态枚举与转换约束

订单状态 1待付款 2待接单 3已接单 4派送中 5已完成 6已取消。状态转换要写明允许的原状态与禁止的原状态，并用一条条件更新表达约束：

| 当前状态 | 操作 | 约束与预期 |
|---|---|---|
| 待支付 | 支付通知 | 验签、核对订单和金额，原状态仍为待支付时推进 |
| 待支付 | 超时关闭 | 只关闭当前仍待支付的订单，防止覆盖已完成支付 |
| 待接单 | 接单 | 校验管理端权限，记录操作者，重复请求不再推进 |
| 配送中 | 完成 | 状态满足业务前置条件，完成记录可追踪 |
| 已取消 | 迟到支付通知 | 由业务规则处理异常并记录，不能无条件改回已支付 |

通知到达不等于已执行状态更新。写入前用订单号、事件号、渠道交易号与金额核对，写入时检查影响行数；写入后若要发事件，设计可恢复的投递路径，保证重试不重复产生副作用。

### 11.2 Spring Task 与 cron

Spring Task 是 Spring 框架提供的任务调度工具，定位为定时任务框架，作用是按约定时间自动执行某段 Java 代码。使用步骤：导入 `spring-context`（已存在）→ 启动类加 `@EnableScheduling` → 编写定时任务类（`@Component` + `@Scheduled(cron = ...)`）。

cron 表达式由 6 或 7 个域组成，由空格分隔，含义依次为：秒、分钟、小时、日、月、周、年（可选）。一般"日"和"周"不同时设置，其中一个设置后另一个用 `?` 表示。通配符：`*` 所有值、`?` 未说明的值、`-` 指定范围、`,` 附加值、`/` 起始时间与递增值。

示例：

```
*/5 * * * * ?        每隔 5 秒执行
0 */1 * * * ?        每隔 1 分钟执行
0 0 5-15 * * ?       每天 5-15 点整点触发
0 0/3 * * * ?        每 3 分钟触发一次
0 0/30 9-17 * * ?    朝九晚五每半小时
```

在线生成器：https://cron.qqe2.com/ 。

### 11.3 超时关闭与自动完成

课程 `OrderTask` 定义两个任务：

```java
@Scheduled(cron = "0 * * * * ?")      // 每分钟
public void processTimeoutOrder() {
    LocalDateTime time = LocalDateTime.now().plusMinutes(-15);
    List<Orders> ordersList = orderMapper.getByStatusAndOrdertimeLT(Orders.PENDING_PAYMENT, time);
    if (ordersList != null && ordersList.size() > 0) {
        ordersList.forEach(order -> {
            order.setStatus(Orders.CANCELLED);
            order.setCancelReason("支付超时，自动取消");
            order.setCancelTime(LocalDateTime.now());
            orderMapper.update(order);
        });
    }
}

@Scheduled(cron = "0 0 1 * * ?")      // 每天凌晨 1 点
public void processDeliveryOrder() {
    LocalDateTime time = LocalDateTime.now().plusMinutes(-60);
    List<Orders> ordersList = orderMapper.getByStatusAndOrdertimeLT(Orders.DELIVERY_IN_PROGRESS, time);
    ...
}
```

查询 SQL：`select * from orders where status = #{status} and order_time < #{orderTime}`。

**边界**：自动完成配送按 `order_time` 筛选，而 `order_time` 是下单时间。若需求是"已派送超过一小时"，应以进入派送状态的时间为准，不能沿用下单时间。定时任务先查询待支付的超时订单再用通用 Mapper 按 ID 更新，这是待修正的写法，见下一节。

### 11.4 支付与超时任务竞争

定时任务与支付路径都按 ID 更新订单。两边若读到同一个旧状态，后更新者可能覆盖前一结果：系统先关闭订单但平台实际已扣款，就会进入查单、对账或退款分支。

最小验收：先让支付和超时任务都读到同一笔待支付订单，按 ID 写入时两边都能覆盖已有状态；改成 `WHERE status = 允许的旧状态` 限制后，调换执行顺序各测一次，预期第一条影响一行、第二条影响零行，终态由胜出的合法更新决定。条件更新只保护本地状态，不能代替资金结果核对。

多实例部署时同一任务可能被多个实例同时执行，需要任务协调或分布式锁；重复扫描时要保证幂等。

### 11.5 异步处理与通知

异步执行不能默认继承 ThreadLocal 身份，跨线程传递用户上下文要显式处理。事务提交后再发送通知，避免事务回滚导致虚假提醒。WebSocket 提醒失败不能撤销已成功的数据库提交；断线重连后用查询补齐状态，服务端给通知附可去重的事件标识。把"数据库状态正确"与"界面及时收到提醒"写成两个独立验收项。

## 十二、WebSocket 通知

### 12.1 协议对比与局限

WebSocket 是基于 TCP 的网络协议，实现浏览器与服务器全双工通信：只需一次握手即可创建持久连接，进行双向数据传输。

| HTTP | WebSocket |
|---|---|
| 短连接 | 长连接 |
| 单向，基于请求响应 | 双向通信 |
| 底层 TCP | 底层 TCP |

局限：服务器长期维护长连接需要成本；各浏览器支持程度不一；长连接受网络限制较大，需要处理重连。WebSocket 不能完全取代 HTTP，只适合特定场景（视频弹幕、网页聊天、体育实况、股票基金报价）。

### 12.2 会话登记与授权边界

课程实现 `@ServerEndpoint("/ws/{sid}")` 用共享 `HashMap<String, Session> sessionMap` 登记会话，`onOpen` 放入、`onClose` 移除，`sendToAllClient` 遍历全部会话同步调用 `session.getBasicRemote().sendText(message)`。

该示例的边界：未展示身份绑定、按门店分发或并发发送协调。需要按允许范围选择会话，按会话管理并发发送和慢客户端。把普通 `HashMap` 换成并发 Map 并不等于同一会话可以安全同时发送——`RemoteEndpoint.Basic` 的同步发送在同一会话上仍需串行化（https://docs.oracle.com/javaee/7/api/javax/websocket/RemoteEndpoint.Basic.html ）。

联调时先区分四件事：能否收到 101 升级响应、能否收到消息、能否只向有权用户推送、断线后能否用普通查询恢复。Nginx 需配置 HTTP/1.1 Upgrade 相关头（https://nginx.org/en/docs/http/websocket.html ）。消息未送达不能推出数据库未提交。

### 12.3 消息协议与业务接入

服务端推送 JSON 字段约定：`type`（1 来单提醒，2 客户催单）、`orderId`（订单 id）、`content`（消息内容）。

来单提醒：支付成功后 `paySuccess` 在数据库更新完成后构造消息并调用 `webSocketServer.sendToAllClient(JSON.toJSONString(map))`，管理端语音播报并弹出提示框。客户催单：用户点击催单后按订单 id 查询订单，不存在抛 `OrderBusinessException`，然后构造 `type=2` 消息推送。

数据库状态正确与提醒送达是两个独立结果；推送可能丢失或重复，HTTP 查询用于恢复事实。

## 十三、统计口径与报表

### 13.1 口径先行

营业额统计先明确三件事：纳入哪些订单状态、退款是排除整单还是扣除金额、日期按下单/支付还是完成时间计算。用一个含取消、退款和跨日订单的小数据集手算结果，再跑 SQL。销量排名要说明统计件数还是订单数，并定义并列排序规则。日期区间宜用左闭右开范围，避免一天最后时刻因精度遗漏。

工作台接口和 Excel 导出复用同一套数据口径。验证时把相同日期的接口 JSON、数据库聚合结果和表格单元格逐项对照，并覆盖空数据、单日、多日与长文本。

### 13.2 指标定义与 VO

| 指标 | 定义 |
|---|---|
| 营业额 | 已完成订单的总金额 |
| 有效订单 | 已完成订单的数量 |
| 订单完成率 | 有效订单数 / 总订单数 × 100% |
| 平均客单价 | 营业额 / 有效订单数 |
| 新增用户 | 新增用户的数量 |

报表 VO 以逗号分隔字符串承载列表：`TurnoverReportVO`（`dateList`、`turnoverList`）、`UserReportVO`（`dateList`、`totalUserList`、`newUserList`）、`OrderReportVO`（`dateList`、`orderCountList`、`validOrderCountList`、`totalOrderCount`、`validOrderCount`、`orderCompletionRate`）、`SalesTop10ReportVO`（`nameList`、`numberList`）。后端返回的数据结构由前端图表要求决定。

Apache ECharts 是基于 JavaScript 的数据可视化图表库，官网 https://echarts.apache.org/zh/index.html 。使用重点是研究图表所需的数据格式：后端提供符合格式要求的动态数据，前端展示。

### 13.3 零点漏计与半开区间

课程营业额、订单数量、销量和新增用户统计使用严格大于开始值的条件（`order_time > #{begin}`），报表服务传入当天零点。时间**恰好等于零点**的记录会被漏掉。

修正为 `>= 起始零点 AND < 结束次日零点`。验算 SQL（按订单创建时间与已完成状态统计，只把边界改为半开区间）：

```sql
SELECT COALESCE(SUM(amount), 0) AS turnover, COUNT(*) AS completed_orders
FROM orders
WHERE status = 5 AND order_time >= ? AND order_time < ?;
```

开始参数为选定统计时区的 10 月 4 日零点，结束参数为次日零点。若数据库存的是 UTC，应用先把两个业务日期边界换算成数据库时间基准再绑定。统计 10 月 4 日应得到 4.00 元和 2 单（假设零点 1.00 元、最后一秒 3.00 元、次日零点 9.00 元、同日取消订单 5.00 元）。把取消订单排除在营业额之外，不代表它应从完成率的分母中排除。

Java 侧用 `LocalTime.MIN` 与 `LocalTime.MAX` 时，数据库精度和边界条件要同时确认；使用开始日零点与结束日次日零点配合 `>= begin AND < endExclusive` 更容易对照。分页查询采用另一组条件，不能据分页结果推断统计一致。

### 13.4 MySQL 实测

此前日期对照使用 SQLite。另在本机独立 MySQL 9.7.2 上建立 `DATETIME(6)` 与 `DECIMAL(10,2)` 夹具：完成订单分别落在当日零点（0.10）、当天最后一微秒（0.20）和次日零点（9.00），另有一条同日取消订单。

查询结果：

| 条件 | 结果 |
|---|---|
| 当日零点包含 + 次日零点排除 | 2 单，0.30 |
| 严格大于当日零点且严格小于当天最后一微秒 | 0 单，NULL 总额 |

结论：半开区间在微秒精度下仍能覆盖边界；严格大于会漏掉恰好当天零点。课程 DDL 的 `order_time` 是未声明小数精度的 `DATETIME`，微秒数据是为检验通用写法，未修改课程模式；对上界还需结合 Java 参数精度、驱动和列精度判断。测试库只验证 SQL 边界和十进制汇总，未验证课程 MyBatis 对金额的 Double 映射或真实报表服务（https://dev.mysql.com/doc/refman/8.4/en/fractional-seconds.html ）。

### 13.5 反向日期循环

多个统计方法用 `while (!begin.equals(end)) { begin = begin.plusDays(1); ... }` 生成日期列表。开始晚于结束时，循环无法以正常条件终止，并持续累积日期。修正：先检查两端非空、顺序正确和最大跨度，再用 `!date.isAfter(end)` 生成合法范围；若接口允许空范围，求和要有初值。

### 13.6 同名商品合并

销量 Top 10 原 SQL：

```xml
<select id="getSalesTop10" resultType="com.sky.dto.GoodsSalesDTO">
    select od.name name, sum(od.number) number from order_detail od, orders o
    where od.order_id = o.id
      and o.status = 5
      <if test="begin != null">and order_time &gt;= #{begin}</if>
      <if test="end != null">and order_time &lt;= #{end}</if>
    group by name
    order by number desc
    limit 0, 10
</select>
```

按明细名分组存在两个问题：不同商品同名会合并；同一商品改名后，新旧快照也可能拆组。若需求是按商品算销量，应按稳定 ID 和类型分组，再决定显示名。原 SQL 只按数量排序，并列时应加入稳定次序。

### 13.7 空聚合与分母为零

营业额求和可能为 NULL，需转成 0（`turnover == null ? 0.0 : turnover`），SQL 用 `COALESCE(SUM(amount), 0)`。订单完成率计算前检查 `totalOrderCount != 0`，平均客单价检查 `totalOrderCount != 0 && validOrderCount != 0`，否则保留 0.0。区间去重人数不能直接用每日人数相加；历史支付总额、退款额、净现金额是不同指标。

逐日查多个指标的教学写法在跨度大时要记录查询次数；优化可先按日聚合再补齐空日期。比较前后结果时保持订单状态、统计时间字段和币种口径一致。

## 十四、工作台与 Excel 导出

### 14.1 工作台指标

工作台是运营数据看板，展示今日数据、订单管理、菜品总览、套餐总览与订单信息。`WorkSpaceController#businessData` 用 `LocalDateTime.now().with(LocalTime.MIN)` 与 `with(LocalTime.MAX)` 计算当天边界。`WorkspaceServiceImpl` 用同一个 Map 参数分别查询总订单数、已完成订单营业额、有效订单数、新增用户数，再计算完成率与客单价；订单/菜品/套餐总览按状态过滤后 `countByMap`。

`countByMap` 动态 SQL 按 `status`、`begin`、`end` 条件计数；`sumByMap` 按 `status`、`begin`、`end` 求和。

### 14.2 Apache POI

Apache POI 是处理 Microsoft Office 文件格式的开源项目，常用于在 Java 中读写 Excel。maven 坐标：

```xml
<dependency>
    <groupId>org.apache.poi</groupId>
    <artifactId>poi</artifactId>
    <version>3.16</version>
</dependency>
<dependency>
    <groupId>org.apache.poi</groupId>
    <artifactId>poi-ooxml</artifactId>
    <version>3.16</version>
</dependency>
```

写入：`new XSSFWorkbook()` → `createSheet("itcast")` → `createRow(0)` → `createCell(1).setCellValue("姓名")`（行与单元格编号都从 0 开始）→ `excel.write(out)` → 关闭流与工作簿。读取：`new XSSFWorkbook(in)` → `getSheetAt(0)` → `getLastRowNum()` → 逐行 `getRow(i)`、`getCell(1/2)`、`getStringCellValue()`。

### 14.3 模板路径与目标单元格

导出代码从类路径加载模板：

```java
InputStream inputStream = this.getClass().getClassLoader()
        .getResourceAsStream("template/运营数据报表模板.xlsx");
XSSFWorkbook excel = new XSSFWorkbook(inputStream);
XSSFSheet sheet = excel.getSheet("Sheet1");
```

模板须提前放在 `resources/template` 目录。替换模板前检查目标 sheet、行和单元格结构。单元格写入映射：

| 位置 | 写入内容 |
|---|---|
| `getRow(1).getCell(1)` | `begin + "至" + end` |
| `getRow(3).getCell(2)` | 营业额 `turnover` |
| `getRow(3).getCell(4)` | 订单完成率 `orderCompletionRate` |
| `getRow(3).getCell(6)` | 新增用户 `newUsers` |
| `getRow(4).getCell(2)` | 有效订单 `validOrderCount` |
| `getRow(4).getCell(4)` | 平均客单价 `unitPrice` |
| `getRow(7 + i).getCell(1..6)` | 日期、营业额、有效订单、完成率、客单价、新增用户 |

原代码两次读 `LocalDate.now()` 计算 `begin = minusDays(30)` 与 `end = minusDays(1)`，跨日时两端可能不一致；改为先取一次基准日期，再派生"最近 30 天不含今天"的两端。表格处理金额时保留数值类型和显示格式，避免把可计算金额全部变成字符串。

### 14.4 导出接口与下载

导出接口无参数（后端计算最近 30 天）也无返回体，本质是文件下载：服务端通过 `response.getOutputStream()` 将 Excel 写入客户端浏览器。测试模板缺失、空数据和完整日期范围。浏览器能下载文件只能证明传输完成，核对还要检查模板、口径、单元格类型和精度。

### 14.5 导出边界与风险

文本被 Excel 当作公式存在风险，导出用户可控文本时要防止公式注入。大量导出时的行数、内存和超时限制需要评估；xlsx 工作簿由工作表和单元格组成，数值格式影响显示但不改变底层数值。二进制下载需设置正确的 Content-Type，CSV 与 xlsx 在编码、公式与多工作表支持上不同。

## 修订记录

| 原表述 | 问题 | 修正 | 依据 |
|---|---|---|---|
| 增量原稿："先删缓存有线程安全问题、先操作数据库比较少" | 只给结论、缺前提，易被理解为一种有问题一种完全没问题 | 改写为概率差异，说明两种方案的不一致都源于线程可挂起且回填旧值 | 增量「一、Redis 与缓存」审校段 |
| clean/26：`cleanCache("dish_*")` 用于菜品全部失效，套餐缓存独立管理 | 停售菜品会同时停售关联套餐，但调用链只清 `dish_*`，已缓存套餐可能显示旧值 | 明确指出菜品/套餐双写清理缺口，并标注结论来自源码调用链、未启动 Redis 实测 | clean/26「菜品停售同时影响两类缓存」 |
| clean/26：购物车 `addShoppingCart` "先查询，再决定插入或增加数量" | 读到的数量是旧值，`UPDATE number = number + 1` 写法在原文中并非原地加一 | 指出先查后写在并发下会产生重复行与丢失更新，须以唯一业务键 + 数据库约束 + 原子更新保证 | clean/26「实践补充：设计可重现的缓存失效用例」及源码 |
| clean/26：`redisTemplate.keys(pattern)` 用于常规清理 | `KEYS` 一次性遍历会阻塞 Redis 主线程 | 明确生产环境不用 `KEYS`，改用 `SCAN` 游标分批，并说明重复返回与扫描期间变化 | 增量「Redis 数据结构与 key 设计」及 Redis 官方文档 |
| clean/27：`BeanUtils.copyProperties(ordersSubmitDTO, order)` 直接使用 DTO 的 `amount` | 金额来自客户端，可被篡改 | 明确提交时按服务端可信商品与费用规则重算价格快照落库 | clean/27「下单金额、订单号与来单通知」 |
| clean/27：`order.setNumber(String.valueOf(System.currentTimeMillis()))` | 同一毫秒内多次提交会重复 | 明确毫秒时间戳不能单独保证唯一，须结合唯一约束与编号策略 | 同上 |
| clean/27：`paySuccess` 按 `getByNumberAndUserId` 查询、按 ID 更新 | 回调走 `/notify/**` 不受 `/user/**` 拦截器保护，`BaseContext` 无用户；按 ID 更新会覆盖并发结果 | 改为按验签后的商户订单号定位、核对商户/状态/金额/交易号，并用条件更新检查影响行数 | clean/27「源码核对：课程回调和超时任务」 |
| clean/27：`PayNotifyController` 解密后直接调用 `paySuccess` | 未展示原始请求体验签，未传金额核对 | 明确验签与解密是两个步骤，验签必须用原始正文；重复通知按订单号+交易号幂等 | 同上及微信支付官方通知说明 |
| clean/27：`processDeliveryOrder` 用 `order_time` 筛选"派送中超过一小时" | `order_time` 是下单时间，不是进入派送状态的时间 | 改为以进入派送状态的时间为准 | clean/27「源码核对：课程回调和超时任务」 |
| clean/27：`new BigDecimal(0.01)` / 退款固定小额 | `new BigDecimal(double)` 有二进制浮点误差，固定额不符合真实退款 | 改为从可信订单与退款记录计算，采用字符串构造或最小货币单位 | 同上 |
| clean/27：WebSocket 用共享 `HashMap` 登记会话并遍历同步 `sendText`，无身份绑定 | 无授权范围、无并发发送协调；换并发 Map 不足以支持同一会话并发发送 | 明确需按允许范围选择会话、串行化同一会话发送、处理慢客户端与断线查询恢复 | clean/27「下单金额、订单号与来单通知」及 WebSocket API 文档 |
| clean/28：营业额/订单/销量/新增用户用严格大于开始值 | 恰好等于零点的记录被漏计 | 改为 `>= 起始零点 AND < 结束次日零点` 半开区间 | clean/28「报表的零点、逆序日期和同名商品反例」及 MySQL 实测 |
| clean/28：`while (!begin.equals(end))` 生成日期区间 | 开始晚于结束会死循环并持续累积日期 | 先校验两端非空、顺序与最大跨度，改用 `!date.isAfter(end)` | 同上 |
| clean/28：`group by name` 统计销量 Top 10 | 同名商品合并、改名商品拆组 | 改为按稳定 ID 与类型分组，并列加稳定次序 | 同上 |
| clean/28：多处求和/比率未处理 NULL 与零分母 | 空结果返回 NULL、除以零 | 用 `COALESCE` 与 `null ? 0.0` 兜底，计算比率前检查分母非零 | clean/28「空聚合与分母为零」 |
| clean/28：导出时两次调用 `LocalDate.now()` | 跨日时 `begin` 与 `end` 基准不一致 | 先取一次基准日期再派生两端 | clean/28「Excel 课程示例的模板前提与统计区间」 |
| 增量原稿：布隆过滤器判定"存在则一定存在" | 与概率型结构语义不符 | 改为"判定不存在则一定不存在，判定存在则可能不存在" | 增量「缓存穿透 / 雪崩 / 击穿」 |
| 增量原稿：互斥锁释放仅用 `del` | 存在误删他人锁的窗口 | 改为校验持有者标识 + Lua 脚本原子释放 | 增量「分布式锁」 |
