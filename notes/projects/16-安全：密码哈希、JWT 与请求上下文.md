---
title: 安全：密码哈希、JWT 与请求上下文
domain: project
tags: [security, bcrypt, jwt, auth, context]
priority: high
---

# 安全：密码哈希、JWT 与请求上下文

> 覆盖范围：密码存储与校验、JWT 的签发与验签边界、认证与授权及资源归属校验、ThreadLocal 请求上下文的绑定与清理，以及黑马点评从 session 到 Redis token 的改造；Spring MVC 请求链与拦截器的基础机制已在 15 号文件，本文件只讨论鉴权层面的结论与实测证据。

## 一、密码存储：从编码到专用密码哈希

### 1.1 编码、摘要、加密、签名与证书的分工

安全代码里最容易混淆的是"把字节变成可传输文本""生成指纹""可逆保护""证明来源"四类操作，它们解决的问题不同，不能互相替代。

| 类别 | 代表 | 解决的问题 | 可逆性 |
| --- | --- | --- | --- |
| 字符集与字符编码 | Unicode、UTF-8、GBK、ASCII | 字符与字节如何对应 | 编码/解码互逆 |
| 二进制到文本编码 | Base64、Base64URL | 用可打印字符表示字节 | 可解码，不是加密 |
| URL 百分号编码 | `%E4%BD%A0...` | 在 URL 中安全表示特殊字节 | 可解码 |
| 序列化格式 | JSON、Protobuf | 结构化数据如何传输与保存 | 可解析 |
| 通用摘要哈希 | SHA-256、SHA-512、MD5 | 生成数据"指纹"、完整性校验 | 不可直接逆向，但快 |
| HMAC | HMAC-SHA256 | 验证数据未被篡改、对方持有共享密钥 | 不可逆向，需密钥 |
| 对称加密 | AES | 持钥方可还原原文的数据保护 | 持密钥可解密 |
| 非对称密码体系 | RSA、ECC | 加密、签名、密钥协商 | 公私钥配对使用 |
| 数字签名 | 私钥签名、公钥验证 | 验证来源与完整性 | 不可由签名还原原文 |
| 专用密码哈希/KDF | bcrypt、Argon2id、PBKDF2、scrypt | 提高离线猜测密码的成本 | 单向验证 |
| 密钥交换 | Diffie-Hellman、ECDH | 通过公开网络协商共享秘密 | 不直接发送最终秘密 |
| 数字证书 | X.509 | 证明"这个公钥属于谁" | 包含公钥、主体、有效期、颁发机构与 CA 签名 |

几个必须分清的结论：

- `Base64.getEncoder().encodeToString("hello".getBytes(StandardCharsets.UTF_8))` 得到 `aGVsbG8=`，任何人都能解码恢复原文；JWT 的 Header 与 Payload 只做 Base64URL 编码，不是加密。
- SHA-256 把任意长度输入映射为固定长度摘要，原文轻微变化通常导致摘要明显变化，适合文件完整性校验；MD5、SHA-1 已不适合安全相关用途。Java 侧使用 `MessageDigest.getInstance("SHA-256")`。
- HMAC 是"数据 + 密钥"的摘要，常用于 API 签名、Webhook 与支付回调；它回答"是否被篡改、对方是否持有密钥"，不回答"内容是否保密"。
- 非对称体系里公钥可公开、私钥必须自存；加密解决"别人能不能看"，签名解决"是不是你发的、有没有被改"。Bouncy Castle 是 Java 第三方密码学库/Provider，不是某种算法。
- 证书用于 HTTPS/TLS 中证明公钥归属；它与 JWT 的签名密钥是两回事：证书保护传输通道，签名密钥保护令牌来源。
- 涉及编码转换时显式指定 Charset；现代 JDK 默认字符集通常为 UTF-8（JDK 18 起 JEP 400），兼容旧程序与外部协议不应依赖默认值。MySQL 保存完整 Unicode 通常使用 `utf8mb4`。

### 1.2 密码哈希的正确调用：encode 与 matches

密码哈希不是加密：不存在用密钥恢复原始密码的"解密 API"。注册或改密时存储 `encoder.encode(rawPassword)` 的结果；登录时先按用户名查出已存哈希，再调用 `encoder.matches(input, storedHash)`。

```java
BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

// 注册或改密：入库的是哈希，不是原始密码
String storedHash = encoder.encode("123456");

// 登录：输入密码 + 已存哈希，返回布尔结果
boolean ok = encoder.matches("123456", storedHash);
```

BCrypt 的哈希串本身包含验证所需的随机盐与成本参数，`matches` 按这些参数重新计算并比较。每次 `encode()` 通常生成新盐，因此"重新编码一次再与库中字符串比较"无法完成验证——这正是原文实测反复确认的结论。

直接使用 `SHA-256(password)` 存密码不合适：SHA-256 作为摘要算法仍有广泛用途，但它是快速哈希，数据库泄露后攻击者可以高速离线猜测。即使对 MD5 简单加盐，也没有改变计算速度过快的本质。推荐方向是 `Argon2id`、`bcrypt`、`scrypt`、适当配置的 `PBKDF2`，并结合随机盐。

Java 对象的 `hashCode()` 也叫"哈希"，但它是散列表用的整数映射，不是密码学哈希，更不能用于密码存储。

Spring Security 的依赖与配置形态：

```xml
<dependency>
    <groupId>org.springframework.security</groupId>
    <artifactId>spring-security-crypto</artifactId>
</dependency>
```

```java
@Configuration
public class PasswordConfiguration {
    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
```

`@Bean` 让 Spring 管理唯一的 `PasswordEncoder` 对象，Service 通过构造器注入。是否自动得到 BCrypt 取决于是否存在可注入的 `PasswordEncoder` Bean 及其实际配置；接口 `PasswordEncoder` 与实现类 `BCryptPasswordEncoder` 不是同一个概念。Boot 管理依赖版本时通常省略 version，普通 Maven 项目需自行指定兼容版本。

