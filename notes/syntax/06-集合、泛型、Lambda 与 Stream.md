---
title: 集合、泛型、Lambda 与 Stream
domain: syntax
tags: [java, collections, generics, lambda, stream]
priority: high
---

# 集合、泛型、Lambda 与 Stream

> 覆盖范围：Java 集合体系与各实现的结构与复杂度边界、HashMap 树化与哈希契约、迭代器 fail-fast 检测、泛型类型系统与类型擦除、Lambda 与函数式接口、Stream 惰性求值与副作用约束、并发 Map 的复合操作边界。

## 一、集合框架体系

### 1.1 Collection 与 Map 两条分支

集合框架以 `Iterable` 为遍历能力的顶层接口，`Collection` 继承它并代表"一组单个元素"的抽象，`List`、`Set`、`Queue` 是其三个主要子接口。`Map` 存储键值对，不属于 `Collection`，是另一条独立分支。

```text
        Iterable
            ↑
        Collection
    ┌───────┼───────┐
    ↓       ↓       ↓
   List    Set    Queue
```

| 接口 | 特点 | 常用实现 |
|------|------|----------|
| `List` | 有序、可重复、有下标 | `ArrayList`、`LinkedList` |
| `Set` | 不可重复、无下标 | `HashSet`、`LinkedHashSet`、`TreeSet`、`EnumSet` |
| `Queue` | 先进先出 | `ArrayDeque`、`PriorityQueue` |
| `Deque` | 双端队列，可当栈用 | `ArrayDeque`、`LinkedList` |
| `Map` | key → value，key 不重复 | `HashMap`、`LinkedHashMap`、`TreeMap`、`EnumMap`、`ConcurrentHashMap` |

`Collection<E>` 声明为 `public interface Collection<E> extends Iterable<E>`：可以声明 `Collection<Integer> c = new ArrayList<>();`，不能 `new Collection<>()`。`Collection` 只规定"有这些能力"，不规定具体实现复杂度——`contains` 在 `ArrayList` 是 `O(n)`、在 `HashSet` 平均 `O(1)`、在 `TreeSet` 是 `O(log n)`。

`Map` 通过三个视图方法暴露到 `Collection` 体系：`Set<K> keySet()`、`Collection<V> values()`、`Set<Map.Entry<K, V>> entrySet()`。`values()` 返回 `Collection<V>` 而非 `Set`，因为 value 可以重复。

### 1.2 Collection 接口常用方法

| 方法 | 语义 |
|------|------|
| `add(e)` / `remove(o)` | 增删元素，返回 `boolean` 表示集合是否发生变化 |
| `contains(o)` / `containsAll(c)` | 判断包含关系，复杂度取决于实现 |
| `size()` / `isEmpty()` / `clear()` | 大小与清空 |
| `iterator()` | 因继承 `Iterable` 而获得 |
| `addAll(c)` / `removeAll(c)` / `retainAll(c)` | 并集、差集（`a = a - b`）、交集（`a = a ∩ b`） |
| `removeIf(Predicate)` | 删除满足条件的元素，如 `list.removeIf(x -> x % 2 == 0)` |
| `toArray()` / `toArray(T[])` / `toArray(IntFunction<T[]>)` | `Object[]`、类型化数组、`String[]::new` 形式（Java 11+） |
| `stream()` / `parallelStream()` | 创建流 |

`toArray` 三种写法中，`collection.toArray()` 返回 `Object[]`；`collection.toArray(new String[0])` 全版本可用；`collection.toArray(String[]::new)` 依赖 `Collection.toArray(IntFunction<T[]>)`，该方法自 Java 11 起提供。

### 1.3 Collection 与 Collections

`Collection` 是集合接口，`Collections` 是操作集合的工具类（含静态方法）：

```java
Collections.sort(list);
Collections.reverse(list);
Collections.shuffle(list);
Collections.max(list);
Collections.min(list);
Collections.unmodifiableList(list);
```

两者名称只差一个 `s`，但一个是接口、一个是 final 工具类，没有继承关系。

### 1.4 静态类型决定可调用的方法

声明为接口类型时，变量只能调用该接口定义的方法，即使右侧实际对象是功能更丰富的实现类：

```java
List<Integer> list = new ArrayList<>();
Set<Integer> set = new HashSet<>();
Queue<Integer> queue = new ArrayDeque<>();

Collection<Integer> c = new ArrayList<>();
// c.get(0);     // 非法：静态类型 Collection 没有 get(int)
Collection<Integer> d = new ArrayDeque<>();
// d.poll();     // 非法：静态类型 Collection 没有 poll()
Queue<Integer> q = new ArrayDeque<>();
q.poll();        // 合法：静态类型 Queue 声明了 poll()
```

左侧写接口、右侧写具体实现的声明方式使代码依赖抽象能力而非某一个类，需要 `get(int)` 就声明 `List`，需要 `poll()` 就声明 `Queue`。

### 1.5 与 C++ STL 对照总表

| 用途 | C++ | Java |
|------|-----|------|
| 哈希表 | `unordered_map<K,V>` | `HashMap<K,V>` |
| 有序表 | `map<K,V>` | `TreeMap<K,V>` |
| 计数 | `mp[key]++` | `map.put(k, map.getOrDefault(k, 0) + 1)` |
| 查询 key | `mp.count(key)` | `map.containsKey(key)` |
| 哈希集合 | `unordered_set<T>` | `HashSet<T>` |
| 有序集合 | `set<T>` | `TreeSet<T>` |
| 插入 / 查询 / 删除 | `insert` / `count` / `erase` | `add` / `contains` / `remove` |
| 队列 | `queue<int>`、`push/front/pop` | `Queue<Integer>`、`offer/peek/poll` |
| 双端队列 | `deque`、`push_front/pop_back` | `Deque`、`offerFirst/pollLast` |
| 优先队列 | `priority_queue<int>` 默认大根堆 | `PriorityQueue<>` 默认小根堆 |
| 栈 | `stack<int>`、`top()` | `Deque<Integer>`、`peek()` |
| 迭代器前进 | `*it` 取值、`++it` 前进分两步 | `it.next()` 取值并前进一步完成 |

