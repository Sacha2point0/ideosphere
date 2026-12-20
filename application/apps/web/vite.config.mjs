import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Bundle the redistribution notices with the self-hosted web fonts.
export default defineConfig({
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