### 1.3 课程实战与个人实战的密码方案差异

同一个点餐项目里存在三套不同的判断，必须按数据来源区分：

| 场景 | 存储格式 | 验证方式 | 适用边界 |
| --- | --- | --- | --- |
| 课程 Day 1 初始工程 | 明文密码 | `password.equals(employee.getPassword())` | 仅课程初始数据 |
| 课程 Day 1 完善与 Day 12 完整版 | `DigestUtils.md5DigestAsHex(password.getBytes())` | 输入先 MD5 再字符串比较 | 复现课程教学数据 |
| 个人实战 | BCrypt 哈希 `$2a$10$...` | `passwordEncoder.matches(raw, stored)` | 新账号与改密 |

复现课程数据时，库里摘要的格式决定现有账号如何验证：MD5 格式的数据必须用 MD5 路径验证；切换到 BCrypt 后，需要对既有账号做迁移或重置。新增账号不应把 MD5 当成密码存储方案。

课程新增员工的默认密码来自 `PasswordConstant.DEFAULT_PASSWORD`（`123456`），经 MD5 后入库；课程登录 Controller 直接把整个 `EmployeeLoginDTO` 写入日志。这两处都属于教学实现，不是生产实践；个人实战改用 BCrypt 并去掉凭证日志。

### 1.4 数据库表、SQL 注入与密码字段

采用 BCrypt 时的最小表结构：

```sql
CREATE TABLE admin (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL
);
```

注册保存 `password_hash`；登录先按 `username` 查询记录，再在 Java 代码中调用 `matches()`。不要在 SQL 中直接比较用户输入的明文密码。

有风险的拼接写法与修复：

```java
// 风险：拼接不可信输入可能改变 SQL 语义，某些情况下导致认证绕过或数据泄露
String sql = "SELECT * FROM admin WHERE username = '"
        + username + "' AND password = '" + password + "'";

// 修复：预编译参数绑定
String sql = "SELECT * FROM admin WHERE username = ?";
PreparedStatement ps = connection.prepareStatement(sql);
ps.setString(1, username);
ResultSet rs = ps.executeQuery();
```

问题在于拼接不可信输入，不是 `SELECT` 本身不安全。采用 MyBatis-Plus 时，`new LambdaQueryWrapper<Employee>().eq(Employee::getUsername, loginDTO.getUsername().trim())` 同样是参数绑定。

密码哈希保护数据库里的凭据，HTTPS 保护传输通道，二者不能互相替代。数据库泄露后，弱密码仍可能被离线猜出，因此还需要强密码策略、多因素认证、登录失败限流与数据库最小权限。

## 二、JWT：格式、签名与验签边界

### 2.1 JWS 三段结构与声明

JWT（JSON Web Token）是令牌格式；常见的三段式签名令牌实际是把它作为 JWS 使用：

```text
Base64URL(Header).Base64URL(Payload).Base64URL(Signature)
```

Header 示例 `{"alg":"HS256","typ":"JWT"}`；Payload 示例 `{"sub":"10001","iss":"demo-api","iat":1792000000,"exp":1792007200}`。Signature 对前两部分的编码内容按指定算法做完整性保护。

| Claim | 含义 |
| --- | --- |
| `sub` | 令牌主体，常为用户/员工 ID |
| `iss` | 签发方 |
| `aud` | 预期接收方 |
| `iat` | 签发时间 |
| `nbf` | 开始生效时间 |
| `exp` | 过期时间 |
| `jti` | 令牌唯一 ID |

JWT 标准中的 `exp`、`iat`、`nbf` 是 NumericDate，以 Unix 秒级时间戳表示；某些解析库会转换成 Java `Date`，不能把它理解为 JSON 中一定存字符串日期。

签名 JWS 的 Payload 只是编码，通常可直接解码查看。密码、数据库凭证、身份证号、银行卡号等敏感数据不能放进 Payload。JWT 也不等于 Bearer、更不等于 Spring Security：JWT 是令牌格式，Bearer 是"持有凭证即可尝试访问"的使用方式，Spring Security 是安全框架。

### 2.2 签名原理与算法边界

以 HS256 为例，签名计算可概括为：

```text
Signature = HMAC-SHA256(
    secret,
    Base64URL(Header) + "." + Base64URL(Payload)
)
```

验证者使用可信密钥重新计算签名；不持有密钥的人把 `"role":"user"` 改成 `"role":"admin"` 后，无法生成能通过验证的新签名。签名保证完整性与来源可验证，不负责隐藏 Payload。

验签必须遵守的边界：

1. 服务端限定接受的签名算法与密钥用途，不能信任客户端报出的 `alg`。RFC 8725 明确把算法混淆与弱算法列为 JWT 常见风险。
2. HS256 至少需要 32 字节（256 位）密钥材料；生产密钥通过环境变量提供，不写入 Git 仓库。
3. 项目当前使用 `.signWith(signingKey)`，JJWT 依据密钥长度自动选择合适的 HMAC 算法；测试令牌出现 `HS384` 属于正常现象，不是缺陷。需要在令牌中固定算法时，显式写 `.signWith(key, Jwts.SIG.HS256)`。
4. 验签方使用 `verifyWith(key)` 建立解析器，而不是自行解码 Payload 后信任其中的字段。
5. 签名有效不等于令牌还能使用，更不等于用户有业务权限；见 2.3 节。

### 2.3 验签边界：解码不等于认证

服务端处理受保护请求时，完整判断链如下：

1. 签名合法，且算法属于服务端允许集合。
2. `exp`、`nbf` 等有效期条件满足；缺少 `exp` 时按应用策略拒绝。
3. 按系统要求检查 `iss`、`aud`、`typ` 等声明；管理端令牌与普通用户令牌走各自既定的验证规则，不能让未验证的载荷决定采用哪套规则。
4. 令牌可能已被撤销，账号可能被停用，权限可能已变化。
5. 对具体资源仍要单独做授权判断。

