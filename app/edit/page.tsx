import EditConsole from "../EditConsole";
import { listPdfs } from "../lib/pdfs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function EditPage() {
  const initial = await listPdfs();
  const token = process.env.UPLOAD_TOKEN || process.env.STATS_PASSWORD || "";
  const blobConfigured = !!process.env.BLOB_READ_WRITE_TOKEN;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
  return (
    <EditConsole
      initial={initial}
      token={token}
      siteUrl={siteUrl}
      blobConfigured={blobConfigured}
    />
  );
}
