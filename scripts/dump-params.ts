/** DEFAULT_PARAMS → data/seed/params.default.yaml (insan tarafından okunur kopya). */
import { writeFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { DEFAULT_PARAMS } from "../lib/engine/params";

const header = `# Kiler — öneri motoru ve uyarı kurallarının varsayılan katsayıları (SPEC §6, §7)
# Bu dosya lib/engine/params.ts içindeki DEFAULT_PARAMS'tan üretilir: pnpm params:dump
# Değerler yaklaşık ve ayarlanabilirdir; hane ayarlarında (Ayarlar → Katsayılar) üstüne yazılabilir.
`;
const out = path.resolve(process.cwd(), "data/seed/params.default.yaml");
writeFileSync(out, header + YAML.stringify(DEFAULT_PARAMS));
console.log("yazıldı:", out);
