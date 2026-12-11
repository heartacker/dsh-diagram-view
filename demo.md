# 能力演示

每一格都是最小可运行示例。在 DSH 中预览本文件即可看到全部渲染效果。

> [!TIP]
> 预览顶部的粘性导出条可以把整份文档带走：**⤓ HTML** 下载单文件快照（图表内嵌、离线可看），**⎙ PDF** 调起打印对话框选「另存为 PDF」。

## mermaid

```mermaid
graph TD
A --> B --> C
```

## echarts

```echarts
{ xAxis: { data: ['一', '二', '三'] }, yAxis: {}, series: [{ type: 'bar', data: [5, 12, 8] }] }
```

## wavedrom

```wavedrom
{ signal: [{ name: 'clk', wave: 'p...' }, { name: 'data', wave: 'x345x..', data: 'ABCD' }] }
```

## dot

```dot
digraph { a -> b -> c; a -> c }
```

## markmap

```markmap
# 主题
## 左
## 右
### 细节
```

## abc

```abc
X:1
M:4/4
L:1/4
K:G
| GABc | d4 |]
```

## smiles

```smiles
CCO
```

## math

```math
E = mc^2
```

## callout

```callout NOTE
一行说明就够。
```

## plantuml（默认源码，点「预览」出图）

```plantuml
@startuml
Bob -> Alice : hi
@enduml
```

## 语法糖（预览自动转写）

GitHub 原生写法，预览里同享上面的管线：

> [!TIP]
> 引用块提示。

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$
