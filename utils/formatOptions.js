/**
 * 各输出格式的 sharp 参数统一出口
 * saveFile / saveFileSingle 共用，避免两处参数各改各的导致行为不一致
 *
 * 约定：压缩系数（quality 1~100）是所有输出格式的统一控制项，全格式都必须响应。
 * 说明（实测 sharp 0.34 + libvips 6.x）：
 * 1. WebP 有损（VP8）受 quality 控制；无损（VP8L）没有质量参数，只能整档开关；
 * 2. sharp 的 webp.nearLossless 只是布尔开关，无法设置 near_lossless 档位
 *    （实测 q=40/90/99 与纯 lossless 输出字节、像素完全一致），所以不提供假档位；
 * 3. libvips 原生支持 GIF/PNG 调色板数量的接口，因此 GIF 与 PNG 的 quality 会被换算成
 *    颜色数量，让压缩系数在这两种无色阶格式上同样有效。
 */

// 把表单值（可能是数组）、字符串、数字统一成数字
function pick(value) {
  if (Array.isArray(value)) return value[0];
  return value;
}

function toNumber(value, fallback, min, max) {
  const n = Number(pick(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// quality(1~100) 换算为调色板颜色数(2~256)
function qualityToColours(quality) {
  return Math.min(256, Math.max(2, Math.round((quality / 100) * 256)));
}

// bmp / svg 统一按 png 输出
function normalizeFormat(format) {
  const f = String(pick(format) || '').toLowerCase().replace('.', '');
  if (!f || f === 'bmp' || f === 'svg') return f ? 'png' : '';
  if (f === 'jpeg') return 'jpeg';
  return f;
}

/**
 * WebP 参数
 * option.webpMode: 'lossy'（默认，受 quality 控制）| 'lossless'（像素级无损，quality 无效）
 * option.quality:  1~100
 * option.effort:   编码努力 0~6，默认 4（实测 4 与 5/6 体积持平，速度更快）
 */
function getWebpOptions(option = {}) {
  const mode = String(pick(option.webpMode) || 'lossy').toLowerCase();
  const effort = toNumber(option.effort, 4, 0, 6);

  if (mode === 'lossless') {
    // 无损：VP8L，RGBA 完整保留；无损编码没有质量参数
    return { lossless: true, effort };
  }

  // 有损：quality 直接生效
  return {
    quality: toNumber(option.quality, 85, 1, 100),
    alphaQuality: toNumber(option.alphaQuality, 100, 0, 100),
    // 关闭色度子采样，避免细小彩色点被抹平
    smartSubsample: false,
    effort,
    lossless: false
  };
}

/**
 * 按输出格式返回 sharp 编码参数，quality 为统一控制项
 */
function getFormatOptions(format, option = {}) {
  switch (normalizeFormat(format)) {
    case 'png': {
      const quality = toNumber(option.quality, 70, 1, 100);
      // palette 量化 + quality 换算颜色数，两者都让压缩系数生效
      return {
        quality,
        palette: true,
        colours: qualityToColours(quality),
        compressionLevel: 9
      };
    }
    case 'webp':
      return getWebpOptions(option);
    case 'avif':
      return {
        quality: toNumber(option.quality, 75, 1, 100)
      };
    case 'jpg':
    case 'jpeg':
      return {
        quality: toNumber(option.quality, 75, 1, 100),
        mozjpeg: true,
        progressive: true
      };
    case 'tiff':
      return {
        quality: toNumber(option.quality, 75, 1, 100)
      };
    case 'gif': {
      const quality = toNumber(option.quality, 70, 1, 100);
      // GIF 只有调色板，quality 换算颜色数（原 colours 参数已废弃，避免与压缩系数冲突）
      return { colours: qualityToColours(quality) };
    }
    default:
      return {};
  }
}

/**
 * 该输出格式是否支持动画（只有 GIF 与 WebP 支持，其余格式只保留首帧）
 * @param {string} format
 * @returns {boolean}
 */
function supportsAnimation(format) {
  return format === 'gif' || format === 'webp';
}

module.exports = { getFormatOptions, getWebpOptions, normalizeFormat, supportsAnimation };