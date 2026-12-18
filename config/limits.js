// 图片处理的资源上限
module.exports = {
  // 动图（多帧）解码后的总像素上限，可用环境变量 MAX_ANIMATED_PIXELS 覆盖。
  // sharp 默认的 limitInputPixels 是 2.68 亿像素，多帧动图很容易超；
  // 这里放开 sharp 的限制，改用可配置的上限，超过直接报错而不是把内存打满。
  // 单个动图实际内存约等于 总像素 × 2.5~4 字节，4 亿像素约 1~1.6GB。
  maxAnimatedPixels: Number(process.env.MAX_ANIMATED_PIXELS) || 400 * 1000 * 1000
}