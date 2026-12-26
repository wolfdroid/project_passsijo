/**
 * Reads the text of a PDF made by PDFKit, page by page, so tests can check what a document says.
 *
 * PDFKit writes each page as one deflated content stream, and each line of text as a TJ operator
 * with hex strings split by kerning numbers: [<48616c> 20 <616d616e>] TJ. This helper inflates each
 * stream and joins the hex pieces of each TJ, one line per operator. It only understands PDFKit's
 * own output with the built-in fonts, which is all the tests need.
 */
import { inflateSync } from 'node:zlib';

/** @returns {string[]} the text of each page, lines joined with "\n" */
export function pageTexts(pdf) {
  const raw = pdf.toString('latin1');
  const pages = [];
  // PDFKit always writes a bare "\n" here; a "\r" before it is the last byte of the data.
  for (const match of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let content;
    try {
      content = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
    } catch {
      continue; // not a deflated stream (for example a font)
    }
    if (!/\bTJ\b/.test(content)) continue;
    const lines = [...content.matchAll(/\[([^\]]*)\]\s*TJ/g)].map((op) =>
      [...op[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((hex) => Buffer.from(hex[1], 'hex').toString('latin1')).join(''),
    );
    pages.push(lines.join('\n'));
  }
  return pages;
}
