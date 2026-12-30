import { useEffect, useState } from 'react'
import { Check, Copy, MessageCircleHeart, QrCode, Sparkles } from 'lucide-react'
import { BottomSheet } from '../../components/BottomSheet'

interface CommunityConfig {
  groupTitle?: string
  wechatId?: string
  note?: string
  qrImageUrl?: string
}

const DEFAULT_QR_URL = '/assets/landing/wechat-qr.png'
const COMMUNITY_CONFIG_URL = '/assets/landing/community.json'

export function CommunityFeedbackCard() {
  const [open, setOpen] = useState(false)
  const [config, setConfig] = useState<CommunityConfig>({})
  const [qrFailed, setQrFailed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch(COMMUNITY_CONFIG_URL, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CommunityConfig | null) => {
        if (!cancelled && data && typeof data === 'object') {
          setConfig(data)
          setQrFailed(false)
        }
      })
      .catch(() => {
        // Optional hot-config file on server; ignore if absent
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const qrUrl = config.qrImageUrl || DEFAULT_QR_URL
  const groupTitle = config.groupTitle || '课序 · 种子老师反馈群'
  const wechatId = config.wechatId?.trim() || ''
  const note = config.note || '微信扫一扫或长按识别二维码，备注「课序」拉你进反馈群'

  async function handleCopyWechat() {
    if (!wechatId) return
    try {
      await navigator.clipboard.writeText(wechatId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API may be unavailable on non-HTTPS origins
    }
  }

  return (
    <>
      <section className="settings-group community-feedback-card" aria-label="微信反馈群与建议">
        <div className="settings-group-heading">
          <div>
            <span>COMMUNITY &amp; FEEDBACK</span>
            <h2>微信反馈群</h2>
          </div>
          <button
            type="button"
            className="secondary-button compact community-open-btn"
            onClick={() => {
              setQrFailed(false)
              setOpen(true)
            }}
          >
            <QrCode size={14} aria-hidden="true" />
            <span>扫码进群</span>
          </button>
        </div>
        <p className="community-feedback-desc">
          <MessageCircleHeart size={15} aria-hidden="true" />
          <span>排课卡点、新功能许愿、问题反馈，欢迎加入种子老师群，作者群内直连响应。</span>
        </p>
      </section>

      <BottomSheet
        open={open}
        title={groupTitle}
        description="遇到问题或有好点子，随时在群里喊一声"
        onClose={() => setOpen(false)}
      >
        <div className="community-sheet-body">
          <div className="community-qr-frame">
            {!qrFailed ? (
              <img
                src={qrUrl}
                alt="课序微信反馈群二维码"
                className="community-qr-img"
                onError={() => setQrFailed(true)}
              />
            ) : (
              <div className="community-qr-placeholder">
                <QrCode size={42} strokeWidth={1.6} aria-hidden="true" />
                <b>二维码即将就位</b>
                <small>管理员上传微信二维码图片后即可在此直接扫码进群</small>
              </div>
            )}
          </div>

          <p className="community-qr-note">
            <Sparkles size={14} aria-hidden="true" />
            <span>{note}</span>
          </p>

          {wechatId && (
            <div className="community-wechat-copy-row">
              <div>
                <span>作者微信号</span>
                <b>{wechatId}</b>
              </div>
              <button type="button" className="primary-button compact" onClick={() => void handleCopyWechat()}>
                {copied ? <><Check size={14} aria-hidden="true" />已复制</> : <><Copy size={14} aria-hidden="true" />复制微信号</>}
              </button>
            </div>
          )}

          <ul className="community-perks">
            <li>排课、记课、算账遇到任何不顺手的地方，直接群里反馈优先排期修；</li>
            <li>新版本抢先体验，安卓安装包更新群内第一时间通知；</li>
            <li>和各地学校老师、独立私教交流排课与课时管理经验。</li>
          </ul>
        </div>
      </BottomSheet>
    </>
  )
}
