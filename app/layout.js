export const metadata = {
  title: "基于 Next.js 的社区人员信息管理系统",
  description: "社区居民档案、走访诉求、关怀任务和活动管理工作台"
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <head>
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
