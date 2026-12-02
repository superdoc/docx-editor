import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(HERE, '../public/fixtures');

const PLAIN_FIXTURES = [
  {
    fileName: 'formatting-sample.docx',
    paragraphs: [
      'Select this sentence and press the Bold button above.',
      'The button is part of this documentation page, not part of SuperDoc. It reads whether it can run from the editor, and runs through it.',
      'Everything else here — the page, the text, the selection you just made — is SuperDoc rendering a real DOCX file.',
    ],
  },
  {
    fileName: 'document-modes.docx',
    paragraphs: ['Notice period', 'Either party may end this agreement by giving 30 days’ written notice.'],
  },
  {
    fileName: 'context-menu-sample.docx',
    paragraphs: ['Context menu', 'Select this sentence, then right-click it to open the document menu.'],
  },
];

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

const COMMENT_CONTENT_TYPES = CONTENT_TYPES.replace(
  '</Types>',
  '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>',
);

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

const COMMENT_DOCUMENT_RELS = DOCUMENT_RELS.replace(
  '</Relationships>',
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>',
);

const HYPERLINKS_DOCUMENT_RELS = DOCUMENT_RELS.replace(
  '</Relationships>',
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://docs.superdoc.dev/" TargetMode="External"/></Relationships>',
);

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;

const SEARCH_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;

const COMPACT_WORKFLOW_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const paragraph = (text: string): string => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

const plainParagraph = (text: string): string => `<w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p>`;

const heading = (text: string): string =>
  `<w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr><w:t>${escapeXml(text)}</w:t></w:r></w:p>`;

const commentParagraph = (id: number, before: string, target: string, after: string): string =>
  `<w:p><w:r><w:t xml:space="preserve">${escapeXml(before)}</w:t></w:r><w:commentRangeStart w:id="${id}"/><w:r><w:t>${escapeXml(target)}</w:t></w:r><w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r><w:r><w:t>${escapeXml(after)}</w:t></w:r></w:p>`;

const trackedInsertion = (id: number, author: string, date: string, text: string): string =>
  `<w:ins w:id="${id}" w:author="${escapeXml(author)}" w:date="${date}"><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:ins>`;

const trackedDeletion = (text: string, id = 0, author = 'SuperDoc Test User', date = '2025-01-15T00:00:00Z') =>
  `<w:del w:id="${id}" w:author="${escapeXml(author)}" w:date="${date}"><w:r><w:delText xml:space="preserve">${escapeXml(text)}</w:delText></w:r></w:del>`;

const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

const TRACKED_REVIEW_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${heading(
  'Service agreement',
)}<w:p><w:r><w:t xml:space="preserve">Either party may end this agreement by giving </w:t></w:r>${trackedDeletion(
  '30',
  1,
  'Alex Rivera',
  '2026-08-15T12:00:00Z',
)}${trackedInsertion(2, 'Alex Rivera', '2026-08-15T12:00:00Z', '60')}<w:r><w:t xml:space="preserve"> days’ written notice.</w:t></w:r></w:p>${paragraph(
  'The confidentiality obligations continue after this agreement ends.',
)}<w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const LOCALIZATION_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${heading(
  'Service agreement',
)}<w:p><w:r><w:t xml:space="preserve">Either party may end this agreement by giving </w:t></w:r>${trackedDeletion(
  '30',
  1,
  'Alex Rivera',
  '2026-08-15T12:00:00Z',
)}${trackedInsertion(2, 'Alex Rivera', '2026-08-15T12:00:00Z', '60')}<w:r><w:t xml:space="preserve"> days’ written notice.</w:t></w:r></w:p>${commentParagraph(
  0,
  'The ',
  'confidentiality obligations',
  ' continue after this agreement ends.',
)}<w:sectPr><w:pgSz w:w="5760" w:h="4320"/><w:pgMar w:top="540" w:right="540" w:bottom="540" w:left="540" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const LOCALIZATION_COMMENTS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:comment w:id="0" w:author="Jamie Chen" w:initials="JC" w:date="2026-11-24T14:02:00Z"><w:p w14:paraId="00000002"><w:r><w:t>Should this survive for five years?</w:t></w:r></w:p></w:comment></w:comments>`;

const documentXml = (paragraphs: readonly string[]): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
  .map(paragraph)
  .join(
    '',
  )}<w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const COMMENTS_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Project schedule</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">The final delivery date is </w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t>September 30, 2026</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="0"/></w:r><w:r><w:t>.</w:t></w:r></w:p><w:p><w:r><w:t>Select another phrase to start a new thread.</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const COMMENTS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:comment w:id="0" w:author="SuperDoc Test User" w:initials="ST" w:date="2025-01-15T00:00:00Z"><w:p w14:paraId="00000001"><w:r><w:t>Does this match the signed schedule?</w:t></w:r></w:p></w:comment></w:comments>`;