状态语义：

| 情况 | 接口处理 |
| --- | --- |
| 没有凭证、签名不匹配、凭证已过期 | 拒绝认证，通常返回 401 |
| 凭证有效，但用户无权修改目标数据 | 拒绝授权，通常返回 403 |
| 凭证和业务权限都满足 | 继续执行业务操作 |

请求头约定必须由前后端对齐：点餐项目读取自定义头 `token`（`jwtProperties.getAdminTokenName()` 的值为 `token`），其他接口可能约定 `Authorization: Bearer <token>`。调试时同时核对客户端发送的名字与服务端读取的名字；`Bearer ` 是认证方案前缀，不能把整个 Header 值直接交给解析器。401 响应中可加入 `WWW-Authenticate: Bearer` 以符合 HTTP 认证挑战机制。

JWT 里的角色或账号状态只反映签发时写入的内容。账号停用后需要立即阻断访问时，必须额外查询当前状态、设计撤销机制或采用短有效期；仅靠"令牌未过期"不能证明当前账号可用。

### 2.4 两种 JJWT 实现与个人实战配置

个人实战使用 JJWT 0.13.0 的配置属性与工具类：

```yaml
sky:
  jwt:
    secret-key: ${JWT_SECRET_KEY:本地开发用的至少32字节密钥}
    ttl: ${JWT_TTL:2h}
```

```java
@Data
@Component
@ConfigurationProperties(prefix = "sky.jwt")
public class JwtProperties {
    private String secretKey;
    private Duration ttl = Duration.ofHours(2);
}
```

```java
@Component
public class JwtUtil {
    private static final String ISSUER = "campus-dining";

    private final SecretKey signingKey;
    private final Duration ttl;
    private final JwtParser jwtParser;

    public JwtUtil(JwtProperties jwtProperties) {
        this.signingKey = Keys.hmacShaKeyFor(
                jwtProperties.getSecretKey().getBytes(StandardCharsets.UTF_8));
        this.ttl = jwtProperties.getTtl();
        this.jwtParser = Jwts.parser()
                .requireIssuer(ISSUER)
                .verifyWith(signingKey)
                .build();
    }

    public String createToken(Long userId, String role) {
        Instant now = Instant.now();
        return Jwts.builder()
                .issuer(ISSUER)
                .subject(userId.toString())
                .claim("role", role)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(ttl)))
                .signWith(signingKey)
                .compact();
    }

    public Claims parseToken(String token) {
        return jwtParser.parseSignedClaims(token).getPayload();
    }
}
```

签发令牌的字段：`iss` 为 `campus-dining`，`sub` 为当前登录账号 ID，`role` 为身份角色（如 `admin`），`iat` 为签发时间，`exp` 为过期时间。Payload 有签名但没有加密，不能放密码或数据库凭证。正式部署通过 `JWT_SECRET_KEY` 环境变量提供随机密钥，本地默认值只用于开发。

校订版的 0.12.x 风格实现采用 Base64 密钥并固定算法，各 JJWT 模块版本必须一致：

```java
@Component
public class JwtUtil {
    private final SecretKey key;

    public JwtUtil(@Value("${jwt.secret-base64}") String base64Secret) {
        byte[] bytes = Decoders.BASE64.decode(base64Secret);
        this.key = Keys.hmacShaKeyFor(bytes);
    }

    public String generateToken(Long userId) {
        Date now = new Date();
        Date expire = new Date(now.getTime() + 2 * 60 * 60 * 1000L);
        return Jwts.builder()
                .issuer("demo-api")
                .subject(userId.toString())
                .issuedAt(now)
                .expiration(expire)
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    public Long verifyAndGetUserId(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(key)
                .requireIssuer("demo-api")
                .build()
                .parseSignedClaims(token)
                .getPayload();
        return Long.valueOf(claims.getSubject());
    }
}
```

环境变量 `JWT_SECRET_BASE64` 保存强随机密钥的 Base64 编码；`verifyWith` + `parseSignedClaims` 完成验签并解析，`requireIssuer` 要求预期签发方，`exp`/`nbf` 等时间声明由库验证。若业务还要求 `aud`、`role`、令牌类型或版本，必须显式核验，不能只靠"能解析成功"。

课程登录代码用 Map 组装 claims：

```java
Map<String, Object> claims = new HashMap<>();
claims.put(JwtClaimsConstant.EMP_ID, employee.getId());
String token = JwtUtil.createJWT(
        jwtProperties.getAdminSecretKey(),
        jwtProperties.getAdminTtl(),
        claims);
```

每次生成令牌都创建新的 `HashMap`：登录数据不同、避免请求间共享与并发覆盖，小 Map 的创建成本很低；不要把登录 claims 做成全局共享变量。

### 2.5 密钥、证书与配置隔离

配置层面的可核实结论：

- 签名密钥与生产凭证通过环境变量注入，本地默认值仅用于开发；不要把生产密钥写入仓库或提交到 Git。
- 地图、小程序、支付等第三方能力只在对应业务分支加载隔离配置，保持第三方凭证、证书与回调地址分离。启动完整服务时，即使不主动发请求，课程 `SkyApplication` 启用的调度任务也可能运行，不能让它指向生产订单库。
- 数字证书证明公钥归属，通常包含域名或主体信息、公钥、有效期、颁发机构与 CA 的数字签名；HTTPS/TLS 大量使用证书机制。它与 HMAC 签名密钥的加载和使用路径不同，不能用"配了 HTTPS"代替令牌验签。
- Linux/Windows 本地测试优先使用 `127.0.0.1`：部分 Windows 环境会把 `localhost` 优先解析为 IPv6 的 `::1`，而 Spring Boot 可能只绑定 `127.0.0.1`。

### 2.6 Session 与 JWT 的取舍