Java 官方按主题组织的语言与集合学习入口见 [Java 官方学习资料](https://dev.java/learn/)。

## 二、List

### 2.1 ArrayList 的结构、扩容与复杂度

`ArrayList` 底层是动态数组，内部近似为 `Object[] elementData` 加 `int size`。`size` 是元素个数，不等于数组容量。

```text
0      1      2      3      4
[A]    [B]    [C]    null   null

size = 3
```

`add` 的简化逻辑是先判断是否越界，再写入并递增 `size`：

```java
public boolean add(E e) {
    if (size == elementData.length) {
        grow();
    }
    elementData[size] = e;
    size++;
    return true;
}
```

数组长度固定，容量不足时创建新数组、复制旧元素、把 `elementData` 指向新数组。OpenJDK 的扩容计算约为 1.5 倍：

```java
int newCapacity = oldCapacity + (oldCapacity >> 1);   // >> 1 即除以 2
```

| 操作 | 时间复杂度 |
|------|-----------|
| `get(index)` / `set(index)` | `O(1)` |
| 尾部 `add()` | 均摊 `O(1)` |
| 中间插入 / 删除 | `O(n)`，需搬移元素 |
| `contains(x)` / `indexOf(x)` | `O(n)` |

1.5 倍扩容、`size` 与容量的区分属于所讨论 JDK（OpenJDK）的实现细节，不是 `List` 接口契约；接口层没有容量与扩容概念，这些常量随版本可能变化。

### 2.2 LinkedList 的结构与定位成本

`LinkedList` 底层是双向链表：

```java
class Node<E> {
    E item;
    Node<E> next;
    Node<E> prev;
}
```

结构为 `[A] ⇄ [B] ⇄ [C]`，内部维护 `Node<E> first`、`Node<E> last` 与 `int size`。`get(index)` 不能随机访问，只能沿链表移动；双向链表按 `index < size / 2` 决定从头还是从尾开始查找，随机访问仍为 `O(n)`。

已拿到节点位置时，修改前后指针是 `O(1)`；但 `list.remove(100)` 仍需先定位第 100 个节点，整体通常为 `O(n)`。"LinkedList 插入删除一定是 `O(1)`"只适用于已定位节点的情形，不是按索引操作的整体复杂度。

### 2.3 ArrayList 与 LinkedList 对照

| 对比项 | ArrayList | LinkedList |
|---|---|---|
| 底层 | 动态数组 | 双向链表 |
| 随机访问 | `O(1)` | `O(n)` |
| 尾部添加 | 均摊 `O(1)` | `O(1)` |
| 中间插入 / 删除 | `O(n)`（搬元素） | 定位 `O(n)`，已定位才 `O(1)` |
| 内存占用 | 紧凑，缓存友好 | 节点开销大，缓存局部性差 |

绝大多数场景优先使用 `ArrayList`：随机访问密集、缓存局部性好、内存开销小；`LinkedList` 的价值主要在已持有节点引用的双端增删（如作为 `Deque` 使用）。

### 2.4 常用操作与 remove 重载陷阱

| 操作 | 写法 |
|------|------|
| 添加 | `add(x)` / `add(i, x)`（指定下标要搬元素） |
| 获取 / 修改 | `get(i)` / `set(i, x)` |
| 删除 | `remove(i)` 按下标 / `remove(obj)` 按元素 |
| 查询 | `contains(x)`、`indexOf(x)`，均为 `O(n)` |
| 大小 | `size()`、`isEmpty()`、`clear()` |

`List<Integer>` 上 `remove(1)` 匹配的是 `remove(int index)`，删除下标 1 对应的元素；删除 `Integer` 值 1 需显式装箱以匹配 `remove(Object)`：

```java
List<Integer> list = new ArrayList<>(List.of(10, 20, 30));
list.remove(1);                       // 删除下标 1 的 20
list.remove(Integer.valueOf(1));      // 删除值为 1 的元素（本例不存在）
```

遍历有增强 for、普通 for、`Iterator` 三种写法。

### 2.5 List.of、Arrays.asList 与可修改副本的边界

三者修改能力不同，不能统一归为"不可修改"：

| 构造方式 | 修改能力 | 与底层数组关系 | null |
|----------|----------|----------------|------|
| `List.of("A", "B")`（Java 9+） | 完全不可修改，`set/add/remove` 均抛异常 | 独立 | 不允许含 `null` |
| `Arrays.asList(array)` | 定长：支持 `set`，`add/remove` 抛 `UnsupportedOperationException` | 由原数组支撑，`set` 写回数组，数组改动也反映到列表 | 允许 |
| `new ArrayList<>(Arrays.asList(array))` | 独立且可增删 | 浅复制，可变元素对象仍共享 | 允许 |

```java
List<String> fixed = Arrays.asList("A", "B");
fixed.set(0, "X");        // 合法，且原数组对应位置也变为 "X"
// fixed.add("C");        // UnsupportedOperationException

List<String> immutable = List.of("A", "B");
// immutable.set(0, "X"); // UnsupportedOperationException
// List.of("A", null);    // NullPointerException

List<String> mutable = new ArrayList<>(List.of("A", "B", "C"));
mutable.add("D");         // 合法
```

[Arrays.asList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Arrays.html#asList(T...)) 明确其返回定长、由数组支撑的列表；[ArrayList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayList.html) 描述其可修改与扩容行为。以下为本机 OpenJDK 21 的验证代码，断言均通过：

```java
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class CollectionProbe {
    public static void main(String[] args) {
        String[] array = {"a", "b"};
        List<String> view = Arrays.asList(array);
        view.set(0, "new");
        if (!array[0].equals("new")) throw new AssertionError("array backing");
        try {
            view.add("c");
            throw new AssertionError("fixed size");
        } catch (UnsupportedOperationException expected) {
            // 定长列表拒绝增删。
        }

        List<String> items = new ArrayList<>(List.of("a", "b"));
        int visited = 0;
        for (String item : items) {
            visited++;
            if (item.equals("a")) items.remove(item);
        }
        // 验证本机 ArrayList 存在未抛异常却漏遍历的反例。
        if (visited != 1 || !items.equals(List.of("b"))) {
            throw new AssertionError("unexpected iterator observation");
        }
    }
}
```

第二段是刻意演示的错误写法；本机观察结果不构成所有 JDK 的接口保证，详见 6.3。

## 三、Map 与哈希契约

### 3.1 Map 基本 API

`Map<K, V>` 通过 key 查找 value，key 不可重复、value 可以重复；`List` 通过下标访问元素。

```java
Map<String, Integer> map = new HashMap<>();
map.put("Tom", 18);
```

| 方法 | 说明 |
|------|------|
| `put(k, v)` | key 不存在则新增；已存在则覆盖并**返回旧值**（首次返回 `null`） |
| `get(k)` | key 不存在返回 `null` |
| `getOrDefault(k, def)` | 计数器写法 `cnt.put(x, cnt.getOrDefault(x, 0) + 1)`，等价 C++ 的 `mp[x]++` |
| `containsKey(k)` | 平均 `O(1)`（哈希分布良好前提），判断 key 是否真的存在 |
| `containsValue(v)` | 需遍历，`O(n)` |
| `remove(k)` / `remove(k, v)` | 删除；后者仅在键值同时匹配时删除 |
| `size()` / `isEmpty()` / `clear()` | 大小与清空 |

```java
Map<String, Integer> map = new HashMap<>();
System.out.println(map.put("Tom", 18));   // null
System.out.println(map.put("Tom", 20));   // 18，返回被覆盖的旧值
```

### 3.2 遍历视图

```java
for (String k : map.keySet()) { }                       // Set<K>
for (Integer v : map.values()) { }                      // Collection<V>
for (Map.Entry<String, Integer> e : map.entrySet()) {   // Set<Map.Entry<K,V>>，推荐
    e.getKey();
    e.getValue();
}
```

`Map.Entry<K, V>` 表示一个键值对。`Map` 本身不是 `Collection`，没有 `map.iterator()`，但可以对 `keySet()` / `values()` / `entrySet()` 的视图取迭代器。

### 3.3 HashMap 底层结构、hash 扰动与下标

现代 Java 的 `HashMap` 概括为「数组 + 链表 + 红黑树」，核心数组是 `Node[] table`，每个位置称为一个桶（bucket）。

```text
table[0] → null
table[1] → Node → Node
table[4] → Node → Node → Node
```

`put` 的流程：

```text
key → hashCode() → HashMap 做 hash 扰动 → 算下标 → 定位桶
  → 桶为空：直接插入
  → 桶非空：处理冲突（链表 / 树）
```

下标核心为 `index = hash & (table.length - 1)`。表容量保持为 2 的幂，使位与运算可以代替取模，并在扩容时把元素拆到「原位置」或「原位置 + 旧容量」两个桶。

### 3.4 put 流程、扩容与实现常量

OpenJDK 的默认参数为初始容量 16、负载因子 0.75，阈值 `16 × 0.75 = 12`；超过阈值时容量翻倍（16 → 32 → 64 → 128）。首次 `put` 才真正分配 `table`，构造时传入的初始容量会在内部调整为不小于该值的 2 的幂。

这些常量属于所讨论 JDK 的实现细节，不是 `Map` 接口契约：接口层没有容量、负载因子与树化阈值的概念，不能把某个常量直接当作"插入第几个元素一定触发某动作"的跨版本保证。

### 3.5 树化阈值与不可比较同哈希键的查找边界

桶中链表节点数达到 `TREEIFY_THRESHOLD = 8` 时调用 `treeifyBin`，但 `treeifyBin` 内部先判断表容量：若 `table.length < MIN_TREEIFY_CAPACITY = 64`，只执行 `resize()` 扩容而不树化；只有表容量已达 64 且链表长度足够才转为红黑树。扩容拆分或删除后树节点数降到 `UNTREEIFY_THRESHOLD = 6` 及以下时，树退化为链表。三个常量都是 OpenJDK 实现细节。

把树化后的查找复杂度无条件写成 `O(log n)` 不准确。`HashMap` 的红黑树桶只有在键可比较（`Comparable`，或可经 `comparableClassFor` 推导出比较顺序）时才能沿键顺序定向下钻；[Java 21 HashMap 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html) 只说明「可比较的键可用于帮助打破哈希平局」。当大量键具有同一 `hashCode`、彼此不可比较、仅按身份（`this == other`）相等时，查找一个不存在的键需要检查树的两个分支并调用大量 `equals`，即使桶已树化，比较次数仍可能是线性级别。

因此需要区分三个层次：散列表在哈希分布良好时的**预期常数时间** `O(1)`、桶内可比较键沿有序结构查找的 `O(log n)`、以及病态同哈希不可比较键下的退化查找。`O(log n)` 是可比较键在桶内的查找上界，不是 `HashMap` 查询的接口保证。

以下为本机 OpenJDK 21 的实验代码，刻意使用同一 `hashCode`、不可比较、身份相等的不同键：

```java
import java.util.HashMap;

public class CollisionProbe {
    static final class Key {
        static int comparisons;

        @Override
        public int hashCode() {
            return 1;
        }

        @Override
        public boolean equals(Object other) {
            comparisons++;
            return this == other;
        }
    }

    static int missingLookupComparisons(int size) {
        var map = new HashMap<Key, Integer>(128);
        for (int i = 0; i < size; i++) map.put(new Key(), i);
        Key.comparisons = 0;
        if (map.containsKey(new Key())) throw new AssertionError("missing key found");
        return Key.comparisons;
    }

    public static void main(String[] args) {
        System.out.println(missingLookupComparisons(32));
        System.out.println(missingLookupComparisons(64));
    }
}
```

在本机 OpenJDK 21 上，超过树化规模后查找一个不存在的键仍会调用大量 `equals`；具体数值依赖 JDK 实现，源码只打印计数而不把某个数值当作契约。实际应用应保证 `equals` 与 `hashCode` 一致，并尽量让不同键的哈希充分分散。所有"平均 `O(1)`"的复杂度表述都以哈希分布良好为前提。

### 3.6 hashCode 与 equals 契约

`hashCode()` 负责定位桶，`equals()` 负责确认是不是同一个 key。`hashCode` 相同不等于对象相同（存在哈希冲突），但 `a.equals(b) == true` 必须保证 `a.hashCode() == b.hashCode()`。只重写 `equals` 而不重写 `hashCode`，相等的对象会被散列到不同桶，放进 `HashSet` / `HashMap` 后按同一逻辑查找会"找不到自己"。

自定义对象作为 key 时通常同时重写两个方法，且 `hashCode` 只使用参与 `equals` 比较的字段：

```java
@Override
public boolean equals(Object o) {
    if (this == o) return true;
    if (o == null || getClass() != o.getClass()) return false;
    Student other = (Student) o;
    return age == other.age && Objects.equals(name, other.name);
}

@Override
public int hashCode() {
    return Objects.hash(name, age);
}
```

`equals` 需满足等价关系五条规则：自反性（`x.equals(x)` 为 `true`）、对称性（`x.equals(y)` 与 `y.equals(x)` 一致）、传递性（若 `x.equals(y)` 且 `y.equals(z)` 为 `true`，则 `x.equals(z)` 为 `true`）、一致性（参与比较的信息未修改时多次调用结果一致）、对 `null` 返回 `false`。`Objects.equals(a, b)` 可安全处理 `null`，基本类型字段直接用 `==` 比较。

### 3.7 equals 重写标准步骤

```java
class Student {
    private String name;
    private int age;

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;                                  // ① 同一引用
        if (o == null || getClass() != o.getClass()) return false;  // ② null / 类型不同
        Student other = (Student) o;                                // ③ 强转
        return age == other.age
                && Objects.equals(name, other.name);                 // ④ 比较字段
    }

    @Override
    public int hashCode() {
        return Objects.hash(name, age);   // 只放参与 equals 的字段
    }
}
```

用 `getClass()` 判断类型时，子类与父类对象不相等；用 `instanceof` 判断则允许跨子父类相等，但可能破坏对称性，两种方式需按业务语义选择并保持 `equals` / `hashCode` 一致。

### 3.8 可变对象作 key 的风险

用可变对象当 `HashMap` 键时，如果插入后改变参与 `hashCode` 与 `equals` 的字段，条目仍留在原哈希对应的桶中，按同一引用查询也会因新哈希定位到别的桶而找不到原条目。键应使用稳定的不可变标识。

### 3.9 null key/value 与 containsKey

`HashMap` 允许一个 `null` key、多个 `null` value，因此 `map.get(k) == null` 不能证明 key 不存在——可能是 key 不存在，也可能是 key 存在但 value 为 `null`。严格判断存在性用 `containsKey(k)`。

| 实现 | 底层 / 特点 | 复杂度 |
|------|-------------|--------|
| `HashMap` | 数组 + 链表 + 红黑树 | 平均 `O(1)` |
| `LinkedHashMap` | HashMap + 双向链表，维护插入 / 访问顺序 | 平均 `O(1)` |
| `TreeMap` | 红黑树，key 自动排序 | `O(log n)` |
| `ConcurrentHashMap` | 并发哈希结构 | 面向多线程，见第十一节 |
| `EnumMap` | 枚举序号 + 数组，无哈希无冲突 | `O(1)` |
| `Properties` | 配置读取，继承 `Hashtable` | 见第七节 |

### 3.10 TreeMap 与 C++ map 对照

`TreeMap` 底层红黑树，key 自动排序，`put/get/remove` 为 `O(log n)`，C++ 中最接近 `std::map`。

```java
Map<Integer, Integer> map = new TreeMap<>();
```

`TreeMap` 与 `HashMap` 的判重机制不同：前者依据比较结果，后者依据 `hashCode` + `equals`。

| C++ | Java |
| --- | --- |
| `unordered_map<K,V>` | `HashMap<K,V>` |
| `map<K,V>` | `TreeMap<K,V>` |
| `mp[key]` | `map.get(key)` |
| `mp[key]++` | `map.put(key, map.getOrDefault(key, 0) + 1)` |
| `mp.count(key)` | `map.containsKey(key)` |
| `mp.erase(key)` | `map.remove(key)` |
| `mp.size()` | `map.size()` |

## 四、Set

### 4.1 四种 Set 实现

`Set` 不允许重复元素，没有下标。

```text
Set
├── HashSet          去重（无序）
├── LinkedHashSet    去重 + 保持插入顺序
├── TreeSet          去重 + 自动排序（红黑树，O(log n)）
└── EnumSet          枚举专用，位向量思想，最高效
```

| 特点 | List | Set |
| --- | --- | --- |
| 重复元素 | 允许 | 不允许 |
| 下标 | 有 | 无 |
| 顺序 | 看具体实现 | 看具体实现 |
| 常见用途 | 顺序存储 | 去重、判重 |

```java
Set<Integer> set = new HashSet<>();
set.add(1);       // 返回 true：集合发生变化
set.add(1);       // 返回 false：重复未加入
set.contains(1);  // 平均 O(1)
set.remove(1);
```

### 4.2 HashSet 基于 HashMap 的去重

`HashSet` 底层就是一个 `HashMap`，元素作为 key，value 统一放一个占位对象 `PRESENT`：

```java
class HashSet<E> {
    private HashMap<E, Object> map;
    private static final Object PRESENT = new Object();
}

// set.add("Tom") 底层近似为：
map.put("Tom", PRESENT);
```

"元素不可重复"等价于"HashMap 的 key 不可重复"，因此判断重复同样依赖 `hashCode` + `equals`：

| 操作 | 平均复杂度 |
| --- | --- |
| `add()` / `contains()` / `remove()` | `O(1)`（哈希分布良好） |
| 遍历 | `O(n)` |

### 4.3 TreeSet 依比较结果判重

`TreeSet` 依据 `compareTo()` 或 `Comparator` 的**比较结果是否为 0** 判断元素是否已存在，与 `HashSet` 的 `hashCode + equals` 机制不同。若自定义 `Comparator` 只比较长度，`"ab"` 与 `"cd"` 会被 `TreeSet` 当作同一位置而只保留一个；业务上的"相同"是否与比较器一致，需要在设计比较器时明确，并尽量与 `equals` 保持一致。

`TreeSet` 常用有序操作：

```java
set.first();  set.last();
set.ceiling(x);   // ≥ x 的最小元素
set.floor(x);     // ≤ x 的最大元素
set.higher(x);    // > x 的最小元素
set.lower(x);     // < x 的最大元素
```

### 4.4 EnumSet 与有序实现

`EnumSet` 针对枚举做特殊优化，底层通常用位向量表示：

```java
enum Permission { READ, WRITE, DELETE }

Set<Permission> set = EnumSet.of(Permission.READ, Permission.WRITE);
Set<Permission> all = EnumSet.allOf(Permission.class);
```

`LinkedHashSet` 去重并保持插入顺序；`TreeSet` 的 `add`/`contains`/`remove` 为 `O(log n)`。

| C++ | Java |
| --- | --- |
| `unordered_set<T>` | `HashSet<T>` |
| `set<T>` | `TreeSet<T>` |
| `insert(x)` | `add(x)` |
| `count(x)` | `contains(x)` |
| `erase(x)` | `remove(x)` |

## 五、Queue、Deque、PriorityQueue 与栈

### 5.1 Queue 两套 API

`Queue` 表示 FIFO（先进先出），普通队列推荐 `new ArrayDeque<>()`。

| 操作 | 抛异常版 | 特殊值版（推荐） |
|------|----------|------------------|
| 入队 | `add()` | `offer()` |
| 查看队头 | `element()` | `peek()` |
| 出队 | `remove()` | `poll()` |

```java
Queue<Integer> queue = new ArrayDeque<>();
queue.offer(1);
queue.peek();          // 1，只看不删
int x = queue.poll();  // 删除并返回 1
```

Java `poll()` 删除并返回元素；C++ `queue::pop()` 只删除、返回 `void`，取值需先 `front()`。BFS 写法对照：

```cpp
// C++
queue<int> q;
q.push(start);
while (!q.empty()) {
    int cur = q.front();
    q.pop();
}
```

```java
// Java
Queue<Integer> queue = new ArrayDeque<>();
queue.offer(start);
while (!queue.isEmpty()) {
    int cur = queue.poll();
}
```

### 5.2 ArrayDeque 循环数组

`ArrayDeque` 底层是可扩容循环数组，`offer/poll/peek` 均摊 `O(1)`。相比 `LinkedList`，它内存更紧凑、无链表节点开销、缓存局部性通常更好。`ArrayDeque` 不允许存 `null`，原因之一是 `peek()` 用 `null` 表示空队列 / 空栈：

```java
stack.push(null);   // NullPointerException
```

### 5.3 Deque 双端操作与栈语义

`Deque` 是双端队列（Double Ended Queue）：

```java
Deque<Integer> d = new ArrayDeque<>();
d.offerFirst(x);  d.offerLast(x);
d.peekFirst();    d.peekLast();
d.pollFirst();    d.pollLast();
```

作为栈使用时把头部当栈顶：`push()` 等价于 `addFirst()`，`pop()` 等价于 `removeFirst()`，`peek()` 等价于 `peekFirst()`。

```java
Deque<Integer> stack = new ArrayDeque<>();
stack.push(1);
stack.push(2);
stack.push(3);
stack.peek();   // 3
stack.pop();    // 删除并返回 3
```

| C++ deque | Java Deque |
| --- | --- |
| `push_front(x)` | `offerFirst(x)` |
| `push_back(x)` | `offerLast(x)` |
| `front()` | `peekFirst()` |
| `back()` | `peekLast()` |
| `pop_front()` | `pollFirst()` |
| `pop_back()` | `pollLast()` |

栈的典型算法场景为括号匹配、单调栈（通常存下标）、手写 DFS。

### 5.4 PriorityQueue 默认小根堆

```java
PriorityQueue<Integer> min = new PriorityQueue<>();                        // 默认小根堆
PriorityQueue<Integer> max = new PriorityQueue<>(Comparator.reverseOrder()); // 大根堆
```

Java `PriorityQueue` 默认小根堆，C++ `priority_queue<int>` 默认大根堆，这是两者最容易混淆的差异。`offer` / `poll` 为 `O(log n)`，`peek` 为 `O(1)`。

### 5.5 Stack 继承 Vector 的历史设计

老式 `Stack<E>` 依然存在但不推荐，继承链为 `Object → Vector → Stack`：

```text
Object
  ↓
Vector
  ↓
Stack
```

`Vector` 是较老的集合类，大部分方法带同步，单线程场景有额外开销；官方现代 API 更推荐用 `Deque` 表达栈语义。不推荐 `Stack` 的核心原因是它基于旧式 `Vector` 的历史设计，而不是"它能删除栈底"——`Deque` 作为双端队列本就能操作两端，这是它合理的设计目标，当作栈使用时只用 `push/pop/peek` 即可。

| C++ | Java |
| --- | --- |
| `stack<int>` | `Deque<Integer> = new ArrayDeque<>()` |
| `push(x)` | `push(x)` |
| `top()` | `peek()` |
| `pop()` | `pop()`（删除并返回） |

## 六、Iterator 与 fail-fast

### 6.1 Iterable、Iterator 与 ListIterator

`Iterator` 是遍历集合的统一「游标」，核心方法为 `hasNext()` / `next()` / `remove()`。`Iterable` 负责产生迭代器（`Collection` 继承它，核心方法 `iterator()`），`Iterator` 负责真正遍历。各集合底层不同（数组、双向链表、哈希表、红黑树），`Iterator` 让外部代码不必关心底层实现。

```java
Iterator<String> it = list.iterator();
while (it.hasNext()) {
    String s = it.next();          // 返回元素并前进
    if (s.equals("A")) it.remove(); // 删除最近一次 next() 返回的元素
}
```

`next()` 在没有元素时抛 `NoSuchElementException`。`ListIterator` 是 List 专用增强版，额外支持 `hasPrevious()` / `previous()` 双向遍历，以及 `add()` / `set()` / `remove()`。

增强 for 对 `Iterable` 类型是语法糖，本质就是上面的 `while` 循环，因此没有下标的 `HashSet` 也能 for-each：

```java
for (String s : list) {
    System.out.println(s);
}
```

`Map` 不是 `Collection`，但可以对视图取迭代器：

```java
Iterator<Map.Entry<String, Integer>> it = map.entrySet().iterator();
while (it.hasNext()) {
    Map.Entry<String, Integer> entry = it.next();
    System.out.println(entry.getKey() + " " + entry.getValue());
}
```

### 6.2 modCount 与 best-effort 检测

以 `ArrayList` 为例，集合内部维护 `modCount`，迭代器创建时记录 `expectedModCount`；遍历中若发现 `expectedModCount != modCount`，迭代器抛 `ConcurrentModificationException`。这就是 fail-fast（快速失败）思想。通过 `iterator.remove()` 删除时，迭代器会同步自己的状态，因此能安全继续。

`ConcurrentModificationException` 这个名字有误导性：它检测的是「迭代过程中集合结构被绕过迭代器修改」，与多线程没有必然关系，单线程同样会触发。更重要的是，fail-fast 是**尽力而为（best-effort）** 的检测，[ArrayList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayList.html) 明确不保证一定抛出该异常，它只应用于检测 bug，不能当作同步或正确性保证。

遍历中绕过迭代器直接做结构性修改，结果是未定义的：可能抛异常，也可能因迭代提前结束而根本没有执行到检查点，出现"不抛异常但漏遍历"。2.5 的 `CollectionProbe` 第二段即为反例——在本机 OpenJDK 21 上删除 `"a"` 后 `visited == 1`、`"b"` 未被访问，且未抛异常。该本机观察结果不构成所有 JDK 的接口保证。

### 6.3 遍历中删除的正确写法

```java
// 方式一：迭代器自身删除
Iterator<Integer> it = list.iterator();
while (it.hasNext()) {
    int x = it.next();
    if (x % 2 == 0) it.remove();
}

// 方式二：Collection.removeIf
list.removeIf(x -> x % 2 == 0);

// 方式三：先收集待删元素，再统一删除
List<Integer> toRemove = list.stream()
        .filter(x -> x % 2 == 0)
        .collect(Collectors.toList());
list.removeAll(toRemove);
```

遇到不可修改列表（如 `List.of(...)`）时，迭代器的 `remove` 也可能抛 `UnsupportedOperationException`，因为删除能力由具体实现决定。不能把 fail-fast 异常当作多线程同步手段。

### 6.4 下标遍历 LinkedList 的二次复杂度

对 `LinkedList` 用 `for (int i = 0; i < list.size(); i++) list.get(i)` 遍历，每次 `get(i)` 都可能沿链表移动，最坏 `O(n²)`；`Iterator` 顺着节点走是 `O(n)`。这是 `LinkedList` 更适合用迭代器遍历的原因。

### 6.5 与 C++ 迭代器对照

```cpp
// C++
for (auto it = v.begin(); it != v.end(); ++it) {
    cout << *it;
}
```

| C++ | Java |
| --- | --- |
| `v.begin()` | `collection.iterator()` |
| `it != v.end()` | `it.hasNext()` |
| `*it` | `it.next()` 返回值 |
| `++it` | `next()` 内部顺便前进 |
| `erase(it)` | `it.remove()` |

最关键的差别是 C++ 把取值（`*it`）与前进（`++it`）分为两步，Java 的 `it.next()` 一步完成取值并前进。

## 七、EnumMap 与 Properties

### 7.1 EnumMap 的 ordinal 数组

`EnumMap` 专用于 key 是枚举类型的 Map。每个 enum 常量有固定的 `ordinal()`，`EnumMap` 用它直接映射数组位置：

```java
enum Status { TODO, DOING, DONE }

Map<Status, String> map = new EnumMap<>(Status.class);
map.put(Status.TODO, "未开始");
```

```text
values[0] → LOW 对应的值
values[1] → MEDIUM 对应的值
values[2] → HIGH 对应的值
```

因此没有哈希计算、没有冲突、没有链表和红黑树，比 `HashMap<Enum, V>` 高效得多。遍历顺序固定为枚举定义顺序，不允许 `null` key，允许 `null` value。典型场景是「枚举状态 → 配置」「枚举状态 → Handler」「枚举权限 → 处理逻辑」：

```java
EnumMap<OrderStatus, Handler> handlers = new EnumMap<>(OrderStatus.class);
```

### 7.2 Properties 的读写与编码

`Properties` 专门处理配置项，实际使用中是 `String key → String value`，继承链为 `Object → Dictionary → Hashtable<Object,Object> → Properties`。

```properties
username=root
password=123456
url=jdbc:mysql://localhost:3306/test
```

```java
Properties p = new Properties();
try (FileInputStream fis = new FileInputStream("config.properties")) {
    p.load(fis);
}
String user = p.getProperty("username");
String v = p.getProperty("xxx", "default");     // 带默认值
```

写文件与遍历：

```java
p.setProperty("username", "root");
try (FileOutputStream fos = new FileOutputStream("config.properties")) {
    p.store(fos, "database config");
}
for (String key : p.stringPropertyNames()) {   // 返回 Set<String>
    System.out.println(key + "=" + p.getProperty(key));
}
```

读出的值永远是 `String`，`age=18` 要 `Integer.parseInt(p.getProperty("age"))`。虽然继承允许 `p.put(123, 456)`，实际使用应坚持 `String → String` 并优先用 `setProperty` / `getProperty`。`load(InputStream)` 按 ISO-8859-1 兼容行为读取，明确 UTF-8 时改用 `Reader`：

```java
try (Reader reader = new InputStreamReader(
        new FileInputStream("config.properties"), StandardCharsets.UTF_8)) {
    p.load(reader);
}
```

打包进 jar 后更推荐从 classpath 读：

```java
InputStream in = getClass().getClassLoader()
        .getResourceAsStream("config.properties");
```

### 7.3 HashMap 与 Properties 对照

| 特点 | `HashMap` | `Properties` |
| --- | --- | --- |
| 主要用途 | 通用键值存储 | 配置文件 |
| key / value 类型 | 任意 | 通常 `String` / `String` |
| `load()` / `store()` | 无 | 有 |
| 单个方法同步 | 否 | 是（继承 `Hashtable`） |
| 复合操作原子性 | 不保证 | 不保证，见 11.4 |

`Hashtable` / `Properties` 的方法级同步只保证单个方法互斥，"先检查再写入"的复合序列仍需外部同步。

## 八、泛型类型系统

### 8.1 不变性与数组协变

前提 `Integer extends Number`，但推不出 `Pair<Integer> extends Pair<Number>`：

```java
Pair<Integer> p1 = new Pair<>();
Pair<Number>  p2 = p1;    // 编译错误
```

若允许该赋值，类型安全会被破坏：

```java
Pair<Integer> p1 = new Pair<>();
Pair<Number>  p2 = p1;
p2.setFirst(3.14);        // Double 也是 Number，却塞进了只该装 Integer 的容器
```

泛型默认不变（invariant）：`A extends B` 不代表 `Generic<A> extends Generic<B>`；`List<Object>` 不是 `List<String>` 的父类型。数组是协变的（`Object[] = String[]` 合法），但运行时写入不匹配元素会抛 `ArrayStoreException`；泛型从编译期就堵死了这条路，这是泛型比数组更安全的地方。

### 8.2 通配符与 PECS

`? extends Number` 表示 `?` 可以是 `Number` 本身或它的任意子类：

```java
Pair<? extends Number> p1 = new Pair<Integer>();
Pair<? extends Number> p2 = new Pair<Double>();
Pair<? extends Number> p3 = new Pair<Number>();
```

编译器只知道它是"某个 `Number` 子类的容器"，无法确定具体是 `Integer` 还是 `Double`，因此除 `null` 外不能写入（捕获转换后参数类型是不可知的捕获类型）：

```java
Pair<? extends Number> p = new Pair<Integer>();
// p.setFirst(123);        // 编译错误
Number n = p.getFirst();   // 读取可安全地视为 Number
```

`? super Integer` 表示 `?` 是 `Integer` 本身或它的父类，适合写入、读出只能当 `Object`：

```java
List<? super Integer> list = new ArrayList<Number>();
list.add(123);             // 可以写
Object o = list.get(0);    // 读出来只能当 Object
```

PECS 原则（Producer Extends, Consumer Super）：生产者（只往外读）用 `extends`，消费者（只往里写）用 `super`，既读又写不用通配符而用具体类型参数 `<T>`。

| 场景 | 写法 |
| --- | --- |
| 只读数据源 | `List<? extends Number>` |
| 只写目标容器 | `List<? super Integer>` |
| 既读又写 | 具体类型参数 `<T>` |

```java
public static <T> void copy(List<? super T> dest, List<? extends T> src) {
    for (T t : src) dest.add(t);   // src 读（extends），dest 写（super）
}

static double total(List<? extends Number> values) {
    double sum = 0;
    for (Number value : values) {
        sum += value.doubleValue();
    }
    return sum;
}
```

`? extends Number` 允许传入整数表或小数表，函数只读取元素；若函数要填充整数，可接收 `List<? super Integer>`，但从这种列表取值只能安全地视为 `Object`。

### 8.3 泛型方法

泛型方法在返回类型前声明类型参数，编译期据实参推断 `T`：

```java
public static <T> T first(List<T> list) {
    return list.get(0);
}
```

泛型方法与通配符方法可互相改写，涉及多个位置之间类型关系时（如 `copy` 的 `src` 与 `dest`）必须用类型参数表达约束。

### 8.4 类型擦除原理与后果

```java
class Box<T> {
    private T value;
}

Box<Integer> a = new Box<>();
Box<String>  b = new Box<>();
System.out.println(a.getClass() == b.getClass());   // true
```

结果为 `true`：擦除后两者本质上是同一个 `Box` 类，`T` 被擦成 `Object`（有上界时擦成上界，如 `<T extends Number>` 擦成 `Number`），编译器在必要处插入强制转换与类型检查。推论是 `box.getClass()` 拿不到对象原本是 `Box<Integer>` 还是 `Box<String>`。

```text
编译期：泛型信息用于类型检查
运行期：实例层面被擦除，只剩原始类型
```

类型擦除的直接后果：`new T[]`、`new T()`、`list instanceof List<String>` 都不合法；需要泛型数组时用 `Array.newInstance`，运行时类型判断只能写 `list instanceof List<?>` 或 `list instanceof List`。类型擦除还使编译器生成桥接方法以适配擦除后的父类型签名（反射侧的桥接与合成方法见反射主题）。

### 8.5 声明位置的 Signature 属性

类型擦除删除的是实例层面的类型参数，并不删除 class 文件中所有泛型信息：字段类型、方法签名、父类 / 接口声明这些**声明位置**的泛型签名会被写入 class 文件的 `Signature` 属性，属于编译期保留的声明元数据。这与"实例运行时不携带类型参数"并不矛盾——前者是类文件中的静态签名，后者是对象实例上的信息。框架解析 `class UserDao extends Dao<User>` 时，正是从 `getGenericSuperclass()` 对应的声明签名中取得 `User`，并在上下文中解析类型变量与上界。

反射读取这些签名的 API（`getGenericType`、`getGenericReturnType`、`getGenericParameterTypes`、`getGenericSuperclass`、`ParameterizedType`）与桥接方法、合成方法的判定，属于反射主题，不在本文件重复。

### 8.6 泛型使用的边界条件

| 边界 | 结论 |
| --- | --- |
| `Generic<A>` 与 `Generic<B>` 的赋值 | 不变，需通配符或类型参数 |
| `? extends T` 写入 | 除 `null` 外不允许，捕获类型不可知 |
| `? super T` 读取 | 只能赋给 `Object` |
| 运行时 `instanceof List<String>` | 非法，只能 `instanceof List` / `List<?>` |
| 运行时 `getClass()` | 同一泛型类的所有参数化实例返回同一个 `Class` |
| 泛型数组 `new T[]` | 非法，用 `Array.newInstance` 或集合 |

## 九、Lambda 与函数式接口

### 9.1 Lambda 语法与目标类型

```java
(参数) -> 表达式

(参数1, 参数2) -> {
    // 多行语句
    return 结果;
}
```

- 只有一个参数时可省略括号：`x -> x * 2`。
- 无参数必须写 `()`：`() -> 100`。
- 单个表达式可省略 `{}` 与 `return`。
- 多条语句需要 `{}`；若目标方法需返回值，必须沿所有正常完成的执行路径返回相应类型的值。
- Lambda 不能脱离目标类型独立存在：一般赋给函数式接口变量，或作为期待该接口的方法参数。

```java
Comparator<Integer> cmp = (a, b) -> Integer.compare(a, b);
Runnable r = () -> System.out.println("完成");
Function<Integer, Integer> doubled = x -> x * 2;
```

### 9.2 函数式接口定义

**函数式接口**是只有一个需要实现的抽象方法的接口，通常可用 `@FunctionalInterface` 显式标记。计数抽象方法时不计 `default` 方法、`static` 方法，以及按 JLS 规则不计的 `Object` 公有方法（如 `equals`、`hashCode`、`toString` 的等价签名）。

```java
@FunctionalInterface
interface Callback {
    void onComplete();

    default void hello() {
        System.out.println("hello");
    }
}
```

`@FunctionalInterface` 不是必需的，但能让编译器检查接口设计是否满足单抽象方法约束。

### 9.3 常用函数式接口

| 接口 | 抽象方法 | 输入 → 输出 | 常见场景 |
| --- | --- | --- | --- |
| `Consumer<T>` | `accept(T)` | T → void | 打印、遍历处理、消费 |
| `Supplier<T>` | `get()` | 无 → T | 延迟提供值、创建对象 |
| `Function<T, R>` | `apply(T)` | T → R | `map`、字段映射转换 |
| `Predicate<T>` | `test(T)` | T → boolean | `filter`、条件判断 |

```java
import java.util.function.*;

Consumer<String> printer = s -> System.out.println(s);
Supplier<Integer> supplier = () -> 100;
Function<Integer, Integer> doubled = x -> x * 2;
Predicate<Integer> greaterThanTen = x -> x > 10;

printer.accept("Hello");                       // Hello
System.out.println(supplier.get());             // 100
System.out.println(doubled.apply(5));           // 10
System.out.println(greaterThanTen.test(11));   // true
```

其他常见接口还有 `Comparator<T>`、`Runnable`、`BiFunction<T,U,R>`、`BiPredicate<T,U>`、`UnaryOperator<T>`、`BinaryOperator<T>` 等，"四大接口"不是全部。

### 9.4 变量捕获与 effectively final

Lambda 捕获外围局部变量时，该变量必须是 `final` 或 effectively final（初始化后未重新赋值）。原因是局部变量被捕获后以值副本的形式随 Lambda 存活，若允许在外围继续重新赋值，两处看到的值会不一致。Lambda 与外围共享词法作用域，不引入新的作用域，因此不能声明与外围局部变量同名的参数；Lambda 体内的 `this` 指向外围实例，不引入新的 `this` 绑定。

```java
int base = 10;                 // effectively final
// base = 20;                 // 一旦重新赋值，就不能被 Lambda 捕获
IntUnaryOperator f = x -> x + base;
```

### 9.5 从匿名内部类到方法引用的简化

```java
// 匿名内部类
Comparator<Integer> cmp1 = new Comparator<Integer>() {
    @Override
    public int compare(Integer a, Integer b) {
        return Integer.compare(a, b);
    }
};

// Lambda
Comparator<Integer> cmp2 = (a, b) -> Integer.compare(a, b);

// 方法引用（签名适配时进一步简化）
Comparator<Integer> cmp3 = Integer::compare;
```

Lambda 与匿名内部类在目标类型、`this` 绑定与编译产物上并不完全等价：Lambda 要求函数式接口、通过 `invokedynamic` 生成调用点、不引入新的 `this`；匿名内部类可针对任意类或接口、编译为独立 `.class` 文件、`this` 指向匿名类自身。

```java
List<Integer> nums = new ArrayList<>(Arrays.asList(5, 2, 8, 1, 9));
nums.forEach(x -> System.out.println(x));
nums.sort((a, b) -> Integer.compare(a, b));   // 升序
nums.sort(Comparator.reverseOrder());          // 降序
```

`new ArrayList<>(...)` 得到可增删列表；直接使用 `Arrays.asList(...)` 为定长列表，也能 `sort`，但不能 `add/remove`。

### 9.6 方法引用四种形式

若 Lambda 的主要工作就是调用已有方法，可在目标函数式接口类型兼容时写成方法引用。

| 种类 | 示例 | 近似等价的 Lambda |
| --- | --- | --- |
| 静态方法 | `Integer::parseInt` | `s -> Integer.parseInt(s)` |
| 已有对象的实例方法 | `System.out::println` | `x -> System.out.println(x)` |
| 某类任意对象的实例方法 | `String::length` | `s -> s.length()` |
| 构造方法 | `ArrayList::new` | `() -> new ArrayList<>()` |

```java
List<String> names = Arrays.asList("Alice", "Bob");
List<Integer> lengths = names.stream()
        .map(String::length)
        .collect(Collectors.toList());   // [5, 3]

names.forEach(System.out::println);
Function<String, Integer> f = String::length;
Function<String, Integer> g = Integer::parseInt;
Supplier<Employee> h = Employee::new;    // 要求可用的无参构造器
```

方法引用并不当场执行方法：它产生符合函数式接口签名的行为实现，待流处理或接口调用时才把元素作为接收者 / 参数传入。`String::length` 在 Stream 处理每个 `String` 元素时才以该元素为接收者调用 `length()`。

### 9.7 回调与同步性

```java
interface Callback {
    void onComplete();
}

class Task {
    void execute(Callback callback) {
        System.out.println("正在执行任务");
        callback.onComplete();
    }
}

new Task().execute(() -> System.out.println("任务完成"));
```

`execute` 的参数类型是 `Callback`，Lambda 为该函数式接口的抽象方法提供实现。回调的核心是调用方提供执行逻辑、被调用方在约定时机反过来调用它；回调不一定异步，上例就是同步回调。

### 9.8 整数比较的溢出边界

不建议用 `(a, b) -> a - b` 比较任意 `int`，减法可能整数溢出而得到错误顺序。`Integer.compare(a, b)` 与 `Comparator.naturalOrder()` 是稳妥写法：

```java
nums.sort((a, b) -> Integer.compare(b, a));   // 降序
nums.sort(Comparator.reverseOrder());
```

## 十、Stream

### 10.1 中间操作、终止操作与惰性求值

Stream 操作分两类：

| 类别 | 典型操作 | 特征 |
| --- | --- | --- |
| 中间操作 | `filter`、`map`、`sorted`、`distinct`、`limit`、`skip`、`peek` | 返回新 Stream，可链式 |
| 终止操作 | `collect`、`toList`、`forEach`、`reduce`、`count`、`findFirst`、`anyMatch` | 触发实际计算，产生结果或副作用 |

`filter` 按条件筛选元素，`map` 把每个元素转换为另一个元素，`forEach` 对每个元素执行操作但不生成映射后的新 Stream。中间操作在终止操作执行前不开始处理数据（惰性求值）：无状态中间操作可逐元素在流水线中传递，一次遍历完成多个操作；有状态中间操作（`sorted`、`distinct`、`limit`、`skip`）需要缓冲部分或全部元素，`sorted` 必须看到全部元素才能排序。短路操作（`findFirst`、`anyMatch`、`limit`）可在满足条件后提前结束遍历。

```java
import java.util.*;
import java.util.stream.Collectors;

List<Integer> nums = Arrays.asList(5, 2, 8, 1, 9);

// Java 8 及以上
List<Integer> result = nums.stream()
        .filter(x -> x > 3)    // 保留 5、8、9
        .map(x -> x * 2)       // 转换为 10、16、18
        .sorted()              // 排序（有状态中间操作）
        .collect(Collectors.toList());

System.out.println(result);   // [10, 16, 18]
```

### 10.2 Collectors.toList 与 Stream.toList 的版本边界

`Collectors.toList()` 不保证返回的 `List` 的具体实现类型、可修改性、可序列化性或线程安全性；明确需要可修改列表时写：

```java
.collect(Collectors.toCollection(ArrayList::new));
```

Java 16 起可直接用 `Stream.toList()`，但返回的列表**不可修改**：

```java
List<Integer> fixed = nums.stream().filter(x -> x > 3).toList();   // Java 16+
```

版本边界：`Collectors.toList()` 自 Java 8 可用，`.toList()` 自 Java 16 可用，`Collection.toArray(String[]::new)` 自 Java 11 可用。

### 10.3 副作用与无状态约束

Stream 的 lambda 表达式应当**无状态**且不修改外部可变状态：

```java
// 反例：有状态副作用，结果依赖处理顺序与外部状态
List<Integer> seen = new ArrayList<>();
nums.stream().filter(seen::add).forEach(x -> {});

// 正解：无状态、结果由流水线归约得到
List<Integer> distinct = nums.stream().distinct().collect(Collectors.toList());
```

约束包含三层：

1. 不依赖"元素被处理的顺序"；`forEach` 在并行流中不保证遇到顺序，`forEachOrdered` 才保持顺序但牺牲部分并行性。
2. 不修改被流消费的源集合（结构性修改会破坏流水线，与迭代器 fail-fast 同理），也不修改被多个线程共享的外部状态。
3. `peek` 设计为调试观察，不应承载会影响结果的副作用；`forEach` 是唯一以副作用为意图的终止操作，仍需避免修改共享状态。

并行流下，有状态 lambda 或共享可变状态会产生数据竞争与不确定的结果；`stream()` 与 `parallelStream()` 的语义差异不改变"lambda 应无状态"这一前提。对数据库分页结果，Java 中的 `stream().sorted()` 只能重排这一页，稳定的全局顺序应由 SQL 的 `ORDER BY` 提供。写 DTO 转换时先确定字段白名单与空值策略，再决定用流还是循环；`map` 负责元素变换，`filter` 负责决定是否保留。

### 10.4 Iterable.forEach 与 Collection.removeIf

`Iterable.forEach(Consumer)` 是集合自身的遍历方法，与 `Stream.forEach` 不同：前者直接在集合上迭代，后者是 Stream 的终止操作。`Collection.removeIf(Predicate)` 是集合层面按条件删除的推荐写法，会由实现自行处理迭代与删除，避免绕过迭代器修改结构。

```java
nums.forEach(System.out::println);
nums.removeIf(x -> x % 2 == 0);
```

## 十一、并发集合的复合操作边界

### 11.1 单个操作原子不等于复合操作原子

`Hashtable` / `Properties` 的方法级同步、`ConcurrentHashMap` 的单操作原子性，都只覆盖"一次方法调用"。把"用了线程安全集合"理解成"任意操作序列都线程安全"是错误的。以下先检查再写入的复合序列即使作用于 `ConcurrentHashMap` 也不是原子的：

```java
// 非原子：containsKey 与 put 之间可能被其它线程插入
if (!map.containsKey(key)) {
    map.put(key, value);
}

// 非原子：get 与 put 之间可能丢失更新
int old = map.get(key);
map.put(key, old + 1);
```

### 11.2 ConcurrentHashMap 的原子复合方法

`ConcurrentHashMap` 提供原子复合方法，把"检查 + 计算 + 写入"合并为一次原子操作：

| 方法 | 语义 |
| --- | --- |
| `putIfAbsent(k, v)` | 仅当 key 不存在时写入，返回旧值或 `null` |
| `computeIfAbsent(k, f)` | key 不存在时用函数计算并写入，返回最终值 |
| `compute(k, f)` / `computeIfPresent(k, f)` | 按当前值原子地计算新值 |
| `merge(k, v, f)` | 不存在则写入 `v`，存在则按 `f(old, v)` 合并 |
| `remove(k, v)` | 键值同时匹配才删除 |

```java
ConcurrentHashMap<String, Integer> counts = new ConcurrentHashMap<>();
counts.merge(word, 1, Integer::sum);              // 原子计数
List<String> list = cache.computeIfAbsent(key, k -> loadFromDb(k));
```

Java 8 起 `ConcurrentHashMap` 以 CAS 加桶头 `synchronized` 实现，取代早期的分段锁 `Segment`；`Map` 接口在 Java 8 也把上述复合方法定义为默认方法。`ConcurrentHashMap` 不允许 `null` key 或 `null` value，因为 `get` 返回 `null` 无法区分"不存在"与"存在但值为 null"，并发语境下歧义更严重。

### 11.3 弱一致迭代器

`ConcurrentHashMap` 的迭代器与视图是**弱一致（weakly consistent）** 的：创建之后可以反映部分后续修改，但不保证反映全部，也不会抛 `ConcurrentModificationException`。它与第六节 `ArrayList` 的 fail-fast 迭代器是两种不同的迭代策略，不能把 fail-fast 异常当作并发同步手段。`size()`、`isEmpty()`、`containsValue()` 等聚合状态在并发更新下也只是某一时刻的估计值，不适合用于控制并发正确性。

### 11.4 Hashtable 与 Properties 的同步边界

`Hashtable` 与 `Properties` 的单个方法由 `synchronized` 保护，但复合序列仍需调用方在外部加锁：

```java
synchronized (props) {
    if (!props.containsKey(key)) {
        props.setProperty(key, value);
    }
}
```

`Properties` 通常在启动时加载配置、之后只读，此时方法级同步的开销不构成热点；在频繁并发写入的场景，应改用 `ConcurrentHashMap` 或显式的外部同步。

## 修订记录

以下条目按「原表述 → 问题 → 修正 → 依据」记录本文件对源稿技术内容的核查与修正。

1. **原表述**：「链表冲突过长时（`TREEIFY_THRESHOLD = 8`）考虑转红黑树，把最坏查找从 `O(n)` 降到 `O(log n)`」（HashMap 底层结构）。
   **问题**：把树化后的查找复杂度无条件写成 `O(log n)`。红黑树桶只有在键可比较时能沿键顺序定向下钻；大量键 `hashCode` 相同且不可比较、仅身份相等时，查找不存在的键需要检查两个分支并调用大量 `equals`，桶已树化也可能退化为线性级别的比较次数。`O(log n)` 是桶内可比较键的查找上界，不是 `HashMap` 查询的接口保证。
   **修正**：3.5 区分散列表预期常数时间、桶内有序查找对数时间、病态同哈希不可比较键退化三个层次，保留本机 OpenJDK 21 的 `CollisionProbe` 代码与"超过树化规模后仍调用大量 `equals`"的限定结论。
   **依据**：[Java 21 HashMap 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)（"When keys are Comparable, this class uses comparison order among keys to help break ties"）、`TREEIFY_THRESHOLD` / `MIN_TREEIFY_CAPACITY` 实现、本机 OpenJDK 21 运行结果。

2. **原表述**：树化阈值、表容量与扩容动作按常量直接陈述（「`TREEIFY_THRESHOLD = 8`」「`MIN_TREEIFY_CAPACITY = 64`」「阈值 12，超出即翻倍扩容」）。
   **问题**：这些是所讨论 JDK 的实现细节而非 `Map` 接口契约；正文未说明 `treeifyBin` 在表容量 < 64 时只扩容，也未给出树退化为链表的阈值 `UNTREEIFY_THRESHOLD = 6`。
   **修正**：3.4、3.5 标注"OpenJDK 实现细节、随版本可能变化"，补全 `treeifyBin` 的容量前置判断与 `UNTREEIFY_THRESHOLD = 6`，并说明首次 `put` 才分配 `table`、初始容量会调整为 2 的幂。
   **依据**：OpenJDK `HashMap` 源码、[Java 21 HashMap 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)。

3. **原表述**：「遍历中直接 `list.remove(x)` **会抛** `ConcurrentModificationException`——单线程也一样，必须用 `iterator.remove()`」（易错点条目）。
   **问题**：绝对化。fail-fast 是 best-effort 检测，异常不保证触发；某些删除让迭代提前结束、根本未执行到检查点，出现"不抛异常但漏遍历"的未定义结果。本机 OpenJDK 21 的 `CollectionProbe` 即为反例（删 `"a"` 后 `visited == 1`，`"b"` 未被访问，未抛异常）。
   **修正**：6.2 明确遍历中绕过迭代器的结构性修改结果未定义、可能抛异常也可能静默漏遍历；6.3 给出 `iterator.remove()`、`removeIf`、先收集再删除三种正确写法，并说明不可修改列表上迭代器 `remove` 也可能抛 `UnsupportedOperationException`。
   **依据**：[ArrayList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayList.html)（fail-fast 为 best-effort、仅用于检测 bug）、本机 OpenJDK 21 `CollectionProbe` 运行结果。

4. **原表述**：「`List.of()` / `Arrays.asList()` 返回的**不可修改**——想改要 `new ArrayList<>(...)`；`List.of` 还禁止 null」（易错点条目）。
   **问题**：把两者混为"不可修改"。`Arrays.asList(array)` 返回由原数组支撑的定长列表，`set` 可用且写回原数组，仅 `add`/`remove` 抛 `UnsupportedOperationException`；`List.of()` 才是完全不可修改且不允许 `null`。`new ArrayList<>(...)` 是浅复制，可变元素对象仍共享。
   **修正**：2.5 用对照表按修改能力分三类，并补充本机 OpenJDK 21 的 `CollectionProbe` 断言（`Arrays.asList` 的 `set` 写回数组、`add` 被拒绝）。
   **依据**：[Arrays.asList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Arrays.html#asList(T...))、[ArrayList Java 21 API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/ArrayList.html)、本机 OpenJDK 21 运行结果。

5. **原表述**：`equals` 基本规则「3. 传递性：`x == y`、`y == z`，则 `x == z`」。
   **问题**：用 `==`（引用相等）书写 `equals` 的传递性，与全文强调的 `==` / `equals` 区分相矛盾，且不是等价关系契约的表述。
   **修正**：3.6 改为「若 `x.equals(y)` 且 `y.equals(z)` 为 `true`，则 `x.equals(z)` 为 `true`」，并完整列出自反、对称、传递、一致、对 `null` 返回 `false` 五条规则。
   **依据**：`Object.equals` Javadoc 的等价关系契约。

6. **原表述**：「`Properties` 线程安全：是（继承 Hashtable）」与「`ConcurrentHashMap`：并发哈希结构 / 面向多线程」（Map 实现对照表）。
   **问题**：易被读成"使用这些类后任意复合操作都线程安全"。`Hashtable` / `Properties` 只保证单个方法同步，`ConcurrentHashMap` 只保证单个操作原子；`containsKey` 后 `put`、`get` 后 `put` 这类先检查再执行的序列仍非原子，且源稿完全未覆盖并发集合的复合操作边界。
   **修正**：新增第十一节，给出 `putIfAbsent` / `computeIfAbsent` / `compute` / `merge` 等原子复合方法、弱一致迭代器、`null` 限制与 `Hashtable` 外部同步要求。
   **依据**：`ConcurrentHashMap` Javadoc（Java 21）、`Map` 默认方法 Javadoc、`Hashtable` Javadoc。

7. **原表述**：「`filter`、`map`、`sorted` 都是中间操作；`collect`、`toList`、`forEach` 是终止操作。Stream 的中间操作通常在执行终止操作时才真正处理数据」。
   **问题**：只覆盖"惰性"一面，未区分无状态与有状态中间操作、短路操作，也未覆盖副作用与并行流边界；把惰性表述为整体规则容易忽略 `sorted`/`distinct` 的缓冲行为。
   **修正**：10.1 说明无状态操作逐元素流水线处理、有状态操作需缓冲、短路操作可提前结束；10.3 补充无状态约束（不依赖处理顺序、不修改源集合与共享状态、`peek` 仅用于调试、`forEach` 副作用需显式约束）与并行流顺序依赖。
   **依据**：`java.util.stream` 包 Javadoc（Statelessness / Side-effects / Reduction）、`Stream` Javadoc。

8. **原表述**：「`ArrayList` 扩容约 **1.5 倍**：`newCapacity = old + (old >> 1)`」「`HashMap` 默认初始容量 16、负载因子 0.75、阈值 12、翻倍扩容」按无条件结论陈述。
   **问题**：把 OpenJDK 实现常量写成跨版本接口结论；`List` / `Map` 接口层没有容量、负载因子与扩容概念，实测限定条件缺失。
   **修正**：2.1、3.4 标注为"所讨论 JDK 的实现细节、随版本可能变化"，并区分接口契约与实现行为；表容量恒为 2 的幂属于实现为 `hash & (length-1)` 服务的设计。
   **依据**：OpenJDK `ArrayList` / `HashMap` 源码、[Java 21 HashMap 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)、本机 OpenJDK 21 观察。

9. **原表述**：「`? extends Number` **但不能写入**：`p.setFirst(123); // ❌ 编译错误`」「`? extends` 适合读，不适合写」。
   **问题**：「不能写入」未排除 `null`，也未说明原因是捕获转换后参数类型为不可知的捕获类型；下界通配符的读取边界需一并精确化。
   **修正**：8.2 明确 `? extends T` 可读取为 `T`、除 `null` 外不能写入（编译器无法确定捕获的具体子类型），`? super T` 可写入 `T` 及其子类型、读取只能赋给 `Object`，并给出 PECS 对照表与 `copy` / `total` 示例。
   **依据**：JLS §5.1.10 捕获转换、§4.5.1 通配符类型参数。

10. **原表述**：「`HashSet` 平均 `O(1)`」「`containsKey(k)` 平均 `O(1)`」等复杂度表述散见多处且未带前提。
    **问题**：平均 `O(1)` 以哈希分布良好、键的 `hashCode` 充分分散为前提；病态碰撞（同哈希、不可比较）下退化为线性，与第 1 条呼应；`containsValue` 始终是 `O(n)`。
    **修正**：3.1、3.9、4.2 的复杂度统一标注"哈希分布良好前提"，并区分 `containsKey` 与 `containsValue`、`TreeMap`/`TreeSet` 的 `O(log n)`、`EnumMap`/`EnumSet` 的数组 / 位向量 `O(1)`。
    **依据**：[Java 21 HashMap 文档](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/HashMap.html)、`HashSet` / `TreeMap` / `EnumMap` Javadoc。

11. **原表述**：「`collection.toArray(String[]::new)` 现代写法」「如果项目使用 Java 16+，末尾也可以写 `.toList()`」未把版本边界集中说明。
    **问题**：`Collection.toArray(IntFunction<T[]>)` 自 Java 11 起提供，`Stream.toList()` 自 Java 16 起提供且返回不可修改列表；零散的"现代写法 / Java 16+"易被忽略为可选写法而非硬版本边界。
    **修正**：1.2、10.2 明确三个 API 的版本边界（`toArray(new T[0])` 全版本、`toArray(T[]::new)` Java 11+、`Stream.toList()` Java 16+），并说明 `Collectors.toList()` 不保证返回列表的类型与可修改性、需要可修改列表时用 `toCollection(ArrayList::new)`。
    **依据**：`Collection` Javadoc（Java 11 `toArray(IntFunction)`）、`Stream.toList()` Javadoc（Java 16）、`Collectors.toList()` Javadoc。