const CUSTOM_COMMENTS_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${heading(
  'Project kickoff',
)}${commentParagraph(0, 'Kickoff date: ', 'January 12, 2027', '.')}${paragraph(
  'Use the comment list to return to this date.',
)}${pageBreak}${heading('Scope review')}${paragraph(
  'Select the approval criteria and add a comment.',
)}${paragraph('This middle page is ready for a new thread.')}${pageBreak}${heading('Final delivery')}${commentParagraph(
  1,
  'Delivery date: ',
  'September 30, 2027',
  '.',
)}${paragraph(
  'Use the other thread to move between the first and final pages.',
)}<w:sectPr><w:pgSz w:w="12240" w:h="7920"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CUSTOM_COMMENTS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="SuperDoc Test User" w:initials="ST" w:date="2025-01-15T00:00:00Z"><w:p><w:r><w:t>Confirm the kickoff date.</w:t></w:r></w:p></w:comment><w:comment w:id="1" w:author="SuperDoc Test User" w:initials="ST" w:date="2025-01-15T00:00:00Z"><w:p><w:r><w:t>Does this match the signed schedule?</w:t></w:r></w:p></w:comment></w:comments>`;

const CUSTOM_TRACK_CHANGES_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${heading(
  'Payment terms',
)}<w:p><w:r><w:t xml:space="preserve">Invoices are due </w:t></w:r>${trackedInsertion(
  1001,
  'Alex Rivera',
  '2026-08-12T09:00:00Z',
  'within 10 business days',
)}<w:r><w:t xml:space="preserve"> after receipt.</w:t></w:r></w:p>${paragraph(
  'Review the inserted payment deadline.',
)}${pageBreak}${heading('Renewal')}<w:p><w:r><w:t xml:space="preserve">The agreement </w:t></w:r>${trackedDeletion(
  'automatically renews for one year',
  1002,
  'Morgan Lee',
  '2026-08-13T14:30:00Z',
)}<w:r><w:t xml:space="preserve"> unless either party gives notice.</w:t></w:r></w:p>${paragraph(
  'Review the deleted renewal term.',
)}${pageBreak}${heading(
  'Travel expenses',
)}<w:p><w:r><w:t xml:space="preserve">Travel expenses require </w:t></w:r>${trackedInsertion(
  1003,
  'Alex Rivera',
  '2026-08-14T11:15:00Z',
  'prior written approval',
)}<w:r><w:t>.</w:t></w:r></w:p>${paragraph(
  'Review the inserted approval requirement.',
)}<w:sectPr><w:pgSz w:w="12240" w:h="7920"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CUSTOM_CONTENT_CONTROLS_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"><w:body>${heading(
  'Agreement details',
)}<w:p><w:r><w:t xml:space="preserve">Client name: </w:t></w:r><w:sdt><w:sdtPr><w:alias w:val="Client name"/><w:tag w:val="client-name"/><w:id w:val="3001"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>Acme Inc.</w:t></w:r></w:sdtContent></w:sdt></w:p>${plainParagraph(
  'Update the client name from the field panel.',
)}${pageBreak}${heading(
  'Review',
)}<w:p><w:sdt><w:sdtPr><w:alias w:val="Review approved"/><w:tag w:val="review-approved"/><w:id w:val="3002"/><w14:checkbox><w14:checked w14:val="0"/><w14:checkedState w14:font="MS Gothic" w14:val="2612"/><w14:uncheckedState w14:font="MS Gothic" w14:val="2610"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:t>☐</w:t></w:r></w:sdtContent></w:sdt><w:r><w:t xml:space="preserve"> Approved for review</w:t></w:r></w:p>${plainParagraph(
  'Use Show in document to move between fields.',
)}<w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CUSTOM_SELECTION_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${heading(
  'Limitation of liability',
)}${paragraph('Neither party’s aggregate liability may exceed the fees Customer paid in the twelve months before the claim.')}${paragraph(
  'Select the cap and choose Ask AI.',
)}${pageBreak}${heading('Term and renewal')}${paragraph(
  'This Agreement renews unless either party gives sixty days’ written notice.',
)}${paragraph(
  'Select the notice to move the prompt.',
)}<w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const SEARCH_PARAGRAPHS = [
  'The Client team opens the project brief and checks every Client name before review begins.',
  'During review, the Client owner compares each client request with the source file. The Client team then replaces outdated terms.',
  'When the Client owner finishes, the Client sponsor reads the final document and confirms that the Client workspace is ready.',
];

const searchParagraph = (text: string, index: number): string => {
  if (index !== 1) return paragraph(text);

  const [before, after] = text.split(' client request');
  return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(before)}</w:t></w:r>${trackedDeletion(' Legacy')}<w:r><w:t xml:space="preserve"> client request${escapeXml(after)}</w:t></w:r></w:p>`;
};

