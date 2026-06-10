import PdfViewer from "./PdfViewer";
import { defaultPdf } from "./lib/pdfs";

export const dynamic = "force-dynamic";

const emptyStyle = {
  height: "100dvh",
  display: "grid",
  placeItems: "center",
  color: "#ddd",
  textAlign: "center" as const,
  padding: 24,
};

export default async function Home() {
  const pdf = await defaultPdf();

  if (!pdf) {
    return (
      <main style={emptyStyle}>
        <div>
          <p style={{ fontSize: 18, marginBottom: 8 }}>표시할 PDF가 없습니다.</p>
          <p style={{ opacity: 0.7, fontSize: 14 }}>
            <code>/edit</code> 에서 업로드하거나 <code>public/pdfs/</code> 에 파일을
            넣으세요.
          </p>
        </div>
      </main>
    );
  }

  return <PdfViewer file={pdf.file} docSlug={pdf.slug} />;
}
