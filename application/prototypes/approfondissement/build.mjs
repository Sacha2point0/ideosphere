import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const modules = "../../node_modules/";
const script = (
  await build({
    absWorkingDir: process.cwd(),
    entryPoints: ["index.tsx"],
    bundle: true,
    outfile: "demo.js",
    loader: { ".css": "empty" },
    write: false,
    minify: true,
    jsx: "automatic",
    target: ["safari16", "chrome110"],
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const fonts = ["@fontsource-variable/dm-sans", "@fontsource/anton"];
const css =
  [
    "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2",
    "@fontsource/anton/files/anton-latin-400-normal.woff2",
  ]
    .map(
      (file, i) =>
        `@font-face{font-family:"${i ? "Anton" : "DM Sans Variable"}";font-weight:${i ? "400" : "100 1000"};src:url(data:font/woff2;base64,${readFileSync(modules + file).toString("base64")})}`,
    )
    .join("") + readFileSync("style.css", "utf8");
const notices = [...fonts, "react", "react-dom", "lucide-react"]
  .map((f) => readFileSync(modules + f + "/LICENSE", "utf8"))
  .join("\n");
const dir = "../../../Telechargements/";
mkdirSync(dir, { recursive: true });
writeFileSync(
  dir + "Ideosphere-Approfondissement.html",
  `<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Approfondissement · Idéosphère</title><style>${css}</style></head><body><div id="root"></div><script>${script.replace(/<\/script/gi, "<\\/script")}</script><!-- ${notices.replaceAll("--", "—")} --></body></html>`,
);