const SEARCH_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${SEARCH_PARAGRAPHS.map(
  (text, index) => `${index === 0 ? '' : pageBreak}${searchParagraph(text, index)}`,
).join(
  '',
)}<w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const HYPERLINKS_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>Hyperlink behavior</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Click </w:t></w:r><w:hyperlink r:id="rId2" w:history="1"><w:r><w:rPr><w:color w:val="1355FF"/><w:u w:val="single"/></w:rPr><w:t>SuperDoc documentation</w:t></w:r></w:hyperlink><w:r><w:t xml:space="preserve"> to try the selected activation behavior.</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CONTENT_CONTROLS_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"><w:body><w:p><w:r><w:t>Content controls</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Client name: </w:t></w:r><w:sdt><w:sdtPr><w:alias w:val="Client name"/><w:tag w:val="client-name"/><w:id w:val="2001"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>Acme Inc.</w:t></w:r></w:sdtContent></w:sdt></w:p><w:p><w:sdt><w:sdtPr><w:alias w:val="Review approved"/><w:tag w:val="review-approved"/><w:id w:val="2002"/><w14:checkbox><w14:checked w14:val="0"/><w14:checkedState w14:font="MS Gothic" w14:val="2612"/><w14:uncheckedState w14:font="MS Gothic" w14:val="2610"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:t>☐</w:t></w:r></w:sdtContent></w:sdt><w:r><w:t xml:space="preserve"> Approved for review</w:t></w:r></w:p><w:p><w:r><w:t>Click either field to inspect its DOCX metadata.</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CLAUSE_LIBRARY_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Confidentiality</w:t></w:r></w:p><w:sdt><w:sdtPr><w:alias w:val="Confidentiality clause"/><w:tag w:val="agreement.confidentiality"/><w:id w:val="2601"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Each party must protect the other party's confidential information and use it only to perform this agreement.</w:t></w:r></w:p></w:sdtContent></w:sdt><w:p><w:r><w:t>These obligations survive termination for three years.</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="6480"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;

const CORE_PROPERTIES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title></dc:title><dc:subject></dc:subject><dc:creator></dc:creator><cp:keywords></cp:keywords><dc:description></dc:description><cp:lastModifiedBy></cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2025-01-15T00:00:00Z</dcterms:modified><cp:category></cp:category></cp:coreProperties>`;

const appProperties = (paragraphCount: number): string => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>SuperDoc</Application><Company></Company><Manager></Manager><Template></Template><Paragraphs>${paragraphCount}</Paragraphs></Properties>`;