| 方案 | 客户端通常携带 | 服务端通常要做什么 | 突出代价 |
| --- | --- | --- | --- |
| Session | Session ID（常存于 Cookie） | 找到对应的服务端会话状态 | 多台 Tomcat 默认不共享 session 空间 |
| 自包含 JWT | Token（常放在 Authorization 头或项目自定义头） | 验签并检查声明，可不依赖集中式会话查询 | 登出、撤销、泄露后的风险处置更复杂 |

JWT 可以减少对集中式会话数据的依赖，但不自动拥有"可撤销、可强制退出、完全无状态"等特性。HTTP 无状态不等于应用不能采用 Session；JWT 是一种认证方案，不是 HTTP 强制规则。签名验证可在本地完成，撤销列表、停用用户与权限变化通常需要 Redis/DB 配合。

### 2.7 撤销、登出、改密与续期

无状态 JWT 一旦签发且未过期，通常无法只靠前端删除令牌让所有副本失效。可选策略包括短有效期、刷新令牌、撤销名单、每次请求查询账号状态，或在改密/禁用时提升令牌版本号并验签时核对。课程 `logout()` 只返回成功，未展示服务端撤销；若要求退出或禁用后立即失效，必须明确策略并验证旧令牌之后的访问结果。

黑马点评采用双层拦截器做 30 分钟 token 续期：用户携带 token 访问时，即使该路径被第二层拦截器放行，第一层拦截器仍会查 Redis、刷新有效期。这是"续期"机制，不是撤销机制；若需要撤销，仍要在 Redis 中删除对应 token 或在验证路径检查状态。

令牌的传输与保存需要独立考虑。Bearer Token 一旦泄露，攻击者可直接冒用，因此传输环节依赖 HTTPS；客户端把 Token 保存在何处涉及 XSS、CSRF 与凭证泄漏防护，JWT 本身不提供这些保证。JWT 不能自动解决令牌撤销、登出、续期与细粒度权限控制，这些都需要单独设计。调试或排障时，如果日志必须出现令牌，应只保留可定位的前缀或哈希标识，并记录错误类别而不是完整令牌值。

## 三、认证、授权与资源归属

### 3.1 登录、验凭证与授权是三段判断

同一个项目中三次判断的目的不同：

1. 登录时证明"我是谁"：按用户名查记录，校验密码哈希，检查账号状态。
2. 访问受保护接口时检查凭证"是否仍可信"：验签、检查有效期与声明、必要时查询当前账号状态。
3. 进入业务操作前确认"我能否操作这个资源"：角色授权、资源归属、操作类型判断。

管理员能登录并取得 JWT，只能证明第一段与签发流程已经跑通。隐藏前端按钮不能代替后端权限检查；JWT 有效也不能代替资源归属校验。

### 3.2 拒绝语义与响应写法

`HandlerInterceptor.preHandle` 返回 `false` 只中断处理链，不会自动设置 401。拒绝路径要明确写状态码、内容类型与响应体：

```java
private boolean reject(HttpServletResponse response,
                       int status,
                       String message) throws IOException {
    response.setStatus(status);
    response.setContentType("application/json;charset=UTF-8");
    objectMapper.writeValue(response.getWriter(), Result.error(message));
    return false;
}
```

`reject()` 返回 `false` 与 `preHandle()` 的返回约定配合，阻止进入 Controller。更贴近 HTTP 认证挑战的写法是设置 `WWW-Authenticate: Bearer` 并调用 `sendError(401, ...)`。`Result.error(message)` 的 JSON 结构由项目自定义类决定，不能凭方法名认定字段一定是 `code`/`msg`。

状态字段检查采用 `Integer.valueOf(1).equals(employee.getStatus())`，在 `getStatus()` 返回 `null` 时也不会空指针；`1` 是否表示启用取决于项目自己的状态定义。每次请求都查数据库带来开销，但能更及时地反映账号停用；实际项目需综合缓存、一致性与撤销策略评估。

### 3.3 两类越权与令牌互用隔离

最重要的两类越权：普通运营调用管理员专属接口；用户 A 查询或修改用户 B 的订单。验收方式：

- 分别记录管理端令牌与普通用户令牌的签发者、受众、用途、允许算法、有效期和密钥来源。服务端先根据入口选择既定验证规则，再处理令牌。
- 测试用例包括正常管理端令牌、普通用户令牌访问管理端、相同签名但受众不同、令牌过期、令牌缺失；记录预期 HTTP 状态与实际是否到达业务入口。
- 准备用户 A、B 各一条订单：A 查询自己的订单成功，使用同一合法令牌查询 B 的订单应被拒绝或按产品约定返回不可见。服务端用已验证的用户 ID 与订单归属一起筛选；只按请求里的订单 ID 查找，令牌有效也可能读到别人的数据。测试同时检查接口响应、数据库记录与审计日志。
- 日志只写请求标识与错误类别，避免输出完整令牌。

课程 Service 中订单详情与取消按 ID 查订单，再来一单按订单 ID 查明细后写入当前用户购物车，这几段没有看到归属校验。用户 JWT 只建立身份，用户端查询与写操作还要用认证后的用户 ID 约束资源。

### 3.4 地址归属、默认地址事务与批量覆盖风险

课程地址列表用当前用户 ID 过滤，但详情、普通修改和删除的 Mapper 仅用地址 ID 定位，Service 未展示所有者检查；设置默认地址时，第一步按当前用户清除默认项，第二步按地址 ID 写入默认项。如果 ID 指向他人地址，两步可分别修改不同用户。事务保证多步一起提交或回滚，不验证两步指向同一所有者。

用户端资源操作可在 SQL 中同时使用 `WHERE id = ? AND user_id = ?`。设置默认项要在事务中完成同用户清除与设定；若设定影响 0 行，应回滚清除。并发时还需要按用户串行化，或使用"每个用户只允许一条默认地址指针"的约束，才能始终保证最多一个默认地址。

