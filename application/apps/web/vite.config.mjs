import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Bundle the redistribution notices with the self-hosted web fonts.
export default defineConfig({
  // Keep even small font subsets on the same origin under the strict content policy.
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      input: ["index.html", "deroule.html"].map((name) => fileURLToPath(new URL(name, import.meta.url))),
    },
  },
  plugins: [
    {
      name: "font-licenses",
      generateBundle() {
        const families = [
          "@fontsource/anton",
          "@fontsource-variable/dm-sans",
          "@fontsource-variable/manrope",
          "@fontsource-variable/fraunces",
        ];
        const source = families
          .map((name) => name + "\n" + readFileSync("node_modules/" + name + "/LICENSE", "utf8"))
          .join("\n\n");
        this.emitFile({ type: "asset", fileName: "font-licenses.txt", source });
      },
    },
  ],
});
