// 图片处理的资源上限
module.exports = {
  // 动图（多帧）解码后的总像素上限，可用环境变量 MAX_ANIMATED_PIXELS 覆盖。
  // sharp 默认的 limitInputPixels 只有 2.68 亿像素，多帧动图很容易超；
  // 这里放开 sharp 的限制，改用可配置的上限，超过直接报错而不是默默失败。
  // 实测 libvips 是逐帧流水线处理，600MP / 155 帧的动图峰值内存不到 200MB，
  // 主要成本是时间（约 20~40 秒），所以上限可以给得比较宽。
  maxAnimatedPixels: Number(process.env.MAX_ANIMATED_PIXELS) || 800 * 1000 * 1000,

  // 单帧像素上限，可用环境变量 MAX_FRAME_PIXELS 覆盖。
  // 单帧是真正吃内存的部分（解码后约 4 字节/像素），超大可先用工具缩小再上传。
  maxFramePixels: Number(process.env.MAX_FRAME_PIXELS) || 60 * 1000 * 1000
}