async function writeDocx(fileName: string, parts: ReadonlyArray<readonly [string, string]>): Promise<void> {
  const zip = new JSZip();
  for (const [name, content] of parts) {
    zip.file(name, content, { createFolders: false, date: new Date('2025-01-15T00:00:00Z') });
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const out = path.join(FIXTURES_DIR, fileName);
  await writeFile(out, buffer);
  console.log(`Wrote ${path.relative(process.cwd(), out)} (${buffer.length} bytes).`);
}

for (const fixture of PLAIN_FIXTURES) {
  await writeDocx(fixture.fileName, [
    ['[Content_Types].xml', CONTENT_TYPES],
    ['_rels/.rels', ROOT_RELS],
    ['word/document.xml', documentXml(fixture.paragraphs)],
    ['word/_rels/document.xml.rels', DOCUMENT_RELS],
    ['word/styles.xml', STYLES],
    ['docProps/core.xml', CORE_PROPERTIES],
    ['docProps/app.xml', appProperties(fixture.paragraphs.length)],
  ]);
}

await writeDocx('comments-sample.docx', [
  ['[Content_Types].xml', COMMENT_CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', COMMENTS_DOCUMENT],
  ['word/_rels/document.xml.rels', COMMENT_DOCUMENT_RELS],
  ['word/styles.xml', STYLES],
  ['word/comments.xml', COMMENTS_XML],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(3)],
]);

await writeDocx('tracked-review.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', TRACKED_REVIEW_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(3)],
]);

await writeDocx('localization-sample.docx', [
  ['[Content_Types].xml', COMMENT_CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', LOCALIZATION_DOCUMENT],
  ['word/_rels/document.xml.rels', COMMENT_DOCUMENT_RELS],
  ['word/styles.xml', COMPACT_WORKFLOW_STYLES],
  ['word/comments.xml', LOCALIZATION_COMMENTS_XML],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(3)],
]);

await writeDocx('custom-comments-workflow.docx', [
  ['[Content_Types].xml', COMMENT_CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CUSTOM_COMMENTS_DOCUMENT],
  ['word/_rels/document.xml.rels', COMMENT_DOCUMENT_RELS],
  ['word/styles.xml', COMPACT_WORKFLOW_STYLES],
  ['word/comments.xml', CUSTOM_COMMENTS_XML],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(11)],
]);

await writeDocx('custom-track-changes-workflow.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CUSTOM_TRACK_CHANGES_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', COMPACT_WORKFLOW_STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(11)],
]);

await writeDocx('custom-content-controls-workflow.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CUSTOM_CONTENT_CONTROLS_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', COMPACT_WORKFLOW_STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(7)],
]);

await writeDocx('custom-selection-workflow.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CUSTOM_SELECTION_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', COMPACT_WORKFLOW_STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(7)],
]);

await writeDocx('search-sample.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', SEARCH_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', SEARCH_STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(SEARCH_PARAGRAPHS.length)],
]);

await writeDocx('hyperlinks-sample.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', HYPERLINKS_DOCUMENT],
  ['word/_rels/document.xml.rels', HYPERLINKS_DOCUMENT_RELS],
  ['word/styles.xml', STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(2)],
]);

await writeDocx('content-controls-sample.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CONTENT_CONTROLS_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(4)],
]);

await writeDocx('clause-library-sample.docx', [
  ['[Content_Types].xml', CONTENT_TYPES],
  ['_rels/.rels', ROOT_RELS],
  ['word/document.xml', CLAUSE_LIBRARY_DOCUMENT],
  ['word/_rels/document.xml.rels', DOCUMENT_RELS],
  ['word/styles.xml', STYLES],
  ['docProps/core.xml', CORE_PROPERTIES],
  ['docProps/app.xml', appProperties(3)],
]);
