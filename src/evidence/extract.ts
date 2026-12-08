import { getDocument, OPS } from 'unpdf/pdfjs';
import { EvidenceStorageError, readEvidenceFile, type EvidenceRequestContext } from '../shared/storage/evidence';

export interface EvidencePage {
  document_id: string;
  page: number;
  text: string;
  status: 'text' | 'empty' | 'needs_ocr' | 'error';
}

interface ExtractionError {
  stage: 'file_read' | 'pdf_parse';
  document_id: string;
  page?: number;
  code: string;
  message: string;
}

interface ExtractionResult {
  pages: EvidencePage[];
  errors: ExtractionError[];
}

const imageOperators = new Set([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
  OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat,
  OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup,
]);

/** Extract physical pages in order. A failed page keeps its position. */
export async function extractEvidencePdf(documentId: string, bytes: ArrayBuffer): Promise<ExtractionResult> {
  const pages: EvidencePage[] = [];
  const errors: ExtractionError[] = [];
  let task: ReturnType<typeof getDocument> | undefined;
  try {
    task = getDocument({ data: new Uint8Array(bytes), useWasm: false, stopAtErrors: true });
    const pdf = await task.promise;
    for (let number = 1; number <= pdf.numPages; number++) {
      const result: EvidencePage = { document_id: documentId, page: number, text: '', status: 'error' };
      pages.push(result);
      try {
        const page = await pdf.getPage(number);
        try {
          const content = await page.getTextContent();
          result.text = content.items.map(item =>
            'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
          if (result.text) {
            result.status = 'text';
          } else {
            const ops = await page.getOperatorList();
            result.status = ops.fnArray.some(op => imageOperators.has(op) || op === OPS.constructPath)
              ? 'needs_ocr' : 'empty';
          }
        } finally {
          page.cleanup();
        }
      } catch {
        errors.push({ stage: 'pdf_parse', document_id: documentId, page: number,
          code: 'PAGE_EXTRACTION_FAILED', message: '페이지를 추출하지 못했습니다.' });
      }
    }
  } catch {
    errors.push({ stage: 'pdf_parse', document_id: documentId,
      code: 'PDF_PARSE_FAILED', message: 'PDF 문서를 열지 못했습니다.' });
  } finally {
    await task?.destroy();
  }
  return { pages, errors };
}

/** The caller passes file IDs from a validated verification request. */
export async function extractEvidenceFiles(bucket: R2Bucket, fileIds: string[], context: EvidenceRequestContext) {
  const result: ExtractionResult = { pages: [], errors: [] };
  for (const documentId of fileIds) {
    let bytes: ArrayBuffer;
    try {
      bytes = await readEvidenceFile(bucket, documentId, context);
    } catch (error) {
      if (!(error instanceof EvidenceStorageError)) throw error;
      result.errors.push({ stage: 'file_read', document_id: documentId, code: error.code, message: error.message });
      continue;
    }
    const document = await extractEvidencePdf(documentId, bytes);
    for (const page of document.pages) result.pages.push(page);
    for (const error of document.errors) result.errors.push(error);
  }
  return result;
}
