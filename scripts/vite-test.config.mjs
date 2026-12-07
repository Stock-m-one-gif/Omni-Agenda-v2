// Keep regression tests independent of the application dev-server plugins.
import { fileURLToPath } from "node:url";
export default { resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } } };
