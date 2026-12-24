import type { CapacitorConfig } from '@capacitor/cli'

const remoteAppUrl = process.env.CAPACITOR_SERVER_URL?.replace(/\/$/, '')
const allowCleartext = Boolean(remoteAppUrl && remoteAppUrl.startsWith('http://'))

const config: CapacitorConfig = {
  appId: 'com.aistudy.teacherworkbench',
  appName: '课序',
  webDir: 'dist',
  server: {
    androidScheme: allowCleartext ? 'http' : 'https',
    // 外部包加载云端站点，以保证登录 Cookie 与网页同源；本地开发仍使用打包资源。
    ...(remoteAppUrl ? { url: remoteAppUrl, cleartext: allowCleartext } : {}),
  },
}

export default config
