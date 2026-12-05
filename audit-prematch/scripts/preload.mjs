// Emulated Samsung Galaxy viewports (Chromium emulation — NOT a physical device).
import { devices } from "playwright";
const UA = "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
devices["SM-S911B"] = { userAgent: UA, viewport: { width: 360, height: 780 }, screen: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" };
devices["SM-A546B"] = { userAgent: UA.replace("SM-S911B", "SM-A546B"), viewport: { width: 412, height: 915 }, screen: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" };
devices["SM-S928B"] = { userAgent: UA.replace("SM-S911B", "SM-S928B"), viewport: { width: 412, height: 915 }, screen: { width: 412, height: 915 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true, defaultBrowserType: "chromium" };
