import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Cpu,
  FileUp,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { knowledgeRuleApi, knowledgeStudioApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { queryKeys } from '../../api/queryKeys'
import type { KnowledgeIndexItemStatus, KnowledgeRule, KnowledgeSearchTestResult } from '../../api/types'
import { EmptyState, ErrorState, LoadingState } from '../../components/AsyncStates'
import { BottomSheet } from '../../components/BottomSheet'
import { Field, TextArea, TextInput } from '../../components/FormControls'
import { Header } from '../../components/Shell'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { chunkDocumentText, type DraftKnowledgeChunk } from '../studio/documentChunker'

type ModuleTab = 'library' | 'import' | 'search'
type LibraryFilter = 'ALL' | 'ACTIVE' | 'INACTIVE' | 'AGENT'

const SAMPLE_QUERIES = [
  '学生临时请假怎么补课？',
  '取消课程怎么算课时？',
  '周末排课有什么约定？',
]

export function KnowledgeRulesPage() {
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()

  const [tab, setTab] = useState<ModuleTab>('library')
  const [filter, setFilter] = useState<LibraryFilter>('ALL')
  const [keyword, setKeyword] = useState('')
  const [editing, setEditing] = useState<KnowledgeRule | null | undefined>(undefined)
  const [toast, setToast] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  // Document importer state
  const [docName, setDocName] = useState('')
  const [rawDocText, setRawDocText] = useState('')
  const [maxChunkChars, setMaxChunkChars] = useState(650)
  const [overlapChars, setOverlapChars] = useState(80)
  const [draftChunks, setDraftChunks] = useState<DraftKnowledgeChunk[]>([])
  const [visionMode, setVisionMode] = useState<'vlm' | 'ocr'>('vlm')
  const [parsingFile, setParsingFile] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Search debugger state
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResult, setSearchResult] = useState<KnowledgeSearchTestResult | null>(null)

  const rulesQuery = useQuery({
    queryKey: workspaceId ? queryKeys.knowledgeRules(workspaceId) : ['knowledge-rules', 'empty'],
    queryFn: () => knowledgeRuleApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })

  const statusQuery = useQuery({
    queryKey: ['workspace', workspaceId, 'knowledge-studio-status'],
    queryFn: () => knowledgeStudioApi.status(workspaceId!),
    enabled: Boolean(workspaceId),
    retry: false,
  })

  function showToast(tone: 'ok' | 'err', text: string) {
    setToast({ tone, text })
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current))
    }, 3400)
  }

  async function refreshAll() {
    if (!workspaceId) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.knowledgeRules(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'knowledge-studio-status'] }),
    ])
  }

  useEffect(() => {
    if (!rawDocText.trim()) {
      setDraftChunks([])
      return
    }
    setDraftChunks(chunkDocumentText(rawDocText, {
      documentName: docName || '导入文档',
      maxChunkChars,
      overlapChars,
    }))
  }, [rawDocText, docName, maxChunkChars, overlapChars])

  const syncMutation = useMutation({
    mutationFn: async () => {
      if (!workspaceId) throw new Error('未选择工作区')
      return knowledgeStudioApi.sync(workspaceId)
    },
    onSuccess: async (res) => {
      await statusQuery.refetch()
      if (res.mode === 'LEXICAL_ONLY') {
        showToast('ok', `已刷新，${res.totalActiveCount} 条备忘随时可查`)
      } else {
        showToast('ok', `记忆已更新：新记住 ${res.syncedCount} 条，已有 ${res.alreadyIndexedCount} 条`)
      }
    },
    onError: (err) => showToast('err', getRequestError(err).message),
  })

  const batchImportMutation = useMutation({
    mutationFn: async () => {
      if (!workspaceId) throw new Error('未选择工作区')
      const chosen = draftChunks.filter((c) => c.selected && c.title.trim() && c.content.trim())
      if (!chosen.length) throw new Error('请至少勾选一条有效切片')
      const created = await knowledgeRuleApi.createBatch(
        workspaceId,
        chosen.map((c) => ({ title: c.title.trim(), content: c.content.trim() })),
      )
      let syncNote = ''
      if (statusQuery.data?.semanticEnabled) {
        try {
          const synced = await knowledgeStudioApi.sync(workspaceId)
          syncNote = `，已同步向量 ${synced.syncedCount} 条`
        } catch {
          syncNote = '（可稍后点击同步向量）'
        }
      }
      return { count: created.length, syncNote }
    },
    onSuccess: async ({ count, syncNote }) => {
      setRawDocText('')
      setDocName('')
      setDraftChunks([])
      await refreshAll()
      setTab('library')
      showToast('ok', `已导入 ${count} 条知识切片${syncNote}`)
    },
    onError: (err) => showToast('err', getRequestError(err).message),
  })

  const searchMutation = useMutation({
    mutationFn: async (q: string) => {
      if (!workspaceId) throw new Error('未选择工作区')
      const trimmed = q.trim()
      if (!trimmed) throw new Error('请输入要测试的问题')
      return knowledgeStudioApi.search(workspaceId, trimmed)
    },
    onSuccess: (res) => setSearchResult(res),
    onError: (err) => showToast('err', getRequestError(err).message),
  })

  const rules = rulesQuery.data ?? []
  const indexByRuleId = useMemo(() => {
    const map = new Map<string, KnowledgeIndexItemStatus>()
    for (const item of statusQuery.data?.items ?? []) map.set(item.ruleId, item)
    return map
  }, [statusQuery.data])

  const filteredRules = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return rules.filter((rule) => {
      if (filter === 'ACTIVE' && rule.status !== 'ACTIVE') return false
      if (filter === 'INACTIVE' && rule.status !== 'INACTIVE') return false
      if (filter === 'AGENT' && rule.source !== 'AGENT') return false
      if (q && !rule.title.toLowerCase().includes(q) && !rule.content.toLowerCase().includes(q)) return false
      return true
    })
  }, [rules, filter, keyword])

  if (!workspaceId) return <ErrorState message="请先创建或连接教师工作区。" />
  if (rulesQuery.isPending) return <LoadingState label="正在读取知识库…" />
  if (rulesQuery.isError) {
    const error = getRequestError(rulesQuery.error)
    return <ErrorState message={error.message} traceId={error.traceId} onRetry={() => rulesQuery.refetch()} />
  }

  const activeRules = rules.filter((item) => item.status === 'ACTIVE')
  const ragStatus = statusQuery.data
  const selectedChunkCount = draftChunks.filter((c) => c.selected).length

  async function fileToBase64(file: File): Promise<string> {
    const buffer = await file.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    let binary = ''
    const chunkSize = 0x8000
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
    }
    return btoa(binary)
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !workspaceId) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const plainTextExts = ['md', 'markdown', 'txt', 'csv', 'json']
    const richExts = ['pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg', 'webp', 'bmp']
    if (!plainTextExts.includes(ext) && !richExts.includes(ext)) {
      showToast('err', '支持 PDF / Word / Excel / 图片截图，以及 .md / .txt / .csv')
      return
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('err', '文件请控制在 15MB 以内')
      return
    }
    if (plainTextExts.includes(ext)) {
      const text = await file.text()
      setDocName(file.name)
      setRawDocText(text)
      showToast('ok', `已读入《${file.name}》，自动拆好了段落`)
      return
    }
    setParsingFile(true)
    try {
      const contentBase64 = await fileToBase64(file)
      const parsed = await knowledgeStudioApi.parseFile(workspaceId, file.name, contentBase64, visionMode)
      if (!parsed.markdown.trim()) {
        showToast('err', '没有从文件里识别出可读内容，请确认图片清晰或 PDF 未加密')
        return
      }
      setDocName(file.name)
      setRawDocText(parsed.markdown)
      const engineHint = parsed.stats.visionEngine?.includes('qwen2.5vl')
        ? '多模态理解完成'
        : parsed.stats.visionEngine?.includes('rapidocr')
          ? 'OCR 识别完成'
          : '解析完成'
      const extras = [
        parsed.stats.tables > 0 ? `${parsed.stats.tables} 张表格` : '',
        parsed.stats.ocrImages > 0 ? `${parsed.stats.ocrImages} 张图表/图片` : '',
      ].filter(Boolean).join('、')
      showToast('ok', `《${file.name}》${engineHint}${extras ? `（含 ${extras}）` : ''}，可微调后入库`)
    } catch (err) {
      showToast('err', getRequestError(err).message)
    } finally {
      setParsingFile(false)
    }
  }

  return (
    <div className="rag-module">
      <Header title="教学知识库" subtitle="存下教务手册与口头约定，助手越聊越懂你" backTo="/settings" />

      {/* 顶部概览与一键更新记忆 */}
      <section className="rag-summary-card" aria-label="知识库状态">
        <div className="rag-summary-metrics">
          <div>
            <span>生效备忘</span>
            <strong>{activeRules.length}<small>/{rules.length}</small></strong>
          </div>
          <div>
            <span>AI 记忆</span>
            <strong>
              {ragStatus?.semanticEnabled
                ? `${ragStatus.indexedCount}/${ragStatus.activeRules}`
                : '随时可查'}
            </strong>
          </div>
          <div>
            <span>查找方式</span>
            <strong>{ragStatus?.mode === 'HYBRID' ? '语义+词' : '关键词'}</strong>
            <small>{ragStatus?.rerankEnabled ? '已开精排' : '实时直达'}</small>
          </div>
        </div>
        <div className="rag-summary-actions">
          <button
            type="button"
            className="rag-sync-pill"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
          >
            <RefreshCw size={13} className={syncMutation.isPending ? 'is-spinning' : ''} aria-hidden="true" />
            <span>{syncMutation.isPending ? '更新中…' : '更新记忆'}</span>
          </button>
          <button
            type="button"
            className="rag-add-pill"
            onClick={() => setEditing(null)}
          >
            <Plus size={14} aria-hidden="true" />
            <span>记一条</span>
          </button>
        </div>
      </section>

      {toast && (
        <div className={`rag-toast ${toast.tone === 'err' ? 'is-error' : 'is-ok'}`} role="status">
          {toast.tone === 'ok' ? <CheckCircle2 size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* 三模块分段切换 */}
      <nav className="rag-tabs" role="tablist" aria-label="知识库功能模块">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'library'}
          className={tab === 'library' ? 'is-active' : ''}
          onClick={() => setTab('library')}
        >
          <span>备忘条目</span>
          <em>{rules.length}</em>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'import'}
          className={tab === 'import' ? 'is-active' : ''}
          onClick={() => setTab('import')}
        >
          <FileUp size={13} aria-hidden="true" />
          <span>导入文档</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'search'}
          className={tab === 'search' ? 'is-active' : ''}
          onClick={() => setTab('search')}
        >
          <Search size={13} aria-hidden="true" />
          <span>问问看</span>
        </button>
      </nav>

      {/* TAB 1: 知识条目管理 */}
      {tab === 'library' && (
        <section className="rag-section">
          <div className="rag-search-bar">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={keyword}
              placeholder="搜一下之前记过的约定…"
              onChange={(event) => setKeyword(event.target.value)}
            />
          </div>

          <div className="rag-filter-row">
            {([
              ['ALL', '全部'],
              ['ACTIVE', '生效中'],
              ['INACTIVE', '已暂停'],
              ['AGENT', '聊出来的'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? 'is-active' : ''}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredRules.length === 0 ? (
            <EmptyState
              title={rules.length === 0 ? '这里还空着呢' : '没搜到相关备忘'}
              description={rules.length === 0
                ? '把请假补课约定、教务手册存进来，下次问小助手就能直接引用给你看。'
                : '换个词搜搜，或者切回「全部」看看。'}
              action={rules.length === 0 ? (
                <button className="primary-button" type="button" onClick={() => setEditing(null)}>记下第一条约定</button>
              ) : undefined}
            />
          ) : (
            <div className="rag-rule-list">
              {filteredRules.map((rule) => {
                const idx = indexByRuleId.get(rule.id)
                return (
                  <button
                    type="button"
                    key={rule.id}
                    className={`rag-rule-card${rule.status !== 'ACTIVE' ? ' is-inactive' : ''}`}
                    onClick={() => setEditing(rule)}
                  >
                    <div className="rag-rule-card-top">
                      <div className="rag-rule-badges">
                        <span className={`rag-badge ${rule.source === 'AGENT' ? 'is-ai' : ''}`}>
                          {rule.source === 'AGENT' ? '聊出来的' : '手记/文档'}
                        </span>
                        <IndexBadge status={idx?.indexStatus ?? (rule.status === 'ACTIVE' ? 'LEXICAL_ONLY' : 'INACTIVE')} />
                      </div>
                      <span className="rag-rule-len">
                        {rule.content.length} 字
                        <ChevronRight size={14} aria-hidden="true" />
                      </span>
                    </div>
                    <b>{rule.title}</b>
                    <p>{rule.content}</p>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: 文档导入与自动切片 */}
      {tab === 'import' && (
        <section className="rag-section">
          <div className="rag-status-switch" style={{ padding: '0 4px' }}>
            <span>图表/图片理解</span>
            <div>
              <button type="button" className={visionMode === 'vlm' ? 'is-active' : ''} onClick={() => setVisionMode('vlm')}>
                多模态读图
              </button>
              <button type="button" className={visionMode === 'ocr' ? 'is-active' : ''} onClick={() => setVisionMode('ocr')}>
                极速 OCR
              </button>
            </div>
          </div>

          <button
            type="button"
            className="rag-upload-zone"
            disabled={parsingFile}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp,.bmp,.md,.markdown,.txt,.csv,.json"
              hidden
              onChange={(event) => void handleFileChange(event)}
            />
            <UploadCloud size={22} strokeWidth={1.7} aria-hidden="true" />
            <b>{parsingFile ? (visionMode === 'vlm' ? '多模态模型正在读图与整理结构…' : '正在快速识别文档与图片文字…') : '挑一份文档或截图传上来'}</b>
            <small>支持 PDF、Word、Excel、图表截图与 .md/.txt；表格自动保表头，图表默认走本地 Qwen2.5-VL 读图</small>
          </button>

          <div className="rag-import-box">
            <label className="rag-field">
              <span>文档名字（方便以后一眼认出来）</span>
              <input
                type="text"
                value={docName}
                maxLength={80}
                placeholder="比如：春季教务与请假补课说明"
                onChange={(event) => setDocName(event.target.value)}
              />
            </label>

            <div className="rag-slider-row">
              <label className="rag-field">
                <span>每段大约：<b>{maxChunkChars}</b> 字</span>
                <input
                  type="range"
                  min={250}
                  max={1600}
                  step={50}
                  value={maxChunkChars}
                  onChange={(event) => setMaxChunkChars(Number(event.target.value))}
                />
              </label>
              <label className="rag-field">
                <span>段间衔接：<b>{overlapChars}</b> 字</span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={20}
                  value={overlapChars}
                  onChange={(event) => setOverlapChars(Number(event.target.value))}
                />
              </label>
            </div>

            <label className="rag-field">
              <span>文档原文</span>
              <textarea
                rows={5}
                value={rawDocText}
                placeholder={'# 请假与补课规定\n学生提前 24 小时请假可调课一次...\n\n# 取消与调课约定\n临时取消课程需在课后记录中注明原因...'}
                onChange={(event) => setRawDocText(event.target.value)}
              />
            </label>
          </div>

          {draftChunks.length > 0 && (
            <div className="rag-chunks-wrap">
              <div className="rag-chunks-bar">
                <span>拆好了 {draftChunks.length} 段（已选 {selectedChunkCount} 段）</span>
                <button
                  type="button"
                  className="rag-add-pill"
                  disabled={selectedChunkCount === 0 || batchImportMutation.isPending}
                  onClick={() => batchImportMutation.mutate()}
                >
                  <Check size={14} aria-hidden="true" />
                  <span>{batchImportMutation.isPending ? '收进知识库…' : `收进这 ${selectedChunkCount} 段`}</span>
                </button>
              </div>

              <div className="rag-chunk-list">
                {draftChunks.map((chunk, idx) => (
                  <div key={chunk.id} className={`rag-chunk-card${chunk.selected ? '' : ' is-unchecked'}`}>
                    <div className="rag-chunk-head">
                      <label>
                        <input
                          type="checkbox"
                          checked={chunk.selected}
                          onChange={(event) => setDraftChunks((prev) =>
                            prev.map((item) => item.id === chunk.id ? { ...item, selected: event.target.checked } : item),
                          )}
                        />
                        <span>第 {idx + 1} 段</span>
                      </label>
                      <small>{chunk.content.length} 字</small>
                    </div>
                    <input
                      type="text"
                      value={chunk.title}
                      maxLength={120}
                      onChange={(event) => setDraftChunks((prev) =>
                        prev.map((item) => item.id === chunk.id ? { ...item, title: event.target.value } : item),
                      )}
                    />
                    <textarea
                      rows={3}
                      value={chunk.content}
                      maxLength={2000}
                      onChange={(event) => setDraftChunks((prev) =>
                        prev.map((item) => item.id === chunk.id ? { ...item, content: event.target.value } : item),
                      )}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: 问问看（召回调试） */}
      {tab === 'search' && (
        <section className="rag-section">
          <form
            className="rag-test-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              searchMutation.mutate(searchQuery)
            }}
          >
            <div className="rag-search-bar">
              <Search size={14} aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                placeholder="试试像平时一样问一句，看助手会翻出哪几条…"
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>
            <button
              type="submit"
              className="rag-add-pill"
              disabled={!searchQuery.trim() || searchMutation.isPending}
            >
              <Cpu size={14} aria-hidden="true" />
              <span>{searchMutation.isPending ? '翻找中…' : '搜搜看'}</span>
            </button>
          </form>

          <div className="rag-sample-pills">
            {SAMPLE_QUERIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setSearchQuery(q)
                  searchMutation.mutate(q)
                }}
              >
                {q}
              </button>
            ))}
          </div>

          {searchResult && (
            <div className="rag-hits-wrap">
              <div className="rag-hits-meta">
                <span>翻出 <b>{searchResult.hits.length}</b> 条相关备忘</span>
                <span>{searchResult.mode === 'HYBRID' ? '语义+关键词' : '关键词查找'}{searchResult.rerankEnabled ? ' · 精排' : ''}</span>
                <span>{searchResult.elapsedMs} ms</span>
              </div>

              {searchResult.hits.length === 0 ? (
                <EmptyState
                  title="这次没翻到相关备忘"
                  description="看看对应的条目是不是被暂停了，或者用更口语的词再补充一条。"
                />
              ) : (
                <div className="rag-hit-list">
                  {searchResult.hits.map((hit) => {
                    const matched = rules.find((r) => r.id === hit.ruleId)
                    return (
                      <article
                        key={hit.ruleId}
                        className="rag-hit-card"
                        onClick={() => { if (matched) setEditing(matched) }}
                      >
                        <div className="rag-hit-top">
                          <span className="rag-hit-rank">最相关 #{hit.rank}</span>
                          <b>{hit.title}</b>
                        </div>
                        <p>{hit.content}</p>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <p className="settings-footnote">
        <ShieldCheck size={14} aria-hidden="true" />
        这里的备忘只帮助手解答和提醒，不会改动你的课酬账单。
      </p>

      <KnowledgeRuleEditor
        workspaceId={workspaceId}
        rule={editing}
        indexInfo={editing ? indexByRuleId.get(editing.id) : undefined}
        onClose={() => setEditing(undefined)}
        onSaved={async (msg) => {
          await refreshAll()
          showToast('ok', msg)
        }}
      />
    </div>
  )
}

function IndexBadge({ status }: { status: KnowledgeIndexItemStatus['indexStatus'] }) {
  switch (status) {
    case 'INDEXED':
      return <span className="rag-badge is-indexed">已记住</span>
    case 'PENDING':
      return <span className="rag-badge is-pending">待同步</span>
    case 'UNAVAILABLE':
      return <span className="rag-badge is-warn">暂不可达</span>
    case 'INACTIVE':
      return <span className="rag-badge is-muted">已暂停</span>
    default:
      return <span className="rag-badge is-lexical">随时可查</span>
  }
}

function KnowledgeRuleEditor({
  workspaceId,
  rule,
  indexInfo,
  onClose,
  onSaved,
}: {
  workspaceId: string
  rule: KnowledgeRule | null | undefined
  indexInfo?: KnowledgeIndexItemStatus
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [formError, setFormError] = useState<string>()

  useEffect(() => {
    setTitle(rule?.title ?? '')
    setContent(rule?.content ?? '')
    setStatus(rule?.status ?? 'ACTIVE')
    setConfirmDelete(false)
    setFormError(undefined)
  }, [rule])

  const mutation = useMutation({
    mutationFn: async () => {
      const normalizedTitle = title.trim()
      const normalizedContent = content.trim()
      if (!normalizedTitle || !normalizedContent) throw new Error('请填写规则标题和具体内容')
      return rule
        ? knowledgeRuleApi.update(workspaceId, rule.id, { title: normalizedTitle, content: normalizedContent, status })
        : knowledgeRuleApi.create(workspaceId, { title: normalizedTitle, content: normalizedContent })
    },
    onSuccess: async () => {
      await onSaved(rule ? '规则修改已保存' : '已新增规则条目')
      onClose()
    },
    onError: (error) => setFormError(getRequestError(error).message),
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!rule) return
      await knowledgeRuleApi.delete(workspaceId, rule.id)
    },
    onSuccess: async () => {
      await onSaved('已删除该知识条目')
      onClose()
    },
    onError: (error) => setFormError(getRequestError(error).message),
  })

  const isEditing = Boolean(rule)
  const busy = mutation.isPending || deleteMutation.isPending
  const submit = (event: FormEvent) => { event.preventDefault(); setFormError(undefined); mutation.mutate() }

  return (
    <BottomSheet
      open={rule !== undefined}
      title={isEditing ? '编辑知识条目' : '新建知识规则'}
      description={isEditing ? '修改后将用于后续 AI 检索；不会重算历史课时或薪资' : '记录长期适用的口头约定或制度，不要填写一次性课程事实'}
      onClose={busy ? () => undefined : onClose}
      footer={
        <div className="rag-sheet-footer">
          <button className="primary-button" type="submit" form="knowledge-rule-form" disabled={busy}>
            {mutation.isPending ? '正在保存…' : '保存条目'}
          </button>
          {isEditing && (
            confirmDelete ? (
              <div className="rag-delete-row">
                <span>确认删除这条知识？</span>
                <button type="button" className="rag-danger-btn" disabled={busy} onClick={() => deleteMutation.mutate()}>
                  {deleteMutation.isPending ? '删除中…' : '确认删除'}
                </button>
                <button type="button" className="rag-cancel-mini" disabled={busy} onClick={() => setConfirmDelete(false)}>
                  取消
                </button>
              </div>
            ) : (
              <button type="button" className="rag-danger-ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} aria-hidden="true" />
                <span>删除条目</span>
              </button>
            )
          )}
        </div>
      }
    >
      <form className="form-grid" id="knowledge-rule-form" onSubmit={submit} noValidate>
        {isEditing && indexInfo && (
          <div className="rag-editor-meta">
            <IndexBadge status={indexInfo.indexStatus} />
            <code>vec:{indexInfo.vectorId}</code>
          </div>
        )}
        <Field label="规则标题" error={!title.trim() && formError ? formError : undefined} hint="例如：学生请假与补课">
          <TextInput
            value={title}
            maxLength={120}
            placeholder="用一句话概括规则"
            onChange={(event) => { setTitle(event.target.value); setFormError(undefined) }}
            autoFocus
          />
        </Field>
        <Field label={`规则内容（${content.length} / 2000 字）`} error={title.trim() && formError ? formError : undefined}>
          <TextArea
            rows={6}
            maxLength={2000}
            value={content}
            placeholder="写清楚具体约定、适用条件和例外情况"
            onChange={(event) => { setContent(event.target.value); setFormError(undefined) }}
          />
        </Field>
        {isEditing && (
          <div className="rag-status-switch">
            <span>生效状态</span>
            <div>
              <button type="button" className={status === 'ACTIVE' ? 'is-active' : ''} onClick={() => setStatus('ACTIVE')}>
                启用
              </button>
              <button type="button" className={status === 'INACTIVE' ? 'is-active' : ''} onClick={() => setStatus('INACTIVE')}>
                停用
              </button>
            </div>
          </div>
        )}
      </form>
    </BottomSheet>
  )
}
