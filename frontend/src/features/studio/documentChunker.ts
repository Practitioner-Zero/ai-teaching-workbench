export interface DraftKnowledgeChunk {
  id: string
  title: string
  content: string
  selected: boolean
}

export interface ChunkOptions {
  documentName: string
  maxChunkChars: number
  overlapChars: number
}

const MAX_TITLE_CHARS = 120
const MAX_CONTENT_CHARS = 1950
const MAX_CHUNKS = 50

function normalizeNewlines(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim()
}

function cleanDocBaseName(name: string): string {
  return name.replace(/\.(md|markdown|txt|csv|json|pdf|docx|xlsx|png|jpg|jpeg|webp|bmp)$/i, '').trim() || '导入文档'
}

function buildChunkTitle(docBase: string, heading: string | undefined, partIndex: number, totalParts: number): string {
  const prefix = heading ? `${docBase} · ${heading}` : docBase
  const suffix = totalParts > 1 ? `（${partIndex}/${totalParts}）` : ''
  const maxPrefix = MAX_TITLE_CHARS - suffix.length
  const trimmedPrefix = prefix.length > maxPrefix ? prefix.slice(0, Math.max(1, maxPrefix - 1)) + '…' : prefix
  return `${trimmedPrefix}${suffix}`
}

function isTableSeparatorLine(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim())
}

function isTableRowLine(line: string): boolean {
  const t = line.trim()
  return t.startsWith('|') && t.endsWith('|') && t.length > 2
}

/**
 * Splits a Markdown table by rows while ALWAYS repeating the header + separator row
 * on every split chunk so RAG retrieval never loses column semantics.
 */
function splitMarkdownTable(tableBlock: string, maxChars: number): string[] {
  const lines = tableBlock.split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length <= 2 || tableBlock.length <= maxChars) return [tableBlock.trim()]

  const headerLines = isTableSeparatorLine(lines[1]) ? lines.slice(0, 2) : [lines[0]]
  const bodyLines = isTableSeparatorLine(lines[1]) ? lines.slice(2) : lines.slice(1)
  const headerText = headerLines.join('\n')
  const safeMax = Math.max(headerText.length + 120, Math.min(maxChars, MAX_CONTENT_CHARS))

  const chunks: string[] = []
  let currentRows: string[] = []
  let currentLen = headerText.length

  for (const row of bodyLines) {
    if (currentRows.length > 0 && currentLen + row.length + 1 > safeMax) {
      chunks.push(`${headerText}\n${currentRows.join('\n')}`)
      currentRows = [row]
      currentLen = headerText.length + row.length + 1
    } else {
      currentRows.push(row)
      currentLen += row.length + 1
    }
  }
  if (currentRows.length > 0) {
    chunks.push(`${headerText}\n${currentRows.join('\n')}`)
  }
  return chunks
}

function splitParagraphToWindows(text: string, maxChars: number, overlapChars: number): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.length <= maxChars) return [clean]

  const safeMax = Math.max(180, Math.min(maxChars, MAX_CONTENT_CHARS))
  const safeOverlap = Math.max(0, Math.min(overlapChars, Math.floor(safeMax / 3)))
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)

  const windows: string[] = []
  let buffer = ''

  const pushOversized = (segment: string) => {
    let cursor = 0
    while (cursor < segment.length) {
      let end = Math.min(segment.length, cursor + safeMax)
      if (end < segment.length) {
        const slice = segment.slice(cursor, end)
        const breakIdx = Math.max(
          slice.lastIndexOf('。'),
          slice.lastIndexOf('；'),
          slice.lastIndexOf('！'),
          slice.lastIndexOf('？'),
          slice.lastIndexOf('\n'),
          slice.lastIndexOf('. '),
        )
        if (breakIdx > safeMax * 0.45) {
          end = cursor + breakIdx + 1
        }
      }
      const piece = segment.slice(cursor, end).trim()
      if (piece) windows.push(piece)
      if (end >= segment.length) break
      cursor = Math.max(cursor + 1, end - safeOverlap)
    }
  }

  for (const para of paragraphs) {
    const paraLines = para.split('\n').map((l) => l.trim()).filter(Boolean)
    const isTable = paraLines.length >= 2 && isTableRowLine(paraLines[0]) && isTableSeparatorLine(paraLines[1])

    if (isTable) {
      if (buffer.trim()) {
        windows.push(buffer.trim())
        buffer = ''
      }
      windows.push(...splitMarkdownTable(para, safeMax))
      continue
    }

    if (para.length > safeMax) {
      if (buffer.trim()) {
        windows.push(buffer.trim())
        buffer = ''
      }
      pushOversized(para)
      continue
    }
    const candidate = buffer ? `${buffer}\n\n${para}` : para
    if (candidate.length <= safeMax) {
      buffer = candidate
    } else {
      if (buffer.trim()) windows.push(buffer.trim())
      const tail = safeOverlap > 0 && buffer.length > safeOverlap
        ? buffer.slice(buffer.length - safeOverlap).trim()
        : ''
      buffer = tail && tail.length + para.length + 2 <= safeMax ? `${tail}\n\n${para}` : para
    }
  }
  if (buffer.trim()) windows.push(buffer.trim())
  return windows
}

/**
 * Splits a Markdown / plain-text / parsed office/PDF/OCR document into RAG-ready chunks.
 * Respects Markdown headings (`#`..`####`) and preserves table headers across split chunks.
 */
export function chunkDocumentText(rawText: string, options: ChunkOptions): DraftKnowledgeChunk[] {
  const text = normalizeNewlines(rawText)
  if (!text) return []

  const docBase = cleanDocBaseName(options.documentName)
  const maxChars = Math.max(200, Math.min(options.maxChunkChars, MAX_CONTENT_CHARS))
  const overlapChars = Math.max(0, Math.min(options.overlapChars, Math.floor(maxChars / 3)))

  const lines = text.split('\n')
  const sections: Array<{ heading?: string; body: string }> = []
  let currentHeading: string | undefined
  let currentLines: string[] = []

  const flushSection = () => {
    const body = currentLines.join('\n').trim()
    if (body) sections.push({ heading: currentHeading, body })
    currentLines = []
  }

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+?)\s*#*$/)
    if (headingMatch) {
      flushSection()
      currentHeading = headingMatch[1].trim()
    } else {
      currentLines.push(line)
    }
  }
  flushSection()

  const chunks: DraftKnowledgeChunk[] = []
  for (const section of sections) {
    const pieces = splitParagraphToWindows(section.body, maxChars, overlapChars)
    pieces.forEach((piece, idx) => {
      if (chunks.length >= MAX_CHUNKS) return
      chunks.push({
        id: `chunk-${chunks.length + 1}-${Date.now()}`,
        title: buildChunkTitle(docBase, section.heading, idx + 1, pieces.length),
        content: piece.slice(0, MAX_CONTENT_CHARS),
        selected: true,
      })
    })
  }

  return chunks
}
