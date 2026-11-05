import type { CapacitorConfig } from '@capacitor/cli'

const remoteAppUrl = process.env.CAPACITOR_SERVER_URL?.replace(/\/$/, '')

const config: CapacitorConfig = {
  appId: 'com.aistudy.teacherworkbench',
  appName: '教师工作台',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // 外部试用包加载 HTTPS 站点，以保证登录 Cookie 与网页同源；本地开发仍使用打包资源。
    ...(remoteAppUrl ? { url: remoteAppUrl, cleartext: false } : {}),
  },
}

export default config