```sql
UPDATE address_book SET is_default = 0
WHERE user_id = ? AND is_default = 1;

UPDATE address_book SET is_default = 1
WHERE id = ? AND user_id = ?;
```

参数顺序按当前登录用户与目标地址填写；两条更新之间不能提交。若接口直接通过影响行数判定是否存在，先核对驱动对"匹配行"和"实际变化行"的语义。不要用用户提交的 `user_id` 覆盖服务端认定的身份。验收覆盖他人地址、不存在地址、已默认的地址和两次并发设置。

同类问题出现在下单：课程方法按请求中的地址 ID 查详情，只判地址是否存在，再将收件信息复制进订单。正确做法是先在当前用户范围内查地址，再取信息落库，避免把他人地址写进新订单。

### 3.5 实测：员工分页与登录日志的敏感字段

员工分页查询是 `select *`，结果映射为 `Employee`，Service 将实体直接放入 `PageResult`。详情方法里的 `employee.setPassword("****")` 只影响详情这一路径，没有作用于分页。员工实体有 Lombok 生成的密码访问器。

使用原 `Employee`、课程 `JacksonObjectMapper` 与假哈希做序列化，JSON 中确实包含 `password`。补齐临时 H2 的 `create_time` 后，使用课程主类和只存在于该数据库的假账号登录，持测试令牌调用员工分页，接口返回 HTTP 200 与业务成功，记录里确实包含预置的假密码摘要。这验证了课程默认分页路径的实际输出。修复要同时约束查询投影与响应契约，并在接口测试中断言 `password` 字段不存在。

登录控制器把整个 `EmployeeLoginDTO` 传给日志：用原 DTO 与 Lombok 生成方法核对，`toString()` 包含假密码输入。应记录请求标识、结果类别与必要的账号标识，不记录整个登录 DTO；测试日志时只使用虚构输入并断言没有凭证。

### 3.6 账号状态与令牌时效的协同

JWT 即使仍在有效期，也不能证明员工数据库记录现在仍存在或处于启用状态。可在拦截器中查库确认：记录不存在返回 401，状态不等于启用返回 401。替代方案是接受短暂的时间窗，依赖短 TTL 或撤销机制；两种选择要在验收中写清预期。停用账号后是否立即拒绝，需要由应用选择查询当前状态、撤销或令牌有效期策略，不能把结论写成"JWT 自动处理"。

## 四、请求上下文：ThreadLocal 与 JWT 拦截器

### 4.1 BaseContext 的结构与线程隔离

```java
public final class BaseContext {
    private static final ThreadLocal<Long> CURRENT_ID = new ThreadLocal<>();

    private BaseContext() {}

    public static void setCurrentId(long id) { CURRENT_ID.set(id); }
    public static Long getCurrentId() { return CURRENT_ID.get(); }
    public static void removeCurrentId() { CURRENT_ID.remove(); }
}
```

`private static final` 的含义：字段仅在类内可直接访问；属于类而不是某个实例；字段引用初始化后不能重新赋值。共享的是 `ThreadLocal` 对象引用，每个工作线程关联各自的值。`CURRENT_ID.set(100L)` 修改当前线程的值，`CURRENT_ID.remove()` 移除当前线程的绑定，但 `CURRENT_ID = new ThreadLocal<>()` 因 `final` 不允许。

Lombok 的 `@Data` 会完全跳过 `static` 字段，不会为 `CURRENT_ID` 生成 `getCURRENT_ID()`；即使生成，暴露 `ThreadLocal` 对象本身也不是想要的接口。工具类通过 `set/get/remove` 公开"当前身份"的语义，不公开底层容器。

```java
private static Long currentId;
```

不等价于 `ThreadLocal<Long>`：多个线程读写同一个 `static Long` 字段会相互覆盖；方法内的局部变量本就有各自执行上下文，不能说"所有普通变量都在线程间共享"。C++ 的 `thread_local long long currentId = 0;` 可帮助理解"每线程各自拥有值"，但不是严格等价：Java 的 `ThreadLocal<Long>` 是对象/API 机制，未设置时典型实现返回 `null`，而 C++ 示例初始值是 `0`。

`get()` 不会按时间自动变化，它读取"当前执行线程"此时与 `ThreadLocal` 关联的值：

```java
ID.set(1L); ID.get();     // 1L
ID.set(2L); ID.get();     // 2L
ID.remove(); ID.get();    // null（new ThreadLocal<>() 的情形）
```

若通过 `ThreadLocal.withInitial(...)` 提供默认值，清理后再次 `get()` 会重新初始化为非 `null`，因此"任何 `ThreadLocal` 未设置时一定为 `null`"并不严谨。

### 4.2 JWT 拦截器中的认证执行顺序

鉴权拦截器与 MVC 基础回调的区别已在 15 号文件说明；此处只列鉴权语义的执行顺序。一个可核对的实现骨架：

```java
@Override
public boolean preHandle(HttpServletRequest request,
                         HttpServletResponse response,
                         Object handler) throws IOException {
    BaseContext.removeCurrentId(); // 防御性清理，不能替代完成回调

    if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
        return true; // 该拦截器放行，不等于 CORS 已配置正确
    }
    if (!(handler instanceof HandlerMethod)) {
        return true;
    }

    String token = request.getHeader("token");
    if (token == null || token.isBlank()) {
        return reject(response, 401, "请先登录");
    }

    Long employeeId;
    String role;
    try {
        Claims claims = jwtUtil.parseToken(token);
        if (claims.getExpiration() == null) {
            return reject(response, 401, "登录凭证无效");
        }
        employeeId = Long.valueOf(claims.getSubject());
        role = claims.get("role", String.class);
        if (employeeId <= 0 || role == null) {
            return reject(response, 401, "登录凭证无效");
        }
        if (!"admin".equals(role) && !"user".equals(role)) {
            return reject(response, 401, "登录凭证无效");
        }
    } catch (JwtException | IllegalArgumentException ex) {
        return reject(response, 401, "登录凭证无效或已过期");
    }

    if (!"admin".equals(role)) {
        return reject(response, 403, "无权访问运营接口");
    }

    Employee employee = employeeMapper.selectById(employeeId);
    if (employee == null) {
        return reject(response, 401, "登录账号不存在，请重新登录");
    }
    if (!Integer.valueOf(1).equals(employee.getStatus())) {
        return reject(response, 401, "账号已停用");
    }

    BaseContext.setCurrentId(employeeId); // 全部校验通过后写入
    return true;
}
```

