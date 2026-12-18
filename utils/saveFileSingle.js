const {imagePath} = require('../config/path')
const fs = require('fs')
const path = require('path')
const JSONDB = require('./jsonDb')
const sharp = require('sharp')
const { getFormatOptions, normalizeFormat, supportsAnimation } = require('./formatOptions')
const { maxAnimatedPixels, maxFramePixels } = require('../config/limits')
const pLimit = require('p-limit')
// 动图编码串行，避免多帧大图同时解码把内存打满
const animatedLimit = pLimit(1)
/*
* taskId: 任务id
* files: 文件列表
* type: 扩展名*/
const saveFileSingle = (taskId, file, option) => {
  return new Promise(async (resolve, reject) => {
    // 创建taskId目录
    if (!fs.existsSync(path.join(__dirname, '../', `${imagePath}/${taskId}`))) {
      fs.mkdirSync(path.join(__dirname, '../', `${imagePath}/${taskId}`))
    }
    JSONDB.setTask(taskId, [{
      name: file.originalFilename,
      status: 'waiting',
      size: file.size
    }])
    const {filepath, originalFilename} = file
    // 获取扩展名
    const fileName = `${originalFilename}`
    const targetPath = path.join(__dirname, '../', `${imagePath}/${taskId}`, fileName)
    // console.log(targetPath, 'targetPath')
    const res = await compressImage(filepath, targetPath, option, fileName, taskId, 0, file.size)
    resolve(res)
  })
}
const compressImage = async (inputImagePath, targetImagePath, option, fileName, taskId, index, size) => {
  return new Promise(async (resolve, reject) => {
    let format = normalizeFormat(option.format?.[0] || path.extname(targetImagePath))
    if (!format) format = 'png'

    // 动图只有在输出 GIF/WebP 时才按动画读取，输出 PNG/JPG 等仍取首帧
    // 必须带 animated 读元数据，否则部分 GIF 的 pageHeight 拿不到、帧高会算错
    const sourceMeta = await sharp(inputImagePath, { animated: true, limitInputPixels: false })
      .metadata()
      .catch(() => ({}))
    const frameCount = sourceMeta.pages || 1
    const keepAnimation = supportsAnimation(format) && frameCount > 1
    if (keepAnimation) {
      // sharp 默认限制 2.68 亿像素，多帧动图很容易超，这里自行按总像素把关
      const frameWidth = sourceMeta.width || 0
      const frameHeight = sourceMeta.pageHeight || Math.round((sourceMeta.height || 0) / frameCount)
      const totalPixels = frameWidth * frameHeight * frameCount
      if (frameWidth * frameHeight > maxFramePixels) {
        reject(new Error(`动图单帧过大：${frameWidth}×${frameHeight}，超过单帧上限 ${(maxFramePixels / 1e6).toFixed(0)} 百万像素`))
        return
      }
      if (totalPixels > maxAnimatedPixels) {
        reject(new Error(`动图过大：${frameCount} 帧 × ${frameWidth}×${frameHeight}，合计约 ${(totalPixels / 1e6).toFixed(0)} 百万像素，超过单文件上限 ${(maxAnimatedPixels / 1e6).toFixed(0)} 百万像素`))
        return
      }
      console.log(`动图处理：${fileName}，${frameCount} 帧 × ${frameWidth}×${frameHeight}，合计约 ${(totalPixels / 1e6).toFixed(0)} 百万像素`)
    }
    let sharpObj = keepAnimation
      ? sharp(inputImagePath, { animated: true, limitInputPixels: false })
      : sharp(inputImagePath)

    // 旋转（libvips 不支持多帧旋转，动图会跳过）
    if (Number(option.rotate?.[0])) {
      if (keepAnimation) {
        console.warn(`动图不支持旋转，已跳过：${fileName}`)
      } else {
        sharpObj = sharpObj.rotate(Number(option.rotate[0]))
      }
    }

    // 大小，如果有宽度并且没有高度
    const width = option.width?.[0] ? Number(option.width[0]) : null
    const height = option.height?.[0] ? Number(option.height[0]) : null
    if (width && !height) {
      sharpObj = sharpObj.resize({width})
    } else if (height && !width) {
      sharpObj = sharpObj.resize({height})
    } else if (width && height) {
      sharpObj = sharpObj.resize({width, height})
    }

    // 输出格式参数统一入口（见 utils/formatOptions.js）
    sharpObj = sharpObj.toFormat(format, getFormatOptions(format, option))

    // 更改扩展名
    targetImagePath = targetImagePath.replace(/\.[^.]+$/, `.${format}`)
    const write = () => new Promise((res, rej) => {
      sharpObj.withMetadata(false).toFile(targetImagePath, (err, info) => {
        if (err) rej(err)
        else res(info)
      })
    })
    try {
      // 动图串行编码，避免多个大动图同时解码
      const info = await (keepAnimation ? animatedLimit(write) : write())
      console.log('Image compressed successfully:', info);
      // 获取压缩后的文件大小
      const fileSize = await fs.promises.stat(targetImagePath)
      const saveInfo = {
        name: fileName,
        status: 'success',
        size: size,
        compressedSize: fileSize.size,
        url: targetImagePath.split('public')[1] + '?' + Date.now() // 防止缓存
      }
      await JSONDB.setTaskStatus(taskId, [saveInfo], index)
      sharpObj = null
      resolve(saveInfo)
    } catch (e) {
      console.error('Error compressing image:', e);
      sharpObj = null
      reject(e)
    }
  })
}
module.exports = saveFileSingle
