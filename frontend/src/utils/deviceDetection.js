/**
 * GBS School Management System — Accurate Hardware Device Detection Engine
 *
 * Reliably distinguishes real Laptop / Desktop PCs from real Mobile Phones & Tablets
 * using OS/Platform/User-Agent Client Hints, UA signatures, and hardware pointer capabilities.
 *
 * Critical Guarantee:
 *  - A Laptop or Desktop PC (Windows, macOS, Linux, ChromeOS — including touchscreen laptops,
 *    125%–150% DPI scaling, split-screen windows, or narrow browser windows) is ALWAYS
 *    identified as DESKTOP_LAPTOP and NEVER triggers the Mobile/Tablet first-launch notice.
 */

export function detectClientDevice() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      deviceType: "DESKTOP_LAPTOP",
      dataAttr: "desktop",
      deviceLabel: "Laptop / PC",
      isDesktopOrLaptop: true,
      isMobile: false,
      isTablet: false,
      isMobileOrTablet: false
    };
  }

  const ua = String(navigator.userAgent || "");
  const platform = String(navigator.platform || "");
  const maxTouchPoints = Number(navigator.maxTouchPoints || 0);
  const uaData = navigator.userAgentData || null;
  const uaDataMobile = uaData ? uaData.mobile === true : false;
  const uaDataPlatform = uaData ? String(uaData.platform || "") : "";

  const matchMediaSafe = (query) => {
    try {
      return Boolean(window.matchMedia && window.matchMedia(query).matches);
    } catch {
      return false;
    }
  };

  const hasCoarsePointer = matchMediaSafe("(pointer: coarse)");
  const hasFinePointer = matchMediaSafe("(any-pointer: fine)") || matchMediaSafe("(pointer: fine)");
  const hasHover = matchMediaSafe("(any-hover: hover)") || matchMediaSafe("(hover: hover)");

  // 1. Definitive Mobile Phone Hardware Signals
  const isWindowsPhone = /Windows Phone|IEMobile|WPDesktop/i.test(ua);
  const isAndroidPhone = /Android/i.test(ua) && /Mobile/i.test(ua);
  const isIPhoneOrIPod = /iPhone|iPod/i.test(ua);
  const isOtherPhone = /BlackBerry|BB10|Opera Mini|webOS|Mobile Safari/i.test(ua) && !/iPad/i.test(ua);

  if (uaDataMobile || isWindowsPhone || isAndroidPhone || isIPhoneOrIPod || isOtherPhone) {
    return {
      deviceType: "MOBILE",
      dataAttr: "mobile",
      deviceLabel: "Mobile Device",
      isDesktopOrLaptop: false,
      isMobile: true,
      isTablet: false,
      isMobileOrTablet: true
    };
  }

  // 2. Definitive Tablet Hardware Signals (iPad, iPadOS desktop-mode Safari, Android Tablets, Kindle/Silk)
  const isExplicitTabletUA =
    /iPad|Tablet|PlayBook|Silk|Kindle|KFAPWI|SM-T|Lenovo Tab/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua));

  // iPadOS 13+ reports "Macintosh" in UA, but has multi-touch + coarse-only pointer + no mouse hover
  const isIPadOSDesktopMode =
    /Macintosh|Mac OS X/i.test(ua) &&
    maxTouchPoints > 1 &&
    hasCoarsePointer &&
    !hasFinePointer &&
    !hasHover;

  if (isExplicitTabletUA || isIPadOSDesktopMode) {
    return {
      deviceType: "TABLET",
      dataAttr: "tablet",
      deviceLabel: "Tablet Device",
      isDesktopOrLaptop: false,
      isMobile: false,
      isTablet: true,
      isMobileOrTablet: true
    };
  }

  // 3. Definitive Laptop / Desktop PC Platforms
  // Strictly NEVER misclassify Windows, macOS, Linux, or ChromeOS laptops/PCs even when
  // zoomed, resized narrow, split-screened, or equipped with a touchscreen display.
  const isDesktopClientHint =
    uaData !== null &&
    uaData.mobile === false &&
    /^(Windows|macOS|Linux|Chrome OS|CrOS)$/i.test(uaDataPlatform);

  const isWindowsDesktop = (/Windows NT|Win64|Win32|WOW64/i.test(ua) || /^Win/i.test(platform)) && !isWindowsPhone;
  const isMacDesktop = (/Macintosh|Mac OS X/i.test(ua) || /^Mac/i.test(platform)) && !isIPadOSDesktopMode;
  const isLinuxOrChromeOSDesktop =
    (/X11|Linux|CrOS/i.test(ua) || /^Linux/i.test(platform)) && !/Android/i.test(ua);

  if (isDesktopClientHint || isWindowsDesktop || isMacDesktop || isLinuxOrChromeOSDesktop) {
    return {
      deviceType: "DESKTOP_LAPTOP",
      dataAttr: "desktop",
      deviceLabel: "Laptop / PC",
      isDesktopOrLaptop: true,
      isMobile: false,
      isTablet: false,
      isMobileOrTablet: false
    };
  }

  // 4. Exotic touch-only non-desktop fallback (strictly requires touch-only with no fine mouse pointer)
  const screenShortSide = Math.min(
    Number(window.screen?.width || window.innerWidth || 0),
    Number(window.screen?.height || window.innerHeight || 0)
  );
  if (hasCoarsePointer && !hasFinePointer && !hasHover && maxTouchPoints > 0 && screenShortSide > 0 && screenShortSide <= 900) {
    const isPhoneSize = screenShortSide <= 600;
    return {
      deviceType: isPhoneSize ? "MOBILE" : "TABLET",
      dataAttr: isPhoneSize ? "mobile" : "tablet",
      deviceLabel: isPhoneSize ? "Mobile Device" : "Tablet Device",
      isDesktopOrLaptop: false,
      isMobile: isPhoneSize,
      isTablet: !isPhoneSize,
      isMobileOrTablet: true
    };
  }

  return {
    deviceType: "DESKTOP_LAPTOP",
    dataAttr: "desktop",
    deviceLabel: "Laptop / PC",
    isDesktopOrLaptop: true,
    isMobile: false,
    isTablet: false,
    isMobileOrTablet: false
  };
}

/**
 * Stamps accurate device detection metadata onto <html> and window.__GBS_DEVICE_INFO__
 * so the entire system reliably knows whether it was launched on Mobile, Tablet, or Laptop/PC.
 */
export function applyClientDeviceAttributes() {
  const detected = detectClientDevice();
  try {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-gbs-device-type", detected.dataAttr);
      document.documentElement.setAttribute("data-gbs-device-label", detected.deviceLabel);
    }
    if (typeof window !== "undefined") {
      window.__GBS_DEVICE_INFO__ = detected;
    }
  } catch { }
  return detected;
}

export default detectClientDevice;