各步骤的限定条件：

- `isBlank()` 是 Java 11+ 的字符串方法，判断空串或仅空白字符。
- `getSubject()` 读取标准 `sub`，`Long.valueOf` 对非法数值抛异常并进入 `catch`；`get("role", String.class)` 读取应用自定义 claim。
- `getExpiration()` 读取标准 `exp`；调用方显式拒绝缺少 `exp`，但是否验证签名、过期和签发者取决于 `parseToken()` 的实现，不能凭方法名或注释下结论。
- `employeeId <= 0` 会把 `Long` 自动拆箱比较；按 `Long.valueOf(...)` 的行为，正常路径不会返回 `null` ID。
- `"admin".equals(role)` 把常量放在左边，`role == null` 时不会空指针。
- 若 `parseToken()` 返回 `null`，`claims.getExpiration()` 会抛 `NullPointerException`，上面的 `catch` 未覆盖；解析器应约定成功返回非空 Claims、失败抛出可识别异常。数据库查询失败、响应序列化失败也不应被 `catch (JwtException | IllegalArgumentException)` 伪装成无效令牌。
- 先接受 `admin`/`user` 两类合法值，再禁止非 `admin` 访问管理端，分别对应"类型白名单检查"和"当前接口授权检查"；在单一管理端拦截器中可以简化，但两层语义要清楚。
- 不要在入口把整个 token 写日志。课程拦截器中的 `log.info("jwt校验:{}", token)` 应去掉。

### 4.3 清理时机与异步边界

`HandlerInterceptor` 文档明确规定：只有当前拦截器的 `preHandle()` 成功完成并返回 `true`，才会调用该拦截器的 `afterCompletion()`。因此：

- 拒绝请求（`reject()` 返回 `false`）：不会执行本拦截器的 `afterCompletion()`；由于身份是在全部校验通过后才写入，拒绝路径没有留下新 ID。若在入口做了防御性清理，也不依赖完成回调。
- 正常放行、同步业务完成：`afterCompletion()` 调用 `BaseContext.removeCurrentId()` 清理。
- 若新增"写入 ID 后又直接返回 `false` 或抛异常"的分支，必须自行清理；不能笼统地说"请求结束一定会 remove"。
- 异步处理中，Servlet 工作线程可能在 `afterCompletion()` 前退出本轮处理；`AsyncHandlerInterceptor.afterConcurrentHandlingStarted()` 是清理原线程 ThreadLocal 的适用回调。其他线程若需要身份，应显式传递并在目标线程生命周期结束时清理。

普通 `ThreadLocal` 与线程绑定，不等于与请求绑定。`@Async`、线程池任务、异步 Servlet 分发都不会自动传播上下文，不能通过单线程顺序测试证明跨线程上下文正确。

### 4.4 单线程池实测与 set(null)/remove 的差异

用一个单线程执行器先提交任务写入 ThreadLocal，再提交另一个任务读取：第二个任务确实读到了上一个值；在工作线程调用 `remove()` 后，下次读取才没有旧值。提交任务的主线程先设的值并未自动出现在工作线程，工作线程的 `remove()` 也没有清除主线程值。这里验证的是普通 ThreadLocal，不能据此推断所有上下文传播框架的行为。

```java
// ThreadLocal.withInitial(...) 情形
ID.set(null);    // get() 返回 null，不执行初始化函数
ID.remove();     // 下一次 get() 重新初始化
```

请求边界应使用 `finally` 或框架可靠的完成回调清理。任务有嵌套上下文并需要恢复外层值时，要显式保存与恢复，不能只用一个全局 `remove()` 假定没有嵌套。

### 4.5 课程代码里的鉴权缺口清单

从课程完整版代码可核对的缺口：

| 位置 | 原实现 | 需要补齐的行为 |
| --- | --- | --- |
| Day 12 员工服务 | 登录与新增用 MD5 | 新账号改 BCrypt；旧数据迁移或重置 |
| 管理端/用户端拦截器 | `log.info("jwt校验:{}", token)` 写完整令牌 | 只记请求标识与错误类别 |
| 两个拦截器 | 未见 `afterCompletion` | 请求结束清理 ThreadLocal |
| 订单详情/取消/再来一单 | 按 ID 查订单，无归属校验 | 用认证后的用户 ID 约束资源 |
| 地址详情/修改/删除 | 仅按地址 ID 定位 | SQL 同时带 `user_id` |
| 设置默认地址 | 两步更新只按当前用户清、按 ID 写 | 两步都带归属条件，0 行回滚，并发单默认约束 |
| 下单地址 | 只判断地址存在 | 在当前用户范围内查地址 |
| 退出接口 | 只返回成功 | 明确服务端撤销或短 TTL 策略 |
| 拦截器拒绝路径 | 仅 `setStatus(401)` | 写清响应体或走统一异常处理 |

## 五、黑马点评：session 到 Redis token 的改造

### 5.1 session 版短信验证码登录

流程：Controller 生成随机验证码存入 session → 登录时用 MyBatis-Plus 按手机号查询 → 不存在则创建用户 → 校验通过后把用户信息存入 session 并返回响应。

Session 是服务端（Tomcat）保存的会话状态；多台 Tomcat 无法共享 session 空间，这是集群下的核心缺陷。若要保留 session 方案，需要引入集中式会话存储或粘性会话；改造成 Redis token 时，服务端状态从容器内存转移到可共享的缓存层。隐藏敏感信息要在存入 session 或 Redis 之前完成：定义 DTO 限定传输字段。DTO 用于层间或前后端数据传递，可附带校验；不直接用数据库映射实体，是因为实体字段过多且可能包含密码等敏感信息。

