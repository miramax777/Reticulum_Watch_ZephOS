// 0.8.0 (16 Dec 2026): the launch param is kept for the page; "check" means the periodic
// check alarm opened the app (Settings → Autonomy, lib/app-page.js).
App({
  globalData: { launch: '' },
  onCreate(param) {
    this.globalData.launch = typeof param === 'string' ? param : ''
  }
})
