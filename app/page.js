import fs from "node:fs";
import path from "node:path";
import Script from "next/script";

export default function HomePage() {
  const html = fs.readFileSync(path.join(process.cwd(), "public", "index.html"), "utf8");
  const body = html
    .match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1]
    .replace(/<script\s+src="\/app\.js"><\/script>/i, "") || "";

  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: body }} />
      <Script src="/app.js" strategy="afterInteractive" />
    </>
  );
}
