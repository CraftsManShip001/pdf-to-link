import { notFound } from "next/navigation";
import PdfViewer from "../PdfViewer";
import { findPdf } from "../lib/pdfs";

export const dynamic = "force-dynamic";

export default async function DocPage({
  params,
}: {
  params: { slug: string };
}) {
  const slug = decodeURIComponent(params.slug);
  const pdf = await findPdf(slug);
  if (!pdf) notFound();
  return <PdfViewer file={pdf.file} docSlug={pdf.slug} />;
}
