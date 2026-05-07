# 基于 Next.js 的社区人员信息管理系统

一个轻量级社区人员信息管理系统，包含管理员登录、居民档案、家庭住户、网格走访、民生诉求、关怀任务、社区活动和数据看板。

## 默认管理员

```text
账号：admin
密码：admin123
```

## 技术栈

- Next.js App Router
- React
- Node.js Route Handler
- 本地 JSON 数据文件：`data/db.json`

## 运行方式

首次运行先安装依赖：

```bash
npm install
```

开发模式：

```bash
npm run dev
```

生产构建与启动：

```bash
npm run build
npm start
```

启动后访问：

```text
http://localhost:3000
```

## 校验

```bash
npm run check
```

## 项目结构

```text
app/page.js                  Next.js 首页，承载现有管理端页面
app/layout.js                全局布局与样式入口
app/api/[...segments]/route.js Next.js API 路由入口
src/community-api.js         登录会话、数据读写与业务 API
data/db.json                 示例数据与运行时数据
public/index.html            现有页面模板
public/styles.css            界面样式
public/app.js                前端交互逻辑
```
