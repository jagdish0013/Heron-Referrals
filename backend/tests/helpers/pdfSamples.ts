function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildTextPdfBuffer(lines: string[], paddingBytes = 0): Buffer {
  const streamLines = ['BT', '/F1 11 Tf', '50 760 Td', '14 TL'];
  lines.forEach((line, index) => {
    const escaped = escapePdfLiteral(line);
    if (index === 0) {
      streamLines.push(`(${escaped}) Tj`);
    } else {
      streamLines.push(`T* (${escaped}) Tj`);
    }
  });
  streamLines.push('ET');
  if (paddingBytes > 0) {
    streamLines.push(`% ${'A'.repeat(paddingBytes)}`);
  }

  const contentStream = streamLines.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${String(Buffer.byteLength(contentStream, 'latin1'))} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'latin1');
  let xref = `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'latin1');
}

export function buildEmptyPagePdfBuffer(): Buffer {
  return buildTextPdfBuffer([]);
}
