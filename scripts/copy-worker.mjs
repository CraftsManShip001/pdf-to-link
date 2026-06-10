// pdf.js 워커를 public/ 으로 복사한다 (react-pdf 가 별도 워커 파일을 필요로 함).
// dev/build 전에 자동 실행된다.
import { copyFileSync, mkdirSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs");
const destDir = join(root, "public");
const dest = join(destDir, "pdf.worker.min.mjs");

try {
  mkdirSync(destDir, { recursive: true });
  copyFileSync(src, dest);
  console.log("✓ pdf.worker.min.mjs → public/");
} catch (e) {
  console.error("pdf 워커 복사 실패:", e.message);
  process.exit(1);
}
