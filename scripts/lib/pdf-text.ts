import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Plain text of a PDF, one line per text run that ends a line. Throws for scans with no text layer. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
  }
  await task.destroy();
  const text = pages.join("\n");
  if (text.replace(/\s/g, "").length < 200) throw new Error("PDF has no text layer");
  return text;
}