分层架构仍按 `Controller → Service → Mapper → 持久层` 组织：Controller 接收请求，Service 实现登录/校验等业务规则，Mapper 操作数据库，持久层存放数据。把登录校验抽到拦截器是横切逻辑解耦，需要配置放行路径（登录、验证码等无需登录即可访问的接口）；拦截器把用户信息存入 ThreadLocal，Controller 从中读取，请求结束时清理。

### 5.2 随机 token 作为 Redis key

改造后的完整流程：校验手机号 → 校验验证码 → 按手机号查用户 → 不存在则创建并保存 → 生成随机 token → 用户信息转 Hash 存 Redis → 返回 token。

关键设计：

- 不用手机号直接作 Redis key，改用随机 `token` 作为登录令牌返回前端；前端后续请求携带该 token。手机号是可枚举的标识，随机 token 才是凭证。
- 用户对象以 Redis `Hash` 结构存储，便于按字段读写；token 设置有效期，课程取 30 分钟，与原 session 默认有效期一致。
- 存入缓存前用 DTO 限定字段，避免把数据库实体的密码等敏感信息带入 Redis。
- 密钥与缓存 key 的设计要分层：JWT 的签名密钥用于验证签名，Redis token 是服务端状态凭证，两者不能混用。

### 5.3 双层拦截器续期

双层拦截器解决 token 续期：

1. 拦截器 1 拦截所有请求，取 token 查 Redis、写入 ThreadLocal，并刷新 Redis 中 token 的有效期。
2. 拦截器 2 只检查 ThreadLocal 是否已有用户，决定是否放行。
3. 即使某些路径被拦截器 2 放行（或未被登录校验覆盖），只要请求携带 token，拦截器 1 仍会触发续期。

请求结束时必须清理 ThreadLocal，避免线程复用导致信息残留与泄露；清理边界与 4.3 节一致。续期只延长有效凭证的寿命，不提供撤销能力；删除 Redis token 或校验账号状态仍是独立机制。

### 5.4 ThreadLocal 实现原理的更正

正确表述：每个 `Thread` 实例持有一个 `ThreadLocalMap`；map 的 key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离的值。`ThreadLocal` 本身不是"维护 map 的线程"，它只是访问当前线程 map 的入口。key 为弱引用、value 为强引用，因此线程池场景下不 `remove()` 会造成内存泄漏与数据串用。

这一更正来自对原文自相矛盾表述的核查：同段前半句"每个 Thread 内部有 ThreadLocalMap，ThreadLocal 作为 key"正确，后半句"Thread 是 key"错误。

## 六、验收、边界与官方资料

### 6.1 端到端验收矩阵

| 输入 | 预期结果 | 同时检查 |
| --- | --- | --- |
| 登录请求未带 token | 允许到达登录逻辑，账号和密码仍须验证 | 登录路径未被拦截 |
| 受保护请求没有 token、令牌过期或载荷被篡改 | 返回 401，业务方法不执行 | 数据库未写入 |
| 管理端入口使用普通用户令牌 | 返回 401 或 403 | 未进入业务入口 |
| 相同签名但受众不匹配 | 按既定验证规则拒绝 | 未进入业务入口 |
| 令牌有效但用户越权访问他人订单 | 返回 403 或按产品约定不可见 | 响应、数据库与审计日志一致 |
| 令牌有效且具有目标操作权限 | 业务执行，并使用已验证的用户 ID | 归属条件生效 |
| 同一线程先认证、后拒绝 | 第二次请求上下文为空 | 拒绝路径自行清理 |
| 账号被禁用后持有旧令牌访问 | 按应用的撤销/状态策略拒绝 | 策略与实现一致 |

验证顺序按"读请求头 → 验签并检查声明 → 绑定身份 → 判断业务权限 → 清理上下文"逐项检查。注册拦截器时先核对路径与放行规则；登录接口通常要排除认证拦截，否则尚未登录就无法调用登录接口。非 `/admin/**` 路径未必被管理端拦截器覆盖，不能据此认为其他路径都已受保护。

上下文隔离的验收需要分层设计：对同步拦截器，用同一线程依次执行两个请求，第一条成功绑定 ID，第二条因缺凭证失败，结束后上下文应为空；还要覆盖业务方法抛异常、校验阶段抛异常与拦截器提前返回。异步处理的验收要明确哪个线程绑定上下文、哪个线程清理，不能通过单线程顺序测试证明跨线程上下文已经正确传递。资源授权测试要同时检查接口响应、数据库记录与审计日志，因为只返回 403 并不能证明没有发生写入。

课程个人实战与课程原版的差异可归纳为一组可核对的事实：个人实战在独立 H2 与测试凭证下已完成"无令牌分页 401 → 虚构账号登录 200 并签发令牌 → 补齐 `create_time` 后持令牌分页返回一行"的链路；这轮验证使用手工补齐的运行类路径，未验证 Boot 重打包产物。课程原版的 MD5 只用于匹配既有教学数据格式；把方案切换到 BCrypt 后，旧账号的验证路径必须一起迁移或重置，否则会出现"账号存在但密码永远不匹配"的现象。

### 6.2 生产安全边界

Servlet Filter 属于 Servlet 规范，位于 DispatcherServlet 前后，通常不直接知道具体 Handler；Spring MVC Interceptor 位于 Handler 执行链，可以读取 HandlerMethod；Spring AOP 作用于符合切点的 Java 方法调用。认证可以放在 Filter 或 Interceptor，但项目里应明确由哪一层负责，避免重复校验。

