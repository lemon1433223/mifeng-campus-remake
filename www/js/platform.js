// 运行环境适配：原生 Capacitor 用原生插件，浏览器预览用 localStorage

export function isNative() {
  try {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  } catch (e) {
    return false;
  }
}

function plugin(name) {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
}

export const storage = {
  async get(key) {
    if (isNative()) {
      const P = plugin("Preferences");
      if (P) {
        const res = await P.get({ key });
        return res && typeof res.value === "string" ? res.value : null;
      }
    }
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  },
  async set(key, value) {
    if (isNative()) {
      const P = plugin("Preferences");
      if (P) {
        await P.set({ key, value: String(value) });
        return;
      }
    }
    try {
      window.localStorage.setItem(key, String(value));
    } catch (e) {
      /* ignore */
    }
  },
  async remove(key) {
    if (isNative()) {
      const P = plugin("Preferences");
      if (P) {
        await P.remove({ key });
        return;
      }
    }
    try {
      window.localStorage.removeItem(key);
    } catch (e) {
      /* ignore */
    }
  },
};

export function onAppActive(callback) {
  if (isNative()) {
    const App = plugin("App");
    if (App && App.addListener) {
      const ret = App.addListener("appStateChange", (state) => {
        if (state && state.isActive) callback();
      });
      if (ret && typeof ret.catch === "function") ret.catch(() => {});
      return;
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") callback();
  });
}

export function onBackButton(callback) {
  if (!isNative()) return;
  const App = plugin("App");
  if (App && App.addListener) {
    const ret = App.addListener("backButton", callback);
    if (ret && typeof ret.catch === "function") ret.catch(() => {});
  }
}

export function exitApp() {
  const App = plugin("App");
  if (App && typeof App.exitApp === "function") {
    try {
      App.exitApp();
    } catch (e) {
      /* ignore */
    }
  }
}

export function b64Encode(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