Spring 官方提醒：MVC Interceptor 可能与 Controller 映射匹配产生不一致，不适合作为完整安全层。生产认证优先考虑 Spring Security 的 `SecurityFilterChain`，或在 Servlet Filter 层实现统一认证保障。系统已启用 Spring Security 时，也不能因为注册了 MVC 拦截器就假设所有请求均安全受控。教学项目使用 MVC 拦截器可以学习请求拦截原理，但要认识其边界。

代码均围绕教学流程展开；JWT 工具类在部分示例中是占位接口，并未误称为框架内置实现。简化骨架中的 `JwtVerifier`、`InvalidTokenException` 等是说明职责的占位类型，不能单独复制即编译通过；真实项目须定义它们并使用经过维护的 JWT 库。不要把任何服务器内部错误伪装成 401，统一异常响应、CORS、密钥轮换、撤销、日志脱敏都需要单独设计。

### 6.3 官方参考资料

- [RFC 8725 — JSON Web Token Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725.html)
- [RFC 7519 — JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519)
- [Spring Framework — HandlerInterceptor Javadoc](https://docs.spring.io/spring-framework/docs/6.2.x/javadoc-api/org/springframework/web/servlet/HandlerInterceptor.html)
- [Spring Framework — MVC Interceptors](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config/interceptors.html)
- [Spring Security — Password Storage](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html)
- [Oracle — ThreadLocal API（Java 21）](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/ThreadLocal.html#remove())
- [Project Lombok — @Data](https://projectlombok.org/features/Data)
- [Project Lombok — @Getter/@Setter](https://projectlombok.org/features/GetterSetter)

## 修订记录

| 原表述 | 问题 | 修正 | 依据 |
| --- | --- | --- | --- |
| "JWT 只要解析出来就是合法" | 把 Base64URL 解码等同于认证 | 必须验签，并由服务端限定算法、密钥用途与 `exp`/`iss`/`aud` 等声明；解码不等于验证 | clean/23 核对结论；RFC 7519、RFC 8725 |
| `catch (Exception ex) { setStatus(401); }` 处理所有解析异常 | 把数据库、序列化等内部错误伪装成认证失败 | 只捕获 `JwtException`、`IllegalArgumentException` 等可识别异常；其他异常交统一处理 | clean/23 拦截器逐段解析与生产边界 |
| "`preHandle` 返回 `false` 就自动返回 401" | 返回值语义被误解 | `false` 只中断处理链，需自行设置 401 状态码与响应体，或走统一异常处理 | clean/23 核对结论；15 号文件同结论的鉴权侧应用 |
| "任何情况下 `afterCompletion` 都会执行" | 执行条件缺失 | 仅对本拦截器 `preHandle()` 成功返回 `true` 的请求回调；拒绝路径自行清理，异步用相应回调 | clean/23 拦截器回调边界；HandlerInterceptor Javadoc |
| "JwtUtil.parseToken() 一定校验签名、issuer 和过期时间" | 未提供的实现不能凭方法名断言 | 明确验签、有效期、签发方检查取决于 `parseToken()` 的实现，须打开代码核对 | clean/23 核对结论 |
| `log.info("jwt校验:{}", token)` 与 `log.info("员工登录：{}", employeeLoginDTO)` | 完整令牌与登录 DTO 进入日志，Lombok `toString()` 包含密码 | 只记录请求标识、结果类别与必要账号标识；用虚构输入断言日志无凭证 | clean/23「员工分页和登录日志的敏感字段」 |
| 员工详情 `employee.setPassword("****")`，分页直接返回 `select *` 的实体 | 脱敏只覆盖详情路径 | 分页改用查询投影或响应 DTO；实测 Jackson 序列化与端到端调用均出现 `password`，接口测试断言字段不存在 | clean/23 序列化实验与 H2 端到端复核 |
| 地址设置默认：按当前用户清 0、按地址 ID 写 1 | 两步可指向不同所有者，批量覆盖他人记录 | 两条 SQL 都加 `user_id` 条件，0 行回滚，并发时用每用户锁或唯一默认指针 | clean/23「地址簿的单条归属和默认地址事务」 |
| 订单详情/取消/再来一单只按订单 ID 查询；下单只判地址存在 | 令牌有效但可访问他人资源 | 用已验证的用户 ID 与订单/地址归属共同筛选 | clean/23「课程代码的身份与凭证缺口」 |
| "`@Data` 会为 `CURRENT_ID` 生成 `getCURRENT_ID()`" | Lombok 跳过 static 字段 | `@Data` 完全跳过 `static`，工具类显式提供 `set/get/remove` | clean/23 核对结论；Lombok `@Data` 文档 |
| "Thread 是 ThreadLocalMap 的 key" | 与同段前半句自相矛盾 | 每个 `Thread` 持有 `ThreadLocalMap`，key 是 `ThreadLocal` 对象（弱引用），value 是线程隔离值 | 增量「黑马点评项目」审校 |
| "`set(null)` 等同于 `remove()`" | 未考虑 `withInitial` | `set(null)` 后 `get()` 返回 null 且不初始化；`remove()` 后下次 `get()` 重新初始化 | clean/23 实测 |
| "JWT 中 `exp` 以日期字符串表示" | 类型描述错误 | `exp` 是 NumericDate（秒级数值），部分库会转换成 Java `Date` | clean/23 核对结论；RFC 7519 |
| "管理端令牌和用户端令牌可以互用" | 缺少入口侧的验证规则选择 | 按入口选用既定验证规则，令牌自报的载荷不能决定验证方式；测试受众不匹配场景 | clean/23「验令牌、授权与清理」审校 |
| 课程拦截器放行全部 `OPTIONS` 与非 `HandlerMethod` 请求 | 放行范围被扩大理解 | 这只是该拦截器的放行，不等于 CORS 已正确配置或全站路由已受保护 | clean/23 拦截器逐段解析 |
| "BCrypt 登录时重新 `encode()` 后比较字符串" | 随机盐导致结果不同 | 使用 `matches(input, storedHash)`，哈希串自带盐与成本参数 | clean/23、clean/24 登录实现与实测 |
